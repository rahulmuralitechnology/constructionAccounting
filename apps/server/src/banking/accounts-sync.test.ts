import { describe, expect, it } from 'vitest';
import {
  bankAccounts,
  ledgerGroups,
  ledgers,
  openingBalances,
  pettyCashFunds,
  voucherLines,
} from '@ledgerworks/db';
import { formatVoucherUsageBlockMessage, syncMissingPettyCashBankAccountsInTx } from './accounts';

const COMPANY_ID = '019a0000-0000-7000-8000-000000000010';

interface MockSyncState {
  existingAccounts?: Array<{ ledgerId: string; name: string }>;
  activePettyFunds?: Array<{ ledgerId: string; name: string }>;
  assetLedgers?: Array<{ id: string; name: string; nature: 'asset'; groupId: string }>;
  groups?: Array<{ id: string; name: string; parentId: string | null }>;
  openingRows?: Array<{ ledgerId: string; net: string }>;
  postedRows?: Array<{ ledgerId: string }>;
  explicitCompanyId?: string;
  settingCompanyId?: string | null;
}

function makeFakeSyncTx(state: MockSyncState) {
  const inserted: Array<Record<string, unknown>> = [];
  const fakeTx = {
    execute: async () => ({
      rows: state.settingCompanyId ? [{ id: state.settingCompanyId }] : [{ id: null }],
    }),
    select: () => ({
      from: (table: unknown) => {
        if (table === bankAccounts) {
          return Promise.resolve(state.existingAccounts ?? []);
        }
        if (table === pettyCashFunds) {
          return {
            where: () => Promise.resolve(state.activePettyFunds ?? []),
          };
        }
        if (table === ledgers) {
          return {
            where: () => Promise.resolve(state.assetLedgers ?? []),
          };
        }
        if (table === ledgerGroups) {
          return Promise.resolve(state.groups ?? []);
        }
        if (table === openingBalances) {
          return {
            where: () => ({
              groupBy: () => Promise.resolve(state.openingRows ?? []),
            }),
          };
        }
        if (table === voucherLines) {
          return {
            innerJoin: () => ({
              where: () => ({
                groupBy: () => Promise.resolve(state.postedRows ?? []),
              }),
            }),
          };
        }
        return Promise.resolve([]);
      },
    }),
    insert: (table: unknown) => ({
      values: (value: Record<string, unknown>) => ({
        onConflictDoNothing: () => ({
          returning: async () => {
            if (table === bankAccounts) {
              inserted.push(value);
              return [{ id: value.id }];
            }
            return [];
          },
        }),
      }),
    }),
  } as unknown as Parameters<typeof syncMissingPettyCashBankAccountsInTx>[0];

  return { fakeTx, inserted };
}

describe('formatVoucherUsageBlockMessage', () => {
  it('formats posted vouchers on a single date', () => {
    const msg = formatVoucherUsageBlockMessage('ledger', {
      postedCount: 1,
      draftCount: 0,
      minDate: '2026-11-15',
      maxDate: '2026-11-15',
    });
    expect(msg).toContain('1 posted voucher(s)');
    expect(msg).toContain('dated 15 Nov 2026');
    expect(msg).toContain('General Ledger');
    expect(msg).not.toContain('Inactive');
  });

  it('formats posted vouchers across a date range', () => {
    const msg = formatVoucherUsageBlockMessage('account', {
      postedCount: 3,
      draftCount: 0,
      minDate: '2026-04-10',
      maxDate: '2026-11-28',
    });
    expect(msg).toContain('This account has 3 posted voucher(s)');
    expect(msg).toContain('dated 10 Apr 2026 to 28 Nov 2026');
    expect(msg).toContain('Or edit the account and set its status to Inactive.');
  });

  it('formats draft-only voucher usage', () => {
    const msg = formatVoucherUsageBlockMessage('ledger', {
      postedCount: 0,
      draftCount: 2,
      minDate: '2026-12-01',
      maxDate: '2026-12-05',
    });
    expect(msg).toContain('This ledger is used in 2 draft voucher(s)');
    expect(msg).toContain('not shown in General Ledger');
    expect(msg).toContain('Vouchers');
  });

  it('formats combined posted and draft voucher usage', () => {
    const msg = formatVoucherUsageBlockMessage('account', {
      postedCount: 2,
      draftCount: 1,
      minDate: '2026-05-01',
      maxDate: '2026-12-10',
    });
    expect(msg).toContain('This account has 2 posted and 1 draft voucher(s)');
    expect(msg).toContain('dated 01 May 2026 to 10 Dec 2026');
    expect(msg).toContain('Widen the General Ledger date range');
    expect(msg).toContain('set its status to Inactive');
  });
});

