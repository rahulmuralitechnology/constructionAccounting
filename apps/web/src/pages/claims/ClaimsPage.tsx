import { useMemo, useState } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import BadgeIcon from '@mui/icons-material/Badge';
import PolicyIcon from '@mui/icons-material/Policy';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  can,
  CLAIM_METHOD_LABELS,
  CLAIM_STATUS_LABELS,
  claimEmployeeLabel,
  claimRouteLabel,
  formatIsoDate,
  formatPaise,
  missingReceiptSummaryLabel,
  partyLabel,
  type ClaimStatus,
  type CompanySummary,
  type ExpenseClaimSummary,
  type Party,
} from '@ledgerworks/domain';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { EmptyStateCard } from '../../components/EmptyStateCard';
import { SpendingChooserStrip } from '../../components/SpendingChooserStrip';
import { DocumentStatusChip } from '../../components/StatusChip';
import { BillableStatusChip } from '../billable-costs/BillableStatusChip';
import { CompanyHeader } from '../company/CompanyHeader';
import { PolicyFlagsSummaryChip } from '../expenses/PolicyFlagsAlert';
import { claimStatusChipProps } from './claimStatusChip';

export interface ClaimsData {
  company: CompanySummary;
  claims: ExpenseClaimSummary[];
  employees: Party[];
}

const STATUS_OPTIONS = Object.entries(CLAIM_STATUS_LABELS) as [ClaimStatus, string][];

const columns: GridColDef<ExpenseClaimSummary>[] = [
  { field: 'claimNumber', headerName: 'Number', width: 125 },
  {
    field: 'employee',
    headerName: 'Employee',
    width: 190,
    valueGetter: (_value, row) => claimEmployeeLabel(row),
  },
  {
    field: 'travelDates',
    headerName: 'Travel dates',
    width: 205,
    valueGetter: (_value, row) => `${formatIsoDate(row.fromDate)} – ${formatIsoDate(row.toDate)}`,
  },
  {
    field: 'route',
    headerName: 'Route',
    width: 180,
    valueGetter: (_value, row) => claimRouteLabel(row),
  },
  {
    field: 'method',
    headerName: 'Method',
    width: 145,
    valueGetter: (_value, row) => CLAIM_METHOD_LABELS[row.method],
  },
  { field: 'purpose', headerName: 'Purpose', flex: 1, minWidth: 180 },
  {
    field: 'receipts',
    headerName: 'Receipts',
    width: 185,
    sortable: false,
    renderCell: ({ row }) => (
      <Chip
        size="small"
        color={row.missingReceiptCount > 0 ? 'warning' : 'success'}
        variant={row.missingReceiptCount > 0 ? 'filled' : 'outlined'}
        label={missingReceiptSummaryLabel(row.missingReceiptCount, row.method)}
      />
    ),
  },
  {
    field: 'policyFlags',
    headerName: 'Policy',
    width: 165,
    sortable: false,
    renderCell: ({ row }) =>
      (row.policyFlags?.length ?? 0) > 0 ? (
        <PolicyFlagsSummaryChip flags={row.policyFlags} />
      ) : (
        <Typography variant="body2" color="text.secondary">
          —
        </Typography>
      ),
  },
  {
    field: 'totalPaise',
    headerName: 'Total',
    width: 140,
    type: 'number',
    valueFormatter: (value: number) => formatPaise(value),
  },
  {
    field: 'billableStatus',
    headerName: 'Billability',
    width: 135,
    renderCell: ({ row }) => <BillableStatusChip status={row.billableStatus} />,
  },
  {
    field: 'status',
    headerName: 'Status',
    width: 195,
    renderCell: ({ value }) => (
      <DocumentStatusChip
        status={value as ClaimStatus}
        {...claimStatusChipProps(value as ClaimStatus)}
        label={CLAIM_STATUS_LABELS[value as ClaimStatus]}
      />
    ),
  },
];

export function ClaimsPage() {
  const { company, claims, employees } = useLoaderData() as ClaimsData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const [employeeFilter, setEmployeeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const canCreate = can(company.role, 'accounting', 'create');

  const filteredClaims = useMemo(
    () =>
      claims.filter(
        (claim) =>
          (employeeFilter === 'all' || claim.employeeId === employeeFilter) &&
          (statusFilter === 'all' || claim.status === statusFilter),
      ),
    [claims, employeeFilter, statusFilter],
  );

  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Travel & Site Claims"
          subtitle="Employee travel, allowance, and site reimbursement claims"
          actions={
            <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
              <Button
                variant="outlined"
                startIcon={<PolicyIcon />}
                onClick={() => navigate(`/c/${company.id}/expense-policies`)}
              >
                Expense policies
              </Button>
              <Button
                variant="outlined"
                startIcon={<BadgeIcon />}
                onClick={() => navigate(`/c/${company.id}/tada-grades`)}
              >
                Travel grades
              </Button>
              {canCreate && (
                <Button
                  variant="contained"
                  startIcon={<AddIcon />}
                  disabled={isOfflineReadOnly}
                  onClick={() => navigate(`/c/${company.id}/claims/new`)}
                >
                  New travel claim
                </Button>
              )}
            </Stack>
          }
        />

        <SpendingChooserStrip companyId={company.id} current="claims" />

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            select
            size="small"
            label="Filter by employee"
            value={employeeFilter}
            onChange={(event) => setEmployeeFilter(event.target.value)}
            sx={{ minWidth: { sm: 240 } }}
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
            sx={{ minWidth: { sm: 230 } }}
          >
            <MenuItem value="all">All statuses</MenuItem>
            {STATUS_OPTIONS.map(([value, label]) => (
              <MenuItem key={value} value={value}>
                {label}
              </MenuItem>
            ))}
          </TextField>
        </Stack>

        <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
          <DataGrid
            aria-label="TA/DA claims"
            rows={filteredClaims}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={filteredClaims.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/claims/${row.id}`)}
            slots={{
              noRowsOverlay: () =>
                claims.length > 0 ? (
                  <EmptyStateCard
                    title="No matching travel claims."
                    description="Try clearing the employee or status filter to see all claims."
                  />
                ) : (
                  <EmptyStateCard
                    title="No TA/DA claims recorded yet."
                    description="Record travel and site expenses paid by staff from their own pocket so they can be approved and reimbursed."
                    example="e.g. site visit taxi fare, hotel receipt, or daily travel allowance"
                    actionLabel={canCreate ? 'Submit your first claim' : undefined}
                    actionDisabled={isOfflineReadOnly}
                    onAction={() => navigate(`/c/${company.id}/claims/new`)}
                    helpTo={`/help?companyId=${company.id}&guide=claims-guide`}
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
      </Stack>
    </Container>
  );
}
