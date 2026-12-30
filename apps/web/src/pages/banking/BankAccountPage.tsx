import { useState, type FormEvent } from 'react';
import { Link as RouterLink, useLoaderData, useNavigate, useRevalidator } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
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
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import EditIcon from '@mui/icons-material/Edit';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContentText from '@mui/material/DialogContentText';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Dialog from '@mui/material/Dialog';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  bankAccountTypeLabel,
  can,
  formatIsoDate,
  formatPaise,
  paymentModeLabel,
  type AuditEntry,
  type BankAccount,
  type BankAccountHistory,
  type BankAccountTransactionRow,
  type CompanySummary,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import { UnsyncedReportBanner } from '../reports/UnsyncedReportBanner';
import { BankAccountDialog } from './BankAccountDialog';
import { ApiError, deleteBankAccount } from '../../api';
import { TransferDialog } from './TransferDialog';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface BankAccountData {
  company: CompanySummary;
  history: BankAccountHistory;
  audit: AuditEntry[];
  activeAccounts: BankAccount[];
}

const toDate = (value: string | null) => (value ? dayjs(value) : null);
const toIso = (value: Dayjs | null) => (value?.isValid() ? value.format('YYYY-MM-DD') : '');

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <Box>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography aria-label={label}>{value}</Typography>
    </Box>
  );
}

function SummaryAmount({
  label,
  value,
  highlight,
}: {
  label: string;
  value: number;
  highlight?: boolean;
}) {
  return (
    <Box>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography
        variant="h5"
        component="p"
        aria-label={label}
        sx={highlight ? { fontWeight: 700, color: 'primary.main' } : undefined}
      >
        {formatPaise(value)}
      </Typography>
    </Box>
  );
}

export function BankAccountPage() {
  const data = useLoaderData() as BankAccountData;
  const key = `${data.history.account.id}|${data.history.from ?? ''}|${data.history.to ?? ''}`;
  return <BankAccountView key={key} {...data} />;
}

