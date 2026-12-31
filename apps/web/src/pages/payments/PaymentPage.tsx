import { useMemo, useState } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
} from 'react-router';
import Autocomplete from '@mui/material/Autocomplete';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import dayjs, { type Dayjs } from 'dayjs';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import EditIcon from '@mui/icons-material/Edit';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContentText from '@mui/material/DialogContentText';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Dialog from '@mui/material/Dialog';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AssignmentTurnedInIcon from '@mui/icons-material/AssignmentTurnedIn';
import {
  can,
  formatIsoDate,
  formatPaise,
  paymentModeLabel,
  paymentReferenceLabel,
  PAYMENT_MODES,
  rupeesToPaise,
  type AuditEntry,
  type BankAccount,
  type CompanySummary,
  type Ledger,
  type LedgerGroup,
  type Payment,
  type PaymentMode,
  type Project,
  type StoredDocument,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  deletePaymentAttachment,
  getPaymentAttachmentContent,
  listBankAccounts,
  listLedgerGroups,
  listLedgers,
  listProjects,
  updatePayment,
  uploadPaymentAttachment,
  deletePayment,
  ApiError,
} from '../../api';
import { cashOrBankHelperText, cashOrBankOptionsForMode } from '../../components/defaultLedgers';
import { AttachmentsSection } from '../attachments/AttachmentsSection';
import { AdjustPaymentAdvanceDialog } from './AdjustPaymentAdvanceDialog';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface PaymentData {
  company: CompanySummary;
  payment: Payment;
  history: AuditEntry[];
  attachments: StoredDocument[];
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography component="div" aria-label={label}>
        {children}
      </Typography>
    </Grid>
  );
}

