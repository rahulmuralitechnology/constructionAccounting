import { useLoaderData, useNavigate } from 'react-router';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  can,
  formatIsoDate,
  formatPaise,
  voucherTypeLabel,
  VOUCHER_STATUS_LABELS,
  type CompanySummary,
  type VoucherStatus,
  type VoucherSummary,
  type VoucherType,
} from '@ledgerworks/domain';
import { CompanyHeader } from '../company/CompanyHeader';

export interface VouchersData {
  company: CompanySummary;
  vouchers: VoucherSummary[];
}

const columns: GridColDef<VoucherSummary>[] = [
  {
    field: 'voucherDate',
    headerName: 'Date',
    minWidth: 120,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  {
    field: 'number',
    headerName: 'Number',
    flex: 1,
    minWidth: 150,
    valueGetter: (value: string | null) => value ?? 'Draft',
  },
  {
    field: 'type',
    headerName: 'Type',
    minWidth: 110,
    valueFormatter: (value: VoucherType) => voucherTypeLabel(value),
  },
  { field: 'narration', headerName: 'Narration', flex: 2, minWidth: 200 },
  {
    field: 'totalPaise',
    headerName: 'Amount',
    type: 'number',
    minWidth: 150,
    align: 'right',
    headerAlign: 'right',
    valueFormatter: (value: number) => formatPaise(value),
  },
  {
    field: 'status',
    headerName: 'Status',
    minWidth: 110,
    renderCell: ({ value }) => (
      <Chip
        size="small"
        label={VOUCHER_STATUS_LABELS[value as VoucherStatus]}
        color={value === 'posted' ? 'success' : 'default'}
        variant={value === 'posted' ? 'filled' : 'outlined'}
      />
    ),
  },
];

export function VouchersPage() {
  const { company, vouchers } = useLoaderData() as VouchersData;
  const navigate = useNavigate();

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Vouchers"
          actions={
            can(company.role, 'accounting', 'create') && (
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                onClick={() => navigate(`/c/${company.id}/vouchers/new`)}
              >
                New voucher
              </Button>
            )
          }
        />
        <Paper variant="outlined">
          <DataGrid
            aria-label="Vouchers"
            rows={vouchers}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={vouchers.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/vouchers/${row.id}`)}
            localeText={{ noRowsLabel: 'No vouchers in this company yet.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
