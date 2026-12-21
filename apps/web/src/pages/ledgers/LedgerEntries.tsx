import { useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  dimensionLabel,
  formatBalance,
  formatIsoDate,
  formatPaise,
  voucherTypeLabel,
  type LedgerEntry,
  type LedgerStatement,
} from '@ledgerworks/domain';

const money = (field: keyof LedgerEntry, headerName: string): GridColDef<LedgerEntry> => ({
  field,
  headerName,
  type: 'number',
  flex: 1,
  minWidth: 130,
  align: 'right',
  headerAlign: 'right',
  valueFormatter: (value: number) => (value ? formatPaise(value) : ''),
});

const columns: GridColDef<LedgerEntry>[] = [
  {
    field: 'voucherDate',
    headerName: 'Date',
    width: 120,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  { field: 'voucherNumber', headerName: 'Voucher', flex: 1, minWidth: 150 },
  {
    field: 'voucherType',
    headerName: 'Type',
    width: 110,
    valueFormatter: (value: LedgerEntry['voucherType']) => voucherTypeLabel(value),
  },
  { field: 'narration', headerName: 'Narration', flex: 2, minWidth: 180 },
  {
    field: 'tags',
    headerName: 'Dimensions',
    flex: 1.5,
    minWidth: 160,
    sortable: false,
    renderCell: ({ row }) => (
      <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap', py: 1 }}>
        {row.tags.map((tag) => (
          <Chip
            key={tag.dimension}
            size="small"
            variant="outlined"
            label={`${dimensionLabel(tag.dimension)}: ${tag.dimension === 'project' ? tag.name : tag.code}`}
            title={tag.name}
          />
        ))}
      </Stack>
    ),
  },
  money('debitPaise', 'Debit'),
  money('creditPaise', 'Credit'),
  {
    field: 'balancePaise',
    headerName: 'Running balance',
    type: 'number',
    flex: 1,
    minWidth: 150,
    align: 'right',
    headerAlign: 'right',
    valueFormatter: (value: number) => formatBalance(value, formatPaise),
  },
];

function Amount({ label, value }: { label: string; value: number }) {
  return (
    <Box sx={{ textAlign: 'right' }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography aria-label={label}>{formatBalance(value, formatPaise)}</Typography>
    </Box>
  );
}

/** Posted entries on a ledger between two dates; a row opens its voucher. */
export function LedgerEntries({
  companyId,
  statement,
}: {
  companyId: string;
  statement: LedgerStatement;
}) {
  const navigate = useNavigate();
  return (
    <Paper variant="outlined" component="section" aria-labelledby="ledger-entries-title">
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ px: 3, pt: 2.5, pb: 2, justifyContent: 'space-between' }}
      >
        <Box>
          <Typography id="ledger-entries-title" variant="h6" component="h2">
            Entries
          </Typography>
          <Typography variant="body2" color="text.secondary" aria-label="Entries period">
            {formatIsoDate(statement.from)} to {formatIsoDate(statement.to)}, posted vouchers only
          </Typography>
        </Box>
        <Stack direction="row" spacing={4}>
          <Amount label="Opening balance" value={statement.openingPaise} />
          <Amount label="Closing balance" value={statement.closingPaise} />
        </Stack>
      </Stack>
      <DataGrid
        aria-label="Ledger entries"
        rows={statement.entries}
        columns={columns}
        getRowId={(row) => `${row.voucherId}-${row.lineNo}`}
        autoHeight
        disableRowSelectionOnClick
        onRowClick={({ row }) => navigate(`/c/${companyId}/vouchers/${row.voucherId}`)}
        hideFooter={statement.entries.length <= 100}
        localeText={{ noRowsLabel: 'No posted entries in this period.' }}
        sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
      />
    </Paper>
  );
}
