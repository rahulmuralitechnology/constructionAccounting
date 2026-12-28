import { useRef, useState } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
} from 'react-router';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import CircularProgress from '@mui/material/CircularProgress';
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
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import PaymentIcon from '@mui/icons-material/Payment';
import PostAddIcon from '@mui/icons-material/PostAdd';
import ReplayIcon from '@mui/icons-material/Replay';
import {
  BILL_PAYMENT_STATE_LABELS,
  BILL_STATUS_LABELS,
  billNetPayable,
  billOutstanding,
  DEDUCTION_KINDS,
  type DeductionLedgerKey,
  billPaymentState,
  // formatTdsRate,
  // resolveStoredGstSplit,
  // tdsSectionLabel,
  can,
  formatIsoDate,
  formatPaise,
  formatQuantity,
  projectCostCategoryLabel,
  type AuditEntry,
  type Bill,
  type CompanySummary,
  type Ledger,
  type PaymentSummary,
  type StoredDocument,
  type TdsSectionConfig,
  // tdsSectionConfigLabel,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  ensureDefaultLedgers,
  getBillAttachmentContent,
  postBill,
  uploadBillAttachment,
  deleteBill,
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
  NO_ADVANCE_ASSET_LEDGER_TEXT,
  NO_INPUT_GST_LEDGER_TEXT,
  filterAdvanceAssetLedgers,
  filterInputGstLedgers,
  findAdvanceAssetLedger,
  findInputGstLedger,
  findPayableLedger,
  findRetentionPayableLedger,
  findTdsPayableLedger,
  resolveBillPostingLedgers,
} from '../../components/defaultLedgers';
// import { formatDocumentTaxLabel } from '../tax/taxCodeUtils';
import { AttachmentsSection } from '../attachments/AttachmentsSection';
import { BillableStatusChip } from '../billable-costs/BillableStatusChip';
import { BillTotals } from './BillTotals';
import { BillPaymentsSection } from '../payments/BillPaymentsSection';
import { DebitNotesSection } from './DebitNotesSection';
import { RetentionPayableSection } from './RetentionPayableSection';
import { PageHelpLine } from '../../components/PageHelpLine';
import { PeriodBillLockBanner } from '../../components/PeriodBillLockBanner';

