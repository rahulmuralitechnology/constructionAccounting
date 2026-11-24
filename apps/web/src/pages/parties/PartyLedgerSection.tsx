import { useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  formatIsoDate,
  formatPaise,
  PARTY_SIDE_LABELS,
  voucherTypeLabel,
  type PartyAccountSide,
  type PartyLedger,
  type PartyLedgerEntry,
  type VoucherType,
} from '@ledgerworks/domain';
import { UnsyncedReportBanner } from '../reports/UnsyncedReportBanner';

type Row = PartyLedgerEntry & { id: string };

const amount = (value: number) => (value ? formatPaise(value) : '');

const columns: GridColDef<Row>[] = [
  {
    field: 'voucherDate',
    headerName: 'Date',
    width: 110,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  { field: 'voucherNumber', headerName: 'Voucher', width: 150 },
  {
    field: 'voucherType',
    headerName: 'Type',
    width: 110,
    valueFormatter: (value: VoucherType) => voucherTypeLabel(value),
  },
  { field: 'ledgerName', headerName: 'Ledger', flex: 1, minWidth: 180 },
  {
    field: 'side',
    headerName: 'Account',
    width: 120,
    valueFormatter: (value: PartyAccountSide) => PARTY_SIDE_LABELS[value],
  },
  { field: 'narration', headerName: 'Narration', flex: 1, minWidth: 180 },
  {
    field: 'debitPaise',
    headerName: 'Debit',
    type: 'number',
    width: 140,
    valueFormatter: amount,
  },
  {
    field: 'creditPaise',
    headerName: 'Credit',
    type: 'number',
    width: 140,
    valueFormatter: amount,
  },
];

function Balance({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <Box sx={{ flex: 1 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h5" component="p" aria-label={label}>
        {formatPaise(value)}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {hint}
      </Typography>
    </Box>
  );
}

/** Posted entries with the party; what is payable and receivable is shown side by side, never netted. */
export function PartyLedgerSection({
  companyId,
  ledger,
}: {
  companyId: string;
  ledger: PartyLedger;
}) {
  const navigate = useNavigate();
  const rows: Row[] = ledger.entries.map((entry) => ({
    ...entry,
    id: `${entry.voucherId}-${entry.lineNo}`,
  }));
  return (
    <Paper variant="outlined" component="section" aria-labelledby="party-ledger-title">
      <Box sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Typography id="party-ledger-title" variant="h6" component="h2">
            Party ledger
          </Typography>
          <UnsyncedReportBanner companyId={companyId} />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
            <Balance
              label="Payable to party"
              value={ledger.payablePaise}
              hint="Bills and dues not yet paid"
            />
            <Balance
              label="Receivable from party"
              value={ledger.receivablePaise}
              hint="Invoices, advances and recoveries due from the party"
            />
          </Stack>
        </Stack>
      </Box>
      <DataGrid
        aria-label="Party transactions"
        rows={rows}
        columns={columns}
        autoHeight
        disableRowSelectionOnClick
        hideFooter={rows.length <= 25}
        onRowClick={({ row }) => navigate(`/c/${companyId}/vouchers/${row.voucherId}`)}
        localeText={{ noRowsLabel: 'No posted entries with this party yet.' }}
        sx={{ border: 0, borderTop: 1, borderColor: 'divider', borderRadius: 0 }}
      />
    </Paper>
  );
}
