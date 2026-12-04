import { useCallback, useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import EditNoteIcon from '@mui/icons-material/EditNote';
import {
  can,
  EDIT_REQUEST_STATUS_LABELS,
  formatPaise,
  validateEditRequestDecision,
  type ApprovalDocumentType,
  type CompanySummary,
  type EditRequest,
  type EditRequestDecision,
} from '@ledgerworks/domain';
import { ApiError, decideEditRequest, listEditRequests } from '../../api';
import { RequestEditDialog } from './RequestEditDialog';

export interface EditRequestPanelProps {
  company: CompanySummary;
  documentType: ApprovalDocumentType;
  documentId: string;
  documentTitle: string;
  documentStatus: string;
  onChanged: () => void | Promise<void>;
  onRequestsLoaded?: (requests: EditRequest[]) => void;
}

const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

function chipColor(status: EditRequest['status']): 'warning' | 'success' | 'error' | 'default' {
  switch (status) {
    case 'pending':
      return 'warning';
    case 'approved':
      return 'success';
    case 'rejected':
      return 'error';
    case 'completed':
      return 'default';
  }
}

export function EditRequestPanel({
  company,
  documentType,
  documentId,
  documentTitle,
  documentStatus,
  onChanged,
  onRequestsLoaded,
}: EditRequestPanelProps) {
  const [requests, setRequests] = useState<EditRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const [decidingTarget, setDecidingTarget] = useState<{
    request: EditRequest;
    decision: EditRequestDecision;
  } | null>(null);
  const [decisionComment, setDecisionComment] = useState('');
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState(false);

  const canRequestEdit = can(company.role, 'accounting', 'edit');
  const canApprove = can(company.role, 'accounting', 'approve');
  const isProtectedStatus = documentStatus === 'approved' || documentStatus === 'posted';

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const rows = await listEditRequests(company.id, { documentType, documentId });
      setRequests(rows);
      onRequestsLoaded?.(rows);
    } catch (caught) {
      setLoadError(caught instanceof ApiError ? caught.message : UNREACHABLE);
    } finally {
      setLoading(false);
    }
  }, [company.id, documentType, documentId, onRequestsLoaded]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeRequest = requests.find(
    (item) => item.status === 'pending' || item.status === 'approved',
  );

  async function submitDecision() {
    if (!decidingTarget) return;
    const trimmed = decisionComment.trim();
    const problem = validateEditRequestDecision(decidingTarget.decision, trimmed);
    if (problem) {
      setDecisionError(problem);
      return;
    }
    setDeciding(true);
    setDecisionError(null);
    try {
      await decideEditRequest(
        company.id,
        decidingTarget.request.id,
        decidingTarget.decision,
        trimmed,
      );
      setDecidingTarget(null);
      setDecisionComment('');
      await load();
      await onChanged();
    } catch (caught) {
      setDecisionError(caught instanceof ApiError ? caught.message : UNREACHABLE);
    } finally {
      setDeciding(false);
    }
  }

  if (!isProtectedStatus && requests.length === 0 && !loading) {
    return null;
  }

  return (
    <Paper variant="outlined" sx={{ p: 3 }}>
      <Stack spacing={2}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
        >
          <Box>
            <Typography variant="h6" component="h2">
              Edit requests & change control
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Approved and posted entries stay locked until an Owner approves an edit request.
            </Typography>
          </Box>
          {isProtectedStatus && canRequestEdit && !activeRequest && (
            <Button
              variant="outlined"
              startIcon={<EditNoteIcon />}
              onClick={() => setDialogOpen(true)}
            >
              Request edit
            </Button>
          )}
        </Stack>

        {loadError && <Alert severity="error">{loadError}</Alert>}

        {company.role !== null && isProtectedStatus && !activeRequest && (
          <Alert severity="info">
            {documentStatus === 'posted'
              ? 'Why can’t I edit this directly? Confirmed entries are already in your accounts. Click Request edit above — once the Owner approves, Cancel & Fix Entry unlocks so you can safely reverse it and fix a pre-filled copy.'
              : 'Why can’t I edit this directly? Once approved by the Owner, entries stay locked to protect your books. Click Request edit above — once the Owner approves, it unlocks back to Draft.'}
          </Alert>
        )}

        {activeRequest?.status === 'pending' && (
          <Alert severity="info">
            An edit request from <strong>{activeRequest.requestedByName}</strong> is pending Owner
            approval. The current entry remains locked until the Owner decides.
          </Alert>
        )}

        {activeRequest?.status === 'approved' && (
          <Alert severity="success">
            {documentStatus === 'posted'
              ? 'Owner approved your edit request. Use Cancel & Fix Entry above to reverse this posted voucher once and re-enter the corrected entry.'
              : 'Owner approved this edit request. This entry is now unlocked for editing and resubmission.'}
          </Alert>
        )}

        {requests.length > 0 && (
          <Stack spacing={1.5}>
            {requests.map((item) => (
              <Paper key={item.id} variant="outlined" sx={{ p: 2, bgcolor: 'background.default' }}>
                <Stack spacing={1}>
                  <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={1}
                    sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
                  >
                    <Typography variant="subtitle2">
                      Requested by {item.requestedByName} ·{' '}
                      {when.format(new Date(item.requestedAt))}
                    </Typography>
                    <Chip
                      size="small"
                      label={EDIT_REQUEST_STATUS_LABELS[item.status]}
                      color={chipColor(item.status)}
                    />
                  </Stack>

                  <Typography variant="body2">
                    <strong>Reason:</strong> {item.reason}
                  </Typography>
                  <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                    <strong>Requested changes:</strong> {item.requestedChanges}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Original snapshot: {item.originalSnapshot.status.toUpperCase()} ·{' '}
                    {formatPaise(item.originalSnapshot.amountPaise)}
                    {item.originalSnapshot.documentDate
                      ? ` · Dated ${item.originalSnapshot.documentDate}`
                      : ''}
                  </Typography>

                  {item.decidedAt && (
                    <>
                      <Divider />
                      <Typography variant="caption" color="text.secondary">
                        {item.status === 'rejected' ? 'Rejected' : 'Approved'} by{' '}
                        {item.decidedByName ?? 'Owner'} on {when.format(new Date(item.decidedAt))}
                        {item.decisionComment ? ` — "${item.decisionComment}"` : ''}
                      </Typography>
                    </>
                  )}

                  {item.completedAt && (
                    <Typography variant="caption" color="text.secondary">
                      Completed on {when.format(new Date(item.completedAt))}
                    </Typography>
                  )}

                  {item.status === 'pending' && canApprove && (
                    <Stack direction="row" spacing={1} sx={{ pt: 0.5 }}>
                      <Button
                        size="small"
                        variant="contained"
                        color="success"
                        onClick={() => {
                          setDecidingTarget({ request: item, decision: 'approve' });
                          setDecisionComment('');
                          setDecisionError(null);
                        }}
                      >
                        Approve edit request
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        color="error"
                        onClick={() => {
                          setDecidingTarget({ request: item, decision: 'reject' });
                          setDecisionComment('');
                          setDecisionError(null);
                        }}
                      >
                        Reject edit request
                      </Button>
                    </Stack>
                  )}
                </Stack>
              </Paper>
            ))}
          </Stack>
        )}
      </Stack>

      <RequestEditDialog
        open={dialogOpen}
        companyId={company.id}
        documentType={documentType}
        documentId={documentId}
        documentTitle={documentTitle}
        isPosted={documentStatus === 'posted'}
        onClose={() => setDialogOpen(false)}
        onSubmitted={async () => {
          await load();
          await onChanged();
        }}
      />

      <Dialog
        open={Boolean(decidingTarget)}
        onClose={deciding ? undefined : () => setDecidingTarget(null)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>
          {decidingTarget?.decision === 'approve' ? 'Approve edit request?' : 'Reject edit request'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            <DialogContentText>
              {decidingTarget?.decision === 'approve'
                ? documentStatus === 'posted'
                  ? 'Approving unlocks a single reversal (Cancel & Fix Entry) so the Accountant can correct and resubmit this posted entry.'
                  : 'Approving unlocks this approved entry back to Draft so the Accountant can modify and resubmit it for approval.'
                : 'Explain why this edit request is being rejected.'}
            </DialogContentText>
            <TextField
              label={
                decidingTarget?.decision === 'approve' ? 'Comment (optional)' : 'Rejection reason'
              }
              value={decisionComment}
              onChange={(event) => {
                setDecisionComment(event.target.value);
                setDecisionError(null);
              }}
              required={decidingTarget?.decision === 'reject'}
              multiline
              minRows={2}
              fullWidth
              autoFocus
              error={Boolean(decisionError)}
              helperText={decisionError}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDecidingTarget(null)} disabled={deciding}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color={decidingTarget?.decision === 'approve' ? 'success' : 'error'}
            disabled={deciding}
            onClick={() => void submitDecision()}
          >
            {deciding
              ? 'Saving…'
              : decidingTarget?.decision === 'approve'
                ? 'Approve edit request'
                : 'Reject edit request'}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
