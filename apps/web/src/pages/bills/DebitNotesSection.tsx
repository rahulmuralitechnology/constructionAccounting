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
  billOutstanding,
  debitNoteTotals,
  formatIsoDate,
  formatPaise,
  GST_RATES,
  rupeesToPaise,
  todayInIndia,
  validateDebitNote,
  type Bill,
  type DebitNoteInput,
  type Ledger,
} from '@ledgerworks/domain';
import { ApiError, raiseDebitNote } from '../../api';

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

/** Debit notes raised against a posted bill, and the dialog to raise another. */
export function DebitNotesSection({
  companyId,
  bill,
  ledgers,
  canRaise,
  onRaised,
}: {
  companyId: string;
  bill: Bill;
  ledgers: Ledger[];
  canRaise: boolean;
  onRaised: (bill: Bill) => Promise<void>;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const outstanding = billOutstanding(bill);

  return (
    <Paper variant="outlined" component="section" aria-labelledby="debit-notes-title">
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ p: 3, justifyContent: 'space-between', alignItems: { sm: 'center' } }}
      >
        <Box>
          <Typography id="debit-notes-title" variant="h6" component="h2">
            Debit notes
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Returns, short supplies and other amounts the supplier is debited for reduce what is
            payable on this bill.
          </Typography>
        </Box>
        {canRaise && outstanding > 0 && (
          <Button
            variant="outlined"
            startIcon={<AssignmentReturnIcon />}
            onClick={() => setOpen(true)}
          >
            Raise debit note
          </Button>
        )}
      </Stack>
      {bill.debitNotes.length > 0 && (
        <TableContainer>
          <Table aria-label="Bill debit notes">
            <TableHead>
              <TableRow>
                <TableCell>Date</TableCell>
                <TableCell>Voucher</TableCell>
                <TableCell>Reason</TableCell>
                <TableCell>Credited to</TableCell>
                <TableCell align="right">Amount</TableCell>
                <TableCell align="right">GST</TableCell>
                <TableCell align="right">Total</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {bill.debitNotes.map((note) => (
                <TableRow
                  key={note.id}
                  hover
                  onClick={() => navigate(`/c/${companyId}/vouchers/${note.voucher.id}`)}
                  sx={{ cursor: 'pointer' }}
                >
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
        <RaiseDebitNoteDialog
          companyId={companyId}
          bill={bill}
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

function RaiseDebitNoteDialog({
  companyId,
  bill,
  ledgers,
  outstandingPaise,
  onClose,
  onRaised,
}: {
  companyId: string;
  bill: Bill;
  ledgers: Ledger[];
  outstandingPaise: number;
  onClose: () => void;
  onRaised: (bill: Bill) => Promise<void>;
}) {
  const creditable = ledgers.filter((ledger) => ledger.nature !== 'liability');
  const assets = ledgers.filter((ledger) => ledger.nature === 'asset');
  const [noteDate, setNoteDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [reason, setReason] = useState('');
  const [returnLedger, setReturnLedger] = useState<Ledger | null>(
    ledgers.find((ledger) => ledger.id === bill.lines[0]?.ledgerId) ?? null,
  );
  const [amount, setAmount] = useState('');
  const [taxRate, setTaxRate] = useState<number>(bill.lines[0]?.taxRate ?? 0);
  const [taxLedger, setTaxLedger] = useState<Ledger | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const amountPaise = amount.trim() ? rupeesToPaise(amount) : Number.NaN;
  const totals = debitNoteTotals(Number.isSafeInteger(amountPaise) ? amountPaise : 0, taxRate);
  const input: DebitNoteInput = {
    noteDate: noteDate?.isValid() ? noteDate.format('YYYY-MM-DD') : '',
    reason: reason.trim(),
    returnLedgerId: returnLedger?.id ?? '',
    amountPaise,
    taxRate,
    taxLedgerId: totals.taxPaise > 0 ? (taxLedger?.id ?? null) : null,
  };

  async function raise() {
    const fieldErrors = validateDebitNote(input, {
      invoiceDate: bill.invoiceDate,
      outstandingPaise,
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      await onRaised(await raiseDebitNote(companyId, bill.id, input));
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
    <Dialog open onClose={onClose} aria-labelledby="debit-note-title" fullWidth maxWidth="sm">
      <DialogTitle id="debit-note-title">
        Debit note against bill {bill.supplierInvoiceNumber}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <Typography variant="body2" color="text.secondary">
            {formatPaise(outstandingPaise)} is outstanding on this bill.
          </Typography>
          <DatePicker
            label="Debit note date"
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
            helperText={errors.reason ?? 'For example, 20 damaged bags returned.'}
          />
          <Autocomplete
            options={creditable}
            value={returnLedger}
            onChange={(_, next) => setReturnLedger(next)}
            getOptionLabel={(ledger) => ledger.name}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Credit to ledger"
                required
                error={Boolean(errors.returnLedgerId)}
                helperText={errors.returnLedgerId ?? 'Purchase returns, or the ledger the bill hit'}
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
              options={assets}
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
                  helperText={
                    errors.taxLedgerId ?? `${formatPaise(totals.taxPaise)} of GST reversed`
                  }
                />
              )}
            />
          )}
          <Typography>
            Debit note total{' '}
            <Typography component="span" sx={{ fontWeight: 600 }} aria-label="Debit note total">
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
          Raise debit note
        </Button>
      </DialogActions>
    </Dialog>
  );
}
