import { Link as RouterLink, useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  formatIsoDate,
  formatPaise,
  NETTING_STATUS_LABELS,
  type NettingStatus,
  type NettingSummary,
} from '@ledgerworks/domain';

function payablePath(companyId: string, payable: NettingSummary['payable']) {
  return payable.source === 'bill' && payable.billId
    ? `/c/${companyId}/bills/${payable.billId}`
    : `/c/${companyId}/vouchers/${payable.voucherId}`;
}

function receivablePath(companyId: string, receivable: NettingSummary['receivable']) {
  return receivable.source === 'invoice' && receivable.invoiceId
    ? `/c/${companyId}/invoices/${receivable.invoiceId}`
    : `/c/${companyId}/vouchers/${receivable.voucherId}`;
}

export function PartyNettingsSection({
  companyId,
  partyId,
  partyActive,
  canCreate,
  nettings,
}: {
  companyId: string;
  partyId: string;
  partyActive: boolean;
  canCreate: boolean;
  nettings: NettingSummary[];
}) {
  const navigate = useNavigate();

  const columns: GridColDef<NettingSummary>[] = [
    {
      field: 'nettingNumber',
      headerName: 'Netting no.',
      width: 130,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={`/c/${companyId}/netting/${row.id}`}
          onClick={(event) => event.stopPropagation()}
        >
          {row.nettingNumber}
        </Link>
      ),
    },
    {
      field: 'nettingDate',
      headerName: 'Date',
      width: 120,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'payable',
      headerName: 'Payable settled',
      flex: 1,
      minWidth: 160,
      valueGetter: (_value, row) => row.payable.label,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={payablePath(companyId, row.payable)}
          onClick={(event) => event.stopPropagation()}
        >
          {row.payable.label}
        </Link>
      ),
    },
    {
      field: 'receivable',
      headerName: 'Receivable settled',
      flex: 1,
      minWidth: 160,
      valueGetter: (_value, row) => row.receivable.label,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={receivablePath(companyId, row.receivable)}
          onClick={(event) => event.stopPropagation()}
        >
          {row.receivable.label}
        </Link>
      ),
    },
    {
      field: 'amountPaise',
      headerName: 'Amount',
      width: 140,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'voucher',
      headerName: 'Voucher',
      width: 140,
      valueGetter: (_value, row) => row.voucher?.number ?? '',
      renderCell: ({ row }) =>
        row.voucher ? (
          <Link
            component={RouterLink}
            to={`/c/${companyId}/vouchers/${row.voucher.id}`}
            onClick={(event) => event.stopPropagation()}
          >
            {row.voucher.number}
          </Link>
        ) : null,
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 115,
      renderCell: ({ value }) => (
        <Chip
          size="small"
          color={value === 'posted' ? 'success' : 'default'}
          label={NETTING_STATUS_LABELS[value as NettingStatus]}
        />
      ),
    },
  ];

  return (
    <Paper variant="outlined" component="section" aria-labelledby="party-nettings-title">
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ p: 3, justifyContent: 'space-between', alignItems: { sm: 'center' } }}
      >
        <Box>
          <Typography id="party-nettings-title" variant="h6" component="h2">
            Payable/receivable nettings
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Payables and receivables are never offset automatically; settle them explicitly with an
            approved netting document.
          </Typography>
        </Box>
        {canCreate && partyActive && (
          <Button
            variant="outlined"
            startIcon={<CompareArrowsIcon />}
            onClick={() => navigate(`/c/${companyId}/netting/new?partyId=${partyId}`)}
          >
            New netting
          </Button>
        )}
      </Stack>
      {nettings.length > 0 && (
        <DataGrid
          aria-label="Party nettings"
          rows={nettings}
          columns={columns}
          autoHeight
          disableRowSelectionOnClick
          hideFooter={nettings.length <= 25}
          onRowClick={({ row }) => navigate(`/c/${companyId}/netting/${row.id}`)}
          sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
        />
      )}
    </Paper>
  );
}
