import { useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
} from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  NO_CASH_BANK_LEDGER_TEXT,
  filterCashAndBankLedgers,
} from '../../components/defaultLedgers';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import CalculateIcon from '@mui/icons-material/Calculate';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/Edit';
import PostAddIcon from '@mui/icons-material/PostAdd';
import ReplyIcon from '@mui/icons-material/Reply';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import {
  applyPettyCashVoucherCategoryDefaults,
  BILLABLE_STATUS_OPTIONS,
  canManagePettyCashFund,
  canRecordPettyCash,
  computePettyCashCountDifference,
  defaultTravelExpenseLedger,
  DOCUMENT_EXTENSIONS,
  formatIsoDate,
  formatPaise,
  partyLabel,
  PAYMENT_MODES,
  paymentModeLabel,
  paymentReferenceLabel,
  PETTY_CASH_ENTRY_TYPE_LABELS,
  PETTY_CASH_RECONCILIATION_STATUS_LABELS,
  PETTY_CASH_SPEND_KIND_LABELS,
  pettyCashCustodianLabel,
  PROJECT_COST_CATEGORIES,
  rupeesToPaise,
  sortExpenseCategories,
  todayInIndia,
  validateDocumentUpload,
  validatePettyCashFund,
  validatePettyCashHandover,
  validatePettyCashReconciliation,
  validatePettyCashReplenishment,
  validatePettyCashReturn,
  validatePettyCashVoucher,
  type AuditEntry,
  type BillableStatus,
  type CompanySummary,
  type DimensionValue,
  type ExpenseCategory,
  type Ledger,
  type Party,
  type PaymentMode,
  type PettyCashEntry,
  type PettyCashFund,
  type PettyCashFundInput,
  type PettyCashFundSummary,
  type PettyCashHandoverInput,
  type PettyCashReconciliation,
  type ProjectCostCategory,
  type PettyCashReconciliationInput,
  type PettyCashReconciliationStatus,
  type PettyCashReplenishmentInput,
  type PettyCashReturnInput,
  type PettyCashSpendKind,
  type PettyCashVoucherInput,
  type Project,
  type StoredDocument,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  deletePettyCashFund,
  deletePettyCashVoucher,
  getPettyCashVoucherAttachmentContent,
  recordPettyCashHandover,
  recordPettyCashReconciliation,
  recordPettyCashReplenishment,
  recordPettyCashReturn,
  recordPettyCashVoucher,
  updatePettyCashFund,
  updatePettyCashVoucher,
  uploadPettyCashVoucherAttachment,
} from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { AttachmentsSection } from '../attachments/AttachmentsSection';
import { readBase64 } from '../attachments/file-utils';
import { BillableStatusChip } from '../billable-costs/BillableStatusChip';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface PettyCashFundData {
  company: CompanySummary;
  fund: PettyCashFund;
  allFunds: PettyCashFundSummary[];
  history: AuditEntry[];
  attachmentsByEntry: Record<string, StoredDocument[]>;
  employees: Party[];
  clients: Party[];
  ledgers: Ledger[];
  categories: ExpenseCategory[];
  departments: DimensionValue[];
  projects: Project[];
  sites: DimensionValue[];
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

function formatSignedPaise(amountPaise: number): string {
  if (amountPaise === 0) return formatPaise(0);
  const abs = formatPaise(Math.abs(amountPaise));
  return amountPaise < 0 ? `−${abs}` : `+${abs}`;
}

function formatRupeeInput(paiseAmount: number): string {
  return paiseAmount % 100 === 0 ? String(paiseAmount / 100) : (paiseAmount / 100).toFixed(2);
}

function BalanceCard({
  label,
  value,
  highlight,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <Grid size={{ xs: 12, sm: 4, lg: 2.4 }}>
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
    </Grid>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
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

function reconciliationStatusChipProps(status: PettyCashReconciliationStatus): {
  color: 'success' | 'error' | 'info';
  variant: 'filled' | 'outlined';
} {
  switch (status) {
    case 'balanced':
      return { color: 'success', variant: 'filled' };
    case 'shortage':
      return { color: 'error', variant: 'filled' };
    case 'excess':
      return { color: 'info', variant: 'filled' };
  }
}

export function PettyCashFundPage() {
  const {
    company,
    fund,
    allFunds,
    history,
    attachmentsByEntry,
    employees,
    clients,
    ledgers,
    categories,
    departments,
    projects,
    sites,
  } = useLoaderData() as PettyCashFundData;
  const { syncStatus, isOfflinePostingBlocked, isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const location = useLocation();

  const [tab, setTab] = useState<'transactions' | 'reconciliations'>('transactions');
  const [replenishing, setReplenishing] = useState(false);
  const [recordingVoucher, setRecordingVoucher] = useState(false);
  const [returningCash, setReturningCash] = useState(false);
  const [handingOver, setHandingOver] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [editingFund, setEditingFund] = useState(false);
  const [receiptEntry, setReceiptEntry] = useState<PettyCashEntry | null>(null);
  const [editingEntry, setEditingEntry] = useState<PettyCashEntry | null>(null);
  const [editEntryDate, setEditEntryDate] = useState<Dayjs | null>(null);
  const [editEntryAmount, setEditEntryAmount] = useState('');
  const [editEntryDesc, setEditEntryDesc] = useState('');
  const [editEntryRef, setEditEntryRef] = useState('');
  const [editEntryNarration, setEditEntryNarration] = useState('');
  const [editEntryError, setEditEntryError] = useState<string | null>(null);
  const [savingEditEntry, setSavingEditEntry] = useState(false);
  const [deletingEntry, setDeletingEntry] = useState<PettyCashEntry | null>(null);
  const [deletingEntryBusy, setDeletingEntryBusy] = useState(false);
  const [confirmDeleteFund, setConfirmDeleteFund] = useState(false);
  const [deleteLinkedAccount, setDeleteLinkedAccount] = useState(true);
  const [deletingFund, setDeletingFund] = useState(false);
  const [deleteFundError, setDeleteFundError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    (location.state as { notice?: string } | null)?.notice ?? null,
  );

  const canManage = canManagePettyCashFund(company.role);
  const canRecord = canRecordPettyCash(company.role);
  const postingDisabled = Boolean(syncStatus?.offline) || isOfflinePostingBlocked;
  const otherActiveFunds = useMemo(
    () => allFunds.filter((f) => f.id !== fund.id && f.active),
    [allFunds, fund.id],
  );

  const assetLedgers = useMemo(() => ledgers.filter((l) => l.nature === 'asset'), [ledgers]);
  const expenseLedgers = useMemo(() => ledgers.filter((l) => l.nature === 'expense'), [ledgers]);
  const incomeOrExpenseLedgers = useMemo(
    () => ledgers.filter((l) => l.nature === 'income' || l.nature === 'expense'),
    [ledgers],
  );
  const activeCategories = useMemo(
    () => sortExpenseCategories(categories.filter((c) => c.active)),
    [categories],
  );

  const transactionColumns: GridColDef<PettyCashEntry>[] = [
    { field: 'entryNumber', headerName: 'Number', width: 130 },
    {
      field: 'entryDate',
      headerName: 'Date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'entryType',
      headerName: 'Type',
      width: 155,
      renderCell: ({ row }) => {
        if (row.entryType === 'expense') {
          const isTa = row.spendKind === 'self_ta';
          return (
            <Chip
              size="small"
              color={isTa ? 'secondary' : 'default'}
              variant="outlined"
              label={
                isTa
                  ? PETTY_CASH_SPEND_KIND_LABELS.self_ta
                  : PETTY_CASH_SPEND_KIND_LABELS.site_expense
              }
            />
          );
        }
        const chipColor =
          row.entryType === 'return' || row.entryType === 'transfer_out'
            ? 'warning'
            : row.entryType === 'transfer_in'
              ? 'success'
              : 'primary';
        const chipVariant =
          row.entryType === 'float' || row.entryType === 'replenishment' ? 'filled' : 'outlined';
        return (
          <Chip
            size="small"
            color={chipColor}
            variant={chipVariant}
            label={PETTY_CASH_ENTRY_TYPE_LABELS[row.entryType]}
          />
        );
      },
    },
    {
      field: 'accountSummary',
      headerName: 'Category / Source',
      width: 225,
      valueGetter: (_value, row) => {
        if (row.entryType === 'expense') {
          const catLabel = row.categoryName ?? (row.spendKind === 'self_ta' ? 'Self TA' : '');
          return `${catLabel}${row.expenseLedgerName ? ` · ${row.expenseLedgerName}` : ''}`;
        }
        if (row.entryType === 'return') {
          return `To ${row.sourceLedgerName ?? ''}${row.mode ? ` (${paymentModeLabel(row.mode)})` : ''}`;
        }
        if (row.entryType === 'transfer_out') {
          return `To ${row.counterpartyFundName ?? 'other fund'}`;
        }
        if (row.entryType === 'transfer_in') {
          return `From ${row.counterpartyFundName ?? 'other fund'}`;
        }
        return `${row.sourceLedgerName ?? ''}${row.mode ? ` (${paymentModeLabel(row.mode)})` : ''}`;
      },
    },
    {
      field: 'description',
      headerName: 'Description & payee',
      flex: 1,
      minWidth: 190,
      valueGetter: (_value, row) => {
        const parts = [row.description];
        if (row.payeeName) parts.push(row.payeeName);
        if (row.projectName) parts.push(row.projectName);
        if (row.clientName) parts.push(row.clientName);
        return parts.filter(Boolean).join(' · ');
      },
    },
    {
      field: 'billableStatus',
      headerName: 'Billability',
      width: 175,
      renderCell: ({ row }) =>
        row.entryType === 'expense' ? (
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <BillableStatusChip status={row.billableStatus} />
            {row.billedInvoiceId && row.billedInvoiceNumber ? (
              <Link
                component={RouterLink}
                to={`/c/${company.id}/invoices/${row.billedInvoiceId}`}
                onClick={(event) => event.stopPropagation()}
                variant="caption"
              >
                {row.billedInvoiceNumber}
              </Link>
            ) : null}
          </Stack>
        ) : (
          '—'
        ),
    },
    {
      field: 'receipts',
      headerName: 'Receipts',
      width: 120,
      sortable: false,
      renderCell: ({ row }) => {
        if (row.entryType !== 'expense') return '—';
        const docs = attachmentsByEntry[row.id] ?? [];
        return (
          <Button
            size="small"
            variant="text"
            startIcon={<AttachFileIcon fontSize="small" />}
            aria-label={`Receipts for ${row.entryNumber}`}
            onClick={(event) => {
              event.stopPropagation();
              setReceiptEntry(row);
            }}
          >
            {docs.length > 0 ? `${docs.length}` : 'Attach'}
          </Button>
        );
      },
    },
    {
      field: 'voucher',
      headerName: 'Voucher',
      width: 140,
      valueGetter: (_value, row) => row.voucher.number ?? '',
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={`/c/${company.id}/vouchers/${row.voucher.id}`}
          onClick={(event) => event.stopPropagation()}
        >
          {row.voucher.number}
        </Link>
      ),
    },
    {
      field: 'cashIn',
      headerName: 'Cash in',
      width: 135,
      type: 'number',
      valueGetter: (_value, row) =>
        row.entryType === 'float' ||
        row.entryType === 'replenishment' ||
        row.entryType === 'transfer_in'
          ? row.amountPaise
          : null,
      valueFormatter: (value: number | null) => (value === null ? '—' : formatPaise(value)),
    },
    {
      field: 'cashOut',
      headerName: 'Cash out',
      width: 135,
      type: 'number',
      valueGetter: (_value, row) =>
        row.entryType === 'expense' ||
        row.entryType === 'return' ||
        row.entryType === 'transfer_out'
          ? row.amountPaise
          : null,
      valueFormatter: (value: number | null) => (value === null ? '—' : formatPaise(value)),
    },
    ...(canManage
      ? [
          {
            field: 'actions',
            headerName: 'Actions',
            width: 96,
            sortable: false,
            renderCell: ({ row }: { row: PettyCashEntry }) =>
              row.billedInvoiceId ? null : (
                <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', height: '100%' }}>
                  <Tooltip title="Edit entry">
                    <IconButton
                      size="small"
                      aria-label={`Edit petty cash entry ${row.entryNumber}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setEditingEntry(row);
                        setEditEntryDate(dayjs(row.entryDate));
                        setEditEntryAmount((row.amountPaise / 100).toFixed(2));
                        setEditEntryDesc(row.description);
                        setEditEntryRef(row.reference);
                        setEditEntryNarration(row.narration);
                        setEditEntryError(null);
                      }}
                    >
                      <EditIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Delete entry">
                    <IconButton
                      size="small"
                      color="error"
                      aria-label={`Delete petty cash entry ${row.entryNumber}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setDeletingEntry(row);
                      }}
                    >
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Stack>
              ),
          } satisfies GridColDef<PettyCashEntry>,
        ]
      : []),
  ];

  const reconciliationColumns: GridColDef<PettyCashReconciliation>[] = [
    { field: 'reconciliationNumber', headerName: 'Number', width: 120 },
    {
      field: 'countDate',
      headerName: 'Count date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'expectedPaise',
      headerName: 'Expected',
      width: 140,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'countedPaise',
      headerName: 'Counted',
      width: 140,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'differencePaise',
      headerName: 'Difference',
      width: 140,
      type: 'number',
      valueFormatter: (value: number) => formatSignedPaise(value),
    },
    {
      field: 'status',
      headerName: 'Outcome',
      width: 125,
      renderCell: ({ value }) => {
        const status = value as PettyCashReconciliationStatus;
        return (
          <Chip
            size="small"
            {...reconciliationStatusChipProps(status)}
            label={PETTY_CASH_RECONCILIATION_STATUS_LABELS[status]}
          />
        );
      },
    },
    {
      field: 'adjustmentLedgerName',
      headerName: 'Adjustment ledger',
      width: 185,
      valueGetter: (_value, row) => row.adjustmentLedgerName ?? '—',
    },
    {
      field: 'voucher',
      headerName: 'Voucher',
      width: 145,
      valueGetter: (_value, row) => row.voucher?.number ?? '—',
      renderCell: ({ row }) =>
        row.voucher ? (
          <Link
            component={RouterLink}
            to={`/c/${company.id}/vouchers/${row.voucher.id}`}
            onClick={(event) => event.stopPropagation()}
          >
            {row.voucher.number}
          </Link>
        ) : (
          '—'
        ),
    },
    {
      field: 'notes',
      headerName: 'Notes',
      flex: 1,
      minWidth: 160,
      valueGetter: (_value, row) => row.notes || '—',
    },
  ];

  const activeReceiptDocs = receiptEntry ? (attachmentsByEntry[receiptEntry.id] ?? []) : [];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <Box>
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(`/c/${company.id}/petty-cash`)}
            sx={{ mb: 1 }}
          >
            All petty cash funds
          </Button>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { md: 'center' } }}
          >
            <Box sx={{ minWidth: 0 }}>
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
                  {fund.name}
                </Typography>
                <Chip
                  aria-label="Fund status"
                  color={fund.active ? 'success' : 'default'}
                  variant={fund.active ? 'filled' : 'outlined'}
                  label={fund.active ? 'Active' : 'Inactive'}
                />
                {fund.allowOverspend && (
                  <Chip size="small" color="info" variant="outlined" label="Overspend allowed" />
                )}
              </Stack>
              <PageHelpLine />
            </Box>

            <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
              {canManage && (
                <>
                  <Button
                    variant="outlined"
                    startIcon={<EditIcon />}
                    disabled={Boolean(syncStatus?.offline) || isOfflineReadOnly}
                    onClick={() => setEditingFund(true)}
                  >
                    Edit fund
                  </Button>
                  <Button
                    variant="outlined"
                    color="error"
                    startIcon={<DeleteOutlineIcon />}
                    disabled={Boolean(syncStatus?.offline) || isOfflineReadOnly}
                    onClick={() => {
                      setDeleteFundError(null);
                      setConfirmDeleteFund(true);
                    }}
                  >
                    Delete fund
                  </Button>
                </>
              )}
              {canRecord && fund.active && (
                <>
                  <Button
                    variant="outlined"
                    startIcon={<AccountBalanceWalletIcon />}
                    disabled={postingDisabled}
                    onClick={() => setReplenishing(true)}
                  >
                    Issue float / Replenish
                  </Button>
                  <Button
                    variant="contained"
                    startIcon={<PostAddIcon />}
                    disabled={postingDisabled}
                    onClick={() => setRecordingVoucher(true)}
                  >
                    New petty cash voucher
                  </Button>
                  <Button
                    variant="outlined"
                    startIcon={<ReplyIcon />}
                    disabled={postingDisabled || fund.expectedBalancePaise <= 0}
                    onClick={() => setReturningCash(true)}
                  >
                    Return cash
                  </Button>
                  {otherActiveFunds.length > 0 && (
                    <Button
                      variant="outlined"
                      startIcon={<SwapHorizIcon />}
                      disabled={postingDisabled}
                      onClick={() => setHandingOver(true)}
                    >
                      Handover cash
                    </Button>
                  )}
                  <Button
                    variant="outlined"
                    startIcon={<CalculateIcon />}
                    disabled={postingDisabled}
                    onClick={() => setReconciling(true)}
                  >
                    Reconcile cash count
                  </Button>
                </>
              )}
            </Stack>
          </Stack>
        </Box>

        {fund.expectedBalancePaise < 0 && (
          <Alert severity="error" aria-label="Due to holder banner">
            Due to {fund.custodianName}: {formatPaise(Math.abs(fund.expectedBalancePaise))} (spent
            out of pocket; top up to clear)
          </Alert>
        )}

        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
          <Grid container spacing={2.5}>
            <BalanceCard label="Authorized float" value={formatPaise(fund.authorizedFloatPaise)} />
            <BalanceCard
              label="Floats & replenishments"
              value={formatPaise(fund.totalFloatsAndReplenishmentsPaise)}
            />
            <BalanceCard label="Petty cash vouchers" value={formatPaise(fund.totalVouchersPaise)} />
            <BalanceCard
              label="Count adjustments"
              value={formatSignedPaise(fund.totalAdjustmentsPaise)}
            />
            <BalanceCard
              label="Expected cash balance"
              value={formatPaise(fund.expectedBalancePaise)}
              highlight
            />
          </Grid>
        </Paper>

        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
          <Grid container spacing={2.5}>
            <Detail label="Custodian">
              <Link component={RouterLink} to={`/c/${company.id}/parties/${fund.custodianId}`}>
                {pettyCashCustodianLabel(fund)}
              </Link>
            </Detail>
            <Detail label="Petty cash ledger">
              <Link component={RouterLink} to={`/c/${company.id}/ledgers/${fund.ledgerId}`}>
                {fund.ledgerName}
              </Link>
            </Detail>
            <Detail label="Cash Position">
              <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
                <Link component={RouterLink} to={`/c/${company.id}/cash-position`}>
                  View in Cash Position
                </Link>
                <Link component={RouterLink} to={`/c/${company.id}/banking?type=petty_cash`}>
                  Cash &amp; Bank Accounts
                </Link>
              </Stack>
            </Detail>
            <Detail label="Imprest top-up needed">
              {formatPaise(fund.imprestTopUpNeededPaise)}
            </Detail>
            <Detail label="Last reconciled">
              {fund.lastReconciledDate
                ? `${formatIsoDate(fund.lastReconciledDate)} (${formatPaise(fund.lastCountedPaise ?? 0)} counted)`
                : 'Not reconciled yet'}
            </Detail>
            <Detail label="Site expenses">
              {formatPaise(fund.totalSiteExpensesPaise ?? fund.totalVouchersPaise)}
            </Detail>
            <Detail label="Self TA">{formatPaise(fund.totalSelfTaPaise ?? 0)}</Detail>
            {(fund.totalReturnsPaise ?? 0) > 0 && (
              <Detail label="Cash returned">{formatPaise(fund.totalReturnsPaise ?? 0)}</Detail>
            )}
            {((fund.totalTransfersInPaise ?? 0) > 0 || (fund.totalTransfersOutPaise ?? 0) > 0) && (
              <Detail label="Handovers">
                {`+${formatPaise(fund.totalTransfersInPaise ?? 0)} / −${formatPaise(fund.totalTransfersOutPaise ?? 0)}`}
              </Detail>
            )}
            {(fund.dueToHolderPaise ?? 0) > 0 && (
              <Detail label="Due to holder">
                <Typography component="span" color="error.main" sx={{ fontWeight: 600 }}>
                  {formatPaise(fund.dueToHolderPaise ?? 0)}
                </Typography>
              </Detail>
            )}
            {fund.projectName && <Detail label="Default project">{fund.projectName}</Detail>}
            {fund.siteName && <Detail label="Default site">{fund.siteName}</Detail>}
            {fund.departmentName && (
              <Detail label="Default department">{fund.departmentName}</Detail>
            )}
          </Grid>
        </Paper>

        <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
          <Box sx={{ borderBottom: 1, borderColor: 'divider', px: { xs: 1, sm: 2 } }}>
            <Tabs
              value={tab}
              onChange={(_event, next: 'transactions' | 'reconciliations') => setTab(next)}
              aria-label="Petty cash fund sections"
              variant="scrollable"
              scrollButtons="auto"
            >
              <Tab value="transactions" label={`Transactions (${fund.entries.length})`} />
              <Tab
                value="reconciliations"
                label={`Cash-count reconciliations (${fund.reconciliations.length})`}
              />
            </Tabs>
          </Box>

          {tab === 'transactions' ? (
            <DataGrid
              aria-label="Petty cash transactions"
              rows={fund.entries}
              columns={transactionColumns}
              autoHeight
              disableVirtualization
              disableRowSelectionOnClick
              hideFooter={fund.entries.length <= 25}
              localeText={{ noRowsLabel: 'No petty cash transactions recorded yet.' }}
              sx={{ border: 0 }}
            />
          ) : (
            <DataGrid
              aria-label="Cash-count reconciliations"
              rows={fund.reconciliations}
              columns={reconciliationColumns}
              autoHeight
              disableVirtualization
              disableRowSelectionOnClick
              hideFooter={fund.reconciliations.length <= 25}
              localeText={{ noRowsLabel: 'No physical cash counts recorded yet.' }}
              sx={{ border: 0 }}
            />
          )}
        </Paper>

        <RecordHistory entries={history} />
      </Stack>

      {replenishing && (
        <ReplenishPettyCashDialog
          companyId={company.id}
          fund={fund}
          assetLedgers={assetLedgers}
          onClose={() => setReplenishing(false)}
          onSaved={async (message) => {
            setReplenishing(false);
            await revalidator.revalidate();
            setNotice(message);
          }}
        />
      )}

      {recordingVoucher && (
        <NewPettyCashVoucherDialog
          companyId={company.id}
          fund={fund}
          categories={activeCategories}
          expenseLedgers={expenseLedgers}
          clients={clients}
          departments={departments}
          projects={projects}
          sites={sites}
          onClose={() => setRecordingVoucher(false)}
          onSaved={async (message) => {
            setRecordingVoucher(false);
            await revalidator.revalidate();
            setNotice(message);
          }}
        />
      )}

      {reconciling && (
        <ReconcilePettyCashDialog
          companyId={company.id}
          fund={fund}
          expenseLedgers={expenseLedgers}
          incomeOrExpenseLedgers={incomeOrExpenseLedgers}
          onClose={() => setReconciling(false)}
          onSaved={async (message) => {
            setReconciling(false);
            setTab('reconciliations');
            await revalidator.revalidate();
            setNotice(message);
          }}
        />
      )}

      {returningCash && (
        <ReturnPettyCashDialog
          companyId={company.id}
          fund={fund}
          assetLedgers={assetLedgers}
          onClose={() => setReturningCash(false)}
          onSaved={async (message) => {
            setReturningCash(false);
            await revalidator.revalidate();
            setNotice(message);
          }}
        />
      )}

      {handingOver && (
        <HandoverPettyCashDialog
          companyId={company.id}
          fund={fund}
          otherActiveFunds={otherActiveFunds}
          onClose={() => setHandingOver(false)}
          onSaved={async (message) => {
            setHandingOver(false);
            await revalidator.revalidate();
            setNotice(message);
          }}
        />
      )}

      {editingFund && (
        <EditPettyCashFundDialog
          companyId={company.id}
          fund={fund}
          otherFunds={allFunds.filter((f) => f.id !== fund.id)}
          employees={employees.filter((e) => e.active || e.id === fund.custodianId)}
          assetLedgers={assetLedgers}
          departments={departments}
          projects={projects}
          sites={sites}
          onClose={() => setEditingFund(false)}
          onSaved={async () => {
            setEditingFund(false);
            await revalidator.revalidate();
            setNotice('Petty cash fund updated.');
          }}
        />
      )}

      {receiptEntry && (
        <Dialog
          open
          onClose={() => setReceiptEntry(null)}
          aria-labelledby="petty-cash-receipts-title"
          fullWidth
          maxWidth="md"
        >
          <DialogTitle id="petty-cash-receipts-title">
            Receipts for {receiptEntry.entryNumber}
          </DialogTitle>
          <DialogContent>
            <Box sx={{ pt: 1 }}>
              <AttachmentsSection
                title="Petty cash voucher receipts"
                description={`Supporting cash slips and bills for ${receiptEntry.entryNumber} (${receiptEntry.description}).`}
                tableLabel="Petty cash voucher receipts"
                documents={activeReceiptDocs}
                canUpload={canRecord && !postingDisabled}
                defaultCategory="receipt"
                enablePhotoCapture
                upload={(upload) =>
                  uploadPettyCashVoucherAttachment(company.id, fund.id, receiptEntry.id, upload)
                }
                fetchContent={(attachmentId) =>
                  getPettyCashVoucherAttachmentContent(
                    company.id,
                    fund.id,
                    receiptEntry.id,
                    attachmentId,
                  )
                }
              />
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setReceiptEntry(null)}>Close</Button>
          </DialogActions>
        </Dialog>
      )}

      <Dialog
        open={Boolean(editingEntry)}
        onClose={() => !savingEditEntry && setEditingEntry(null)}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>Edit petty cash entry {editingEntry?.entryNumber}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {editEntryError && <Alert severity="error">{editEntryError}</Alert>}
            <DatePicker
              label="Entry date"
              value={editEntryDate}
              onChange={setEditEntryDate}
              format="DD/MM/YYYY"
              slotProps={{ textField: { fullWidth: true, required: true } }}
            />
            <TextField
              label="Amount (₹)"
              value={editEntryAmount}
              onChange={(e) => setEditEntryAmount(e.target.value)}
              fullWidth
              slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
            />
            <TextField
              label="Description"
              value={editEntryDesc}
              onChange={(e) => setEditEntryDesc(e.target.value)}
              fullWidth
            />
            <TextField
              label="Reference"
              value={editEntryRef}
              onChange={(e) => setEditEntryRef(e.target.value)}
              fullWidth
            />
            <TextField
              label="Narration"
              value={editEntryNarration}
              onChange={(e) => setEditEntryNarration(e.target.value)}
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditingEntry(null)} disabled={savingEditEntry}>
            Cancel
          </Button>
          <Button
            variant="contained"
            disabled={savingEditEntry}
            onClick={async () => {
              if (!editingEntry) return;
              const entryDate = editEntryDate?.isValid() ? editEntryDate.format('YYYY-MM-DD') : '';
              const amountPaise = rupeesToPaise(editEntryAmount);
              if (!entryDate || !Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
                setEditEntryError('Enter a valid date and positive amount.');
                return;
              }
              setSavingEditEntry(true);
              setEditEntryError(null);
              try {
                await updatePettyCashVoucher(company.id, fund.id, editingEntry.id, {
                  entryDate,
                  amountPaise,
                  description: editEntryDesc.trim(),
                  reference: editEntryRef.trim(),
                  narration: editEntryNarration.trim(),
                });
                setEditingEntry(null);
                setNotice('Petty cash entry updated.');
                await revalidator.revalidate();
              } catch (err) {
                setEditEntryError(err instanceof ApiError ? err.message : UNREACHABLE);
              } finally {
                setSavingEditEntry(false);
              }
            }}
          >
            {savingEditEntry ? 'Saving…' : 'Save changes'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={Boolean(deletingEntry)}
        onClose={() => !deletingEntryBusy && setDeletingEntry(null)}
      >
        <DialogTitle>Delete petty cash entry?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Permanently delete petty cash entry {deletingEntry?.entryNumber} (
            {deletingEntry ? formatPaise(deletingEntry.amountPaise) : ''}) and its posted voucher?
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeletingEntry(null)} disabled={deletingEntryBusy}>
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            disabled={deletingEntryBusy}
            onClick={async () => {
              if (!deletingEntry) return;
              setDeletingEntryBusy(true);
              try {
                await deletePettyCashVoucher(company.id, fund.id, deletingEntry.id);
                setDeletingEntry(null);
                setNotice('Petty cash entry deleted.');
                await revalidator.revalidate();
              } catch (err) {
                setNotice(err instanceof ApiError ? err.message : UNREACHABLE);
                setDeletingEntry(null);
              } finally {
                setDeletingEntryBusy(false);
              }
            }}
          >
            {deletingEntryBusy ? 'Deleting…' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={confirmDeleteFund}
        onClose={() => !deletingFund && setConfirmDeleteFund(false)}
        aria-labelledby="delete-petty-cash-fund-title"
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle id="delete-petty-cash-fund-title">Delete {fund.name}?</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            {deleteFundError && <Alert severity="error">{deleteFundError}</Alert>}
            <DialogContentText>
              Unused petty cash funds with no entries or cash count reconciliations can be
              permanently deleted. Otherwise, edit the fund and set its status to Inactive.
            </DialogContentText>
            <FormControlLabel
              control={
                <Checkbox
                  checked={deleteLinkedAccount}
                  onChange={(event) => setDeleteLinkedAccount(event.target.checked)}
                />
              }
              label={`Also remove unused Cash & Bank account and ledger "${fund.ledgerName}"`}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDeleteFund(false)} disabled={deletingFund}>
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            disabled={deletingFund}
            onClick={async () => {
              setDeletingFund(true);
              setDeleteFundError(null);
              try {
                await deletePettyCashFund(company.id, fund.id, {
                  deleteAccount: deleteLinkedAccount,
                });
                navigate(`/c/${company.id}/petty-cash`, { replace: true });
              } catch (err) {
                setDeleteFundError(err instanceof ApiError ? err.message : UNREACHABLE);
                setDeletingFund(false);
              }
            }}
          >
            {deletingFund ? 'Deleting…' : 'Delete fund'}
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

