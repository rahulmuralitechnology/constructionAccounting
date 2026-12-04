import { useCallback, useState } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
} from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ReplayIcon from '@mui/icons-material/Replay';
import SendIcon from '@mui/icons-material/Send';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  can,
  canRolePostOffline,
  checkOfflineVoucherRolePermission,
  dimensionLabel,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  voucherTotals,
  voucherTypeLabel,
  VOUCHER_STATUS_LABELS,
  type AuditEntry,
  type CompanySummary,
  type DocumentTemplate,
  type Ledger,
  type LedgerGroup,
  type Voucher,
  type VoucherLink,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  approveLateEntry,
  deleteVoucher,
  postVoucher,
  requestLateEntry,
  reverseVoucher,
  submitVoucher,
} from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { CancelAndFixDialog } from '../../components/CancelAndFixDialog';
import {
  DocumentFlowStepper,
  VOUCHER_LIFECYCLE_STEPS,
  type LinkedDocLink,
} from '../../components/DocumentFlowStepper';
import { PageBreadcrumbs } from '../../components/PageBreadcrumbs';
import { DocumentStatusChip } from '../../components/StatusChip';
import { PrintDocumentDialog } from '../../components/PrintDocumentDialog';
import { ApprovalPanel } from '../approvals/ApprovalPanel';
import { EditRequestPanel } from '../approvals/EditRequestPanel';
import { VoucherTotals } from './VoucherTotals';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface VoucherData {
  company: CompanySummary;
  voucher: Voucher;
  history: AuditEntry[];
  userId: string;
  ledgers: Ledger[];
  ledgerGroups: LedgerGroup[];
  offline: boolean;
  template?: DocumentTemplate | null;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';
const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : UNREACHABLE);

export function VoucherPage() {
  const data = useLoaderData() as VoucherData;
  // Following a reversal link loads another voucher into the same route; start it fresh.
  return <VoucherView key={data.voucher.id} {...data} />;
}

