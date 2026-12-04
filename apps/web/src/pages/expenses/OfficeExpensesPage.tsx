import { useMemo, useState } from 'react';
import { useLoaderData, useNavigate, useRevalidator } from 'react-router';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import AddIcon from '@mui/icons-material/Add';
import CategoryIcon from '@mui/icons-material/Category';
import PolicyIcon from '@mui/icons-material/Policy';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  can,
  expensePayeeLabel,
  formatIsoDate,
  formatPaise,
  OFFICE_EXPENSE_STATUS_LABELS,
  sortExpenseCategories,
  type CompanySummary,
  type DimensionValue,
  type ExpenseCategory,
  type Ledger,
  type OfficeExpenseStatus,
  type OfficeExpenseSummary,
  type Project,
  type TaxCode,
} from '@ledgerworks/domain';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { EmptyStateCard } from '../../components/EmptyStateCard';
import { SpendingChooserStrip } from '../../components/SpendingChooserStrip';
import { DocumentStatusChip } from '../../components/StatusChip';
import { BillableStatusChip } from '../billable-costs/BillableStatusChip';
import { CompanyHeader } from '../company/CompanyHeader';
import { ManageExpenseCategoriesDialog } from './CategoryDialog';
import { PolicyFlagsSummaryChip } from './PolicyFlagsAlert';

export interface OfficeExpensesData {
  company: CompanySummary;
  expenses: OfficeExpenseSummary[];
  categories: ExpenseCategory[];
  expenseLedgers: Ledger[];
  departments: DimensionValue[];
  projects: Project[];
  sites: DimensionValue[];
  taxCodes?: TaxCode[];
}

const STATUS_OPTIONS = Object.entries(OFFICE_EXPENSE_STATUS_LABELS) as [
  OfficeExpenseStatus,
  string,
][];

