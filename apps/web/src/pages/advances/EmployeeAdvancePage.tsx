import { useState, type ReactNode } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
} from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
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
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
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
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/Edit';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import KeyboardReturnIcon from '@mui/icons-material/KeyboardReturn';
import {
  ADVANCE_STATUS_LABELS,
  advanceEmployeeLabel,
  can,
  formatIsoDate,
  formatPaise,
  PAYMENT_MODES,
  paymentModeLabel,
  paymentReferenceLabel,
  rupeesToPaise,
  todayInIndia,
  validateAdvanceReturn,
  type AdvanceReturnInput,
  type AuditEntry,
  type CompanySummary,
  type EmployeeAdvance,
  type Ledger,
  type PaymentMode,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  deleteAdvanceReturn,
  deleteAdvanceSettlement,
  deleteEmployeeAdvance,
  recordEmployeeAdvanceReturn,
  updateEmployeeAdvance,
} from '../../api';
import { ensureDefaultLedgers } from '../../api';
import { isCashOrBankLedger, resolveCashOrBankLedger } from '../../components/defaultLedgers';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import {
  ADVANCE_LIFECYCLE_STEPS,
  DocumentFlowStepper,
  type LinkedDocLink,
} from '../../components/DocumentFlowStepper';
import { PageBreadcrumbs } from '../../components/PageBreadcrumbs';
import { advanceStatusChipProps } from './advanceStatusChip';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface EmployeeAdvanceData {
  company: CompanySummary;
  advance: EmployeeAdvance;
  history: AuditEntry[];
  /** Asset ledgers available when recording an advance return; empty unless user may post. */
  assetLedgers: Ledger[];
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Grid size={{ xs: 12, sm: 6, md: 4 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography component="div" aria-label={label}>
        {children}
      </Typography>
    </Grid>
  );
}

function BalanceCard({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ flex: 1 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h5" component="p" aria-label={label}>
        {value}
      </Typography>
    </Box>
  );
}

export function EmployeeAdvancePage() {
  const { company, advance, history, assetLedgers } = useLoaderData() as EmployeeAdvanceData;
  const { syncStatus, isOfflinePostingBlocked } = useOfflineRestrictions();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const location = useLocation();
  const [recordingReturn, setRecordingReturn] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editDate, setEditDate] = useState<Dayjs | null>(null);
  const [editPurpose, setEditPurpose] = useState(advance.purpose);
  const [editAmount, setEditAmount] = useState((advance.amountPaise / 100).toFixed(2));
  const [editMode, setEditMode] = useState<PaymentMode>(advance.mode);
  const [editRef, setEditRef] = useState(advance.reference);
  const [editPaidFrom, setEditPaidFrom] = useState(advance.paidFromLedgerId);
  const [editNarration, setEditNarration] = useState(advance.narration);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  function openEditDialog() {
    setEditDate(dayjs(advance.advanceDate));
    setEditPurpose(advance.purpose);
    setEditAmount((advance.amountPaise / 100).toFixed(2));
    setEditMode(advance.mode);
    setEditRef(advance.reference);
    setEditPaidFrom(advance.paidFromLedgerId);
    setEditNarration(advance.narration);
    setEditError(null);
    setEditing(true);
  }

  async function handleSaveEdit() {
    const nextDate = editDate?.isValid() ? editDate.format('YYYY-MM-DD') : '';
    const nextAmount = rupeesToPaise(editAmount);
    if (!nextDate || !Number.isSafeInteger(nextAmount) || nextAmount <= 0) {
      setEditError('Enter a valid date and positive amount.');
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      await updateEmployeeAdvance(company.id, advance.id, {
        advanceDate: nextDate,
        purpose: editPurpose.trim(),
        amountPaise: nextAmount,
        mode: editMode,
        reference: editRef.trim(),
        paidFromLedgerId: editPaidFrom,
        narration: editNarration.trim(),
      });
      setEditing(false);
      await revalidator.revalidate();
      setNotice('Employee advance updated.');
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : 'Could not update advance.');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteSettlement(settlementId: string) {
    setDeleteError(null);
    try {
      await deleteAdvanceSettlement(company.id, advance.id, settlementId);
      await revalidator.revalidate();
      setNotice('Advance settlement deleted.');
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'Could not delete settlement.');
    }
  }

  async function handleDeleteReturn(returnId: string) {
    setDeleteError(null);
    try {
      await deleteAdvanceReturn(company.id, advance.id, returnId);
      await revalidator.revalidate();
      setNotice('Advance return deleted.');
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'Could not delete return.');
    }
  }

  async function handleConfirmDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteEmployeeAdvance(company.id, advance.id);
      navigate(`/c/${company.id}/employee-advances`, { replace: true });
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'Could not delete this advance.');
      setDeleting(false);
      setConfirmDeleteOpen(false);
    }
  }
  const [notice, setNotice] = useState<string | null>(
    (location.state as { notice?: string } | null)?.notice ?? null,
  );

  const settlements = advance.settlements ?? [];
  const returns = advance.returns ?? [];

  const advanceSettled = advance.outstandingPaise <= 0;
  const advanceLinkedDocs: LinkedDocLink[] = [
    {
      label: `Voucher ${advance.voucher.number}`,
      to: `/c/${company.id}/vouchers/${advance.voucher.id}`,
    },
    ...settlements.map((item) => ({
      label: `Claim ${item.claimNumber}`,
      to: `/c/${company.id}/claims/${item.claimId}`,
    })),
  ];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <PageBreadcrumbs
            items={[
              { label: 'Overview', to: `/c/${company.id}` },
              { label: 'Expenses', to: `/c/${company.id}/expenses` },
              { label: 'Advances', to: `/c/${company.id}/employee-advances` },
              { label: `Advance ${advance.advanceNumber}` },
            ]}
          />
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(`/c/${company.id}/employee-advances`)}
            sx={{ mb: 1 }}
          >
            All employee advances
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
                  Advance {advance.advanceNumber}
                </Typography>
                <Chip
                  aria-label="Advance status"
                  {...advanceStatusChipProps(advance.status)}
                  label={ADVANCE_STATUS_LABELS[advance.status]}
                />
              </Stack>
              <PageHelpLine />
            </Box>

            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              {advance.outstandingPaise > 0 && can(company.role, 'accounting', 'post') && (
                <Button
                  variant="contained"
                  startIcon={<KeyboardReturnIcon />}
                  disabled={Boolean(syncStatus?.offline) || isOfflinePostingBlocked}
                  onClick={() => setRecordingReturn(true)}
                >
                  Record return
                </Button>
              )}
              {can(company.role, 'accounting', 'edit') && (
                <Button
                  variant="outlined"
                  startIcon={<EditIcon />}
                  disabled={deleting || Boolean(syncStatus?.offline) || isOfflinePostingBlocked}
                  onClick={openEditDialog}
                >
                  Edit
                </Button>
              )}
              {advance.settledPaise === 0 &&
                advance.returns.length === 0 &&
                can(company.role, 'accounting', 'edit') && (
                  <Button
                    variant="outlined"
                    color="error"
                    startIcon={<DeleteOutlineIcon />}
                    disabled={deleting || Boolean(syncStatus?.offline) || isOfflinePostingBlocked}
                    onClick={() => setConfirmDeleteOpen(true)}
                  >
                    Delete
                  </Button>
                )}
            </Stack>
          </Stack>
        </Box>

        {deleteError && <Alert severity="error">{deleteError}</Alert>}
        <DocumentFlowStepper
          steps={ADVANCE_LIFECYCLE_STEPS}
          activeStep={advanceSettled ? 2 : 1}
          statusSummary={
            advanceSettled
              ? 'Confirmed (Posted to accounts) and completely settled / returned.'
              : `Confirmed (Posted to accounts). ${formatPaise(advance.outstandingPaise)} open balance remaining.`
          }
          linkedDocs={advanceLinkedDocs}
        />

        {advance.outstandingPaise > 0 && settlements.length > 0 && (
          <Alert severity="info" aria-label="Balance to return notice">
            {formatPaise(advance.outstandingPaise)} to return from {advanceEmployeeLabel(advance)}{' '}
            after applying linked TA/DA{' '}
            {settlements.length === 1 ? `claim ${settlements[0]!.claimNumber}` : 'claims'}.
          </Alert>
        )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
            <BalanceCard label="Issued amount" value={formatPaise(advance.amountPaise)} />
            <BalanceCard label="Settled amount" value={formatPaise(advance.settledPaise)} />
            <BalanceCard
              label="Outstanding advance"
              value={formatPaise(advance.outstandingPaise)}
            />
          </Stack>
        </Paper>

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={2.5}>
            <Detail label="Employee">
              <Link component={RouterLink} to={`/c/${company.id}/parties/${advance.employeeId}`}>
                {advanceEmployeeLabel(advance)}
              </Link>
            </Detail>
            <Detail label="Advance date">{formatIsoDate(advance.advanceDate)}</Detail>
            <Detail label="Purpose">{advance.purpose}</Detail>
            <Detail label="Payment mode">{paymentModeLabel(advance.mode)}</Detail>
            {advance.reference && (
              <Detail label={paymentReferenceLabel(advance.mode)}>{advance.reference}</Detail>
            )}
            <Detail label="Paid from">{advance.paidFromLedgerName}</Detail>
            <Detail label="Employee advance ledger">{advance.advanceLedgerName}</Detail>
            <Detail label="Voucher">
              <Link component={RouterLink} to={`/c/${company.id}/vouchers/${advance.voucher.id}`}>
                {advance.voucher.number}
              </Link>
            </Detail>
            {advance.departmentName && <Detail label="Department">{advance.departmentName}</Detail>}
            {advance.projectName && <Detail label="Project">{advance.projectName}</Detail>}
            {advance.siteName && <Detail label="Site">{advance.siteName}</Detail>}
            {advance.narration && <Detail label="Narration">{advance.narration}</Detail>}
          </Grid>
        </Paper>

        {settlements.length > 0 && (
          <Paper variant="outlined" component="section" aria-label="Linked claim settlements">
            <Box sx={{ p: 2, pb: 1 }}>
              <Typography variant="h6" component="h2">
                Linked claim settlements
              </Typography>
            </Box>
            <TableContainer>
              <Table aria-label="Linked claim settlements table">
                <TableHead>
                  <TableRow>
                    <TableCell>Claim</TableCell>
                    <TableCell>Purpose</TableCell>
                    <TableCell align="right">Claim expenses</TableCell>
                    <TableCell align="right">Applied from advance</TableCell>
                    <TableCell align="right">Amount to return</TableCell>
                    <TableCell align="right">Reimbursement payable</TableCell>
                    <TableCell>Voucher</TableCell>
                    {can(company.role, 'accounting', 'edit') && (
                      <TableCell align="right">Actions</TableCell>
                    )}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {settlements.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <Link component={RouterLink} to={`/c/${company.id}/claims/${item.claimId}`}>
                          {item.claimNumber}
                        </Link>
                      </TableCell>
                      <TableCell>{item.claimPurpose}</TableCell>
                      <TableCell align="right">{formatPaise(item.claimTotalPaise)}</TableCell>
                      <TableCell align="right">{formatPaise(item.appliedPaise)}</TableCell>
                      <TableCell align="right">{formatPaise(item.returnDuePaise)}</TableCell>
                      <TableCell align="right">
                        {formatPaise(item.reimbursementPayablePaise)}
                      </TableCell>
                      <TableCell>
                        <Link
                          component={RouterLink}
                          to={`/c/${company.id}/vouchers/${item.voucher.id}`}
                        >
                          {item.voucher.number}
                        </Link>
                      </TableCell>
                      {can(company.role, 'accounting', 'edit') && (
                        <TableCell align="right">
                          <Tooltip title="Delete settlement">
                            <IconButton
                              size="small"
                              color="error"
                              aria-label={`Delete settlement ${item.voucher.number}`}
                              onClick={() => void handleDeleteSettlement(item.id)}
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
          </Paper>
        )}

        {returns.length > 0 && (
          <Paper variant="outlined" component="section" aria-label="Advance returns">
            <Box sx={{ p: 2, pb: 1 }}>
              <Typography variant="h6" component="h2">
                Advance returns
              </Typography>
            </Box>
            <TableContainer>
              <Table aria-label="Advance returns table">
                <TableHead>
                  <TableRow>
                    <TableCell>Return date</TableCell>
                    <TableCell>Mode</TableCell>
                    <TableCell>Deposited to</TableCell>
                    <TableCell>Voucher</TableCell>
                    <TableCell align="right">Amount returned</TableCell>
                    {can(company.role, 'accounting', 'edit') && (
                      <TableCell align="right">Actions</TableCell>
                    )}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {returns.map((ret) => (
                    <TableRow key={ret.id}>
                      <TableCell>{formatIsoDate(ret.returnDate)}</TableCell>
                      <TableCell>
                        {paymentModeLabel(ret.mode)}
                        {ret.reference ? ` · ${ret.reference}` : ''}
                      </TableCell>
                      <TableCell>{ret.depositedToLedgerName}</TableCell>
                      <TableCell>
                        <Link
                          component={RouterLink}
                          to={`/c/${company.id}/vouchers/${ret.voucher.id}`}
                        >
                          {ret.voucher.number}
                        </Link>
                      </TableCell>
                      <TableCell align="right">{formatPaise(ret.amountPaise)}</TableCell>
                      {can(company.role, 'accounting', 'edit') && (
                        <TableCell align="right">
                          <Tooltip title="Delete advance return">
                            <IconButton
                              size="small"
                              color="error"
                              aria-label={`Delete advance return ${ret.voucher.number}`}
                              onClick={() => void handleDeleteReturn(ret.id)}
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
          </Paper>
        )}

        <RecordHistory entries={history} />
      </Stack>

      {recordingReturn && (
        <RecordAdvanceReturnDialog
          company={company}
          advance={advance}
          assetLedgers={assetLedgers}
          onClose={() => setRecordingReturn(false)}
          onRecorded={async (updated) => {
            setRecordingReturn(false);
            await revalidator.revalidate();
            const latestReturn = updated.returns.at(-1);
            setNotice(
              latestReturn?.voucher.number
                ? `Advance return recorded as voucher ${latestReturn.voucher.number}.`
                : 'Advance return recorded.',
            );
          }}
        />
      )}

      <Dialog
        open={editing}
        onClose={() => !savingEdit && setEditing(false)}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>Edit employee advance</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {editError && <Alert severity="error">{editError}</Alert>}
            <DatePicker
              label="Advance date"
              value={editDate}
              onChange={setEditDate}
              format="DD/MM/YYYY"
              slotProps={{ textField: { fullWidth: true, required: true } }}
            />
            <TextField
              label="Purpose"
              value={editPurpose}
              onChange={(e) => setEditPurpose(e.target.value)}
              fullWidth
            />
            <TextField
              label="Amount (₹)"
              value={editAmount}
              onChange={(e) => setEditAmount(e.target.value)}
              disabled={advance.settledPaise > 0 || advance.returns.length > 0}
              fullWidth
              slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
            />
            <TextField
              select
              label="Payment mode"
              value={editMode}
              onChange={(e) => setEditMode(e.target.value as PaymentMode)}
              fullWidth
            >
              {PAYMENT_MODES.map((m) => (
                <MenuItem key={m.value} value={m.value}>
                  {m.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label="Paid from"
              value={editPaidFrom}
              onChange={(e) => setEditPaidFrom(e.target.value)}
              fullWidth
            >
              {assetLedgers.map((l) => (
                <MenuItem key={l.id} value={l.id}>
                  {l.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Reference"
              value={editRef}
              onChange={(e) => setEditRef(e.target.value)}
              fullWidth
            />
            <TextField
              label="Narration"
              value={editNarration}
              onChange={(e) => setEditNarration(e.target.value)}
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(false)} disabled={savingEdit}>
            Cancel
          </Button>
          <Button variant="contained" disabled={savingEdit} onClick={() => void handleSaveEdit()}>
            {savingEdit ? 'Saving…' : 'Save changes'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={confirmDeleteOpen} onClose={() => !deleting && setConfirmDeleteOpen(false)}>
        <DialogTitle>Delete employee advance {advance.advanceNumber}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Permanently removes this unsettled employee advance and its linked voucher.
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
            onClick={() => void handleConfirmDelete()}
          >
            {deleting ? 'Deleting…' : 'Delete'}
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

function RecordAdvanceReturnDialog({
  company,
  advance,
  assetLedgers,
  onClose,
  onRecorded,
}: {
  company: CompanySummary;
  advance: EmployeeAdvance;
  assetLedgers: Ledger[];
  onClose: () => void;
  onRecorded: (advance: EmployeeAdvance) => Promise<void>;
}) {
  const today = todayInIndia();
  const initialDate = advance.advanceDate > today ? advance.advanceDate : today;
  const initialAmount =
    advance.outstandingPaise % 100 === 0
      ? String(advance.outstandingPaise / 100)
      : (advance.outstandingPaise / 100).toFixed(2);

  const [returnDate, setReturnDate] = useState<Dayjs | null>(dayjs(initialDate));
  const [amountText, setAmountText] = useState(initialAmount);
  const [mode, setMode] = useState<PaymentMode>(advance.mode);
  const [reference, setReference] = useState('');
  const [narration, setNarration] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function saveReturn() {
    setBusy(true);
    setErrors({});
    let targetLedger: Ledger | null;
    try {
      const preferred =
        mode === advance.mode
          ? (assetLedgers.find(
              (ledger) =>
                ledger.id === advance.paidFromLedgerId &&
                ledger.id !== advance.advanceLedgerId &&
                isCashOrBankLedger(ledger),
            ) ?? null)
          : null;
      if (preferred) {
        targetLedger = preferred;
      } else {
        const resolved = await resolveCashOrBankLedger(
          assetLedgers,
          mode,
          () => ensureDefaultLedgers(company.id),
          advance.advanceLedgerId,
        );
        targetLedger = resolved.ledger;
      }
    } catch {
      setErrors({ form: UNREACHABLE });
      setBusy(false);
      return;
    }

    const parsedAmount = amountText.trim() ? (rupeesToPaise(amountText) ?? Number.NaN) : 0;
    const input: AdvanceReturnInput = {
      returnDate: returnDate?.isValid() ? returnDate.format('YYYY-MM-DD') : '',
      amountPaise: parsedAmount,
      mode,
      reference: reference.trim(),
      depositedToLedgerId: targetLedger?.id ?? '',
      narration: narration.trim(),
    };

    const fieldErrors = validateAdvanceReturn(input, {
      maxReturnPaise: advance.outstandingPaise,
      advanceDate: advance.advanceDate,
      advanceLedgerId: advance.advanceLedgerId,
      depositedToNature: targetLedger?.nature ?? undefined,
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors({
        ...fieldErrors,
        ...(fieldErrors.depositedToLedgerId ? { form: fieldErrors.depositedToLedgerId } : {}),
      });
      setBusy(false);
      return;
    }

    try {
      await onRecorded(await recordEmployeeAdvanceReturn(company.id, advance.id, input));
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
      aria-labelledby="record-advance-return-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="record-advance-return-title">
        Record return for {advance.advanceNumber}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            Record unused advance funds returned by {advanceEmployeeLabel(advance)} (up to{' '}
            {formatPaise(advance.outstandingPaise)} outstanding). Posting creates a receipt voucher
            debiting the selected cash or bank ledger and crediting {advance.advanceLedgerName}.
          </DialogContentText>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <DatePicker
              label="Return date"
              value={returnDate}
              onChange={setReturnDate}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  required: true,
                  error: Boolean(errors.returnDate),
                  helperText: errors.returnDate,
                },
              }}
            />
            <TextField
              label="Return amount (₹)"
              required
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
              error={Boolean(errors.amountPaise)}
              helperText={errors.amountPaise}
              sx={{ flexGrow: 1 }}
            />
          </Stack>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              select
              label="Return mode"
              value={mode}
              onChange={(event) => setMode(event.target.value as PaymentMode)}
              error={Boolean(errors.mode)}
              helperText={errors.mode}
              sx={{ minWidth: { xs: 0, sm: 190 } }}
            >
              {PAYMENT_MODES.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label={paymentReferenceLabel(mode)}
              required={mode === 'cheque'}
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              error={Boolean(errors.reference)}
              helperText={errors.reference}
              sx={{ flexGrow: 1 }}
            />
          </Stack>

          <TextField
            label="Return notes"
            value={narration}
            onChange={(event) => setNarration(event.target.value)}
            error={Boolean(errors.narration)}
            helperText={errors.narration ?? 'Optional remarks recorded on the receipt voucher.'}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void saveReturn()} disabled={busy}>
          Record return
        </Button>
      </DialogActions>
    </Dialog>
  );
}
