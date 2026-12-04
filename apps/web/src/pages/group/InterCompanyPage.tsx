import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useLoaderData, useNavigate, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import EditIcon from '@mui/icons-material/Edit';
import SendIcon from '@mui/icons-material/Send';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import type { SessionInfo } from '@ledgerworks/core';
import {
  INTERCOMPANY_STATUS_LABELS,
  can,
  canEditIntercompany,
  canSubmitIntercompany,
  formatBalance,
  formatIsoDate,
  formatPaise,
  intercompanyApprovalBlocker,
  intercompanyTypeLabel,
  validateRejectionReason,
  type CompanySummary,
  type IntercompanyStatus,
  type IntercompanyTransaction,
  type IntercompanyTransactionSummary,
  type IntercompanyType,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  approveIntercompanyTransaction,
  getIntercompanyTransaction,
  rejectIntercompanyTransaction,
  submitIntercompanyTransaction,
} from '../../api';
import { InterCompanyDialog } from './InterCompanyDialog';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface InterCompanyPageData {
  session: SessionInfo;
  companies: CompanySummary[];
  transactions: IntercompanyTransactionSummary[];
  filterCompanyId: string;
  filterStatus: string;
}

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';
const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : UNREACHABLE);

function statusChipColor(status: IntercompanyStatus) {
  switch (status) {
    case 'posted':
    case 'approved':
      return 'success';
    case 'submitted':
      return 'warning';
    case 'rejected':
      return 'error';
    default:
      return 'default';
  }
}