const columns: GridColDef<OfficeExpenseSummary>[] = [
  { field: 'expenseNumber', headerName: 'Number', width: 130 },
  {
    field: 'expenseDate',
    headerName: 'Date',
    width: 125,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  { field: 'categoryName', headerName: 'Category', width: 150 },
  { field: 'description', headerName: 'Description', flex: 1, minWidth: 200 },
  {
    field: 'payee',
    headerName: 'Vendor / payee',
    width: 170,
    valueGetter: (_value, row) => expensePayeeLabel(row) || '—',
  },
  { field: 'expenseLedgerName', headerName: 'Expense ledger', width: 180 },
  {
    field: 'totalPaise',
    headerName: 'Total',
    width: 145,
    type: 'number',
    valueFormatter: (value: number) => formatPaise(value),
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
    field: 'voucher',
    headerName: 'Voucher',
    width: 140,
    valueGetter: (_value, row) => row.voucher?.number ?? '—',
  },
  {
    field: 'billableStatus',
    headerName: 'Billability',
    width: 135,
    renderCell: ({ row }) => <BillableStatusChip status={row.billableStatus} />,
  },
  {
    field: 'inputTaxEligible',
    headerName: 'Claimable GST (ITC)',
    width: 155,
    renderCell: ({ row }) =>
      row.taxPaise <= 0 && row.inputTaxEligible !== false ? (
        <Typography variant="body2" color="text.secondary">
          —
        </Typography>
      ) : (
        <Chip
          size="small"
          color={row.inputTaxEligible === false ? 'warning' : 'success'}
          variant={row.inputTaxEligible === false ? 'filled' : 'outlined'}
          label={row.inputTaxEligible === false ? 'Ineligible ITC' : 'Eligible ITC'}
        />
      ),
  },
  {
    field: 'status',
    headerName: 'Status',
    width: 120,
    renderCell: ({ value }) => (
      <DocumentStatusChip
        status={value as OfficeExpenseStatus}
        label={OFFICE_EXPENSE_STATUS_LABELS[value as OfficeExpenseStatus]}
      />
    ),
  },
];

export function OfficeExpensesPage() {
  const {
    company,
    expenses,
    categories,
    expenseLedgers,
    departments,
    projects,
    sites,
    taxCodes = [],
  } = useLoaderData() as OfficeExpensesData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [managingCategories, setManagingCategories] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const canCreate = can(company.role, 'accounting', 'create');
  const canEdit = can(company.role, 'accounting', 'edit');
  const sortedCategories = useMemo(() => sortExpenseCategories(categories), [categories]);

  const filteredExpenses = useMemo(
    () =>
      expenses.filter(
        (exp) =>
          (categoryFilter === 'all' || exp.categoryId === categoryFilter) &&
          (statusFilter === 'all' || exp.status === statusFilter),
      ),
    [expenses, categoryFilter, statusFilter],
  );

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Office Expenses"
          subtitle="Direct office, site, and vendor expenses with receipts"
          actions={
            <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }}>
              <Button
                variant="outlined"
                startIcon={<PolicyIcon />}
                onClick={() => navigate(`/c/${company.id}/expense-policies`)}
              >
                Expense policies
              </Button>
              <Button
                variant="outlined"
                startIcon={<AccountTreeIcon />}
                onClick={() => navigate(`/c/${company.id}/expense-categories`)}
              >
                Category mapping
              </Button>
              <Button
                variant="outlined"
                startIcon={<CategoryIcon />}
                onClick={() => setManagingCategories(true)}
              >
                Manage categories
              </Button>
              {canCreate && (
                <Button
                  variant="contained"
                  startIcon={<AddIcon />}
                  disabled={isOfflineReadOnly}
                  onClick={() => navigate(`/c/${company.id}/expenses/new`)}
                >
                  New office expense
                </Button>
              )}
            </Stack>
          }
        />

        <SpendingChooserStrip companyId={company.id} current="expenses" />

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            select
            size="small"
            label="Filter by category"
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
            sx={{ minWidth: { xs: 0, sm: 220 } }}
          >
            <MenuItem value="all">All categories</MenuItem>
            {sortedCategories.map((cat) => (
              <MenuItem key={cat.id} value={cat.id}>
                {cat.name}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            select
            size="small"
            label="Filter by status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            sx={{ minWidth: { xs: 0, sm: 200 } }}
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
            aria-label="Office expenses"
            rows={filteredExpenses}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={filteredExpenses.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/expenses/${row.id}`)}
            slots={{
              noRowsOverlay: () =>
                expenses.length > 0 ? (
                  <EmptyStateCard
                    title="No matching office expenses."
                    description="Try clearing the category or status filter to see all recorded expenses."
                  />
                ) : (
                  <EmptyStateCard
                    title="No office expenses recorded yet."
                    description="Use Office Expenses for everyday spending like fuel, electricity, tea, repairs, or rent."
                    example="e.g. site diesel, tea, office rent, or electricity bill"
                    actionLabel={canCreate ? 'Record your first office expense' : undefined}
                    actionDisabled={isOfflineReadOnly}
                    onAction={() => navigate(`/c/${company.id}/expenses/new`)}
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

      {managingCategories && (
        <ManageExpenseCategoriesDialog
          companyId={company.id}
          categories={sortedCategories}
          expenseLedgers={expenseLedgers}
          departments={departments}
          projects={projects}
          sites={sites}
          taxCodes={taxCodes}
          canCreate={!isOfflineReadOnly && canCreate}
          canEdit={!isOfflineReadOnly && canEdit}
          onClose={() => setManagingCategories(false)}
          onOpenPage={() => {
            setManagingCategories(false);
            navigate(`/c/${company.id}/expense-categories`);
          }}
          onCreated={async (created) => {
            await revalidator.revalidate();
            setNotice(`Category "${created.name}" created.`);
          }}
          onUpdated={async (updated) => {
            await revalidator.revalidate();
            setNotice(`Mapping saved for "${updated.name}".`);
          }}
        />
      )}

      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}