function BankAccountView({ company, history, audit, activeAccounts }: BankAccountData) {
  const { account } = history;
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [from, setFrom] = useState<Dayjs | null>(toDate(history.from));
  const [to, setTo] = useState<Dayjs | null>(toDate(history.to));
  const [filterError, setFilterError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteLinkedLedger, setDeleteLinkedLedger] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDeleteAccount() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteBankAccount(company.id, account.id, { deleteLedger: deleteLinkedLedger });
      navigate(`/c/${company.id}/banking`, { replace: true });
    } catch (err) {
      setDeleteError(
        err instanceof ApiError
          ? err.message
          : 'Could not reach the SAAMS Accountings server. Check your connection and try again.',
      );
      setDeleting(false);
    }
  }
  const [transferring, setTransferring] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const canCreate = can(company.role, 'accounting', 'create');
  const canEdit = can(company.role, 'accounting', 'edit');

  function applyFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fromIso = toIso(from);
    const toIsoStr = toIso(to);
    if (from && !from.isValid()) {
      setFilterError('Enter a valid start date.');
      return;
    }
    if (to && !to.isValid()) {
      setFilterError('Enter a valid end date.');
      return;
    }
    if (fromIso && toIsoStr && fromIso > toIsoStr) {
      setFilterError('Choose a start date on or before the end date.');
      return;
    }
    setFilterError(null);
    const params = new URLSearchParams();
    if (fromIso) params.set('from', fromIso);
    if (toIsoStr) params.set('to', toIsoStr);
    const query = params.toString();
    navigate(`/c/${company.id}/banking/${account.id}${query ? `?${query}` : ''}`);
  }

  function clearFilter() {
    setFrom(null);
    setTo(null);
    setFilterError(null);
    navigate(`/c/${company.id}/banking/${account.id}`);
  }

  const columns: GridColDef<BankAccountTransactionRow>[] = [
    {
      field: 'voucherDate',
      headerName: 'Date',
      width: 120,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'voucherNumber',
      headerName: 'Voucher #',
      width: 155,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={`/c/${company.id}/vouchers/${row.voucherId}`}
          onClick={(event) => event.stopPropagation()}
          underline="hover"
        >
          {row.voucherNumber ?? 'Unnumbered'}
        </Link>
      ),
    },
    {
      field: 'transactionKind',
      headerName: 'Type',
      width: 135,
    },
    {
      field: 'partyName',
      headerName: 'Party / Payee',
      flex: 1.2,
      minWidth: 180,
      valueGetter: (_value, row) => row.partyName || '—',
    },
    {
      field: 'reference',
      headerName: 'Reference',
      flex: 1,
      minWidth: 140,
      valueGetter: (_value, row) => {
        const parts: string[] = [];
        if (row.mode) parts.push(paymentModeLabel(row.mode));
        if (row.reference) parts.push(row.reference);
        if (row.chequeDate) parts.push(`Chq dt ${formatIsoDate(row.chequeDate)}`);
        if (row.bankReference) parts.push(`Bank ref ${row.bankReference}`);
        return parts.length > 0 ? parts.join(' · ') : '—';
      },
    },
    {
      field: 'narration',
      headerName: 'Narration',
      flex: 1.4,
      minWidth: 180,
    },
    {
      field: 'debitPaise',
      headerName: 'Receipt (Dr)',
      type: 'number',
      width: 140,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => (value > 0 ? formatPaise(value) : ''),
    },
    {
      field: 'creditPaise',
      headerName: 'Payment (Cr)',
      type: 'number',
      width: 140,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => (value > 0 ? formatPaise(value) : ''),
    },
    {
      field: 'runningBalancePaise',
      headerName: 'Running balance',
      type: 'number',
      width: 165,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
  ];

  const periodDescription =
    history.from && history.to
      ? `${formatIsoDate(history.from)} to ${formatIsoDate(history.to)}`
      : history.from
        ? `From ${formatIsoDate(history.from)}`
        : history.to
          ? `Up to ${formatIsoDate(history.to)}`
          : 'All posted transactions';

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(`/c/${company.id}/banking`)}
            sx={{ mb: 1 }}
          >
            All cash and bank accounts
          </Button>
          <Typography variant="overline" color="secondary" component="p">
            {company.legalName}
          </Typography>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <Typography variant="h4" component="h1">
                {account.name}
              </Typography>
              <Chip
                size="small"
                variant="outlined"
                label={bankAccountTypeLabel(account.accountType)}
              />
              <Chip
                size="small"
                color={account.active ? 'success' : 'default'}
                variant={account.active ? 'filled' : 'outlined'}
                label={account.active ? 'Active' : 'Inactive'}
              />
            </Stack>
            <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }}>
              <Button
                variant="outlined"
                startIcon={<FactCheckIcon />}
                onClick={() => navigate(`/c/${company.id}/banking/${account.id}/reconcile`)}
              >
                Reconcile statement
              </Button>
              {canCreate && account.active && activeAccounts.length >= 2 && (
                <Button
                  variant="outlined"
                  startIcon={<SwapHorizIcon />}
                  onClick={() => setTransferring(true)}
                >
                  Transfer funds
                </Button>
              )}
              {canEdit && (
                <>
                  <Button
                    variant="outlined"
                    startIcon={<EditIcon />}
                    onClick={() => setEditing(true)}
                  >
                    Edit account
                  </Button>
                  <Button
                    variant="outlined"
                    color="error"
                    startIcon={<DeleteOutlineIcon />}
                    disabled={deleting}
                    onClick={() => {
                      setDeleteError(null);
                      setConfirmDeleteOpen(true);
                    }}
                  >
                    Delete account
                  </Button>
                </>
              )}
            </Stack>
          </Stack>
          <PageHelpLine />
        </Box>

        {deleteError && <Alert severity="error">{deleteError}</Alert>}
        <UnsyncedReportBanner companyId={company.id} />

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={3}>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <Detail label="Account type" value={bankAccountTypeLabel(account.accountType)} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <Box>
                <Typography variant="body2" color="text.secondary">
                  Linked ledger
                </Typography>
                <Link
                  component={RouterLink}
                  to={`/c/${company.id}/ledgers/${account.ledgerId}`}
                  underline="hover"
                >
                  {account.ledgerName}
                </Link>
                {account.accountType === 'petty_cash' && (
                  <Box sx={{ mt: 0.5 }}>
                    <Link
                      component={RouterLink}
                      to={`/c/${company.id}/petty-cash`}
                      variant="caption"
                      underline="hover"
                    >
                      Manage Petty Cash funds
                    </Link>
                  </Box>
                )}
              </Box>
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <Detail label="Current balance" value={formatPaise(account.currentBalancePaise)} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <Detail
                label="Last transaction"
                value={
                  account.lastTransactionDate
                    ? formatIsoDate(account.lastTransactionDate)
                    : 'No transactions'
                }
              />
            </Grid>
            {account.accountType === 'bank' && (
              <>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <Detail label="Bank name" value={account.bankName || '—'} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <Detail label="Account number" value={account.accountNumber || '—'} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <Detail label="IFSC" value={account.ifsc || '—'} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <Detail label="Branch" value={account.branch || '—'} />
                </Grid>
              </>
            )}
            {account.notes && (
              <Grid size={{ xs: 12 }}>
                <Detail label="Notes" value={account.notes} />
              </Grid>
            )}
          </Grid>
        </Paper>

        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Box component="form" onSubmit={applyFilter} noValidate aria-label="Date range filter">
            <Stack spacing={2}>
              {filterError && <Alert severity="error">{filterError}</Alert>}
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={2}
                sx={{ alignItems: { sm: 'center' } }}
              >
                <DatePicker label="From date" value={from} onChange={setFrom} format="DD/MM/YYYY" />
                <DatePicker label="To date" value={to} onChange={setTo} format="DD/MM/YYYY" />
                <Button type="submit" variant="contained">
                  Apply
                </Button>
                <Button variant="outlined" onClick={clearFilter}>
                  Clear
                </Button>
              </Stack>
            </Stack>
          </Box>
        </Paper>

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={3}>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <SummaryAmount label="Opening balance" value={history.openingBalancePaise} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <SummaryAmount label="Total receipts" value={history.totalDepositsPaise} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <SummaryAmount label="Total payments" value={history.totalWithdrawalsPaise} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <SummaryAmount
                label="Closing balance"
                value={history.closingBalancePaise}
                highlight
              />
            </Grid>
          </Grid>
        </Paper>

        <Paper variant="outlined" component="section" aria-labelledby="account-history-title">
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{
              px: 3,
              pt: 2.5,
              pb: 2,
              justifyContent: 'space-between',
              alignItems: { sm: 'center' },
            }}
          >
            <Box>
              <Typography id="account-history-title" variant="h6" component="h2">
                Transaction history
              </Typography>
              <Typography variant="body2" color="text.secondary" aria-label="History period">
                {periodDescription}, posted vouchers only
              </Typography>
            </Box>
            <Typography variant="body2" color="text.secondary" aria-label="Opening balance banner">
              Opening balance: {formatPaise(history.openingBalancePaise)}
            </Typography>
          </Stack>
          {history.transactions.length === 0 && history.openingBalancePaise !== 0 && (
            <Box sx={{ px: 3, pb: 2 }}>
              <Alert
                severity="info"
                role="status"
                action={
                  history.from || history.to ? (
                    <Button size="small" color="inherit" onClick={clearFilter}>
                      Show all dates
                    </Button>
                  ) : undefined
                }
              >
                {history.from || history.to
                  ? `No posted transactions fall inside this date range. The ${formatPaise(history.openingBalancePaise)} opening balance comes from earlier posted transactions or the recorded financial-year opening balance.`
                  : `The ${formatPaise(history.openingBalancePaise)} balance comes from the recorded financial-year opening balance (no posted transactions yet).`}
              </Alert>
            </Box>
          )}
          <DataGrid
            aria-label="Account transactions"
            rows={history.transactions}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            onRowClick={({ row }) => navigate(`/c/${company.id}/vouchers/${row.voucherId}`)}
            hideFooter={history.transactions.length <= 100}
            localeText={{ noRowsLabel: 'No posted transactions in this period.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>

        <RecordHistory entries={audit} />
      </Stack>

      {editing && (
        <BankAccountDialog
          companyId={company.id}
          account={account}
          availableAssetLedgers={[]}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            setNotice('Account saved.');
            void revalidator.revalidate();
          }}
        />
      )}

      {transferring && (
        <TransferDialog
          companyId={company.id}
          accounts={activeAccounts}
          initialFromAccountId={account.id}
          onClose={() => setTransferring(false)}
          onSaved={(saved) => {
            setTransferring(false);
            setNotice(
              `Transfer ${saved.transferNumber} posted (${formatPaise(saved.amountPaise)}).`,
            );
            void revalidator.revalidate();
          }}
        />
      )}

      <Dialog
        open={confirmDeleteOpen}
        onClose={() => {
          if (!deleting) {
            setDeleteError(null);
            setConfirmDeleteOpen(false);
          }
        }}
        aria-labelledby="delete-bank-account-title"
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle id="delete-bank-account-title">Delete {account.name}?</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            {deleteError && <Alert severity="error">{deleteError}</Alert>}
            <DialogContentText>
              Permanently removes this cash or bank account if it has no posted transactions,
              statements, or reconciliations. Otherwise, edit the account and set its status to
              Inactive.
            </DialogContentText>
            <FormControlLabel
              control={
                <Checkbox
                  checked={deleteLinkedLedger}
                  onChange={(event) => setDeleteLinkedLedger(event.target.checked)}
                />
              }
              label={`Also delete linked ledger "${account.ledgerName}" if unused`}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            disabled={deleting}
            onClick={() => {
              setDeleteError(null);
              setConfirmDeleteOpen(false);
            }}
          >
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            disabled={deleting}
            onClick={() => void handleDeleteAccount()}
          >
            {deleting ? 'Deleting…' : 'Delete account'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}