export function InterCompanyPage() {
  const { session, companies, transactions, filterCompanyId, filterStatus } =
    useLoaderData() as InterCompanyPageData;
  const navigate = useNavigate();
  const revalidator = useRevalidator();

  const [creating, setCreating] = useState(false);
  const [editingDraft, setEditingDraft] = useState<IntercompanyTransaction | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedInitial, setSelectedInitial] = useState<IntercompanyTransaction | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeCompanies = useMemo(
    () => companies.filter((company) => company.status === 'active'),
    [companies],
  );
  const creatorCompanies = useMemo(
    () =>
      activeCompanies.filter(
        (company) => session.user.isOwner || can(company.role, 'accounting', 'create'),
      ),
    [activeCompanies, session.user.isOwner],
  );
  const canCreate = creatorCompanies.length >= 2;
  const viewableCompanies = useMemo(
    () =>
      activeCompanies.filter(
        (company) => session.user.isOwner || can(company.role, 'accounting', 'view'),
      ),
    [activeCompanies, session.user.isOwner],
  );

  function applyFilters(nextCompanyId: string, nextStatus: string) {
    const params = new URLSearchParams();
    if (nextCompanyId) params.set('companyId', nextCompanyId);
    if (nextStatus) params.set('status', nextStatus);
    const qs = params.toString();
    navigate(qs ? `/inter-company?${qs}` : '/inter-company');
  }

  const columns: GridColDef<IntercompanyTransactionSummary>[] = [
    { field: 'documentNumber', headerName: 'Document #', width: 125 },
    {
      field: 'txnDate',
      headerName: 'Date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'txnType',
      headerName: 'Type',
      width: 140,
      valueFormatter: (value: IntercompanyType) => intercompanyTypeLabel(value),
    },
    {
      field: 'sourceCompany',
      headerName: 'Company A (Source)',
      flex: 1.2,
      minWidth: 180,
      valueGetter: (_value, row) => `${row.sourceCompany.code} · ${row.sourceCompany.legalName}`,
    },
    {
      field: 'targetCompany',
      headerName: 'Company B (Target)',
      flex: 1.2,
      minWidth: 180,
      valueGetter: (_value, row) => `${row.targetCompany.code} · ${row.targetCompany.legalName}`,
    },
    {
      field: 'totalAmountPaise',
      headerName: 'Total',
      type: 'number',
      width: 140,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'allocatedAmountPaise',
      headerName: 'Allocated',
      type: 'number',
      width: 140,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 120,
      renderCell: ({ value }) => {
        const status = value as IntercompanyStatus;
        return (
          <Chip
            size="small"
            label={INTERCOMPANY_STATUS_LABELS[status]}
            color={statusChipColor(status)}
            variant={status === 'posted' ? 'filled' : 'outlined'}
          />
        );
      },
    },
    {
      field: 'vouchers',
      headerName: 'Linked vouchers',
      flex: 1.1,
      minWidth: 190,
      sortable: false,
      filterable: false,
      renderCell: ({ row }) => {
        if (!row.sourceVoucher && !row.targetVoucher) return 'Pending approval';
        return (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', height: '100%' }}>
            {row.sourceVoucher && (
              <Link
                component={RouterLink}
                to={`/c/${row.sourceCompany.id}/vouchers/${row.sourceVoucher.id}`}
                onClick={(event) => event.stopPropagation()}
                underline="hover"
              >
                {`${row.sourceCompany.code}: ${row.sourceVoucher.number ?? 'Voucher'}`}
              </Link>
            )}
            {row.targetVoucher && (
              <Link
                component={RouterLink}
                to={`/c/${row.targetCompany.id}/vouchers/${row.targetVoucher.id}`}
                onClick={(event) => event.stopPropagation()}
                underline="hover"
              >
                {`${row.targetCompany.code}: ${row.targetVoucher.number ?? 'Voucher'}`}
              </Link>
            )}
          </Stack>
        );
      },
    },
  ];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/home')} sx={{ mb: 1 }}>
            Back to home
          </Button>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Box>
              <Typography variant="overline" color="secondary" display="block">
                Group
              </Typography>
              <Typography variant="h4" component="h1">
                Inter-company transactions
              </Typography>
              <PageHelpLine />
              <Typography color="text.secondary">
                Shared expenses, loans, transfers, and cross-charges posted to both companies upon
                approval.
              </Typography>
            </Box>
            {canCreate && (
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>
                New inter-company transaction
              </Button>
            )}
          </Stack>
        </Box>

        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              select
              size="small"
              label="Filter by company"
              value={filterCompanyId}
              onChange={(event) => applyFilters(event.target.value, filterStatus)}
              sx={{ minWidth: { xs: 0, sm: 260 } }}
            >
              <MenuItem value="">All companies</MenuItem>
              {viewableCompanies.map((company) => (
                <MenuItem key={company.id} value={company.id}>
                  {`${company.code} · ${company.legalName}`}
                </MenuItem>
              ))}
            </TextField>

            <TextField
              select
              size="small"
              label="Filter by status"
              value={filterStatus}
              onChange={(event) => applyFilters(filterCompanyId, event.target.value)}
              sx={{ minWidth: { xs: 0, sm: 190 } }}
            >
              <MenuItem value="">All statuses</MenuItem>
              {(['draft', 'submitted', 'posted', 'rejected'] as const).map((status) => (
                <MenuItem key={status} value={status}>
                  {INTERCOMPANY_STATUS_LABELS[status]}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        </Paper>

        <Paper variant="outlined">
          <DataGrid
            aria-label="Inter-company transactions"
            rows={transactions}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={transactions.length <= 25}
            onRowClick={({ row }) => {
              setSelectedInitial(null);
              setSelectedId(row.id);
            }}
            localeText={{ noRowsLabel: 'No inter-company transactions yet.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>

      {(creating || editingDraft) && (
        <InterCompanyDialog
          companies={creatorCompanies}
          draft={editingDraft}
          onClose={() => {
            setCreating(false);
            setEditingDraft(null);
          }}
          onSaved={(saved) => {
            const wasEdit = Boolean(editingDraft);
            setCreating(false);
            setEditingDraft(null);
            setSelectedInitial(saved);
            setSelectedId(saved.id);
            setNotice(
              wasEdit
                ? `Updated draft ${saved.documentNumber}.`
                : `Saved draft ${saved.documentNumber}.`,
            );
            void revalidator.revalidate();
          }}
        />
      )}

      {selectedId && !editingDraft && (
        <InterCompanyDetailDialog
          key={selectedId}
          transactionId={selectedId}
          initial={selectedInitial}
          session={session}
          companies={companies}
          onClose={() => {
            setSelectedId(null);
            setSelectedInitial(null);
          }}
          onEditDraft={(detail) => {
            setEditingDraft(detail);
          }}
          onUpdated={(_updated, message) => {
            setNotice(message);
            void revalidator.revalidate();
          }}
        />
      )}

      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}

function InterCompanyDetailDialog({
  transactionId,
  initial,
  session,
  companies,
  onClose,
  onEditDraft,
  onUpdated,
}: {
  transactionId: string;
  initial: IntercompanyTransaction | null;
  session: SessionInfo;
  companies: CompanySummary[];
  onClose: () => void;
  onEditDraft: (detail: IntercompanyTransaction) => void;
  onUpdated: (detail: IntercompanyTransaction, notice: string) => void;
}) {
  const [detail, setDetail] = useState<IntercompanyTransaction | null>(initial);
  const [loading, setLoading] = useState(!initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(!initial);
    setError(null);
    void getIntercompanyTransaction(transactionId)
      .then((loaded) => {
        if (!active) return;
        setDetail(loaded);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(messageOf(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactionId]);

  const companyById = useMemo(
    () => new Map(companies.map((company) => [company.id, company])),
    [companies],
  );

  const srcSummary = detail ? companyById.get(detail.sourceCompany.id) : undefined;
  const tgtSummary = detail ? companyById.get(detail.targetCompany.id) : undefined;
  const canEdit =
    detail?.status === 'draft' &&
    Boolean(srcSummary && tgtSummary) &&
    (session.user.isOwner || canEditIntercompany(srcSummary!.role, tgtSummary!.role));
  const canSubmit =
    detail?.status === 'draft' &&
    Boolean(srcSummary && tgtSummary) &&
    (session.user.isOwner || canSubmitIntercompany(srcSummary!.role, tgtSummary!.role));
  const approvalBlocker = detail
    ? intercompanyApprovalBlocker({
        status: detail.status,
        sourceRole: srcSummary?.role,
        targetRole: tgtSummary?.role,
        submittedById: detail.submittedBy,
        actorId: session.user.id,
        isOwner: session.user.isOwner,
      })
    : null;

  async function handleSubmitForApproval() {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await submitIntercompanyTransaction(detail.id);
      setDetail(updated);
      onUpdated(updated, `${updated.documentNumber} submitted for approval.`);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveAndPost() {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await approveIntercompanyTransaction(detail.id);
      setDetail(updated);
      onUpdated(
        updated,
        `${updated.documentNumber} approved and posted (${updated.sourceVoucher?.number ?? ''} & ${updated.targetVoucher?.number ?? ''}).`,
      );
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleReject() {
    if (!detail) return;
    const problem = validateRejectionReason(rejectionReason);
    if (problem) {
      setReasonError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    setReasonError(null);
    try {
      const updated = await rejectIntercompanyTransaction(detail.id, rejectionReason);
      setDetail(updated);
      setRejecting(false);
      onUpdated(updated, `${updated.documentNumber} rejected.`);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      fullWidth
      maxWidth="md"
      aria-labelledby="intercompany-detail-title"
    >
      <Stack
        direction="row"
        spacing={1.5}
        sx={{ alignItems: 'center', justifyContent: 'space-between', pr: 3, flexWrap: 'wrap' }}
      >
        <DialogTitle id="intercompany-detail-title">
          {detail
            ? `${detail.documentNumber} · ${intercompanyTypeLabel(detail.txnType)}`
            : 'Inter-company transaction'}
        </DialogTitle>
        {detail && (
          <Chip
            size="small"
            aria-label="Detail status"
            label={INTERCOMPANY_STATUS_LABELS[detail.status]}
            color={statusChipColor(detail.status)}
            variant={detail.status === 'posted' ? 'filled' : 'outlined'}
          />
        )}
      </Stack>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          {loading && !detail && (
            <Typography color="text.secondary">Loading inter-company transaction…</Typography>
          )}
          {detail && (
            <>
              {detail.status === 'rejected' && detail.rejectionReason && (
                <Alert severity="error" aria-label="Rejection reason">
                  Rejected: {detail.rejectionReason}
                </Alert>
              )}

              {detail.status === 'submitted' && approvalBlocker && (
                <Alert severity="info" aria-label="Approval notice">
                  {approvalBlocker.message}
                </Alert>
              )}

              <Paper variant="outlined" sx={{ p: 2 }}>
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <Typography variant="body2" color="text.secondary">
                      Date
                    </Typography>
                    <Typography>{formatIsoDate(detail.txnDate)}</Typography>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <Typography variant="body2" color="text.secondary">
                      Total amount
                    </Typography>
                    <Typography>{formatPaise(detail.totalAmountPaise)}</Typography>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <Typography variant="body2" color="text.secondary">
                      Allocated amount
                    </Typography>
                    <Typography>{formatPaise(detail.allocatedAmountPaise)}</Typography>
                  </Grid>
                  {detail.narration && (
                    <Grid size={12}>
                      <Typography variant="body2" color="text.secondary">
                        Narration
                      </Typography>
                      <Typography>{detail.narration}</Typography>
                    </Grid>
                  )}
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <Typography variant="body2" color="text.secondary">
                      Created by
                    </Typography>
                    <Typography>{detail.createdByName}</Typography>
                  </Grid>
                  {detail.submittedByName && (
                    <Grid size={{ xs: 12, sm: 4 }}>
                      <Typography variant="body2" color="text.secondary">
                        Submitted by
                      </Typography>
                      <Typography>{detail.submittedByName}</Typography>
                    </Grid>
                  )}
                  {detail.approvedByName && (
                    <Grid size={{ xs: 12, sm: 4 }}>
                      <Typography variant="body2" color="text.secondary">
                        Approved by
                      </Typography>
                      <Typography>{detail.approvedByName}</Typography>
                    </Grid>
                  )}
                </Grid>
              </Paper>

              <Grid container spacing={2}>
                <Grid size={{ xs: 12, md: 6 }}>
                  <Paper
                    variant="outlined"
                    aria-label="Company A entries"
                    sx={{ p: 2, height: '100%' }}
                  >
                    <Stack spacing={1.5}>
                      <Typography variant="overline" color="text.secondary">
                        Company A (Source)
                      </Typography>
                      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                        {detail.sourceCompany.legalName}
                      </Typography>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Receivable ledger (Due from B)
                        </Typography>
                        <Typography>
                          {detail.sourceIntercompanyLedger.name} ·{' '}
                          {formatPaise(detail.allocatedAmountPaise)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          Current balance:{' '}
                          {formatBalance(detail.sourceIntercompanyLedger.balancePaise, formatPaise)}
                        </Typography>
                      </Box>
                      {(detail.txnType === 'charge' ||
                        (detail.txnType === 'shared_expense' &&
                          detail.totalAmountPaise > detail.allocatedAmountPaise)) && (
                        <Box>
                          <Typography variant="body2" color="text.secondary">
                            {detail.txnType === 'charge'
                              ? 'Recovery / Income ledger'
                              : 'Own expense / asset ledger'}
                          </Typography>
                          <Typography>
                            {detail.sourcePrimaryLedger.name} ·{' '}
                            {formatPaise(
                              detail.txnType === 'charge'
                                ? detail.allocatedAmountPaise
                                : detail.totalAmountPaise - detail.allocatedAmountPaise,
                            )}
                          </Typography>
                        </Box>
                      )}
                      {detail.sourceSettlementLedger && (
                        <Box>
                          <Typography variant="body2" color="text.secondary">
                            Settlement ledger
                          </Typography>
                          <Typography>
                            {detail.sourceSettlementLedger.name} ·{' '}
                            {formatPaise(detail.totalAmountPaise)}
                          </Typography>
                        </Box>
                      )}
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Linked voucher
                        </Typography>
                        {detail.sourceVoucher ? (
                          <Link
                            component={RouterLink}
                            to={`/c/${detail.sourceCompany.id}/vouchers/${detail.sourceVoucher.id}`}
                            underline="hover"
                          >
                            {detail.sourceVoucher.number ?? 'View voucher'}
                          </Link>
                        ) : (
                          <Typography color="text.secondary">Not posted yet</Typography>
                        )}
                      </Box>
                    </Stack>
                  </Paper>
                </Grid>

                <Grid size={{ xs: 12, md: 6 }}>
                  <Paper
                    variant="outlined"
                    aria-label="Company B entries"
                    sx={{ p: 2, height: '100%' }}
                  >
                    <Stack spacing={1.5}>
                      <Typography variant="overline" color="text.secondary">
                        Company B (Target)
                      </Typography>
                      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                        {detail.targetCompany.legalName}
                      </Typography>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Payable ledger (Due to A)
                        </Typography>
                        <Typography>
                          {detail.targetIntercompanyLedger.name} ·{' '}
                          {formatPaise(detail.allocatedAmountPaise)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          Current balance:{' '}
                          {formatBalance(detail.targetIntercompanyLedger.balancePaise, formatPaise)}
                        </Typography>
                      </Box>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          {detail.txnType === 'loan' || detail.txnType === 'transfer'
                            ? 'Receiving bank / cash ledger'
                            : 'Expense / Asset ledger'}
                        </Typography>
                        <Typography>
                          {detail.targetPrimaryLedger.name} ·{' '}
                          {formatPaise(detail.allocatedAmountPaise)}
                        </Typography>
                      </Box>
                      <Box>
                        <Typography variant="body2" color="text.secondary">
                          Linked voucher
                        </Typography>
                        {detail.targetVoucher ? (
                          <Link
                            component={RouterLink}
                            to={`/c/${detail.targetCompany.id}/vouchers/${detail.targetVoucher.id}`}
                            underline="hover"
                          >
                            {detail.targetVoucher.number ?? 'View voucher'}
                          </Link>
                        ) : (
                          <Typography color="text.secondary">Not posted yet</Typography>
                        )}
                      </Box>
                    </Stack>
                  </Paper>
                </Grid>
              </Grid>

              {rejecting && (
                <Paper variant="outlined" sx={{ p: 2 }}>
                  <Stack spacing={1.5}>
                    <TextField
                      label="Rejection reason"
                      value={rejectionReason}
                      onChange={(event) => {
                        setRejectionReason(event.target.value);
                        setReasonError(null);
                      }}
                      required
                      fullWidth
                      multiline
                      minRows={2}
                      error={Boolean(reasonError)}
                      helperText={reasonError}
                    />
                    <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
                      <Button
                        onClick={() => {
                          setRejecting(false);
                          setRejectionReason('');
                          setReasonError(null);
                        }}
                        disabled={busy}
                      >
                        Cancel rejection
                      </Button>
                      <Button
                        variant="contained"
                        color="error"
                        onClick={() => void handleReject()}
                        disabled={busy}
                      >
                        Confirm rejection
                      </Button>
                    </Stack>
                  </Stack>
                </Paper>
              )}

              {detail.history.length > 0 && <RecordHistory entries={detail.history} />}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Close
        </Button>
        {canEdit && detail && (
          <Button
            variant="outlined"
            startIcon={<EditIcon />}
            onClick={() => onEditDraft(detail)}
            disabled={busy}
          >
            Edit draft
          </Button>
        )}
        {canSubmit && detail && (
          <Button
            variant="contained"
            startIcon={<SendIcon />}
            onClick={() => void handleSubmitForApproval()}
            disabled={busy}
          >
            Submit for approval
          </Button>
        )}
        {detail?.status === 'submitted' && !approvalBlocker && !rejecting && (
          <>
            <Button
              variant="outlined"
              color="error"
              onClick={() => setRejecting(true)}
              disabled={busy}
            >
              Reject
            </Button>
            <Button
              variant="contained"
              color="success"
              startIcon={<CheckCircleIcon />}
              onClick={() => void handleApproveAndPost()}
              disabled={busy}
            >
              Approve & post
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
}
