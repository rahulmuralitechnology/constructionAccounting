import { useMemo, useState } from 'react';
import { Link as RouterLink, useLoaderData, useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  ADVANCE_STATUS_LABELS,
  advanceEmployeeLabel,
  can,
  employeeAdvanceTotals,
  formatIsoDate,
  formatPaise,
  partyLabel,
  paymentModeLabel,
  type AdvanceStatus,
  type CompanySummary,
  type EmployeeAdvanceSummary,
  type Party,
} from '@ledgerworks/domain';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { CompanyHeader } from '../company/CompanyHeader';
import { advanceStatusChipProps } from './advanceStatusChip';

export interface EmployeeAdvancesData {
  company: CompanySummary;
  advances: EmployeeAdvanceSummary[];
  employees: Party[];
}

const STATUS_OPTIONS = Object.entries(ADVANCE_STATUS_LABELS) as [AdvanceStatus, string][];

function SummaryStat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Box sx={{ flex: 1 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h5" component="p" aria-label={label}>
        {value}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {hint}
      </Typography>
    </Box>
  );
}

export function EmployeeAdvancesPage() {
  const { company, advances, employees } = useLoaderData() as EmployeeAdvancesData;
  const { isOfflinePostingBlocked } = useOfflineRestrictions();
  const navigate = useNavigate();
  const [employeeFilter, setEmployeeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const canIssue = can(company.role, 'accounting', 'post');

  const filteredAdvances = useMemo(
    () =>
      advances.filter(
        (advance) =>
          (employeeFilter === 'all' || advance.employeeId === employeeFilter) &&
          (statusFilter === 'all' || advance.status === statusFilter),
      ),
    [advances, employeeFilter, statusFilter],
  );

  const totals = useMemo(() => employeeAdvanceTotals(filteredAdvances), [filteredAdvances]);

  const columns: GridColDef<EmployeeAdvanceSummary>[] = [
    { field: 'advanceNumber', headerName: 'Number', width: 120 },
    {
      field: 'advanceDate',
      headerName: 'Date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'employee',
      headerName: 'Employee',
      width: 190,
      valueGetter: (_value, row) => advanceEmployeeLabel(row),
    },
    { field: 'purpose', headerName: 'Purpose', flex: 1, minWidth: 180 },
    {
      field: 'mode',
      headerName: 'Mode',
      width: 130,
      valueGetter: (_value, row) => paymentModeLabel(row.mode),
    },
    { field: 'advanceLedgerName', headerName: 'Advance ledger', width: 170 },
    {
      field: 'voucher',
      headerName: 'Voucher',
      width: 145,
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
      field: 'amountPaise',
      headerName: 'Issued',
      width: 135,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'settledPaise',
      headerName: 'Settled',
      width: 135,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'outstandingPaise',
      headerName: 'Outstanding',
      width: 140,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 145,
      renderCell: ({ value }) => (
        <Chip
          size="small"
          {...advanceStatusChipProps(value as AdvanceStatus)}
          label={ADVANCE_STATUS_LABELS[value as AdvanceStatus]}
        />
      ),
    },
  ];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Employee advances"
          actions={
            canIssue ? (
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                disabled={isOfflinePostingBlocked}
                onClick={() => navigate(`/c/${company.id}/employee-advances/new`)}
              >
                Issue advance
              </Button>
            ) : undefined
          }
        />

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
            <SummaryStat
              label="Total issued"
              value={formatPaise(totals.totalIssuedPaise)}
              hint={`${filteredAdvances.length} advance${filteredAdvances.length === 1 ? '' : 's'} shown`}
            />
            <SummaryStat
              label="Total settled"
              value={formatPaise(totals.totalSettledPaise)}
              hint="Adjusted against claims or refunded"
            />
            <SummaryStat
              label="Outstanding advances"
              value={formatPaise(totals.totalOutstandingPaise)}
              hint={`${totals.openCount} advance${totals.openCount === 1 ? '' : 's'} pending settlement`}
            />
          </Stack>
        </Paper>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            select
            size="small"
            label="Filter by employee"
            value={employeeFilter}
            onChange={(event) => setEmployeeFilter(event.target.value)}
            sx={{ minWidth: { xs: 0, sm: 240 } }}
          >
            <MenuItem value="all">All employees</MenuItem>
            {employees.map((employee) => (
              <MenuItem key={employee.id} value={employee.id}>
                {partyLabel(employee)}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            select
            size="small"
            label="Filter by status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            sx={{ minWidth: { xs: 0, sm: 220 } }}
          >
            <MenuItem value="all">All statuses</MenuItem>
            {STATUS_OPTIONS.map(([value, label]) => (
              <MenuItem key={value} value={value}>
                {label}
              </MenuItem>
            ))}
          </TextField>
        </Stack>

        <Paper variant="outlined">
          <DataGrid
            aria-label="Employee advances"
            rows={filteredAdvances}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={filteredAdvances.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/employee-advances/${row.id}`)}
            localeText={{ noRowsLabel: 'No employee advances issued yet.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
