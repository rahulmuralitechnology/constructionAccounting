import { useLoaderData, useNavigate } from 'react-router';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  can,
  formatIsoDate,
  formatPaise,
  paymentModeLabel,
  type CompanySummary,
  type PaymentMode,
  type ReceiptSummary,
} from '@ledgerworks/domain';
import { CompanyHeader } from '../company/CompanyHeader';

export interface ReceiptsData {
  company: CompanySummary;
  receipts: ReceiptSummary[];
}

const columns: GridColDef<ReceiptSummary>[] = [
  {
    field: 'receiptDate',
    headerName: 'Date',
    width: 120,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  {
    field: 'voucher',
    headerName: 'Voucher',
    width: 150,
    valueGetter: (_, row) => row.voucher.number,
  },
  { field: 'partyName', headerName: 'Client', flex: 1, minWidth: 200 },
  {
    field: 'mode',
    headerName: 'Mode',
    width: 140,
    valueFormatter: (value: PaymentMode) => paymentModeLabel(value),
  },
  { field: 'reference', headerName: 'Reference', width: 150 },
  {
    field: 'chequeDate',
    headerName: 'Cheque date',
    width: 120,
    valueGetter: (_value, row) => (row.chequeDate ? formatIsoDate(row.chequeDate) : '—'),
  },
  {
    field: 'bankReference',
    headerName: 'Bank ref',
    width: 140,
    valueGetter: (_value, row) => row.bankReference || '—',
  },
  {
    field: 'attachmentCount',
    headerName: 'Evidence',
    width: 100,
    valueGetter: (_value, row) =>
      row.attachmentCount
        ? `${row.attachmentCount} file${row.attachmentCount === 1 ? '' : 's'}`
        : '—',
  },
  {
    field: 'amountPaise',
    headerName: 'Amount',
    width: 145,
    type: 'number',
    valueFormatter: (value: number) => formatPaise(value),
  },
  {
    field: 'unallocatedPaise',
    headerName: 'Unallocated',
    width: 145,
    type: 'number',
    valueFormatter: (value: number) => formatPaise(value),
  },
];

export function ReceiptsPage() {
  const { company, receipts } = useLoaderData() as ReceiptsData;
  const navigate = useNavigate();

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Money Received"
          subtitle="Client receipts allocated against invoices"
          actions={
            can(company.role, 'accounting', 'post') && (
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                onClick={() => navigate(`/c/${company.id}/receipts/new`)}
              >
                Record money received
              </Button>
            )
          }
        />
        <Paper variant="outlined">
          <DataGrid
            aria-label="Receipts"
            rows={receipts}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={receipts.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/receipts/${row.id}`)}
            localeText={{ noRowsLabel: 'No receipts yet.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
