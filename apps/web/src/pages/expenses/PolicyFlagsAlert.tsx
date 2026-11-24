import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import type { PolicyFlag } from '@ledgerworks/domain';

export function PolicyFlagsAlert({
  flags,
  ariaLabel = 'Policy flags',
}: {
  flags: readonly PolicyFlag[] | undefined;
  ariaLabel?: string;
}) {
  if (!flags || flags.length === 0) return null;

  const hasBlocking = flags.some((flag) => flag.severity === 'blocking');
  const title = hasBlocking
    ? 'Expense policy violation — mandatory receipt required before submission'
    : flags.length === 1
      ? 'Expense policy flag'
      : `Expense policy flags (${flags.length})`;

  return (
    <Alert severity={hasBlocking ? 'error' : 'warning'} aria-label={ariaLabel}>
      <AlertTitle>{title}</AlertTitle>
      <Stack spacing={0.5}>
        {flags.map((flag, index) => (
          <Typography key={`${flag.code}-${flag.lineNo ?? 'doc'}-${index}`} variant="body2">
            {flag.message}
          </Typography>
        ))}
      </Stack>
    </Alert>
  );
}

export function PolicyFlagsSummaryChip({
  flags,
  size = 'small',
  ariaLabel,
}: {
  flags: readonly PolicyFlag[] | undefined;
  size?: 'small' | 'medium';
  ariaLabel?: string;
}) {
  if (!flags || flags.length === 0) return null;

  const hasBlocking = flags.some((flag) => flag.severity === 'blocking');
  const hasOverLimit = flags.some((flag) => flag.code === 'over_limit');

  let label: string;
  if (flags.length === 1) {
    label = hasBlocking ? 'Receipt required' : 'Over policy limit';
  } else if (hasBlocking && hasOverLimit) {
    label = `${flags.length} policy flags`;
  } else if (hasBlocking) {
    label = `${flags.length} receipts required`;
  } else {
    label = `${flags.length} policy flags`;
  }

  const summaryTooltip = flags.map((flag) => flag.message).join(' • ');

  return (
    <Tooltip title={summaryTooltip}>
      <Chip
        size={size}
        aria-label={ariaLabel}
        color={hasBlocking ? 'error' : 'warning'}
        label={label}
      />
    </Tooltip>
  );
}
