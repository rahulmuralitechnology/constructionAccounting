import { useState, type FormEvent, type ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import {
  BANK_ACCOUNT_TYPES,
  BANK_ACCOUNT_TYPE_LABELS,
  defaultLedgerOpeningBalanceType,
  inferCashBankAccountTypeForLedger,
  OPENING_BALANCE_TYPES,
  rupeesToPaise,
  validateLedger,
  type BankAccountType,
  type Ledger,
  type LedgerGroup,
  type OpeningBalanceType,
  type TaxCode,
} from '@ledgerworks/domain';
import { ApiError, createLedger, createLedgerGroup } from '../../api';
import { GroupSelect } from './GroupSelect';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const toErrors = (error: unknown): Record<string, string> =>
  error instanceof ApiError ? { ...error.fieldErrors, form: error.message } : { form: UNREACHABLE };

/** Shared form dialog: a name field plus a group picker. */
function NameAndGroupDialog({
  title,
  nameLabel,
  groupLabel,
  submitLabel,
  groups,
  initialGroupId,
  initialName,
  groupField,
  extraFields,
  onSubmit,
  onClose,
}: {
  title: string;
  nameLabel: string;
  groupLabel: string;
  submitLabel: string;
  groups: LedgerGroup[];
  initialGroupId: string;
  initialName?: string;
  groupField: 'groupId' | 'parentId';
  extraFields?: ReactNode;
  onSubmit: (name: string, groupId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initialName ?? '');
  const [groupId, setGroupId] = useState(initialGroupId);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    setSaving(true);
    setErrors({});
    try {
      await onSubmit(name, groupId);
    } catch (error) {
      setErrors(toErrors(error));
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            <TextField
              label={nameLabel}
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              autoFocus
              fullWidth
              error={Boolean(errors.name)}
              helperText={errors.name}
            />
            <GroupSelect
              label={groupLabel}
              groups={groups}
              value={groupId}
              onChange={setGroupId}
              error={errors[groupField]}
            />
            {extraFields}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {submitLabel}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

/** New ledgers go under the chosen group, or the Assets group when none is chosen. */
export function NewLedgerDialog({
  companyId,
  groups,
  initialGroupId,
  initialName,
  title = 'New ledger',
  submitLabel = 'Create ledger',
  onClose,
  onCreated,
}: {
  companyId: string;
  groups: LedgerGroup[];
  taxCodes?: TaxCode[];
  initialGroupId?: string;
  initialName?: string;
  title?: string;
  submitLabel?: string;
  onClose: () => void;
  onCreated: (ledger: Ledger) => void;
}) {
  const assets = groups.find((group) => group.isPrimary && group.nature === 'asset');
  const resolvedInitialGroupId = initialGroupId ?? assets?.id ?? '';
  const initialGroup = groups.find((group) => group.id === resolvedInitialGroupId);

  const [name, setName] = useState(initialName ?? '');
  const [groupId, setGroupId] = useState(resolvedInitialGroupId);
  const [openingBalance, setOpeningBalance] = useState('');
  const [openingBalanceType, setOpeningBalanceType] = useState<OpeningBalanceType>(() =>
    defaultLedgerOpeningBalanceType(initialGroup?.nature ?? 'asset'),
  );
  const [balanceTypeTouched, setBalanceTypeTouched] = useState(false);
  const [registerBankAccountChoice, setRegisterBankAccountChoice] = useState<boolean | null>(null);
  const [bankAccountTypeOverride, setBankAccountTypeOverride] = useState<BankAccountType | null>(
    null,
  );
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [saving, setSaving] = useState(false);

  const selectedGroup = groups.find((group) => group.id === groupId);
  const inferredBankType = selectedGroup
    ? inferCashBankAccountTypeForLedger(
        { name, nature: selectedGroup.nature, groupId },
        groups,
      )
    : null;
  const effectiveRegisterBankAccount =
    inferredBankType !== null && (registerBankAccountChoice ?? true);
  const effectiveBankAccountType: BankAccountType =
    bankAccountTypeOverride ?? inferredBankType ?? 'cash';

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();

    const openingBalancePaise = openingBalance.trim() ? rupeesToPaise(openingBalance) : 0;
    const localErrors: Record<string, string> = {
      ...validateLedger({
        name: name.trim(),
        groupId,
        openingBalancePaise: Number.isSafeInteger(openingBalancePaise) ? openingBalancePaise : -1,
        openingBalanceType,
      }),
    };
    if (!Number.isSafeInteger(openingBalancePaise)) {
      localErrors.openingBalancePaise = 'Enter a valid amount in rupees.';
    }
    if (Object.keys(localErrors).length > 0) {
      setErrors({ ...localErrors, form: 'Check the highlighted fields.' });
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const created = await createLedger(companyId, {
        name: name.trim(),
        groupId,
        defaultTaxCodeId: null,
        ...(openingBalancePaise > 0 ? { openingBalancePaise, openingBalanceType } : {}),
        ...(effectiveRegisterBankAccount
          ? { registerBankAccount: true, bankAccountType: effectiveBankAccountType }
          : {}),
      });
      onCreated(created);
    } catch (error) {
      setErrors(toErrors(error));
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            <TextField
              label="Ledger name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setErrors((current) => ({ ...current, name: undefined }));
              }}
              required
              autoFocus
              fullWidth
              error={Boolean(errors.name)}
              helperText={errors.name}
            />
            <GroupSelect
              label="Group"
              groups={groups}
              value={groupId}
              onChange={(nextGroupId) => {
                setGroupId(nextGroupId);
                setErrors((current) => ({ ...current, groupId: undefined }));
                if (!balanceTypeTouched) {
                  const chosen = groups.find((group) => group.id === nextGroupId);
                  if (chosen) {
                    setOpeningBalanceType(defaultLedgerOpeningBalanceType(chosen.nature));
                  }
                }
              }}
              error={errors.groupId}
            />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="Opening balance (₹)"
                value={openingBalance}
                onChange={(event) => {
                  setOpeningBalance(event.target.value);
                  setErrors((current) => ({ ...current, openingBalancePaise: undefined }));
                }}
                fullWidth
                placeholder="0.00"
                slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
                error={Boolean(errors.openingBalancePaise)}
                helperText={errors.openingBalancePaise ?? 'Optional. Defaults to ₹0.00.'}
              />
              <TextField
                select
                label="Balance type"
                value={openingBalanceType}
                onChange={(event) => {
                  setOpeningBalanceType(event.target.value as OpeningBalanceType);
                  setBalanceTypeTouched(true);
                  setErrors((current) => ({ ...current, openingBalanceType: undefined }));
                }}
                sx={{ minWidth: { sm: 170 } }}
                error={Boolean(errors.openingBalanceType)}
                helperText={
                  errors.openingBalanceType ??
                  (openingBalanceType === 'debit' ? 'Debit balance (Dr)' : 'Credit balance (Cr)')
                }
              >
                {OPENING_BALANCE_TYPES.map((option) => (
                  <MenuItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
            {inferredBankType !== null && (
              <Stack spacing={1.5}>
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={effectiveRegisterBankAccount}
                      onChange={(event) => setRegisterBankAccountChoice(event.target.checked)}
                    />
                  }
                  label="Also track in Cash & Bank Accounts (shows in Cash Position & Fund Transfers)"
                />
                {effectiveRegisterBankAccount && (
                  <TextField
                    select
                    label="Account type"
                    value={effectiveBankAccountType}
                    onChange={(event) =>
                      setBankAccountTypeOverride(event.target.value as BankAccountType)
                    }
                    sx={{ maxWidth: { sm: 220 } }}
                  >
                    {BANK_ACCOUNT_TYPES.map((type) => (
                      <MenuItem key={type} value={type}>
                        {BANK_ACCOUNT_TYPE_LABELS[type]}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              </Stack>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {submitLabel}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

export function NewGroupDialog({
  companyId,
  groups,
  onClose,
  onCreated,
}: {
  companyId: string;
  groups: LedgerGroup[];
  onClose: () => void;
  onCreated: () => void;
}) {
  return (
    <NameAndGroupDialog
      title="New group"
      nameLabel="Group name"
      groupLabel="Under"
      submitLabel="Create group"
      groups={groups}
      initialGroupId=""
      groupField="parentId"
      onClose={onClose}
      onSubmit={async (name, parentId) => {
        await createLedgerGroup(companyId, { name, parentId });
        onCreated();
      }}
    />
  );
}
