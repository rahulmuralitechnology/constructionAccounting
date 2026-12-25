import { useMemo, useState } from 'react';
import { useLoaderData, useNavigate, useSearchParams } from 'react-router';
import type { Dayjs } from 'dayjs';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import CallMadeIcon from '@mui/icons-material/CallMade';
import CallReceivedIcon from '@mui/icons-material/CallReceived';
import ClearIcon from '@mui/icons-material/Clear';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  buildReceivablePayableSummary,
  can,
  describeDue,
  filterClientReceivables,
  filterPartyPayables,
  formatIsoDate,
  formatPaise,
  PARTY_TYPES,
  partyTypeLabel,
  todayInIndia,
  type BalanceFilterMode,
  type ClientReceivableRow,
  type CompanySummary,
  type InvoiceSummary,
  type IsoDate,
  type Party,
  type PartyPayableRow,
  type PartyType,
  type PayableBill,
  type PayableClaim,
  type PayableDocumentItem,
  type ReceiptSummary,
  type ReceivableInvoiceItem,
  type ReceivablePayableTab,
} from '@ledgerworks/domain';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { listParties } from '../../api';
import { CompanyHeader } from '../company/CompanyHeader';
import { UnsyncedReportBanner } from '../reports/UnsyncedReportBanner';
import { ReceivablePayablePrintDialog } from './ReceivablePayablePrintDialog';

export interface ReceivablePayableData {
  company: CompanySummary;
  parties: Party[];
  invoices: InvoiceSummary[];
  payables: PayableBill[];
  payableClaims: PayableClaim[];
  receipts: ReceiptSummary[];
}

function parseTab(raw: string | null): ReceivablePayableTab {
  return raw === 'payable' ? 'payable' : 'receivable';
}

function resolvePickerIso(value: Dayjs | null): { valid: boolean; iso: IsoDate | null } {
  if (value === null) return { valid: true, iso: null };
  if (!value.isValid() || value.year() < 1900 || value.year() > 2100) {
    return { valid: false, iso: null };
  }
  return { valid: true, iso: value.format('YYYY-MM-DD') };
}

function formatMoneyCell(value: number): string {
  return formatPaise(value);
}

function moneyColumn<T extends { id: string }>(
  field: keyof T & string,
  headerName: string,
  width = 145,
): GridColDef<T> {
  return {
    field,
    headerName,
    type: 'number',
    width,
    align: 'right',
    headerAlign: 'right',
    valueFormatter: (value: number) => formatMoneyCell(value ?? 0),
  };
}

