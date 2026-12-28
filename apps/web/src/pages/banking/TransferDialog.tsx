import { useMemo, useState, type FormEvent } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  TRANSFER_PAYMENT_MODES,
  formatPaise,
  paymentModeLabel,
  rupeesToPaise,
  todayInIndia,
  transferReferenceLabel,
  validateAccountTransfer,
  type AccountTransfer,
  type AccountTransferInput,
  type BankAccount,
  type PaymentMode,
} from '@ledgerworks/domain';
import { ApiError, createAccountTransfer } from '../../api';
import { DuplicateChequeAlert, useDuplicateChequeCheck } from './DuplicateChequeAlert';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');

export function TransferDialog({
  companyId,
  accounts,
  initialFromAccountId,
  onClose,
  onSaved,
}: {
  companyId: string;
  accounts: BankAccount[];
  initialFromAccountId?: string;
  onClose: () => void;
  onSaved: (saved: AccountTransfer) => void;
}) {
  const activeAccounts = useMemo(() => accounts.filter((account) => account.active), [accounts]);

  const [fromAccountId, setFromAccountId] = useState(() =>
    initialFromAccountId && activeAccounts.some((account) => account.id === initialFromAccountId)
      ? initialFromAccountId
      : '',
  );
  const [toAccountId, setToAccountId] = useState('');
  const [transferDate, setTransferDate] = useState<Dayjs | null>(() => dayjs(todayInIndia()));
  const [amountRupees, setAmountRupees] = useState('');
  const [mode, setMode] = useState<PaymentMode>('bank_transfer');
  const [reference, setReference] = useState('');
  const [chequeDate, setChequeDate] = useState<Dayjs | null>(null);
  const [bankReference, setBankReference] = useState('');
  const [narration, setNarration] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const toAccountOptions = useMemo(
    () => activeAccounts.filter((account) => account.id !== fromAccountId),
    [activeAccounts, fromAccountId],
  );

  const selectedFromAccount = useMemo(
    () => activeAccounts.find((account) => account.id === fromAccountId) ?? null,
    [activeAccounts, fromAccountId],
  );

  const duplicateCheck = useDuplicateChequeCheck({
    companyId,
    mode,
    ledgerId: selectedFromAccount?.ledgerId ?? '',
    chequeNumber: reference,
    direction: 'issued',
  });

  function handleFromAccountChange(nextId: string) {
    setFromAccountId(nextId);
    if (toAccountId === nextId) {
      setToAccountId('');
    }
    setErrors((current) => ({ ...current, fromAccountId: '', form: '' }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedPaise = amountRupees.trim() ? rupeesToPaise(amountRupees) : 0;
    const chequeDateIso =
      mode === 'cheque' && chequeDate
        ? chequeDate.isValid()
          ? chequeDate.format('YYYY-MM-DD')
          : 'invalid'
        : null;
    const input: AccountTransferInput = {
      transferDate: toIso(transferDate),
      fromAccountId,
      toAccountId,
      amountPaise: Number.isSafeInteger(parsedPaise) ? parsedPaise : -1,
      mode,
      reference,
      bankReference: mode === 'cheque' ? bankReference.trim() : '',
      chequeDate: chequeDateIso,
      narration,
    };

    const fieldErrors = validateAccountTransfer(input);
    if (!Number.isSafeInteger(parsedPaise)) {
      fieldErrors.amountPaise = 'Enter a valid amount in rupees.';
    }
    if (Object.keys(fieldErrors).length > 0) {
      setErrors({
        ...fieldErrors,
        form: 'Check the highlighted fields.',
      });
      return;
    }

    const okToProceed = await duplicateCheck.verifyBeforeSubmit();
    if (!okToProceed) {
      setErrors({
        form: 'Duplicate cheque number detected. Tick the confirmation box or enter a different cheque number.',
      });
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const saved = await createAccountTransfer(companyId, input);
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
    <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>Transfer funds</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <DialogContentText>
              Move funds between active cash, petty cash, and bank accounts with a balanced journal
              voucher.
            </DialogContentText>

            {errors.form && <Alert severity="error">{errors.form}</Alert>}

            <TextField
              select
              label="From account"
              value={fromAccountId}
              onChange={(event) => handleFromAccountChange(event.target.value)}
              required
              fullWidth
              error={Boolean(errors.fromAccountId)}
              helperText={errors.fromAccountId}
            >
              {activeAccounts.map((account) => (
                <MenuItem key={account.id} value={account.id}>
                  {`${account.name} (${formatPaise(account.currentBalancePaise)})`}
                </MenuItem>
              ))}
            </TextField>

            <TextField
              select
              label="To account"
              value={toAccountId}
              onChange={(event) => {
                setToAccountId(event.target.value);
                setErrors((current) => ({ ...current, toAccountId: '', form: '' }));
              }}
              required
              fullWidth
              error={Boolean(errors.toAccountId)}
              helperText={errors.toAccountId}
            >
              {toAccountOptions.map((account) => (
                <MenuItem key={account.id} value={account.id}>
                  {`${account.name} (${formatPaise(account.currentBalancePaise)})`}
                </MenuItem>
              ))}
            </TextField>

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <DatePicker
                label="Transfer date"
                value={transferDate}
                onChange={(next) => {
                  setTransferDate(next);
                  setErrors((current) => ({ ...current, transferDate: '', form: '' }));
                }}
                format="DD/MM/YYYY"
                slotProps={{
                  textField: {
                    required: true,
                    error: Boolean(errors.transferDate),
                    helperText: errors.transferDate,
                    sx: { flex: 1 },
                  },
                }}
              />

              <TextField
                label="Amount (INR)"
                value={amountRupees}
                onChange={(event) => {
                  setAmountRupees(event.target.value);
                  setErrors((current) => ({ ...current, amountPaise: '', form: '' }));
                }}
                required
                placeholder="0.00"
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                error={Boolean(errors.amountPaise)}
                helperText={
                  errors.amountPaise ||
                  (selectedFromAccount
                    ? `Source balance: ${formatPaise(selectedFromAccount.currentBalancePaise)}`
                    : undefined)
                }
                sx={{ flex: 1 }}
              />
            </Stack>

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                select
                label="Payment mode"
                value={mode}
                onChange={(event) => {
                  const nextMode = event.target.value as PaymentMode;
                  setMode(nextMode);
                  if (nextMode !== 'cheque') {
                    setChequeDate(null);
                    setBankReference('');
                  }
                  setErrors((current) => ({
                    ...current,
                    mode: '',
                    reference: '',
                    chequeDate: '',
                    bankReference: '',
                    form: '',
                  }));
                }}
                required
                error={Boolean(errors.mode)}
                helperText={errors.mode}
                sx={{ minWidth: { xs: 0, sm: 190 } }}
              >
                {TRANSFER_PAYMENT_MODES.map((option) => (
                  <MenuItem key={option} value={option}>
                    {paymentModeLabel(option)}
                  </MenuItem>
                ))}
              </TextField>

              <TextField
                label={transferReferenceLabel(mode)}
                value={reference}
                onChange={(event) => {
                  setReference(event.target.value);
                  setErrors((current) => ({ ...current, reference: '', form: '' }));
                }}
                required
                placeholder={mode === 'cheque' ? 'e.g. CHQ-001234' : 'e.g. NEFT-TRF-01'}
                error={Boolean(errors.reference)}
                helperText={errors.reference}
                sx={{ flex: 1 }}
              />
            </Stack>

            {mode === 'cheque' && (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <DatePicker
                  label="Cheque date"
                  value={chequeDate}
                  onChange={(next) => {
                    setChequeDate(next);
                    setErrors((current) => ({ ...current, chequeDate: '', form: '' }));
                  }}
                  format="DD/MM/YYYY"
                  slotProps={{
                    textField: {
                      error: Boolean(errors.chequeDate),
                      helperText: errors.chequeDate ?? 'Optional',
                      sx: { flex: 1 },
                    },
                  }}
                />
                <TextField
                  label="Bank reference"
                  value={bankReference}
                  onChange={(event) => {
                    setBankReference(event.target.value);
                    setErrors((current) => ({ ...current, bankReference: '', form: '' }));
                  }}
                  error={Boolean(errors.bankReference)}
                  helperText={errors.bankReference ?? 'Optional'}
                  sx={{ flex: 1 }}
                />
              </Stack>
            )}

            <DuplicateChequeAlert
              checkResult={duplicateCheck.checkResult}
              confirmed={duplicateCheck.confirmed}
              onConfirmChange={duplicateCheck.setConfirmed}
              error={duplicateCheck.duplicateError}
            />

            <TextField
              label="Narration"
              value={narration}
              onChange={(event) => setNarration(event.target.value)}
              fullWidth
              multiline
              minRows={2}
              error={Boolean(errors.narration)}
              helperText={errors.narration || 'Optional — leave blank to auto-describe.'}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Record transfer
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
