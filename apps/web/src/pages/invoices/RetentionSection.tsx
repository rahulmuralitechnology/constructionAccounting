import { useState } from 'react';
import { useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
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
import LockOpenIcon from '@mui/icons-material/LockOpen';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatIsoDate,
  formatPaise,
  formatRetentionRate,
  invoiceRetentionHeld,
  rupeesToPaise,
  todayInIndia,
  validateRetentionRelease,
  type Invoice,
  type RetentionReleaseInput,
} from '@ledgerworks/domain';
import { ApiError, deleteRetentionRelease, releaseInvoiceRetention } from '../../api';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <Box>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h6" component="p" aria-label={label}>
        {value}
      </Typography>
    </Box>
  );
}

function retentionStatus(
  invoice: Invoice,
  retentionHeld: number,
  today: string,
): { label: string; color: 'default' | 'warning' | 'success' } {
  if (invoice.status !== 'posted') return { label: 'Pending posting', color: 'default' };
  if (retentionHeld <= 0) return { label: 'Released', color: 'success' };
  if (invoice.retentionReleaseDate && today >= invoice.retentionReleaseDate) {
    return { label: 'Due for release', color: 'warning' };
  }
  return { label: 'Held', color: 'default' };
}

/** Retention holdback on a client invoice, its scheduled release date, and release documents. */
export function RetentionSection({
  companyId,
  invoice,
  canRelease,
  onReleased,
}: {
  companyId: string;
  invoice: Invoice;
  canRelease: boolean;
  onReleased: (invoice: Invoice) => Promise<void>;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const retentionHeld = invoiceRetentionHeld(invoice);

  async function handleConfirmDelete() {
    if (!deletingId) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await deleteRetentionRelease(companyId, invoice.id, deletingId);
      setDeletingId(null);
      await onReleased(invoice);
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : UNREACHABLE);
      setDeleteBusy(false);
    }
  }
  const today = todayInIndia();
  const status = retentionStatus(invoice, retentionHeld, today);
  const releaseDateLabel = invoice.retentionReleaseDate
    ? formatIsoDate(invoice.retentionReleaseDate)
    : 'Not scheduled';
  const ledgerName = invoice.retentionLedgerName ?? 'retention receivable';

  return (
    <Paper variant="outlined" component="section" aria-labelledby="retention-title">
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ p: 3, justifyContent: 'space-between', alignItems: { sm: 'center' } }}
      >
        <Box>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <Typography id="retention-title" variant="h6" component="h2">
              Retention
            </Typography>
            <Chip
              aria-label="Retention status"
              size="small"
              variant="outlined"
              color={status.color}
              label={status.label}
            />
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {invoice.status !== 'posted'
              ? `${formatRetentionRate(invoice.retentionRateBp)} (${formatPaise(invoice.retentionPaise)}) will be held separately until ${releaseDateLabel} when this invoice is posted.`
              : retentionHeld > 0
                ? `Held separately in ${ledgerName} until ${releaseDateLabel}; excluded from current receivable until released.`
                : `All retention held in ${ledgerName} has been released into customer receivable.`}
          </Typography>
          <Stack direction="row" spacing={4} sx={{ mt: 1.5, flexWrap: 'wrap' }}>
            <Figure label="Retention rate" value={formatRetentionRate(invoice.retentionRateBp)} />
            <Figure label="Scheduled release date" value={releaseDateLabel} />
            <Figure label="Retention held" value={formatPaise(retentionHeld)} />
            {invoice.status === 'posted' && (
              <Figure
                label="Retention released"
                value={formatPaise(invoice.retentionReleasedPaise)}
              />
            )}
          </Stack>
        </Box>
        {invoice.status === 'posted' && canRelease && retentionHeld > 0 && (
          <Button variant="contained" startIcon={<LockOpenIcon />} onClick={() => setOpen(true)}>
            Release retention
          </Button>
        )}
      </Stack>
      {invoice.retentionReleases.length > 0 && (
        <TableContainer>
          <Table aria-label="Retention releases">
            <TableHead>
              <TableRow>
                <TableCell>Release document</TableCell>
                <TableCell>Release date</TableCell>
                <TableCell>Voucher</TableCell>
                <TableCell>Notes</TableCell>
                <TableCell align="right">Amount</TableCell>
                {canRelease && <TableCell align="right">Actions</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {invoice.retentionReleases.map((release) => (
                <TableRow
                  key={release.id}
                  hover
                  onClick={() => navigate(`/c/${companyId}/retention-releases/${release.id}`)}
                  sx={{ cursor: 'pointer' }}
                >
                  <TableCell>{release.releaseNumber}</TableCell>
                  <TableCell>{formatIsoDate(release.releaseDate)}</TableCell>
                  <TableCell>{release.voucher.number}</TableCell>
                  <TableCell>{release.notes || '—'}</TableCell>
                  <TableCell align="right">{formatPaise(release.amountPaise)}</TableCell>
                  {canRelease && (
                    <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                      <Tooltip title="Delete retention release">
                        <IconButton
                          size="small"
                          color="error"
                          aria-label={`Delete retention release ${release.releaseNumber}`}
                          onClick={() => {
                            setDeleteError(null);
                            setDeletingId(release.id);
                          }}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {deletingId && (
        <Dialog open onClose={() => !deleteBusy && setDeletingId(null)}>
          <DialogTitle>Delete retention release?</DialogTitle>
          <DialogContent>
            <Stack spacing={2}>
              {deleteError && <Alert severity="error">{deleteError}</Alert>}
              <DialogContentText>
                Permanently delete this retention release and its posted voucher?
              </DialogContentText>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDeletingId(null)} disabled={deleteBusy}>
              Cancel
            </Button>
            <Button
              color="error"
              variant="contained"
              disabled={deleteBusy}
              onClick={() => void handleConfirmDelete()}
            >
              {deleteBusy ? 'Deleting…' : 'Delete'}
            </Button>
          </DialogActions>
        </Dialog>
      )}
      {open && (
        <ReleaseRetentionDialog
          companyId={companyId}
          invoice={invoice}
          retentionHeldPaise={retentionHeld}
          onClose={() => setOpen(false)}
          onReleased={async (updated) => {
            setOpen(false);
            await onReleased(updated);
          }}
        />
      )}
    </Paper>
  );
}

function ReleaseRetentionDialog({
  companyId,
  invoice,
  retentionHeldPaise,
  onClose,
  onReleased,
}: {
  companyId: string;
  invoice: Invoice;
  retentionHeldPaise: number;
  onClose: () => void;
  onReleased: (invoice: Invoice) => Promise<void>;
}) {
  const [releaseDate, setReleaseDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [amount, setAmount] = useState((retentionHeldPaise / 100).toFixed(2));
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const amountPaise = amount.trim() ? rupeesToPaise(amount) : Number.NaN;
  const input: RetentionReleaseInput = {
    releaseDate: releaseDate?.isValid() ? releaseDate.format('YYYY-MM-DD') : '',
    amountPaise,
    notes: notes.trim(),
  };

  async function release() {
    const fieldErrors = validateRetentionRelease(input, {
      retentionReleaseDate: invoice.retentionReleaseDate,
      retentionHeldPaise,
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      await onReleased(await releaseInvoiceRetention(companyId, invoice.id, input));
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
    <Dialog
      open
      onClose={onClose}
      aria-labelledby="release-retention-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="release-retention-title">
        Release retention on invoice {invoice.invoiceNumber}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <Typography variant="body2" color="text.secondary">
            {formatPaise(retentionHeldPaise)} is held in{' '}
            {invoice.retentionLedgerName ?? 'retention receivable'}, scheduled for release on{' '}
            {invoice.retentionReleaseDate
              ? formatIsoDate(invoice.retentionReleaseDate)
              : 'the release date'}
            . Releasing creates a retention release document and moves the amount into customer
            receivable.
          </Typography>
          <DatePicker
            label="Release date"
            value={releaseDate}
            onChange={setReleaseDate}
            format="DD/MM/YYYY"
            slotProps={{
              textField: {
                required: true,
                error: Boolean(errors.releaseDate),
                helperText: errors.releaseDate,
              },
            }}
          />
          <TextField
            label="Amount to release (₹)"
            required
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            error={Boolean(errors.amountPaise)}
            helperText={errors.amountPaise}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
          <TextField
            label="Certificate or release notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            error={Boolean(errors.notes)}
            helperText={errors.notes ?? 'For example, defect-liability completion certificate ref.'}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void release()} disabled={busy}>
          Release retention
        </Button>
      </DialogActions>
    </Dialog>
  );
}
