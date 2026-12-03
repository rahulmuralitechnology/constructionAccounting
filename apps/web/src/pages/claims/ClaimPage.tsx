import { useState } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
} from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Step from '@mui/material/Step';
import StepLabel from '@mui/material/StepLabel';
import Stepper from '@mui/material/Stepper';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import DownloadIcon from '@mui/icons-material/Download';
import EditIcon from '@mui/icons-material/Edit';
import PaymentsIcon from '@mui/icons-material/Payments';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import PostAddIcon from '@mui/icons-material/PostAdd';
import SendIcon from '@mui/icons-material/Send';
import VisibilityIcon from '@mui/icons-material/Visibility';
import {
  can,
  canPostClaim,
  canSettleClaim,
  canSubmitClaim,
  CLAIM_LINE_TYPE_LABELS,
  CLAIM_METHOD_LABELS,
  CLAIM_STATUS_LABELS,
  claimEmployeeLabel,
  claimLifecycleSteps,
  claimRouteLabel,
  claimSettlementPayablePaise,
  computeAdvanceSettlement,
  DOCUMENT_EXTENSIONS,
  formatIsoDate,
  formatMilliQuantity,
  formatPaise,
  isClaimEditable,
  isClaimReimbursementPayable,
  isPreviewableDocument,
  missingReceiptSummaryLabel,
  PAYMENT_MODES,
  paymentModeLabel,
  paymentReferenceLabel,
  RECEIPT_ACCEPT,
  resolveDocumentMimeType,
  todayInIndia,
  validateClaimAdvanceSettlement,
  validateDocumentUpload,
  validateExpenseClaimSettlement,
  type AuditEntry,
  type ClaimLine,
  type CompanySummary,
  type DocumentTemplate,
  type EmployeeAdvanceSummary,
  type ExpenseClaim,
  type ExpenseClaimSettlementInput,
  type Ledger,
  type PaymentMode,
  type StoredDocument,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  getExpenseClaimAttachmentContent,
  postExpenseClaim,
  settleClaimWithAdvance,
  settleExpenseClaim,
  submitExpenseClaim,
  uploadClaimLineReceipt,
  uploadExpenseClaimAttachment,
} from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { PageBreadcrumbs } from '../../components/PageBreadcrumbs';
import { DocumentStatusChip } from '../../components/StatusChip';
import { PrintDocumentDialog } from '../../components/PrintDocumentDialog';
import { ApprovalPanel } from '../approvals/ApprovalPanel';
import { EditRequestPanel } from '../approvals/EditRequestPanel';
import { HelpLink } from '../help/HelpLink';
import { AttachmentsSection } from '../attachments/AttachmentsSection';
import { CameraCaptureDialog } from '../attachments/CameraCaptureDialog';
import { DocumentPreviewDialog, type PreviewDocument } from '../attachments/DocumentPreviewDialog';
import { readBase64, saveFile } from '../attachments/file-utils';
import { BillableStatusChip } from '../billable-costs/BillableStatusChip';
import { PolicyFlagsAlert, PolicyFlagsSummaryChip } from '../expenses/PolicyFlagsAlert';
import { claimStatusChipProps } from './claimStatusChip';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface ClaimData {
  company: CompanySummary;
  claim: ExpenseClaim;
  history: AuditEntry[];
  attachments: StoredDocument[];
  userId: string;
  /** Ledgers available when posting; empty unless the user may post. */
  ledgers: Ledger[];
  /** Open employee advances available to apply against an approved claim. */
  openAdvances: EmployeeAdvanceSummary[];
  template?: DocumentTemplate | null;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function ClaimPage() {
  const {
    company,
    claim,
    history,
    attachments,
    userId,
    ledgers,
    openAdvances,
    template = null,
  } = useLoaderData() as ClaimData;
  const { syncStatus, isOfflinePostingBlocked, isOfflineReadOnly } = useOfflineRestrictions();
  const theme = useTheme();
  const isSmUp = useMediaQuery(theme.breakpoints.up('sm'));
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const location = useLocation();

  const [posting, setPosting] = useState(false);
  const [settlingAdvance, setSettlingAdvance] = useState(false);
  const [settling, setSettling] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingLineNo, setUploadingLineNo] = useState<number | null>(null);
  const [capturingLineNo, setCapturingLineNo] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    (location.state as { notice?: string } | null)?.notice ?? null,
  );
  const [preview, setPreview] = useState<PreviewDocument | null>(null);

  const claimsPath = `/c/${company.id}/claims`;
  const editable = isClaimEditable(claim.status);
  const lifecycle = claimLifecycleSteps(claim.status);
  const returned =
    claim.status === 'returned' && claim.approval
      ? ([...claim.approval.events].reverse().find((event) => event.action === 'return') ??
        claim.approval.events.at(-1))
      : undefined;
  const rejected =
    claim.status === 'rejected' && claim.approval
      ? ([...claim.approval.events].reverse().find((event) => event.action === 'reject') ??
        claim.approval.events.at(-1))
      : undefined;

  async function submit() {
    const wasReturned = claim.status === 'returned';
    setSubmitting(true);
    setError(null);
    try {
      await submitExpenseClaim(company.id, claim.id);
      await revalidator.revalidate();
      setNotice(wasReturned ? 'Resubmitted for approval.' : 'Submitted for approval.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : UNREACHABLE);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLineReceiptUpload(lineNo: number, file: File) {
    const problems = validateDocumentUpload({
      category: 'receipt',
      fileName: file.name,
      sizeBytes: file.size,
    });
    if (Object.keys(problems).length > 0) {
      setError(problems.file ?? problems.category ?? 'Select a valid receipt file.');
      return;
    }

    setUploadingLineNo(lineNo);
    setError(null);
    try {
      await uploadClaimLineReceipt(company.id, claim.id, lineNo, {
        category: 'receipt',
        fileName: file.name,
        contentType: file.type,
        dataBase64: await readBase64(file),
      });
      await revalidator.revalidate();
      setNotice(`Receipt ${file.name} attached to line ${lineNo}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : UNREACHABLE);
    } finally {
      setUploadingLineNo(null);
    }
  }

  async function downloadReceipt(line: ClaimLine) {
    if (!line.receiptAttachmentId) return;
    setError(null);
    try {
      const content = await getExpenseClaimAttachmentContent(
        company.id,
        claim.id,
        line.receiptAttachmentId,
      );
      saveFile(content.fileName, content.contentType, content.dataBase64);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : UNREACHABLE);
    }
  }

  async function viewReceipt(line: ClaimLine) {
    if (!line.receiptAttachmentId) return;
    setError(null);
    try {
      const content = await getExpenseClaimAttachmentContent(
        company.id,
        claim.id,
        line.receiptAttachmentId,
      );
      const mimeType =
        resolveDocumentMimeType({ contentType: content.contentType, fileName: content.fileName }) ??
        content.contentType;
      setPreview({
        fileName: content.fileName,
        contentType: mimeType,
        dataBase64: content.dataBase64,
        sizeBytes: line.receiptSizeBytes ?? undefined,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : UNREACHABLE);
    }
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <Box>
          <PageBreadcrumbs
            items={[
              { label: 'Overview', to: `/c/${company.id}` },
              { label: 'Expenses', to: `/c/${company.id}/expenses` },
              { label: 'Travel & Site Claims', to: claimsPath },
              { label: `Claim ${claim.claimNumber}` },
            ]}
          />
          <Button startIcon={<ArrowBackIcon />} onClick={() => navigate(claimsPath)} sx={{ mb: 1 }}>
            All travel & site claims
          </Button>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="overline" color="secondary" component="p">
                {company.legalName}
              </Typography>
              <Stack
                direction="row"
                spacing={1.5}
                useFlexGap
                sx={{ alignItems: 'center', flexWrap: 'wrap' }}
              >
                <Typography variant="h4" component="h1">
                  Travel & site claim {claim.claimNumber}
                </Typography>
                <DocumentStatusChip
                  ariaLabel="Claim status"
                  status={claim.status}
                  {...claimStatusChipProps(claim.status)}
                  label={CLAIM_STATUS_LABELS[claim.status]}
                />
                <Chip
                  aria-label="Receipt status"
                  color={claim.missingReceiptCount > 0 ? 'warning' : 'success'}
                  variant={claim.missingReceiptCount > 0 ? 'filled' : 'outlined'}
                  label={missingReceiptSummaryLabel(claim.missingReceiptCount, claim.method)}
                />
                <BillableStatusChip
                  status={claim.billableStatus}
                  size="medium"
                  ariaLabel="Billable status"
                />
                <HelpLink guideId="claims-guide" label="Claims guide" companyId={company.id} />
                <PolicyFlagsSummaryChip
                  flags={claim.policyFlags}
                  size="medium"
                  ariaLabel="Policy status"
                />
              </Stack>
              <PageHelpLine />
            </Box>

            <Stack
              direction="row"
              spacing={1.5}
              useFlexGap
              sx={{ flexWrap: 'wrap', alignItems: 'center' }}
            >
              <PrintDocumentDialog
                company={company}
                documentType="claim"
                documentId={claim.id}
                documentTitle="Expense Claim"
                documentNumber={claim.claimNumber}
                documentDate={formatIsoDate(claim.fromDate)}
                statusLabel={CLAIM_STATUS_LABELS[claim.status]}
                partyLabel="Employee"
                partyName={claimEmployeeLabel(claim)}
                projectLabel={claim.projectName}
                reference={claim.voucher?.number}
                narration={claim.narration}
                template={template}
                metadata={[
                  { label: 'Method', value: CLAIM_METHOD_LABELS[claim.method] },
                  {
                    label: 'Travel dates',
                    value: `${formatIsoDate(claim.fromDate)} – ${formatIsoDate(claim.toDate)}`,
                  },
                  { label: 'Route', value: claimRouteLabel(claim) },
                  { label: 'Purpose', value: claim.purpose },
                  ...(claim.siteName ? [{ label: 'Site', value: claim.siteName }] : []),
                  ...(claim.departmentName
                    ? [{ label: 'Department', value: claim.departmentName }]
                    : []),
                  ...(claim.clientName ? [{ label: 'Client', value: claim.clientName }] : []),
                ]}
                columns={[
                  { header: '#' },
                  { header: 'Date' },
                  { header: 'Type' },
                  { header: 'Description' },
                  { header: 'Expense ledger' },
                  { header: 'Amount', align: 'right' },
                ]}
                rows={claim.lines.map((line) => [
                  String(line.lineNo),
                  formatIsoDate(line.expenseDate),
                  CLAIM_LINE_TYPE_LABELS[line.lineType],
                  line.description,
                  line.ledgerName ?? '—',
                  formatPaise(line.amountPaise),
                ])}
                summaryLines={[
                  {
                    label: 'Claim total',
                    value: formatPaise(claim.totalPaise),
                    bold: claim.advanceAppliedPaise <= 0,
                  },
                  ...(claim.advanceAppliedPaise > 0
                    ? [
                        {
                          label: 'Advance applied',
                          value: formatPaise(claim.advanceAppliedPaise),
                        },
                        {
                          label: 'Net payable',
                          value: formatPaise(
                            Math.max(0, claim.totalPaise - claim.advanceAppliedPaise),
                          ),
                          bold: true,
                        },
                      ]
                    : []),
                ]}
                onExported={() => void revalidator.revalidate()}
              />

              {canPostClaim(claim.status) && can(company.role, 'accounting', 'post') && (
                <>
                  {openAdvances.length > 0 && (
                    <Button
                      variant="contained"
                      startIcon={<PaymentsIcon />}
                      disabled={Boolean(syncStatus?.offline) || isOfflinePostingBlocked}
                      onClick={() => setSettlingAdvance(true)}
                    >
                      Settle against advance
                    </Button>
                  )}
                  <Button
                    variant={openAdvances.length > 0 ? 'outlined' : 'contained'}
                    startIcon={<PostAddIcon />}
                    disabled={Boolean(syncStatus?.offline) || isOfflinePostingBlocked}
                    onClick={() => setPosting(true)}
                  >
                    Post claim
                  </Button>
                  {isClaimReimbursementPayable(claim) && (
                    <Button
                      variant="outlined"
                      startIcon={<PaymentsIcon />}
                      disabled={Boolean(syncStatus?.offline) || isOfflinePostingBlocked}
                      onClick={() =>
                        navigate(
                          `/c/${company.id}/reimbursements/new?employeeId=${claim.employeeId}&claimId=${claim.id}`,
                        )
                      }
                    >
                      Pay reimbursement
                    </Button>
                  )}
                </>
              )}

              {canSettleClaim(claim.status) && can(company.role, 'accounting', 'post') && (
                <>
                  {isClaimReimbursementPayable(claim) && (
                    <Button
                      variant="outlined"
                      startIcon={<PaymentsIcon />}
                      disabled={Boolean(syncStatus?.offline) || isOfflinePostingBlocked}
                      onClick={() =>
                        navigate(
                          `/c/${company.id}/reimbursements/new?employeeId=${claim.employeeId}&claimId=${claim.id}`,
                        )
                      }
                    >
                      Pay reimbursement
                    </Button>
                  )}
                  <Button
                    variant="contained"
                    startIcon={<PaymentsIcon />}
                    disabled={Boolean(syncStatus?.offline) || isOfflinePostingBlocked}
                    onClick={() => setSettling(true)}
                  >
                    Settle claim
                  </Button>
                </>
              )}

              {editable && (
                <>
                  {can(company.role, 'accounting', 'edit') && (
                    <Button
                      variant="outlined"
                      startIcon={<EditIcon />}
                      disabled={isOfflineReadOnly}
                      onClick={() => navigate(`${claimsPath}/${claim.id}/edit`)}
                    >
                      Edit claim
                    </Button>
                  )}
                  {canSubmitClaim(claim.status) && can(company.role, 'accounting', 'create') && (
                    <Button
                      variant="contained"
                      startIcon={<SendIcon />}
                      disabled={submitting || isOfflineReadOnly}
                      onClick={() => void submit()}
                    >
                      {claim.status === 'returned'
                        ? 'Resubmit for approval'
                        : 'Submit for approval'}
                    </Button>
                  )}
                </>
              )}
            </Stack>
          </Stack>
        </Box>

        {error && <Alert severity="error">{error}</Alert>}

        {returned && (
          <Alert severity="warning" aria-label="Returned for correction">
            Returned by {returned.actorName} at {returned.stepName}: “{returned.comment}”. Correct
            the claim and submit it again.
          </Alert>
        )}

        {claim.status === 'rejected' && (
          <Alert severity="error" aria-label="Claim rejected">
            {rejected
              ? `Rejected by ${rejected.actorName} at ${rejected.stepName}: “${rejected.comment}”. Edit the claim details and resubmit for Owner approval.`
              : 'This claim was rejected. Edit the claim details and resubmit for Owner approval.'}
          </Alert>
        )}

        <PolicyFlagsAlert flags={claim.policyFlags} />

        {claim.missingReceiptCount > 0 && (
          <Alert severity="warning" aria-label="Missing receipt warning">
            Missing receipt on {claim.missingReceiptCount} expense{' '}
            {claim.missingReceiptCount === 1 ? 'line' : 'lines'} (line{' '}
            {claim.missingReceiptLineNos.join(', ')}). Attach the supporting bill or receipt before
            settlement.
          </Alert>
        )}

        {canPostClaim(claim.status) && openAdvances.length > 0 && (
          <Alert severity="info" aria-label="Open advance available">
            {claimEmployeeLabel(claim)} has{' '}
            {openAdvances.length === 1
              ? `open advance ${openAdvances[0]!.advanceNumber} (${formatPaise(openAdvances[0]!.outstandingPaise)} available)`
              : `${openAdvances.length} open advances`}{' '}
            that can be settled against this claim.
          </Alert>
        )}

        <Paper
          variant="outlined"
          component="section"
          aria-label="Claim lifecycle"
          sx={{ p: { xs: 2, sm: 2.5 } }}
        >
          <Stepper
            activeStep={lifecycle.activeStep}
            orientation={isSmUp ? 'horizontal' : 'vertical'}
            alternativeLabel={isSmUp}
            aria-label="Lifecycle progression"
          >
            {lifecycle.steps.map((step) => (
              <Step key={step.key} completed={step.completed}>
                <StepLabel error={step.error}>
                  {step.key === 'posted' ? (
                    <Tooltip title="Posted to accounts" arrow enterTouchDelay={0}>
                      <span>{step.label}</span>
                    </Tooltip>
                  ) : (
                    step.label
                  )}
                </StepLabel>
              </Step>
            ))}
          </Stepper>
        </Paper>

        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
          <Grid container spacing={2}>
            <Detail label="Employee" value={claimEmployeeLabel(claim)} />
            {claim.employeeGradeCode && claim.employeeGradeName && (
              <Detail
                label="TA/DA grade"
                value={`${claim.employeeGradeCode} · ${claim.employeeGradeName}`}
              />
            )}
            <Detail label="Method" value={CLAIM_METHOD_LABELS[claim.method]} />
            <Detail
              label="Travel dates"
              value={`${formatIsoDate(claim.fromDate)} – ${formatIsoDate(claim.toDate)}`}
            />
            <Detail label="Route" value={claimRouteLabel(claim)} />
            <Detail label="Purpose" value={claim.purpose} />
            {claim.method === 'rate' && (
              <>
                <Detail
                  label="Distance"
                  value={`${formatMilliQuantity(claim.distanceKmMilli ?? 0)} km @ ${formatPaise(claim.perKmRatePaise ?? 0)}/km (${formatPaise(claim.kmAllowancePaise)})`}
                />
                <Detail
                  label="Daily allowance"
                  value={`${formatMilliQuantity(claim.daysMilli ?? 0)} ${(claim.daysMilli ?? 0) === 1_000 ? 'day' : 'days'} @ ${formatPaise(claim.dailyAllowancePaise ?? 0)}/day (${formatPaise(claim.dailyAllowanceTotalPaise)})`}
                />
              </>
            )}
            {claim.projectName && <Detail label="Project" value={claim.projectName} />}
            {claim.clientName && <Detail label="Client" value={claim.clientName} />}
            {claim.billedInvoiceId && claim.billedInvoiceNumber && (
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <Typography variant="body2" color="text.secondary">
                  Billed on invoice
                </Typography>
                <Link
                  component={RouterLink}
                  to={`/c/${company.id}/invoices/${claim.billedInvoiceId}`}
                  aria-label="Billed on invoice"
                >
                  {claim.billedInvoiceNumber}
                </Link>
              </Grid>
            )}
            {claim.siteName && <Detail label="Site" value={claim.siteName} />}
            {claim.departmentName && <Detail label="Department" value={claim.departmentName} />}
            {claim.paidFromLedgerName && (
              <Detail label="Settled / payable ledger" value={claim.paidFromLedgerName} />
            )}
            {claim.voucher && (
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <Typography variant="body2" color="text.secondary">
                  Voucher
                </Typography>
                <Link
                  component={RouterLink}
                  to={`/c/${company.id}/vouchers/${claim.voucher.id}`}
                  aria-label="Voucher"
                >
                  {claim.voucher.number}
                </Link>
              </Grid>
            )}
            {claim.status === 'settled' && claim.settledFromLedgerName && (
              <Detail label="Settled from ledger" value={claim.settledFromLedgerName} />
            )}
            {claim.settlementDate && (
              <Detail label="Settlement date" value={formatIsoDate(claim.settlementDate)} />
            )}
            {claim.settlementMode && (
              <Detail label="Settlement mode" value={paymentModeLabel(claim.settlementMode)} />
            )}
            {claim.settlementReference && (
              <Detail label="Settlement reference" value={claim.settlementReference} />
            )}
            {claim.settlementVoucher && (
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <Typography variant="body2" color="text.secondary">
                  Settlement voucher
                </Typography>
                <Link
                  component={RouterLink}
                  to={`/c/${company.id}/vouchers/${claim.settlementVoucher.id}`}
                  aria-label="Settlement voucher"
                >
                  {claim.settlementVoucher.number}
                </Link>
              </Grid>
            )}
            {claim.reimbursementPayment && (
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <Typography variant="body2" color="text.secondary">
                  Reimbursement payment
                </Typography>
                <Link
                  component={RouterLink}
                  to={`/c/${company.id}/reimbursements/${claim.reimbursementPayment.id}`}
                  aria-label="Reimbursement payment"
                >
                  {claim.reimbursementPayment.reimbursementNumber}
                </Link>
              </Grid>
            )}
            {claim.narration && <Detail label="Notes" value={claim.narration} />}
          </Grid>
        </Paper>

        {claim.advanceSettlement && (
          <Paper
            variant="outlined"
            component="section"
            aria-label="Advance settlement"
            sx={{ p: 3 }}
          >
            <Stack spacing={2}>
              <Typography variant="h6" component="h2">
                Advance settlement
              </Typography>
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <Typography variant="body2" color="text.secondary">
                    Linked advance
                  </Typography>
                  <Typography aria-label="Linked advance">
                    <Link
                      component={RouterLink}
                      to={`/c/${company.id}/employee-advances/${claim.advanceSettlement.advanceId}`}
                    >
                      {claim.advanceSettlement.advanceNumber}
                    </Link>
                  </Typography>
                </Grid>
                <Detail
                  label="Advance available"
                  value={formatPaise(claim.advanceSettlement.advanceAvailablePaise)}
                />
                <Detail
                  label="Claim expenses"
                  value={formatPaise(claim.advanceSettlement.claimTotalPaise)}
                />
                <Detail
                  label="Applied from advance"
                  value={formatPaise(claim.advanceSettlement.appliedPaise)}
                />
                <Detail
                  label="Amount to return"
                  value={formatPaise(claim.advanceSettlement.returnDuePaise)}
                />
                <Detail
                  label="Additional reimbursement payable"
                  value={formatPaise(claim.advanceSettlement.reimbursementPayablePaise)}
                />
              </Grid>
              {claim.advanceSettlement.returnDuePaise > 0 && (
                <Alert severity="info" aria-label="Advance settlement outcome">
                  {formatPaise(claim.advanceSettlement.returnDuePaise)} to return on advance{' '}
                  {claim.advanceSettlement.advanceNumber}.
                </Alert>
              )}
              {claim.advanceSettlement.reimbursementPayablePaise > 0 && (
                <Alert
                  severity={claim.status === 'settled' ? 'success' : 'info'}
                  aria-label="Advance settlement outcome"
                >
                  {claim.status === 'settled'
                    ? `Additional reimbursement of ${formatPaise(claim.advanceSettlement.reimbursementPayablePaise)} payable has been settled.`
                    : `${formatPaise(claim.advanceSettlement.reimbursementPayablePaise)} payable to ${claim.employeeName} (${claim.paidFromLedgerName ?? 'employee payable'}).`}
                </Alert>
              )}
            </Stack>
          </Paper>
        )}

        <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
          <TableContainer>
            <Table aria-label="Claim expense lines">
              <TableHead>
                <TableRow>
                  <TableCell>#</TableCell>
                  <TableCell>Date</TableCell>
                  <TableCell>Expense type</TableCell>
                  <TableCell>Description</TableCell>
                  <TableCell>Expense ledger</TableCell>
                  <TableCell>Receipt</TableCell>
                  <TableCell align="right">Amount</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {claim.lines.map((line) => {
                  const lineFlags = (claim.policyFlags ?? []).filter(
                    (flag) => flag.lineNo === line.lineNo,
                  );
                  const lineOverLimit = lineFlags.some((flag) => flag.code === 'over_limit');
                  const lineReceiptRequired = lineFlags.some(
                    (flag) => flag.code === 'missing_required_receipt',
                  );
                  const canPreview =
                    Boolean(line.receiptAttachmentId) &&
                    Boolean(line.receiptFileName) &&
                    isPreviewableDocument({
                      fileName: line.receiptFileName!,
                      contentType: line.receiptContentType ?? '',
                    });

                  return (
                    <TableRow key={line.id}>
                      <TableCell>{line.lineNo}</TableCell>
                      <TableCell>{formatIsoDate(line.expenseDate)}</TableCell>
                      <TableCell>
                        <Stack
                          direction="row"
                          spacing={1}
                          useFlexGap
                          sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                        >
                          <Typography variant="body2" component="span">
                            {CLAIM_LINE_TYPE_LABELS[line.lineType]}
                          </Typography>
                          {lineOverLimit && (
                            <Chip size="small" color="warning" label="Over policy limit" />
                          )}
                        </Stack>
                      </TableCell>
                      <TableCell>{line.description}</TableCell>
                      <TableCell>{line.ledgerName ?? '—'}</TableCell>
                      <TableCell>
                        {claim.method === 'rate' ? (
                          <Chip
                            size="small"
                            variant="outlined"
                            label="Fixed rate (no bill required)"
                          />
                        ) : (
                          <Stack
                            direction="row"
                            spacing={1}
                            useFlexGap
                            sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                          >
                            {lineReceiptRequired && (
                              <Chip size="small" color="error" label="Receipt required" />
                            )}
                            {line.missingReceipt ? (
                              <>
                                <Chip size="small" color="warning" label="Missing receipt" />
                                {editable && can(company.role, 'accounting', 'create') && (
                                  <>
                                    <Button
                                      component="label"
                                      size="small"
                                      variant="outlined"
                                      startIcon={<AttachFileIcon />}
                                      disabled={
                                        uploadingLineNo === line.lineNo || isOfflineReadOnly
                                      }
                                    >
                                      Attach receipt
                                      <input
                                        hidden
                                        type="file"
                                        aria-label={`Receipt file for line ${line.lineNo}`}
                                        disabled={
                                          uploadingLineNo === line.lineNo || isOfflineReadOnly
                                        }
                                        accept={`${RECEIPT_ACCEPT},${DOCUMENT_EXTENSIONS.map((ext) => `.${ext}`).join(',')}`}
                                        onChange={(event) => {
                                          const file = event.target.files?.[0];
                                          event.target.value = '';
                                          if (file) void handleLineReceiptUpload(line.lineNo, file);
                                        }}
                                      />
                                    </Button>
                                    <Button
                                      type="button"
                                      size="small"
                                      variant="outlined"
                                      startIcon={<PhotoCameraIcon />}
                                      aria-label={`Capture receipt photo for line ${line.lineNo}`}
                                      disabled={
                                        uploadingLineNo === line.lineNo || isOfflineReadOnly
                                      }
                                      onClick={() => setCapturingLineNo(line.lineNo)}
                                    >
                                      Capture photo
                                    </Button>
                                  </>
                                )}
                              </>
                            ) : (
                              <>
                                <Chip
                                  size="small"
                                  color="success"
                                  variant="outlined"
                                  label="Receipt attached"
                                />
                                {line.receiptFileName && (
                                  <Typography variant="body2" component="span">
                                    {line.receiptFileName}
                                  </Typography>
                                )}
                                {canPreview && (
                                  <IconButton
                                    size="small"
                                    aria-label={`View ${line.receiptFileName}`}
                                    onClick={() => void viewReceipt(line)}
                                  >
                                    <VisibilityIcon fontSize="small" />
                                  </IconButton>
                                )}
                                <IconButton
                                  size="small"
                                  aria-label={`Download ${line.receiptFileName ?? `line ${line.lineNo} receipt`}`}
                                  onClick={() => void downloadReceipt(line)}
                                >
                                  <DownloadIcon fontSize="small" />
                                </IconButton>
                              </>
                            )}
                          </Stack>
                        )}
                      </TableCell>
                      <TableCell align="right">{formatPaise(line.amountPaise)}</TableCell>
                    </TableRow>
                  );
                })}
                <TableRow>
                  <TableCell colSpan={6} align="right" sx={{ fontWeight: 700 }}>
                    Claim total
                  </TableCell>
                  <TableCell align="right" aria-label="Claim total" sx={{ fontWeight: 700 }}>
                    {formatPaise(claim.totalPaise)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>

        {claim.approval && (
          <ApprovalPanel
            company={company}
            userId={userId}
            request={claim.approval}
            noun="claim"
            onDecided={setNotice}
          />
        )}

        <EditRequestPanel
          company={company}
          documentType="claim"
          documentId={claim.id}
          documentTitle={`${claim.claimNumber} — ${claimEmployeeLabel(claim)}`}
          documentStatus={claim.status}
          onChanged={() => void revalidator.revalidate()}
        />

        <AttachmentsSection
          title="Supporting documents"
          description="Travel approvals, boarding passes, hotel bills, and receipts kept against this claim."
          tableLabel="Claim attachments"
          documents={attachments}
          canUpload={can(company.role, 'accounting', 'create') && claim.status !== 'settled'}
          defaultCategory="receipt"
          enablePhotoCapture
          upload={(upload) => uploadExpenseClaimAttachment(company.id, claim.id, upload)}
          fetchContent={(id) => getExpenseClaimAttachmentContent(company.id, claim.id, id)}
        />

        <RecordHistory entries={history} />
      </Stack>

      {posting && (
        <PostExpenseClaimDialog
          company={company}
          claim={claim}
          ledgers={ledgers}
          onClose={() => setPosting(false)}
          onPosted={async (posted) => {
            setPosting(false);
            await revalidator.revalidate();
            setNotice(`Posted as voucher ${posted.voucher?.number}.`);
          }}
        />
      )}

      {settlingAdvance && (
        <SettleClaimWithAdvanceDialog
          company={company}
          claim={claim}
          openAdvances={openAdvances}
          ledgers={ledgers}
          onClose={() => setSettlingAdvance(false)}
          onSettled={async (settled) => {
            setSettlingAdvance(false);
            await revalidator.revalidate();
            setNotice(
              settled.status === 'settled'
                ? `Settled against ${settled.advanceSettlement?.advanceNumber} as voucher ${settled.voucher?.number}.`
                : `Applied ${settled.advanceSettlement?.advanceNumber} as voucher ${settled.voucher?.number}; ${formatPaise(settled.advanceSettlement?.reimbursementPayablePaise ?? 0)} payable.`,
            );
          }}
        />
      )}

      {settling && (
        <SettleExpenseClaimDialog
          company={company}
          claim={claim}
          ledgers={ledgers}
          onClose={() => setSettling(false)}
          onSettled={async (settled) => {
            setSettling(false);
            await revalidator.revalidate();
            setNotice(
              settled.settlementVoucher?.number && settled.paidFromLedgerNature === 'liability'
                ? `Settled as voucher ${settled.settlementVoucher.number}.`
                : 'Claim marked settled.',
            );
          }}
        />
      )}

      <DocumentPreviewDialog target={preview} onClose={() => setPreview(null)} />

      <CameraCaptureDialog
        open={capturingLineNo !== null}
        title={
          capturingLineNo !== null
            ? `Capture receipt photo for line ${capturingLineNo}`
            : 'Capture receipt photo'
        }
        onClose={() => setCapturingLineNo(null)}
        onCapture={(file) => {
          const lineNo = capturingLineNo;
          setCapturingLineNo(null);
          if (lineNo !== null) {
            void handleLineReceiptUpload(lineNo, file);
          }
        }}
      />

      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}

function PostExpenseClaimDialog({
  company,
  claim,
  ledgers,
  onClose,
  onPosted,
}: {
  company: CompanySummary;
  claim: ExpenseClaim;
  ledgers: Ledger[];
  onClose: () => void;
  onPosted: (claim: ExpenseClaim) => Promise<void>;
}) {
  const settlementLedgers = ledgers.filter(
    (ledger) => ledger.nature === 'asset' || ledger.nature === 'liability',
  );
  const expenseLedgers = ledgers.filter((ledger) => ledger.nature === 'expense');
  const needsDefaultExpenseLedger = claim.lines.some((line) => !line.ledgerId);

  const [paidFrom, setPaidFrom] = useState<Ledger | null>(null);
  const [defaultExpenseLedger, setDefaultExpenseLedger] = useState<Ledger | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function post() {
    setBusy(true);
    setErrors({});
    try {
      await onPosted(
        await postExpenseClaim(company.id, claim.id, {
          paidFromLedgerId: paidFrom?.id ?? '',
          defaultExpenseLedgerId: needsDefaultExpenseLedger
            ? (defaultExpenseLedger?.id ?? null)
            : null,
        }),
      );
    } catch (err) {
      setErrors(
        err instanceof ApiError ? { ...err.fieldErrors, form: err.message } : { form: UNREACHABLE },
      );
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      aria-labelledby="post-expense-claim-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="post-expense-claim-title">Post TA/DA claim {claim.claimNumber}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            Posting debits {formatPaise(claim.totalPaise)} across the claim expense ledgers and
            credits the selected cash, bank, or employee payable ledger on{' '}
            {formatIsoDate(claim.toDate)}.
          </DialogContentText>
          {needsDefaultExpenseLedger && (
            <Autocomplete
              options={expenseLedgers}
              value={defaultExpenseLedger}
              onChange={(_, next) => setDefaultExpenseLedger(next)}
              getOptionLabel={(ledger) => ledger.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Travel expense ledger"
                  required
                  error={Boolean(errors.defaultExpenseLedgerId)}
                  helperText={
                    errors.defaultExpenseLedgerId ??
                    'Used for expense lines that do not specify an individual expense ledger.'
                  }
                />
              )}
            />
          )}
          <Autocomplete
            options={settlementLedgers}
            value={paidFrom}
            onChange={(_, next) => setPaidFrom(next)}
            getOptionLabel={(ledger) =>
              `${ledger.name} (${ledger.nature === 'asset' ? 'Asset' : 'Liability'})`
            }
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Paid from or payable ledger"
                required
                error={Boolean(errors.paidFromLedgerId)}
                helperText={
                  errors.paidFromLedgerId ??
                  'Choose a cash/bank asset ledger for immediate reimbursement, or a liability ledger to accrue employee payable.'
                }
              />
            )}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void post()} disabled={busy}>
          Post
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function SettleClaimWithAdvanceDialog({
  company,
  claim,
  openAdvances,
  ledgers,
  onClose,
  onSettled,
}: {
  company: CompanySummary;
  claim: ExpenseClaim;
  openAdvances: EmployeeAdvanceSummary[];
  ledgers: Ledger[];
  onClose: () => void;
  onSettled: (claim: ExpenseClaim) => Promise<void>;
}) {
  const expenseLedgers = ledgers.filter((ledger) => ledger.nature === 'expense');
  const liabilityLedgers = ledgers.filter((ledger) => ledger.nature === 'liability');
  const needsDefaultExpenseLedger = claim.lines.some((line) => !line.ledgerId);

  const [selectedAdvance, setSelectedAdvance] = useState<EmployeeAdvanceSummary | null>(
    () => openAdvances[0] ?? null,
  );
  const [defaultExpenseLedger, setDefaultExpenseLedger] = useState<Ledger | null>(null);
  const [payableLedger, setPayableLedger] = useState<Ledger | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const calc = selectedAdvance
    ? computeAdvanceSettlement(selectedAdvance.outstandingPaise, claim.totalPaise)
    : computeAdvanceSettlement(0, claim.totalPaise);

  async function applyAdvance() {
    const fieldErrors = validateClaimAdvanceSettlement(claim, calc, {
      advanceId: selectedAdvance?.id ?? '',
      defaultExpenseLedgerId: needsDefaultExpenseLedger ? (defaultExpenseLedger?.id ?? null) : null,
      defaultExpenseNature: needsDefaultExpenseLedger
        ? (defaultExpenseLedger?.nature ?? null)
        : null,
      payableLedgerId: calc.reimbursementPayablePaise > 0 ? (payableLedger?.id ?? null) : null,
      payableNature: calc.reimbursementPayablePaise > 0 ? (payableLedger?.nature ?? null) : null,
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setBusy(true);
    setErrors({});
    try {
      await onSettled(
        await settleClaimWithAdvance(company.id, claim.id, {
          advanceId: selectedAdvance!.id,
          defaultExpenseLedgerId: needsDefaultExpenseLedger
            ? (defaultExpenseLedger?.id ?? null)
            : null,
          payableLedgerId: calc.reimbursementPayablePaise > 0 ? (payableLedger?.id ?? null) : null,
        }),
      );
    } catch (err) {
      setErrors(
        err instanceof ApiError ? { ...err.fieldErrors, form: err.message } : { form: UNREACHABLE },
      );
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      aria-labelledby="settle-claim-advance-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="settle-claim-advance-title">
        Settle TA/DA claim {claim.claimNumber} against advance
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <Autocomplete
            options={openAdvances}
            value={selectedAdvance}
            onChange={(_, next) => setSelectedAdvance(next)}
            getOptionLabel={(adv) =>
              `${adv.advanceNumber} — ${adv.purpose} (${formatPaise(adv.outstandingPaise)} available)`
            }
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Employee advance"
                required
                error={Boolean(errors.advanceId)}
                helperText={
                  errors.advanceId ??
                  'Select the open employee advance to offset against this claim.'
                }
              />
            )}
          />

          {selectedAdvance && (
            <Paper
              variant="outlined"
              component="section"
              aria-label="Advance settlement preview"
              sx={{ p: 2 }}
            >
              <Stack spacing={1.5}>
                <Typography variant="subtitle2">Settlement preview</Typography>
                <Grid container spacing={1.5}>
                  <Grid size={{ xs: 6 }}>
                    <Typography variant="body2" color="text.secondary">
                      Advance available
                    </Typography>
                    <Typography aria-label="Preview advance available">
                      {formatPaise(calc.advanceOutstandingPaise)}
                    </Typography>
                  </Grid>
                  <Grid size={{ xs: 6 }}>
                    <Typography variant="body2" color="text.secondary">
                      Claim expenses
                    </Typography>
                    <Typography aria-label="Preview claim expenses">
                      {formatPaise(calc.claimTotalPaise)}
                    </Typography>
                  </Grid>
                  <Grid size={{ xs: 6 }}>
                    <Typography variant="body2" color="text.secondary">
                      Applied from advance
                    </Typography>
                    <Typography aria-label="Preview applied from advance" sx={{ fontWeight: 600 }}>
                      {formatPaise(calc.appliedPaise)}
                    </Typography>
                  </Grid>
                  <Grid size={{ xs: 6 }}>
                    <Typography variant="body2" color="text.secondary">
                      Amount to return
                    </Typography>
                    <Typography aria-label="Preview amount to return" sx={{ fontWeight: 600 }}>
                      {formatPaise(calc.returnDuePaise)}
                    </Typography>
                  </Grid>
                  <Grid size={{ xs: 12 }}>
                    <Typography variant="body2" color="text.secondary">
                      Additional reimbursement payable
                    </Typography>
                    <Typography aria-label="Preview reimbursement payable" sx={{ fontWeight: 600 }}>
                      {formatPaise(calc.reimbursementPayablePaise)}
                    </Typography>
                  </Grid>
                </Grid>
                <Alert severity="info">
                  {calc.returnDuePaise > 0
                    ? `${formatPaise(calc.returnDuePaise)} to return — claim is fully covered by ${selectedAdvance.advanceNumber} and will be marked Settled.`
                    : calc.reimbursementPayablePaise > 0
                      ? `${formatPaise(calc.reimbursementPayablePaise)} payable — ${selectedAdvance.advanceNumber} will be settled in full and ${formatPaise(calc.reimbursementPayablePaise)} will be accrued to the employee payable ledger.`
                      : `Exact match — both ${claim.claimNumber} and ${selectedAdvance.advanceNumber} will be marked Settled.`}
                </Alert>
              </Stack>
            </Paper>
          )}

          {needsDefaultExpenseLedger && (
            <Autocomplete
              options={expenseLedgers}
              value={defaultExpenseLedger}
              onChange={(_, next) => setDefaultExpenseLedger(next)}
              getOptionLabel={(ledger) => ledger.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Travel expense ledger"
                  required
                  error={Boolean(errors.defaultExpenseLedgerId)}
                  helperText={
                    errors.defaultExpenseLedgerId ??
                    'Used for expense lines that do not specify an individual expense ledger.'
                  }
                />
              )}
            />
          )}

          {calc.reimbursementPayablePaise > 0 && (
            <Autocomplete
              options={liabilityLedgers}
              value={payableLedger}
              onChange={(_, next) => setPayableLedger(next)}
              getOptionLabel={(ledger) => ledger.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Employee payable ledger"
                  required
                  error={Boolean(errors.payableLedgerId)}
                  helperText={
                    errors.payableLedgerId ??
                    'Select the liability ledger to accrue the additional reimbursement payable owed to the employee.'
                  }
                />
              )}
            />
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void applyAdvance()} disabled={busy}>
          Apply advance
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function SettleExpenseClaimDialog({
  company,
  claim,
  ledgers,
  onClose,
  onSettled,
}: {
  company: CompanySummary;
  claim: ExpenseClaim;
  ledgers: Ledger[];
  onClose: () => void;
  onSettled: (claim: ExpenseClaim) => Promise<void>;
}) {
  const paidFromNature = claim.paidFromLedgerNature ?? 'liability';
  const requiresPayment = paidFromNature === 'liability';
  const settlementAmountPaise = claimSettlementPayablePaise(claim);
  const cashAndBankLedgers = ledgers.filter((ledger) => ledger.nature === 'asset');

  const today = todayInIndia();
  const initialDate = claim.toDate > today ? claim.toDate : today;

  const [settlementDate, setSettlementDate] = useState<Dayjs | null>(dayjs(initialDate));
  const [settledFrom, setSettledFrom] = useState<Ledger | null>(null);
  const [mode, setMode] = useState<PaymentMode>('bank_transfer');
  const [reference, setReference] = useState('');
  const [narration, setNarration] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function settle() {
    const isoDate = settlementDate?.isValid() ? settlementDate.format('YYYY-MM-DD') : '';
    const input: ExpenseClaimSettlementInput = {
      settlementDate: isoDate,
      settledFromLedgerId: requiresPayment ? (settledFrom?.id ?? null) : claim.paidFromLedgerId,
      mode: requiresPayment ? mode : null,
      reference: reference.trim(),
      narration: narration.trim(),
    };

    const fieldErrors = validateExpenseClaimSettlement(input, {
      claimFromDate: claim.fromDate,
      paidFromNature,
      settledFromLedgerId: requiresPayment ? (settledFrom?.id ?? null) : claim.paidFromLedgerId,
      settledFromNature: requiresPayment ? (settledFrom?.nature ?? null) : 'asset',
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setBusy(true);
    setErrors({});
    try {
      await onSettled(await settleExpenseClaim(company.id, claim.id, input));
    } catch (err) {
      setErrors(
        err instanceof ApiError ? { ...err.fieldErrors, form: err.message } : { form: UNREACHABLE },
      );
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      aria-labelledby="settle-expense-claim-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="settle-expense-claim-title">
        Settle TA/DA claim {claim.claimNumber}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            {requiresPayment
              ? `Settling reimburses ${formatPaise(settlementAmountPaise)} to ${claim.employeeName}, debiting ${claim.paidFromLedgerName ?? 'the employee payable ledger'} and crediting the selected cash or bank ledger.`
              : `This claim was already paid directly from ${claim.paidFromLedgerName ?? 'a cash or bank ledger'}${claim.voucher?.number ? ` under voucher ${claim.voucher.number}` : ''}. Confirming marks the claim settled without posting a duplicate payment.`}
          </DialogContentText>

          <DatePicker
            label="Settlement date"
            value={settlementDate}
            onChange={setSettlementDate}
            format="DD/MM/YYYY"
            slotProps={{
              textField: {
                required: true,
                error: Boolean(errors.settlementDate),
                helperText: errors.settlementDate,
              },
            }}
          />

          {requiresPayment && (
            <>
              <Autocomplete
                options={cashAndBankLedgers}
                value={settledFrom}
                onChange={(_, next) => setSettledFrom(next)}
                getOptionLabel={(ledger) => ledger.name}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Paid from (cash or bank ledger)"
                    required
                    error={Boolean(errors.settledFromLedgerId)}
                    helperText={
                      errors.settledFromLedgerId ??
                      'Select the cash or bank account reimbursing the employee.'
                    }
                  />
                )}
              />
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  select
                  label="Payment mode"
                  value={mode}
                  onChange={(event) => setMode(event.target.value as PaymentMode)}
                  error={Boolean(errors.mode)}
                  helperText={errors.mode}
                  sx={{ minWidth: { sm: 190 } }}
                >
                  {PAYMENT_MODES.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  label={paymentReferenceLabel(mode)}
                  required={mode === 'cheque'}
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  error={Boolean(errors.reference)}
                  helperText={errors.reference}
                  sx={{ flexGrow: 1 }}
                />
              </Stack>
            </>
          )}

          <TextField
            label="Settlement notes"
            value={narration}
            onChange={(event) => setNarration(event.target.value)}
            error={Boolean(errors.narration)}
            helperText={errors.narration ?? 'Optional remarks recorded on the settlement.'}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void settle()} disabled={busy}>
          Settle
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography aria-label={label}>{value}</Typography>
    </Grid>
  );
}
