import { useEffect, useState } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatIsoDate,
  formatPaise,
  paymentTotal,
  rupeesToPaise,
  todayInIndia,
  validatePaymentAdvanceAdjustment,
  type OpenBill,
  type Payment,
  type PaymentSummary,
} from '@ledgerworks/domain';
import { adjustPaymentAdvance, ApiError, listOpenBills } from '../../api';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';
const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');
const toPaise = (text: string) => (text.trim() ? rupeesToPaise(text) : 0);
const rupees = (paise: number) => (paise / 100).toFixed(2);

export function AdjustPaymentAdvanceDialog({
  companyId,
  payments,
  defaultBillId,
  onClose,
  onAdjusted,
}: {
  companyId: string;
  /** Payments with unadjusted advance balance; pass one when adjusting from a specific payment page. */
  payments: PaymentSummary[];
  /** Pre-fills an adjustment against this bill when opened from a bill's page. */
  defaultBillId?: string;
  onClose: () => void;
  onAdjusted: (payment: Payment) => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState(payments[0]?.id ?? '');
  const selected = payments.find((payment) => payment.id === selectedId) ?? payments[0]!;
  const availableAdvancePaise = selected.advanceRemainingPaise ?? 0;
  const [loadedBills, setLoadedBills] = useState<OpenBill[] | null>(null);
  const openBills = loadedBills ?? [];
  const loading = loadedBills === null;
  const [adjustmentDate, setAdjustmentDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [narration, setNarration] = useState('');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void listOpenBills(companyId, selected.partyId)
      .then((loaded) => {
        if (!active) return;
        setLoadedBills(loaded);
        if (defaultBillId) {
          const target = loaded.find((bill) => bill.billId === defaultBillId);
          if (target) {
            setAmounts({
              [target.billId]: rupees(Math.min(target.outstandingPaise, availableAdvancePaise)),
            });
          }
        }
      })
      .catch(() => {
        if (!active) return;
        setLoadedBills([]);
        setErrors({ form: UNREACHABLE });
      });
    return () => {
      active = false;
    };
  }, [companyId, selected.partyId, availableAdvancePaise, defaultBillId]);

  const allocations = openBills.map((bill) => ({
    billId: bill.billId,
    amountPaise: toPaise(amounts[bill.billId] ?? ''),
  }));
  const positiveAllocations = allocations.filter(
    (allocation) => Number.isSafeInteger(allocation.amountPaise) && allocation.amountPaise > 0,
  );
  const adjustingNow = paymentTotal(positiveAllocations);
  const remainingAdvance = Math.max(0, availableAdvancePaise - adjustingNow);

  async function submit() {
    const input = {
      adjustmentDate: toIso(adjustmentDate),
      narration: narration.trim(),
      allocations,
    };
    const fieldErrors = validatePaymentAdvanceAdjustment(
      input,
      availableAdvancePaise,
      openBills,
    );
    if (Object.keys(fieldErrors).length > 0) {
      setErrors({
        ...fieldErrors,
        form:
          fieldErrors.allocations ??
          fieldErrors.adjustmentDate ??
          'Check the highlighted fields.',
      });
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      const updated = await adjustPaymentAdvance(companyId, selected.id, input);
      await onAdjusted(updated);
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
    <Dialog open onClose={onClose} aria-labelledby="adjust-advance-title" fullWidth maxWidth="md">
      <DialogTitle id="adjust-advance-title">
        {payments.length === 1
          ? `Adjust advance from ${selected.voucher.number}`
          : 'Adjust supplier advance'}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          {payments.length > 1 && (
            <TextField
              select
              label="Unadjusted advance payment"
              value={selected.id}
              onChange={(event) => {
                setSelectedId(event.target.value);
                setLoadedBills(null);
                setAmounts({});
                setErrors({});
              }}
            >
              {payments.map((payment) => (
                <MenuItem key={payment.id} value={payment.id}>
                  {payment.voucher.number} · {formatIsoDate(payment.paymentDate)} (
                  {formatPaise(payment.advanceRemainingPaise ?? 0)} advance remaining)
                </MenuItem>
              ))}
            </TextField>
          )}
          <DialogContentText>
            {formatPaise(availableAdvancePaise)} advance remains unadjusted on payment{' '}
            {selected.voucher.number} for {selected.partyName}. Adjusting posts a journal entry
            reducing the bill payable against the supplier&apos;s advance balance.
          </DialogContentText>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <DatePicker
              label="Adjustment date"
              value={adjustmentDate}
              onChange={setAdjustmentDate}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  size: 'small',
                  required: true,
                  error: Boolean(errors.adjustmentDate),
                  helperText: errors.adjustmentDate,
                },
              }}
            />
            <TextField
              label="Narration"
              size="small"
              value={narration}
              onChange={(event) => setNarration(event.target.value)}
              error={Boolean(errors.narration)}
              helperText={errors.narration ?? 'Optional note for the adjustment journal'}
              sx={{ flexGrow: 1 }}
            />
          </Stack>
          <TableContainer>
            <Table aria-label="Adjust advance to bills" size="small" sx={{ minWidth: 560 }}>
              <TableHead>
                <TableRow>
                  <TableCell>Invoice no.</TableCell>
                  <TableCell>Due date</TableCell>
                  <TableCell align="right">Outstanding</TableCell>
                  <TableCell align="right" sx={{ width: 210 }}>
                    Adjust now (₹)
                  </TableCell>
                  <TableCell aria-label="Actions" />
                </TableRow>
              </TableHead>
              <TableBody>
                {openBills.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5}>
                      <Typography color="text.secondary">
                        {loading
                          ? 'Loading bills…'
                          : 'This supplier has no unpaid posted bills.'}
                      </Typography>
                    </TableCell>
                  </TableRow>
                )}
                {openBills.map((bill, index) => {
                  const error = errors[`allocations.${index}.amountPaise`];
                  const otherAdjusted = allocations.reduce(
                    (sum, item) =>
                      item.billId !== bill.billId &&
                      Number.isSafeInteger(item.amountPaise) &&
                      item.amountPaise > 0
                        ? sum + item.amountPaise
                        : sum,
                    0,
                  );
                  const maxAvailable = Math.max(
                    0,
                    Math.min(bill.outstandingPaise, availableAdvancePaise - otherAdjusted),
                  );
                  return (
                    <TableRow key={bill.billId}>
                      <TableCell>{bill.supplierInvoiceNumber}</TableCell>
                      <TableCell>{formatIsoDate(bill.dueDate)}</TableCell>
                      <TableCell align="right">{formatPaise(bill.outstandingPaise)}</TableCell>
                      <TableCell align="right">
                        <TextField
                          label={`Adjust against ${bill.supplierInvoiceNumber}`}
                          size="small"
                          value={amounts[bill.billId] ?? ''}
                          onChange={(event) =>
                            setAmounts((current) => ({
                              ...current,
                              [bill.billId]: event.target.value,
                            }))
                          }
                          error={Boolean(error)}
                          helperText={error}
                          slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                        />
                      </TableCell>
                      <TableCell>
                        <Button
                          size="small"
                          disabled={maxAvailable <= 0}
                          aria-label={`Adjust ${bill.supplierInvoiceNumber} max`}
                          onClick={() =>
                            setAmounts((current) => ({
                              ...current,
                              [bill.billId]: rupees(maxAvailable),
                            }))
                          }
                        >
                          Adjust max
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={3} align="right">
                    Adjusting now
                  </TableCell>
                  <TableCell align="right" aria-label="Adjusting now">
                    {formatPaise(adjustingNow)}
                  </TableCell>
                  <TableCell />
                </TableRow>
                <TableRow>
                  <TableCell colSpan={3} align="right">
                    Remaining advance
                  </TableCell>
                  <TableCell align="right" aria-label="Remaining advance">
                    {formatPaise(remainingAdvance)}
                  </TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
          </TableContainer>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="contained"
          onClick={() => void submit()}
          disabled={busy || openBills.length === 0}
        >
          Save adjustment
        </Button>
      </DialogActions>
    </Dialog>
  );
}
