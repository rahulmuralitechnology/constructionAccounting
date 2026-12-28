import { useMemo, useState } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
} from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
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
  type PaymentMode,
  type Receipt,
  type StoredDocument,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  deleteReceiptAttachment,
  getReceiptAttachmentContent,
  listBankAccounts,
  listLedgerGroups,
  listLedgers,
  updateReceipt,
  uploadReceiptAttachment,
  deleteReceipt,
  ApiError,
} from '../../api';
import { cashOrBankHelperText, cashOrBankOptionsForMode } from '../../components/defaultLedgers';
import { AttachmentsSection } from '../attachments/AttachmentsSection';
import { AllocateReceiptDialog } from './AllocateReceiptDialog';
import { PageHelpLine } from '../../components/PageHelpLine';
import { PeriodBillLockBanner } from '../../components/PeriodBillLockBanner';

export interface ReceiptData {
  company: CompanySummary;
  receipt: Receipt;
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

function allocationLabel(receipt: Receipt) {
  if (receipt.unallocatedPaise <= 0) return 'Allocated';
  return receipt.allocatedPaise > 0 ? 'Part allocated' : 'Unallocated';
}

export function ReceiptPage() {
  const { company, receipt, history, attachments } = useLoaderData() as ReceiptData;
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editLedgers, setEditLedgers] = useState<Ledger[]>([]);
  const [editLedgerGroups, setEditLedgerGroups] = useState<LedgerGroup[]>([]);
  const [editBankAccounts, setEditBankAccounts] = useState<BankAccount[]>([]);
  const [editDate, setEditDate] = useState<Dayjs | null>(null);
  const [editMode, setEditMode] = useState<PaymentMode>(receipt.mode);
  const [editReceivedInto, setEditReceivedInto] = useState(receipt.receivedIntoLedgerId);
  const [editRef, setEditRef] = useState(receipt.reference);
  const [editNarration, setEditNarration] = useState(receipt.narration);
  const [editAmount, setEditAmount] = useState((receipt.amountPaise / 100).toFixed(2));
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const editAccountOptions = useMemo(() => {
    const computed = cashOrBankOptionsForMode({
      mode: editMode,
      ledgers: editLedgers,
      ledgerGroups: editLedgerGroups,
      bankAccounts: editBankAccounts,
      includeLedgerId: editReceivedInto,
    });
    if (computed.length > 0) return computed;
    return [
      {
        ledgerId: receipt.receivedIntoLedgerId,
        label: receipt.receivedIntoLedgerName,
        category: (editMode === 'cash' ? 'cash' : 'bank') as 'cash' | 'bank',
        fromBankAccount: false,
      },
    ];
  }, [
    editMode,
    editLedgers,
    editLedgerGroups,
    editBankAccounts,
    editReceivedInto,
    receipt.receivedIntoLedgerId,
    receipt.receivedIntoLedgerName,
  ]);

  async function openEditDialog() {
    setEditDate(dayjs(receipt.receiptDate));
    setEditMode(receipt.mode);
    setEditReceivedInto(receipt.receivedIntoLedgerId);
    setEditRef(receipt.reference);
    setEditNarration(receipt.narration);
    setEditAmount((receipt.amountPaise / 100).toFixed(2));
    setEditError(null);
    setEditing(true);
    try {
      const [all, groups, banksRes] = await Promise.all([
        listLedgers(company.id),
        listLedgerGroups(company.id).catch(() => []),
        listBankAccounts(company.id).catch(() => ({ accounts: [] })),
      ]);
      setEditLedgers(all.filter((l) => l.nature === 'asset'));
      setEditLedgerGroups(groups);
      setEditBankAccounts(banksRes.accounts);
    } catch {
      // leave current option
    }
  }

