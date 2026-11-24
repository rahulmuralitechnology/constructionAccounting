import { Link as RouterLink, useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import PaymentsIcon from '@mui/icons-material/Payments';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  employeeReimbursementTotals,
  formatIsoDate,
  formatPaise,
  paymentModeLabel,
  type EmployeeReimbursementSummary,
  type PayableClaim,
} from '@ledgerworks/domain';

export function EmployeeReimbursementsSection({
  companyId,
  partyId,
  partyActive,
  canPay,
  payableClaims,
  reimbursements,
}: {
  companyId: string;
  partyId: string;
  partyActive: boolean;
  canPay: boolean;
  payableClaims: PayableClaim[];
  reimbursements: EmployeeReimbursementSummary[];
}) {
  const navigate = useNavigate();
  const totals = employeeReimbursementTotals(payableClaims, reimbursements);

  const columns: GridColDef<EmployeeReimbursementSummary>[] = [
    {
      field: 'reimbursementNumber',
      headerName: 'Reimbursement no.',
      width: 155,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={`/c/${companyId}/reimbursements/${row.id}`}
          onClick={(event) => event.stopPropagation()}
        >
          {row.reimbursementNumber}
        </Link>
      ),
    },
    {
      field: 'paymentDate',
      headerName: 'Date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'claims',
      headerName: 'Claims settled',
      flex: 1,
      minWidth: 160,
      valueGetter: (_value, row) => row.claimNumbers.join(', '),
    },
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
      headerName: 'Amount paid',
      width: 135,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
  ];

  return (
    <Paper variant="outlined" component="section" aria-labelledby="employee-reimbursements-title">
      <Box sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Box>
              <Typography id="employee-reimbursements-title" variant="h6" component="h2">
                Employee reimbursements
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Approved out-of-pocket TA/DA claims payable to this employee and reimbursements paid
              </Typography>
            </Box>
            {canPay && totals.payableClaimCount > 0 && (
              <Button
                variant="outlined"
                startIcon={<PaymentsIcon />}
                disabled={!partyActive}
                onClick={() => navigate(`/c/${companyId}/reimbursements/new?employeeId=${partyId}`)}
              >
                Pay reimbursement
              </Button>
            )}
          </Stack>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
            <Box sx={{ flex: 1 }}>
              <Typography variant="body2" color="text.secondary">
                Payable reimbursements
              </Typography>
              <Typography variant="h5" component="p" aria-label="Employee payable reimbursements">
                {formatPaise(totals.totalPayablePaise)}
              </Typography>
            </Box>
            <Box sx={{ flex: 1 }}>
              <Typography variant="body2" color="text.secondary">
                Paid reimbursements
              </Typography>
              <Typography variant="h5" component="p" aria-label="Employee paid reimbursements">
                {formatPaise(totals.totalPaidPaise)}
              </Typography>
            </Box>
          </Stack>
        </Stack>
      </Box>

      <DataGrid
        aria-label="Employee reimbursements"
        rows={reimbursements}
        columns={columns}
        autoHeight
        disableVirtualization
        disableRowSelectionOnClick
        hideFooter={reimbursements.length <= 25}
        onRowClick={({ row }) => navigate(`/c/${companyId}/reimbursements/${row.id}`)}
        localeText={{ noRowsLabel: 'No reimbursements paid to this employee yet.' }}
        sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
      />
    </Paper>
  );
}
