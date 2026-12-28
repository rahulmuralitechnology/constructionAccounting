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
import Grid from '@mui/material/Grid';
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
import Typography from '@mui/material/Typography';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/Edit';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContentText from '@mui/material/DialogContentText';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Dialog from '@mui/material/Dialog';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import {
  can,
  formatIsoDate,
  formatPaise,
  paymentModeLabel,
  paymentReferenceLabel,
  PAYMENT_MODES,
  reimbursementEmployeeLabel,
  type AuditEntry,
  type CompanySummary,
  type EmployeeReimbursement,
  type Ledger,
  type PaymentMode,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import { ApiError, deleteReimbursement, listLedgers, updateReimbursement } from '../../api';
import { DocumentFlowStepper, type LinkedDocLink } from '../../components/DocumentFlowStepper';
import { PageBreadcrumbs } from '../../components/PageBreadcrumbs';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface ReimbursementData {
  company: CompanySummary;
  reimbursement: EmployeeReimbursement;
  history: AuditEntry[];
}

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

function SummaryCard({ label, value }: { label: string; value: string }) {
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

export function ReimbursementPage() {
  const { company, reimbursement, history } = useLoaderData() as ReimbursementData;
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editLedgers, setEditLedgers] = useState<Ledger[]>([]);
  const [editDate, setEditDate] = useState<Dayjs | null>(null);
  const [editMode, setEditMode] = useState<PaymentMode>(reimbursement.mode);
  const [editPaidFrom, setEditPaidFrom] = useState(reimbursement.paidFromLedgerId);
  const [editRef, setEditRef] = useState(reimbursement.reference);
  const [editNarration, setEditNarration] = useState(reimbursement.narration);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  async function openEditDialog() {
    setEditDate(dayjs(reimbursement.paymentDate));
    setEditMode(reimbursement.mode);
    setEditPaidFrom(reimbursement.paidFromLedgerId);
    setEditRef(reimbursement.reference);
    setEditNarration(reimbursement.narration);
    setEditError(null);
    setEditing(true);
    try {
      const all = await listLedgers(company.id);
      setEditLedgers(all.filter((l) => l.nature === 'asset'));
    } catch {
      // leave current option
    }
  }

  async function handleSaveEdit() {
    const nextDate = editDate?.isValid() ? editDate.format('YYYY-MM-DD') : '';
    if (!nextDate) {
      setEditError('Enter a valid payment date.');
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      await updateReimbursement(company.id, reimbursement.id, {
        paymentDate: nextDate,
        mode: editMode,
        paidFromLedgerId: editPaidFrom,
        reference: editRef.trim(),
        narration: editNarration.trim(),
      });
      setEditing(false);
      await revalidator.revalidate();
      setNotice('Reimbursement updated.');
    } catch (err) {
      setEditError(err instanceof ApiError ? err.message : 'Could not update reimbursement.');
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteReimbursement(company.id, reimbursement.id);
      navigate(`/c/${company.id}/reimbursements`, { replace: true });
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'Could not delete this entry.');
      setDeleting(false);
      setConfirmDeleteOpen(false);
    }
  }
  const location = useLocation();
  const [notice, setNotice] = useState<string | null>(
    (location.state as { notice?: string } | null)?.notice ?? null,
  );

  const reimbursementLinkedDocs: LinkedDocLink[] = [
    {
      label: `Voucher ${reimbursement.voucher.number}`,
      to: `/c/${company.id}/vouchers/${reimbursement.voucher.id}`,
    },
    ...reimbursement.claims.map((item) => ({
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
              { label: 'Reimbursements', to: `/c/${company.id}/reimbursements` },
              { label: `Reimbursement ${reimbursement.reimbursementNumber}` },
            ]}
          />
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(`/c/${company.id}/reimbursements`)}
            sx={{ mb: 1 }}
          >
            All employee reimbursements
          </Button>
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
              Reimbursement {reimbursement.reimbursementNumber}
            </Typography>
            <Chip aria-label="Reimbursement status" color="success" label="Paid" />
            {can(company.role, 'accounting', 'edit') && (
              <Button
                variant="outlined"
                color="error"
                size="small"
                startIcon={<DeleteOutlineIcon />}
                disabled={deleting}
                onClick={() => setConfirmDeleteOpen(true)}
              >
                Delete
              </Button>
            )}
            {can(company.role, 'accounting', 'edit') && (
              <Button
                variant="outlined"
                size="small"
                startIcon={<EditIcon />}
                disabled={deleting}
                onClick={() => void openEditDialog()}
              >
                Edit
              </Button>
            )}
          </Stack>
          <PageHelpLine />
        </Box>

        <DocumentFlowStepper
          steps={[
            { key: 'confirmed', label: 'Confirmed', tooltip: 'Posted to accounts' },
            { key: 'paid', label: 'Paid / Settled' },
          ]}
          activeStep={2}
          statusSummary="Confirmed (Posted to accounts) and paid to the employee."
          linkedDocs={reimbursementLinkedDocs}
        />

        {deleteError && <Alert severity="error">{deleteError}</Alert>}
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
            <SummaryCard label="Amount paid" value={formatPaise(reimbursement.amountPaise)} />
            <SummaryCard
              label="Claims settled"
              value={`${reimbursement.claimCount} ${reimbursement.claimCount === 1 ? 'claim' : 'claims'}`}
            />
          </Stack>
        </Paper>

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={2.5}>
            <Detail label="Employee">
              <Link
                component={RouterLink}
                to={`/c/${company.id}/parties/${reimbursement.employeeId}`}
              >
                {reimbursementEmployeeLabel(reimbursement)}
              </Link>
            </Detail>
            <Detail label="Payment date">{formatIsoDate(reimbursement.paymentDate)}</Detail>
            <Detail label="Payment mode">{paymentModeLabel(reimbursement.mode)}</Detail>
            {reimbursement.reference && (
              <Detail label={paymentReferenceLabel(reimbursement.mode)}>
                {reimbursement.reference}
              </Detail>
            )}
            <Detail label="Paid from">{reimbursement.paidFromLedgerName}</Detail>
            <Detail label="Voucher">
              <Link
                component={RouterLink}
                to={`/c/${company.id}/vouchers/${reimbursement.voucher.id}`}
              >
                {reimbursement.voucher.number}
              </Link>
            </Detail>
            {reimbursement.narration && (
              <Detail label="Narration">{reimbursement.narration}</Detail>
            )}
          </Grid>
        </Paper>

        <Paper variant="outlined" component="section" aria-label="Settled TA/DA claims">
          <Box sx={{ p: 2, pb: 1 }}>
            <Typography variant="h6" component="h2">
              Settled TA/DA claims
            </Typography>
          </Box>
          <TableContainer>
            <Table aria-label="Settled claims table">
              <TableHead>
                <TableRow>
                  <TableCell>Claim</TableCell>
                  <TableCell>Travel dates</TableCell>
                  <TableCell>Purpose</TableCell>
                  <TableCell align="right">Claim expenses</TableCell>
                  <TableCell align="right">Advance applied</TableCell>
                  <TableCell align="right">Reimbursed</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {reimbursement.claims.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <Link component={RouterLink} to={`/c/${company.id}/claims/${item.claimId}`}>
                        {item.claimNumber}
                      </Link>
                    </TableCell>
                    <TableCell>
                      {formatIsoDate(item.fromDate)} – {formatIsoDate(item.toDate)}
                    </TableCell>
                    <TableCell>{item.purpose}</TableCell>
                    <TableCell align="right">{formatPaise(item.claimTotalPaise)}</TableCell>
                    <TableCell align="right">{formatPaise(item.advanceAppliedPaise)}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 600 }}>
                      {formatPaise(item.amountPaise)}
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell colSpan={5} align="right" sx={{ fontWeight: 700 }}>
                    Total reimbursed
                  </TableCell>
                  <TableCell align="right" aria-label="Total reimbursed" sx={{ fontWeight: 700 }}>
                    {formatPaise(reimbursement.amountPaise)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>

        <RecordHistory entries={history} />
      </Stack>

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
        <DialogTitle>Edit employee reimbursement</DialogTitle>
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
              {(editLedgers.length > 0
                ? editLedgers
                : [
                    {
                      id: reimbursement.paidFromLedgerId,
                      name: reimbursement.paidFromLedgerName,
                    },
                  ]
              ).map((l) => (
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
        <DialogTitle>Delete employee reimbursement?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            This permanently removes this reimbursement, re-opens any settled claims back to posted
            status, and deletes its linked accounting voucher.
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