describe('syncMissingPettyCashBankAccountsInTx', () => {
  const groups = [
    { id: 'g-assets', name: 'Assets', parentId: null },
    { id: 'g-current', name: 'Current Assets', parentId: 'g-assets' },
    { id: 'g-cash', name: 'Cash-in-Hand', parentId: 'g-current' },
    { id: 'g-bank', name: 'Bank Accounts', parentId: 'g-current' },
  ];

  it('auto-creates a petty_cash bank account for an active petty cash fund whose ledger is unlinked', async () => {
    const { fakeTx, inserted } = makeFakeSyncTx({
      groups,
      existingAccounts: [{ ledgerId: 'l-murali', name: 'MURALI PETTY CASH' }],
      activePettyFunds: [{ ledgerId: 'l-fund', name: 'Site A Box' }],
      assetLedgers: [
        { id: 'l-murali', name: 'MURALI PETTY CASH', nature: 'asset', groupId: 'g-cash' },
        { id: 'l-fund', name: 'Site A Petty Cash', nature: 'asset', groupId: 'g-cash' },
      ],
    });

    const created = await syncMissingPettyCashBankAccountsInTx(fakeTx, COMPANY_ID);
    expect(created).toBe(1);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      companyId: COMPANY_ID,
      ledgerId: 'l-fund',
      accountType: 'petty_cash',
      name: 'Site A Petty Cash',
      active: true,
    });
  });

  it('auto-creates a petty_cash bank account for an unlinked petty cash ledger with non-zero opening balance or posted voucher lines', async () => {
    const { fakeTx, inserted } = makeFakeSyncTx({
      groups,
      existingAccounts: [{ ledgerId: 'l-murali', name: 'MURALI PETTY CASH' }],
      activePettyFunds: [],
      assetLedgers: [
        { id: 'l-murali', name: 'MURALI PETTY CASH', nature: 'asset', groupId: 'g-cash' },
        { id: 'l-sreejith', name: 'SREEJITH PETTY CASH', nature: 'asset', groupId: 'g-assets' },
        { id: 'l-arun', name: 'ARUN PETTY CASH', nature: 'asset', groupId: 'g-cash' },
      ],
      openingRows: [{ ledgerId: 'l-sreejith', net: '237200' }],
      postedRows: [{ ledgerId: 'l-arun' }],
    });

    const created = await syncMissingPettyCashBankAccountsInTx(fakeTx, COMPANY_ID);
    expect(created).toBe(2);
    expect(inserted.map((row) => [row.ledgerId, row.name, row.accountType])).toEqual([
      ['l-sreejith', 'SREEJITH PETTY CASH', 'petty_cash'],
      ['l-arun', 'ARUN PETTY CASH', 'petty_cash'],
    ]);
  });

  it('does not auto-create rows for zero-balance, zero-voucher petty cash ledgers with no fund', async () => {
    const { fakeTx, inserted } = makeFakeSyncTx({
      groups,
      existingAccounts: [],
      activePettyFunds: [],
      assetLedgers: [
        {
          id: 'l-empty-petty',
          name: 'Site Petty Cash Ledger',
          nature: 'asset',
          groupId: 'g-cash',
        },
      ],
      openingRows: [{ ledgerId: 'l-empty-petty', net: '0' }],
      postedRows: [],
    });

    const created = await syncMissingPettyCashBankAccountsInTx(fakeTx, COMPANY_ID);
    expect(created).toBe(0);
    expect(inserted).toHaveLength(0);
  });

  it('does not auto-create rows for starter Cash in Hand / Bank Account or already-linked ledgers', async () => {
    const { fakeTx, inserted } = makeFakeSyncTx({
      groups,
      existingAccounts: [{ ledgerId: 'l-linked-inactive', name: 'OLD PETTY CASH' }],
      activePettyFunds: [{ ledgerId: 'l-linked-inactive', name: 'Old Fund' }],
      assetLedgers: [
        { id: 'l-cash', name: 'Cash in Hand', nature: 'asset', groupId: 'g-cash' },
        { id: 'l-bank', name: 'Bank Account', nature: 'asset', groupId: 'g-bank' },
        {
          id: 'l-linked-inactive',
          name: 'OLD PETTY CASH',
          nature: 'asset',
          groupId: 'g-cash',
        },
      ],
      openingRows: [
        { ledgerId: 'l-cash', net: '100000' },
        { ledgerId: 'l-bank', net: '500000' },
      ],
      postedRows: [{ ledgerId: 'l-cash' }, { ledgerId: 'l-bank' }],
    });

    const created = await syncMissingPettyCashBankAccountsInTx(fakeTx, COMPANY_ID);
    expect(created).toBe(0);
    expect(inserted).toHaveLength(0);
  });

  it('resolves duplicate bank account names cleanly using uniqueBankAccountName', async () => {
    const { fakeTx, inserted } = makeFakeSyncTx({
      groups,
      existingAccounts: [{ ledgerId: 'l-existing', name: 'SREEJITH PETTY CASH' }],
      activePettyFunds: [],
      assetLedgers: [
        { id: 'l-existing', name: 'SREEJITH PETTY CASH', nature: 'asset', groupId: 'g-cash' },
        { id: 'l-second', name: 'SREEJITH PETTY CASH', nature: 'asset', groupId: 'g-assets' },
        { id: 'l-third', name: 'SREEJITH PETTY CASH', nature: 'asset', groupId: 'g-assets' },
      ],
      openingRows: [
        { ledgerId: 'l-second', net: '10000' },
        { ledgerId: 'l-third', net: '20000' },
      ],
      postedRows: [],
    });

    const created = await syncMissingPettyCashBankAccountsInTx(fakeTx, COMPANY_ID);
    expect(created).toBe(2);
    expect(inserted.map((row) => row.name)).toEqual([
      'SREEJITH PETTY CASH (Petty cash)',
      'SREEJITH PETTY CASH (2)',
    ]);
  });

  it('reads company id from app.company_id setting when not passed explicitly and skips when unset', async () => {
    const unset = makeFakeSyncTx({ settingCompanyId: null });
    expect(await syncMissingPettyCashBankAccountsInTx(unset.fakeTx)).toBe(0);
    expect(unset.inserted).toHaveLength(0);

    const fromSetting = makeFakeSyncTx({
      settingCompanyId: COMPANY_ID,
      groups,
      activePettyFunds: [{ ledgerId: 'l-fund', name: 'Imprest Box' }],
      assetLedgers: [{ id: 'l-fund', name: 'Imprest Petty Cash', nature: 'asset', groupId: 'g-cash' }],
    });
    expect(await syncMissingPettyCashBankAccountsInTx(fromSetting.fakeTx)).toBe(1);
    expect(fromSetting.inserted[0]?.companyId).toBe(COMPANY_ID);
  });
});
