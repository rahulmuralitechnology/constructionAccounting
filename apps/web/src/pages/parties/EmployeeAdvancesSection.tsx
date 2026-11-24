import { Link as RouterLink, useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  ADVANCE_STATUS_LABELS,
  employeeAdvanceTotals,
  formatIsoDate,
  formatPaise,
  paymentModeLabel,
  type AdvanceStatus,
  type EmployeeAdvanceSummary,
} from '@ledgerworks/domain';
import { advanceStatusChipProps } from '../advances/advanceStatusChip';

export function EmployeeAdvancesSection({
  companyId,
  partyId,
  partyActive,
  canIssue,
  advances,
}: {
  companyId: string;
  partyId: string;
  partyActive: boolean;
  canIssue: boolean;
  advances: EmployeeAdvanceSummary[];
}) {
  const navigate = useNavigate();
  const totals = employeeAdvanceTotals(advances);

  const columns: GridColDef<EmployeeAdvanceSummary>[] = [
    {
      field: 'advanceNumber',
      headerName: 'Advance no.',
      width: 130,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={`/c/${companyId}/employee-advances/${row.id}`}
          onClick={(event) => event.stopPropagation()}
        >
          {row.advanceNumber}
        </Link>
      ),
    },
    {
      field: 'advanceDate',
      headerName: 'Date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    { field: 'purpose', headerName: 'Purpose', flex: 1, minWidth: 160 },
    {
      field: 'mode',
      headerName: 'Mode',
      width: 125,
      valueGetter: (_value, row) => paymentModeLabel(row.mode),
    },
    {
      field: 'voucher',
      headerName: 'Voucher',
      width: 135,
      valueGetter: (_value, row) => row.voucher.number ?? '',
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={`/c/${companyId}/vouchers/${row.voucher.id}`}
          onClick={(event) => event.stopPropagation()}
        >
          {row.voucher.number}
        </Link>
      ),
    },
    {
      field: 'amountPaise',
      headerName: 'Issued',
      width: 125,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'outstandingPaise',
      headerName: 'Outstanding',
      width: 135,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 135,
      renderCell: ({ value }) => (
        <Chip
          size="small"
          {...advanceStatusChipProps(value as AdvanceStatus)}
          label={ADVANCE_STATUS_LABELS[value as AdvanceStatus]}
        />
      ),
    },
  ];

  return (
    <Paper variant="outlined" component="section" aria-labelledby="employee-advances-title">
      <Box sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Box>
              <Typography id="employee-advances-title" variant="h6" component="h2">
                Employee advances
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Cash and bank advances issued to this employee and their outstanding balance
              </Typography>
            </Box>
            {canIssue && (
              <Button
                variant="outlined"
                startIcon={<AddIcon />}
                disabled={!partyActive}
                onClick={() =>
                  navigate(`/c/${companyId}/employee-advances/new?employeeId=${partyId}`)
                }
              >
                Issue advance
              </Button>
            )}
          </Stack>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
            <Box sx={{ flex: 1 }}>
              <Typography variant="body2" color="text.secondary">
                Advances issued
              </Typography>
              <Typography variant="h5" component="p" aria-label="Employee advances issued">
                {formatPaise(totals.totalIssuedPaise)}
              </Typography>
            </Box>
            <Box sx={{ flex: 1 }}>
              <Typography variant="body2" color="text.secondary">
                Outstanding advances
              </Typography>
              <Typography variant="h5" component="p" aria-label="Employee outstanding advances">
                {formatPaise(totals.totalOutstandingPaise)}
              </Typography>
            </Box>
          </Stack>
        </Stack>
      </Box>

      <DataGrid
        aria-label="Employee advances"
        rows={advances}
        columns={columns}
        autoHeight
        disableVirtualization
        disableRowSelectionOnClick
        hideFooter={advances.length <= 25}
        onRowClick={({ row }) => navigate(`/c/${companyId}/employee-advances/${row.id}`)}
        localeText={{ noRowsLabel: 'No advances issued to this employee yet.' }}
        sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
      />
    </Paper>
  );
}
