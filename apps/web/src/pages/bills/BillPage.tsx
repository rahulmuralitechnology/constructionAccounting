import { useState } from 'react';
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
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import EditIcon from '@mui/icons-material/Edit';
import SendIcon from '@mui/icons-material/Send';
import PostAddIcon from '@mui/icons-material/PostAdd';
import {
  BILL_PAYMENT_STATE_LABELS,
  BILL_STATUS_LABELS,
  billNetPayable,
  billPaymentState,
  formatTdsRate,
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
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  getBillAttachmentContent,
  postBill,
  submitBill,
  uploadBillAttachment,
} from '../../api';
import { ApprovalPanel } from '../approvals/ApprovalPanel';
import { AttachmentsSection } from '../attachments/AttachmentsSection';
import { BillTotals } from './BillTotals';
import { BillPaymentsSection } from '../payments/BillPaymentsSection';

export interface BillData {
  company: CompanySummary;
  bill: Bill;
  history: AuditEntry[];
  attachments: StoredDocument[];
  userId: string;
  /** Ledgers to post to; empty unless the user may post. */
  ledgers: Ledger[];
}

const UNREACHABLE = 'Could not reach the LedgerWorks server. Check your connection and try again.';

export function BillPage() {
  const { company, bill, history, attachments, userId, ledgers } = useLoaderData() as BillData;
  const [posting, setPosting] = useState(false);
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

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button startIcon={<ArrowBackIcon />} onClick={() => navigate(billsPath)} sx={{ mb: 1 }}>
            All bills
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
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                <Typography variant="h4" component="h1">
                  Bill {bill.supplierInvoiceNumber}
                </Typography>
                <Chip aria-label="Bill status" label={BILL_STATUS_LABELS[bill.status]} />
                {bill.status === 'posted' && (
                  <Chip
                    aria-label="Payment status"
                    variant="outlined"
                    color={bill.paidPaise >= billNetPayable(bill) ? 'success' : 'default'}
                    label={
                      BILL_PAYMENT_STATE_LABELS[
                        billPaymentState(billNetPayable(bill), bill.paidPaise)
                      ]
                    }
                  />
                )}
              </Stack>
            </Box>
            {bill.status === 'approved' && can(company.role, 'accounting', 'post') && (
              <Button
                variant="contained"
                startIcon={<PostAddIcon />}
                onClick={() => setPosting(true)}
              >
                Post bill
              </Button>
            )}
            {bill.status === 'draft' && (
              <Stack direction="row" spacing={1.5}>
                {can(company.role, 'accounting', 'edit') && (
                  <Button
                    variant="outlined"
                    startIcon={<EditIcon />}
                    onClick={() => navigate(`${billsPath}/${bill.id}/edit`)}
                  >
                    Edit bill
                  </Button>
                )}
                {can(company.role, 'accounting', 'create') && (
                  <Button
                    variant="contained"
                    startIcon={<SendIcon />}
                    disabled={submitting}
                    onClick={() => void submit()}
                  >
                    Submit for approval
                  </Button>
                )}
              </Stack>
            )}
          </Stack>
        </Box>

        {error && <Alert severity="error">{error}</Alert>}
        {returned && (
          <Alert severity="warning" aria-label="Returned for correction">
            Returned by {returned.actorName} at {returned.stepName}: “{returned.comment}”. Correct
            the bill and submit it again.
          </Alert>
        )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={2}>
            <Detail label="Supplier" value={bill.partyName} />
            <Detail label="Invoice number" value={bill.supplierInvoiceNumber} />
            <Detail label="Invoice date" value={formatIsoDate(bill.invoiceDate)} />
            <Detail label="Due date" value={formatIsoDate(bill.dueDate)} />
            {bill.narration && <Detail label="Narration" value={bill.narration} />}
            {bill.tdsSection && (
              <Detail
                label="TDS"
                value={`${tdsSectionLabel(bill.tdsSection)} at ${formatTdsRate(bill.tdsRateBp)}`}
              />
            )}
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
          <Table aria-label="Bill lines">
            <TableHead>
              <TableRow>
                <TableCell>#</TableCell>
                <TableCell>Item</TableCell>
                <TableCell>Ledger</TableCell>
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
                  <TableCell align="right">{formatQuantity(line.quantityMilli)}</TableCell>
                  <TableCell align="right">{formatPaise(line.ratePaise)}</TableCell>
                  <TableCell align="right">{formatPaise(line.amountPaise)}</TableCell>
                  <TableCell align="right">
                    {formatPaise(line.taxPaise)} ({line.taxRate}%)
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Paper>

        <BillTotals totals={bill} />

        {bill.status === 'posted' && (
          <BillPaymentsSection
            companyId={company.id}
            bill={bill}
            canPay={can(company.role, 'accounting', 'post')}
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
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function post() {
    setBusy(true);
    setErrors({});
    try {
      await onPosted(
        await postBill(company.id, bill.id, {
          payableLedgerId: payable?.id ?? '',
          taxLedgerId: bill.taxPaise > 0 ? (tax?.id ?? null) : null,
          tdsLedgerId: bill.tdsPaise > 0 ? (tds?.id ?? null) : null,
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
            {bill.tdsPaise > 0 ? ` and ${formatPaise(bill.tdsPaise)} to TDS payable` : ''}.
          </DialogContentText>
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
