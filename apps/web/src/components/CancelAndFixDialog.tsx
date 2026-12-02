import { useState, type FormEvent } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { todayInIndia, type Voucher } from '@ledgerworks/domain';
import { ApiError, reverseVoucher } from '../api';

/**
 * Plain-English Cancel & Fix Entry dialog: explains clearly what will be reversed for audit trail,
 * records a compliant accounting reversal, and optionally opens a pre-filled draft copy to fix.
 */
export function CancelAndFixDialog({
  open,
  companyId,
  documentLabel,
  voucherId,
  voucherNumber,
  hasCopyFlow = true,
  onClose,
  onCompleted,
}: {
  open: boolean;
  companyId: string;
  documentLabel: string;
  voucherId: string;
  voucherNumber: string | null;
  hasCopyFlow?: boolean;
  onClose: () => void;
  onCompleted: (reversal: Voucher, openCopy: boolean) => void;
}) {
  const [reversalDate, setReversalDate] = useState<Dayjs | null>(() => dayjs(todayInIndia()));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function execute(openCopy: boolean) {
    const iso = reversalDate?.isValid() ? reversalDate.format('YYYY-MM-DD') : '';
    if (!iso) {
      setError('Choose a valid reversal date.');
      return;
    }
    if (!reason.trim()) {
      setError('Enter the reason so the audit log explains this correction.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const reversal = await reverseVoucher(companyId, voucherId, {
        reversalDate: iso,
        reason: reason.trim(),
      });
      setBusy(false);
      onCompleted(reversal, openCopy);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Could not reach the SAAMS Accountings server. Check your connection and try again.',
      );
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void execute(hasCopyFlow);
  }

  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      fullWidth
      maxWidth="sm"
      aria-labelledby="cancel-fix-title"
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle id="cancel-fix-title">Cancel &amp; Fix Entry — {documentLabel}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Alert severity="info">
              Because accounting entries are locked once Confirmed, SAAMS Accountings never silently
              deletes history. Confirming below will:
              <br />
              1. Record an audited reversal entry cancelling voucher{' '}
              <strong>{voucherNumber || 'for this document'}</strong>.
              {hasCopyFlow && (
                <>
                  <br />
                  2. Open a pre-filled draft copy so you can correct the mistake and save right
                  away.
                </>
              )}
            </Alert>
            {error && <Alert severity="error">{error}</Alert>}
            <DatePicker
              label="Reversal date"
              value={reversalDate}
              onChange={setReversalDate}
              format="DD/MM/YYYY"
              slotProps={{ textField: { required: true } }}
            />
            <TextField
              autoFocus
              required
              multiline
              minRows={2}
              label="Reason for cancelling / fixing"
              placeholder="e.g. Wrong unit rate billed or wrong tax code selected"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <Typography variant="caption" color="text.secondary">
              Both the original confirmed entry and its cancellation voucher remain linked in the
              audit trail.
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button type="button" onClick={onClose} disabled={busy}>
            Keep entry
          </Button>
          {hasCopyFlow && (
            <Button
              type="button"
              color="warning"
              onClick={() => void execute(false)}
              disabled={busy}
            >
              Cancel only (reverse)
            </Button>
          )}
          <Button type="submit" variant="contained" color="warning" disabled={busy}>
            {hasCopyFlow ? 'Cancel & Fix Entry' : 'Cancel entry (reverse)'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
