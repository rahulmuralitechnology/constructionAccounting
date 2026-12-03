import { useState, type FormEvent } from 'react';
import { useLoaderData, useRevalidator } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import SyncIcon from '@mui/icons-material/Sync';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatIsoDate,
  formatPaise,
  SYNC_ISSUE_CATEGORY_LABELS,
  todayInIndia,
  type SyncIssue,
  type SyncIssueCategory,
  type SyncStatus,
} from '@ledgerworks/domain';
import {
  ApiError,
  discardSyncIssue,
  overwriteSyncIssue,
  redateSyncIssue,
  syncNow,
} from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface SyncIssuesData {
  issues: SyncIssue[];
  syncStatus: SyncStatus | null;
}

function categoryChipColor(category: SyncIssueCategory): 'warning' | 'error' {
  if (category === 'closed_period' || category === 'draft_conflict') {
    return 'warning';
  }
  return 'error';
}

export function SyncIssuesPage() {
  const { issues, syncStatus } = useLoaderData() as SyncIssuesData;
  const { isOfflinePostingBlocked, isOfflineReadOnly } = useOfflineRestrictions();
  const revalidator = useRevalidator();

  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [redateTarget, setRedateTarget] = useState<SyncIssue | null>(null);
  const [newDate, setNewDate] = useState<Dayjs | null>(null);
  const [redateError, setRedateError] = useState<string | null>(null);
  const [submittingRedate, setSubmittingRedate] = useState(false);

  function openRedateDialog(issue: SyncIssue) {
    setActionError(null);
    setNotice(null);
    setRedateTarget(issue);
    setNewDate(dayjs(issue.documentDate ?? todayInIndia()));
    setRedateError(null);
  }

  function closeRedateDialog() {
    if (submittingRedate) return;
    setRedateTarget(null);
    setRedateError(null);
  }

  async function handleSyncNow() {
    setSyncing(true);
    setActionError(null);
    setNotice(null);
    try {
      const next = await syncNow();
      if (next.error) {
        setActionError(next.error);
      }
      await revalidator.revalidate();
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : 'Could not sync right now.');
    } finally {
      setSyncing(false);
    }
  }

  async function handleRedateSubmit(event: FormEvent) {
    event.preventDefault();
    if (!redateTarget) return;
    if (!newDate || !newDate.isValid()) {
      setRedateError('Choose a valid voucher date.');
      return;
    }

    const isoDate = newDate.format('YYYY-MM-DD');
    setSubmittingRedate(true);
    setRedateError(null);
    setActionError(null);
    try {
      await redateSyncIssue(redateTarget.id, isoDate);
      setRedateTarget(null);
      setNotice(`Re-dated entry to ${formatIsoDate(isoDate)} and resubmitted.`);
      await revalidator.revalidate();
    } catch (error) {
      setRedateError(
        error instanceof ApiError ? error.message : 'Could not re-date and resubmit this entry.',
      );
      await revalidator.revalidate();
    } finally {
      setSubmittingRedate(false);
    }
  }

  async function handleOverwrite(issue: SyncIssue) {
    setBusyId(issue.id);
    setActionError(null);
    setNotice(null);
    try {
      await overwriteSyncIssue(issue.id);
      setNotice('Kept offline changes and resubmitted.');
      await revalidator.revalidate();
    } catch (error) {
      setActionError(
        error instanceof ApiError ? error.message : 'Could not apply offline changes.',
      );
      await revalidator.revalidate();
    } finally {
      setBusyId(null);
    }
  }

  async function handleDiscard(issue: SyncIssue) {
    setBusyId(issue.id);
    setActionError(null);
    setNotice(null);
    try {
      await discardSyncIssue(issue.id);
      setNotice('Discarded rejected offline change.');
      await revalidator.revalidate();
    } catch (error) {
      setActionError(
        error instanceof ApiError ? error.message : 'Could not discard offline change.',
      );
      await revalidator.revalidate();
    } finally {
      setBusyId(null);
    }
  }

  const canSyncNow = Boolean(window.ledgerworks) && !syncStatus?.offline;

  return (
    <Container component="main" maxWidth="md" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-start' } }}
        >
          <Box>
            <Typography variant="h4" component="h1">
              Sync issues
            </Typography>
            <PageHelpLine />
            <Typography color="text.secondary" sx={{ mt: 0.5 }}>
              Offline changes rejected when syncing with the server are listed below with the reason
              and available fix actions.
            </Typography>
          </Box>
          {canSyncNow && (
            <Button
              variant="outlined"
              startIcon={<SyncIcon />}
              onClick={handleSyncNow}
              disabled={syncing || Boolean(syncStatus?.syncing)}
            >
              {syncing || syncStatus?.syncing ? 'Syncing…' : 'Sync now'}
            </Button>
          )}
        </Stack>

        {notice && <Alert severity="success">{notice}</Alert>}
        {actionError && <Alert severity="error">{actionError}</Alert>}

        {issues.length === 0 ? (
          <Paper variant="outlined" sx={{ p: 4 }}>
            <Stack spacing={1}>
              <Typography variant="h6" component="h2">
                No sync issues
              </Typography>
              <Typography color="text.secondary">
                All offline changes have synced cleanly with the server.
              </Typography>
            </Stack>
          </Paper>
        ) : (
          <Stack spacing={2} aria-label="Rejected sync items">
            {issues.map((issue) => (
              <Paper
                key={issue.id}
                variant="outlined"
                component="article"
                aria-label={issue.entityTitle}
                sx={{ p: 3 }}
              >
                <Stack spacing={2}>
                  <Stack
                    direction="row"
                    spacing={1.5}
                    sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                  >
                    <Chip
                      size="small"
                      color={categoryChipColor(issue.category)}
                      label={SYNC_ISSUE_CATEGORY_LABELS[issue.category]}
                    />
                    <Typography variant="overline" color="text.secondary" component="span">
                      {issue.companyName}
                    </Typography>
                  </Stack>

                  <Box>
                    <Typography variant="h6" component="h2">
                      {issue.entityTitle}
                    </Typography>
                    {(issue.documentDate || issue.amountPaise !== null) && (
                      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                        {issue.documentDate ? `Dated ${formatIsoDate(issue.documentDate)}` : ''}
                        {issue.documentDate && issue.amountPaise !== null ? ' · ' : ''}
                        {issue.amountPaise !== null
                          ? `Amount ${formatPaise(issue.amountPaise)}`
                          : ''}
                      </Typography>
                    )}
                  </Box>

                  <Alert
                    severity={
                      issue.category === 'closed_period' || issue.category === 'draft_conflict'
                        ? 'warning'
                        : 'error'
                    }
                  >
                    {issue.reason}
                  </Alert>

                  {(issue.offlineSummary || issue.serverSummary) && (
                    <Stack spacing={0.5}>
                      {issue.offlineSummary && (
                        <Typography variant="body2">
                          <Typography component="span" color="text.secondary">
                            Offline change:{' '}
                          </Typography>
                          {issue.offlineSummary}
                        </Typography>
                      )}
                      {issue.serverSummary && (
                        <Typography variant="body2">
                          <Typography component="span" color="text.secondary">
                            Server version:{' '}
                          </Typography>
                          {issue.serverSummary}
                        </Typography>
                      )}
                    </Stack>
                  )}

                  <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', pt: 0.5 }}>
                    {issue.availableFixes.includes('redate') && (
                      <Button
                        variant="contained"
                        onClick={() => openRedateDialog(issue)}
                        disabled={
                          busyId !== null ||
                          isOfflineReadOnly ||
                          (issue.commandType === 'voucher.post' && isOfflinePostingBlocked)
                        }
                      >
                        Re-date and resubmit
                      </Button>
                    )}
                    {issue.availableFixes.includes('overwrite') && (
                      <Button
                        variant="contained"
                        onClick={() => handleOverwrite(issue)}
                        disabled={busyId !== null || isOfflineReadOnly}
                      >
                        Keep offline changes
                      </Button>
                    )}
                    {issue.availableFixes.includes('discard') && (
                      <Button
                        variant="outlined"
                        color="error"
                        onClick={() => handleDiscard(issue)}
                        disabled={busyId !== null}
                      >
                        Discard offline change
                      </Button>
                    )}
                  </Stack>
                </Stack>
              </Paper>
            ))}
          </Stack>
        )}
      </Stack>

      <Dialog
        open={Boolean(redateTarget)}
        onClose={closeRedateDialog}
        aria-labelledby="redate-dialog-title"
        maxWidth="xs"
        fullWidth
      >
        <Box component="form" onSubmit={handleRedateSubmit} noValidate>
          <DialogTitle id="redate-dialog-title">Re-date and resubmit</DialogTitle>
          <DialogContent>
            <Stack spacing={2.5} sx={{ pt: 1 }}>
              {redateTarget && (
                <Typography variant="body2" color="text.secondary">
                  Choose an open accounting date for <strong>{redateTarget.entityTitle}</strong>.
                </Typography>
              )}
              {redateError && <Alert severity="error">{redateError}</Alert>}
              <DatePicker
                label="New voucher date"
                value={newDate}
                onChange={(val) => {
                  setNewDate(val);
                  setRedateError(null);
                }}
                format="DD/MM/YYYY"
                slotProps={{
                  textField: { fullWidth: true },
                }}
              />
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2.5 }}>
            <Button onClick={closeRedateDialog} disabled={submittingRedate}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={submittingRedate}>
              {submittingRedate ? 'Submitting…' : 'Resubmit'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Container>
  );
}
