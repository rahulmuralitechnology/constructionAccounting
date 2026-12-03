import { useEffect, useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import {
  approvalDocumentLabel,
  validateCreateEditRequest,
  type ApprovalDocumentType,
  type EditRequest,
} from '@ledgerworks/domain';
import { ApiError, createEditRequest } from '../../api';

export interface RequestEditDialogProps {
  open: boolean;
  companyId: string;
  documentType: ApprovalDocumentType;
  documentId: string;
  documentTitle: string;
  isPosted?: boolean;
  onClose: () => void;
  onSubmitted: (editRequest: EditRequest) => void | Promise<void>;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function RequestEditDialog({
  open,
  companyId,
  documentType,
  documentId,
  documentTitle,
  isPosted = false,
  onClose,
  onSubmitted,
}: RequestEditDialogProps) {
  const [reason, setReason] = useState('');
  const [requestedChanges, setRequestedChanges] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setRequestedChanges('');
      setErrors({});
      setServerError(null);
      setSubmitting(false);
    }
  }, [open, documentId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedReason = reason.trim();
    const trimmedChanges = requestedChanges.trim();
    const fieldErrors = validateCreateEditRequest({
      reason: trimmedReason,
      requestedChanges: trimmedChanges,
    });
    setErrors(fieldErrors);
    setServerError(null);
    if (Object.keys(fieldErrors).length > 0) return;

    setSubmitting(true);
    try {
      const created = await createEditRequest(companyId, {
        documentType,
        documentId,
        reason: trimmedReason,
        requestedChanges: trimmedChanges,
      });
      await onSubmitted(created);
      onClose();
    } catch (caught) {
      if (caught instanceof ApiError) {
        setErrors(caught.fieldErrors);
        setServerError(Object.keys(caught.fieldErrors).length > 0 ? null : caught.message);
      } else {
        setServerError(UNREACHABLE);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onClose={submitting ? undefined : onClose} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>Request edit for {documentTitle}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ mt: 0.5 }}>
            <DialogContentText>
              This {approvalDocumentLabel(documentType).toLowerCase()} is{' '}
              {isPosted ? 'posted' : 'approved'} and protected. Submit an edit request to the Owner
              explaining what needs to change. Until approved, the existing entry stays unchanged.
            </DialogContentText>
            {serverError && <Alert severity="error">{serverError}</Alert>}
            <TextField
              label="Reason for edit"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              required
              fullWidth
              autoFocus
              error={Boolean(errors.reason)}
              helperText={errors.reason ?? 'Why this entry needs to be changed.'}
            />
            <TextField
              label="Requested changes"
              value={requestedChanges}
              onChange={(event) => setRequestedChanges(event.target.value)}
              required
              fullWidth
              multiline
              minRows={3}
              error={Boolean(errors.requestedChanges)}
              helperText={
                errors.requestedChanges ??
                'Describe the exact amounts, accounts, dates, tax details, or narration changes required.'
              }
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={submitting}>
            {submitting ? 'Submitting…' : 'Submit edit request'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
