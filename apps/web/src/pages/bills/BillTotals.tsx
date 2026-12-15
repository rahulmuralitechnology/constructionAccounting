// import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import {
  DEDUCTION_KINDS,
  billNetPayable,
  formatPaise,
  // resolveStoredGstSplit,
  type BillDeductions,
  type BillTotals as Totals,
} from '@ledgerworks/domain';

/**
 * Gross bill total, and with contractor deductions, each deduction and the net payable too.
 */
export function BillTotals({
  totals,
  deductions,
  interState = false,
  inputTaxEligible = true,
}: {
  totals: Totals;
  deductions?: BillDeductions | null;
  interState?: boolean;
  inputTaxEligible?: boolean;
}) {
  void interState;
  void inputTaxEligible;
  // GST & TDS rows hidden — tax features disabled
  // const split = resolveStoredGstSplit(totals.taxPaise, interState, totals);
  const deductionRows = DEDUCTION_KINDS.filter((kind) => (deductions?.[kind.key] ?? 0) > 0).map(
    (kind) => ({ label: kind.label, value: deductions![kind.key] }),
  );
  const hasDeductions = deductionRows.length > 0;
  const rows = [
    // { label: 'Amount before GST', value: totals.subtotalPaise },
    // ...(interState
    //   ? [{ label: 'IGST', value: split.igstPaise }]
    //   : [
    //       { label: 'CGST', value: split.cgstPaise },
    //       { label: 'SGST', value: split.sgstPaise },
    //     ]),
    // { label: 'GST', value: totals.taxPaise },
    { label: deductionRows.length > 0 ? 'Gross amount' : 'Bill total', value: totals.totalPaise },
    // ...(totals.tdsPaise > 0 ? [{ label: 'TDS deducted', value: totals.tdsPaise }] : []),
    ...deductionRows,
    ...(deductionRows.length > 1
      ? [{ label: 'Total deductions', value: totals.deductionsPaise ?? 0 }]
      : []),
    ...(hasDeductions ? [{ label: 'Net payable', value: billNetPayable(totals) }] : []),
  ];
  return (
    <Stack
      component="section"
      aria-label="Bill totals"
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
      {/* {!inputTaxEligible && totals.taxPaise > 0 && (
        <Chip size="small" color="warning" aria-label="Input tax status" label="Ineligible ITC" />
      )} */}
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
