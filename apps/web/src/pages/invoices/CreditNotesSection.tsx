import { useState } from 'react';
import { useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AssignmentReturnIcon from '@mui/icons-material/AssignmentReturn';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  creditNoteTotals,
  formatIsoDate,
  formatPaise,
  GST_RATES,
  invoiceOutstanding,
  rupeesToPaise,
  todayInIndia,
  validateCreditNote,
  type CreditNoteInput,
  type Invoice,
  type Ledger,
} from '@ledgerworks/domain';
import { ApiError, raiseCreditNote } from '../../api';

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

/** Credit notes raised against a posted client invoice, and the dialog to raise another. */
export function CreditNotesSection({
  companyId,
  invoice,
  ledgers,
  canRaise,
  onRaised,
}: {
  companyId: string;
  invoice: Invoice;
  ledgers: Ledger[];
  canRaise: boolean;
  onRaised: (invoice: Invoice) => Promise<void>;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const outstanding = invoiceOutstanding(invoice);

  return (
    <Paper variant="outlined" component="section" aria-labelledby="credit-notes-title">
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ p: 3, justifyContent: 'space-between', alignItems: { sm: 'center' } }}
      >
        <Box>
          <Typography id="credit-notes-title" variant="h6" component="h2">
            Credit notes
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Rate adjustments, short measurements and other allowances credited to the customer
            reduce what is receivable on this invoice.
          </Typography>
        </Box>
        {canRaise && outstanding > 0 && (
          <Button
            variant="outlined"
            startIcon={<AssignmentReturnIcon />}
            onClick={() => setOpen(true)}
          >
            Raise credit note
          </Button>
        )}
      </Stack>
      {invoice.creditNotes.length > 0 && (
        <TableContainer>
          <Table aria-label="Invoice credit notes">
            <TableHead>
              <TableRow>
                <TableCell>Credit note</TableCell>
                <TableCell>Date</TableCell>
                <TableCell>Voucher</TableCell>
                <TableCell>Reason</TableCell>
                <TableCell>Debited to</TableCell>
                <TableCell align="right">Amount</TableCell>
                <TableCell align="right">GST</TableCell>
                <TableCell align="right">Total</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {invoice.creditNotes.map((note) => (
                <TableRow
                  key={note.id}
                  hover
                  onClick={() => navigate(`/c/${companyId}/vouchers/${note.voucher.id}`)}
                  sx={{ cursor: 'pointer' }}
                >
                  <TableCell>{note.creditNoteNumber}</TableCell>
                  <TableCell>{formatIsoDate(note.noteDate)}</TableCell>
                  <TableCell>{note.voucher.number}</TableCell>
                  <TableCell>{note.reason}</TableCell>
                  <TableCell>{note.returnLedgerName}</TableCell>
                  <TableCell align="right">{formatPaise(note.amountPaise)}</TableCell>
                  <TableCell align="right">
                    {formatPaise(note.taxPaise)} ({note.taxRate}%)
                  </TableCell>
                  <TableCell align="right">{formatPaise(note.totalPaise)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {open && (
        <RaiseCreditNoteDialog
          companyId={companyId}
          invoice={invoice}
          ledgers={ledgers}
          outstandingPaise={outstanding}
          onClose={() => setOpen(false)}
          onRaised={async (updated) => {
            setOpen(false);
            await onRaised(updated);
          }}
        />
      )}
    </Paper>
  );
}

function RaiseCreditNoteDialog({
  companyId,
  invoice,
  ledgers,
  outstandingPaise,
  onClose,
  onRaised,
}: {
  companyId: string;
  invoice: Invoice;
  ledgers: Ledger[];
  outstandingPaise: number;
  onClose: () => void;
  onRaised: (invoice: Invoice) => Promise<void>;
}) {
  const debitable = ledgers.filter(
    (ledger) => ledger.nature === 'income' || ledger.nature === 'expense',
  );
  const liabilities = ledgers.filter((ledger) => ledger.nature === 'liability');
  const [noteDate, setNoteDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [reason, setReason] = useState('');
  const [returnLedger, setReturnLedger] = useState<Ledger | null>(
    debitable.find((ledger) => ledger.id === invoice.lines[0]?.ledgerId) ?? null,
  );
  const [amount, setAmount] = useState('');
  const [taxRate, setTaxRate] = useState<number>(invoice.lines[0]?.taxRate ?? 0);
  const [taxLedger, setTaxLedger] = useState<Ledger | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const amountPaise = amount.trim() ? rupeesToPaise(amount) : Number.NaN;
  const totals = creditNoteTotals(Number.isSafeInteger(amountPaise) ? amountPaise : 0, taxRate);
  const input: CreditNoteInput = {
    noteDate: noteDate?.isValid() ? noteDate.format('YYYY-MM-DD') : '',
    reason: reason.trim(),
    returnLedgerId: returnLedger?.id ?? '',
    amountPaise,
    taxRate,
    taxLedgerId: totals.taxPaise > 0 ? (taxLedger?.id ?? null) : null,
  };

  async function raise() {
    const fieldErrors = validateCreditNote(input, {
      invoiceDate: invoice.invoiceDate,
      outstandingPaise,
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      await onRaised(await raiseCreditNote(companyId, invoice.id, input));
    } catch (error) {
      setErrors(
        error instanceof ApiError
          ? { ...error.fieldErrors, form: error.message }
          : { form: UNREACHABLE },
      );
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} aria-labelledby="credit-note-title" fullWidth maxWidth="sm">
      <DialogTitle id="credit-note-title">
        Credit note against invoice {invoice.invoiceNumber}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <Typography variant="body2" color="text.secondary">
            {formatPaise(outstandingPaise)} is currently receivable on this invoice.
          </Typography>
          <DatePicker
            label="Credit note date"
            value={noteDate}
            onChange={setNoteDate}
            format="DD/MM/YYYY"
            slotProps={{
              textField: {
                required: true,
                error: Boolean(errors.noteDate),
                helperText: errors.noteDate,
              },
            }}
          />
          <TextField
            label="Reason"
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            error={Boolean(errors.reason)}
            helperText={errors.reason ?? 'For example, rate revision or short measurement.'}
          />
          <Autocomplete
            options={debitable}
            value={returnLedger}
            onChange={(_, next) => setReturnLedger(next)}
            getOptionLabel={(ledger) => ledger.name}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Debit to ledger"
                required
                error={Boolean(errors.returnLedgerId)}
                helperText={
                  errors.returnLedgerId ?? 'Sales returns, or the income ledger the invoice hit'
                }
              />
            )}
          />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Amount before GST (₹)"
              required
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              error={Boolean(errors.amountPaise)}
              helperText={errors.amountPaise}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              sx={{ flexGrow: 1 }}
            />
            <TextField
              select
              label="GST rate"
              value={taxRate}
              onChange={(event) => setTaxRate(Number(event.target.value))}
              error={Boolean(errors.taxRate)}
              helperText={errors.taxRate}
              sx={{ minWidth: 140 }}
            >
              {GST_RATES.map((rate) => (
                <MenuItem key={rate} value={rate}>
                  {rate}%
                </MenuItem>
              ))}
            </TextField>
          </Stack>
          {totals.taxPaise > 0 && (
            <Autocomplete
              options={liabilities}
              value={taxLedger}
              onChange={(_, next) => setTaxLedger(next)}
              getOptionLabel={(ledger) => ledger.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Output GST ledger"
                  required
                  error={Boolean(errors.taxLedgerId)}
                  helperText={
                    errors.taxLedgerId ?? `${formatPaise(totals.taxPaise)} of GST reversed`
                  }
                />
              )}
            />
          )}
          <Typography>
            Credit note total{' '}
            <Typography component="span" sx={{ fontWeight: 600 }} aria-label="Credit note total">
              {formatPaise(totals.totalPaise)}
            </Typography>
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void raise()} disabled={busy}>
          Raise credit note
        </Button>
      </DialogActions>
    </Dialog>
  );
}
