import { useState } from 'react';
import { Link as RouterLink, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import {
  EDIT_REQUEST_STATUS_LABELS,
  formatPaise,
  validateEditRequestDecision,
  type EditRequest,
  type EditRequestDecision,
} from '@ledgerworks/domain';
import { ApiError, decideEditRequest } from '../../api';

const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const COLORS = {
  pending: 'warning',
  approved: 'success',
  rejected: 'error',
  completed: 'default',
} as const;

/** Requests to change data already on a client bill, newest first; the Owner decides each one. */
export function EditRequestList({
  requests,
  canDecide,
}: {
  requests: EditRequest[];
  canDecide: boolean;
}) {
  const revalidator = useRevalidator();
  const [target, setTarget] = useState<{
    request: EditRequest;
    decision: EditRequestDecision;
  } | null>(null);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function open(request: EditRequest, decision: EditRequestDecision) {
    setTarget({ request, decision });
    setComment('');
    setError(null);
  }

  async function confirm() {
    if (!target) return;
    const problem = validateEditRequestDecision(target.decision, comment.trim());
    if (problem) return setError(problem);
    setBusy(true);
    try {
      await decideEditRequest(
        target.request.companyId,
        target.request.id,
        target.decision,
        comment.trim(),
      );
      setTarget(null);
      await revalidator.revalidate();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not reach the server.');
    } finally {
      setBusy(false);
    }
  }

  if (requests.length === 0) {
    return <Alert severity="success">No edit requests.</Alert>;
  }
  return (
    <Stack spacing={2}>
      {requests.map((item) => {
        const { projectId, partyId } = item.originalSnapshot;
        return (
          <Paper key={item.id} variant="outlined" sx={{ p: 2.5 }}>
            <Stack spacing={1}>
              <Stack
                direction="row"
                spacing={1}
                useFlexGap
                sx={{ flexWrap: 'wrap', alignItems: 'center' }}
              >
                {item.companyCode && <Chip size="small" label={item.companyCode} />}
                <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
                  {item.documentTitle}
                </Typography>
                <Chip
                  size="small"
                  color={COLORS[item.status]}
                  label={EDIT_REQUEST_STATUS_LABELS[item.status]}
                />
              </Stack>
              <Typography variant="caption" color="text.secondary">
                {`Requested by ${item.requestedByName} · ${when.format(new Date(item.requestedAt))} · Closing balance ${formatPaise(item.originalSnapshot.amountPaise)}`}
              </Typography>
              <Typography variant="body2">
                <strong>Reason:</strong> {item.reason}
              </Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                <strong>Requested changes:</strong> {item.requestedChanges}
              </Typography>
              {item.decidedAt && (
                <Typography variant="body2" color="text.secondary">
                  {`${item.status === 'rejected' ? 'Rejected' : 'Approved'} by ${item.decidedByName ?? 'Owner'} · ${when.format(new Date(item.decidedAt))}${item.decisionComment ? ` — ${item.decisionComment}` : ''}`}
                </Typography>
              )}
              <Stack direction="row" spacing={1}>
                {item.status === 'pending' && canDecide && (
                  <>
                    <Button
                      size="small"
                      variant="contained"
                      color="success"
                      onClick={() => open(item, 'approve')}
                    >
                      Approve edit
                    </Button>
                    <Button
                      size="small"
                      variant="outlined"
                      color="error"
                      onClick={() => open(item, 'reject')}
                    >
                      Reject edit
                    </Button>
                  </>
                )}
                <Button
                  size="small"
                  component={RouterLink}
                  to={`/c/${item.companyId}/${projectId ? `projects/${projectId}` : `parties/${partyId ?? ''}`}`}
                >
                  {projectId ? 'Open project' : 'Open client'}
                </Button>
              </Stack>
            </Stack>
          </Paper>
        );
      })}
      <Dialog
        open={target !== null}
        onClose={() => !busy && setTarget(null)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>
          {target?.decision === 'approve' ? 'Approve edit?' : 'Reject edit?'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            <DialogContentText>
              {target?.decision === 'approve'
                ? `${target.request.documentTitle} is unlocked for changes until the bill is updated.`
                : target?.request.documentTitle}
            </DialogContentText>
            <TextField
              label={target?.decision === 'approve' ? 'Comment (optional)' : 'Reason'}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              multiline
              minRows={2}
              fullWidth
              error={Boolean(error)}
              helperText={error}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTarget(null)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="contained" disabled={busy} onClick={() => void confirm()}>
            Confirm
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
