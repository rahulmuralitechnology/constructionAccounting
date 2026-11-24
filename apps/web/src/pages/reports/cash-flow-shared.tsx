import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Grid from '@mui/material/Grid';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { formatPaise, type FinancialYear, type IsoDate } from '@ledgerworks/domain';

export const numSx = { fontVariantNumeric: 'tabular-nums' } as const;

export function formatCashAmount(paise: number): string {
  return formatPaise(paise === 0 ? 0 : paise);
}

export function CashMovementCheckChip({
  reconciled,
  ariaLabel,
}: {
  reconciled: boolean;
  ariaLabel: string;
}) {
  return (
    <Chip
      role="status"
      aria-label={ariaLabel}
      size="small"
      color={reconciled ? 'success' : 'error'}
      label={
        reconciled
          ? 'Reconciled to cash & bank balances'
          : 'Movement differs from cash & bank change'
      }
    />
  );
}

function CashFlowKpiCard({
  label,
  valuePaise,
  hint,
  tone = 'text.primary',
}: {
  label: string;
  valuePaise: number;
  hint: string;
  tone?: string;
}) {
  return (
    <Card variant="outlined" sx={{ height: '100%' }}>
      <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
        <Stack spacing={0.5}>
          <Typography variant="body2" color="text.secondary">
            {label}
          </Typography>
          <Typography
            variant="h6"
            component="p"
            aria-label={label}
            sx={{ fontWeight: 700, color: tone, ...numSx }}
          >
            {formatCashAmount(valuePaise)}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {hint}
          </Typography>
        </Stack>
      </CardContent>
    </Card>
  );
}

export function CashFlowKpiStrip({
  operatingPaise,
  investingPaise,
  financingPaise,
  netMovementPaise,
  openingPaise,
  closingPaise,
}: {
  operatingPaise: number;
  investingPaise: number;
  financingPaise: number;
  netMovementPaise: number;
  openingPaise: number;
  closingPaise: number;
}) {
  const movementTone =
    netMovementPaise > 0 ? 'success.main' : netMovementPaise < 0 ? 'error.main' : 'text.primary';

  return (
    <Grid container spacing={2} role="region" aria-label="Cash flow summary">
      <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
        <CashFlowKpiCard
          label="Operating cash flow"
          valuePaise={operatingPaise}
          hint="Net profit & working capital"
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
        <CashFlowKpiCard
          label="Investing cash flow"
          valuePaise={investingPaise}
          hint="Fixed assets & investments"
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
        <CashFlowKpiCard
          label="Financing cash flow"
          valuePaise={financingPaise}
          hint="Capital & borrowings"
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
        <CashFlowKpiCard
          label="Net cash movement"
          valuePaise={netMovementPaise}
          hint="Operating + Investing + Financing"
          tone={movementTone}
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
        <CashFlowKpiCard
          label="Opening cash & bank"
          valuePaise={openingPaise}
          hint="Balance at period start"
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
        <CashFlowKpiCard
          label="Closing cash & bank"
          valuePaise={closingPaise}
          hint="Opening + net movement"
          tone="primary.main"
        />
      </Grid>
    </Grid>
  );
}

export interface CashFlowPeriodPreset {
  key: string;
  label: string;
  from: IsoDate;
  to: IsoDate;
}

export function buildCashFlowPresets(years: readonly FinancialYear[]): CashFlowPeriodPreset[] {
  const presets: CashFlowPeriodPreset[] = [];
  for (const year of years) {
    presets.push({
      key: `fy:${year.id}`,
      label: `Whole year — ${year.label}`,
      from: year.startDate,
      to: year.endDate,
    });
    for (const period of year.periods) {
      presets.push({
        key: `period:${period.id}`,
        label: `${period.label} (${year.label})`,
        from: period.startDate,
        to: period.endDate,
      });
    }
  }
  return presets;
}
