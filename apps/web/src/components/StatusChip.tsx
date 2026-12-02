import Chip, { type ChipProps } from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';

/** Maps technical `posted` status to plain-English `Confirmed` for everyday UI display. */
export function displayStatusLabel(status: string, fallbackLabel: string): string {
  return status === 'posted' ? 'Confirmed' : fallbackLabel;
}

export interface DocumentStatusChipProps {
  status: string;
  label: string;
  size?: ChipProps['size'];
  color?: ChipProps['color'];
  variant?: ChipProps['variant'];
  ariaLabel?: string;
}

/**
 * Shared document status badge. Displays `Confirmed` for `posted` documents with a tooltip
 * explaining `Posted to accounts` so freshers and accountants both get clear meaning.
 */
export function DocumentStatusChip({
  status,
  label,
  size = 'small',
  color,
  variant,
  ariaLabel,
}: DocumentStatusChipProps) {
  const isConfirmed = status === 'posted';
  const resolvedLabel = displayStatusLabel(status, label);
  const resolvedColor =
    color ??
    (isConfirmed || status === 'approved' || status === 'settled'
      ? 'success'
      : status === 'submitted'
        ? 'warning'
        : status === 'rejected'
          ? 'error'
          : 'default');
  const resolvedVariant = variant ?? (isConfirmed ? 'filled' : 'outlined');

  const chip = (
    <Chip
      size={size}
      label={resolvedLabel}
      color={resolvedColor}
      variant={resolvedVariant}
      aria-label={ariaLabel}
    />
  );

  if (!isConfirmed) return chip;
  return <Tooltip title="Posted to accounts">{chip}</Tooltip>;
}
