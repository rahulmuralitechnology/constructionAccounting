import { useState } from 'react';
import { Link as RouterLink } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Link from '@mui/material/Link';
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
  retentionBalance,
  rupeesToPaise,
  todayInIndia,
  validatePayableRetentionRelease,
  type Bill,
} from '@ledgerworks/domain';
import { ApiError, deletePayableRetentionRelease, releaseBillRetention } from '../../api';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

/** Retention held on a posted contractor bill: held, released, balance, and the release action. */
export function RetentionPayableSection({
  companyId,
  bill,
  canRelease,
  onReleased,
}: {
  companyId: string;
  bill: Bill;
  canRelease: boolean;
  onReleased: (bill: Bill) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const held = bill.deductions?.retentionPaise ?? 0;
  const released = bill.retentionReleasedPaise ?? 0;
  const balance = retentionBalance(bill);
  const releases = bill.retentionReleases ?? [];

  async function handleConfirmDelete() {
    if (!deletingId) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await deletePayableRetentionRelease(companyId, bill.id, deletingId);
      setDeletingId(null);
      await onReleased(bill);
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : UNREACHABLE);
      setDeleteBusy(false);
    }
  }

  return (
    <Paper variant="outlined" component="section" aria-labelledby="retention-payable-title">
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ p: 2, justifyContent: 'space-between', alignItems: { sm: 'center' } }}
      >
        <Box>
          <Typography id="retention-payable-title" variant="h6" component="h2">
            Retention
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Held from the contractor until release.{' '}
            <Link component={RouterLink} to={`/c/${companyId}/retention-payable`}>
              Retention payable register
            </Link>
          </Typography>
        </Box>
        {canRelease && balance > 0 && (
          <Button variant="outlined" startIcon={<LockOpenIcon />} onClick={() => setOpen(true)}>
            Release retention
          </Button>
        )}
      </Stack>
      <Stack direction="row" spacing={4} sx={{ px: 2, pb: 2, justifyContent: 'flex-end' }}>
        {[
          { label: 'Retention held', value: held },
          { label: 'Retention released', value: released },
          { label: 'Retention balance', value: balance },
        ].map(({ label, value }) => (
          <Typography key={label}>
            {label}{' '}
            <Typography component="span" sx={{ fontWeight: 600 }} aria-label={label}>
              {formatPaise(value)}
            </Typography>
          </Typography>
        ))}
      </Stack>
      {releases.length > 0 && (
        <TableContainer>
          <Table aria-label="Retention releases" size="small">
            <TableHead>
              <TableRow>
                <TableCell>Date</TableCell>
                <TableCell>Voucher</TableCell>
                <TableCell>Notes</TableCell>
                <TableCell align="right">Amount</TableCell>
                {canRelease && <TableCell align="right">Actions</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {releases.map((release) => (
                <TableRow key={release.id}>
                  <TableCell>{formatIsoDate(release.releaseDate)}</TableCell>
                  <TableCell>
                    <Link
                      component={RouterLink}
                      to={`/c/${companyId}/vouchers/${release.voucher.id}`}
                    >
                      {release.voucher.number}
                    </Link>
                  </TableCell>
                  <TableCell>{release.notes}</TableCell>
                  <TableCell align="right">{formatPaise(release.amountPaise)}</TableCell>
                  {canRelease && (
                    <TableCell align="right">
                      <Tooltip title="Delete retention release">
                        <IconButton
                          size="small"
                          color="error"
                          aria-label={`Delete retention release ${release.voucher.number}`}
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
        <ReleaseDialog
          companyId={companyId}
          bill={bill}
          balance={balance}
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

function ReleaseDialog({
  companyId,
  bill,
  balance,
  onClose,
  onReleased,
}: {
  companyId: string;
  bill: Bill;
  balance: number;
  onClose: () => void;
  onReleased: (bill: Bill) => Promise<void>;
}) {
  const [releaseDate, setReleaseDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [amount, setAmount] = useState(String(balance / 100));
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function release() {
    const input = {
      releaseDate: releaseDate?.isValid() ? releaseDate.format('YYYY-MM-DD') : '',
      amountPaise: amount.trim() ? rupeesToPaise(amount) : Number.NaN,
      notes: notes.trim(),
    };
    const fieldErrors = validatePayableRetentionRelease(input, {
      invoiceDate: bill.invoiceDate,
      balancePaise: balance,
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      await onReleased(await releaseBillRetention(companyId, bill.id, input));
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
      onClose={onClose}
      aria-labelledby="release-retention-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="release-retention-title">Release retention</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            Moves retention from the retention payable ledger back to {bill.partyName}&apos;s
            payable so it can be paid. {formatPaise(balance)} is still held.
          </DialogContentText>
          <DatePicker
            label="Release date"
            value={releaseDate}
            onChange={setReleaseDate}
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
            slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
          />
          <TextField
            label="Notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            error={Boolean(errors.notes)}
            helperText={errors.notes}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void release()} disabled={busy}>
          Release
        </Button>
      </DialogActions>
    </Dialog>
  );
}