export function PaymentPage() {
  const { company, payment, history, attachments } = useLoaderData() as PaymentData;
  const navigate = useNavigate();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editLedgers, setEditLedgers] = useState<Ledger[]>([]);
  const [editLedgerGroups, setEditLedgerGroups] = useState<LedgerGroup[]>([]);
  const [editBankAccounts, setEditBankAccounts] = useState<BankAccount[]>([]);
  const [editProjects, setEditProjects] = useState<Project[]>([]);
  const [editProjectId, setEditProjectId] = useState<string | null>(payment.projectId ?? null);
  const [editIsBillable, setEditIsBillable] = useState<boolean>(Boolean(payment.isBillable));
  const [editDate, setEditDate] = useState<Dayjs | null>(null);
  const [editMode, setEditMode] = useState<PaymentMode>(payment.mode);
  const [editPaidFrom, setEditPaidFrom] = useState(payment.paidFromLedgerId);
  const [editRef, setEditRef] = useState(payment.reference);
  const [editNarration, setEditNarration] = useState(payment.narration);
  const [editAmount, setEditAmount] = useState((payment.amountPaise / 100).toFixed(2));
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const editAccountOptions = useMemo(() => {
    const computed = cashOrBankOptionsForMode({
      mode: editMode,
      ledgers: editLedgers,
      ledgerGroups: editLedgerGroups,
      bankAccounts: editBankAccounts,
      includeLedgerId: editPaidFrom,
    });
    if (computed.length > 0) return computed;
    return [
      {
        ledgerId: payment.paidFromLedgerId,
        label: payment.paidFromLedgerName,
        category: (editMode === 'cash' ? 'cash' : 'bank') as 'cash' | 'bank',
        fromBankAccount: false,
      },
    ];
  }, [
    editMode,
    editLedgers,
    editLedgerGroups,
    editBankAccounts,
    editPaidFrom,
    payment.paidFromLedgerId,
    payment.paidFromLedgerName,
  ]);

  async function openEditDialog() {
    setEditDate(dayjs(payment.paymentDate));
    setEditMode(payment.mode);
    setEditPaidFrom(payment.paidFromLedgerId);
    setEditRef(payment.reference);
    setEditNarration(payment.narration);
    setEditAmount((payment.amountPaise / 100).toFixed(2));
    setEditProjectId(payment.projectId ?? null);
    setEditIsBillable(Boolean(payment.isBillable));
    setEditError(null);
    setEditing(true);
    try {
      const [all, groups, banksRes, projs] = await Promise.all([
        listLedgers(company.id),
        listLedgerGroups(company.id).catch(() => []),
        listBankAccounts(company.id).catch(() => ({ accounts: [] })),
        listProjects(company.id).catch(() => []),
      ]);
      setEditLedgers(all.filter((l) => l.nature === 'asset'));
      setEditLedgerGroups(groups);
      setEditBankAccounts(banksRes.accounts);
      setEditProjects(projs);
    } catch {
      // leave current option
    }
  }

  async function handleSaveEdit() {
    const nextDate = editDate?.isValid() ? editDate.format('YYYY-MM-DD') : '';
    const nextAmount = rupeesToPaise(editAmount);
    if (!nextDate || !Number.isSafeInteger(nextAmount) || nextAmount <= 0) {
      setEditError('Enter a valid payment date and positive amount.');
      return;
    }
    if (editIsBillable && !editProjectId) {
      setEditError('Select a project to mark this payment as billable.');
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      await updatePayment(company.id, payment.id, {
        paymentDate: nextDate,
        mode: editMode,
        paidFromLedgerId: editPaidFrom,
        reference: editRef.trim(),
        narration: editNarration.trim(),
        amountPaise: nextAmount,
        projectId: editProjectId,
        isBillable: Boolean(editProjectId && editIsBillable),
      });
      setEditing(false);
      await revalidator.revalidate();
      setNotice('Payment updated.');
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : 'Could not update payment.');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deletePayment(company.id, payment.id);
      navigate(`/c/${company.id}/payments`, { replace: true });
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'Could not delete this entry.');
      setDeleting(false);
      setConfirmDeleteOpen(false);
    }
  }
  const revalidator = useRevalidator();
  const location = useLocation();
  const locationState = location.state as { notice?: string; warnings?: string[] } | null;
  const [notice, setNotice] = useState<string | null>(locationState?.notice ?? null);
  const warnings = locationState?.warnings ?? [];
  const [adjusting, setAdjusting] = useState(false);

  const advancePaise = payment.advancePaise ?? 0;
  const hasAdvance = advancePaise > 0;
  const billPaymentPaise = payment.billPaymentPaise ?? payment.amountPaise - advancePaise;
  const advanceRemainingPaise = payment.advanceRemainingPaise ?? advancePaise;
  const advanceAdjustments = payment.advanceAdjustments ?? [];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(`/c/${company.id}/payments`)}
            sx={{ mb: 1 }}
          >
            All payments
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
                  Payment {payment.voucher.number}
                </Typography>
                {hasAdvance && (
                  <Chip
                    aria-label="Advance status"
                    variant="outlined"
                    color={advanceRemainingPaise <= 0 ? 'success' : 'default'}
                    label={advanceRemainingPaise <= 0 ? 'Advance adjusted' : 'Advance remaining'}
                  />
                )}
              </Stack>
              <PageHelpLine />
            </Box>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              {hasAdvance &&
                advanceRemainingPaise > 0 &&
                can(company.role, 'accounting', 'post') && (
                  <Button
                    variant="contained"
                    startIcon={<AssignmentTurnedInIcon />}
                    onClick={() => setAdjusting(true)}
                  >
                    Adjust advance
                  </Button>
                )}
              {can(company.role, 'accounting', 'edit') && (
                <>
                  <Button
                    variant="outlined"
                    startIcon={<EditIcon />}
                    disabled={deleting}
                    onClick={() => void openEditDialog()}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outlined"
                    color="error"
                    startIcon={<DeleteOutlineIcon />}
                    disabled={deleting}
                    onClick={() => setConfirmDeleteOpen(true)}
                  >
                    Delete
                  </Button>
                </>
              )}
            </Stack>
          </Stack>
        </Box>
        {warnings.length > 0 && (
          <Alert severity="warning" role="alert">
            {warnings.join(' ')}
          </Alert>
        )}
        {deleteError && <Alert severity="error">{deleteError}</Alert>}
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={2}>
            <Detail label="Supplier">{payment.partyName}</Detail>
            <Detail label="Payment date">{formatIsoDate(payment.paymentDate)}</Detail>
            <Detail label="Payment mode">{paymentModeLabel(payment.mode)}</Detail>
            {payment.reference && (
              <Detail label={paymentReferenceLabel(payment.mode)}>{payment.reference}</Detail>
            )}
            {payment.chequeDate && (
              <Detail label="Cheque date">{formatIsoDate(payment.chequeDate)}</Detail>
            )}
            {payment.bankReference && (
              <Detail label="Bank reference">{payment.bankReference}</Detail>
            )}
            <Detail label="Paid from">{payment.paidFromLedgerName}</Detail>
            <Detail label="Amount paid">{formatPaise(payment.amountPaise)}</Detail>
            {hasAdvance && <Detail label="Bill payment">{formatPaise(billPaymentPaise)}</Detail>}
            {hasAdvance && <Detail label="Additional advance">{formatPaise(advancePaise)}</Detail>}
            {hasAdvance && payment.advanceLedgerName && (
              <Detail label="Advance ledger">{payment.advanceLedgerName}</Detail>
            )}
            {hasAdvance && (
              <Detail label="Advance remaining">{formatPaise(advanceRemainingPaise)}</Detail>
            )}
            <Detail label="Voucher">
              <Link component={RouterLink} to={`/c/${company.id}/vouchers/${payment.voucher.id}`}>
                {payment.voucher.number}
              </Link>
            </Detail>
            {payment.projectId && (
              <Detail label="Project">
                <Link component={RouterLink} to={`/c/${company.id}/projects/${payment.projectId}`}>
                  {payment.projectName || 'View project'}
                </Link>
              </Detail>
            )}
            {(payment.projectId || payment.isBillable) && (
              <Detail label="Client billing">
                {payment.billedInvoiceId ? (
                  <Link
                    component={RouterLink}
                    to={`/c/${company.id}/invoices/${payment.billedInvoiceId}`}
                  >
                    Billed on {payment.billedInvoiceNumber || 'invoice'}
                  </Link>
                ) : (
                  <Chip
                    size="small"
                    variant="outlined"
                    color={payment.isBillable ? 'success' : 'default'}
                    label={payment.isBillable ? 'Billable to client' : 'Not billable'}
                  />
                )}
              </Detail>
            )}
            {payment.narration && <Detail label="Narration">{payment.narration}</Detail>}
          </Grid>
        </Paper>
        <Paper variant="outlined">
          <TableContainer>
            <Table aria-label="Bills paid">
              <TableHead>
                <TableRow>
                  <TableCell>Invoice no.</TableCell>
                  <TableCell>Invoice date</TableCell>
                  <TableCell align="right">Bill total</TableCell>
                  <TableCell align="right">Paid here</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {hasAdvance && payment.allocations.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4}>
                      <Typography color="text.secondary">
                        No bills were paid directly; {formatPaise(advancePaise)} was recorded as an
                        advance for {payment.partyName}.
                      </Typography>
                    </TableCell>
                  </TableRow>
                )}
                {payment.allocations.map((allocation) => (
                  <TableRow
                    key={allocation.billId}
                    hover
                    onClick={() => navigate(`/c/${company.id}/bills/${allocation.billId}`)}
                    sx={{ cursor: 'pointer' }}
                  >
                    <TableCell>{allocation.supplierInvoiceNumber}</TableCell>
                    <TableCell>{formatIsoDate(allocation.invoiceDate)}</TableCell>
                    <TableCell align="right">{formatPaise(allocation.billTotalPaise)}</TableCell>
                    <TableCell align="right">{formatPaise(allocation.amountPaise)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                {hasAdvance ? (
                  <>
                    <TableRow>
                      <TableCell colSpan={3} align="right">
                        Total bill payment
                      </TableCell>
                      <TableCell align="right">{formatPaise(billPaymentPaise)}</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell colSpan={3} align="right">
                        Additional advance payment
                      </TableCell>
                      <TableCell align="right">{formatPaise(advancePaise)}</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell colSpan={3} align="right">
                        Grand total paid
                      </TableCell>
                      <TableCell align="right">{formatPaise(payment.amountPaise)}</TableCell>
                    </TableRow>
                  </>
                ) : (
                  <TableRow>
                    <TableCell colSpan={3} align="right">
                      Total
                    </TableCell>
                    <TableCell align="right">{formatPaise(payment.amountPaise)}</TableCell>
                  </TableRow>
                )}
              </TableFooter>
            </Table>
          </TableContainer>
        </Paper>
        {hasAdvance && (
          <Paper variant="outlined">
            <Box sx={{ px: 3, pt: 2.5, pb: 1.5 }}>
              <Typography variant="h6" component="h2">
                Advance adjustments
              </Typography>
            </Box>
            <TableContainer>
              <Table aria-label="Advance adjustments">
                <TableHead>
                  <TableRow>
                    <TableCell>Invoice no.</TableCell>
                    <TableCell>Adjustment date</TableCell>
                    <TableCell>Voucher</TableCell>
                    <TableCell align="right">Adjusted amount</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {advanceAdjustments.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4}>
                        <Typography color="text.secondary">
                          No advance adjusted yet; {formatPaise(advanceRemainingPaise)} is available
                          to adjust against future bills for {payment.partyName}.
                        </Typography>
                      </TableCell>
                    </TableRow>
                  )}
                  {advanceAdjustments.map((adjustment) => (
                    <TableRow
                      key={adjustment.id}
                      hover
                      onClick={() => navigate(`/c/${company.id}/bills/${adjustment.billId}`)}
                      sx={{ cursor: 'pointer' }}
                    >
                      <TableCell>{adjustment.supplierInvoiceNumber}</TableCell>
                      <TableCell>{formatIsoDate(adjustment.adjustmentDate)}</TableCell>
                      <TableCell>
                        <Link
                          component={RouterLink}
                          to={`/c/${company.id}/vouchers/${adjustment.voucher.id}`}
                          onClick={(event) => event.stopPropagation()}
                        >
                          {adjustment.voucher.number}
                        </Link>
                      </TableCell>
                      <TableCell align="right">{formatPaise(adjustment.amountPaise)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={3} align="right">
                      Advance remaining
                    </TableCell>
                    <TableCell align="right">{formatPaise(advanceRemainingPaise)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </TableContainer>
          </Paper>
        )}
        <AttachmentsSection
          title="Payment evidence"
          description="Cheque scans, bank advices, and payment receipts."
          tableLabel="Payment evidence"
          documents={attachments}
          canUpload={can(company.role, 'accounting', 'create')}
          canDelete={can(company.role, 'accounting', 'edit')}
          defaultCategory="receipt"
          enablePhotoCapture
          upload={(upload) => uploadPaymentAttachment(company.id, payment.id, upload)}
          fetchContent={(attachmentId) =>
            getPaymentAttachmentContent(company.id, payment.id, attachmentId)
          }
          onDelete={(attachmentId) => deletePaymentAttachment(company.id, payment.id, attachmentId)}
        />
        <RecordHistory entries={history} />
      </Stack>
      {adjusting && (
        <AdjustPaymentAdvanceDialog
          companyId={company.id}
          payments={[payment]}
          onClose={() => setAdjusting(false)}
          onAdjusted={async (updated) => {
            setAdjusting(false);
            await revalidator.revalidate();
            setNotice(
              (updated.advanceRemainingPaise ?? 0) > 0
                ? `Advance adjusted; ${formatPaise(updated.advanceRemainingPaise ?? 0)} remains.`
                : 'Advance fully adjusted.',
            );
          }}
        />
      )}
      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
      <Dialog
        open={editing}
        onClose={() => !savingEdit && setEditing(false)}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>Edit supplier payment</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {editError && <Alert severity="error">{editError}</Alert>}
            <DatePicker
              label="Payment date"
              value={editDate}
              onChange={setEditDate}
              format="DD/MM/YYYY"
              slotProps={{ textField: { fullWidth: true, required: true } }}
            />
            <TextField
              select
              label="Payment mode"
              value={editMode}
              onChange={(e) => {
                const nextMode = e.target.value as PaymentMode;
                setEditMode(nextMode);
                const nextOptions = cashOrBankOptionsForMode({
                  mode: nextMode,
                  ledgers: editLedgers,
                  ledgerGroups: editLedgerGroups,
                  bankAccounts: editBankAccounts,
                });
                if (
                  nextOptions.length > 0 &&
                  !nextOptions.some((o) => o.ledgerId === editPaidFrom)
                ) {
                  setEditPaidFrom(nextOptions[0]!.ledgerId);
                }
              }}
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
              value={
                editAccountOptions.some((o) => o.ledgerId === editPaidFrom)
                  ? editPaidFrom
                  : (editAccountOptions[0]?.ledgerId ?? '')
              }
              onChange={(e) => setEditPaidFrom(e.target.value)}
              helperText={cashOrBankHelperText(editMode, 'out')}
              fullWidth
            >
              {editAccountOptions.map((option) => (
                <MenuItem key={option.ledgerId} value={option.ledgerId}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Amount (₹)"
              value={editAmount}
              onChange={(e) => setEditAmount(e.target.value)}
              fullWidth
              slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
            />
            {(editMode === 'cheque' || Boolean(payment.reference)) && (
              <TextField
                label={editMode === 'cheque' ? paymentReferenceLabel('cheque') : 'Reference'}
                required={editMode === 'cheque'}
                value={editRef}
                onChange={(e) => setEditRef(e.target.value)}
                fullWidth
              />
            )}
            <TextField
              label="Narration"
              value={editNarration}
              onChange={(e) => setEditNarration(e.target.value)}
              fullWidth
            />
            <Autocomplete
              options={editProjects.filter(
                (p) => p.status === 'active' || p.id === editProjectId,
              )}
              value={editProjects.find((p) => p.id === editProjectId) ?? null}
              onChange={(_, next) => {
                setEditProjectId(next?.id ?? null);
                if (!next) setEditIsBillable(false);
              }}
              getOptionLabel={(p) => p.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              disabled={savingEdit || Boolean(payment.billedInvoiceId)}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Project (optional)"
                  helperText={
                    payment.billedInvoiceId
                      ? 'Already billed on a client invoice.'
                      : 'Optional link to tag this payment to a project.'
                  }
                />
              )}
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={editIsBillable}
                  disabled={!editProjectId || savingEdit || Boolean(payment.billedInvoiceId)}
                  onChange={(e) => setEditIsBillable(e.target.checked)}
                />
              }
              label="Billable to client"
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
        <DialogTitle>Delete supplier payment?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            This permanently removes this payment, releases any bill allocations, and deletes its
            linked accounting voucher (if the period is open and not bank-reconciled).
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
    </Container>
  );
}
