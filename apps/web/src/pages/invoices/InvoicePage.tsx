import { useEffect, useState } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
  useSearchParams,
} from 'react-router';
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
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/Edit';
import PaymentsIcon from '@mui/icons-material/Payments';
import PostAddIcon from '@mui/icons-material/PostAdd';
import ReplayIcon from '@mui/icons-material/Replay';
import ShareIcon from '@mui/icons-material/Share';
import {
  BILLABLE_COST_SOURCE_LABELS,
  buildStoredPeriodChronologicalRows,
  INVOICE_RECEIPT_STATE_LABELS,
  INVOICE_STATUS_LABELS,
  can,
  closingBalanceLabel,
  computePeriodStatementColumnTotals,
  formatBillingMarkupRate,
  formatCpProfitLabel,
  formatIsoDate,
  formatMilestonePercentage,
  formatPaise,
  formatPeriodProfitLabel,
  formatQuantity,
  formatQuantityCompact,
  invoiceNetReceivable,
  invoiceOutstanding,
  invoiceReceiptState,
  invoiceRetentionHeld,
  paymentModeLabel,
  type AuditEntry,
  type CompanySummary,
  type DocumentTemplate,
  type Invoice,
  type Ledger,
  type PaymentMode,
  type ReceiptSummary,
  type StoredDocument,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  deleteInvoice,
  ensureDefaultLedgers,
  getInvoiceAttachmentContent,
  postInvoice,
  uploadInvoiceAttachment,
} from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { CancelAndFixDialog } from '../../components/CancelAndFixDialog';
import {
  DocumentFlowStepper,
  STANDARD_LIFECYCLE_STEPS,
  type LinkedDocLink,
} from '../../components/DocumentFlowStepper';
import { PageBreadcrumbs } from '../../components/PageBreadcrumbs';
import { DocumentStatusChip } from '../../components/StatusChip';
import {
  PrintDocumentDialog,
  type PrintDocumentExtraSection,
} from '../../components/PrintDocumentDialog';
import {
  NO_RECEIVABLE_LEDGER_TEXT,
  NO_RETENTION_RECEIVABLE_LEDGER_TEXT,
  filterReceivableLedgers,
  filterRetentionReceivableLedgers,
  findOutputGstLedger,
  findReceivableLedger,
  findRetentionReceivableLedger,
} from '../../components/defaultLedgers';
// import { formatDocumentTaxLabel } from '../tax/taxCodeUtils';
import { AttachmentsSection } from '../attachments/AttachmentsSection';
import { InvoiceReceiptsSection } from '../receipts/InvoiceReceiptsSection';
import { CreditNotesSection } from './CreditNotesSection';
import { InvoiceTotals } from './InvoiceTotals';
import { PeriodBillingStatementSection } from './PeriodBillingStatementSection';
import { ShareClientBillDialog } from './ShareClientBillDialog';
import { RetentionSection } from './RetentionSection';
import { PageHelpLine } from '../../components/PageHelpLine';
import { PeriodBillLockBanner, PeriodLockStatusChip } from '../../components/PeriodBillLockBanner';

