import { useLoaderData, useNavigate } from 'react-router';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  BILL_STATUS_LABELS,
  billNetPayable,
  can,
  formatIsoDate,
  formatPaise,
  type BillStatus,
  type BillSummary,
  type CompanySummary,
} from '@ledgerworks/domain';
import { CompanyHeader } from '../company/CompanyHeader';

export interface BillsData {
  company: CompanySummary;
  bills: BillSummary[];
}

const money = (value: number) => formatPaise(value);

const columns: GridColDef<BillSummary>[] = [
  {
    field: 'invoiceDate',
    headerName: 'Invoice date',
    width: 130,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  { field: 'supplierInvoiceNumber', headerName: 'Invoice no.', width: 150 },
  { field: 'partyName', headerName: 'Supplier', flex: 1, minWidth: 200 },
  {
    field: 'dueDate',
    headerName: 'Due date',
    width: 130,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  {
    field: 'subtotalPaise',
    headerName: 'Amount',
    width: 140,
    type: 'number',
    valueFormatter: money,
  },
  { field: 'taxPaise', headerName: 'GST', width: 130, type: 'number', valueFormatter: money },
  { field: 'totalPaise', headerName: 'Total', width: 150, type: 'number', valueFormatter: money },
  {
    field: 'outstandingPaise',
    headerName: 'Outstanding',
    width: 150,
    type: 'number',
    valueGetter: (_, row) => (row.status === 'posted' ? billNetPayable(row) - row.paidPaise : null),
    valueFormatter: (value: number | null) => (value === null ? '' : money(value)),
  },
  {
    field: 'status',
    headerName: 'Status',
    width: 120,
    renderCell: ({ value }) => (
      <Chip size="small" label={BILL_STATUS_LABELS[value as BillStatus]} />
    ),
  },
];

export function BillsPage() {
  const { company, bills } = useLoaderData() as BillsData;
  const navigate = useNavigate();

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Supplier bills"
          actions={
            can(company.role, 'accounting', 'create') && (
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                onClick={() => navigate(`/c/${company.id}/bills/new`)}
              >
                New bill
              </Button>
            )
          }
        />
        <Paper variant="outlined">
          <DataGrid
            aria-label="Bills"
            rows={bills}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={bills.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/bills/${row.id}`)}
            localeText={{ noRowsLabel: 'No bills yet.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
