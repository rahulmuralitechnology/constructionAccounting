import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { billNetPayable, formatPaise, type BillTotals as Totals } from '@ledgerworks/domain';

/** Amount before tax, GST and the bill total; with TDS, the deduction and net payable too. */
export function BillTotals({ totals }: { totals: Totals }) {
  const rows = [
    { label: 'Amount before GST', value: totals.subtotalPaise },
    { label: 'GST', value: totals.taxPaise },
    { label: 'Bill total', value: totals.totalPaise },
    ...(totals.tdsPaise > 0
      ? [
          { label: 'TDS deducted', value: totals.tdsPaise },
          { label: 'Net payable', value: billNetPayable(totals) },
        ]
      : []),
  ];
  return (
    <Stack
      component="section"
      aria-label="Bill totals"
      direction={{ xs: 'column', sm: 'row' }}
      spacing={{ xs: 1, sm: 4 }}
      sx={{ justifyContent: 'flex-end' }}
    >
      {rows.map(({ label, value }) => (
        <Typography key={label}>
          {label}{' '}
          <Typography component="span" sx={{ fontWeight: 600 }} aria-label={label}>
            {formatPaise(value)}
          </Typography>
        </Typography>
      ))}
    </Stack>
  );
}
