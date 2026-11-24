import { useMemo, useState } from 'react';
import { useLoaderData, useNavigate, useRevalidator } from 'react-router';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import ReceiptIcon from '@mui/icons-material/Receipt';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  can,
  sortExpenseCategories,
  type CompanySummary,
  type DimensionValue,
  type ExpenseCategory,
  type Ledger,
  type Project,
  type TaxCode,
} from '@ledgerworks/domain';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { CompanyHeader } from '../company/CompanyHeader';
import { AddExpenseCategoryDialog, EditExpenseCategoryDialog } from './CategoryDialog';

export interface ExpenseCategoriesData {
  company: CompanySummary;
  categories: ExpenseCategory[];
  expenseLedgers: Ledger[];
  departments: DimensionValue[];
  projects: Project[];
  sites: DimensionValue[];
  taxCodes: TaxCode[];
}

export function ExpenseCategoriesPage() {
  const { company, categories, expenseLedgers, departments, projects, sites, taxCodes } =
    useLoaderData() as ExpenseCategoriesData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const revalidator = useRevalidator();

  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ExpenseCategory | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const canCreate = can(company.role, 'accounting', 'create');
  const canEdit = can(company.role, 'accounting', 'edit');
  const sortedCategories = useMemo(() => sortExpenseCategories(categories), [categories]);

  const columns = useMemo<GridColDef<ExpenseCategory>[]>(() => {
    const base: GridColDef<ExpenseCategory>[] = [
      { field: 'name', headerName: 'Category', minWidth: 140, flex: 1 },
      {
        field: 'isSystem',
        headerName: 'Kind',
        width: 105,
        renderCell: ({ row }) => (
          <Chip
            size="small"
            variant={row.isSystem ? 'outlined' : 'filled'}
            label={row.isSystem ? 'Built-in' : 'Custom'}
          />
        ),
      },
      {
        field: 'defaultLedgerName',
        headerName: 'Default expense ledger',
        minWidth: 175,
        flex: 1.3,
        valueGetter: (_value, row) => row.defaultLedgerName ?? '—',
      },
      {
        field: 'defaultDepartmentName',
        headerName: 'Default department',
        minWidth: 145,
        flex: 1,
        valueGetter: (_value, row) => row.defaultDepartmentName ?? '—',
      },
      {
        field: 'defaultProjectName',
        headerName: 'Default project',
        minWidth: 145,
        flex: 1,
        valueGetter: (_value, row) => row.defaultProjectName ?? '—',
      },
      {
        field: 'defaultSiteName',
        headerName: 'Default site',
        minWidth: 135,
        flex: 0.9,
        valueGetter: (_value, row) => row.defaultSiteName ?? '—',
      },
      {
        field: 'defaultTaxCodeCode',
        headerName: 'Default tax code',
        minWidth: 150,
        flex: 1,
        valueGetter: (_value, row) =>
          row.defaultTaxCodeCode && row.defaultTaxCodeName
            ? `${row.defaultTaxCodeCode} · ${row.defaultTaxCodeName}`
            : '—',
      },
    ];

    if (canEdit) {
      base.push({
        field: 'actions',
        headerName: 'Actions',
        width: 140,
        sortable: false,
        filterable: false,
        disableColumnMenu: true,
        align: 'right',
        headerAlign: 'right',
        renderCell: ({ row }) => (
          <Button
            size="small"
            disabled={isOfflineReadOnly}
            onClick={(event) => {
              event.stopPropagation();
              setEditing(row);
            }}
          >
            Edit mapping
          </Button>
        ),
      });
    }

    return base;
  }, [canEdit, isOfflineReadOnly]);

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Expense categories"
          actions={
            <Stack direction="row" spacing={1.5}>
              <Button
                variant="outlined"
                startIcon={<ReceiptIcon />}
                onClick={() => navigate(`/c/${company.id}/expenses`)}
              >
                Office expenses
              </Button>
              {canCreate && (
                <Button
                  variant="contained"
                  startIcon={<AddIcon />}
                  disabled={isOfflineReadOnly}
                  onClick={() => setAdding(true)}
                >
                  Add custom category
                </Button>
              )}
            </Stack>
          }
        />

        <Typography color="text.secondary">
          Map each built-in or custom expense category to its default expense ledger and optional
          default department, project, and site. Choosing a category on a new office expense
          auto-fills its mapped defaults; changing a mapping affects new expenses only.
        </Typography>

        <Paper variant="outlined">
          <DataGrid
            aria-label="Expense categories"
            rows={sortedCategories}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={sortedCategories.length <= 25}
            localeText={{ noRowsLabel: 'No expense categories configured.' }}
            sx={{ border: 0 }}
          />
        </Paper>
      </Stack>

      {adding && (
        <AddExpenseCategoryDialog
          companyId={company.id}
          expenseLedgers={expenseLedgers}
          departments={departments}
          projects={projects}
          sites={sites}
          taxCodes={taxCodes}
          onClose={() => setAdding(false)}
          onCreated={async (created) => {
            setAdding(false);
            await revalidator.revalidate();
            setNotice(`Category "${created.name}" created.`);
          }}
        />
      )}

      {editing && (
        <EditExpenseCategoryDialog
          companyId={company.id}
          category={editing}
          expenseLedgers={expenseLedgers}
          departments={departments}
          projects={projects}
          sites={sites}
          taxCodes={taxCodes}
          onClose={() => setEditing(null)}
          onUpdated={async (updated) => {
            setEditing(null);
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