export interface InvoiceData {
  company: CompanySummary;
  invoice: Invoice;
  history: AuditEntry[];
  attachments: StoredDocument[];
  userId: string;
  /** Ledgers to post to; empty unless the user may post. */
  ledgers: Ledger[];
  /** Unallocated receipts for this customer, offered on posted unpaid invoices. */
  unallocatedReceipts: ReceiptSummary[];
  template?: DocumentTemplate | null;
  bankDetails?: string[];
  reversedBy?: { id: string; number: string | null } | null;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function InvoicePage() {
  const {
    company,
    invoice,
    history,
    attachments,
    ledgers,
    unallocatedReceipts,
    template = null,
    bankDetails = [],
    reversedBy = null,
  } = useLoaderData() as InvoiceData;
  const { isOfflinePostingBlocked, isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [shareOpen, setShareOpen] = useState(() => searchParams.get('share') === '1');
  useEffect(() => {
    if (searchParams.get('share') === '1') {
      setShareOpen(true);
    }
  }, [searchParams]);
  const handleCloseShare = () => {
    setShareOpen(false);
    if (searchParams.has('share')) {
      const next = new URLSearchParams(searchParams);
      next.delete('share');
      setSearchParams(next, { replace: true });
    }
  };
  const pb = invoice.periodBilling;
  const periodChronRows = pb
    ? buildStoredPeriodChronologicalRows(pb, invoice, invoice.creditNotes)
    : [];
  const periodColTotals = pb
    ? computePeriodStatementColumnTotals(pb, invoice, invoice.creditNotes)
    : null;
  const periodExtraSections: PrintDocumentExtraSection[] = pb
    ? [
        ...(pb.deferredItems.length > 0
          ? [
              {
                title: `Not Billed — Moved to Next Month (${formatPaise(pb.amountNotBilledPaise)})`,
                columns: [
                  { header: 'Date' },
                  { header: 'Category' },
                  { header: 'Particulars' },
                  { header: 'Qty / Unit' },
                  { header: 'Next Month Note' },
                  { header: 'Amount', align: 'right' as const },
                ],
                rows: pb.deferredItems.map((item) => [
                  formatIsoDate(item.entryDate),
                  item.categoryLabel,
                  item.description,
                  item.quantityLabel || '',
                  item.deferralNote || 'Moved to next month',
                  formatPaise(item.baseAmountPaise),
                ]),
              },
            ]
          : []),
        ...(pb.payments.length > 0
          ? [
              {
                title: 'Interim Client Payments Received',
                columns: [
                  { header: 'Date' },
                  { header: 'Voucher / Reference' },
                  { header: 'Mode' },
                  { header: 'Applied Amount', align: 'right' as const },
                ],
                rows: pb.payments.map((pay) => [
                  formatIsoDate(pay.receiptDate),
                  pay.voucherNumber || pay.reference || 'Receipt',
                  paymentModeLabel(pay.mode as PaymentMode),
                  formatPaise(pay.appliedPaise),
                ]),
              },
            ]
          : []),
        ...((pb.unbilledAttendance?.length ?? 0) > 0
          ? [
              {
                title: 'Unbilled Site Work / Attendance Log (During Period)',
                columns: [
                  { header: 'Date' },
                  { header: 'Activity' },
                  { header: 'Contractor' },
                  { header: 'Qty / Unit' },
                  { header: 'Hours', align: 'right' as const },
                  { header: 'Notes' },
                ],
                rows: (pb.unbilledAttendance ?? []).map((att) => [
                  formatIsoDate(att.workDate),
                  att.activity,
                  att.contractorName,
                  att.quantityLabel,
                  att.hoursCenti > 0 ? formatQuantityCompact(att.hoursCenti * 10) : '—',
                  att.notes || '—',
                ]),
              },
            ]
          : []),
        ...((pb.labourBreakdown?.length ?? 0) > 0
          ? [
              {
                title: 'Labour Attendance & Wage Breakdown',
                columns: [
                  { header: 'Date' },
                  { header: 'Contractor' },
                  { header: 'Activity' },
                  { header: 'Qty / Unit' },
                  { header: 'Amount', align: 'right' as const },
                  { header: 'Notes' },
                ],
                rows: (pb.labourBreakdown ?? []).map((row) => [
                  formatIsoDate(row.workDate),
                  row.contractorName,
                  row.activity,
                  row.quantityLabel,
                  formatPaise(row.amountPaise),
                  row.notes || '—',
                ]),
              },
            ]
          : []),
      ]
    : [];
  const [notice, setNotice] = useState<string | null>(
    (location.state as { notice?: string } | null)?.notice ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [cancellingFix, setCancellingFix] = useState(false);
  const invoicesPath = `/c/${company.id}/invoices`;

  async function handleDeleteDraft() {
    setDeleting(true);
    setError(null);
    try {
      await deleteInvoice(company.id, invoice.id);
      navigate(invoicesPath, {
        replace: true,
        state: { notice: `Draft invoice ${invoice.invoiceNumber} deleted.` },
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : UNREACHABLE);
      setDeleting(false);
      setConfirmDeleteOpen(false);
    }
  }

  const remainingReceivable = invoiceOutstanding(invoice);
  const invoiceSettled = invoice.status === 'posted' && remainingReceivable <= 0;
  const invoiceActiveStep = invoice.status === 'draft' ? 0 : invoiceSettled ? 3 : 2;
  const isOwner = company.role === null;
  const isPeriodBillLockedForActor = Boolean(
    invoice.periodBilling && !isOwner && invoice.periodBilling.editLock?.status !== 'unlocked',
  );
  const canCancelAndFix =
    !isOfflinePostingBlocked &&
    !isPeriodBillLockedForActor &&
    invoice.status === 'posted' &&
    Boolean(invoice.voucher) &&
    !reversedBy &&
    invoice.receivedPaise + invoice.nettedPaise === 0 &&
    invoice.creditNotes.length === 0 &&
    can(company.role, 'accounting', 'post');

  const linkedDocs: LinkedDocLink[] = [
    ...(invoice.voucher
      ? [
          {
            label: `Voucher ${invoice.voucher.number}`,
            to: `/c/${company.id}/vouchers/${invoice.voucher.id}`,
          },
        ]
      : []),
    ...(reversedBy
      ? [
          {
            label: `Reversal ${reversedBy.number ?? 'voucher'}`,
            to: `/c/${company.id}/vouchers/${reversedBy.id}`,
          },
        ]
      : []),
    ...invoice.receipts.map((receipt) => ({
      label: `Receipt ${receipt.voucherNumber}`,
      to: `/c/${company.id}/receipts/${receipt.receiptId}`,
    })),
    ...invoice.creditNotes.map((cn) => ({
      label: `Credit note ${cn.voucher.number}`,
      to: `/c/${company.id}/vouchers/${cn.voucher.id}`,
    })),
    ...(invoice.projectId
      ? [
          {
            label: invoice.projectName ? `Project: ${invoice.projectName}` : 'Open project',
            to: `/c/${company.id}/projects/${invoice.projectId}`,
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
              { label: 'Sales', to: invoicesPath },
              { label: 'Client Invoices', to: invoicesPath },
              { label: `Invoice ${invoice.invoiceNumber}` },
            ]}
          />
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(invoicesPath)}
            sx={{ mb: 1 }}
          >
            All client invoices
          </Button>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Box>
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
                  Invoice {invoice.invoiceNumber}
                </Typography>
                <DocumentStatusChip
                  ariaLabel="Invoice status"
                  status={invoice.status}
                  label={INVOICE_STATUS_LABELS[invoice.status]}
                />
                {/* Supply type chip hidden — tax features disabled */}
                {invoice.billingMode === 'agreed_rate' && (
                  <Chip
                    aria-label="Billing mode"
                    size="small"
                    color="primary"
                    variant="outlined"
                    label="Agreed-rate invoice"
                  />
                )}
                {invoice.billingMode === 'milestone' && (
                  <Chip
                    aria-label="Billing mode"
                    size="small"
                    color="primary"
                    variant="outlined"
                    label="Milestone invoice"
                  />
                )}
                {invoice.billingMode === 'variation' && (
                  <Chip
                    aria-label="Billing mode"
                    size="small"
                    color="primary"
                    variant="outlined"
                    label="Variation invoice"
                  />
                )}
                {invoice.billingMode === 'project_period' && (
                  <>
                    <Chip
                      aria-label="Billing mode"
                      size="small"
                      color="primary"
                      variant="outlined"
                      label="Project period bill"
                    />
                    <PeriodLockStatusChip status={invoice.periodBilling?.editLock?.status} />
                  </>
                )}
                {invoice.status === 'posted' && (
                  <Chip
                    aria-label="Receipt status"
                    variant="outlined"
                    color={invoiceOutstanding(invoice) <= 0 ? 'success' : 'default'}
                    label={
                      INVOICE_RECEIPT_STATE_LABELS[
                        invoiceReceiptState(
                          invoice.totalPaise -
                            invoiceRetentionHeld(invoice) -
                            invoice.creditNotePaise,
                          invoice.receivedPaise + invoice.nettedPaise,
                        )
                      ]
                    }
                  />
                )}
              </Stack>
              <PageHelpLine />
            </Box>
            <Stack
              direction="row"
              spacing={1.5}
              useFlexGap
              sx={{ flexWrap: 'wrap', alignItems: 'center' }}
            >
              <Button
                variant="contained"
                startIcon={<ShareIcon />}
                onClick={() => setShareOpen(true)}
              >
                Share Client Bill
              </Button>
              <PrintDocumentDialog
                company={company}
                documentType="invoice"
                documentId={invoice.id}
                documentTitle={
                  pb
                    ? pb.periodBillNo
                      ? `Account Statement — Bill No. ${pb.periodBillNo}`
                      : 'Account Statement'
                    : 'Invoice'
                }
                preserveDocumentTitle={Boolean(pb)}
                tableTitle={pb ? 'Chronological running balance' : undefined}
                documentNumber={invoice.invoiceNumber}
                documentDate={formatIsoDate(invoice.invoiceDate)}
                dueDate={formatIsoDate(invoice.dueDate)}
                statusLabel={INVOICE_STATUS_LABELS[invoice.status]}
                partyLabel="Bill To"
                partyName={invoice.partyName}
                bankDetails={bankDetails}
                projectLabel={invoice.projectName}
                reference={invoice.voucher?.number}
                narration={invoice.narration}
                template={template}
                metadata={[
                  ...(invoice.siteName ? [{ label: 'Site', value: invoice.siteName }] : []),
                  ...(pb
                    ? [
                        {
                          label: 'Place',
                          value: invoice.projectLocation || invoice.siteName || '—',
                        },
                        {
                          label: 'Consultant',
                          value: company.legalName,
                        },
                        {
                          label: 'Billing period',
                          value: `${formatIsoDate(pb.periodFrom)} to ${formatIsoDate(pb.periodTo)}`,
                        },
                        {
                          label: 'C/P',
                          value: formatCpProfitLabel(
                            pb.profitMode,
                            pb.totalProfitType,
                            pb.effectiveProfitRateBp,
                            pb.baseBilledPaise,
                          ),
                        },
                      ]
                    : []),
                ]}
                columns={
                  pb
                    ? [
                        { header: 'Sl. No.' },
                        { header: 'Date' },
                        { header: 'Particulars' },
                        { header: 'Qty / Unit' },
                        { header: 'Debit (+)', align: 'right' },
                        { header: 'Credit (-)', align: 'right' },
                        { header: 'Running balance', align: 'right' },
                      ]
                    : [
                        { header: '#' },
                        { header: 'Work or item' },
                        { header: 'Income ledger' },
                        { header: 'Quantity', align: 'right' },
                        { header: 'Rate', align: 'right' },
                        { header: 'Amount', align: 'right' },
                      ]
                }
                rows={
                  pb
                    ? periodChronRows.map((row) => [
                        row.slNo !== null ? String(row.slNo) : '—',
                        formatIsoDate(row.date),
                        row.label,
                        row.quantityLabel || '',
                        row.debitPaise > 0 ? formatPaise(row.debitPaise) : '—',
                        row.creditPaise > 0 ? formatPaise(row.creditPaise) : '—',
                        formatPaise(row.runningBalancePaise),
                      ])
                    : invoice.lines.map((line) => [
                        String(line.lineNo),
                        line.description,
                        line.ledgerName,
                        formatQuantity(line.quantityMilli),
                        formatPaise(line.ratePaise),
                        formatPaise(line.amountPaise),
                      ])
                }
                tableFooterRows={
                  pb && periodColTotals
                    ? [
                        [
                          '',
                          '',
                          'TOTAL',
                          '',
                          formatPaise(periodColTotals.totalDebitPaise),
                          formatPaise(periodColTotals.totalCreditPaise),
                          formatPaise(periodColTotals.closingBalancePaise),
                        ],
                      ]
                    : undefined
                }
                summaryLines={
                  pb && periodColTotals
                    ? [
                        {
                          label: 'Total this month bill',
                          value: formatPaise(pb.baseBilledPaise),
                        },
                        {
                          label: formatPeriodProfitLabel(
                            pb.profitMode,
                            pb.totalProfitType,
                            pb.effectiveProfitRateBp,
                          ),
                          value: formatPaise(pb.profitPaise),
                        },
                        {
                          label: "This month's bill total",
                          value: formatPaise(invoice.totalPaise),
                        },
                        ...(invoice.retentionPaise > 0
                          ? [
                              {
                                label: 'Retention holdback',
                                value: formatPaise(invoice.retentionPaise),
                              },
                              {
                                label: 'Net due now',
                                value: formatPaise(invoiceNetReceivable(invoice)),
                              },
                            ]
                          : []),
                        {
                          label: 'Opening balance (prev closing)',
                          value: formatPaise(pb.openingBalancePaise),
                        },
                        {
                          label: 'Total amount (Bill + Profit +/- Opening)',
                          value: formatPaise(pb.totalAmountWithOpeningPaise),
                          bold: true,
                        },
                        {
                          label: 'Less: Received amount',
                          value:
                            pb.advanceAdjustedPaise > 0
                              ? `-${formatPaise(pb.advanceAdjustedPaise)}`
                              : formatPaise(0),
                        },
                        ...(periodColTotals.creditNotesPaise > 0
                          ? [
                              {
                                label: 'Less: Credit notes',
                                value: `-${formatPaise(periodColTotals.creditNotesPaise)}`,
                              },
                            ]
                          : []),
                        {
                          label: `Closing balance / Next month opening (${closingBalanceLabel(periodColTotals.closingBalancePaise)})`,
                          value: formatPaise(periodColTotals.closingBalancePaise),
                          bold: true,
                        },
                        ...(pb.amountNotBilledPaise > 0
                          ? [
                              {
                                label: 'Amount not billed (moved to next month)',
                                value: formatPaise(pb.amountNotBilledPaise),
                              },
                            ]
                          : []),
                        {
                          label: 'Total Billed to Date',
                          value: formatPaise(pb.cumulativeBilledPaise ?? pb.amountBilledTotalPaise),
                        },
                        {
                          label: 'Total Received / Credits to Date',
                          value: formatPaise(
                            pb.cumulativeReceivedPaise ??
                              pb.advanceAdjustedPaise + periodColTotals.creditNotesPaise,
                          ),
                        },
                        {
                          label: 'Cumulative Net Balance',
                          value: formatPaise(
                            pb.cumulativeNetBalancePaise ?? periodColTotals.closingBalancePaise,
                          ),
                          bold: true,
                        },
                      ]
                    : [
                        {
                          label: 'Invoice total',
                          value: formatPaise(invoice.totalPaise),
                          bold: invoice.retentionPaise <= 0,
                        },
                        ...(invoice.retentionPaise > 0
                          ? [
                              {
                                label: 'Retention holdback',
                                value: formatPaise(invoice.retentionPaise),
                              },
                              {
                                label: 'Net due now',
                                value: formatPaise(invoiceNetReceivable(invoice)),
                                bold: true,
                              },
                            ]
                          : []),
                      ]
                }
                extraSections={periodExtraSections}
                onExported={() => void revalidator.revalidate()}
              />
              {invoice.status === 'draft' && can(company.role, 'accounting', 'post') && (
                <Button
                  variant="contained"
                  startIcon={<PostAddIcon />}
                  disabled={isOfflinePostingBlocked}
                  onClick={() => setPosting(true)}
                >
                  Post invoice
                </Button>
              )}
              {canCancelAndFix && (
                <Button
                  variant="outlined"
                  color="warning"
                  startIcon={<ReplayIcon />}
                  onClick={() => setCancellingFix(true)}
                >
                  Cancel &amp; Fix Entry
                </Button>
              )}
              {(invoice.status === 'draft' ||
                (invoice.status === 'posted' &&
                  !reversedBy &&
                  invoice.receivedPaise + invoice.nettedPaise === 0 &&
                  invoice.creditNotes.length === 0 &&
                  invoice.retentionReleases.length === 0)) &&
                can(company.role, 'accounting', 'edit') && (
                  <>
                    <Button
                      variant="outlined"
                      startIcon={<EditIcon />}
                      disabled={isOfflineReadOnly || isPeriodBillLockedForActor}
                      onClick={() => navigate(`${invoicesPath}/${invoice.id}/edit`)}
                    >
                      Edit invoice
                    </Button>
                    <Button
                      variant="outlined"
                      color="error"
                      startIcon={<DeleteOutlineIcon />}
                      disabled={isOfflineReadOnly || deleting || isPeriodBillLockedForActor}
                      onClick={() => setConfirmDeleteOpen(true)}
                    >
                      {invoice.status === 'draft' ? 'Delete draft' : 'Delete invoice'}
                    </Button>
                  </>
                )}
            </Stack>
          </Stack>
        </Box>

        {error && <Alert severity="error">{error}</Alert>}
        {invoice.periodBilling && (
          <PeriodBillLockBanner
            companyId={company.id}
            isOwner={isOwner}
            periodBillInvoiceId={invoice.id}
            periodBillInvoiceNumber={invoice.invoiceNumber}
            editLock={invoice.periodBilling.editLock}
            disabled={isOfflineReadOnly}
            onUpdated={async (msg) => {
              await revalidator.revalidate();
              setNotice(msg);
            }}
          />
        )}
        {reversedBy && (
          <Alert
            severity="warning"
            action={
              <Button
                color="inherit"
                size="small"
                component={RouterLink}
                to={`/c/${company.id}/vouchers/${reversedBy.id}`}
              >
                View reversal
              </Button>
            }
          >
            This client invoice was cancelled via reversal voucher{' '}
            {reversedBy.number ?? reversedBy.id}. Create a corrected copy if needed.
          </Alert>
        )}

        <DocumentFlowStepper
          steps={STANDARD_LIFECYCLE_STEPS}
          activeStep={invoiceActiveStep}
          statusSummary={
            reversedBy
              ? `Cancelled by reversal voucher ${reversedBy.number ?? ''}.`
              : invoice.status === 'draft'
                ? 'Draft saved. Confirm (Post to accounts) when ready to record it in the ledgers.'
                : invoiceSettled
                  ? 'Confirmed (Posted to accounts) and settled in full.'
                  : `Confirmed (Posted to accounts). ${formatPaise(remainingReceivable)} remaining to collect.`
          }
          nextAction={
            reversedBy ? undefined : invoice.status === 'draft' &&
              can(company.role, 'accounting', 'post') ? (
              <Button
                variant="contained"
                size="small"
                startIcon={<PostAddIcon />}
                disabled={isOfflinePostingBlocked}
                onClick={() => setPosting(true)}
              >
                Confirm (Post to accounts)
              </Button>
            ) : invoice.status === 'posted' &&
              !invoiceSettled &&
              can(company.role, 'accounting', 'post') ? (
              <Button
                variant="contained"
                size="small"
                startIcon={<PaymentsIcon />}
                disabled={isOfflinePostingBlocked}
                onClick={() =>
                  navigate(
                    `/c/${company.id}/receipts/new?partyId=${invoice.partyId}&invoiceId=${invoice.id}`,
                  )
                }
              >
                Record Money Received
              </Button>
            ) : undefined
          }
          linkedDocs={linkedDocs}
        />

        {invoice.status === 'draft' &&
          invoice.billingMode !== 'project_period' &&
          invoice.billedCosts &&
          invoice.billedCosts.length > 0 && (
            <Alert
              severity="info"
              aria-label={
                invoice.billingMode === 'cost_plus' || (invoice.markupPaise ?? 0) > 0
                  ? 'Cost-plus billing draft notice'
                  : 'Exact-cost billing draft notice'
              }
            >
              {invoice.billingMode === 'cost_plus' || (invoice.markupPaise ?? 0) > 0
                ? `This cost-plus invoice was generated from ${invoice.billedCosts.length} ${
                    invoice.billedCosts.length === 1 ? 'billable cost' : 'billable costs'
                  } plus ${formatPaise(invoice.markupPaise ?? 0)} markup. Those cost records are locked to this invoice; deleting this draft releases them back to unbilled.`
                : `This invoice was generated from ${invoice.billedCosts.length} ${
                    invoice.billedCosts.length === 1 ? 'billable cost' : 'billable costs'
                  }. Those cost records are locked to this invoice; deleting this draft releases them back to unbilled.`}
            </Alert>
          )}
        {invoice.status === 'draft' &&
          invoice.billingMode !== 'project_period' &&
          (invoice.billingMode === 'agreed_rate' ||
            (invoice.billedWorkEntries && invoice.billedWorkEntries.length > 0)) && (
            <Alert severity="info" aria-label="Agreed-rate billing draft notice">
              {`This agreed-rate invoice was generated from ${
                invoice.billedWorkEntries?.length ?? invoice.lines.length
              } work ${
                (invoice.billedWorkEntries?.length ?? invoice.lines.length) === 1
                  ? 'entry'
                  : 'entries'
              }. Quantities and rates are locked to those work entries; deleting this draft releases them back to unbilled.`}
            </Alert>
          )}
        {invoice.status === 'draft' &&
          (invoice.billingMode === 'milestone' ||
            (invoice.billedMilestones && invoice.billedMilestones.length > 0)) && (
            <Alert severity="info" aria-label="Milestone billing draft notice">
              {`This milestone invoice was generated from ${
                invoice.billedMilestones?.length ?? invoice.lines.length
              } ${
                (invoice.billedMilestones?.length ?? invoice.lines.length) === 1
                  ? 'milestone'
                  : 'milestones'
              }. Milestone amounts are locked to those contract milestones; deleting this draft releases them back to pending.`}
            </Alert>
          )}
        {invoice.status === 'draft' &&
          (invoice.billingMode === 'variation' ||
            (invoice.billedVariations && invoice.billedVariations.length > 0)) && (
            <Alert severity="info" aria-label="Variation billing draft notice">
              {`This variation invoice was generated from ${
                invoice.billedVariations?.length ?? invoice.lines.length
              } ${
                (invoice.billedVariations?.length ?? invoice.lines.length) === 1
                  ? 'variation'
                  : 'variations'
              }. Line quantities and amounts are locked to those variations; deleting this draft releases them back to active.`}
            </Alert>
          )}

        {invoice.status === 'draft' && invoice.periodBilling && (
          <Alert severity="info" aria-label="Project period billing draft notice">
            {`This project period bill (${formatIsoDate(invoice.periodBilling.periodFrom)} to ${formatIsoDate(invoice.periodBilling.periodTo)}) locks ${invoice.periodBilling.billedItems.length} billed ${
              invoice.periodBilling.billedItems.length === 1 ? 'entry' : 'entries'
            }. ${invoice.periodBilling.deferredItems.length} deferred ${
              invoice.periodBilling.deferredItems.length === 1 ? 'entry remains' : 'entries remain'
            } unbilled for the next period; deleting this draft releases the billed entries back to unbilled.`}
          </Alert>
        )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={2}>
            <Detail label="Client" value={invoice.partyName} />
            {/* GSTIN & Taxable value details hidden — tax features disabled */}
            <Detail label="Invoice date" value={formatIsoDate(invoice.invoiceDate)} />
            <Detail label="Due date" value={formatIsoDate(invoice.dueDate)} />
            {invoice.projectName && <Detail label="Project" value={invoice.projectName} />}
            {invoice.siteName && <Detail label="Site" value={invoice.siteName} />}
            {(invoice.markupPaise ?? 0) > 0 && invoice.billingMode !== 'project_period' && (
              <Detail
                label="Cost-plus markup"
                value={
                  invoice.billingMarkupType === 'percent'
                    ? `${formatBillingMarkupRate(invoice.billingMarkupRateBp ?? 0)} (${formatPaise(invoice.markupPaise!)})`
                    : `Fixed (${formatPaise(invoice.markupPaise!)})`
                }
              />
            )}
            {invoice.periodBilling && (
              <Detail
                label="Billing period"
                value={`${formatIsoDate(invoice.periodBilling.periodFrom)} – ${formatIsoDate(invoice.periodBilling.periodTo)}`}
              />
            )}
            {invoice.narration && <Detail label="Narration" value={invoice.narration} />}
            {invoice.status === 'posted' && (
              <Detail label="Receivable" value={formatPaise(invoiceOutstanding(invoice))} />
            )}
            {invoice.voucher && (
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <Typography variant="body2" color="text.secondary">
                  Voucher
                </Typography>
                <Link
                  component={RouterLink}
                  to={`/c/${company.id}/vouchers/${invoice.voucher.id}`}
                  aria-label="Voucher"
                >
                  {invoice.voucher.number}
                </Link>
              </Grid>
            )}
          </Grid>
        </Paper>

        <Paper variant="outlined">
          <TableContainer>
            <Table aria-label="Invoice lines">
              <TableHead>
                <TableRow>
                  <TableCell>#</TableCell>
                  <TableCell>Work or item</TableCell>
                  <TableCell>Income ledger</TableCell>
                  <TableCell align="right">Quantity</TableCell>
                  <TableCell align="right">Rate</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  {/* GST column hidden — tax features disabled */}
                </TableRow>
              </TableHead>
              <TableBody>
                {invoice.lines.map((line) => (
                  <TableRow key={line.lineNo}>
                    <TableCell>{line.lineNo}</TableCell>
                    <TableCell>{line.description}</TableCell>
                    <TableCell>{line.ledgerName}</TableCell>
                    <TableCell align="right">{formatQuantity(line.quantityMilli)}</TableCell>
                    <TableCell align="right">{formatPaise(line.ratePaise)}</TableCell>
                    <TableCell align="right">{formatPaise(line.amountPaise)}</TableCell>
                    {/* GST cell hidden — tax features disabled */}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>

        <InvoiceTotals totals={invoice} interState={invoice.interState} />

        {invoice.billedCosts && invoice.billedCosts.length > 0 && (
          <Paper variant="outlined">
            <Box sx={{ px: 2.5, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
              <Typography variant="subtitle1" fontWeight={600}>
                Recovered billable costs
              </Typography>
            </Box>
            <TableContainer>
              <Table size="small" aria-label="Recovered billable costs">
                <TableHead>
                  <TableRow>
                    <TableCell>Document</TableCell>
                    <TableCell>Source</TableCell>
                    <TableCell>Date</TableCell>
                    <TableCell>Description</TableCell>
                    <TableCell align="right">Exact cost</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {invoice.billedCosts.map((cost) => {
                    const targetPath =
                      cost.sourceType === 'expense'
                        ? `/c/${company.id}/expenses/${cost.sourceId}`
                        : cost.sourceType === 'claim'
                          ? `/c/${company.id}/claims/${cost.sourceId}`
                          : cost.sourceType === 'supplier_payment'
                            ? `/c/${company.id}/payments/${cost.sourceId}`
                            : cost.sourceType === 'bill_line' && cost.billId
                            ? `/c/${company.id}/bills/${cost.billId}`
                            : (cost.sourceType === 'material_issue' ||
                                  cost.sourceType === 'equipment_hire') &&
                                cost.projectId
                              ? `/c/${company.id}/projects/${cost.projectId}`
                              : cost.fundId
                                ? `/c/${company.id}/petty-cash/${cost.fundId}`
                                : null;
                    return (
                      <TableRow key={`${cost.sourceType}:${cost.sourceId}`}>
                        <TableCell>
                          {targetPath ? (
                            <Link component={RouterLink} to={targetPath}>
                              {cost.documentNumber}
                            </Link>
                          ) : (
                            cost.documentNumber
                          )}
                        </TableCell>
                        <TableCell>{BILLABLE_COST_SOURCE_LABELS[cost.sourceType]}</TableCell>
                        <TableCell>{formatIsoDate(cost.costDate)}</TableCell>
                        <TableCell>{cost.description}</TableCell>
                        <TableCell align="right">{formatPaise(cost.amountPaise)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
                {(invoice.markupPaise ?? 0) > 0 && (
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={4} align="right">
                        Base recoverable costs
                      </TableCell>
                      <TableCell align="right">
                        {formatPaise(
                          invoice.billedCosts.reduce((sum, cost) => sum + cost.amountPaise, 0),
                        )}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell colSpan={4} align="right">
                        Cost-plus markup (
                        {invoice.billingMarkupType === 'percent'
                          ? formatBillingMarkupRate(invoice.billingMarkupRateBp ?? 0)
                          : 'Fixed'}
                        )
                      </TableCell>
                      <TableCell align="right">{formatPaise(invoice.markupPaise!)}</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell
                        colSpan={4}
                        align="right"
                        sx={{ fontWeight: 600, color: 'text.primary' }}
                      >
                        Invoice subtotal
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600, color: 'text.primary' }}>
                        {formatPaise(invoice.subtotalPaise)}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                )}
              </Table>
            </TableContainer>
          </Paper>
        )}

        {invoice.billedWorkEntries && invoice.billedWorkEntries.length > 0 && (
          <Paper variant="outlined">
            <Box
              sx={{
                px: 2.5,
                py: 1.5,
                borderBottom: 1,
                borderColor: 'divider',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Typography variant="subtitle1" fontWeight={600}>
                Billed agreed-rate work entries
              </Typography>
              {invoice.projectId && (
                <Link
                  component={RouterLink}
                  to={`/c/${company.id}/projects/${invoice.projectId}`}
                  variant="body2"
                >
                  Open project
                </Link>
              )}
            </Box>
            <TableContainer>
              <Table size="small" aria-label="Billed agreed-rate work entries">
                <TableHead>
                  <TableRow>
                    <TableCell>Date</TableCell>
                    <TableCell>Schedule / activity</TableCell>
                    <TableCell>Description</TableCell>
                    <TableCell>Site</TableCell>
                    <TableCell align="right">Quantity</TableCell>
                    <TableCell align="right">Agreed rate</TableCell>
                    <TableCell align="right">Amount</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {invoice.billedWorkEntries.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell>{formatIsoDate(entry.workDate)}</TableCell>
                      <TableCell>{entry.itemName}</TableCell>
                      <TableCell>{entry.description || '—'}</TableCell>
                      <TableCell>{entry.siteName ?? 'Project-wide'}</TableCell>
                      <TableCell align="right">
                        {`${formatQuantity(entry.quantityMilli)} ${entry.unit}`}
                      </TableCell>
                      <TableCell align="right">{formatPaise(entry.ratePaise)}</TableCell>
                      <TableCell align="right">{formatPaise(entry.amountPaise)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      align="right"
                      sx={{ fontWeight: 600, color: 'text.primary' }}
                    >
                      Invoice subtotal
                    </TableCell>
                    <TableCell align="right" sx={{ fontWeight: 600, color: 'text.primary' }}>
                      {formatPaise(invoice.subtotalPaise)}
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </TableContainer>
          </Paper>
        )}

        {invoice.billedMilestones && invoice.billedMilestones.length > 0 && (
          <Paper variant="outlined">
            <Box
              sx={{
                px: 2.5,
                py: 1.5,
                borderBottom: 1,
                borderColor: 'divider',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Typography variant="subtitle1" fontWeight={600}>
                Billed contract milestones
              </Typography>
              {invoice.projectId && (
                <Link
                  component={RouterLink}
                  to={`/c/${company.id}/projects/${invoice.projectId}`}
                  variant="body2"
                >
                  Open project
                </Link>
              )}
            </Box>
            <TableContainer>
              <Table size="small" aria-label="Billed contract milestones">
                <TableHead>
                  <TableRow>
                    <TableCell>#</TableCell>
                    <TableCell>Milestone</TableCell>
                    <TableCell>Due date</TableCell>
                    <TableCell align="right">Share (%)</TableCell>
                    <TableCell align="right">Amount</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {invoice.billedMilestones.map((milestone) => (
                    <TableRow key={milestone.id}>
                      <TableCell>{milestone.sequenceNo}</TableCell>
                      <TableCell>{milestone.title}</TableCell>
                      <TableCell>
                        {milestone.dueDate ? formatIsoDate(milestone.dueDate) : '—'}
                      </TableCell>
                      <TableCell align="right">
                        {formatMilestonePercentage(milestone.percentageBp)}
                      </TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        {formatPaise(milestone.amountPaise)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      align="right"
                      sx={{ fontWeight: 600, color: 'text.primary' }}
                    >
                      Invoice subtotal
                    </TableCell>
                    <TableCell
                      align="right"
                      sx={{
                        fontWeight: 600,
                        color: 'text.primary',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {formatPaise(invoice.subtotalPaise)}
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </TableContainer>
          </Paper>
        )}

        {invoice.billedVariations && invoice.billedVariations.length > 0 && (
          <Paper variant="outlined">
            <Box
              sx={{
                px: 2.5,
                py: 1.5,
                borderBottom: 1,
                borderColor: 'divider',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Typography variant="subtitle1" fontWeight={600}>
                Billed project variations
              </Typography>
              {invoice.projectId && (
                <Link
                  component={RouterLink}
                  to={`/c/${company.id}/projects/${invoice.projectId}`}
                  variant="body2"
                >
                  Open project
                </Link>
              )}
            </Box>
            <TableContainer>
              <Table size="small" aria-label="Billed project variations">
                <TableHead>
                  <TableRow>
                    <TableCell>Number</TableCell>
                    <TableCell>Date</TableCell>
                    <TableCell>Variation</TableCell>
                    <TableCell>Description</TableCell>
                    <TableCell align="right">Amount</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {invoice.billedVariations.map((variation) => (
                    <TableRow key={variation.id}>
                      <TableCell>{variation.variationNumber}</TableCell>
                      <TableCell>{formatIsoDate(variation.variationDate)}</TableCell>
                      <TableCell>{variation.title}</TableCell>
                      <TableCell>{variation.description || '—'}</TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        {formatPaise(variation.amountPaise)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      align="right"
                      sx={{ fontWeight: 600, color: 'text.primary' }}
                    >
                      Invoice subtotal
                    </TableCell>
                    <TableCell
                      align="right"
                      sx={{
                        fontWeight: 600,
                        color: 'text.primary',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {formatPaise(invoice.subtotalPaise)}
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </TableContainer>
          </Paper>
        )}

        {invoice.periodBilling && (
          <PeriodBillingStatementSection
            companyId={company.id}
            company={company}
            invoice={invoice}
            template={template}
            bankDetails={bankDetails}
            onShared={() => void revalidator.revalidate()}
            onOpenShare={() => setShareOpen(true)}
          />
        )}

        {invoice.retentionPaise > 0 && (
          <RetentionSection
            companyId={company.id}
            invoice={invoice}
            canRelease={
              !isOfflinePostingBlocked &&
              !isPeriodBillLockedForActor &&
              can(company.role, 'accounting', 'post')
            }
            onReleased={async (updated) => {
              await revalidator.revalidate();
              const latest = updated.retentionReleases.at(-1);
              setNotice(
                `Retention release ${latest?.releaseNumber} (${latest?.voucher.number}) posted.`,
              );
            }}
          />
        )}

        {invoice.status === 'posted' && (
          <CreditNotesSection
            companyId={company.id}
            invoice={invoice}
            ledgers={ledgers}
            canRaise={
              !isOfflinePostingBlocked &&
              !isPeriodBillLockedForActor &&
              can(company.role, 'accounting', 'post')
            }
            onRaised={async (updated) => {
              await revalidator.revalidate();
              const latest = updated.creditNotes.at(-1);
              setNotice(
                `Credit note ${latest?.creditNoteNumber} (${latest?.voucher.number}) raised.`,
              );
            }}
          />
        )}

        {invoice.status === 'posted' && (
          <InvoiceReceiptsSection
            companyId={company.id}
            invoice={invoice}
            unallocatedReceipts={unallocatedReceipts}
            canReceive={!isOfflinePostingBlocked && can(company.role, 'accounting', 'post')}
            onAllocated={async (message) => {
              await revalidator.revalidate();
              setNotice(message);
            }}
          />
        )}

        <AttachmentsSection
          title="Attachments"
          description="Measurement sheets, work completion certificates and other supporting files."
          tableLabel="Invoice attachments"
          documents={attachments}
          canUpload={can(company.role, 'accounting', 'create')}
          defaultCategory="invoice"
          upload={(upload) => uploadInvoiceAttachment(company.id, invoice.id, upload)}
          fetchContent={(id) => getInvoiceAttachmentContent(company.id, invoice.id, id)}
        />

        <RecordHistory entries={history} />
      </Stack>
      {posting && (
        <PostInvoiceDialog
          company={company}
          invoice={invoice}
          ledgers={ledgers}
          onClose={() => setPosting(false)}
          onPosted={async (posted) => {
            setPosting(false);
            await revalidator.revalidate();
            setNotice(`Posted as voucher ${posted.voucher?.number}.`);
          }}
        />
      )}
      {invoice.voucher && (
        <CancelAndFixDialog
          open={cancellingFix}
          companyId={company.id}
          documentLabel={`Invoice ${invoice.invoiceNumber}`}
          voucherId={invoice.voucher.id}
          voucherNumber={invoice.voucher.number}
          onClose={() => setCancellingFix(false)}
          onCompleted={(reversal, openCopy) => {
            setCancellingFix(false);
            if (openCopy) {
              navigate(`/c/${company.id}/invoices/new?copyOf=${invoice.id}`, {
                state: {
                  notice: `Cancelled voucher ${invoice.voucher?.number} with reversal ${reversal.number}.`,
                },
              });
            } else {
              void revalidator.revalidate();
              setNotice(`Recorded reversal ${reversal.number}.`);
            }
          }}
        />
      )}
      <ShareClientBillDialog
        open={shareOpen}
        onClose={handleCloseShare}
        company={company}
        invoice={invoice}
        template={template}
        bankDetails={bankDetails}
        onShared={() => void revalidator.revalidate()}
      />
      <Dialog
        open={confirmDeleteOpen}
        onClose={() => !deleting && setConfirmDeleteOpen(false)}
        aria-labelledby="delete-draft-invoice-title"
      >
        <DialogTitle id="delete-draft-invoice-title">
          {invoice.status === 'posted' ? 'Permanently delete invoice?' : 'Delete draft invoice?'}
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {invoice.status === 'posted'
              ? `Permanently deleting ${invoice.invoiceNumber} removes this invoice and its posted accounting voucher, and releases any linked billable costs, milestones, variations, or work entries back to unbilled.`
              : `Deleting ${invoice.invoiceNumber} removes this draft and releases any linked billable costs, milestones, variations, or work entries back to unbilled.`}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button disabled={deleting} onClick={() => setConfirmDeleteOpen(false)}>
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            disabled={deleting}
            onClick={() => void handleDeleteDraft()}
          >
            {deleting
              ? 'Deleting…'
              : invoice.status === 'posted'
                ? 'Delete invoice'
                : 'Delete draft'}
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

function PostInvoiceDialog({
  company,
  invoice,
  ledgers,
  onClose,
  onPosted,
}: {
  company: CompanySummary;
  invoice: Invoice;
  ledgers: Ledger[];
  onClose: () => void;
  onPosted: (invoice: Invoice) => Promise<void>;
}) {
  const [availableLedgers, setAvailableLedgers] = useState<Ledger[]>(ledgers);
  useEffect(() => {
    setAvailableLedgers(ledgers);
  }, [ledgers]);

  const receivableLedgers = filterReceivableLedgers(availableLedgers);
  const retentionLedgers = filterRetentionReceivableLedgers(availableLedgers);
  const liabilities = availableLedgers.filter((ledger) => ledger.nature === 'liability');
  const [receivable, setReceivable] = useState<Ledger | null>(null);
  const [retention, setRetention] = useState<Ledger | null>(null);
  const [tax, setTax] = useState<Ledger | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [resolvingDefaults, setResolvingDefaults] = useState(false);

  const needsTax = invoice.taxPaise > 0;
  const needsRetention = invoice.retentionPaise > 0;

  async function applyRecommended() {
    let sourceLedgers = availableLedgers;
    const missingRequired =
      !findReceivableLedger(sourceLedgers) ||
      (needsTax && !findOutputGstLedger(sourceLedgers)) ||
      (needsRetention && !findRetentionReceivableLedger(sourceLedgers));

    if (missingRequired) {
      setResolvingDefaults(true);
      setErrors({});
      try {
        sourceLedgers = await ensureDefaultLedgers(company.id);
        setAvailableLedgers(sourceLedgers);
      } catch (err) {
        setErrors(
          err instanceof ApiError
            ? { ...err.fieldErrors, form: err.message }
            : { form: UNREACHABLE },
        );
        setResolvingDefaults(false);
        return;
      }
      setResolvingDefaults(false);
    }

    const recommendedReceivable = findReceivableLedger(sourceLedgers);
    const recommendedTax = needsTax ? findOutputGstLedger(sourceLedgers) : null;
    const recommendedRetention = needsRetention
      ? findRetentionReceivableLedger(sourceLedgers)
      : null;

    if (recommendedReceivable) setReceivable(recommendedReceivable);
    if (recommendedTax) setTax(recommendedTax);
    if (recommendedRetention) setRetention(recommendedRetention);
    setErrors({});
  }

  async function post() {
    setBusy(true);
    setErrors({});
    try {
      await onPosted(
        await postInvoice(company.id, invoice.id, {
          receivableLedgerId: receivable?.id ?? '',
          taxLedgerId: invoice.taxPaise > 0 ? (tax?.id ?? null) : null,
          retentionLedgerId: invoice.retentionPaise > 0 ? (retention?.id ?? null) : null,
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
    <Dialog open onClose={onClose} aria-labelledby="post-invoice-title" fullWidth maxWidth="sm">
      <DialogTitle id="post-invoice-title">Post invoice {invoice.invoiceNumber}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            A journal voucher dated {formatIsoDate(invoice.invoiceDate)} debits{' '}
            {formatPaise(invoiceNetReceivable(invoice))} to the customer receivable against{' '}
            {invoice.partyName}
            {invoice.retentionPaise > 0
              ? ` and ${formatPaise(invoice.retentionPaise)} separately to retention receivable`
              : ''}
            , credits each line&apos;s income ledger
            {invoice.taxPaise > 0 ? ` and ${formatPaise(invoice.taxPaise)} to output GST` : ''}.
          </DialogContentText>
          <Box>
            <Button
              size="small"
              variant="outlined"
              onClick={() => void applyRecommended()}
              disabled={busy || resolvingDefaults}
            >
              Use recommended accounts
            </Button>
          </Box>
          <Autocomplete
            options={receivableLedgers}
            noOptionsText={NO_RECEIVABLE_LEDGER_TEXT}
            value={receivable}
            onChange={(_, next) => setReceivable(next)}
            getOptionLabel={(ledger) => ledger.name}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Client receivable account"
                required
                error={Boolean(errors.receivableLedgerId)}
                helperText={errors.receivableLedgerId}
              />
            )}
          />
          {invoice.retentionPaise > 0 && (
            <Autocomplete
              options={retentionLedgers}
              noOptionsText={NO_RETENTION_RECEIVABLE_LEDGER_TEXT}
              value={retention}
              onChange={(_, next) => setRetention(next)}
              getOptionLabel={(ledger) => ledger.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Retention receivable ledger"
                  required
                  error={Boolean(errors.retentionLedgerId)}
                  helperText={
                    errors.retentionLedgerId ??
                    `${formatPaise(invoice.retentionPaise)} held until ${formatIsoDate(invoice.retentionReleaseDate!)}`
                  }
                />
              )}
            />
          )}
          {invoice.taxPaise > 0 && (
            <Autocomplete
              options={liabilities}
              value={tax}
              onChange={(_, next) => setTax(next)}
              getOptionLabel={(ledger) => ledger.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Output GST ledger"
                  required
                  error={Boolean(errors.taxLedgerId)}
                  helperText={errors.taxLedgerId ?? `${formatPaise(invoice.taxPaise)} of GST`}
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
        <Button variant="contained" onClick={() => void post()} disabled={busy}>
          Post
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