export function ReceivablePayablePage() {
  const { company, parties, invoices, payables, payableClaims, receipts } =
    useLoaderData() as ReceivablePayableData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const tab = parseTab(searchParams.get('tab'));
  const asOf = todayInIndia();
  const canPost = can(company.role, 'accounting', 'post') && !isOfflineReadOnly;

  const [receivableSearch, setReceivableSearch] = useState('');
  const [receivableFromDate, setReceivableFromDate] = useState<Dayjs | null>(null);
  const [receivableToDate, setReceivableToDate] = useState<Dayjs | null>(null);
  const [asAtParties, setAsAtParties] = useState<Party[] | null>(null);
  const [receivableMode, setReceivableMode] = useState<BalanceFilterMode>('with_balance');
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);

  const [payableSearch, setPayableSearch] = useState('');
  const [payableFromDate, setPayableFromDate] = useState<Dayjs | null>(null);
  const [payableToDate, setPayableToDate] = useState<Dayjs | null>(null);
  const [payableCategory, setPayableCategory] = useState<PartyType | 'all'>('all');
  const [payableMode, setPayableMode] = useState<BalanceFilterMode>('with_balance');
  const [selectedPayablePartyId, setSelectedPayablePartyId] = useState<string | null>(null);

  const parsedReceivableFrom = resolvePickerIso(receivableFromDate);
  const parsedReceivableTo = resolvePickerIso(receivableToDate);
  const receivableRangeInvalid =
    parsedReceivableFrom.valid &&
    parsedReceivableTo.valid &&
    parsedReceivableFrom.iso !== null &&
    parsedReceivableTo.iso !== null &&
    parsedReceivableTo.iso < parsedReceivableFrom.iso;

  const parsedPayableFrom = resolvePickerIso(payableFromDate);
  const parsedPayableTo = resolvePickerIso(payableToDate);
  const payableRangeInvalid =
    parsedPayableFrom.valid &&
    parsedPayableTo.valid &&
    parsedPayableFrom.iso !== null &&
    parsedPayableTo.iso !== null &&
    parsedPayableTo.iso < parsedPayableFrom.iso;

  const summary = useMemo(
    () =>
      buildReceivablePayableSummary({
        parties: asAtParties ?? parties,
        invoices,
        payables,
        payableClaims,
        receipts,
        asOf,
        receivableDateRange: receivableRangeInvalid
          ? undefined
          : { from: parsedReceivableFrom.iso, to: parsedReceivableTo.iso },
        payableDateRange: payableRangeInvalid
          ? undefined
          : { from: parsedPayableFrom.iso, to: parsedPayableTo.iso },
      }),
    [
      asAtParties,
      parties,
      invoices,
      payables,
      payableClaims,
      receipts,
      asOf,
      receivableRangeInvalid,
      parsedReceivableFrom.iso,
      parsedReceivableTo.iso,
      payableRangeInvalid,
      parsedPayableFrom.iso,
      parsedPayableTo.iso,
    ],
  );

  function switchTab(nextTab: ReceivablePayableTab) {
    setSelectedClientId(null);
    setSelectedPayablePartyId(null);
    const next = new URLSearchParams(searchParams);
    next.set('tab', nextTab);
    setSearchParams(next, { replace: true });
  }

  const filteredClients = useMemo(
    () =>
      filterClientReceivables(summary.receivables.clients, {
        search: receivableSearch,
        mode: receivableMode,
      }),
    [summary.receivables.clients, receivableSearch, receivableMode],
  );

  const activeClientId = filteredClients.some((c) => c.partyId === selectedClientId)
    ? selectedClientId
    : null;
  const activeClient = activeClientId
    ? filteredClients.find((c) => c.partyId === activeClientId) ?? null
    : null;

  const visibleInvoices = useMemo(() => {
    if (activeClient) return activeClient.invoices;
    const allowedIds = new Set(filteredClients.map((c) => c.partyId));
    return summary.receivables.openInvoices.filter((inv) => allowedIds.has(inv.partyId));
  }, [activeClient, filteredClients, summary.receivables.openInvoices]);

  const filteredPayables = useMemo(
    () =>
      filterPartyPayables(summary.payables.parties, {
        search: payableSearch,
        mode: payableMode,
        partyType: payableCategory,
      }),
    [summary.payables.parties, payableSearch, payableMode, payableCategory],
  );

  const activePayablePartyId = filteredPayables.some((p) => p.partyId === selectedPayablePartyId)
    ? selectedPayablePartyId
    : null;
  const activePayableParty = activePayablePartyId
    ? filteredPayables.find((p) => p.partyId === activePayablePartyId) ?? null
    : null;

  const visiblePayableItems = useMemo(() => {
    if (activePayableParty) return activePayableParty.items;
    const allowedIds = new Set(filteredPayables.map((p) => p.partyId));
    return summary.payables.openItems.filter((item) => allowedIds.has(item.partyId));
  }, [activePayableParty, filteredPayables, summary.payables.openItems]);

  type ClientRow = ClientReceivableRow & { id: string };
  const clientColumns: GridColDef<ClientRow>[] = [
    { field: 'partyName', headerName: 'Client', flex: 1.4, minWidth: 200 },
    {
      field: 'phone',
      headerName: 'Phone',
      width: 130,
      valueFormatter: (value: string) => value || '—',
    },
    {
      field: 'openInvoiceCount',
      headerName: 'Open invoices',
      type: 'number',
      width: 120,
      align: 'right',
      headerAlign: 'right',
    },
    moneyColumn<ClientRow>('openingBalancePaise', 'Opening balance', 145),
    moneyColumn<ClientRow>('totalBilledPaise', 'Total billed', 140),
    moneyColumn<ClientRow>('receivedPaise', 'Received', 135),
    {
      field: 'overduePaise',
      headerName: 'Overdue',
      type: 'number',
      width: 135,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) => (
        <Typography
          variant="body2"
          color={row.overduePaise > 0 ? 'error.main' : 'text.secondary'}
          sx={{ fontWeight: row.overduePaise > 0 ? 600 : 400, fontVariantNumeric: 'tabular-nums' }}
        >
          {formatPaise(row.overduePaise)}
        </Typography>
      ),
    },
    {
      field: 'receivablePaise',
      headerName: 'Amount to receive',
      type: 'number',
      width: 165,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) => (
        <Typography
          variant="body2"
          color={row.receivablePaise > 0 ? 'primary.dark' : 'text.secondary'}
          sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
        >
          {formatPaise(row.receivablePaise)}
        </Typography>
      ),
    },
    {
      field: 'actions',
      headerName: 'Actions',
      width: 185,
      sortable: false,
      filterable: false,
      renderCell: ({ row }) => (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', height: '100%' }}>
          {canPost && row.receivablePaise > 0 && (
            <Button
              size="small"
              variant="contained"
              onClick={(event) => {
                event.stopPropagation();
                navigate(`/c/${company.id}/receipts/new?partyId=${row.partyId}`);
              }}
            >
              Receive
            </Button>
          )}
          <Button
            size="small"
            variant="outlined"
            onClick={(event) => {
              event.stopPropagation();
              navigate(`/c/${company.id}/parties/${row.partyId}`);
            }}
          >
            Ledger
          </Button>
        </Stack>
      ),
    },
  ];

  type InvoiceRow = ReceivableInvoiceItem;
  const invoiceColumns: GridColDef<InvoiceRow>[] = [
    { field: 'partyName', headerName: 'Client', flex: 1.3, minWidth: 180 },
    { field: 'invoiceNumber', headerName: 'Invoice no.', width: 135 },
    {
      field: 'projectName',
      headerName: 'Project',
      flex: 1,
      minWidth: 150,
      valueFormatter: (value: string | null) => value || '—',
    },
    {
      field: 'invoiceDate',
      headerName: 'Invoice date',
      width: 120,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'dueDate',
      headerName: 'Due date',
      width: 120,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 165,
      sortable: false,
      valueGetter: (_value, row) => describeDue(row.dueDate, asOf),
      renderCell: ({ row, value }) => (
        <Chip
          size="small"
          variant="outlined"
          color={row.isOverdue ? 'error' : 'default'}
          label={value as string}
        />
      ),
    },
    moneyColumn<InvoiceRow>('totalPaise', 'Invoice total', 140),
    moneyColumn<InvoiceRow>('outstandingPaise', 'Amount to receive', 165),
  ];

  type PayableRow = PartyPayableRow & { id: string };
  const payablePartyColumns: GridColDef<PayableRow>[] = [
    { field: 'partyName', headerName: 'Name', flex: 1.4, minWidth: 200 },
    {
      field: 'partyType',
      headerName: 'Category',
      width: 160,
      renderCell: ({ row }) => (
        <Chip size="small" variant="outlined" label={partyTypeLabel(row.partyType)} />
      ),
    },
    {
      field: 'phone',
      headerName: 'Phone',
      width: 130,
      valueFormatter: (value: string) => value || '—',
    },
    {
      field: 'openItemCount',
      headerName: 'Open items',
      type: 'number',
      width: 110,
      align: 'right',
      headerAlign: 'right',
    },
    moneyColumn<PayableRow>('openingBalancePaise', 'Opening balance', 145),
    {
      field: 'oldestDueDate',
      headerName: 'Oldest due',
      width: 120,
      valueFormatter: (value: string | null) => (value ? formatIsoDate(value) : '—'),
    },
    {
      field: 'overduePaise',
      headerName: 'Overdue',
      type: 'number',
      width: 135,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) => (
        <Typography
          variant="body2"
          color={row.overduePaise > 0 ? 'error.main' : 'text.secondary'}
          sx={{ fontWeight: row.overduePaise > 0 ? 600 : 400, fontVariantNumeric: 'tabular-nums' }}
        >
          {formatPaise(row.overduePaise)}
        </Typography>
      ),
    },
    {
      field: 'payablePaise',
      headerName: 'Amount to pay',
      type: 'number',
      width: 160,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ row }) => (
        <Typography
          variant="body2"
          color={row.payablePaise > 0 ? 'secondary.dark' : 'text.secondary'}
          sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
        >
          {formatPaise(row.payablePaise)}
        </Typography>
      ),
    },
    {
      field: 'actions',
      headerName: 'Actions',
      width: 175,
      sortable: false,
      filterable: false,
      renderCell: ({ row }) => (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', height: '100%' }}>
          {canPost && row.payablePaise > 0 && (row.openBillCount > 0 || row.openClaimCount > 0) && (
            <Button
              size="small"
              variant="contained"
              color="secondary"
              onClick={(event) => {
                event.stopPropagation();
                if (row.openBillCount > 0) {
                  navigate(`/c/${company.id}/payments/new?partyId=${row.partyId}`);
                } else {
                  navigate(`/c/${company.id}/reimbursements/new?employeeId=${row.partyId}`);
                }
              }}
            >
              Pay
            </Button>
          )}
          <Button
            size="small"
            variant="outlined"
            onClick={(event) => {
              event.stopPropagation();
              navigate(`/c/${company.id}/parties/${row.partyId}`);
            }}
          >
            Ledger
          </Button>
        </Stack>
      ),
    },
  ];

  type PayableItemRow = PayableDocumentItem & { id: string };
  const payableItemColumns: GridColDef<PayableItemRow>[] = [
    { field: 'partyName', headerName: 'Name', flex: 1.2, minWidth: 180 },
    {
      field: 'partyType',
      headerName: 'Category',
      width: 150,
      valueFormatter: (value: PartyType) => partyTypeLabel(value),
    },
    {
      field: 'source',
      headerName: 'Type',
      width: 120,
      renderCell: ({ row }) => (
        <Chip
          size="small"
          variant="outlined"
          color={row.source === 'claim' ? 'info' : 'default'}
          label={row.source === 'claim' ? 'TA/DA Claim' : 'Bill'}
        />
      ),
    },
    { field: 'documentNumber', headerName: 'Reference', width: 140 },
    {
      field: 'date',
      headerName: 'Date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'dueDate',
      headerName: 'Due date',
      width: 115,
      valueFormatter: (value: string | null) => (value ? formatIsoDate(value) : '—'),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 175,
      sortable: false,
      valueGetter: (_value, row) =>
        row.dueDate ? describeDue(row.dueDate, asOf) : 'Pending reimbursement',
      renderCell: ({ row, value }) => (
        <Chip
          size="small"
          variant="outlined"
          color={row.isOverdue ? 'error' : 'default'}
          label={value as string}
        />
      ),
    },
    moneyColumn<PayableItemRow>('totalPaise', 'Total', 135),
    moneyColumn<PayableItemRow>('payablePaise', 'Amount to pay', 155),
  ];

  const netLabel =
    summary.netPositionPaise > 0
      ? 'Net receivable overall'
      : summary.netPositionPaise < 0
        ? 'Net payable overall'
        : 'Balanced';

  return (
    <Container component="main" maxWidth="xl" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Receivable & Payable"
          subtitle="Amounts to receive from each client and amounts to pay labour, suppliers, contractors, and staff."
        />
        <UnsyncedReportBanner companyId={company.id} />

        <Grid container spacing={2}>
          <Grid size={{ xs: 12, md: 4 }}>
            <Card variant="outlined" sx={{ height: '100%', overflow: 'hidden' }}>
              <Box
                aria-hidden="true"
                sx={{ height: 3, bgcolor: (theme) => theme.palette.pastel.skyBorder }}
              />
              <CardActionArea onClick={() => switchTab('receivable')} sx={{ height: '100%' }}>
                <CardContent sx={{ p: 2.5 }}>
                  <Stack
                    direction="row"
                    sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}
                  >
                    <Typography variant="overline" color="text.secondary">
                      Receivable (To Get from Clients)
                    </Typography>
                    <Box
                      aria-hidden="true"
                      sx={{
                        width: 34,
                        height: 34,
                        borderRadius: 2,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        bgcolor: (theme) => theme.palette.pastel.sky,
                        color: 'info.main',
                      }}
                    >
                      <CallReceivedIcon fontSize="small" />
                    </Box>
                  </Stack>
                  <Typography
                    variant="h5"
                    aria-label="Total Receivable"
                    sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                  >
                    {formatPaise(summary.receivables.totalPaise)}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {summary.receivables.clientsWithDuesCount}{' '}
                    {summary.receivables.clientsWithDuesCount === 1 ? 'client' : 'clients'} ·{' '}
                    {summary.receivables.openInvoiceCount} open{' '}
                    {summary.receivables.openInvoiceCount === 1 ? 'invoice' : 'invoices'}
                    {summary.receivables.overduePaise > 0
                      ? ` · ${formatPaise(summary.receivables.overduePaise)} overdue`
                      : ''}
                  </Typography>
                </CardContent>
              </CardActionArea>
            </Card>
          </Grid>

          <Grid size={{ xs: 12, md: 4 }}>
            <Card variant="outlined" sx={{ height: '100%', overflow: 'hidden' }}>
              <Box
                aria-hidden="true"
                sx={{ height: 3, bgcolor: (theme) => theme.palette.pastel.peachBorder }}
              />
              <CardActionArea onClick={() => switchTab('payable')} sx={{ height: '100%' }}>
                <CardContent sx={{ p: 2.5 }}>
                  <Stack
                    direction="row"
                    sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}
                  >
                    <Typography variant="overline" color="text.secondary">
                      Payable (To Share / Pay Others)
                    </Typography>
                    <Box
                      aria-hidden="true"
                      sx={{
                        width: 34,
                        height: 34,
                        borderRadius: 2,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        bgcolor: (theme) => theme.palette.pastel.peach,
                        color: 'secondary.main',
                      }}
                    >
                      <CallMadeIcon fontSize="small" />
                    </Box>
                  </Stack>
                  <Typography
                    variant="h5"
                    aria-label="Total Payable"
                    sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                  >
                    {formatPaise(summary.payables.totalPaise)}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {summary.payables.partiesWithDuesCount}{' '}
                    {summary.payables.partiesWithDuesCount === 1 ? 'party' : 'parties'} ·{' '}
                    {summary.payables.openItemCount} open{' '}
                    {summary.payables.openItemCount === 1 ? 'item' : 'items'}
                    {summary.payables.overduePaise > 0
                      ? ` · ${formatPaise(summary.payables.overduePaise)} overdue`
                      : ''}
                  </Typography>
                </CardContent>
              </CardActionArea>
            </Card>
          </Grid>

          <Grid size={{ xs: 12, md: 4 }}>
            <Card variant="outlined" sx={{ height: '100%', overflow: 'hidden' }}>
              <Box
                aria-hidden="true"
                sx={{
                  height: 3,
                  bgcolor: (theme) =>
                    summary.netPositionPaise >= 0
                      ? theme.palette.pastel.mintBorder
                      : theme.palette.pastel.lavenderBorder,
                }}
              />
              <CardContent sx={{ p: 2.5 }}>
                <Stack
                  direction="row"
                  sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}
                >
                  <Typography variant="overline" color="text.secondary">
                    Net Balance
                  </Typography>
                  <Box
                    aria-hidden="true"
                    sx={{
                      width: 34,
                      height: 34,
                      borderRadius: 2,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      bgcolor: (theme) =>
                        summary.netPositionPaise >= 0
                          ? theme.palette.pastel.mint
                          : theme.palette.pastel.lavender,
                      color: summary.netPositionPaise >= 0 ? 'success.main' : 'primary.main',
                    }}
                  >
                    <AccountBalanceWalletIcon fontSize="small" />
                  </Box>
                </Stack>
                <Typography
                  variant="h5"
                  aria-label="Net Balance"
                  sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatPaise(Math.abs(summary.netPositionPaise))}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                  {netLabel} (individual party accounts are never offset)
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        </Grid>

        <Paper variant="outlined">
          <Tabs
            value={tab}
            onChange={(_event, next: ReceivablePayableTab) => switchTab(next)}
            aria-label="Receivable and payable tabs"
            sx={{ px: 2, borderBottom: 1, borderColor: 'divider' }}
          >
            <Tab value="receivable" label="Receivable" />
            <Tab value="payable" label="Payable" />
          </Tabs>

          {tab === 'receivable' ? (
            <Box sx={{ p: 3 }}>
              <Stack spacing={2.5}>
                <Stack
                  direction={{ xs: 'column', md: 'row' }}
                  spacing={2}
                  useFlexGap
                  sx={{ flexWrap: 'wrap', alignItems: { md: 'flex-start' } }}
                >
                  <TextField
                    label="Search client"
                    placeholder="Search by client name or phone"
                    value={receivableSearch}
                    onChange={(event) => setReceivableSearch(event.target.value)}
                    sx={{ flex: '1 1 240px', minWidth: 0 }}
                  />
                  <DatePicker
                    label="From Date"
                    value={receivableFromDate}
                    onChange={setReceivableFromDate}
                    format="DD/MM/YYYY"
                    maxDate={receivableToDate?.isValid() ? receivableToDate : undefined}
                    slotProps={{
                      field: { clearable: true },
                      textField: {
                        error: receivableRangeInvalid,
                        helperText: receivableRangeInvalid
                          ? 'From Date must be on or before To Date'
                          : undefined,
                        sx: { flex: '0 1 180px', minWidth: { xs: 0, md: 170 } },
                      },
                    }}
                  />
                  <DatePicker
                    label="To Date"
                    value={receivableToDate}
                    onChange={(next) => {
                      setReceivableToDate(next);
                      const resolved = resolvePickerIso(next);
                      if (resolved.valid && resolved.iso) {
                        void listParties(company.id, { asAt: resolved.iso })
                          .then(setAsAtParties)
                          .catch(() => undefined);
                      } else if (next === null) {
                        setAsAtParties(null);
                      }
                    }}
                    format="DD/MM/YYYY"
                    minDate={receivableFromDate?.isValid() ? receivableFromDate : undefined}
                    slotProps={{
                      field: { clearable: true },
                      textField: {
                        error: receivableRangeInvalid,
                        sx: { flex: '0 1 180px', minWidth: { xs: 0, md: 170 } },
                      },
                    }}
                  />
                  <TextField
                    select
                    label="Show"
                    value={receivableMode}
                    onChange={(event) =>
                      setReceivableMode(event.target.value as BalanceFilterMode)
                    }
                    sx={{ minWidth: { xs: 0, sm: 200 } }}
                  >
                    <MenuItem value="with_balance">Clients with dues</MenuItem>
                    <MenuItem value="overdue">Overdue only</MenuItem>
                    <MenuItem value="all">All clients (incl. ₹0)</MenuItem>
                  </TextField>
                  <ReceivablePayablePrintDialog
                    kind="receivable"
                    company={company}
                    fromDate={parsedReceivableFrom.iso}
                    toDate={parsedReceivableTo.iso}
                    search={receivableSearch}
                    mode={receivableMode}
                    clients={filteredClients}
                    disabled={
                      receivableRangeInvalid ||
                      !parsedReceivableFrom.valid ||
                      !parsedReceivableTo.valid
                    }
                  />
                </Stack>

                {(summary.receivables.retentionHeldPaise > 0 ||
                  summary.receivables.unallocatedReceiptsPaise > 0) && (
                  <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                    {summary.receivables.retentionHeldPaise > 0 && (
                      <Chip
                        size="small"
                        variant="outlined"
                        label={`Retention held by clients: ${formatPaise(summary.receivables.retentionHeldPaise)}`}
                      />
                    )}
                    {summary.receivables.unallocatedReceiptsPaise > 0 && (
                      <Chip
                        size="small"
                        variant="outlined"
                        color="info"
                        label={`Unallocated client advances: ${formatPaise(summary.receivables.unallocatedReceiptsPaise)}`}
                      />
                    )}
                  </Stack>
                )}

                <DataGrid
                  aria-label="Receivable by client"
                  rows={filteredClients.map((row) => ({ ...row, id: row.partyId }))}
                  columns={clientColumns}
                  autoHeight
                  disableVirtualization
                  disableRowSelectionOnClick
                  hideFooter={filteredClients.length <= 25}
                  onRowClick={({ row }) =>
                    setSelectedClientId((current) =>
                      current === row.partyId ? null : row.partyId,
                    )
                  }
                  localeText={{
                    noRowsLabel: 'No client receivables match these filters.',
                  }}
                  sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
                />
              </Stack>
            </Box>
          ) : (
            <Box sx={{ p: 3 }}>
              <Stack spacing={2.5}>
                <Stack
                  direction={{ xs: 'column', md: 'row' }}
                  spacing={2}
                  useFlexGap
                  sx={{ flexWrap: 'wrap', alignItems: { md: 'flex-start' } }}
                >
                  <TextField
                    label="Search party"
                    placeholder="Search labour, supplier, contractor, or staff"
                    value={payableSearch}
                    onChange={(event) => setPayableSearch(event.target.value)}
                    sx={{ flex: '1 1 220px', minWidth: 0 }}
                  />
                  <DatePicker
                    label="From Date"
                    value={payableFromDate}
                    onChange={setPayableFromDate}
                    format="DD/MM/YYYY"
                    maxDate={payableToDate?.isValid() ? payableToDate : undefined}
                    slotProps={{
                      field: { clearable: true },
                      textField: {
                        error: payableRangeInvalid,
                        helperText: payableRangeInvalid
                          ? 'From Date must be on or before To Date'
                          : undefined,
                        sx: { flex: '0 1 175px', minWidth: { xs: 0, md: 165 } },
                      },
                    }}
                  />
                  <DatePicker
                    label="To Date"
                    value={payableToDate}
                    onChange={(next) => {
                      setPayableToDate(next);
                      const resolved = resolvePickerIso(next);
                      if (resolved.valid && resolved.iso) {
                        void listParties(company.id, { asAt: resolved.iso })
                          .then(setAsAtParties)
                          .catch(() => undefined);
                      } else if (next === null) {
                        setAsAtParties(null);
                      }
                    }}
                    format="DD/MM/YYYY"
                    minDate={payableFromDate?.isValid() ? payableFromDate : undefined}
                    slotProps={{
                      field: { clearable: true },
                      textField: {
                        error: payableRangeInvalid,
                        sx: { flex: '0 1 175px', minWidth: { xs: 0, md: 165 } },
                      },
                    }}
                  />
                  <TextField
                    select
                    label="Category"
                    value={payableCategory}
                    onChange={(event) =>
                      setPayableCategory(event.target.value as PartyType | 'all')
                    }
                    sx={{ minWidth: { xs: 0, sm: 185 } }}
                  >
                    <MenuItem value="all">All categories</MenuItem>
                    {PARTY_TYPES.map((option) => (
                      <MenuItem key={option.value} value={option.value}>
                        {option.label}
                      </MenuItem>
                    ))}
                  </TextField>
                  <TextField
                    select
                    label="Show"
                    value={payableMode}
                    onChange={(event) => setPayableMode(event.target.value as BalanceFilterMode)}
                    sx={{ minWidth: { xs: 0, sm: 195 } }}
                  >
                    <MenuItem value="with_balance">Parties with dues</MenuItem>
                    <MenuItem value="overdue">Overdue only</MenuItem>
                    <MenuItem value="all">All parties (incl. ₹0)</MenuItem>
                  </TextField>
                  <ReceivablePayablePrintDialog
                    kind="payable"
                    company={company}
                    fromDate={parsedPayableFrom.iso}
                    toDate={parsedPayableTo.iso}
                    search={payableSearch}
                    mode={payableMode}
                    category={payableCategory}
                    parties={filteredPayables}
                    disabled={
                      payableRangeInvalid || !parsedPayableFrom.valid || !parsedPayableTo.valid
                    }
                  />
                </Stack>

                {summary.payables.byCategory.length > 0 && (
                  <Stack
                    direction="row"
                    spacing={1}
                    useFlexGap
                    aria-label="Payable breakdown by category"
                    sx={{ flexWrap: 'wrap' }}
                  >
                    {summary.payables.byCategory.map((cat) => {
                      const selected = payableCategory === cat.partyType;
                      return (
                        <Chip
                          key={cat.partyType}
                          size="small"
                          color={selected ? 'secondary' : 'default'}
                          variant={selected ? 'filled' : 'outlined'}
                          label={`${cat.label}: ${formatPaise(cat.payablePaise)} (${cat.partyCount})`}
                          onClick={() =>
                            setPayableCategory((current) =>
                              current === cat.partyType ? 'all' : cat.partyType,
                            )
                          }
                        />
                      );
                    })}
                  </Stack>
                )}

                <DataGrid
                  aria-label="Payable by party"
                  rows={filteredPayables.map((row) => ({ ...row, id: row.partyId }))}
                  columns={payablePartyColumns}
                  autoHeight
                  disableVirtualization
                  disableRowSelectionOnClick
                  hideFooter={filteredPayables.length <= 25}
                  onRowClick={({ row }) =>
                    setSelectedPayablePartyId((current) =>
                      current === row.partyId ? null : row.partyId,
                    )
                  }
                  localeText={{
                    noRowsLabel: 'No payables match these filters.',
                  }}
                  sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
                />
              </Stack>
            </Box>
          )}
        </Paper>

        {tab === 'receivable' ? (
          <Paper variant="outlined">
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              sx={{
                px: 3,
                pt: 2.5,
                pb: 1,
                justifyContent: 'space-between',
                alignItems: { sm: 'center' },
              }}
            >
              <Typography variant="h6" component="h2">
                Open client invoices
              </Typography>
              {activeClient && (
                <Chip
                  size="small"
                  color="primary"
                  variant="outlined"
                  label={`Client: ${activeClient.partyName}`}
                  deleteIcon={<ClearIcon />}
                  onDelete={() => setSelectedClientId(null)}
                />
              )}
            </Stack>
            <DataGrid
              aria-label="Client open invoices"
              rows={visibleInvoices}
              columns={invoiceColumns}
              autoHeight
              disableVirtualization
              disableRowSelectionOnClick
              hideFooter={visibleInvoices.length <= 50}
              onRowClick={({ row }) => navigate(`/c/${company.id}/invoices/${row.id}`)}
              localeText={{ noRowsLabel: 'No open client invoices.' }}
              sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
            />
          </Paper>
        ) : (
          <Paper variant="outlined">
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              sx={{
                px: 3,
                pt: 2.5,
                pb: 1,
                justifyContent: 'space-between',
                alignItems: { sm: 'center' },
              }}
            >
              <Typography variant="h6" component="h2">
                Open bills &amp; claims to pay
              </Typography>
              {activePayableParty && (
                <Chip
                  size="small"
                  color="secondary"
                  variant="outlined"
                  label={`Party: ${activePayableParty.partyName}`}
                  deleteIcon={<ClearIcon />}
                  onDelete={() => setSelectedPayablePartyId(null)}
                />
              )}
            </Stack>
            <DataGrid
              aria-label="Open payable items"
              rows={visiblePayableItems.map((item) => ({
                ...item,
                id: `${item.source}-${item.id}`,
                targetId: item.id,
              }))}
              columns={payableItemColumns}
              autoHeight
              disableVirtualization
              disableRowSelectionOnClick
              hideFooter={visiblePayableItems.length <= 50}
              onRowClick={({ row }) =>
                navigate(
                  row.source === 'claim'
                    ? `/c/${company.id}/claims/${row.targetId}`
                    : `/c/${company.id}/bills/${row.targetId}`,
                )
              }
              localeText={{ noRowsLabel: 'No open bills or claims to pay.' }}
              sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
            />
          </Paper>
        )}
      </Stack>
    </Container>
  );
}