function VoucherView({
  company,
  voucher,
  history,
  userId,
  ledgers,
  ledgerGroups,
  offline,
  template = null,
}: VoucherData) {
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const { isOfflinePostingBlocked, isOfflineReadOnly } = useOfflineRestrictions();
  const location = useLocation();
  const initial = location.state as { postError?: string; postErrorCode?: string } | null;
  const [error, setError] = useState<string | null>(initial?.postError ?? null);
  const [notice, setNotice] = useState<string | null>(null);
  const [periodClosed, setPeriodClosed] = useState(initial?.postErrorCode === 'PERIOD_CLOSED');
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<'delete' | 'reverse' | 'cancelFix' | 'late' | null>(null);
  const [hasApprovedEditRequest, setHasApprovedEditRequest] = useState(false);
  const handleEditRequestsLoaded = useCallback((reqs: { status: string }[]) => {
    setHasApprovedEditRequest(reqs.some((req) => req.status === 'approved'));
  }, []);
  const isDraft = voucher.status === 'draft';
  const isPosted = voucher.status === 'posted';
  const isSubmitted = voucher.status === 'submitted';
  const isApproved = voucher.status === 'approved';
  const isRejected = voucher.status === 'rejected';
  const isOwner = company.role === null;
  const balanced = voucherTotals(voucher.lines).balanced;
  const vouchersPath = `/c/${company.id}/vouchers`;
  const allowed = (action: 'create' | 'edit' | 'post' | 'approve') =>
    can(company.role, 'accounting', action);
  const ledgersById = new Map(ledgers.map((ledger) => [ledger.id, ledger]));
  const offlineRoleBlocker =
    offline && isDraft
      ? checkOfflineVoucherRolePermission(
          company.role,
          voucher.type,
          voucher.lines,
          ledgersById,
          ledgerGroups,
        )
      : null;
  const canPostHere = offline
    ? isDraft && canRolePostOffline(company.role)
    : (isApproved || (isDraft && isOwner)) && allowed('post');
  const canSubmitHere = !offline && (isDraft || isRejected) && allowed('create');
  const lateEntry = voucher.lateEntry;
  const canRequestLate = !offline && isDraft && allowed('post') && !lateEntry && periodClosed;
  const canApproveLate =
    !offline && isDraft && allowed('approve') && lateEntry && !lateEntry.approvedAt;
  const canReverse =
    !offline &&
    isPosted &&
    !voucher.reversalOf &&
    !voucher.reversedBy &&
    allowed('post') &&
    (isOwner || hasApprovedEditRequest);
  const headingText = isPosted
    ? (voucher.number ?? 'Posted voucher')
    : isSubmitted
      ? 'Submitted voucher'
      : isApproved
        ? 'Approved voucher'
        : isRejected
          ? 'Rejected voucher'
          : 'Draft voucher';
  const statusChipColor =
    isPosted || isApproved ? 'success' : isSubmitted ? 'warning' : isRejected ? 'error' : 'default';

  async function post() {
    setBusy(true);
    setError(null);
    try {
      await postVoucher(company.id, voucher.id);
      navigate('.', { replace: true, state: null });
      await revalidator.revalidate();
    } catch (err) {
      setError(messageOf(err));
      setPeriodClosed(err instanceof ApiError && err.code === 'PERIOD_CLOSED');
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await submitVoucher(company.id, voucher.id);
      navigate('.', { replace: true, state: null });
      setNotice('Submitted for Owner approval.');
      await revalidator.revalidate();
    } catch (err) {
      setError(messageOf(err));
      setPeriodClosed(err instanceof ApiError && err.code === 'PERIOD_CLOSED');
    } finally {
      setBusy(false);
    }
  }

  async function approveLate() {
    setBusy(true);
    setError(null);
    try {
      await approveLateEntry(company.id, voucher.id);
      await revalidator.revalidate();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const voucherActiveStep = isDraft ? 0 : isSubmitted || isRejected ? 1 : isApproved ? 2 : 3;
  const voucherLinkedDocs: LinkedDocLink[] = [
    ...(voucher.reversalOf
      ? [
          {
            label: `Reverses ${voucher.reversalOf.number ?? 'voucher'}`,
            to: `${vouchersPath}/${voucher.reversalOf.id}`,
          },
        ]
      : []),
    ...(voucher.reversedBy
      ? [
          {
            label: `Reversed by ${voucher.reversedBy.number ?? 'voucher'}`,
            to: `${vouchersPath}/${voucher.reversedBy.id}`,
          },
        ]
      : []),
  ];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <PageBreadcrumbs
            items={[
              { label: 'Overview', to: `/c/${company.id}` },
              { label: 'Money In / Out & Journals', to: vouchersPath },
              { label: headingText },
            ]}
          />
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(vouchersPath)}
            sx={{ mb: 1 }}
          >
            Back to Money In / Out & Journals
          </Button>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { md: 'center' } }}
          >
            <Box>
              <Typography variant="overline" color="secondary" component="p">
                {company.legalName}
              </Typography>
              <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="h4" component="h1">
                  {headingText}
                </Typography>
                <DocumentStatusChip
                  ariaLabel="Status"
                  status={voucher.status}
                  label={VOUCHER_STATUS_LABELS[voucher.status]}
                  color={statusChipColor}
                />
              </Stack>
              <PageHelpLine />
            </Box>
            <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <PrintDocumentDialog
                company={company}
                documentType="voucher"
                documentId={voucher.id}
                documentTitle={`${voucherTypeLabel(voucher.type)} Voucher`}
                documentNumber={voucher.number ?? `DRAFT-${voucher.id.slice(0, 8)}`}
                documentDate={formatIsoDate(voucher.voucherDate)}
                statusLabel={VOUCHER_STATUS_LABELS[voucher.status]}
                narration={voucher.narration}
                template={template}
                metadata={[
                  { label: 'Voucher type', value: `${voucherTypeLabel(voucher.type)} voucher` },
                  ...(voucher.reversalOf?.number
                    ? [{ label: 'Reverses', value: voucher.reversalOf.number }]
                    : []),
                  ...(voucher.reversedBy?.number
                    ? [{ label: 'Reversed by', value: voucher.reversedBy.number }]
                    : []),
                ]}
                columns={[
                  { header: '#' },
                  { header: 'Ledger' },
                  { header: 'Party' },
                  { header: 'Dimensions' },
                  { header: 'Debit', align: 'right' },
                  { header: 'Credit', align: 'right' },
                ]}
                rows={voucher.lines.map((line) => [
                  String(line.lineNo),
                  line.ledgerName,
                  line.partyName ?? '—',
                  line.tags
                    .map((tag) => `${dimensionLabel(tag.dimension)}: ${tag.code}`)
                    .join(', ') || '—',
                  line.debitPaise ? formatPaise(line.debitPaise) : '—',
                  line.creditPaise ? formatPaise(line.creditPaise) : '—',
                ])}
                summaryLines={(() => {
                  const vTotals = voucherTotals(voucher.lines);
                  return [
                    { label: 'Total debit', value: formatPaise(vTotals.debit), bold: true },
                    { label: 'Total credit', value: formatPaise(vTotals.credit), bold: true },
                    {
                      label: 'Balance check',
                      value: vTotals.balanced
                        ? 'Balanced'
                        : `Difference ${formatPaise(vTotals.difference)}`,
                    },
                  ];
                })()}
                onExported={() => void revalidator.revalidate()}
              />
              {(isDraft || isRejected) && allowed('edit') && (
                <>
                  <Button
                    color="error"
                    onClick={() => setDialog('delete')}
                    disabled={busy || isOfflineReadOnly}
                  >
                    Delete draft
                  </Button>
                  <Button
                    variant="outlined"
                    onClick={() => navigate(`${vouchersPath}/${voucher.id}/edit`)}
                    disabled={busy || isOfflineReadOnly}
                  >
                    Edit draft
                  </Button>
                </>
              )}
              {canSubmitHere && (
                <Button
                  variant={isOwner && isDraft ? 'outlined' : 'contained'}
                  startIcon={<SendIcon />}
                  onClick={() => void submit()}
                  disabled={busy || !balanced || isOfflineReadOnly}
                >
                  Submit for approval
                </Button>
              )}
              {canPostHere && (
                <Button
                  variant="contained"
                  onClick={() => void post()}
                  disabled={
                    busy || !balanced || Boolean(offlineRoleBlocker) || isOfflinePostingBlocked
                  }
                >
                  Post voucher
                </Button>
              )}
              {canRequestLate && (
                <Button variant="outlined" color="warning" onClick={() => setDialog('late')}>
                  Request late entry
                </Button>
              )}
              {canApproveLate && (
                <Button
                  variant="outlined"
                  color="warning"
                  onClick={() => void approveLate()}
                  disabled={busy}
                >
                  Approve late entry
                </Button>
              )}
              {voucher.reversedBy && allowed('create') && (
                <Button
                  variant="outlined"
                  disabled={isOfflineReadOnly}
                  onClick={() => navigate(`${vouchersPath}/new?copyOf=${voucher.id}`)}
                >
                  Create corrected copy
                </Button>
              )}
              {canReverse && (
                <>
                  <Button variant="outlined" color="warning" onClick={() => setDialog('reverse')}>
                    Reverse voucher
                  </Button>
                  <Button
                    variant="contained"
                    color="warning"
                    startIcon={<ReplayIcon />}
                    onClick={() => setDialog('cancelFix')}
                  >
                    Cancel &amp; Fix Entry
                  </Button>
                </>
              )}
            </Stack>
          </Stack>
        </Box>

        {error && <Alert severity="error">{error}</Alert>}
        {offlineRoleBlocker && <Alert severity="warning">{offlineRoleBlocker}</Alert>}
        <DocumentFlowStepper
          steps={VOUCHER_LIFECYCLE_STEPS}
          activeStep={voucherActiveStep}
          errorStep={isRejected ? 1 : null}
          statusSummary={
            voucher.reversedBy
              ? `Reversed by ${voucher.reversedBy.number ?? 'another voucher'}.`
              : voucher.reversalOf
                ? `Confirmed reversal of ${voucher.reversalOf.number ?? 'original voucher'}.`
                : isDraft
                  ? 'Draft voucher — review the lines and confirm (post to accounts) when ready.'
                  : isSubmitted
                    ? 'Waiting for approval before it can be posted into accounts.'
                    : isApproved
                      ? 'Approved and ready to be posted into accounts.'
                      : isRejected
                        ? 'Rejected during approval.'
                        : 'Confirmed (Posted to accounts) and included in ledger balances.'
          }
          nextAction={
            canPostHere ? (
              <Button
                variant="contained"
                size="small"
                onClick={() => void post()}
                disabled={
                  busy || !balanced || Boolean(offlineRoleBlocker) || isOfflinePostingBlocked
                }
              >
                Confirm (Post to accounts)
              </Button>
            ) : canSubmitHere ? (
              <Button
                variant="contained"
                size="small"
                startIcon={<SendIcon />}
                onClick={() => void submit()}
                disabled={busy || !balanced || isOfflineReadOnly}
              >
                Submit for approval
              </Button>
            ) : voucher.reversedBy && allowed('create') ? (
              <Button
                variant="outlined"
                size="small"
                disabled={isOfflineReadOnly}
                onClick={() => navigate(`${vouchersPath}/new?copyOf=${voucher.id}`)}
              >
                Open corrected copy
              </Button>
            ) : undefined
          }
          linkedDocs={voucherLinkedDocs}
        />
        {isSubmitted && (
          <Alert severity="info" role="note" aria-label="Queued for approval">
            Queued for approval — this voucher requires approval before it can be posted and does
            not affect ledger balances yet.
          </Alert>
        )}
        {isApproved && (
          <Alert severity="success" role="note" aria-label="Approved">
            Approved — this voucher can now be posted.
          </Alert>
        )}
        {isRejected && (
          <Alert severity="error" role="note" aria-label="Rejected">
            This voucher was rejected during approval. Review the feedback below, edit the voucher,
            and resubmit it for approval.
          </Alert>
        )}
        {isPosted && (
          <Alert severity="info" role="note" aria-label="Read only">
            Posted vouchers are read-only. To correct one, reverse it and post a corrected copy.
          </Alert>
        )}
        {lateEntry && (
          <Alert
            severity={lateEntry.approvedAt ? 'success' : 'warning'}
            role="note"
            aria-label="Late entry"
          >
            Late entry requested by {lateEntry.requestedBy}: {lateEntry.reason}.{' '}
            {lateEntry.approvedAt
              ? `Approved by ${lateEntry.approvedBy}, so it can be posted into the closed month.`
              : 'Waiting for another user to approve it.'}
          </Alert>
        )}
        {voucher.reversalOf && (
          <LinkNote label="Reverses" company={company} link={voucher.reversalOf}>
            This voucher reverses
          </LinkNote>
        )}
        {voucher.reversedBy && (
          <LinkNote label="Reversed by" company={company} link={voucher.reversedBy}>
            This voucher was reversed by
          </LinkNote>
        )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 2, sm: 6 }}>
            <Detail label="Type" value={voucherTypeLabel(voucher.type)} />
            <Detail label="Date" value={formatIsoDate(voucher.voucherDate)} />
            <Detail label="Narration" value={voucher.narration || '—'} />
          </Stack>
        </Paper>

        <Paper variant="outlined">
          <TableContainer>
            <Table aria-label="Voucher lines">
              <TableHead>
                <TableRow>
                  <TableCell>Ledger</TableCell>
                  <TableCell>Party</TableCell>
                  <TableCell>Dimensions</TableCell>
                  <TableCell align="right">Debit</TableCell>
                  <TableCell align="right">Credit</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {voucher.lines.map((line) => (
                  <TableRow key={line.lineNo}>
                    <TableCell>{line.ledgerName}</TableCell>
                    <TableCell>{line.partyName ?? ''}</TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
                        {line.tags.map((tag) => (
                          <Chip
                            key={tag.dimension}
                            size="small"
                            variant="outlined"
                            label={`${dimensionLabel(tag.dimension)}: ${tag.code}`}
                            title={tag.name}
                          />
                        ))}
                      </Stack>
                    </TableCell>
                    <TableCell align="right">
                      {line.debitPaise ? formatPaise(line.debitPaise) : ''}
                    </TableCell>
                    <TableCell align="right">
                      {line.creditPaise ? formatPaise(line.creditPaise) : ''}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>

        <VoucherTotals lines={voucher.lines} />
        {voucher.approval && (
          <ApprovalPanel
            company={company}
            userId={userId}
            request={voucher.approval}
            noun="voucher"
            onDecided={(message) => setNotice(message)}
          />
        )}
        <EditRequestPanel
          company={company}
          documentType="journal"
          documentId={voucher.id}
          documentTitle={headingText}
          documentStatus={voucher.status}
          onChanged={() => void revalidator.revalidate()}
          onRequestsLoaded={handleEditRequestsLoaded}
        />
        <RecordHistory entries={history} />
      </Stack>

      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={() => setNotice(null)}
        message={notice}
      />

      {dialog === 'delete' && (
        <DeleteDraftDialog
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await deleteVoucher(company.id, voucher.id);
            navigate(vouchersPath, { replace: true });
          }}
        />
      )}
      {dialog === 'late' && (
        <LateEntryDialog
          onClose={() => setDialog(null)}
          onRequest={async (reason) => {
            await requestLateEntry(company.id, voucher.id, reason);
            setDialog(null);
            setError(null);
            await revalidator.revalidate();
          }}
        />
      )}
      {dialog === 'reverse' && (
        <ReverseDialog
          company={company}
          voucher={voucher}
          onClose={() => setDialog(null)}
          onReversed={(reversal) => navigate(`${vouchersPath}/${reversal.id}`)}
        />
      )}
      {voucher.number && (
        <CancelAndFixDialog
          open={dialog === 'cancelFix'}
          companyId={company.id}
          documentLabel={`Voucher ${voucher.number}`}
          voucherId={voucher.id}
          voucherNumber={voucher.number}
          onClose={() => setDialog(null)}
          onCompleted={(reversal, openCopy) => {
            setDialog(null);
            if (openCopy) {
              navigate(`${vouchersPath}/new?copyOf=${voucher.id}`, {
                state: {
                  notice: `Cancelled ${voucher.number} with reversal ${reversal.number}.`,
                },
              });
            } else {
              navigate(`${vouchersPath}/${reversal.id}`);
            }
          }}
        />
      )}
    </Container>
  );
}

