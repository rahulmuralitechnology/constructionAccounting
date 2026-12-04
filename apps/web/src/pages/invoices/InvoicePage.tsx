import { useCallback, useState } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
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
import EditIcon from '@mui/icons-material/Edit';
import PaymentsIcon from '@mui/icons-material/Payments';
import PostAddIcon from '@mui/icons-material/PostAdd';
import ReplayIcon from '@mui/icons-material/Replay';
import SendIcon from '@mui/icons-material/Send';
import {
  BILLABLE_COST_SOURCE_LABELS,
  INVOICE_RECEIPT_STATE_LABELS,
  INVOICE_STATUS_LABELS,
  can,
  formatBillingMarkupRate,
  formatIsoDate,
  formatMilestonePercentage,
  formatPaise,
  formatQuantity,
  invoiceNetReceivable,
  invoiceOutstanding,
  invoiceReceiptState,
  invoiceRetentionHeld,
  stateName,
  type AuditEntry,
  type CompanySummary,
  type DocumentTemplate,
  type Invoice,
  type Ledger,
  type ReceiptSummary,
  type StoredDocument,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  getInvoiceAttachmentContent,
  postInvoice,
  submitInvoice,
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
import { PrintDocumentDialog } from '../../components/PrintDocumentDialog';
import {
  findOutputGstLedger,
  findReceivableLedger,
  findRetentionReceivableLedger,
} from '../../components/defaultLedgers';
import { formatDocumentTaxLabel } from '../tax/taxCodeUtils';
import { ApprovalPanel } from '../approvals/ApprovalPanel';
import { EditRequestPanel } from '../approvals/EditRequestPanel';
import { AttachmentsSection } from '../attachments/AttachmentsSection';
import { InvoiceReceiptsSection } from '../receipts/InvoiceReceiptsSection';
import { CreditNotesSection } from './CreditNotesSection';
import { InvoiceTotals } from './InvoiceTotals';
import { RetentionSection } from './RetentionSection';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface InvoiceData {
  company: CompanySummary;
  invoice: Invoice;
  history: AuditEntry[];
  attachments: StoredDocument[];
  userId: string;
  /** Ledgers to post to; empty unless the invoice is approved and the user may post. */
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
    userId,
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
  const [notice, setNotice] = useState<string | null>(
    (location.state as { notice?: string } | null)?.notice ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [posting, setPosting] = useState(false);
  const [cancellingFix, setCancellingFix] = useState(false);
  const invoicesPath = `/c/${company.id}/invoices`;
  const returned =
    invoice.status === 'draft' && invoice.approval?.status === 'returned'
      ? invoice.approval.events.at(-1)
      : undefined;

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      await submitInvoice(company.id, invoice.id);
      await revalidator.revalidate();
      setNotice('Submitted for approval.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : UNREACHABLE);
    } finally {
      setSubmitting(false);
    }
  }

  const remainingReceivable = invoiceOutstanding(invoice);
  const invoiceSettled = invoice.status === 'posted' && remainingReceivable <= 0;
  const invoiceActiveStep =
    invoice.status === 'draft'
      ? 0
      : invoice.status === 'submitted' || invoice.status === 'rejected'
        ? 1
        : invoice.status === 'approved'
          ? 2
          : invoiceSettled
            ? 4
            : 3;
  const [hasApprovedEditRequest, setHasApprovedEditRequest] = useState(false);
  const handleEditRequestsLoaded = useCallback((reqs: { status: string }[]) => {
    setHasApprovedEditRequest(reqs.some((req) => req.status === 'approved'));
  }, []);
  const canCancelAndFix =
    !isOfflinePostingBlocked &&
    invoice.status === 'posted' &&
    Boolean(invoice.voucher) &&
    !reversedBy &&
    invoice.receivedPaise + invoice.nettedPaise === 0 &&
    invoice.creditNotes.length === 0 &&
    can(company.role, 'accounting', 'post') &&
    (company.role === null || hasApprovedEditRequest);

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
              <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="h4" component="h1">
                  Invoice {invoice.invoiceNumber}
                </Typography>
                <DocumentStatusChip
                  ariaLabel="Invoice status"
                  status={invoice.status}
                  label={INVOICE_STATUS_LABELS[invoice.status]}
                />
                <Chip
                  aria-label="Supply type"
                  size="small"
                  variant="outlined"
                  color={invoice.interState ? 'info' : 'default'}
                  label={invoice.interState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'}
                />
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
              <PrintDocumentDialog
                company={company}
                documentType="invoice"
                documentId={invoice.id}
                documentTitle="Tax Invoice"
                documentNumber={invoice.invoiceNumber}
                documentDate={formatIsoDate(invoice.invoiceDate)}
                dueDate={formatIsoDate(invoice.dueDate)}
                statusLabel={INVOICE_STATUS_LABELS[invoice.status]}
                partyLabel="Bill To"
                partyName={invoice.partyName}
                partyGstin={invoice.customerGstin}
                companyGstin={invoice.companyGstin}
                bankDetails={bankDetails}
                projectLabel={invoice.projectName}
                reference={invoice.voucher?.number}
                narration={invoice.narration}
                template={template}
                metadata={[
                  {
                    label: 'Place of supply',
                    value: invoice.placeOfSupply
                      ? (stateName(invoice.placeOfSupply) ?? invoice.placeOfSupply)
                      : 'Not recorded',
                  },
                  {
                    label: 'Supply type',
                    value: invoice.interState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)',
                  },
                  ...(invoice.siteName ? [{ label: 'Site', value: invoice.siteName }] : []),
                ]}
                columns={[
                  { header: '#' },
                  { header: 'Work or item' },
                  { header: 'Income ledger' },
                  { header: 'Quantity', align: 'right' },
                  { header: 'Rate', align: 'right' },
                  { header: 'Amount', align: 'right' },
                  { header: 'GST', align: 'right' },
                ]}
                rows={invoice.lines.map((line) => [
                  String(line.lineNo),
                  line.description,
                  line.ledgerName,
                  formatQuantity(line.quantityMilli),
                  formatPaise(line.ratePaise),
                  formatPaise(line.amountPaise),
                  `${formatPaise(line.taxPaise)} (${formatDocumentTaxLabel(line.taxRate, line.taxRateBp)})`,
                ])}
                summaryLines={[
                  { label: 'Amount before GST', value: formatPaise(invoice.subtotalPaise) },
                  ...(invoice.interState
                    ? [{ label: 'IGST', value: formatPaise(invoice.igstPaise) }]
                    : [
                        { label: 'CGST', value: formatPaise(invoice.cgstPaise) },
                        { label: 'SGST', value: formatPaise(invoice.sgstPaise) },
                      ]),
                  { label: 'Total GST', value: formatPaise(invoice.taxPaise) },
                  {
                    label: 'Invoice total',
                    value: formatPaise(invoice.totalPaise),
                    bold: invoice.retentionPaise <= 0,
                  },
                  ...(invoice.retentionPaise > 0
                    ? [
                        { label: 'Retention holdback', value: formatPaise(invoice.retentionPaise) },
                        {
                          label: 'Net due now',
                          value: formatPaise(invoiceNetReceivable(invoice)),
                          bold: true,
                        },
                      ]
                    : []),
                ]}
                onExported={() => void revalidator.revalidate()}
              />
              {invoice.status === 'approved' && can(company.role, 'accounting', 'post') && (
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
              {(invoice.status === 'draft' || invoice.status === 'rejected') &&
                can(company.role, 'accounting', 'edit') && (
                  <Button
                    variant="outlined"
                    startIcon={<EditIcon />}
                    disabled={isOfflineReadOnly}
                    onClick={() => navigate(`${invoicesPath}/${invoice.id}/edit`)}
                  >
                    Edit invoice
                  </Button>
                )}
            </Stack>
          </Stack>
        </Box>

        {error && <Alert severity="error">{error}</Alert>}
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
          errorStep={invoice.status === 'rejected' ? 1 : null}
          statusSummary={
            reversedBy
              ? `Cancelled by reversal voucher ${reversedBy.number ?? ''}.`
              : invoice.status === 'draft'
                ? returned
                  ? 'Returned for correction. Fix the details and submit again.'
                  : 'Draft saved. Submit this client invoice for approval when ready.'
                : invoice.status === 'submitted'
                  ? 'Waiting for approval before it can be confirmed into accounts.'
                  : invoice.status === 'rejected'
                    ? 'Rejected during approval.'
                    : invoice.status === 'approved'
                      ? 'Approved. Confirm (Post to accounts) to record it in the ledgers.'
                      : invoiceSettled
                        ? 'Confirmed (Posted to accounts) and settled in full.'
                        : `Confirmed (Posted to accounts). ${formatPaise(remainingReceivable)} remaining to collect.`
          }
          nextAction={
            reversedBy ? undefined : (invoice.status === 'draft' ||
                invoice.status === 'rejected') &&
              can(company.role, 'accounting', 'create') ? (
              <Button
                variant="contained"
                size="small"
                startIcon={<SendIcon />}
                disabled={submitting || isOfflineReadOnly}
                onClick={() => void submit()}
              >
                Submit for approval
              </Button>
            ) : invoice.status === 'approved' && can(company.role, 'accounting', 'post') ? (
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

        {returned && (
          <Alert severity="warning" aria-label="Returned for correction">
            Returned by {returned.actorName} at {returned.stepName}: “{returned.comment}”. Correct
            the invoice and submit it again.
          </Alert>
        )}
        {invoice.status === 'draft' && invoice.billedCosts && invoice.billedCosts.length > 0 && (
          <Alert
            severity="info"
            aria-label={
              invoice.billingMode === 'cost_plus' || (invoice.markupPaise ?? 0) > 0
                ? 'Cost-plus billing draft notice'
                : 'Exact-cost billing draft notice'
            }
          >
            {invoice.billingMode === 'cost_plus' || (invoice.markupPaise ?? 0) > 0
              ? `This cost-plus invoice was generated from ${invoice.billedCosts.length} approved ${
                  invoice.billedCosts.length === 1 ? 'billable cost' : 'billable costs'
                } plus ${formatPaise(invoice.markupPaise ?? 0)} markup. Those cost records are locked to this invoice; rejecting it during approval releases them back to unbilled.`
              : `This invoice was generated from ${invoice.billedCosts.length} approved ${
                  invoice.billedCosts.length === 1 ? 'billable cost' : 'billable costs'
                }. Those cost records are locked to this invoice; rejecting it during approval releases them back to unbilled.`}
          </Alert>
        )}
        {invoice.status === 'draft' &&
          (invoice.billingMode === 'agreed_rate' ||
            (invoice.billedWorkEntries && invoice.billedWorkEntries.length > 0)) && (
            <Alert severity="info" aria-label="Agreed-rate billing draft notice">
              {`This agreed-rate invoice was generated from ${
                invoice.billedWorkEntries?.length ?? invoice.lines.length
              } approved work ${
                (invoice.billedWorkEntries?.length ?? invoice.lines.length) === 1
                  ? 'entry'
                  : 'entries'
              }. Quantities and rates are locked to those work entries; rejecting this invoice during approval releases them back to unbilled.`}
            </Alert>
          )}
        {invoice.status === 'draft' &&
          (invoice.billingMode === 'milestone' ||
            (invoice.billedMilestones && invoice.billedMilestones.length > 0)) && (
            <Alert severity="info" aria-label="Milestone billing draft notice">
              {`This milestone invoice was generated from ${
                invoice.billedMilestones?.length ?? invoice.lines.length
              } approved ${
                (invoice.billedMilestones?.length ?? invoice.lines.length) === 1
                  ? 'milestone'
                  : 'milestones'
              }. Milestone amounts are locked to those contract milestones; rejecting this invoice during approval releases them back to approved.`}
            </Alert>
          )}
        {invoice.status === 'draft' &&
          (invoice.billingMode === 'variation' ||
            (invoice.billedVariations && invoice.billedVariations.length > 0)) && (
            <Alert severity="info" aria-label="Variation billing draft notice">
              {`This variation invoice was generated from ${
                invoice.billedVariations?.length ?? invoice.lines.length
              } approved ${
                (invoice.billedVariations?.length ?? invoice.lines.length) === 1
                  ? 'variation'
                  : 'variations'
              }. Line quantities and amounts are locked to those approved variations; rejecting this invoice during approval releases them back to approved.`}
            </Alert>
          )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={2}>
            <Detail label="Client" value={invoice.partyName} />
            <Detail
              label="Client GSTIN"
              value={invoice.customerGstin || 'Unregistered / Not recorded'}
            />
            {invoice.companyGstin && <Detail label="Company GSTIN" value={invoice.companyGstin} />}
            <Detail label="Invoice date" value={formatIsoDate(invoice.invoiceDate)} />
            <Detail label="Due date" value={formatIsoDate(invoice.dueDate)} />
            <Detail
              label="Place of supply"
              value={
                invoice.placeOfSupply
                  ? (stateName(invoice.placeOfSupply) ?? invoice.placeOfSupply)
                  : 'Not recorded'
              }
            />
            <Detail label="Taxable value" value={formatPaise(invoice.subtotalPaise)} />
            {invoice.projectName && <Detail label="Project" value={invoice.projectName} />}
            {invoice.siteName && <Detail label="Site" value={invoice.siteName} />}
            {(invoice.markupPaise ?? 0) > 0 && (
              <Detail
                label="Cost-plus markup"
                value={
                  invoice.billingMarkupType === 'percent'
                    ? `${formatBillingMarkupRate(invoice.billingMarkupRateBp ?? 0)} (${formatPaise(invoice.markupPaise!)})`
                    : `Fixed (${formatPaise(invoice.markupPaise!)})`
                }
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
                  <TableCell align="right">GST</TableCell>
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
                    <TableCell align="right">
                      {formatPaise(line.taxPaise)} (
                      {formatDocumentTaxLabel(line.taxRate, line.taxRateBp)})
                      {line.taxCodeCode && (
                        <Typography variant="caption" color="text.secondary" component="div">
                          {line.taxCodeCode}
                        </Typography>
                      )}
                    </TableCell>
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
                        Pre-tax invoice subtotal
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
                    <TableCell align="right">Pre-tax amount</TableCell>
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
                      Pre-tax invoice subtotal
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
                    <TableCell>Progress claim notes</TableCell>
                    <TableCell>Due date</TableCell>
                    <TableCell align="right">Share (%)</TableCell>
                    <TableCell align="right">Pre-tax amount</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {invoice.billedMilestones.map((milestone) => (
                    <TableRow key={milestone.id}>
                      <TableCell>{milestone.sequenceNo}</TableCell>
                      <TableCell>{milestone.title}</TableCell>
                      <TableCell>{milestone.claimNotes || '—'}</TableCell>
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
                      colSpan={5}
                      align="right"
                      sx={{ fontWeight: 600, color: 'text.primary' }}
                    >
                      Pre-tax invoice subtotal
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
                    <TableCell align="right">Pre-tax amount</TableCell>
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
                      Pre-tax invoice subtotal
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

        {invoice.retentionPaise > 0 && (
          <RetentionSection
            companyId={company.id}
            invoice={invoice}
            canRelease={!isOfflinePostingBlocked && can(company.role, 'accounting', 'post')}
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
            canRaise={!isOfflinePostingBlocked && can(company.role, 'accounting', 'post')}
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

        {invoice.approval && (
          <ApprovalPanel
            company={company}
            userId={userId}
            request={invoice.approval}
            noun="invoice"
            onDecided={setNotice}
          />
        )}

        <EditRequestPanel
          company={company}
          documentType="invoice"
          documentId={invoice.id}
          documentTitle={`${invoice.invoiceNumber} — ${invoice.partyName}`}
          documentStatus={invoice.status}
          onChanged={() => void revalidator.revalidate()}
          onRequestsLoaded={handleEditRequestsLoaded}
        />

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
  const assets = ledgers.filter((ledger) => ledger.nature === 'asset');
  const liabilities = ledgers.filter((ledger) => ledger.nature === 'liability');
  const [receivable, setReceivable] = useState<Ledger | null>(null);
  const [retention, setRetention] = useState<Ledger | null>(null);
  const [tax, setTax] = useState<Ledger | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const recommendedReceivable = findReceivableLedger(ledgers);
  const recommendedTax = invoice.taxPaise > 0 ? findOutputGstLedger(ledgers) : null;
  const recommendedRetention =
    invoice.retentionPaise > 0 ? findRetentionReceivableLedger(ledgers) : null;
  const hasRecommended = Boolean(
    recommendedReceivable || recommendedTax || recommendedRetention,
  );

  function applyRecommended() {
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
          {hasRecommended && (
            <Box>
              <Button size="small" variant="outlined" onClick={applyRecommended} disabled={busy}>
                Use recommended accounts
              </Button>
            </Box>
          )}
          <Autocomplete
            options={assets}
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
              options={assets}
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
