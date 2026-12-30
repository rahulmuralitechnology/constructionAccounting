import { useMemo, useState } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useNavigate,
  useRevalidator,
  useSearchParams,
} from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import ListAltIcon from '@mui/icons-material/ListAlt';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  BANK_ACCOUNT_TYPES,
  BANK_ACCOUNT_TYPE_LABELS,
  bankAccountTypeLabel,
  can,
  formatIsoDate,
  formatPaise,
  paymentModeLabel,
  type AccountTransfer,
  type BankAccount,
  type BankAccountSummaryTotals,
  type BankAccountType,
  type CompanySummary,
  type Ledger,
  type PaymentMode,
} from '@ledgerworks/domain';
import { ApiError, deleteAccountTransfer } from '../../api';
import { CompanyHeader } from '../company/CompanyHeader';
import { EmptyStateCard } from '../../components/EmptyStateCard';
import { BankAccountDialog } from './BankAccountDialog';
import { TransferDialog } from './TransferDialog';

export interface BankAccountsData {
  company: CompanySummary;
  accounts: BankAccount[];
  totals: BankAccountSummaryTotals;
  availableAssetLedgers: Ledger[];
  transfers: AccountTransfer[];
}

function SummaryStat({
  label,
  value,
  hint,
  highlight,
}: {
  label: string;
  value: string;
  hint: string;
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
        {value}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {hint}
      </Typography>
    </Box>
  );
}