function LinkNote({
  label,
  company,
  link,
  children,
}: {
  label: string;
  company: CompanySummary;
  link: VoucherLink;
  children: string;
}) {
  return (
    <Alert severity="warning" role="note" aria-label={label}>
      {children}{' '}
      <Link component={RouterLink} to={`/c/${company.id}/vouchers/${link.id}`}>
        {link.number ?? 'a draft voucher'}
      </Link>
      .
    </Alert>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <Box>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography aria-label={label}>{value}</Typography>
    </Box>
  );
}

function DeleteDraftDialog({
  onClose,
  onConfirm,
}: {
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onClose={onClose} aria-labelledby="delete-draft-title">
      <DialogTitle id="delete-draft-title">Delete draft voucher?</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {error && <Alert severity="error">{error}</Alert>}
          <DialogContentText>
            The draft and its lines are removed. Its history is kept.
          </DialogContentText>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          color="error"
          variant="contained"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
            } catch (err) {
              setError(messageOf(err));
              setBusy(false);
            }
          }}
        >
          Delete draft
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function ReverseDialog({
  company,
  voucher,
  onClose,
  onReversed,
}: {
  company: CompanySummary;
  voucher: Voucher;
  onClose: () => void;
  onReversed: (reversal: Voucher) => void;
}) {
  const [date, setDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function reverse() {
    setBusy(true);
    setErrors({});
    try {
      onReversed(
        await reverseVoucher(company.id, voucher.id, {
          reversalDate: date?.isValid() ? date.format('YYYY-MM-DD') : '',
          reason: reason.trim(),
        }),
      );
    } catch (err) {
      setErrors({
        ...(err instanceof ApiError ? err.fieldErrors : {}),
        form: messageOf(err),
      });
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} aria-labelledby="reverse-title" fullWidth maxWidth="sm">
      <DialogTitle id="reverse-title">Reverse voucher {voucher.number}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            A new {voucherTypeLabel(voucher.type).toLowerCase()} voucher is posted with the debits
            and credits swapped. This voucher stays as it is.
          </DialogContentText>
          <DatePicker
            label="Reversal date"
            value={date}
            onChange={setDate}
            format="DD/MM/YYYY"
            slotProps={{
              textField: { error: Boolean(errors.reversalDate), helperText: errors.reversalDate },
            }}
          />
          <TextField
            label="Reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            error={Boolean(errors.reason)}
            helperText={errors.reason ?? 'Shown in the reversal narration.'}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" color="warning" onClick={() => void reverse()} disabled={busy}>
          Reverse voucher
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function LateEntryDialog({
  onClose,
  onRequest,
}: {
  onClose: () => void;
  onRequest: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function request() {
    setBusy(true);
    setErrors({});
    try {
      await onRequest(reason.trim());
    } catch (err) {
      setErrors({ ...(err instanceof ApiError ? err.fieldErrors : {}), form: messageOf(err) });
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} aria-labelledby="late-entry-title" fullWidth maxWidth="sm">
      <DialogTitle id="late-entry-title">Request late entry</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            The voucher is dated in a closed month. Another user with approval rights must approve
            the late entry before it can be posted.
          </DialogContentText>
          <TextField
            label="Reason"
            required
            multiline
            minRows={2}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            error={Boolean(errors.reason)}
            helperText={errors.reason}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" color="warning" onClick={() => void request()} disabled={busy}>
          Request late entry
        </Button>
      </DialogActions>
    </Dialog>
  );
}
