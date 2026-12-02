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
  NETTING_STATUS_LABELS,
  type CompanySummary,
  type NettingStatus,
  type NettingSummary,
} from '@ledgerworks/domain';
import { DocumentStatusChip } from '../../components/StatusChip';
import { CompanyHeader } from '../company/CompanyHeader';

export interface NettingsData {
  company: CompanySummary;
  nettings: NettingSummary[];
}

const columns: GridColDef<NettingSummary>[] = [
  { field: 'nettingNumber', headerName: 'Netting no.', width: 130 },
  {
    field: 'nettingDate',
    headerName: 'Date',
    width: 125,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  {
    field: 'partyName',
    headerName: 'Contact',
    flex: 1,
    minWidth: 190,
  },
  {
    field: 'payable',
    headerName: 'Payable settled',
    width: 170,
    valueGetter: (_value, row) => row.payable.label,
  },
  {
    field: 'receivable',
    headerName: 'Receivable settled',
    width: 170,
    valueGetter: (_value, row) => row.receivable.label,
  },
  {
    field: 'amountPaise',
    headerName: 'Amount',
    width: 150,
    type: 'number',
    valueFormatter: (value: number) => formatPaise(value),
  },
  {
    field: 'voucher',
    headerName: 'Voucher',
    width: 140,
    valueGetter: (_value, row) => row.voucher?.number ?? '—',
  },
  {
    field: 'status',
    headerName: 'Status',
    width: 120,
    renderCell: ({ value }) => (
      <DocumentStatusChip
        status={value as NettingStatus}
        label={NETTING_STATUS_LABELS[value as NettingStatus]}
      />
    ),
  },
];

export function NettingsPage() {
  const { company, nettings } = useLoaderData() as NettingsData;
  const navigate = useNavigate();

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Adjust Mutual Balances"
          subtitle="Offset bills and invoices for the same contact"
          actions={
            can(company.role, 'accounting', 'create') && (
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                onClick={() => navigate(`/c/${company.id}/netting/new`)}
              >
                New adjustment
              </Button>
            )
          }
        />
        <Paper variant="outlined">
          <DataGrid
            aria-label="Netting documents"
            rows={nettings}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={nettings.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/netting/${row.id}`)}
            localeText={{ noRowsLabel: 'No payable/receivable netting documents yet.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
