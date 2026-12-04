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
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import PaymentsIcon from '@mui/icons-material/Payments';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  can,
  CLAIM_STATUS_LABELS,
  employeeReimbursementTotals,
  formatIsoDate,
  formatPaise,
  partyLabel,
  paymentModeLabel,
  reimbursementEmployeeLabel,
  type CompanySummary,
  type EmployeeReimbursementSummary,
  type Party,
  type PayableClaim,
} from '@ledgerworks/domain';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { claimStatusChipProps } from '../claims/claimStatusChip';
import { CompanyHeader } from '../company/CompanyHeader';

export interface ReimbursementsData {
  company: CompanySummary;
  payableClaims: PayableClaim[];
  reimbursements: EmployeeReimbursementSummary[];
  employees: Party[];
}

type ReimbursementsTab = 'payable' | 'payments';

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

export function ReimbursementsPage() {
  const { company, payableClaims, reimbursements, employees } =
    useLoaderData() as ReimbursementsData;
  const { isOfflinePostingBlocked } = useOfflineRestrictions();
  const navigate = useNavigate();
  const [employeeFilter, setEmployeeFilter] = useState<string>('all');
  const [tab, setTab] = useState<ReimbursementsTab>('payable');

  const canPay = can(company.role, 'accounting', 'post');

  const filteredPayableClaims = useMemo(
    () =>
      payableClaims.filter(
        (claim) => employeeFilter === 'all' || claim.employeeId === employeeFilter,
      ),
    [payableClaims, employeeFilter],
  );

  const filteredReimbursements = useMemo(
    () =>
      reimbursements.filter(
        (item) => employeeFilter === 'all' || item.employeeId === employeeFilter,
      ),
    [reimbursements, employeeFilter],
  );

  const totals = useMemo(
    () => employeeReimbursementTotals(filteredPayableClaims, filteredReimbursements),
    [filteredPayableClaims, filteredReimbursements],
  );

  const payableColumns: GridColDef<PayableClaim>[] = [
    {
      field: 'claimNumber',
      headerName: 'Claim no.',
      width: 130,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={`/c/${company.id}/claims/${row.claimId}`}
          onClick={(event) => event.stopPropagation()}
        >
          {row.claimNumber}
        </Link>
      ),
    },
    {
      field: 'employee',
      headerName: 'Employee',
      width: 190,
      valueGetter: (_value, row) => partyLabel({ code: row.employeeCode, name: row.employeeName }),
    },
    {
      field: 'dates',
      headerName: 'Travel dates',
      width: 205,
      valueGetter: (_value, row) => `${formatIsoDate(row.fromDate)} – ${formatIsoDate(row.toDate)}`,
    },
    { field: 'purpose', headerName: 'Purpose', flex: 1, minWidth: 160 },
    {
      field: 'status',
      headerName: 'Status',
      width: 120,
      renderCell: ({ row }) => (
        <Chip
          size="small"
          {...claimStatusChipProps(row.status)}
          label={CLAIM_STATUS_LABELS[row.status]}
        />
      ),
    },
    {
      field: 'totalPaise',
      headerName: 'Claim total',
      width: 135,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'advanceAppliedPaise',
      headerName: 'Advance applied',
      width: 145,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'payablePaise',
      headerName: 'Payable',
      width: 140,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
    ...(canPay
      ? ([
          {
            field: 'actions',
            headerName: '',
            width: 95,
            sortable: false,
            filterable: false,
            renderCell: ({ row }) => (
              <Button
                size="small"
                variant="outlined"
                aria-label={`Pay ${row.claimNumber}`}
                disabled={isOfflinePostingBlocked}
                onClick={(event) => {
                  event.stopPropagation();
                  navigate(
                    `/c/${company.id}/reimbursements/new?employeeId=${row.employeeId}&claimId=${row.claimId}`,
                  );
                }}
              >
                Pay
              </Button>
            ),
          },
        ] satisfies GridColDef<PayableClaim>[])
      : []),
  ];

  const paymentColumns: GridColDef<EmployeeReimbursementSummary>[] = [
    {
      field: 'reimbursementNumber',
      headerName: 'Number',
      width: 130,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={`/c/${company.id}/reimbursements/${row.id}`}
          onClick={(event) => event.stopPropagation()}
        >
          {row.reimbursementNumber}
        </Link>
      ),
    },
    {
      field: 'paymentDate',
      headerName: 'Date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'employee',
      headerName: 'Employee',
      width: 190,
      valueGetter: (_value, row) => reimbursementEmployeeLabel(row),
    },
    {
      field: 'claims',
      headerName: 'Claims settled',
      flex: 1,
      minWidth: 160,
      valueGetter: (_value, row) => row.claimNumbers.join(', '),
    },
    {
      field: 'mode',
      headerName: 'Mode',
      width: 130,
      valueGetter: (_value, row) => paymentModeLabel(row.mode),
    },
    { field: 'paidFromLedgerName', headerName: 'Paid from', width: 170 },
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
      headerName: 'Amount paid',
      width: 145,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
  ];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Employee reimbursements"
          actions={
            canPay ? (
              <Button
                variant="contained"
                startIcon={<PaymentsIcon />}
                disabled={isOfflinePostingBlocked}
                onClick={() => navigate(`/c/${company.id}/reimbursements/new`)}
              >
                Pay reimbursement
              </Button>
            ) : undefined
          }
        />

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
            <SummaryStat
              label="Total payable to employees"
              value={formatPaise(totals.totalPayablePaise)}
              hint={`${totals.payableClaimCount} payable claim${totals.payableClaimCount === 1 ? '' : 's'} across ${totals.payableEmployeeCount} employee${totals.payableEmployeeCount === 1 ? '' : 's'}`}
            />
            <SummaryStat
              label="Paid reimbursements"
              value={formatPaise(totals.totalPaidPaise)}
              hint={`${totals.paidCount} reimbursement payment${totals.paidCount === 1 ? '' : 's'} recorded`}
            />
          </Stack>
        </Paper>

        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
        >
          <Tabs
            value={tab}
            onChange={(_event, next: ReimbursementsTab) => setTab(next)}
            aria-label="Reimbursements view"
            variant="scrollable"
            scrollButtons="auto"
            allowScrollButtonsMobile
          >
            <Tab value="payable" label={`Payable claims (${filteredPayableClaims.length})`} />
            <Tab
              value="payments"
              label={`Reimbursement payments (${filteredReimbursements.length})`}
            />
          </Tabs>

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
        </Stack>

        <Paper variant="outlined">
          {tab === 'payable' ? (
            <DataGrid
              aria-label="Payable claims"
              getRowId={(row) => row.claimId}
              rows={filteredPayableClaims}
              columns={payableColumns}
              autoHeight
              disableVirtualization
              disableRowSelectionOnClick
              hideFooter={filteredPayableClaims.length <= 25}
              onRowClick={({ row }) => navigate(`/c/${company.id}/claims/${row.claimId}`)}
              localeText={{ noRowsLabel: 'No approved or posted claims awaiting reimbursement.' }}
              sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
            />
          ) : (
            <DataGrid
              aria-label="Reimbursement payments"
              rows={filteredReimbursements}
              columns={paymentColumns}
              autoHeight
              disableVirtualization
              disableRowSelectionOnClick
              hideFooter={filteredReimbursements.length <= 25}
              onRowClick={({ row }) => navigate(`/c/${company.id}/reimbursements/${row.id}`)}
              localeText={{ noRowsLabel: 'No employee reimbursements paid yet.' }}
              sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
            />
          )}
        </Paper>
      </Stack>
    </Container>
  );
}
