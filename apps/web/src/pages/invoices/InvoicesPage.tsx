import { Link as RouterLink, useLoaderData, useNavigate } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  INVOICE_STATUS_LABELS,
  can,
  formatIsoDate,
  formatPaise,
  invoiceOutstanding,
  invoiceRetentionHeld,
  todayInIndia,
  type CompanySummary,
  type InvoiceStatus,
  type InvoiceSummary,
} from '@ledgerworks/domain';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { CompanyHeader } from '../company/CompanyHeader';

export interface InvoicesData {
  company: CompanySummary;
  invoices: InvoiceSummary[];
}

const money = (value: number) => formatPaise(value);

const columns: GridColDef<InvoiceSummary>[] = [
  { field: 'invoiceNumber', headerName: 'Invoice no.', width: 130 },
  {
    field: 'invoiceDate',
    headerName: 'Invoice date',
    width: 130,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  { field: 'partyName', headerName: 'Customer', flex: 1, minWidth: 200 },
  { field: 'projectName', headerName: 'Project', width: 180 },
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
    headerName: 'Receivable',
    width: 150,
    type: 'number',
    valueGetter: (_, row) => (row.status === 'posted' ? invoiceOutstanding(row) : null),
    valueFormatter: (value: number | null) => (value === null ? '' : money(value)),
  },
  {
    field: 'status',
    headerName: 'Status',
    width: 120,
    renderCell: ({ value }) => (
      <Chip size="small" label={INVOICE_STATUS_LABELS[value as InvoiceStatus]} />
    ),
  },
  {
    field: 'interState',
    headerName: 'GST type',
    width: 115,
    valueGetter: (_value, row) => (row.interState ? 'IGST' : 'CGST/SGST'),
  },
];

export function InvoicesPage() {
  const { company, invoices } = useLoaderData() as InvoicesData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const today = todayInIndia();
  const retentionDue = invoices.filter(
    (invoice) =>
      invoice.status === 'posted' &&
      invoiceRetentionHeld(invoice) > 0 &&
      Boolean(invoice.retentionReleaseDate && invoice.retentionReleaseDate <= today),
  );

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Client invoices"
          actions={
            can(company.role, 'accounting', 'create') && (
              <Stack direction="row" spacing={1}>
                <Button
                  variant="outlined"
                  disabled={isOfflineReadOnly}
                  onClick={() => navigate(`/c/${company.id}/billable-costs?view=ready_to_bill`)}
                >
                  Bill exact costs
                </Button>
                <Button
                  variant="contained"
                  startIcon={<AddIcon />}
                  disabled={isOfflineReadOnly}
                  onClick={() => navigate(`/c/${company.id}/invoices/new`)}
                >
                  New invoice
                </Button>
              </Stack>
            )
          }
        />
        {retentionDue.length > 0 && (
          <Alert severity="info" aria-label="Retention due for release">
            Retention is due for release on{' '}
            {retentionDue.map((invoice, index) => (
              <span key={invoice.id}>
                {index > 0 && ', '}
                <Link component={RouterLink} to={`/c/${company.id}/invoices/${invoice.id}`}>
                  {invoice.invoiceNumber}
                </Link>{' '}
                ({formatPaise(invoiceRetentionHeld(invoice))})
              </span>
            ))}
            .
          </Alert>
        )}
        <Paper variant="outlined">
          <DataGrid
            aria-label="Invoices"
            rows={invoices}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={invoices.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/invoices/${row.id}`)}
            localeText={{ noRowsLabel: 'No invoices yet.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
