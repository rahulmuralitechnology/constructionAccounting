import { useMemo, useState } from 'react';
import { Link as RouterLink, useLoaderData, useRevalidator, useSearchParams } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import CheckIcon from '@mui/icons-material/Check';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import {
  APPROVAL_ACTION_LABELS,
  APPROVAL_STATUS_LABELS,
  approvalDocumentLabel,
  EDIT_REQUEST_STATUS_LABELS,
  formatPaise,
  validateDecision,
  validateEditRequestDecision,
  type ApprovalDecision,
  type CompanySummary,
  type EditRequest,
  type EditRequestDecision,
} from '@ledgerworks/domain';
import {
  ApiError,
  decideApproval,
  decideEditRequest,
  type OwnerApprovalEntry,
  type OwnerApprovalsResponse,
} from '../../api';
import { APPROVAL_DOCUMENT_PATHS, type ApprovalsTabKey } from './ApprovalsPage';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface OwnerApprovalsData {
  companies: CompanySummary[];
  approvals: OwnerApprovalsResponse;
}

const TAB_KEYS: readonly ApprovalsTabKey[] = [
  'pending-entries',
  'edit-requests',
  'approved',
  'rejected',
  'edit-history',
];

const dateTimeFmt = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export function OwnerApprovalsPage() {
  const { companies, approvals } = useLoaderData() as OwnerApprovalsData;
  const revalidator = useRevalidator();
  const [searchParams, setSearchParams] = useSearchParams();
  const [companyFilter, setCompanyFilter] = useState<string>('all');
  const [notice, setNotice] = useState<string | null>(null);

  const [entryDecisionTarget, setEntryDecisionTarget] = useState<{
    entry: OwnerApprovalEntry;
    decision: ApprovalDecision;
  } | null>(null);
  const [editDecisionTarget, setEditDecisionTarget] = useState<{
    request: EditRequest;
    decision: EditRequestDecision;
  } | null>(null);
  const [comment, setComment] = useState('');
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState(false);

  const rawTab = searchParams.get('tab') as ApprovalsTabKey | null;
  const activeTab: ApprovalsTabKey =
    rawTab && TAB_KEYS.includes(rawTab) ? rawTab : 'pending-entries';

  const filteredEntries = useMemo(
    () =>
      companyFilter === 'all'
        ? approvals.entries
        : approvals.entries.filter((item) => item.companyId === companyFilter),
    [approvals.entries, companyFilter],
  );
  const filteredEdits = useMemo(
    () =>
      companyFilter === 'all'
        ? approvals.editRequests
        : approvals.editRequests.filter((item) => item.companyId === companyFilter),
    [approvals.editRequests, companyFilter],
  );

  const pendingEntries = useMemo(
    () => filteredEntries.filter((item) => item.status === 'pending'),
    [filteredEntries],
  );
  const approvedEntries = useMemo(
    () => filteredEntries.filter((item) => item.status === 'approved'),
    [filteredEntries],
  );
  const rejectedEntries = useMemo(
    () =>
      filteredEntries.filter((item) => item.status === 'rejected' || item.status === 'returned'),
    [filteredEntries],
  );
  const pendingEdits = useMemo(
    () => filteredEdits.filter((item) => item.status === 'pending'),
    [filteredEdits],
  );
  const decidedEdits = useMemo(
    () => filteredEdits.filter((item) => item.status !== 'pending'),
    [filteredEdits],
  );

  async function submitDecision() {
    const trimmed = comment.trim();
    if (entryDecisionTarget) {
      const problem = validateDecision(entryDecisionTarget.decision, trimmed);
      if (problem) {
        setDecisionError(problem);
        return;
      }
      setDeciding(true);
      try {
        await decideApproval(
          entryDecisionTarget.entry.companyId,
          entryDecisionTarget.entry.id,
          entryDecisionTarget.decision,
          trimmed,
        );
        setNotice(`Updated "${entryDecisionTarget.entry.title}".`);
        setEntryDecisionTarget(null);
        setComment('');
        await revalidator.revalidate();
      } catch (caught) {
        setDecisionError(caught instanceof ApiError ? caught.message : 'Decision failed.');
      } finally {
        setDeciding(false);
      }
      return;
    }

    if (editDecisionTarget) {
      const problem = validateEditRequestDecision(editDecisionTarget.decision, trimmed);
      if (problem) {
        setDecisionError(problem);
        return;
      }
      setDeciding(true);
      try {
        await decideEditRequest(
          editDecisionTarget.request.companyId,
          editDecisionTarget.request.id,
          editDecisionTarget.decision,
          trimmed,
        );
        setNotice(`Updated edit request for "${editDecisionTarget.request.documentTitle}".`);
        setEditDecisionTarget(null);
        setComment('');
        await revalidator.revalidate();
      } catch (caught) {
        setDecisionError(caught instanceof ApiError ? caught.message : 'Decision failed.');
      } finally {
        setDeciding(false);
      }
    }
  }

  const displayedEntries =
    activeTab === 'approved'
      ? approvedEntries
      : activeTab === 'rejected'
        ? rejectedEntries
        : pendingEntries;
  const displayedEdits = activeTab === 'edit-requests' ? pendingEdits : decidedEdits;

  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-end' } }}
        >
          <Box>
            <Typography variant="h4" component="h1">
              Owner approvals
            </Typography>
            <PageHelpLine />
            <Typography variant="body2" color="text.secondary">
              Central approval center across all companies for accounting entries and edit requests.
            </Typography>
          </Box>
          <TextField
            select
            size="small"
            label="Filter by company"
            value={companyFilter}
            onChange={(event) => setCompanyFilter(event.target.value)}
            sx={{ minWidth: { xs: 0, sm: 260 } }}
          >
            <MenuItem value="all">All active companies ({companies.length})</MenuItem>
            {companies.map((c) => (
              <MenuItem key={c.id} value={c.id}>
                {c.code} · {c.legalName}
              </MenuItem>
            ))}
          </TextField>
        </Stack>

        <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
          <Tabs
            value={activeTab}
            onChange={(_event, next: ApprovalsTabKey) => {
              setSearchParams(next === 'pending-entries' ? {} : { tab: next }, { replace: true });
            }}
            variant="scrollable"
            scrollButtons="auto"
            aria-label="Owner approval sections"
          >
            <Tab value="pending-entries" label={`Pending Entries (${pendingEntries.length})`} />
            <Tab value="edit-requests" label={`Pending Edit Requests (${pendingEdits.length})`} />
            <Tab value="approved" label={`Approved (${approvedEntries.length})`} />
            <Tab value="rejected" label={`Rejected (${rejectedEntries.length})`} />
            <Tab value="edit-history" label={`Edit Request History (${decidedEdits.length})`} />
          </Tabs>
        </Box>

        {(activeTab === 'pending-entries' ||
          activeTab === 'approved' ||
          activeTab === 'rejected') && (
          <Stack spacing={2}>
            {displayedEntries.length === 0 ? (
              <Paper variant="outlined" sx={{ p: 4, textAlign: 'center' }}>
                <Typography color="text.secondary">No entries in this view.</Typography>
              </Paper>
            ) : (
              displayedEntries.map((entry) => {
                const docPath = APPROVAL_DOCUMENT_PATHS[entry.documentType]
                  ? `/c/${entry.companyId}/${APPROVAL_DOCUMENT_PATHS[entry.documentType]}/${entry.documentId}`
                  : `/c/${entry.companyId}/approvals`;
                const lastDecision = [...entry.events]
                  .reverse()
                  .find((ev) => ev.action !== 'submit');
                return (
                  <Paper key={entry.id} variant="outlined" sx={{ p: 2.5 }}>
                    <Stack spacing={1.25}>
                      <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        spacing={1}
                        sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-start' } }}
                      >
                        <Stack
                          direction="row"
                          spacing={1}
                          useFlexGap
                          sx={{ flexWrap: 'wrap', alignItems: 'center', minWidth: 0, flex: '1 1 auto' }}
                        >
                          <Chip
                            size="small"
                            label={`${entry.companyCode} · ${entry.companyName}`}
                            sx={{ maxWidth: '100%' }}
                          />
                          <Chip
                            size="small"
                            color="primary"
                            variant="outlined"
                            label={approvalDocumentLabel(entry.documentType)}
                          />
                          <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
                            {entry.title}
                          </Typography>
                        </Stack>
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexShrink: 0 }}>
                          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                            {formatPaise(entry.amountPaise)}
                          </Typography>
                          <Button
                            size="small"
                            component={RouterLink}
                            to={docPath}
                            endIcon={<OpenInNewIcon fontSize="small" />}
                          >
                            Inspect
                          </Button>
                        </Stack>
                      </Stack>

                      <Stack
                        direction="row"
                        spacing={1}
                        useFlexGap
                        sx={{ flexWrap: 'wrap', alignItems: 'center' }}
                      >
                        <Chip
                          size="small"
                          color={
                            entry.status === 'approved'
                              ? 'success'
                              : entry.status === 'rejected' || entry.status === 'returned'
                                ? 'error'
                                : 'warning'
                          }
                          label={APPROVAL_STATUS_LABELS[entry.status]}
                        />
                        <Typography variant="caption" color="text.secondary">
                          Submitted by {entry.submittedByName} ·{' '}
                          {dateTimeFmt.format(new Date(entry.submittedAt))}
                          {entry.attachmentCount ? ` · ${entry.attachmentCount} attachment(s)` : ''}
                        </Typography>
                      </Stack>

                      {lastDecision && (
                        <Typography variant="body2" color="text.secondary">
                          {APPROVAL_ACTION_LABELS[lastDecision.action]} by {lastDecision.actorName}{' '}
                          on {dateTimeFmt.format(new Date(lastDecision.at))}
                          {lastDecision.comment ? ` — "${lastDecision.comment}"` : ''}
                        </Typography>
                      )}

                      {entry.status === 'pending' && (
                        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                          <Button
                            size="small"
                            variant="contained"
                            color="success"
                            startIcon={<CheckIcon />}
                            onClick={() => {
                              setEditDecisionTarget(null);
                              setEntryDecisionTarget({ entry, decision: 'approve' });
                              setComment('');
                              setDecisionError(null);
                            }}
                          >
                            Approve
                          </Button>
                          <Button
                            size="small"
                            variant="outlined"
                            color="warning"
                            onClick={() => {
                              setEditDecisionTarget(null);
                              setEntryDecisionTarget({ entry, decision: 'return' });
                              setComment('');
                              setDecisionError(null);
                            }}
                          >
                            Return for correction
                          </Button>
                          <Button
                            size="small"
                            variant="outlined"
                            color="error"
                            onClick={() => {
                              setEditDecisionTarget(null);
                              setEntryDecisionTarget({ entry, decision: 'reject' });
                              setComment('');
                              setDecisionError(null);
                            }}
                          >
                            Reject
                          </Button>
                        </Stack>
                      )}
                    </Stack>
                  </Paper>
                );
              })
            )}
          </Stack>
        )}

        {(activeTab === 'edit-requests' || activeTab === 'edit-history') && (
          <Stack spacing={2}>
            {displayedEdits.length === 0 ? (
              <Paper variant="outlined" sx={{ p: 4, textAlign: 'center' }}>
                <Typography color="text.secondary">No edit requests in this view.</Typography>
              </Paper>
            ) : (
              displayedEdits.map((item) => {
                const docPath = APPROVAL_DOCUMENT_PATHS[item.documentType]
                  ? `/c/${item.companyId}/${APPROVAL_DOCUMENT_PATHS[item.documentType]}/${item.documentId}`
                  : `/c/${item.companyId}/approvals?tab=edit-requests`;
                return (
                  <Paper key={item.id} variant="outlined" sx={{ p: 2.5 }}>
                    <Stack spacing={1.25}>
                      <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        spacing={1}
                        sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
                      >
                        <Stack
                          direction="row"
                          spacing={1}
                          useFlexGap
                          sx={{ flexWrap: 'wrap', alignItems: 'center' }}
                        >
                          {item.companyCode && (
                            <Chip
                              size="small"
                              label={`${item.companyCode} · ${item.companyName ?? ''}`}
                            />
                          )}
                          <Chip
                            size="small"
                            color="primary"
                            variant="outlined"
                            label={approvalDocumentLabel(item.documentType)}
                          />
                          <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
                            {item.documentTitle}
                          </Typography>
                          <Chip
                            size="small"
                            color={
                              item.status === 'pending'
                                ? 'warning'
                                : item.status === 'approved'
                                  ? 'success'
                                  : item.status === 'rejected'
                                    ? 'error'
                                    : 'default'
                            }
                            label={EDIT_REQUEST_STATUS_LABELS[item.status]}
                          />
                        </Stack>
                        <Button
                          size="small"
                          component={RouterLink}
                          to={docPath}
                          endIcon={<OpenInNewIcon fontSize="small" />}
                        >
                          Inspect
                        </Button>
                      </Stack>

                      <Typography variant="caption" color="text.secondary">
                        Requested by {item.requestedByName} ·{' '}
                        {dateTimeFmt.format(new Date(item.requestedAt))} · Original (
                        {item.originalSnapshot.status.toUpperCase()}):{' '}
                        {formatPaise(item.originalSnapshot.amountPaise)}
                      </Typography>

                      <Box sx={{ bgcolor: 'background.default', p: 1.5, borderRadius: 1 }}>
                        <Stack spacing={0.5}>
                          <Typography variant="body2">
                            <strong>Reason:</strong> {item.reason}
                          </Typography>
                          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                            <strong>Requested changes:</strong> {item.requestedChanges}
                          </Typography>
                        </Stack>
                      </Box>

                      {item.decidedAt && (
                        <Typography variant="body2" color="text.secondary">
                          {item.status === 'rejected' ? 'Rejected' : 'Approved'} by{' '}
                          {item.decidedByName ?? 'Owner'} on{' '}
                          {dateTimeFmt.format(new Date(item.decidedAt))}
                          {item.decisionComment ? ` — "${item.decisionComment}"` : ''}
                        </Typography>
                      )}

                      {item.status === 'pending' && (
                        <Stack direction="row" spacing={1}>
                          <Button
                            size="small"
                            variant="contained"
                            color="success"
                            onClick={() => {
                              setEntryDecisionTarget(null);
                              setEditDecisionTarget({ request: item, decision: 'approve' });
                              setComment('');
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
                              setEntryDecisionTarget(null);
                              setEditDecisionTarget({ request: item, decision: 'reject' });
                              setComment('');
                              setDecisionError(null);
                            }}
                          >
                            Reject edit request
                          </Button>
                        </Stack>
                      )}
                    </Stack>
                  </Paper>
                );
              })
            )}
          </Stack>
        )}
      </Stack>

      <Dialog
        open={Boolean(entryDecisionTarget || editDecisionTarget)}
        onClose={() => {
          if (deciding) return;
          setEntryDecisionTarget(null);
          setEditDecisionTarget(null);
        }}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>
          {entryDecisionTarget
            ? `${entryDecisionTarget.decision === 'approve' ? 'Approve' : entryDecisionTarget.decision === 'return' ? 'Return' : 'Reject'} entry`
            : editDecisionTarget?.decision === 'approve'
              ? 'Approve edit request?'
              : 'Reject edit request'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            <DialogContentText>
              {entryDecisionTarget
                ? entryDecisionTarget.entry.title
                : editDecisionTarget?.request.documentTitle}
            </DialogContentText>
            <TextField
              label={
                (entryDecisionTarget?.decision ?? editDecisionTarget?.decision) === 'approve'
                  ? 'Comment (optional)'
                  : 'Reason'
              }
              value={comment}
              onChange={(event) => {
                setComment(event.target.value);
                setDecisionError(null);
              }}
              required={
                (entryDecisionTarget?.decision ?? editDecisionTarget?.decision) !== 'approve'
              }
              multiline
              minRows={2}
              fullWidth
              autoFocus
              error={Boolean(decisionError)}
              helperText={decisionError}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setEntryDecisionTarget(null);
              setEditDecisionTarget(null);
            }}
            disabled={deciding}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            color={
              (entryDecisionTarget?.decision ?? editDecisionTarget?.decision) === 'approve'
                ? 'success'
                : (entryDecisionTarget?.decision ?? editDecisionTarget?.decision) === 'return'
                  ? 'warning'
                  : 'error'
            }
            disabled={deciding}
            onClick={() => void submitDecision()}
          >
            {deciding ? 'Saving…' : 'Confirm'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}
