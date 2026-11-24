import { useMemo, useState } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  describeDue,
  filterPayables,
  formatIsoDate,
  formatPaise,
  PARTY_TYPES,
  PAYABLE_STATUS_LABELS,
  partyTypeLabel,
  payablesBySupplier,
  payablesTotals,
  payableStatus,
  todayInIndia,
  type CompanySummary,
  type PartyType,
  type PayableBill,
  type PayableStatus,
  type SupplierPayables,
} from '@ledgerworks/domain';
import { CompanyHeader } from '../company/CompanyHeader';
import { UnsyncedReportBanner } from '../reports/UnsyncedReportBanner';

export interface PayablesData {
  company: CompanySummary;
  bills: PayableBill[];
}

const PAYABLE_PARTY_TYPES = PARTY_TYPES.filter(
  (type) => type.value !== 'customer' && type.value !== 'employee',
);
const STATUS_COLOURS: Record<PayableStatus, 'error' | 'warning' | 'default'> = {
  overdue: 'error',
  due_soon: 'warning',
  not_due: 'default',
};

const money = (value: number) => (value ? formatPaise(value) : '');
const moneyColumn = <T,>(field: string, headerName: string): GridColDef<T & { id: string }> => ({
  field,
  headerName,
  type: 'number',
  width: 150,
  valueFormatter: money,
});

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <Box sx={{ flex: 1 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h5" component="p" aria-label={label}>
        {formatPaise(value)}
      </Typography>
    </Box>
  );
}

export function PayablesPage() {
  const { company, bills } = useLoaderData() as PayablesData;
  const navigate = useNavigate();
  const [asOfDate, setAsOfDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [status, setStatus] = useState<PayableStatus | 'all'>('all');
  const [partyId, setPartyId] = useState<string | null>(null);
  const [partyType, setPartyType] = useState<PartyType | 'all'>('all');
  const asOf = asOfDate?.isValid() ? asOfDate.format('YYYY-MM-DD') : todayInIndia();

  const parties = useMemo(
    () =>
      [...new Map(bills.map((bill) => [bill.partyId, bill.partyName]))]
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [bills],
  );
  const scoped = filterPayables(bills, asOf, { status: 'all', partyId, partyType });
  const shown = filterPayables(bills, asOf, { status, partyId, partyType });
  const totals = payablesTotals(scoped, asOf);
  const suppliers = payablesBySupplier(scoped, asOf).map((row) => ({ ...row, id: row.partyId }));

  const supplierColumns: GridColDef<SupplierPayables & { id: string }>[] = [
    { field: 'partyName', headerName: 'Supplier', flex: 1, minWidth: 220 },
    {
      field: 'partyType',
      headerName: 'Type',
      width: 150,
      valueFormatter: (value: PartyType) => partyTypeLabel(value),
    },
    { field: 'bills', headerName: 'Bills', type: 'number', width: 80 },
    {
      field: 'oldestDueDate',
      headerName: 'Oldest due',
      width: 120,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    moneyColumn<SupplierPayables>('outstandingPaise', 'Outstanding'),
    moneyColumn<SupplierPayables>('dueSoonPaise', PAYABLE_STATUS_LABELS.due_soon),
    moneyColumn<SupplierPayables>('overduePaise', 'Overdue'),
  ];

  const billColumns: GridColDef<PayableBill & { id: string }>[] = [
    { field: 'partyName', headerName: 'Supplier', flex: 1, minWidth: 200 },
    { field: 'supplierInvoiceNumber', headerName: 'Invoice no.', width: 140 },
    {
      field: 'invoiceDate',
      headerName: 'Invoice date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'dueDate',
      headerName: 'Due date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 170,
      sortable: false,
      valueGetter: (_, row) => describeDue(row.dueDate, asOf),
      renderCell: ({ row, value }) => (
        <Chip
          size="small"
          variant="outlined"
          color={STATUS_COLOURS[payableStatus(row.dueDate, asOf)]}
          label={value as string}
        />
      ),
    },
    moneyColumn<PayableBill>('totalPaise', 'Bill total'),
    moneyColumn<PayableBill>('paidPaise', 'Paid'),
    moneyColumn<PayableBill>('outstandingPaise', 'Outstanding'),
  ];

  return (
    <Container component="main" maxWidth="xl" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader company={company} title="Payables" />
        <UnsyncedReportBanner companyId={company.id} />

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack
            component="form"
            aria-label="Payables filters"
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            onSubmit={(event) => event.preventDefault()}
          >
            <DatePicker label="As of" value={asOfDate} onChange={setAsOfDate} format="DD/MM/YYYY" />
            <TextField
              select
              label="Show"
              value={status}
              onChange={(event) => setStatus(event.target.value as PayableStatus | 'all')}
              sx={{ minWidth: 200 }}
            >
              <MenuItem value="all">All outstanding</MenuItem>
              {(Object.keys(PAYABLE_STATUS_LABELS) as PayableStatus[]).map((key) => (
                <MenuItem key={key} value={key}>
                  {PAYABLE_STATUS_LABELS[key]}
                </MenuItem>
              ))}
            </TextField>
            <Autocomplete
              options={parties}
              value={parties.find((party) => party.id === partyId) ?? null}
              onChange={(_, next) => setPartyId(next?.id ?? null)}
              getOptionLabel={(party) => party.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              sx={{ flexGrow: 1, minWidth: 260 }}
              renderInput={(params) => (
                <TextField {...params} label="Supplier" placeholder="All suppliers" />
              )}
            />
            <TextField
              select
              label="Party type"
              value={partyType}
              onChange={(event) => setPartyType(event.target.value as PartyType | 'all')}
              sx={{ minWidth: 190 }}
            >
              <MenuItem value="all">All types</MenuItem>
              {PAYABLE_PARTY_TYPES.map((type) => (
                <MenuItem key={type.value} value={type.value}>
                  {type.label}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        </Paper>

        <Paper variant="outlined" component="section" aria-label="Payables summary" sx={{ p: 3 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
            <Figure label="Total outstanding" value={totals.outstandingPaise} />
            <Figure label={PAYABLE_STATUS_LABELS.due_soon} value={totals.dueSoonPaise} />
            <Figure label="Overdue" value={totals.overduePaise} />
          </Stack>
        </Paper>

        <Paper variant="outlined">
          <Typography variant="h6" component="h2" sx={{ px: 3, pt: 2.5, pb: 1 }}>
            By supplier
          </Typography>
          <DataGrid
            aria-label="Payables by supplier"
            rows={suppliers}
            columns={supplierColumns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={suppliers.length <= 25}
            onRowClick={({ row }) => setPartyId(row.partyId)}
            localeText={{ noRowsLabel: 'Nothing is payable.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>

        <Paper variant="outlined">
          <Typography variant="h6" component="h2" sx={{ px: 3, pt: 2.5, pb: 1 }}>
            Outstanding bills
          </Typography>
          <DataGrid
            aria-label="Outstanding bills"
            rows={shown.map((bill) => ({ ...bill, id: bill.billId }))}
            columns={billColumns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={shown.length <= 50}
            onRowClick={({ row }) => navigate(`/c/${company.id}/bills/${row.billId}`)}
            localeText={{ noRowsLabel: 'No bills match these filters.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