export function BankAccountsPage() {
  const { company, accounts, totals, availableAssetLedgers, transfers } =
    useLoaderData() as BankAccountsData;
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [searchParams] = useSearchParams();
  const initialType = searchParams.get('type');
  const initialStatus = searchParams.get('status');
  const [typeFilter, setTypeFilter] = useState<'all' | BankAccountType>(() =>
    initialType === 'bank' || initialType === 'cash' || initialType === 'petty_cash'
      ? initialType
      : 'all',
  );
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>(() =>
    initialStatus === 'active' || initialStatus === 'inactive' ? initialStatus : 'all',
  );
  const [creating, setCreating] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [deletingTransfer, setDeletingTransfer] = useState<AccountTransfer | null>(null);
  const [deletingTransferBusy, setDeletingTransferBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const canCreate = can(company.role, 'accounting', 'create');
  const activeAccounts = useMemo(() => accounts.filter((account) => account.active), [accounts]);

  const filtered = useMemo(
    () =>
      accounts.filter((account) => {
        if (typeFilter !== 'all' && account.accountType !== typeFilter) return false;
        if (statusFilter === 'active' && !account.active) return false;
        if (statusFilter === 'inactive' && account.active) return false;
        return true;
      }),
    [accounts, typeFilter, statusFilter],
  );

  const columns: GridColDef<BankAccount>[] = [
    { field: 'name', headerName: 'Account', flex: 1.4, minWidth: 200 },
    {
      field: 'accountType',
      headerName: 'Type',
      width: 130,
      renderCell: ({ value }) => (
        <Chip
          size="small"
          variant="outlined"
          label={bankAccountTypeLabel(value as BankAccountType)}
        />
      ),
    },
    {
      field: 'bankName',
      headerName: 'Bank / Details',
      flex: 1.4,
      minWidth: 200,
      valueGetter: (_value, row) => {
        if (row.accountType !== 'bank') return row.ledgerName;
        const details = [row.bankName, row.accountNumber, row.ifsc].filter(Boolean);
        return details.join(' · ') || row.ledgerName;
      },
    },
    { field: 'ledgerName', headerName: 'Linked ledger', flex: 1.1, minWidth: 160 },
    {
      field: 'lastTransactionDate',
      headerName: 'Last transaction',
      width: 150,
      valueGetter: (_value, row) =>
        row.lastTransactionDate ? formatIsoDate(row.lastTransactionDate) : 'No transactions',
    },
    {
      field: 'active',
      headerName: 'Status',
      width: 110,
      renderCell: ({ value }) => (
        <Chip
          size="small"
          color={value ? 'success' : 'default'}
          variant={value ? 'filled' : 'outlined'}
          label={value ? 'Active' : 'Inactive'}
        />
      ),
    },
    {
      field: 'currentBalancePaise',
      headerName: 'Current balance',
      type: 'number',
      width: 170,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'actions',
      headerName: 'Reconciliation',
      width: 185,
      sortable: false,
      filterable: false,
      renderCell: ({ row }) => (
        <Button
          size="small"
          variant="outlined"
          startIcon={<FactCheckIcon />}
          onClick={(event) => {
            event.stopPropagation();
            navigate(`/c/${company.id}/banking/${row.id}/reconcile`);
          }}
        >
          Reconcile statement
        </Button>
      ),
    },
  ];

  const transferColumns: GridColDef<AccountTransfer>[] = [
    { field: 'transferNumber', headerName: 'Transfer #', width: 130 },
    {
      field: 'transferDate',
      headerName: 'Date',
      width: 120,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    { field: 'fromAccountName', headerName: 'From', flex: 1.2, minWidth: 160 },
    { field: 'toAccountName', headerName: 'To', flex: 1.2, minWidth: 160 },
    {
      field: 'mode',
      headerName: 'Mode',
      width: 130,
      valueFormatter: (value: PaymentMode) => paymentModeLabel(value),
    },
    { field: 'reference', headerName: 'Reference', flex: 1, minWidth: 140 },
    {
      field: 'amountPaise',
      headerName: 'Amount',
      type: 'number',
      width: 155,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'voucher',
      headerName: 'Voucher',
      width: 150,
      sortable: false,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={`/c/${company.id}/vouchers/${row.voucher.id}`}
          onClick={(event) => event.stopPropagation()}
          underline="hover"
        >
          {row.voucher.number ?? 'Unnumbered'}
        </Link>
      ),
    },
    ...(can(company.role, 'accounting', 'edit')
      ? [
          {
            field: 'actions',
            headerName: 'Actions',
            width: 80,
            sortable: false,
            renderCell: ({ row }: { row: AccountTransfer }) => (
              <Tooltip title="Delete transfer">
                <IconButton
                  size="small"
                  color="error"
                  aria-label={`Delete transfer ${row.transferNumber}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    setDeletingTransfer(row);
                  }}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            ),
          } satisfies GridColDef<AccountTransfer>,
        ]
      : []),
  ];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Cash & Bank Accounts"
          subtitle="Company bank, cash, and petty cash accounts"
          actions={
            <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }}>
              <Button
                variant="outlined"
                startIcon={<AccountBalanceWalletIcon />}
                onClick={() => navigate(`/c/${company.id}/cash-position`)}
              >
                Cash position
              </Button>
              <Button
                variant="outlined"
                startIcon={<ListAltIcon />}
                onClick={() => navigate(`/c/${company.id}/banking/cheques`)}
              >
                Cheques
              </Button>
              {canCreate && (
                <>
                  <Button
                    variant="outlined"
                    startIcon={<SwapHorizIcon />}
                    onClick={() => setTransferring(true)}
                    disabled={activeAccounts.length < 2}
                  >
                    Transfer funds
                  </Button>
                  <Button
                    variant="contained"
                    startIcon={<AddIcon />}
                    onClick={() => setCreating(true)}
                  >
                    New account
                  </Button>
                </>
              )}
            </Stack>
          }
        />

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={3}>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <SummaryStat
                label="Total bank"
                value={formatPaise(totals.totalBankPaise)}
                hint="Active bank accounts"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <SummaryStat
                label="Total cash"
                value={formatPaise(totals.totalCashPaise)}
                hint="Active cash accounts"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <SummaryStat
                label="Total petty cash"
                value={formatPaise(totals.totalPettyCashPaise)}
                hint="Active petty cash accounts"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <SummaryStat
                label="Combined cash & bank"
                value={formatPaise(totals.combinedCashAndBankPaise)}
                hint={`${totals.activeCount} active of ${totals.totalCount} accounts`}
                highlight
              />
            </Grid>
          </Grid>
        </Paper>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            select
            size="small"
            label="Filter by type"
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value as 'all' | BankAccountType)}
            sx={{ minWidth: { xs: 0, sm: 200 } }}
          >
            <MenuItem value="all">All types</MenuItem>
            {BANK_ACCOUNT_TYPES.map((type) => (
              <MenuItem key={type} value={type}>
                {BANK_ACCOUNT_TYPE_LABELS[type]}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            select
            size="small"
            label="Filter by status"
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value as 'all' | 'active' | 'inactive')
            }
            sx={{ minWidth: { xs: 0, sm: 200 } }}
          >
            <MenuItem value="all">All statuses</MenuItem>
            <MenuItem value="active">Active</MenuItem>
            <MenuItem value="inactive">Inactive</MenuItem>
          </TextField>
        </Stack>

        <Paper variant="outlined">
          <DataGrid
            aria-label="Cash and bank accounts"
            rows={filtered}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={filtered.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/banking/${row.id}`)}
            slots={{
              noRowsOverlay: () =>
                accounts.length > 0 ? (
                  <EmptyStateCard
                    title="No matching accounts."
                    description="Try clearing the type or status filter above."
                  />
                ) : (
                  <EmptyStateCard
                    title="No cash or bank accounts configured yet."
                    description="Add your company bank accounts and office cash boxes to track balances, transfers, and bank reconciliation."
                    example="e.g. HDFC Current Account or Site Office Cash Box"
                    actionLabel={canCreate ? 'Add your first bank or cash account' : undefined}
                    onAction={() => setCreating(true)}
                  />
                ),
            }}
            sx={{
              border: 0,
              '--DataGrid-overlayHeight': '240px',
              '& .MuiDataGrid-row': { cursor: 'pointer' },
            }}
          />
        </Paper>

        <Paper variant="outlined" component="section" aria-labelledby="recent-transfers-title">
          <Box sx={{ px: 3, pt: 2.5, pb: 1.5 }}>
            <Typography id="recent-transfers-title" variant="h6" component="h2">
              Recent account transfers
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Internal transfers between cash, petty cash, and bank accounts with balanced voucher
              entries
            </Typography>
          </Box>
          <DataGrid
            aria-label="Recent account transfers"
            rows={transfers}
            columns={transferColumns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={transfers.length <= 25}
            localeText={{ noRowsLabel: 'No account transfers recorded yet.' }}
            sx={{ border: 0 }}
          />
        </Paper>
      </Stack>

      {creating && (
        <BankAccountDialog
          companyId={company.id}
          availableAssetLedgers={availableAssetLedgers}
          onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setCreating(false);
            void revalidator.revalidate();
            navigate(`/c/${company.id}/banking/${saved.id}`);
          }}
        />
      )}

      {transferring && (
        <TransferDialog
          companyId={company.id}
          accounts={accounts}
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
        open={Boolean(deletingTransfer)}
        onClose={() => !deletingTransferBusy && setDeletingTransfer(null)}
      >
        <DialogTitle>Delete account transfer?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Permanently delete transfer {deletingTransfer?.transferNumber} (
            {deletingTransfer ? formatPaise(deletingTransfer.amountPaise) : ''}) and its posted
            voucher?
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeletingTransfer(null)} disabled={deletingTransferBusy}>
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            disabled={deletingTransferBusy}
            onClick={async () => {
              if (!deletingTransfer) return;
              setDeletingTransferBusy(true);
              try {
                await deleteAccountTransfer(company.id, deletingTransfer.id);
                setDeletingTransfer(null);
                setNotice('Account transfer deleted.');
                void revalidator.revalidate();
              } catch (err) {
                setNotice(err instanceof ApiError ? err.message : 'Could not delete transfer.');
                setDeletingTransfer(null);
              } finally {
                setDeletingTransferBusy(false);
              }
            }}
          >
            {deletingTransferBusy ? 'Deleting…' : 'Delete'}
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
