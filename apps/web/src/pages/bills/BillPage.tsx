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
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import TextField from '@mui/material/TextField';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import EditIcon from '@mui/icons-material/Edit';
import PaymentIcon from '@mui/icons-material/Payment';
import PostAddIcon from '@mui/icons-material/PostAdd';
import ReplayIcon from '@mui/icons-material/Replay';
import SendIcon from '@mui/icons-material/Send';
import {
  BILL_PAYMENT_STATE_LABELS,
  BILL_STATUS_LABELS,
  billNetPayable,
  billOutstanding,
  DEDUCTION_KINDS,
  type DeductionLedgerKey,
  billPaymentState,
  formatTdsRate,
  resolveStoredGstSplit,
  stateName,
  tdsSectionLabel,
  can,
  formatIsoDate,
  formatPaise,
  formatQuantity,
  type AuditEntry,
  type Bill,
  type CompanySummary,
  type Ledger,
  type StoredDocument,
  type TdsSectionConfig,
  tdsSectionConfigLabel,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  getBillAttachmentContent,
  postBill,
  submitBill,
  uploadBillAttachment,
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
  findAdvanceAssetLedger,
  findInputGstLedger,
  findPayableLedger,
  findRetentionPayableLedger,
  findTdsPayableLedger,
} from '../../components/defaultLedgers';
import { formatDocumentTaxLabel } from '../tax/taxCodeUtils';
import { ApprovalPanel } from '../approvals/ApprovalPanel';
import { EditRequestPanel } from '../approvals/EditRequestPanel';
import { AttachmentsSection } from '../attachments/AttachmentsSection';
import { BillableStatusChip } from '../billable-costs/BillableStatusChip';
import { BillTotals } from './BillTotals';
import { BillPaymentsSection } from '../payments/BillPaymentsSection';
import { DebitNotesSection } from './DebitNotesSection';
import { RetentionPayableSection } from './RetentionPayableSection';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface BillData {
  company: CompanySummary;
  bill: Bill;
  history: AuditEntry[];
  attachments: StoredDocument[];
  userId: string;
  /** Ledgers to post to; empty unless the user may post. */
  ledgers: Ledger[];
  tdsSections?: TdsSectionConfig[];
  reversedBy?: { id: string; number: string | null } | null;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function BillPage() {
  const {
    company,
    bill,
    history,
    attachments,
    userId,
    ledgers,
    tdsSections = [],
    reversedBy = null,
  } = useLoaderData() as BillData;
  const { isOfflinePostingBlocked, isOfflineReadOnly } = useOfflineRestrictions();
  const [posting, setPosting] = useState(false);
  const [cancellingFix, setCancellingFix] = useState(false);
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const returned =
    bill.status === 'draft' && bill.approval?.status === 'returned'
      ? bill.approval.events.at(-1)
      : undefined;

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      await submitBill(company.id, bill.id);
      await revalidator.revalidate();
      setNotice('Submitted for approval.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : UNREACHABLE);
    } finally {
      setSubmitting(false);
    }
  }
  const location = useLocation();
  const [notice, setNotice] = useState<string | null>(
    (location.state as { notice?: string } | null)?.notice ?? null,
  );
  const billsPath = `/c/${company.id}/bills`;
  const hasBillableLines = bill.lines.some(
    (line) =>
      (line.billableStatus && line.billableStatus !== 'non_billable') ||
      Boolean(line.billedInvoiceId),
  );
  const remainingPayable = billOutstanding(bill);
  const billSettled = bill.status === 'posted' && remainingPayable <= 0;
  const billActiveStep =
    bill.status === 'draft'
      ? 0
      : bill.status === 'submitted' || bill.status === 'rejected'
        ? 1
        : bill.status === 'approved'
          ? 2
          : billSettled
            ? 4
            : 3;
  const [hasApprovedEditRequest, setHasApprovedEditRequest] = useState(false);
  const handleEditRequestsLoaded = useCallback((reqs: { status: string }[]) => {
    setHasApprovedEditRequest(reqs.some((req) => req.status === 'approved'));
  }, []);
  const canCancelAndFix =
    !isOfflinePostingBlocked &&
    bill.status === 'posted' &&
    Boolean(bill.voucher) &&
    !reversedBy &&
    bill.paidPaise + bill.nettedPaise === 0 &&
    bill.debitNotes.length === 0 &&
    can(company.role, 'accounting', 'post') &&
    (company.role === null || hasApprovedEditRequest);

  const linkedDocs: LinkedDocLink[] = [
    ...(bill.voucher
      ? [
          {
            label: `Voucher ${bill.voucher.number}`,
            to: `/c/${company.id}/vouchers/${bill.voucher.id}`,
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
    ...bill.payments.map((payment) => ({
      label: `Payment ${payment.voucherNumber}`,
      to: `/c/${company.id}/payments/${payment.paymentId}`,
    })),
    ...bill.debitNotes.map((dn) => ({
      label: `Debit note ${dn.voucher.number}`,
      to: `/c/${company.id}/vouchers/${dn.voucher.id}`,
    })),
  ];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <PageBreadcrumbs
            items={[
              { label: 'Overview', to: `/c/${company.id}` },
              { label: 'Purchases', to: billsPath },
              { label: 'Purchase Bills', to: billsPath },
              { label: `Bill ${bill.supplierInvoiceNumber}` },
            ]}
          />
          <Button startIcon={<ArrowBackIcon />} onClick={() => navigate(billsPath)} sx={{ mb: 1 }}>
            All purchase bills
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
                  Bill {bill.supplierInvoiceNumber}
                </Typography>
                <DocumentStatusChip
                  ariaLabel="Bill status"
                  status={bill.status}
                  label={BILL_STATUS_LABELS[bill.status]}
                />
                <Chip
                  aria-label="Supply type"
                  variant="outlined"
                  label={bill.interState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'}
                />
                {(bill.taxPaise > 0 || bill.inputTaxEligible === false) && (
                  <Chip
                    aria-label="Input tax eligibility"
                    color={bill.inputTaxEligible === false ? 'warning' : 'success'}
                    variant={bill.inputTaxEligible === false ? 'filled' : 'outlined'}
                    label={bill.inputTaxEligible === false ? 'Ineligible ITC' : 'Eligible ITC'}
                  />
                )}
                {bill.status === 'posted' && (
                  <Chip
                    aria-label="Payment status"
                    variant="outlined"
                    color={billOutstanding(bill) <= 0 ? 'success' : 'default'}
                    label={
                      BILL_PAYMENT_STATE_LABELS[
                        billPaymentState(
                          billNetPayable(bill) +
                            (bill.retentionReleasedPaise ?? 0) -
                            bill.debitNotePaise,
                          bill.paidPaise + bill.nettedPaise,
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
                documentType="bill"
                documentId={bill.id}
                documentTitle="Supplier Bill"
                documentNumber={bill.supplierInvoiceNumber}
                documentDate={formatIsoDate(bill.invoiceDate)}
                dueDate={formatIsoDate(bill.dueDate)}
                statusLabel={BILL_STATUS_LABELS[bill.status]}
                partyLabel="Supplier"
                partyName={bill.partyName}
                partyGstin={bill.supplierGstin}
                companyGstin={bill.companyGstin}
                reference={bill.voucher?.number}
                narration={bill.narration}
                metadata={[
                  ...(bill.placeOfSupply
                    ? [
                        {
                          label: 'Place of supply',
                          value: stateName(bill.placeOfSupply) ?? bill.placeOfSupply,
                        },
                      ]
                    : []),
                  {
                    label: 'Supply type',
                    value: bill.interState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)',
                  },
                  {
                    label: 'Input tax (ITC)',
                    value: bill.inputTaxEligible === false ? 'Ineligible ITC' : 'Eligible ITC',
                  },
                  ...(bill.tdsSection
                    ? [
                        {
                          label: 'TDS',
                          value: `${tdsSectionLabel(bill.tdsSection)} at ${formatTdsRate(bill.tdsRateBp)}`,
                        },
                      ]
                    : []),
                ]}
                columns={[
                  { header: '#' },
                  { header: 'Item' },
                  { header: 'Ledger' },
                  { header: 'Quantity', align: 'right' },
                  { header: 'Rate', align: 'right' },
                  { header: 'Amount', align: 'right' },
                  { header: 'GST', align: 'right' },
                ]}
                rows={bill.lines.map((line) => [
                  String(line.lineNo),
                  line.description,
                  line.ledgerName,
                  formatQuantity(line.quantityMilli),
                  formatPaise(line.ratePaise),
                  formatPaise(line.amountPaise),
                  `${formatPaise(line.taxPaise)} (${formatDocumentTaxLabel(line.taxRate, line.taxRateBp)})`,
                ])}
                summaryLines={(() => {
                  const split = resolveStoredGstSplit(
                    bill.taxPaise,
                    Boolean(bill.interState),
                    bill,
                  );
                  const deductionRows = DEDUCTION_KINDS.filter(
                    (kind) => (bill.deductions?.[kind.key] ?? 0) > 0,
                  ).map((kind) => ({
                    label: kind.label,
                    value: formatPaise(bill.deductions![kind.key]),
                  }));
                  const hasDeductions = bill.tdsPaise > 0 || deductionRows.length > 0;
                  return [
                    { label: 'Amount before GST', value: formatPaise(bill.subtotalPaise) },
                    ...(bill.interState
                      ? [{ label: 'IGST', value: formatPaise(split.igstPaise) }]
                      : [
                          { label: 'CGST', value: formatPaise(split.cgstPaise) },
                          { label: 'SGST', value: formatPaise(split.sgstPaise) },
                        ]),
                    { label: 'Total GST', value: formatPaise(bill.taxPaise) },
                    {
                      label: deductionRows.length > 0 ? 'Gross amount' : 'Bill total',
                      value: formatPaise(bill.totalPaise),
                      bold: !hasDeductions,
                    },
                    ...(bill.tdsPaise > 0
                      ? [{ label: 'TDS deducted', value: formatPaise(bill.tdsPaise) }]
                      : []),
                    ...deductionRows,
                    ...(hasDeductions
                      ? [
                          {
                            label: 'Net payable',
                            value: formatPaise(billNetPayable(bill)),
                            bold: true,
                          },
                        ]
                      : []),
                  ];
                })()}
                onExported={() => void revalidator.revalidate()}
              />
              {bill.status === 'approved' && can(company.role, 'accounting', 'post') && (
                <Button
                  variant="contained"
                  startIcon={<PostAddIcon />}
                  disabled={isOfflinePostingBlocked}
                  onClick={() => setPosting(true)}
                >
                  Post bill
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
              {(bill.status === 'draft' || bill.status === 'rejected') &&
                can(company.role, 'accounting', 'edit') && (
                  <Button
                    variant="outlined"
                    startIcon={<EditIcon />}
                    disabled={isOfflineReadOnly}
                    onClick={() => navigate(`${billsPath}/${bill.id}/edit`)}
                  >
                    Edit bill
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
            This purchase bill was cancelled via reversal voucher{' '}
            {reversedBy.number ?? reversedBy.id}. Create a corrected copy if needed.
          </Alert>
        )}

        <DocumentFlowStepper
          steps={STANDARD_LIFECYCLE_STEPS}
          activeStep={billActiveStep}
          errorStep={bill.status === 'rejected' ? 1 : null}
          statusSummary={
            reversedBy
              ? `Cancelled by reversal voucher ${reversedBy.number ?? ''}.`
              : bill.status === 'draft'
                ? returned
                  ? 'Returned for correction. Fix the details and submit again.'
                  : 'Draft saved. Submit this purchase bill for approval when ready.'
                : bill.status === 'submitted'
                  ? 'Waiting for approval before it can be confirmed into accounts.'
                  : bill.status === 'rejected'
                    ? 'Rejected during approval.'
                    : bill.status === 'approved'
                      ? 'Approved. Confirm (Post to accounts) to record it in the ledgers.'
                      : billSettled
                        ? 'Confirmed (Posted to accounts) and paid in full.'
                        : `Confirmed (Posted to accounts). ${formatPaise(remainingPayable)} remaining to pay.`
          }
          nextAction={
            reversedBy ? undefined : (bill.status === 'draft' || bill.status === 'rejected') &&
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
            ) : bill.status === 'approved' && can(company.role, 'accounting', 'post') ? (
              <Button
                variant="contained"
                size="small"
                startIcon={<PostAddIcon />}
                disabled={isOfflinePostingBlocked}
                onClick={() => setPosting(true)}
              >
                Confirm (Post to accounts)
              </Button>
            ) : bill.status === 'posted' &&
              !billSettled &&
              can(company.role, 'accounting', 'post') ? (
              <Button
                variant="contained"
                size="small"
                startIcon={<PaymentIcon />}
                disabled={isOfflinePostingBlocked}
                onClick={() =>
                  navigate(
                    `/c/${company.id}/payments/new?partyId=${bill.partyId}&billId=${bill.id}`,
                  )
                }
              >
                Pay bill
              </Button>
            ) : undefined
          }
          linkedDocs={linkedDocs}
        />

        {bill.recurringBillId && bill.status === 'draft' && (
          <Alert
            severity="info"
            aria-label="Generated from a recurring bill"
            action={
              <Button
                color="inherit"
                size="small"
                component={RouterLink}
                to={`/c/${company.id}/recurring-bills`}
              >
                Recurring bills
              </Button>
            }
          >
            Generated from a recurring bill. Enter the supplier&apos;s invoice number, check the
            amount, then submit it for approval.
          </Alert>
        )}
        {returned && (
          <Alert severity="warning" aria-label="Returned for correction">
            Returned by {returned.actorName} at {returned.stepName}: “{returned.comment}”. Correct
            the bill and submit it again.
          </Alert>
        )}

        {bill.inputTaxEligible === false && (
          <Alert severity="warning" aria-label="Ineligible input tax">
            Input tax credit (ITC) of {formatPaise(bill.taxPaise)} is marked ineligible.
            {bill.inputTaxIneligibleReason ? ` Reason: ${bill.inputTaxIneligibleReason}` : ''}
          </Alert>
        )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={2}>
            <Detail label="Supplier" value={bill.partyName} />
            <Detail label="Invoice number" value={bill.supplierInvoiceNumber} />
            <Detail label="Invoice date" value={formatIsoDate(bill.invoiceDate)} />
            <Detail label="Due date" value={formatIsoDate(bill.dueDate)} />
            {bill.supplierGstin && <Detail label="Supplier GSTIN" value={bill.supplierGstin} />}
            {bill.placeOfSupply && (
              <Detail
                label="Place of supply"
                value={stateName(bill.placeOfSupply) ?? bill.placeOfSupply}
              />
            )}
            <Detail
              label="Supply type"
              value={bill.interState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'}
            />
            <Detail label="Taxable value" value={formatPaise(bill.subtotalPaise)} />
            <Detail
              label="Input tax (ITC)"
              value={
                bill.inputTaxEligible === false
                  ? bill.inputTaxIneligibleReason
                    ? `Ineligible ITC — ${bill.inputTaxIneligibleReason}`
                    : 'Ineligible ITC'
                  : 'Eligible ITC'
              }
            />
            {bill.narration && <Detail label="Narration" value={bill.narration} />}
            {bill.tdsSection &&
              (() => {
                const configured = tdsSections.find(
                  (cfg) => cfg.section.toUpperCase() === bill.tdsSection!.toUpperCase(),
                );
                const builtInLabel = tdsSectionLabel(bill.tdsSection);
                const sectionText =
                  builtInLabel !== bill.tdsSection
                    ? builtInLabel
                    : configured
                      ? tdsSectionConfigLabel(configured)
                      : bill.tdsSection;
                return (
                  <Detail
                    label="TDS"
                    value={`${sectionText} at ${formatTdsRate(bill.tdsRateBp)}`}
                  />
                );
              })()}
            {bill.voucher && (
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <Typography variant="body2" color="text.secondary">
                  Voucher
                </Typography>
                <Link
                  component={RouterLink}
                  to={`/c/${company.id}/vouchers/${bill.voucher.id}`}
                  aria-label="Voucher"
                >
                  {bill.voucher.number}
                </Link>
              </Grid>
            )}
          </Grid>
        </Paper>

        <Paper variant="outlined">
          <TableContainer>
            <Table aria-label="Bill lines">
              <TableHead>
                <TableRow>
                  <TableCell>#</TableCell>
                  <TableCell>Item</TableCell>
                  <TableCell>Ledger</TableCell>
                  {hasBillableLines && <TableCell>Billability</TableCell>}
                  <TableCell align="right">Quantity</TableCell>
                  <TableCell align="right">Rate</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell align="right">GST</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {bill.lines.map((line) => (
                  <TableRow key={line.lineNo}>
                    <TableCell>{line.lineNo}</TableCell>
                    <TableCell>{line.description}</TableCell>
                    <TableCell>{line.ledgerName}</TableCell>
                    {hasBillableLines && (
                      <TableCell>
                        <Stack
                          direction="row"
                          spacing={1}
                          sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                        >
                          <BillableStatusChip status={line.billableStatus ?? 'non_billable'} />
                          {line.clientName ? (
                            <Typography variant="caption" color="text.secondary">
                              {line.clientName}
                            </Typography>
                          ) : null}
                          {line.billedInvoiceId && line.billedInvoiceNumber ? (
                            <Link
                              component={RouterLink}
                              to={`/c/${company.id}/invoices/${line.billedInvoiceId}`}
                              variant="caption"
                            >
                              Billed on {line.billedInvoiceNumber}
                            </Link>
                          ) : null}
                        </Stack>
                      </TableCell>
                    )}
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

        <BillTotals
          totals={bill}
          deductions={bill.deductions}
          interState={Boolean(bill.interState)}
          inputTaxEligible={bill.inputTaxEligible ?? true}
        />
        {bill.deductions?.otherDeductionNote && (
          <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'right' }}>
            Other deductions: {bill.deductions.otherDeductionNote}
          </Typography>
        )}

        {bill.status === 'posted' && (bill.deductions?.retentionPaise ?? 0) > 0 && (
          <RetentionPayableSection
            companyId={company.id}
            bill={bill}
            canRelease={!isOfflinePostingBlocked && can(company.role, 'accounting', 'post')}
            onReleased={async (updated) => {
              await revalidator.revalidate();
              setNotice(
                `Retention released as voucher ${updated.retentionReleases?.at(-1)?.voucher.number}.`,
              );
            }}
          />
        )}

        {bill.status === 'posted' && (
          <DebitNotesSection
            companyId={company.id}
            bill={bill}
            ledgers={ledgers}
            canRaise={!isOfflinePostingBlocked && can(company.role, 'accounting', 'post')}
            onRaised={async (updated) => {
              await revalidator.revalidate();
              setNotice(`Debit note ${updated.debitNotes.at(-1)?.voucher.number} raised.`);
            }}
          />
        )}
        {bill.status === 'posted' && (
          <BillPaymentsSection
            companyId={company.id}
            bill={bill}
            canPay={!isOfflinePostingBlocked && can(company.role, 'accounting', 'post')}
          />
        )}

        {bill.approval && (
          <ApprovalPanel
            company={company}
            userId={userId}
            request={bill.approval}
            noun="bill"
            onDecided={setNotice}
          />
        )}

        <EditRequestPanel
          company={company}
          documentType="bill"
          documentId={bill.id}
          documentTitle={`${bill.supplierInvoiceNumber} — ${bill.partyName}`}
          documentStatus={bill.status}
          onChanged={() => void revalidator.revalidate()}
          onRequestsLoaded={handleEditRequestsLoaded}
        />

        <AttachmentsSection
          title="Attachments"
          description="The supplier's invoice copy and any supporting files."
          tableLabel="Bill attachments"
          documents={attachments}
          canUpload={can(company.role, 'accounting', 'create')}
          defaultCategory="invoice"
          upload={(upload) => uploadBillAttachment(company.id, bill.id, upload)}
          fetchContent={(id) => getBillAttachmentContent(company.id, bill.id, id)}
        />

        <RecordHistory entries={history} />
      </Stack>
      {posting && (
        <PostBillDialog
          company={company}
          bill={bill}
          ledgers={ledgers}
          onClose={() => setPosting(false)}
          onPosted={async (posted) => {
            setPosting(false);
            await revalidator.revalidate();
            setNotice(`Posted as voucher ${posted.voucher?.number}.`);
          }}
        />
      )}
      {bill.voucher && (
        <CancelAndFixDialog
          open={cancellingFix}
          companyId={company.id}
          documentLabel={`Bill ${bill.supplierInvoiceNumber}`}
          voucherId={bill.voucher.id}
          voucherNumber={bill.voucher.number}
          onClose={() => setCancellingFix(false)}
          onCompleted={(reversal, openCopy) => {
            setCancellingFix(false);
            if (openCopy) {
              navigate(`/c/${company.id}/bills/new?copyOf=${bill.id}`, {
                state: {
                  notice: `Cancelled voucher ${bill.voucher?.number} with reversal ${reversal.number}.`,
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

function PostBillDialog({
  company,
  bill,
  ledgers,
  onClose,
  onPosted,
}: {
  company: CompanySummary;
  bill: Bill;
  ledgers: Ledger[];
  onClose: () => void;
  onPosted: (bill: Bill) => Promise<void>;
}) {
  const liabilities = ledgers.filter((ledger) => ledger.nature === 'liability');
  const assets = ledgers.filter((ledger) => ledger.nature === 'asset');
  const [payable, setPayable] = useState<Ledger | null>(null);
  const [tax, setTax] = useState<Ledger | null>(null);
  const [tds, setTds] = useState<Ledger | null>(null);
  const [deductionLedgers, setDeductionLedgers] = useState<
    Partial<Record<DeductionLedgerKey, Ledger | null>>
  >({});
  const deductionKinds = DEDUCTION_KINDS.filter((kind) => (bill.deductions?.[kind.key] ?? 0) > 0);
  const deductionOptions = (key: DeductionLedgerKey) =>
    key === 'retentionLedgerId' ? liabilities : key === 'advanceLedgerId' ? assets : ledgers;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const recommendedPayable = findPayableLedger(ledgers);
  const recommendedTax = bill.taxPaise > 0 ? findInputGstLedger(ledgers) : null;
  const recommendedTds = bill.tdsPaise > 0 ? findTdsPayableLedger(ledgers) : null;
  const recommendedRetention =
    (bill.deductions?.retentionPaise ?? 0) > 0 ? findRetentionPayableLedger(ledgers) : null;
  const recommendedAdvance =
    (bill.deductions?.advanceRecoveryPaise ?? 0) > 0 ? findAdvanceAssetLedger(ledgers) : null;
  const hasRecommended = Boolean(recommendedPayable || recommendedTax || recommendedTds);

  function applyRecommended() {
    if (recommendedPayable) setPayable(recommendedPayable);
    if (recommendedTax) setTax(recommendedTax);
    if (recommendedTds) setTds(recommendedTds);
    setDeductionLedgers((current) => ({
      ...current,
      ...(recommendedRetention ? { retentionLedgerId: recommendedRetention } : {}),
      ...(recommendedAdvance ? { advanceLedgerId: recommendedAdvance } : {}),
    }));
    setErrors({});
  }

  async function post() {
    setBusy(true);
    setErrors({});
    try {
      await onPosted(
        await postBill(company.id, bill.id, {
          payableLedgerId: payable?.id ?? '',
          taxLedgerId: bill.taxPaise > 0 ? (tax?.id ?? null) : null,
          tdsLedgerId: bill.tdsPaise > 0 ? (tds?.id ?? null) : null,
          ...Object.fromEntries(
            deductionKinds.map((kind) => [kind.ledger, deductionLedgers[kind.ledger]?.id ?? null]),
          ),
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
    <Dialog open onClose={onClose} aria-labelledby="post-bill-title" fullWidth maxWidth="sm">
      <DialogTitle id="post-bill-title">Post bill {bill.supplierInvoiceNumber}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            A journal voucher dated {formatIsoDate(bill.invoiceDate)} debits each line&apos;s ledger
            {bill.taxPaise > 0 ? ' and input GST' : ''}, and credits{' '}
            {formatPaise(billNetPayable(bill))} to the supplier payable against {bill.partyName}
            {bill.tdsPaise > 0 ? `, ${formatPaise(bill.tdsPaise)} to TDS payable` : ''}
            {deductionKinds
              .map(
                (kind) =>
                  `, ${formatPaise(bill.deductions![kind.key])} of ${kind.label.toLowerCase()}`,
              )
              .join('')}
            .
          </DialogContentText>
          {hasRecommended && (
            <Box>
              <Button size="small" variant="outlined" onClick={applyRecommended} disabled={busy}>
                Use recommended accounts
              </Button>
            </Box>
          )}
          <Autocomplete
            options={liabilities}
            value={payable}
            onChange={(_, next) => setPayable(next)}
            getOptionLabel={(ledger) => ledger.name}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Supplier payable ledger"
                required
                error={Boolean(errors.payableLedgerId)}
                helperText={errors.payableLedgerId}
              />
            )}
          />
          {bill.taxPaise > 0 && (
            <Autocomplete
              options={assets}
              value={tax}
              onChange={(_, next) => setTax(next)}
              getOptionLabel={(ledger) => ledger.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Input GST ledger"
                  required
                  error={Boolean(errors.taxLedgerId)}
                  helperText={errors.taxLedgerId ?? `${formatPaise(bill.taxPaise)} of GST`}
                />
              )}
            />
          )}
          {bill.tdsPaise > 0 && (
            <Autocomplete
              options={liabilities}
              value={tds}
              onChange={(_, next) => setTds(next)}
              getOptionLabel={(ledger) => ledger.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="TDS payable ledger"
                  required
                  error={Boolean(errors.tdsLedgerId)}
                  helperText={errors.tdsLedgerId ?? `${formatPaise(bill.tdsPaise)} withheld`}
                />
              )}
            />
          )}
          {deductionKinds.map((kind) => (
            <Autocomplete
              key={kind.key}
              options={deductionOptions(kind.ledger)}
              value={deductionLedgers[kind.ledger] ?? null}
              onChange={(_, next) =>
                setDeductionLedgers((current) => ({ ...current, [kind.ledger]: next }))
              }
              getOptionLabel={(ledger) => ledger.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={`${kind.label} ledger`}
                  required
                  error={Boolean(errors[kind.ledger])}
                  helperText={
                    errors[kind.ledger] ?? `${formatPaise(bill.deductions![kind.key])} credited`
                  }
                />
              )}
            />
          ))}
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
