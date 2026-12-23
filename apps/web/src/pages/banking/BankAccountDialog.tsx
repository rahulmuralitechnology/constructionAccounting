import { useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import {
  BANK_ACCOUNT_TYPES,
  BANK_ACCOUNT_TYPE_LABELS,
  OPENING_BALANCE_TYPES,
  rupeesToPaise,
  validateBankAccount,
  type BankAccount,
  type BankAccountInput,
  type BankAccountType,
  type Ledger,
  type OpeningBalanceType,
} from '@ledgerworks/domain';
import { ApiError, createBankAccount, updateBankAccount } from '../../api';
import {
  NO_CASH_BANK_LEDGER_TEXT,
  filterCashAndBankLedgers,
} from '../../components/defaultLedgers';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function BankAccountDialog({
  companyId,
  account,
  availableAssetLedgers,
  onClose,
  onSaved,
}: {
  companyId: string;
  account?: BankAccount;
  availableAssetLedgers: Ledger[];
  onClose: () => void;
  onSaved: (saved: BankAccount) => void;
}) {
  const isEdit = Boolean(account);
  const cashAndBankLedgers = filterCashAndBankLedgers(availableAssetLedgers);
  const [accountType, setAccountType] = useState<BankAccountType>(account?.accountType ?? 'bank');
  const [name, setName] = useState(account?.name ?? '');
  const [ledgerMode, setLedgerMode] = useState<'create' | 'link'>('create');
  const [selectedLedger, setSelectedLedger] = useState<Ledger | null>(null);
  const initialOpeningPaise = account?.openingBalancePaise ?? 0;
  const [openingRupees, setOpeningRupees] = useState(() => {
    if (!initialOpeningPaise) return '';
    const abs = Math.abs(initialOpeningPaise);
    return abs % 100 === 0 ? String(abs / 100) : (abs / 100).toFixed(2);
  });
  const [openingBalanceType, setOpeningBalanceType] = useState<OpeningBalanceType>(
    initialOpeningPaise < 0 ? 'credit' : 'debit',
  );
  const [bankName, setBankName] = useState(account?.bankName ?? '');
  const [accountNumber, setAccountNumber] = useState(account?.accountNumber ?? '');
  const [ifsc, setIfsc] = useState(account?.ifsc ?? '');
  const [branch, setBranch] = useState(account?.branch ?? '');
  const [notes, setNotes] = useState(account?.notes ?? '');
  const [active, setActive] = useState(account?.active ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};

    const openingPaise = openingRupees.trim() ? rupeesToPaise(openingRupees) : 0;
    if (!Number.isSafeInteger(openingPaise)) {
      nextErrors.openingBalancePaise = 'Enter a valid amount in rupees.';
    }

    if (!isEdit && ledgerMode === 'link' && !selectedLedger) {
      nextErrors.ledgerId = 'Choose an asset ledger to link.';
    }

    const input: BankAccountInput = {
      accountType,
      name,
      ...(isEdit
        ? {}
        : {
            ledgerId: ledgerMode === 'link' ? (selectedLedger?.id ?? null) : null,
          }),
      openingBalancePaise: Number.isSafeInteger(openingPaise) ? openingPaise : -1,
      openingBalanceType,
      bankName,
      accountNumber,
      ifsc,
      branch,
      notes,
      active,
    };

    const validated = validateBankAccount(input, { isUpdate: isEdit });
    const mergedErrors = { ...validated, ...nextErrors };
    if (Object.keys(mergedErrors).length > 0) {
      setErrors({
        ...mergedErrors,
        form: 'Check the highlighted fields.',
      });
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const saved = isEdit
        ? await updateBankAccount(companyId, account!.id, {
            accountType,
            name,
            openingBalancePaise: openingPaise,
            openingBalanceType,
            bankName,
            accountNumber,
            ifsc,
            branch,
            notes,
            active,
          })
        : await createBankAccount(companyId, input);
      onSaved(saved);
    } catch (error) {
      setErrors(
        error instanceof ApiError
          ? { ...error.fieldErrors, form: error.message }
          : { form: UNREACHABLE },
      );
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>
          {isEdit ? 'Edit cash or bank account' : 'New cash or bank account'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}

            <TextField
              select
              label="Account type"
              value={accountType}
              onChange={(event) => {
                setAccountType(event.target.value as BankAccountType);
                setErrors({});
              }}
              required
              fullWidth
              error={Boolean(errors.accountType)}
              helperText={errors.accountType}
            >
              {BANK_ACCOUNT_TYPES.map((type) => (
                <MenuItem key={type} value={type}>
                  {BANK_ACCOUNT_TYPE_LABELS[type]}
                </MenuItem>
              ))}
            </TextField>

            <TextField
              label="Account name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              autoFocus
              fullWidth
              placeholder={
                accountType === 'bank'
                  ? 'e.g. HDFC Current Account'
                  : accountType === 'petty_cash'
                    ? 'e.g. Site Petty Cash'
                    : 'e.g. Main Cash'
              }
              error={Boolean(errors.name)}
              helperText={errors.name}
            />

            {!isEdit && (
              <>
                <TextField
                  select
                  label="Ledger mode"
                  value={ledgerMode}
                  onChange={(event) => {
                    setLedgerMode(event.target.value as 'create' | 'link');
                    setSelectedLedger(null);
                  }}
                  fullWidth
                >
                  <MenuItem value="create">Create new asset ledger automatically</MenuItem>
                  <MenuItem value="link" disabled={cashAndBankLedgers.length === 0}>
                    Link existing asset ledger
                    {cashAndBankLedgers.length === 0 ? ' (none available)' : ''}
                  </MenuItem>
                </TextField>

                {ledgerMode === 'link' && (
                  <Autocomplete
                    options={cashAndBankLedgers}
                    noOptionsText={NO_CASH_BANK_LEDGER_TEXT}
                    value={selectedLedger}
                    onChange={(_, value) => setSelectedLedger(value)}
                    getOptionLabel={(option) => option.name}
                    isOptionEqualToValue={(option, value) => option.id === value.id}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Asset ledger"
                        required
                        error={Boolean(errors.ledgerId)}
                        helperText={errors.ledgerId}
                      />
                    )}
                  />
                )}

              </>
            )}

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="Opening balance (INR)"
                value={openingRupees}
                onChange={(event) => setOpeningRupees(event.target.value)}
                fullWidth
                placeholder="0.00"
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                error={Boolean(errors.openingBalancePaise)}
                helperText={
                  errors.openingBalancePaise ??
                  'Optional opening balance posted into Opening Balance Equity.'
                }
              />
              <TextField
                select
                label="Balance type"
                value={openingBalanceType}
                onChange={(event) =>
                  setOpeningBalanceType(event.target.value as OpeningBalanceType)
                }
                sx={{ minWidth: { sm: 170 } }}
                error={Boolean(errors.openingBalanceType)}
                helperText={
                  errors.openingBalanceType ??
                  (openingBalanceType === 'debit'
                    ? 'Positive balance (Dr)'
                    : 'Overdraft / OD (Cr)')
                }
              >
                {OPENING_BALANCE_TYPES.map((option) => (
                  <MenuItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>

            {accountType === 'bank' && (
              <>
                <TextField
                  label="Bank name"
                  value={bankName}
                  onChange={(event) => setBankName(event.target.value)}
                  required
                  fullWidth
                  placeholder="e.g. HDFC Bank"
                  error={Boolean(errors.bankName)}
                  helperText={errors.bankName}
                />
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <TextField
                    label="Account number"
                    value={accountNumber}
                    onChange={(event) => setAccountNumber(event.target.value)}
                    fullWidth
                    error={Boolean(errors.accountNumber)}
                    helperText={errors.accountNumber}
                  />
                  <TextField
                    label="IFSC"
                    value={ifsc}
                    onChange={(event) => setIfsc(event.target.value.toUpperCase())}
                    fullWidth
                    placeholder="HDFC0001234"
                    error={Boolean(errors.ifsc)}
                    helperText={errors.ifsc}
                  />
                </Stack>
                <TextField
                  label="Branch"
                  value={branch}
                  onChange={(event) => setBranch(event.target.value)}
                  fullWidth
                  error={Boolean(errors.branch)}
                  helperText={errors.branch}
                />
              </>
            )}

            <TextField
              label="Notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              fullWidth
              multiline
              minRows={2}
              error={Boolean(errors.notes)}
              helperText={errors.notes}
            />

            {isEdit && (
              <TextField
                select
                label="Status"
                value={active ? 'active' : 'inactive'}
                onChange={(event) => setActive(event.target.value === 'active')}
                fullWidth
              >
                <MenuItem value="active">Active</MenuItem>
                <MenuItem value="inactive">Inactive</MenuItem>
              </TextField>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {isEdit ? 'Save changes' : 'Create account'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
