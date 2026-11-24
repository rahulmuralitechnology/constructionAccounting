import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { formatPaise, voucherTotals, type VoucherLineInput } from '@ledgerworks/domain';

/** Live debit and credit totals, and whether the voucher balances. */
export function VoucherTotals({
  lines,
  label = 'Voucher totals',
}: {
  lines: Pick<VoucherLineInput, 'debitPaise' | 'creditPaise'>[];
  label?: string;
}) {
  const totals = voucherTotals(lines);
  return (
    <Stack
      component="section"
      aria-label={label}
      direction={{ xs: 'column', sm: 'row' }}
      spacing={{ xs: 1, sm: 4 }}
      sx={{ alignItems: { sm: 'center' }, justifyContent: 'flex-end' }}
    >
      <Typography>
        Total debit{' '}
        <Typography component="span" sx={{ fontWeight: 600 }} aria-label="Total debit">
          {formatPaise(totals.debit)}
        </Typography>
      </Typography>
      <Typography>
        Total credit{' '}
        <Typography component="span" sx={{ fontWeight: 600 }} aria-label="Total credit">
          {formatPaise(totals.credit)}
        </Typography>
      </Typography>
      <Chip
        role="status"
        aria-label="Balance"
        color={totals.balanced ? 'success' : 'warning'}
        label={totals.balanced ? 'Balanced' : `Difference ${formatPaise(totals.difference)}`}
      />
    </Stack>
  );
}
