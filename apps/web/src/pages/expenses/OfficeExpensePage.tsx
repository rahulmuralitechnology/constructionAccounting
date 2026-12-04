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
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import EditIcon from '@mui/icons-material/Edit';
import PostAddIcon from '@mui/icons-material/PostAdd';
import ReplayIcon from '@mui/icons-material/Replay';
import SendIcon from '@mui/icons-material/Send';
import {
  can,
  expensePayeeLabel,
  formatIsoDate,
  formatPaise,
  OFFICE_EXPENSE_STATUS_LABELS,
  resolveStoredGstSplit,
  stateName,
  type AuditEntry,
  type CompanySummary,
  type Ledger,
  type OfficeExpense,
  type StoredDocument,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  getOfficeExpenseAttachmentContent,
  postOfficeExpense,
  submitOfficeExpense,
  uploadOfficeExpenseAttachment,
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
import { formatDocumentTaxLabel } from '../tax/taxCodeUtils';
import { ApprovalPanel } from '../approvals/ApprovalPanel';
import { EditRequestPanel } from '../approvals/EditRequestPanel';
import { AttachmentsSection } from '../attachments/AttachmentsSection';
import { BillableStatusChip } from '../billable-costs/BillableStatusChip';
import { PolicyFlagsAlert, PolicyFlagsSummaryChip } from './PolicyFlagsAlert';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface OfficeExpenseData {
  company: CompanySummary;
  expense: OfficeExpense;
  history: AuditEntry[];
  attachments: StoredDocument[];
  userId: string;
  /** Ledgers available when posting; empty unless the user may post. */
  ledgers: Ledger[];
  reversedBy?: { id: string; number: string | null } | null;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function OfficeExpensePage() {
  const {
    company,
    expense,
    history,
    attachments,
    userId,
    ledgers,
    reversedBy = null,
  } = useLoaderData() as OfficeExpenseData;
  const { syncStatus, isOfflinePostingBlocked, isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const location = useLocation();

  const [posting, setPosting] = useState(false);
  const [cancellingFix, setCancellingFix] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    (location.state as { notice?: string } | null)?.notice ?? null,
  );

  const expensesPath = `/c/${company.id}/expenses`;
  const returned =
    expense.status === 'draft' && expense.approval?.status === 'returned'
      ? expense.approval.events.at(-1)
      : undefined;

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      await submitOfficeExpense(company.id, expense.id);
      await revalidator.revalidate();
      setNotice('Submitted for approval.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : UNREACHABLE);
    } finally {
      setSubmitting(false);
    }
  }

  const payee = expensePayeeLabel(expense);
  const expenseActiveStep =
    expense.status === 'draft'
      ? 0
      : expense.status === 'submitted' || expense.status === 'rejected'
        ? 1
        : expense.status === 'approved'
          ? 2
          : 3;
  const [hasApprovedEditRequest, setHasApprovedEditRequest] = useState(false);
  const handleEditRequestsLoaded = useCallback((reqs: { status: string }[]) => {
    setHasApprovedEditRequest(reqs.some((req) => req.status === 'approved'));
  }, []);
  const canCancelAndFix =
    !syncStatus?.offline &&
    !isOfflinePostingBlocked &&
    expense.status === 'posted' &&
    Boolean(expense.voucher) &&
    !reversedBy &&
    can(company.role, 'accounting', 'post') &&
    (company.role === null || hasApprovedEditRequest);
  const expenseLinkedDocs: LinkedDocLink[] = [
    ...(expense.voucher
      ? [
          {
            label: `Voucher ${expense.voucher.number}`,
            to: `/c/${company.id}/vouchers/${expense.voucher.id}`,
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
    ...(expense.billedInvoiceId && expense.billedInvoiceNumber
      ? [
          {
            label: `Billed on ${expense.billedInvoiceNumber}`,
            to: `/c/${company.id}/invoices/${expense.billedInvoiceId}`,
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
              { label: 'Expenses', to: expensesPath },
              { label: 'Office Expenses', to: `${expensesPath}?tab=office` },
              { label: `Expense ${expense.expenseNumber}` },
            ]}
          />
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(expensesPath)}
            sx={{ mb: 1 }}
          >
            All office expenses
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
                  Office expense {expense.expenseNumber}
                </Typography>
                <DocumentStatusChip
                  ariaLabel="Expense status"
                  status={expense.status}
                  label={OFFICE_EXPENSE_STATUS_LABELS[expense.status]}
                />
                <Chip
                  aria-label="Supply type"
                  variant="outlined"
                  label={expense.interState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'}
                />
                {(expense.taxPaise > 0 || expense.inputTaxEligible === false) && (
                  <Chip
                    aria-label="Input tax eligibility"
                    color={expense.inputTaxEligible === false ? 'warning' : 'success'}
                    variant={expense.inputTaxEligible === false ? 'filled' : 'outlined'}
                    label={expense.inputTaxEligible === false ? 'Ineligible ITC' : 'Eligible ITC'}
                  />
                )}
                <BillableStatusChip
                  status={expense.billableStatus}
                  size="medium"
                  ariaLabel="Billable status"
                />
                <PolicyFlagsSummaryChip
                  flags={expense.policyFlags}
                  size="medium"
                  ariaLabel="Policy status"
                />
              </Stack>
              <PageHelpLine />
            </Box>

            {expense.status === 'approved' && can(company.role, 'accounting', 'post') && (
              <Button
                variant="contained"
                startIcon={<PostAddIcon />}
                disabled={Boolean(syncStatus?.offline) || isOfflinePostingBlocked}
                onClick={() => setPosting(true)}
              >
                Post expense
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

            {(expense.status === 'draft' || expense.status === 'rejected') &&
              can(company.role, 'accounting', 'edit') && (
                <Button
                  variant="outlined"
                  startIcon={<EditIcon />}
                  disabled={isOfflineReadOnly}
                  onClick={() => navigate(`${expensesPath}/${expense.id}/edit`)}
                >
                  Edit expense
                </Button>
              )}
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
            This office expense was cancelled via reversal voucher{' '}
            {reversedBy.number ?? reversedBy.id}. Create a corrected copy if needed.
          </Alert>
        )}

        <DocumentFlowStepper
          steps={VOUCHER_LIFECYCLE_STEPS}
          activeStep={expenseActiveStep}
          errorStep={expense.status === 'rejected' ? 1 : null}
          statusSummary={
            reversedBy
              ? `Cancelled by reversal voucher ${reversedBy.number ?? ''}.`
              : expense.status === 'draft'
                ? returned
                  ? 'Returned for correction. Fix the details and submit again.'
                  : 'Draft saved. Submit this office expense for approval when ready.'
                : expense.status === 'submitted'
                  ? 'Waiting for approval before it can be confirmed into accounts.'
                  : expense.status === 'rejected'
                    ? 'Rejected during approval.'
                    : expense.status === 'approved'
                      ? 'Approved. Confirm (Post to accounts) to record it in the ledgers.'
                      : 'Confirmed (Posted to accounts) and recorded in the ledgers.'
          }
          nextAction={
            reversedBy ? undefined : (expense.status === 'draft' ||
                expense.status === 'rejected') &&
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
            ) : expense.status === 'approved' && can(company.role, 'accounting', 'post') ? (
              <Button
                variant="contained"
                size="small"
                startIcon={<PostAddIcon />}
                disabled={Boolean(syncStatus?.offline) || isOfflinePostingBlocked}
                onClick={() => setPosting(true)}
              >
                Confirm (Post to accounts)
              </Button>
            ) : undefined
          }
          linkedDocs={expenseLinkedDocs}
        />

        {returned && (
          <Alert severity="warning" aria-label="Returned for correction">
            Returned by {returned.actorName} at {returned.stepName}: “{returned.comment}”. Correct
            the expense and submit it again.
          </Alert>
        )}

        {expense.inputTaxEligible === false && (
          <Alert severity="warning" aria-label="Ineligible input tax">
            Input tax credit (ITC) of {formatPaise(expense.taxPaise)} is marked ineligible.
            {expense.inputTaxIneligibleReason ? ` Reason: ${expense.inputTaxIneligibleReason}` : ''}
          </Alert>
        )}

        <PolicyFlagsAlert flags={expense.policyFlags} />

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={2}>
            <Detail label="Category" value={expense.categoryName} />
            <Detail label="Expense date" value={formatIsoDate(expense.expenseDate)} />
            <Detail label="Expense ledger" value={expense.expenseLedgerName} />
            <Detail label="Vendor or payee" value={payee || '—'} />
            {expense.reference && <Detail label="Reference" value={expense.reference} />}
            {expense.vendorGstin && <Detail label="Vendor GSTIN" value={expense.vendorGstin} />}
            {expense.placeOfSupply && (
              <Detail
                label="Place of supply"
                value={stateName(expense.placeOfSupply) ?? expense.placeOfSupply}
              />
            )}
            <Detail
              label="Supply type"
              value={expense.interState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'}
            />
            <Detail label="Taxable value" value={formatPaise(expense.amountPaise)} />
            <Detail
              label="Input tax (ITC)"
              value={
                expense.inputTaxEligible === false
                  ? expense.inputTaxIneligibleReason
                    ? `Ineligible ITC — ${expense.inputTaxIneligibleReason}`
                    : 'Ineligible ITC'
                  : 'Eligible ITC'
              }
            />
            {expense.departmentName && <Detail label="Department" value={expense.departmentName} />}
            {expense.projectName && <Detail label="Project" value={expense.projectName} />}
            {expense.clientName && <Detail label="Client" value={expense.clientName} />}
            {expense.billedInvoiceId && expense.billedInvoiceNumber && (
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <Typography variant="body2" color="text.secondary">
                  Billed on invoice
                </Typography>
                <Link
                  component={RouterLink}
                  to={`/c/${company.id}/invoices/${expense.billedInvoiceId}`}
                  aria-label="Billed on invoice"
                >
                  {expense.billedInvoiceNumber}
                </Link>
              </Grid>
            )}
            {expense.siteName && <Detail label="Site" value={expense.siteName} />}
            {expense.paidFromLedgerName && (
              <Detail label="Settled / payable ledger" value={expense.paidFromLedgerName} />
            )}
            {expense.taxLedgerName && (
              <Detail label="Input GST ledger" value={expense.taxLedgerName} />
            )}
            {expense.voucher && (
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <Typography variant="body2" color="text.secondary">
                  Voucher
                </Typography>
                <Link
                  component={RouterLink}
                  to={`/c/${company.id}/vouchers/${expense.voucher.id}`}
                  aria-label="Voucher"
                >
                  {expense.voucher.number}
                </Link>
              </Grid>
            )}
            {expense.narration && <Detail label="Narration" value={expense.narration} />}
          </Grid>
        </Paper>

        <Paper variant="outlined">
          <TableContainer>
            <Table aria-label="Expense details">
              <TableHead>
                <TableRow>
                  <TableCell>Description</TableCell>
                  <TableCell>Category</TableCell>
                  <TableCell>Expense ledger</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell align="right">GST</TableCell>
                  <TableCell align="right">Total</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                <TableRow>
                  <TableCell>{expense.description}</TableCell>
                  <TableCell>{expense.categoryName}</TableCell>
                  <TableCell>{expense.expenseLedgerName}</TableCell>
                  <TableCell align="right">{formatPaise(expense.amountPaise)}</TableCell>
                  <TableCell align="right">
                    {formatPaise(expense.taxPaise)} (
                    {formatDocumentTaxLabel(expense.taxRate, expense.taxRateBp)})
                    {(() => {
                      const split = resolveStoredGstSplit(
                        expense.taxPaise,
                        Boolean(expense.interState),
                        expense,
                      );
                      return (
                        <Typography variant="caption" color="text.secondary" component="div">
                          {expense.interState
                            ? `IGST ${formatPaise(split.igstPaise)}`
                            : `CGST ${formatPaise(split.cgstPaise)} · SGST ${formatPaise(split.sgstPaise)}`}
                        </Typography>
                      );
                    })()}
                    {expense.taxCodeCode && (
                      <Typography variant="caption" color="text.secondary" component="div">
                        {expense.taxCodeCode}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right" sx={{ fontWeight: 600 }}>
                    {formatPaise(expense.totalPaise)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>

        {expense.approval && (
          <ApprovalPanel
            company={company}
            userId={userId}
            request={expense.approval}
            noun="expense"
            onDecided={setNotice}
          />
        )}

        <EditRequestPanel
          company={company}
          documentType="expense"
          documentId={expense.id}
          documentTitle={`${expense.expenseNumber} — ${payee}`}
          documentStatus={expense.status}
          onChanged={() => void revalidator.revalidate()}
          onRequestsLoaded={handleEditRequestsLoaded}
        />

        <AttachmentsSection
          title="Attachments"
          description="Bills, utility receipts, and supporting vouchers for this office expense."
          tableLabel="Expense attachments"
          documents={attachments}
          canUpload={can(company.role, 'accounting', 'create')}
          defaultCategory="receipt"
          enablePhotoCapture
          upload={(upload) => uploadOfficeExpenseAttachment(company.id, expense.id, upload)}
          fetchContent={(id) => getOfficeExpenseAttachmentContent(company.id, expense.id, id)}
        />

        <RecordHistory entries={history} />
      </Stack>

      {posting && (
        <PostOfficeExpenseDialog
          company={company}
          expense={expense}
          ledgers={ledgers}
          onClose={() => setPosting(false)}
          onPosted={async (posted) => {
            setPosting(false);
            await revalidator.revalidate();
            setNotice(`Posted as voucher ${posted.voucher?.number}.`);
          }}
        />
      )}

      {expense.voucher && (
        <CancelAndFixDialog
          open={cancellingFix}
          companyId={company.id}
          documentLabel={`Office expense ${expense.expenseNumber}`}
          voucherId={expense.voucher.id}
          voucherNumber={expense.voucher.number}
          onClose={() => setCancellingFix(false)}
          onCompleted={(reversal, openCopy) => {
            setCancellingFix(false);
            if (openCopy) {
              navigate(`/c/${company.id}/expenses/new?copyOf=${expense.id}`, {
                state: {
                  notice: `Cancelled voucher ${expense.voucher?.number} with reversal ${reversal.number}.`,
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

function PostOfficeExpenseDialog({
  company,
  expense,
  ledgers,
  onClose,
  onPosted,
}: {
  company: CompanySummary;
  expense: OfficeExpense;
  ledgers: Ledger[];
  onClose: () => void;
  onPosted: (expense: OfficeExpense) => Promise<void>;
}) {
  const settlementLedgers = ledgers.filter(
    (ledger) => ledger.nature === 'asset' || ledger.nature === 'liability',
  );
  const assetLedgers = ledgers.filter((ledger) => ledger.nature === 'asset');

  const [paidFrom, setPaidFrom] = useState<Ledger | null>(null);
  const [taxLedger, setTaxLedger] = useState<Ledger | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function post() {
    setBusy(true);
    setErrors({});
    try {
      await onPosted(
        await postOfficeExpense(company.id, expense.id, {
          paidFromLedgerId: paidFrom?.id ?? '',
          taxLedgerId: expense.taxPaise > 0 ? (taxLedger?.id ?? null) : null,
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
      aria-labelledby="post-office-expense-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="post-office-expense-title">
        Post office expense {expense.expenseNumber}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            Posting debits {formatPaise(expense.amountPaise)} to {expense.expenseLedgerName}
            {expense.taxPaise > 0 ? ` and ${formatPaise(expense.taxPaise)} to input GST` : ''}, and
            credits {formatPaise(expense.totalPaise)} to the selected cash, bank, or payable ledger
            on {formatIsoDate(expense.expenseDate)}.
          </DialogContentText>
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
                  'Choose a cash/bank asset ledger for immediate payment, or a liability ledger to accrue payable.'
                }
              />
            )}
          />
          {expense.taxPaise > 0 && (
            <Autocomplete
              options={assetLedgers}
              value={taxLedger}
              onChange={(_, next) => setTaxLedger(next)}
              getOptionLabel={(ledger) => ledger.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Input GST ledger"
                  required
                  error={Boolean(errors.taxLedgerId)}
                  helperText={errors.taxLedgerId ?? `${formatPaise(expense.taxPaise)} of GST`}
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
