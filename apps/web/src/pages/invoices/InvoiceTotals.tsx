import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import {
  formatPaise,
  invoiceNetReceivable,
  type InvoiceTotals as Totals,
} from '@ledgerworks/domain';

/** The invoice total and any retention holdback. */
export function InvoiceTotals({ totals, interState }: { totals: Totals; interState: boolean }) {
  void interState;
  const rows = [
    // GST rows hidden — tax features disabled
    // { label: 'Amount before GST', value: totals.subtotalPaise },
    // ...(interState
    //   ? [{ label: 'IGST', value: totals.igstPaise }]
    //   : [
    //       { label: 'CGST', value: totals.cgstPaise },
    //       { label: 'SGST', value: totals.sgstPaise },
    //     ]),
    // { label: 'Total GST', value: totals.taxPaise },
    { label: 'Invoice total', value: totals.totalPaise },
    ...(totals.retentionPaise > 0
      ? [
          { label: 'Retention holdback', value: totals.retentionPaise },
          { label: 'Net due now', value: invoiceNetReceivable(totals) },
        ]
      : []),
  ];
  return (
    <Stack
      component="section"
      aria-label="Invoice totals"
      direction={{ xs: 'column', sm: 'row' }}
      spacing={{ xs: 1, sm: 4 }}
      useFlexGap
      sx={{
        justifyContent: 'flex-end',
        alignItems: { xs: 'flex-end', sm: 'center' },
        flexWrap: 'wrap',
        textAlign: 'right',
      }}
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