  async function handleSaveEdit() {
    const nextDate = editDate?.isValid() ? editDate.format('YYYY-MM-DD') : '';
    const nextAmount = rupeesToPaise(editAmount);
    if (!nextDate || !Number.isSafeInteger(nextAmount) || nextAmount <= 0) {
      setEditError('Enter a valid receipt date and positive amount.');
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      await updateReceipt(company.id, receipt.id, {
        receiptDate: nextDate,
        mode: editMode,
        receivedIntoLedgerId: editReceivedInto,
        reference: editRef.trim(),
        narration: editNarration.trim(),
        amountPaise: nextAmount,
      });
      setEditing(false);
      await revalidator.revalidate();
      setNotice('Receipt updated.');
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : 'Could not update receipt.');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteReceipt(company.id, receipt.id);
      navigate(`/c/${company.id}/receipts`, { replace: true });
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'Could not delete this entry.');
      setDeleting(false);
      setConfirmDeleteOpen(false);
    }
  }
  const location = useLocation();
  const locationState = location.state as { notice?: string; warnings?: string[] } | null;
  const [notice, setNotice] = useState<string | null>(locationState?.notice ?? null);
  const warnings = locationState?.warnings ?? [];
  const [allocating, setAllocating] = useState(false);
  const isOwner = company.role === null;
  const isPeriodBillLockedForActor = Boolean(
    receipt.periodBillLock && !isOwner && receipt.periodBillLock.status !== 'unlocked',
  );

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(`/c/${company.id}/receipts`)}
            sx={{ mb: 1 }}
          >
            All receipts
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
                  Receipt {receipt.voucher.number}
                </Typography>
                <Chip
                  aria-label="Allocation status"
                  variant="outlined"
                  color={receipt.unallocatedPaise <= 0 ? 'success' : 'default'}
                  label={allocationLabel(receipt)}
                />
              </Stack>
              <PageHelpLine />
            </Box>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              {receipt.unallocatedPaise > 0 && can(company.role, 'accounting', 'post') && (
                <Button
                  variant="contained"
                  startIcon={<AssignmentTurnedInIcon />}
                  disabled={isPeriodBillLockedForActor}
                  onClick={() => setAllocating(true)}
                >
                  Allocate receipt
                </Button>
              )}
              {can(company.role, 'accounting', 'edit') && (
                <>
                  <Button
                    variant="outlined"
                    startIcon={<EditIcon />}
                    disabled={deleting || isPeriodBillLockedForActor}
                    onClick={() => void openEditDialog()}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="outlined"
                    color="error"
                    startIcon={<DeleteOutlineIcon />}
                    disabled={deleting || isPeriodBillLockedForActor}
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
        {receipt.periodBillLock && (
          <PeriodBillLockBanner
            companyId={company.id}
            isOwner={isOwner}
            linkedLock={receipt.periodBillLock}
            onUpdated={async (msg) => {
              await revalidator.revalidate();
              setNotice(msg);
            }}
          />
        )}

        {deleteError && <Alert severity="error">{deleteError}</Alert>}
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={2}>
            <Detail label="Client">{receipt.partyName}</Detail>
            <Detail label="Receipt date">{formatIsoDate(receipt.receiptDate)}</Detail>
            <Detail label="Payment mode">{paymentModeLabel(receipt.mode)}</Detail>
            {receipt.reference && (
              <Detail label={paymentReferenceLabel(receipt.mode)}>{receipt.reference}</Detail>
            )}
            {receipt.chequeDate && (
              <Detail label="Cheque date">{formatIsoDate(receipt.chequeDate)}</Detail>
            )}
            {receipt.bankReference && (
              <Detail label="Bank reference">{receipt.bankReference}</Detail>
            )}
            <Detail label="Received into">{receipt.receivedIntoLedgerName}</Detail>
            {receipt.receivableLedgerName && (
              <Detail label="Receivable ledger">{receipt.receivableLedgerName}</Detail>
            )}
            <Detail label="Amount received">{formatPaise(receipt.amountPaise)}</Detail>
            <Detail label="Allocated">{formatPaise(receipt.allocatedPaise)}</Detail>
            <Detail label="Unallocated">{formatPaise(receipt.unallocatedPaise)}</Detail>
            <Detail label="Voucher">
              <Link component={RouterLink} to={`/c/${company.id}/vouchers/${receipt.voucher.id}`}>
                {receipt.voucher.number}
              </Link>
            </Detail>
            {receipt.narration && <Detail label="Narration">{receipt.narration}</Detail>}
          </Grid>
        </Paper>

        <Paper variant="outlined">
          <TableContainer>
            <Table aria-label="Invoices settled">
              <TableHead>
                <TableRow>
                  <TableCell>Invoice no.</TableCell>
                  <TableCell>Invoice date</TableCell>
                  <TableCell align="right">Invoice total</TableCell>
                  <TableCell align="right">Allocated here</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {receipt.allocations.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4}>
                      <Typography color="text.secondary">
                        Not allocated to any invoice yet; {formatPaise(receipt.unallocatedPaise)} is
                        held on account for {receipt.partyName}.
                      </Typography>
                    </TableCell>
                  </TableRow>
                )}
                {receipt.allocations.map((allocation) => (
                  <TableRow
                    key={allocation.invoiceId}
                    hover
                    onClick={() => navigate(`/c/${company.id}/invoices/${allocation.invoiceId}`)}
                    sx={{ cursor: 'pointer' }}
                  >
                    <TableCell>{allocation.invoiceNumber}</TableCell>
                    <TableCell>{formatIsoDate(allocation.invoiceDate)}</TableCell>
                    <TableCell align="right">{formatPaise(allocation.invoiceTotalPaise)}</TableCell>
                    <TableCell align="right">{formatPaise(allocation.amountPaise)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={3} align="right">
                    Allocated
                  </TableCell>
                  <TableCell align="right">{formatPaise(receipt.allocatedPaise)}</TableCell>
                </TableRow>
                {receipt.unallocatedPaise > 0 && (
                  <TableRow>
                    <TableCell colSpan={3} align="right">
                      Unallocated
                    </TableCell>
                    <TableCell align="right">{formatPaise(receipt.unallocatedPaise)}</TableCell>
                  </TableRow>
                )}
              </TableFooter>
            </Table>
          </TableContainer>
        </Paper>

        <AttachmentsSection
          title="Receipt evidence"
          description="Cheque scans, deposit slips, and bank advices."
          tableLabel="Receipt evidence"
          documents={attachments}
          canUpload={can(company.role, 'accounting', 'create')}
          canDelete={can(company.role, 'accounting', 'edit') && !isPeriodBillLockedForActor}
          defaultCategory="receipt"
          enablePhotoCapture
          upload={(upload) => uploadReceiptAttachment(company.id, receipt.id, upload)}
          fetchContent={(attachmentId) =>
            getReceiptAttachmentContent(company.id, receipt.id, attachmentId)
          }
          onDelete={(attachmentId) => deleteReceiptAttachment(company.id, receipt.id, attachmentId)}
        />

        <RecordHistory entries={history} />
      </Stack>
      {allocating && (
        <AllocateReceiptDialog
          companyId={company.id}
          receipts={[receipt]}
          onClose={() => setAllocating(false)}
          onAllocated={async (updated) => {
            setAllocating(false);
            await revalidator.revalidate();
            setNotice(
              updated.unallocatedPaise > 0
                ? `Allocation saved; ${formatPaise(updated.unallocatedPaise)} remains unallocated.`
                : 'Receipt fully allocated.',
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
        <DialogTitle>Edit customer receipt</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {editError && <Alert severity="error">{editError}</Alert>}
            <DatePicker
              label="Receipt date"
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
                  !nextOptions.some((o) => o.ledgerId === editReceivedInto)
                ) {
                  setEditReceivedInto(nextOptions[0]!.ledgerId);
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
              label="Received into"
              value={
                editAccountOptions.some((o) => o.ledgerId === editReceivedInto)
                  ? editReceivedInto
                  : (editAccountOptions[0]?.ledgerId ?? '')
              }
              onChange={(e) => setEditReceivedInto(e.target.value)}
              helperText={cashOrBankHelperText(editMode, 'in')}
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
            {(editMode === 'cheque' || Boolean(receipt.reference)) && (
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
        <DialogTitle>Delete customer receipt?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            This permanently removes this receipt, releases any invoice allocations, and deletes its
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
