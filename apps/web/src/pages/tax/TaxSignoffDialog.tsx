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
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  normalizeTaxSignoffInput,
  todayInIndia,
  validateTaxSignoffInput,
  type TaxSignoffState,
} from '@ledgerworks/domain';
import { ApiError, recordTaxSignoff } from '../../api';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const toIso = (value: Dayjs | null) => (value && value.isValid() ? value.format('YYYY-MM-DD') : '');

export interface TaxSignoffDialogProps {
  companyId: string;
  onClose: () => void;
  onSignedOff: (next: TaxSignoffState) => void;
}

export function TaxSignoffDialog({ companyId, onClose, onSignedOff }: TaxSignoffDialogProps) {
  const [caName, setCaName] = useState('');
  const [caMembershipNumber, setCaMembershipNumber] = useState('');
  const [reviewDate, setReviewDate] = useState<Dayjs | null>(() => dayjs(todayInIndia()));
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();

    const input = normalizeTaxSignoffInput({
      caName,
      caMembershipNumber,
      reviewDate: toIso(reviewDate),
      notes,
    });
    const localErrors = validateTaxSignoffInput(input);
    if (Object.keys(localErrors).length > 0) {
      setErrors(localErrors);
      setError(null);
      return;
    }

    setSaving(true);
    setErrors({});
    setError(null);
    try {
      const updated = await recordTaxSignoff(companyId, input);
      onSignedOff(updated);
    } catch (failure) {
      if (failure instanceof ApiError) {
        setErrors(failure.fieldErrors);
        setError(Object.keys(failure.fieldErrors).length === 0 ? failure.message : null);
      } else {
        setError(UNREACHABLE);
      }
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <DialogTitle>Record CA tax configuration sign-off</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField
              label="Chartered accountant name"
              required
              autoFocus
              fullWidth
              value={caName}
              onChange={(event) => setCaName(event.target.value)}
              placeholder="e.g. CA Meera Deshmukh"
              error={Boolean(errors.caName)}
              helperText={errors.caName ?? 'Full name of the reviewing chartered accountant.'}
            />
            <TextField
              label="ICAI membership number"
              fullWidth
              value={caMembershipNumber}
              onChange={(event) => setCaMembershipNumber(event.target.value)}
              placeholder="e.g. 142857"
              error={Boolean(errors.caMembershipNumber)}
              helperText={errors.caMembershipNumber ?? 'Optional ICAI membership number.'}
            />
            <DatePicker
              label="Review date"
              value={reviewDate}
              onChange={setReviewDate}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  required: true,
                  fullWidth: true,
                  error: Boolean(errors.reviewDate),
                  helperText:
                    errors.reviewDate ?? 'Date the chartered accountant completed the review.',
                },
              }}
            />
            <TextField
              label="Review notes"
              fullWidth
              multiline
              minRows={3}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="e.g. Verified GST slabs and 194C/194J TDS thresholds for FY 2026-27"
              error={Boolean(errors.notes)}
              helperText={errors.notes ?? 'Optional scope and observations from the CA review.'}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {saving ? 'Recording…' : 'Record sign-off'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