function ReplenishPettyCashDialog({
  companyId,
  fund,
  assetLedgers,
  onClose,
  onSaved,
}: {
  companyId: string;
  fund: PettyCashFund;
  assetLedgers: Ledger[];
  onClose: () => void;
  onSaved: (notice: string) => Promise<void>;
}) {
  const hasPriorTopUps = fund.entries.some(
    (e) => e.entryType === 'float' || e.entryType === 'replenishment',
  );
  const sourceLedgers = useMemo(
    () => filterCashAndBankLedgers(assetLedgers).filter((l) => l.id !== fund.ledgerId),
    [assetLedgers, fund.ledgerId],
  );

  const [entryType, setEntryType] = useState<'float' | 'replenishment'>(
    hasPriorTopUps ? 'replenishment' : 'float',
  );
  const [entryDate, setEntryDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [amountText, setAmountText] = useState(() =>
    !hasPriorTopUps
      ? formatRupeeInput(fund.authorizedFloatPaise)
      : fund.imprestTopUpNeededPaise > 0
        ? formatRupeeInput(fund.imprestTopUpNeededPaise)
        : '',
  );
  const [mode, setMode] = useState<PaymentMode>('bank_transfer');
  const [reference, setReference] = useState('');
  const [sourceLedger, setSourceLedger] = useState<Ledger | null>(null);
  const [narration, setNarration] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function handleSave() {
    const parsedAmount = amountText.trim() ? rupeesToPaise(amountText) : 0;
    const input: PettyCashReplenishmentInput = {
      entryType,
      entryDate: entryDate?.isValid() ? entryDate.format('YYYY-MM-DD') : '',
      amountPaise: parsedAmount,
      mode,
      reference: reference.trim(),
      sourceLedgerId: sourceLedger?.id ?? '',
      narration: narration.trim(),
    };

    const fieldErrors = validatePettyCashReplenishment(input, {
      fundLedgerId: fund.ledgerId,
      fundActive: fund.active,
      sourceLedger: sourceLedger ?? undefined,
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setBusy(true);
    setErrors({});
    try {
      await recordPettyCashReplenishment(companyId, fund.id, input);
      await onSaved(
        entryType === 'float'
          ? `Issued ${formatPaise(parsedAmount)} initial petty cash float.`
          : `Recorded ${formatPaise(parsedAmount)} petty cash replenishment.`,
      );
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
      aria-labelledby="replenish-petty-cash-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="replenish-petty-cash-title">Issue float / Replenish</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            Transfer cash into {fund.name} ({fund.ledgerName}). Posting creates a balanced payment
            voucher debiting {fund.ledgerName} and crediting the selected cash or bank ledger.
          </DialogContentText>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              select
              label="Movement type"
              value={entryType}
              onChange={(event) => setEntryType(event.target.value as 'float' | 'replenishment')}
              sx={{ minWidth: { sm: 185 } }}
            >
              <MenuItem value="float">Initial float</MenuItem>
              <MenuItem value="replenishment">Replenishment</MenuItem>
            </TextField>

            <DatePicker
              label="Transfer date"
              value={entryDate}
              onChange={setEntryDate}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  required: true,
                  error: Boolean(errors.entryDate),
                  helperText: errors.entryDate,
                  sx: { flex: 1 },
                },
              }}
            />
          </Stack>

          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ alignItems: { sm: 'flex-start' } }}
          >
            <TextField
              label="Amount (₹)"
              required
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
              error={Boolean(errors.amountPaise)}
              helperText={
                errors.amountPaise ??
                `Authorized float: ${formatPaise(fund.authorizedFloatPaise)} · Current balance: ${formatPaise(fund.expectedBalancePaise)}`
              }
              sx={{ flex: 1 }}
            />
            {fund.imprestTopUpNeededPaise > 0 && (
              <Button
                variant="text"
                size="small"
                onClick={() => setAmountText(formatRupeeInput(fund.imprestTopUpNeededPaise))}
                sx={{ mt: { sm: 1 } }}
              >
                Top up to float ({formatPaise(fund.imprestTopUpNeededPaise)})
              </Button>
            )}
          </Stack>

          <Autocomplete
            options={sourceLedgers}
            noOptionsText={NO_CASH_BANK_LEDGER_TEXT}
            value={sourceLedger}
            onChange={(_event, next) => setSourceLedger(next)}
            getOptionLabel={(option) => option.name}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Paid from (cash or bank ledger)"
                required
                error={Boolean(errors.sourceLedgerId)}
                helperText={errors.sourceLedgerId}
              />
            )}
          />

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              select
              label="Payment mode"
              value={mode}
              onChange={(event) => setMode(event.target.value as PaymentMode)}
              error={Boolean(errors.mode)}
              helperText={errors.mode}
              sx={{ minWidth: { sm: 185 } }}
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
              sx={{ flex: 1 }}
            />
          </Stack>

          <TextField
            label="Narration"
            multiline
            minRows={2}
            value={narration}
            onChange={(event) => setNarration(event.target.value)}
            error={Boolean(errors.narration)}
            helperText={errors.narration}
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void handleSave()} disabled={busy}>
          {entryType === 'float' ? 'Issue float' : 'Record replenishment'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function NewPettyCashVoucherDialog({
  companyId,
  fund,
  categories,
  expenseLedgers,
  clients,
  departments,
  projects,
  sites,
  onClose,
  onSaved,
}: {
  companyId: string;
  fund: PettyCashFund;
  categories: ExpenseCategory[];
  expenseLedgers: Ledger[];
  clients: Party[];
  departments: DimensionValue[];
  projects: Project[];
  sites: DimensionValue[];
  onClose: () => void;
  onSaved: (notice: string) => Promise<void>;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [spendKind, setSpendKind] = useState<PettyCashSpendKind>('site_expense');
  const [entryDate, setEntryDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [category, setCategory] = useState<ExpenseCategory | null>(null);
  const [expenseLedgerId, setExpenseLedgerId] = useState<string>('');
  const [departmentId, setDepartmentId] = useState<string | null>(fund.departmentId);
  const [projectId, setProjectId] = useState<string | null>(fund.projectId);
  const [siteId, setSiteId] = useState<string | null>(fund.siteId);
  const [costCategory, setCostCategory] = useState<ProjectCostCategory | ''>('');
  const [billableStatus, setBillableStatus] = useState<BillableStatus>('non_billable');
  const [clientId, setClientId] = useState<string | null>(null);
  const [amountText, setAmountText] = useState('');
  const [description, setDescription] = useState('');
  const [payeeName, setPayeeName] = useState('');
  const [reference, setReference] = useState('');
  const [narration, setNarration] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const selectedLedger = useMemo(
    () => expenseLedgers.find((l) => l.id === expenseLedgerId) ?? null,
    [expenseLedgers, expenseLedgerId],
  );
  const selectedDepartment = useMemo(
    () => departments.find((d) => d.id === departmentId) ?? null,
    [departments, departmentId],
  );
  const selectedProject = useMemo(
    () => projects.find((p) => p.id === projectId) ?? null,
    [projects, projectId],
  );
  const selectedSite = useMemo(() => sites.find((s) => s.id === siteId) ?? null, [sites, siteId]);
  const selectedClient = useMemo(
    () => clients.find((c) => c.id === clientId) ?? null,
    [clients, clientId],
  );

  const parsedAmountPreview = useMemo(() => {
    if (!amountText.trim()) return 0;
    const val = rupeesToPaise(amountText);
    return Number.isInteger(val) && val > 0 ? val : 0;
  }, [amountText]);
  const projectedBalancePaise = fund.expectedBalancePaise - parsedAmountPreview;

  function handleSpendKindChange(nextKind: PettyCashSpendKind) {
    setSpendKind(nextKind);
    setErrors((curr) => ({ ...curr, spendKind: '', categoryId: '', expenseLedgerId: '' }));
    if (nextKind === 'self_ta') {
      if (!expenseLedgerId) {
        const travelLedger = defaultTravelExpenseLedger(expenseLedgers);
        if (travelLedger) setExpenseLedgerId(travelLedger.id);
      }
      if (!payeeName.trim()) {
        setPayeeName(fund.custodianName);
      }
      if (!costCategory && projectId) {
        setCostCategory('travel');
      }
    } else if (payeeName.trim() === fund.custodianName) {
      setPayeeName('');
    }
  }

  function handleCategoryChange(next: ExpenseCategory | null) {
    const updated = applyPettyCashVoucherCategoryDefaults(
      next,
      { expenseLedgerId, departmentId, projectId, siteId },
      category,
      {
        departmentId: fund.departmentId,
        projectId: fund.projectId,
        siteId: fund.siteId,
      },
    );
    setCategory(next);
    setExpenseLedgerId(updated.expenseLedgerId);
    setDepartmentId(updated.departmentId);
    setProjectId(updated.projectId);
    setSiteId(updated.siteId);
    setErrors((curr) => ({ ...curr, categoryId: '', expenseLedgerId: '' }));
  }

  async function handleSave() {
    const parsedAmount = amountText.trim() ? rupeesToPaise(amountText) : 0;
    const input: PettyCashVoucherInput = {
      entryDate: entryDate?.isValid() ? entryDate.format('YYYY-MM-DD') : '',
      spendKind,
      categoryId: category?.id ?? null,
      expenseLedgerId,
      amountPaise: parsedAmount,
      payeeName: payeeName.trim(),
      description: description.trim(),
      reference: reference.trim(),
      narration: narration.trim(),
      departmentId,
      projectId,
      siteId,
      costCategory: costCategory || null,
      billableStatus,
      clientId: billableStatus === 'non_billable' ? null : clientId,
    };

    const fieldErrors = validatePettyCashVoucher(input, {
      fundLedgerId: fund.ledgerId,
      fundActive: fund.active,
      categoryActive: category?.active,
      expenseLedger: selectedLedger ?? undefined,
      availableBalancePaise: fund.expectedBalancePaise,
      allowOverspend: Boolean(fund.allowOverspend),
    });

    if (receiptFile) {
      const uploadProblems = validateDocumentUpload({
        category: 'receipt',
        fileName: receiptFile.name,
        sizeBytes: receiptFile.size,
      });
      if (uploadProblems.file) {
        fieldErrors.receiptFile = uploadProblems.file;
      }
    }

    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setBusy(true);
    setErrors({});
    try {
      const { entry } = await recordPettyCashVoucher(companyId, fund.id, input);
      if (receiptFile) {
        await uploadPettyCashVoucherAttachment(companyId, fund.id, entry.id, {
          category: 'receipt',
          fileName: receiptFile.name,
          contentType: receiptFile.type,
          dataBase64: await readBase64(receiptFile),
        });
      }
      await onSaved(
        `Posted petty cash voucher ${entry.entryNumber} (${formatPaise(parsedAmount)}).`,
      );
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
      aria-labelledby="new-petty-cash-voucher-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="new-petty-cash-voucher-title">New petty cash voucher</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            Record a petty cash disbursement from {fund.name} (available:{' '}
            {formatPaise(fund.expectedBalancePaise)}). Choose Site expense or Self TA.
          </DialogContentText>

          <ToggleButtonGroup
            exclusive
            size="small"
            color="primary"
            aria-label="Spend type"
            value={spendKind}
            onChange={(_event, next: PettyCashSpendKind | null) => {
              if (next) handleSpendKindChange(next);
            }}
          >
            <ToggleButton value="site_expense">Site expense</ToggleButton>
            <ToggleButton value="self_ta">Self TA</ToggleButton>
          </ToggleButtonGroup>

          {fund.allowOverspend && parsedAmountPreview > 0 && projectedBalancePaise < 0 && (
            <Alert severity="info">
              This spend exceeds cash in hand. Resulting due to {fund.custodianName}:{' '}
              {formatPaise(Math.abs(projectedBalancePaise))}.
            </Alert>
          )}

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <DatePicker
              label="Voucher date"
              value={entryDate}
              onChange={setEntryDate}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  required: true,
                  error: Boolean(errors.entryDate),
                  helperText: errors.entryDate,
                  sx: { flex: 1 },
                },
              }}
            />
            <TextField
              label="Amount (₹)"
              required
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
              error={Boolean(errors.amountPaise)}
              helperText={
                errors.amountPaise ?? `Available cash: ${formatPaise(fund.expectedBalancePaise)}`
              }
              sx={{ flex: 1 }}
            />
          </Stack>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <Autocomplete
              options={categories}
              value={category}
              onChange={(_event, next) => handleCategoryChange(next)}
              getOptionLabel={(option) => option.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              sx={{ flex: 1 }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Expense category"
                  required={spendKind !== 'self_ta'}
                  error={Boolean(errors.categoryId)}
                  helperText={
                    errors.categoryId ??
                    (spendKind === 'self_ta' ? 'Optional for Self TA' : undefined)
                  }
                />
              )}
            />

            <Autocomplete
              options={expenseLedgers}
              value={selectedLedger}
              onChange={(_event, next) => {
                setExpenseLedgerId(next?.id ?? '');
                setErrors((curr) => ({ ...curr, expenseLedgerId: '' }));
              }}
              getOptionLabel={(option) => option.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              sx={{ flex: 1 }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Expense ledger"
                  required
                  error={Boolean(errors.expenseLedgerId)}
                  helperText={errors.expenseLedgerId}
                />
              )}
            />
          </Stack>

          <TextField
            label="Description"
            required
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            error={Boolean(errors.description)}
            helperText={errors.description ?? 'What the petty cash was spent on'}
          />

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Payee"
              value={payeeName}
              onChange={(event) => setPayeeName(event.target.value)}
              error={Boolean(errors.payeeName)}
              helperText={errors.payeeName}
              sx={{ flex: 1 }}
            />
            <TextField
              label="Slip / reference no."
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              error={Boolean(errors.reference)}
              helperText={errors.reference}
              sx={{ flex: 1 }}
            />
          </Stack>

          {(projects.length > 0 ||
            sites.length > 0 ||
            departments.length > 0 ||
            billableStatus === 'billable') && (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              {(projects.length > 0 || billableStatus === 'billable') && (
                <Autocomplete
                  options={projects}
                  value={selectedProject}
                  onChange={(_event, next) => {
                    setProjectId(next?.id ?? null);
                    setErrors((curr) => ({ ...curr, projectId: '' }));
                  }}
                  getOptionLabel={(option) => option.name}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flex: 1 }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Project"
                      required={billableStatus === 'billable'}
                      error={Boolean(errors.projectId)}
                      helperText={errors.projectId}
                    />
                  )}
                />
              )}
              {sites.length > 0 && (
                <Autocomplete
                  options={sites}
                  value={selectedSite}
                  onChange={(_event, next) => setSiteId(next?.id ?? null)}
                  getOptionLabel={(option) => `${option.code} · ${option.name}`}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flex: 1 }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Site"
                      error={Boolean(errors.siteId)}
                      helperText={errors.siteId}
                    />
                  )}
                />
              )}
              {departments.length > 0 && (
                <Autocomplete
                  options={departments}
                  value={selectedDepartment}
                  onChange={(_event, next) => setDepartmentId(next?.id ?? null)}
                  getOptionLabel={(option) => `${option.code} · ${option.name}`}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flex: 1 }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Department"
                      error={Boolean(errors.departmentId)}
                      helperText={errors.departmentId}
                    />
                  )}
                />
              )}
            </Stack>
          )}

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              select
              label="Cost category"
              value={costCategory}
              onChange={(event) => setCostCategory(event.target.value as ProjectCostCategory | '')}
              error={Boolean(errors.costCategory)}
              helperText={errors.costCategory}
              sx={{ flex: 1 }}
            >
              <MenuItem value="">Auto (category / ledger)</MenuItem>
              {PROJECT_COST_CATEGORIES.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>

            <TextField
              select
              label="Billable status"
              value={billableStatus}
              onChange={(event) => {
                const nextStatus = event.target.value as BillableStatus;
                setBillableStatus(nextStatus);
                if (nextStatus === 'non_billable') {
                  setClientId(null);
                }
                setErrors((curr) => ({
                  ...curr,
                  billableStatus: '',
                  projectId: '',
                  clientId: '',
                }));
              }}
              error={Boolean(errors.billableStatus)}
              helperText={errors.billableStatus}
              sx={{ flex: 1 }}
            >
              {BILLABLE_STATUS_OPTIONS.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>

            <Autocomplete
              options={clients}
              value={selectedClient}
              onChange={(_event, next) => {
                setClientId(next?.id ?? null);
                setErrors((curr) => ({ ...curr, clientId: '' }));
              }}
              getOptionLabel={partyLabel}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              sx={{ flex: 1 }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Client"
                  required={billableStatus === 'billable'}
                  error={Boolean(errors.clientId)}
                  helperText={errors.clientId}
                />
              )}
            />
          </Stack>

          <Box>
            <Stack
              direction="row"
              spacing={1.5}
              useFlexGap
              sx={{ alignItems: 'center', flexWrap: 'wrap' }}
            >
              <Button
                component="label"
                variant="outlined"
                size="small"
                startIcon={<AttachFileIcon />}
                disabled={busy}
                sx={{ maxWidth: '100%' }}
              >
                {receiptFile ? receiptFile.name : 'Attach receipt (optional)'}
                <input
                  ref={fileInputRef}
                  hidden
                  type="file"
                  aria-label="Receipt file"
                  accept={DOCUMENT_EXTENSIONS.map((ext) => `.${ext}`).join(',')}
                  onChange={(event) => {
                    setReceiptFile(event.target.files?.[0] ?? null);
                    setErrors((curr) => ({ ...curr, receiptFile: '' }));
                  }}
                />
              </Button>
              {receiptFile && (
                <Button
                  size="small"
                  onClick={() => {
                    setReceiptFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                >
                  Clear
                </Button>
              )}
            </Stack>
            {errors.receiptFile && (
              <Typography variant="caption" color="error">
                {errors.receiptFile}
              </Typography>
            )}
          </Box>

          <TextField
            label="Narration"
            multiline
            minRows={2}
            value={narration}
            onChange={(event) => setNarration(event.target.value)}
            error={Boolean(errors.narration)}
            helperText={errors.narration}
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void handleSave()} disabled={busy}>
          Post petty cash voucher
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function ReconcilePettyCashDialog({
  companyId,
  fund,
  expenseLedgers,
  incomeOrExpenseLedgers,
  onClose,
  onSaved,
}: {
  companyId: string;
  fund: PettyCashFund;
  expenseLedgers: Ledger[];
  incomeOrExpenseLedgers: Ledger[];
  onClose: () => void;
  onSaved: (notice: string) => Promise<void>;
}) {
  const [countDate, setCountDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [countedText, setCountedText] = useState('');
  const [adjustmentLedger, setAdjustmentLedger] = useState<Ledger | null>(null);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const parsedCountedPaise = useMemo(() => {
    if (!countedText.trim()) return null;
    const val = rupeesToPaise(countedText);
    return Number.isInteger(val) && val >= 0 ? val : null;
  }, [countedText]);

  const liveDiff = useMemo(() => {
    if (parsedCountedPaise === null) return null;
    return computePettyCashCountDifference(fund.expectedBalancePaise, parsedCountedPaise);
  }, [fund.expectedBalancePaise, parsedCountedPaise]);

  const eligibleAdjustmentLedgers = useMemo(() => {
    if (!liveDiff || liveDiff.status === 'balanced') return [];
    return liveDiff.status === 'shortage' ? expenseLedgers : incomeOrExpenseLedgers;
  }, [liveDiff, expenseLedgers, incomeOrExpenseLedgers]);

  async function handleSave() {
    const countedPaise = countedText.trim() ? rupeesToPaise(countedText) : Number.NaN;
    const input: PettyCashReconciliationInput = {
      countDate: countDate?.isValid() ? countDate.format('YYYY-MM-DD') : '',
      countedPaise,
      adjustmentLedgerId:
        liveDiff && liveDiff.differencePaise !== 0 ? (adjustmentLedger?.id ?? null) : null,
      notes: notes.trim(),
    };

    const fieldErrors = validatePettyCashReconciliation(input, {
      fundLedgerId: fund.ledgerId,
      expectedPaise: fund.expectedBalancePaise,
      adjustmentLedger: adjustmentLedger ?? undefined,
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setBusy(true);
    setErrors({});
    try {
      await recordPettyCashReconciliation(companyId, fund.id, input);
      const diff = computePettyCashCountDifference(fund.expectedBalancePaise, countedPaise);
      const summary =
        diff.status === 'balanced'
          ? `Recorded balanced cash count (${formatPaise(countedPaise)}).`
          : `Recorded cash count with ${formatPaise(diff.absDifferencePaise)} ${diff.status} posted to ${adjustmentLedger!.name}.`;
      await onSaved(summary);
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
      aria-labelledby="reconcile-petty-cash-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="reconcile-petty-cash-title">Reconcile cash count</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <Box sx={{ flex: 1 }}>
                <Typography variant="body2" color="text.secondary">
                  Expected cash balance
                </Typography>
                <Typography variant="h6" component="p" aria-label="Dialog expected cash balance">
                  {formatPaise(fund.expectedBalancePaise)}
                </Typography>
              </Box>
              <Box sx={{ flex: 1 }}>
                <Typography variant="body2" color="text.secondary">
                  Difference
                </Typography>
                <Typography variant="h6" component="p" aria-label="Dialog cash difference">
                  {liveDiff
                    ? liveDiff.status === 'balanced'
                      ? `${formatPaise(0)} (Balanced)`
                      : `${formatSignedPaise(liveDiff.differencePaise)} (${PETTY_CASH_RECONCILIATION_STATUS_LABELS[liveDiff.status]})`
                    : 'Enter physical count'}
                </Typography>
              </Box>
            </Stack>
          </Paper>

          {liveDiff && (
            <Alert
              severity={
                liveDiff.status === 'balanced'
                  ? 'success'
                  : liveDiff.status === 'shortage'
                    ? 'warning'
                    : 'info'
              }
              aria-label="Cash count difference summary"
            >
              {liveDiff.status === 'balanced'
                ? `Balanced — physical cash counted matches expected balance (${formatPaise(fund.expectedBalancePaise)}).`
                : liveDiff.status === 'shortage'
                  ? `Shortage of ${formatPaise(liveDiff.absDifferencePaise)} (counted ${formatPaise(parsedCountedPaise!)} vs expected ${formatPaise(fund.expectedBalancePaise)}). Posting creates an adjustment voucher debiting the selected expense ledger and crediting ${fund.ledgerName}.`
                  : `Excess of ${formatPaise(liveDiff.absDifferencePaise)} (counted ${formatPaise(parsedCountedPaise!)} vs expected ${formatPaise(fund.expectedBalancePaise)}). Posting creates an adjustment voucher debiting ${fund.ledgerName} and crediting the selected ledger.`}
            </Alert>
          )}

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <DatePicker
              label="Count date"
              value={countDate}
              onChange={setCountDate}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  required: true,
                  error: Boolean(errors.countDate),
                  helperText: errors.countDate,
                  sx: { flex: 1 },
                },
              }}
            />

            <TextField
              label="Physical cash counted (₹)"
              required
              value={countedText}
              onChange={(event) => {
                setCountedText(event.target.value);
                setErrors((curr) => ({ ...curr, countedPaise: '' }));
              }}
              error={Boolean(errors.countedPaise)}
              helperText={errors.countedPaise}
              sx={{ flex: 1 }}
            />
          </Stack>

          {liveDiff && liveDiff.differencePaise !== 0 && (
            <Autocomplete
              options={eligibleAdjustmentLedgers}
              value={
                adjustmentLedger &&
                eligibleAdjustmentLedgers.some((l) => l.id === adjustmentLedger.id)
                  ? adjustmentLedger
                  : null
              }
              onChange={(_event, next) => {
                setAdjustmentLedger(next);
                setErrors((curr) => ({ ...curr, adjustmentLedgerId: '' }));
              }}
              getOptionLabel={(option) => option.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Adjustment ledger"
                  required
                  error={Boolean(errors.adjustmentLedgerId)}
                  helperText={
                    errors.adjustmentLedgerId ??
                    (liveDiff.status === 'shortage'
                      ? 'Expense ledger to debit for the cash shortage'
                      : 'Income or expense ledger to credit for the cash excess')
                  }
                />
              )}
            />
          )}

          <TextField
            label="Notes"
            multiline
            minRows={2}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            error={Boolean(errors.notes)}
            helperText={errors.notes ?? 'Denomination breakdown or reason for discrepancy'}
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void handleSave()} disabled={busy}>
          Record cash count
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function EditPettyCashFundDialog({
  companyId,
  fund,
  otherFunds,
  employees,
  assetLedgers,
  departments,
  projects,
  sites,
  onClose,
  onSaved,
}: {
  companyId: string;
  fund: PettyCashFund;
  otherFunds: PettyCashFundSummary[];
  employees: Party[];
  assetLedgers: Ledger[];
  departments: DimensionValue[];
  projects: Project[];
  sites: DimensionValue[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(fund.name);
  const [custodian, setCustodian] = useState<Party | null>(
    () => employees.find((e) => e.id === fund.custodianId) ?? null,
  );
  const [floatText, setFloatText] = useState(formatRupeeInput(fund.authorizedFloatPaise));
  const [allowOverspend, setAllowOverspend] = useState(Boolean(fund.allowOverspend));
  const [department, setDepartment] = useState<DimensionValue | null>(
    () => departments.find((d) => d.id === fund.departmentId) ?? null,
  );
  const [project, setProject] = useState<Project | null>(
    () => projects.find((p) => p.id === fund.projectId) ?? null,
  );
  const [site, setSite] = useState<DimensionValue | null>(
    () => sites.find((s) => s.id === fund.siteId) ?? null,
  );
  const [active, setActive] = useState(fund.active);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const fundLedger = useMemo(
    () => assetLedgers.find((l) => l.id === fund.ledgerId),
    [assetLedgers, fund.ledgerId],
  );

  async function handleSave() {
    const parsedFloat = floatText.trim() ? rupeesToPaise(floatText) : 0;
    const candidate: PettyCashFundInput = {
      name: name.trim(),
      custodianId: custodian?.id ?? '',
      ledgerId: fund.ledgerId,
      authorizedFloatPaise: parsedFloat,
      allowOverspend,
      departmentId: department?.id ?? null,
      projectId: project?.id ?? null,
      siteId: site?.id ?? null,
      active,
    };

    const fieldErrors = validatePettyCashFund(candidate, {
      custodian: custodian ?? undefined,
      ledger: fundLedger ?? { id: fund.ledgerId, nature: 'asset' },
      existingNames: otherFunds.map((f) => f.name),
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setBusy(true);
    setErrors({});
    try {
      await updatePettyCashFund(companyId, fund.id, {
        name: candidate.name,
        custodianId: candidate.custodianId,
        authorizedFloatPaise: candidate.authorizedFloatPaise,
        allowOverspend: candidate.allowOverspend,
        departmentId: candidate.departmentId,
        projectId: candidate.projectId,
        siteId: candidate.siteId,
        active: candidate.active,
      });
      await onSaved();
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
      aria-labelledby="edit-petty-cash-fund-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="edit-petty-cash-fund-title">Edit petty cash fund</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}

          <TextField
            label="Fund name"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={Boolean(errors.name)}
            helperText={errors.name}
          />

          <Autocomplete
            options={employees}
            value={custodian}
            onChange={(_event, next) => setCustodian(next)}
            getOptionLabel={(option) => partyLabel(option)}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Custodian"
                required
                error={Boolean(errors.custodianId)}
                helperText={errors.custodianId}
              />
            )}
          />

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Authorized float (₹)"
              required
              value={floatText}
              onChange={(event) => setFloatText(event.target.value)}
              error={Boolean(errors.authorizedFloatPaise)}
              helperText={errors.authorizedFloatPaise}
              sx={{ flex: 1 }}
            />
            <TextField
              select
              label="Status"
              value={active ? 'active' : 'inactive'}
              onChange={(event) => setActive(event.target.value === 'active')}
              sx={{ width: { sm: 180 } }}
            >
              <MenuItem value="active">Active</MenuItem>
              <MenuItem value="inactive">Inactive</MenuItem>
            </TextField>
          </Stack>

          <FormControlLabel
            control={
              <Switch
                checked={allowOverspend}
                onChange={(event) => setAllowOverspend(event.target.checked)}
              />
            }
            label="Allow overspend (track due to holder)"
          />

          {(projects.length > 0 || sites.length > 0 || departments.length > 0) && (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              {projects.length > 0 && (
                <Autocomplete
                  options={projects}
                  value={project}
                  onChange={(_event, next) => setProject(next)}
                  getOptionLabel={(option) => option.name}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flex: 1 }}
                  renderInput={(params) => <TextField {...params} label="Default project" />}
                />
              )}
              {sites.length > 0 && (
                <Autocomplete
                  options={sites}
                  value={site}
                  onChange={(_event, next) => setSite(next)}
                  getOptionLabel={(option) => `${option.code} · ${option.name}`}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flex: 1 }}
                  renderInput={(params) => <TextField {...params} label="Default site" />}
                />
              )}
              {departments.length > 0 && (
                <Autocomplete
                  options={departments}
                  value={department}
                  onChange={(_event, next) => setDepartment(next)}
                  getOptionLabel={(option) => `${option.code} · ${option.name}`}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flex: 1 }}
                  renderInput={(params) => <TextField {...params} label="Default department" />}
                />
              )}
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void handleSave()} disabled={busy}>
          Save changes
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function ReturnPettyCashDialog({
  companyId,
  fund,
  assetLedgers,
  onClose,
  onSaved,
}: {
  companyId: string;
  fund: PettyCashFund;
  assetLedgers: Ledger[];
  onClose: () => void;
  onSaved: (notice: string) => Promise<void>;
}) {
  const destinationLedgers = useMemo(
    () => filterCashAndBankLedgers(assetLedgers).filter((l) => l.id !== fund.ledgerId),
    [assetLedgers, fund.ledgerId],
  );

  const [entryDate, setEntryDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [amountText, setAmountText] = useState('');
  const [mode, setMode] = useState<PaymentMode>('cash');
  const [reference, setReference] = useState('');
  const [destinationLedger, setDestinationLedger] = useState<Ledger | null>(null);
  const [narration, setNarration] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function handleSave() {
    const parsedAmount = amountText.trim() ? rupeesToPaise(amountText) : 0;
    const input: PettyCashReturnInput = {
      entryDate: entryDate?.isValid() ? entryDate.format('YYYY-MM-DD') : '',
      amountPaise: parsedAmount,
      mode,
      reference: reference.trim(),
      destinationLedgerId: destinationLedger?.id ?? '',
      narration: narration.trim(),
    };

    const fieldErrors = validatePettyCashReturn(input, {
      fundLedgerId: fund.ledgerId,
      fundActive: fund.active,
      destinationLedger: destinationLedger ?? undefined,
      availableBalancePaise: fund.expectedBalancePaise,
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setBusy(true);
    setErrors({});
    try {
      await recordPettyCashReturn(companyId, fund.id, input);
      await onSaved(`Returned ${formatPaise(parsedAmount)} to ${destinationLedger!.name}.`);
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
      aria-labelledby="return-petty-cash-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="return-petty-cash-title">Return cash to company</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            Record unspent cash returned by {fund.custodianName} back into a company cash or bank
            ledger (available: {formatPaise(fund.expectedBalancePaise)}).
          </DialogContentText>

          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ alignItems: { sm: 'flex-start' } }}
          >
            <DatePicker
              label="Return date"
              value={entryDate}
              onChange={setEntryDate}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  required: true,
                  error: Boolean(errors.entryDate),
                  helperText: errors.entryDate,
                  sx: { flex: 1 },
                },
              }}
            />

            <TextField
              label="Amount (₹)"
              required
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
              error={Boolean(errors.amountPaise)}
              helperText={
                errors.amountPaise ?? `Available balance: ${formatPaise(fund.expectedBalancePaise)}`
              }
              sx={{ flex: 1 }}
            />
            {fund.expectedBalancePaise > 0 && (
              <Button
                variant="text"
                size="small"
                onClick={() => setAmountText(formatRupeeInput(fund.expectedBalancePaise))}
                sx={{ mt: { sm: 1 } }}
              >
                Return full balance
              </Button>
            )}
          </Stack>

          <Autocomplete
            options={destinationLedgers}
            noOptionsText={NO_CASH_BANK_LEDGER_TEXT}
            value={destinationLedger}
            onChange={(_event, next) => setDestinationLedger(next)}
            getOptionLabel={(option) => option.name}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Deposited to (cash or bank ledger)"
                required
                error={Boolean(errors.destinationLedgerId)}
                helperText={errors.destinationLedgerId}
              />
            )}
          />

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              select
              label="Payment mode"
              value={mode}
              onChange={(event) => setMode(event.target.value as PaymentMode)}
              error={Boolean(errors.mode)}
              helperText={errors.mode}
              sx={{ minWidth: { sm: 185 } }}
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
              sx={{ flex: 1 }}
            />
          </Stack>

          <TextField
            label="Narration"
            multiline
            minRows={2}
            value={narration}
            onChange={(event) => setNarration(event.target.value)}
            error={Boolean(errors.narration)}
            helperText={errors.narration}
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void handleSave()} disabled={busy}>
          Record cash return
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function HandoverPettyCashDialog({
  companyId,
  fund,
  otherActiveFunds,
  onClose,
  onSaved,
}: {
  companyId: string;
  fund: PettyCashFund;
  otherActiveFunds: PettyCashFundSummary[];
  onClose: () => void;
  onSaved: (notice: string) => Promise<void>;
}) {
  const [entryDate, setEntryDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [targetFund, setTargetFund] = useState<PettyCashFundSummary | null>(null);
  const [amountText, setAmountText] = useState('');
  const [mode, setMode] = useState<PaymentMode>('cash');
  const [reference, setReference] = useState('');
  const [narration, setNarration] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const parsedAmountPreview = useMemo(() => {
    if (!amountText.trim()) return 0;
    const val = rupeesToPaise(amountText);
    return Number.isInteger(val) && val > 0 ? val : 0;
  }, [amountText]);
  const projectedBalancePaise = fund.expectedBalancePaise - parsedAmountPreview;

  async function handleSave() {
    const parsedAmount = amountText.trim() ? rupeesToPaise(amountText) : 0;
    const input: PettyCashHandoverInput = {
      entryDate: entryDate?.isValid() ? entryDate.format('YYYY-MM-DD') : '',
      targetFundId: targetFund?.id ?? '',
      amountPaise: parsedAmount,
      mode,
      reference: reference.trim(),
      narration: narration.trim(),
    };

    const fieldErrors = validatePettyCashHandover(input, {
      sourceFundId: fund.id,
      sourceFundActive: fund.active,
      targetFundActive: targetFund?.active,
      allowOverspend: Boolean(fund.allowOverspend),
      availableBalancePaise: fund.expectedBalancePaise,
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setBusy(true);
    setErrors({});
    try {
      await recordPettyCashHandover(companyId, fund.id, input);
      await onSaved(`Handed over ${formatPaise(parsedAmount)} to ${targetFund!.name}.`);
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
      aria-labelledby="handover-petty-cash-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="handover-petty-cash-title">Handover cash to another holder</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            Transfer cash from {fund.name} ({fund.custodianName}) to another active petty cash
            holder (available: {formatPaise(fund.expectedBalancePaise)}).
          </DialogContentText>

          {fund.allowOverspend && parsedAmountPreview > 0 && projectedBalancePaise < 0 && (
            <Alert severity="info">
              This handover exceeds cash in hand. Resulting due to {fund.custodianName}:{' '}
              {formatPaise(Math.abs(projectedBalancePaise))}.
            </Alert>
          )}

          <Autocomplete
            options={otherActiveFunds}
            value={targetFund}
            onChange={(_event, next) => setTargetFund(next)}
            getOptionLabel={(option) => `${option.name} (${pettyCashCustodianLabel(option)})`}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Handover to"
                required
                error={Boolean(errors.targetFundId)}
                helperText={errors.targetFundId}
              />
            )}
          />

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <DatePicker
              label="Handover date"
              value={entryDate}
              onChange={setEntryDate}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  required: true,
                  error: Boolean(errors.entryDate),
                  helperText: errors.entryDate,
                  sx: { flex: 1 },
                },
              }}
            />

            <TextField
              label="Amount (₹)"
              required
              value={amountText}
              onChange={(event) => setAmountText(event.target.value)}
              error={Boolean(errors.amountPaise)}
              helperText={
                errors.amountPaise ?? `Available cash: ${formatPaise(fund.expectedBalancePaise)}`
              }
              sx={{ flex: 1 }}
            />
          </Stack>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              select
              label="Mode"
              value={mode}
              onChange={(event) => setMode(event.target.value as PaymentMode)}
              error={Boolean(errors.mode)}
              helperText={errors.mode}
              sx={{ minWidth: { sm: 185 } }}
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
              sx={{ flex: 1 }}
            />
          </Stack>

          <TextField
            label="Narration"
            multiline
            minRows={2}
            value={narration}
            onChange={(event) => setNarration(event.target.value)}
            error={Boolean(errors.narration)}
            helperText={errors.narration}
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void handleSave()} disabled={busy}>
          Record handover
        </Button>
      </DialogActions>
    </Dialog>
  );
}
