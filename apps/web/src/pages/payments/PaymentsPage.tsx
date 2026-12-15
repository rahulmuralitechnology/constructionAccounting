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
  type PaymentSummary,
} from '@ledgerworks/domain';
import { CompanyHeader } from '../company/CompanyHeader';

export interface PaymentsData {
  company: CompanySummary;
  payments: PaymentSummary[];
}

const columns: GridColDef<PaymentSummary>[] = [
  {
    field: 'paymentDate',
    headerName: 'Date',
    width: 120,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  {
    field: 'voucher',
    headerName: 'Voucher',
    width: 160,
    valueGetter: (_, row) => row.voucher.number,
  },
  { field: 'partyName', headerName: 'Supplier', flex: 1, minWidth: 220 },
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
    width: 150,
    type: 'number',
    valueFormatter: (value: number) => formatPaise(value),
  },
  {
    field: 'advanceRemainingPaise',
    headerName: 'Advance remaining',
    width: 160,
    type: 'number',
    valueGetter: (_value, row) => row.advanceRemainingPaise ?? 0,
    valueFormatter: (value: number) => (value > 0 ? formatPaise(value) : '—'),
  },
];

export function PaymentsPage() {
  const { company, payments } = useLoaderData() as PaymentsData;
  const navigate = useNavigate();

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Payments Made"
          subtitle="Payments recorded to suppliers and contractors"
          actions={
            can(company.role, 'accounting', 'post') && (
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                onClick={() => navigate(`/c/${company.id}/payments/new`)}
              >
                Record payment
              </Button>
            )
          }
        />
        <Paper variant="outlined">
          <DataGrid
            aria-label="Payments"
            rows={payments}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={payments.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/payments/${row.id}`)}
            localeText={{ noRowsLabel: 'No payments yet.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