export interface BillData {
  company: CompanySummary;
  bill: Bill;
  history: AuditEntry[];
  attachments: StoredDocument[];
  userId: string;
  /** Ledgers to post to; empty unless the user may post. */
  ledgers: Ledger[];
  unadjustedAdvances?: PaymentSummary[];
  tdsSections?: TdsSectionConfig[];
  reversedBy?: { id: string; number: string | null } | null;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const LEDGER_VALIDATION_FIELDS = new Set([
  'payableLedgerId',
  'taxLedgerId',
  'tdsLedgerId',
  'advanceLedgerId',
  'retentionLedgerId',
  'recoveryLedgerId',
  'otherDeductionLedgerId',
]);

interface PostBillDialogInitial {
  payable: Ledger | null;
  tax: Ledger | null;
  tds: Ledger | null;
  retention: Ledger | null;
  advance: Ledger | null;
  errors: Record<string, string>;
}

export function BillPage() {
  const {
    company,
    bill,
    history,
    attachments,
    ledgers,
    unadjustedAdvances = [],
    tdsSections = [],
    reversedBy = null,
  } = useLoaderData() as BillData;
  void tdsSections;
  const { isOfflinePostingBlocked, isOfflineReadOnly } = useOfflineRestrictions();
  const [postingDirect, setPostingDirect] = useState(false);
  const postingRef = useRef(false);
  const [postDialogOpen, setPostDialogOpen] = useState(false);
  const [seededLedgers, setSeededLedgers] = useState<Ledger[] | null>(null);
  const [postDialogInitial, setPostDialogInitial] = useState<PostBillDialogInitial | null>(null);
  const [cancellingFix, setCancellingFix] = useState(false);
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function handleDeleteDraft() {
    setDeleting(true);
    setError(null);
    try {
      await deleteBill(company.id, bill.id);
      navigate(billsPath, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : UNREACHABLE);
      setDeleting(false);
      setConfirmDeleteOpen(false);
    }
  }

  async function handlePostBill() {
    if (postingRef.current || postingDirect || isOfflinePostingBlocked) return;
    postingRef.current = true;
    setPostingDirect(true);
    setError(null);

    let sourceLedgers = seededLedgers ?? ledgers;
    let resolved = resolveBillPostingLedgers(bill, sourceLedgers);
    try {
      if (!resolved.complete && resolved.missingStarterBacked) {
        try {
          sourceLedgers = await ensureDefaultLedgers(company.id);
          setSeededLedgers(sourceLedgers);
          resolved = resolveBillPostingLedgers(bill, sourceLedgers);
        } catch {
          // Fall through to dialog/validation handling if starter ledger seeding fails.
        }
      }

      if (!resolved.complete) {
        setSeededLedgers(sourceLedgers);
        setPostDialogInitial({
          payable: resolved.payable,
          tax: resolved.tax,
          tds: resolved.tds,
          retention: resolved.retention,
          advance: resolved.advance,
          errors: {},
        });
        setPostDialogOpen(true);
        return;
      }

      const posted = await postBill(company.id, bill.id, {
        payableLedgerId: resolved.payable!.id,
        taxLedgerId: bill.taxPaise > 0 ? resolved.tax!.id : null,
        tdsLedgerId: bill.tdsPaise > 0 ? resolved.tds!.id : null,
        retentionLedgerId:
          (bill.deductions?.retentionPaise ?? 0) > 0 ? resolved.retention!.id : null,
        advanceLedgerId:
          (bill.deductions?.advanceRecoveryPaise ?? 0) > 0 ? resolved.advance!.id : null,
      });
      await revalidator.revalidate();
      setNotice(`Posted as voucher ${posted.voucher?.number}.`);
    } catch (err) {
      const hasLedgerFieldError =
        err instanceof ApiError &&
        (err.code === 'VALIDATION_FAILED' ||
          Object.keys(err.fieldErrors).some((key) => LEDGER_VALIDATION_FIELDS.has(key)));
      if (hasLedgerFieldError) {
        setSeededLedgers(sourceLedgers);
        setPostDialogInitial({
          payable: resolved.payable,
          tax: resolved.tax,
          tds: resolved.tds,
          retention: resolved.retention,
          advance: resolved.advance,
          errors: { ...err.fieldErrors, form: err.message },
        });
        setPostDialogOpen(true);
      } else {
        setError(err instanceof ApiError ? err.message : UNREACHABLE);
        if (err instanceof ApiError && err.status === 409) {
          void revalidator.revalidate();
        }
      }
    } finally {
      postingRef.current = false;
      setPostingDirect(false);
    }
  }
  const location = useLocation();
  const [notice, setNotice] = useState<string | null>(
    (location.state as { notice?: string } | null)?.notice ?? null,
  );
  const billsPath = `/c/${company.id}/bills`;
  const hasProjectLines = bill.lines.some((line) => Boolean(line.projectName));
  const hasCostCategoryLines = bill.lines.some((line) => Boolean(line.costCategory));
  const hasBillableLines = bill.lines.some(
    (line) =>
      (line.billableStatus && line.billableStatus !== 'non_billable') ||
      Boolean(line.billedInvoiceId),
  );
  const remainingPayable = billOutstanding(bill);
  const billSettled = bill.status === 'posted' && remainingPayable <= 0;
  const billActiveStep = bill.status === 'draft' ? 0 : billSettled ? 3 : 2;
  const isOwner = company.role === null;
  const isPeriodBillLockedForActor = Boolean(
    bill.periodBillLock && !isOwner && bill.periodBillLock.status !== 'unlocked',
  );
  const canCancelAndFix =
    !isOfflinePostingBlocked &&
    !isPeriodBillLockedForActor &&
    bill.status === 'posted' &&
    Boolean(bill.voucher) &&
    !reversedBy &&
    bill.paidPaise + bill.nettedPaise === 0 &&
    bill.debitNotes.length === 0 &&
    can(company.role, 'accounting', 'post');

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
              <Stack
                direction="row"
                spacing={1.5}
                useFlexGap
                sx={{ alignItems: 'center', flexWrap: 'wrap' }}
              >
                <Typography variant="h4" component="h1">
                  Bill {bill.supplierInvoiceNumber}
                </Typography>
                <DocumentStatusChip
                  ariaLabel="Bill status"
                  status={bill.status}
                  label={BILL_STATUS_LABELS[bill.status]}
                />
                {/* Tax chips hidden — tax features disabled */}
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
                reference={bill.voucher?.number}
                narration={bill.narration}
                metadata={[]}
                columns={[
                  { header: '#' },
                  { header: 'Item' },
                  { header: 'Ledger' },
                  { header: 'Quantity', align: 'right' },
                  { header: 'Rate', align: 'right' },
                  { header: 'Amount', align: 'right' },
                ]}
                rows={bill.lines.map((line) => [
                  String(line.lineNo),
                  line.description,
                  line.ledgerName,
                  formatQuantity(line.quantityMilli),
                  formatPaise(line.ratePaise),
                  formatPaise(line.amountPaise),
                ])}
                summaryLines={(() => {
                  const deductionRows = DEDUCTION_KINDS.filter(
                    (kind) => (bill.deductions?.[kind.key] ?? 0) > 0,
                  ).map((kind) => ({
                    label: kind.label,
                    value: formatPaise(bill.deductions![kind.key]),
                  }));
                  const hasDeductions = deductionRows.length > 0;
                  return [
                    {
                      label: deductionRows.length > 0 ? 'Gross amount' : 'Bill total',
                      value: formatPaise(bill.totalPaise),
                      bold: !hasDeductions,
                    },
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
              {(bill.status === 'draft' ||
                (bill.status === 'posted' &&
                  !reversedBy &&
                  bill.paidPaise + bill.nettedPaise === 0 &&
                  bill.debitNotes.length === 0)) &&
                can(company.role, 'accounting', 'edit') && (
                  <>
                    <Button
                      variant="outlined"
                      startIcon={<EditIcon />}
                      disabled={isOfflineReadOnly || isPeriodBillLockedForActor}
                      onClick={() => navigate(`${billsPath}/${bill.id}/edit`)}
                    >
                      Edit bill
                    </Button>
                    <Button
                      variant="outlined"
                      color="error"
                      startIcon={<DeleteOutlineIcon />}
                      disabled={isOfflineReadOnly || deleting || isPeriodBillLockedForActor}
                      onClick={() => setConfirmDeleteOpen(true)}
                    >
                      {bill.status === 'draft' ? 'Delete draft' : 'Delete bill'}
                    </Button>
                  </>
                )}
            </Stack>
          </Stack>
        </Box>

        {error && <Alert severity="error">{error}</Alert>}
        {bill.periodBillLock && (
          <PeriodBillLockBanner
            companyId={company.id}
            isOwner={isOwner}
            linkedLock={bill.periodBillLock}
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
            This purchase bill was cancelled via reversal voucher{' '}
            {reversedBy.number ?? reversedBy.id}. Create a corrected copy if needed.
          </Alert>
        )}

        <DocumentFlowStepper
          steps={STANDARD_LIFECYCLE_STEPS}
          activeStep={billActiveStep}
          statusSummary={
            reversedBy
              ? `Cancelled by reversal voucher ${reversedBy.number ?? ''}.`
              : bill.status === 'draft'
                ? 'Draft saved. Confirm (Post to accounts) when ready to record it in the ledgers.'
                : billSettled
                  ? 'Confirmed (Posted to accounts) and paid in full.'
                  : `Confirmed (Posted to accounts). ${formatPaise(remainingPayable)} remaining to pay.`
          }
          nextAction={
            reversedBy ? undefined : bill.status === 'draft' &&
              can(company.role, 'accounting', 'post') ? (
              <Button
                variant="contained"
                size="small"
                startIcon={
                  postingDirect ? <CircularProgress size={16} color="inherit" /> : <PostAddIcon />
                }
                disabled={isOfflinePostingBlocked || postingDirect}
                onClick={() => void handlePostBill()}
              >
                {postingDirect ? 'Posting…' : 'Confirm (Post to accounts)'}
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
            amount, then confirm it into accounts.
          </Alert>
        )}

        {/* Ineligible ITC alert hidden — tax features disabled */}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={2}>
            <Detail label="Supplier" value={bill.partyName} />
            <Detail label="Invoice number" value={bill.supplierInvoiceNumber} />
            <Detail label="Invoice date" value={formatIsoDate(bill.invoiceDate)} />
            <Detail label="Due date" value={formatIsoDate(bill.dueDate)} />
            {/* GSTIN, Supply type, Taxable value, ITC, and TDS details hidden — tax features disabled */}
            {bill.narration && <Detail label="Narration" value={bill.narration} />}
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
                  {hasProjectLines && <TableCell>Project</TableCell>}
                  {hasCostCategoryLines && <TableCell>Cost category</TableCell>}
                  {hasBillableLines && <TableCell>Billability</TableCell>}
                  <TableCell align="right">Quantity</TableCell>
                  <TableCell align="right">Rate</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  {/* GST column hidden — tax features disabled */}
                </TableRow>
              </TableHead>
              <TableBody>
                {bill.lines.map((line) => (
                  <TableRow key={line.lineNo}>
                    <TableCell>{line.lineNo}</TableCell>
                    <TableCell>{line.description}</TableCell>
                    <TableCell>{line.ledgerName}</TableCell>
                    {hasProjectLines && <TableCell>{line.projectName ?? '—'}</TableCell>}
                    {hasCostCategoryLines && (
                      <TableCell>
                        {line.costCategory ? projectCostCategoryLabel(line.costCategory) : '—'}
                      </TableCell>
                    )}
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
                    {/* GST cell hidden — tax features disabled */}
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
            canRaise={
              !isOfflinePostingBlocked &&
              !isPeriodBillLockedForActor &&
              can(company.role, 'accounting', 'post')
            }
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
            unadjustedAdvances={unadjustedAdvances}
            canPay={!isOfflinePostingBlocked && can(company.role, 'accounting', 'post')}
            onAdjusted={async (message) => {
              await revalidator.revalidate();
              setNotice(message);
            }}
          />
        )}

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
      {postDialogOpen && (
        <PostBillDialog
          company={company}
          bill={bill}
          ledgers={seededLedgers ?? ledgers}
          initialValues={postDialogInitial}
          onClose={() => {
            setPostDialogOpen(false);
            setPostDialogInitial(null);
          }}
          onPosted={async (posted) => {
            setPostDialogOpen(false);
            setPostDialogInitial(null);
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
      <Dialog
        open={confirmDeleteOpen}
        onClose={() => !deleting && setConfirmDeleteOpen(false)}
        aria-labelledby="delete-draft-bill-title"
      >
        <DialogTitle id="delete-draft-bill-title">
          {bill.status === 'posted' ? 'Permanently delete bill?' : 'Delete draft bill?'}
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {bill.status === 'posted'
              ? `Permanently deleting ${bill.supplierInvoiceNumber} removes this bill and its posted accounting voucher from ledgers and reports, and releases any linked labour attendance, material receipt, or equipment hire.`
              : `Deleting ${bill.supplierInvoiceNumber} permanently removes this draft bill and releases any linked labour attendance back to unbilled.`}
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
            {deleting ? 'Deleting…' : bill.status === 'posted' ? 'Delete bill' : 'Delete draft'}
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

function PostBillDialog({
  company,
  bill,
  ledgers,
  initialValues = null,
  onClose,
  onPosted,
}: {
  company: CompanySummary;
  bill: Bill;
  ledgers: Ledger[];
  initialValues?: PostBillDialogInitial | null;
  onClose: () => void;
  onPosted: (bill: Bill) => Promise<void>;
}) {
  const [seededAvailableLedgers, setSeededAvailableLedgers] = useState<Ledger[] | null>(null);
  const availableLedgers = seededAvailableLedgers ?? ledgers;

  const liabilities = availableLedgers.filter((ledger) => ledger.nature === 'liability');
  const inputGstLedgers = filterInputGstLedgers(availableLedgers);
  const advanceAssetLedgers = filterAdvanceAssetLedgers(availableLedgers);
  const [payable, setPayable] = useState<Ledger | null>(initialValues?.payable ?? null);
  const [tax, setTax] = useState<Ledger | null>(initialValues?.tax ?? null);
  const [tds, setTds] = useState<Ledger | null>(initialValues?.tds ?? null);
  const [deductionLedgers, setDeductionLedgers] = useState<
    Partial<Record<DeductionLedgerKey, Ledger | null>>
  >(() => ({
    ...(initialValues?.retention ? { retentionLedgerId: initialValues.retention } : {}),
    ...(initialValues?.advance ? { advanceLedgerId: initialValues.advance } : {}),
  }));
  const deductionKinds = DEDUCTION_KINDS.filter((kind) => (bill.deductions?.[kind.key] ?? 0) > 0);
  const deductionOptions = (key: DeductionLedgerKey) =>
    key === 'retentionLedgerId'
      ? liabilities
      : key === 'advanceLedgerId'
        ? advanceAssetLedgers
        : availableLedgers;
  const [errors, setErrors] = useState<Record<string, string>>(initialValues?.errors ?? {});
  const [busy, setBusy] = useState(false);
  const [resolvingDefaults, setResolvingDefaults] = useState(false);

  const needsTax = bill.taxPaise > 0;
  const needsTds = bill.tdsPaise > 0;
  const needsRetention = (bill.deductions?.retentionPaise ?? 0) > 0;
  const needsAdvance = (bill.deductions?.advanceRecoveryPaise ?? 0) > 0;

  async function applyRecommended() {
    let sourceLedgers = availableLedgers;
    const missingRequired =
      !findPayableLedger(sourceLedgers) ||
      (needsTax && !findInputGstLedger(sourceLedgers)) ||
      (needsTds && !findTdsPayableLedger(sourceLedgers)) ||
      (needsRetention && !findRetentionPayableLedger(sourceLedgers)) ||
      (needsAdvance && !findAdvanceAssetLedger(sourceLedgers));

    if (missingRequired) {
      setResolvingDefaults(true);
      setErrors({});
      try {
        sourceLedgers = await ensureDefaultLedgers(company.id);
        setSeededAvailableLedgers(sourceLedgers);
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

    const recommendedPayable = findPayableLedger(sourceLedgers);
    const recommendedTax = needsTax ? findInputGstLedger(sourceLedgers) : null;
    const recommendedTds = needsTds ? findTdsPayableLedger(sourceLedgers) : null;
    const recommendedRetention = needsRetention ? findRetentionPayableLedger(sourceLedgers) : null;
    const recommendedAdvance = needsAdvance ? findAdvanceAssetLedger(sourceLedgers) : null;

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
              options={inputGstLedgers}
              noOptionsText={NO_INPUT_GST_LEDGER_TEXT}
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
              noOptionsText={
                kind.ledger === 'advanceLedgerId' ? NO_ADVANCE_ASSET_LEDGER_TEXT : undefined
              }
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
