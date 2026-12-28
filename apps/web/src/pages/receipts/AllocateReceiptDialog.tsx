import { useEffect, useState } from 'react';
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
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import {
  formatIsoDate,
  formatPaise,
  receiptAllocatedTotal,
  rupeesToPaise,
  validateReceiptAllocation,
  type OpenInvoice,
  type Receipt,
  type ReceiptSummary,
} from '@ledgerworks/domain';
import { allocateReceipt, ApiError, listOpenInvoices } from '../../api';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';
const toPaise = (text: string) => (text.trim() ? rupeesToPaise(text) : 0);
const rupees = (paise: number) => (paise / 100).toFixed(2);

export function AllocateReceiptDialog({
  companyId,
  receipts,
  defaultInvoiceId,
  onClose,
  onAllocated,
}: {
  companyId: string;
  /** Unallocated receipts to choose from; pass one when allocating from a specific receipt page. */
  receipts: ReceiptSummary[];
  /** Pre-fills an allocation against this invoice when opened from an invoice page. */
  defaultInvoiceId?: string;
  onClose: () => void;
  onAllocated: (receipt: Receipt) => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState(receipts[0]?.id ?? '');
  const selected = receipts.find((receipt) => receipt.id === selectedId) ?? receipts[0]!;
  const [loadedInvoices, setLoadedInvoices] = useState<OpenInvoice[] | null>(null);
  const openInvoices = loadedInvoices ?? [];
  const loading = loadedInvoices === null;
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void listOpenInvoices(companyId, selected.partyId)
      .then((loaded) => {
        if (!active) return;
        setLoadedInvoices(loaded);
        if (defaultInvoiceId) {
          const target = loaded.find((invoice) => invoice.invoiceId === defaultInvoiceId);
          if (target) {
            setAmounts({
              [target.invoiceId]: rupees(
                Math.min(target.outstandingPaise, selected.unallocatedPaise),
              ),
            });
          }
        }
      })
      .catch(() => {
        if (!active) return;
        setLoadedInvoices([]);
        setErrors({ form: UNREACHABLE });
      });
    return () => {
      active = false;
    };
  }, [companyId, selected.partyId, selected.unallocatedPaise, defaultInvoiceId]);

  const allocations = openInvoices.map((invoice) => ({
    invoiceId: invoice.invoiceId,
    amountPaise: toPaise(amounts[invoice.invoiceId] ?? ''),
  }));
  const allocatingNow = receiptAllocatedTotal(allocations);
  const remainingUnallocated = Math.max(0, selected.unallocatedPaise - allocatingNow);

  async function submit() {
    const fieldErrors = validateReceiptAllocation(
      allocations,
      selected.unallocatedPaise,
      openInvoices,
    );
    if (Object.keys(fieldErrors).length > 0) {
      setErrors({
        ...fieldErrors,
        form: fieldErrors.allocations ?? 'Check the highlighted fields.',
      });
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      const updated = await allocateReceipt(companyId, selected.id, allocations);
      await onAllocated(updated);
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
    <Dialog open onClose={onClose} aria-labelledby="allocate-receipt-title" fullWidth maxWidth="md">
      <DialogTitle id="allocate-receipt-title">
        {receipts.length === 1
          ? `Allocate receipt ${selected.voucher.number}`
          : 'Allocate unallocated receipt'}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          {receipts.length > 1 && (
            <TextField
              select
              label="Unallocated receipt"
              value={selected.id}
              onChange={(event) => {
                setSelectedId(event.target.value);
                setLoadedInvoices(null);
                setAmounts({});
                setErrors({});
              }}
            >
              {receipts.map((receipt) => (
                <MenuItem key={receipt.id} value={receipt.id}>
                  {receipt.voucher.number} · {formatIsoDate(receipt.receiptDate)} (
                  {formatPaise(receipt.unallocatedPaise)} unallocated)
                </MenuItem>
              ))}
            </TextField>
          )}
          <DialogContentText>
            {formatPaise(selected.unallocatedPaise)} is unallocated on receipt{' '}
            {selected.voucher.number} for {selected.partyName}. Allocating updates invoice balances
            without posting a duplicate receipt voucher.
          </DialogContentText>
          <TableContainer>
            <Table aria-label="Allocate to invoices" size="small" sx={{ minWidth: 560 }}>
              <TableHead>
                <TableRow>
                  <TableCell>Invoice no.</TableCell>
                  <TableCell>Due date</TableCell>
                  <TableCell align="right">Outstanding</TableCell>
                  <TableCell align="right" sx={{ width: 210 }}>
                    Allocate now (₹)
                  </TableCell>
                  <TableCell aria-label="Actions" />
                </TableRow>
              </TableHead>
              <TableBody>
                {openInvoices.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5}>
                      <Typography color="text.secondary">
                        {loading
                          ? 'Loading invoices…'
                          : 'This customer has no unpaid posted invoices.'}
                      </Typography>
                    </TableCell>
                  </TableRow>
                )}
                {openInvoices.map((invoice, index) => {
                  const error = errors[`allocations.${index}.amountPaise`];
                  const otherAllocated = allocations.reduce(
                    (sum, item) =>
                      item.invoiceId !== invoice.invoiceId &&
                      Number.isSafeInteger(item.amountPaise) &&
                      item.amountPaise > 0
                        ? sum + item.amountPaise
                        : sum,
                    0,
                  );
                  const maxAvailable = Math.max(
                    0,
                    Math.min(invoice.outstandingPaise, selected.unallocatedPaise - otherAllocated),
                  );
                  return (
                    <TableRow key={invoice.invoiceId}>
                      <TableCell>{invoice.invoiceNumber}</TableCell>
                      <TableCell>{formatIsoDate(invoice.dueDate)}</TableCell>
                      <TableCell align="right">{formatPaise(invoice.outstandingPaise)}</TableCell>
                      <TableCell align="right">
                        <TextField
                          label={`Allocate to ${invoice.invoiceNumber}`}
                          size="small"
                          value={amounts[invoice.invoiceId] ?? ''}
                          onChange={(event) =>
                            setAmounts((current) => ({
                              ...current,
                              [invoice.invoiceId]: event.target.value,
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
                          aria-label={`Allocate ${invoice.invoiceNumber} in full`}
                          onClick={() =>
                            setAmounts((current) => ({
                              ...current,
                              [invoice.invoiceId]: rupees(maxAvailable),
                            }))
                          }
                        >
                          Allocate max
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={3} align="right">
                    Allocating now
                  </TableCell>
                  <TableCell align="right" aria-label="Allocating now">
                    {formatPaise(allocatingNow)}
                  </TableCell>
                  <TableCell />
                </TableRow>
                <TableRow>
                  <TableCell colSpan={3} align="right">
                    Remaining unallocated
                  </TableCell>
                  <TableCell align="right" aria-label="Remaining unallocated">
                    {formatPaise(remainingUnallocated)}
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
          disabled={busy || openInvoices.length === 0}
        >
          Save allocation
        </Button>
      </DialogActions>
    </Dialog>
  );
}
