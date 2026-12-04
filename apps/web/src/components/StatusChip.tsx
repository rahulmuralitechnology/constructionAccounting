import Chip, { type ChipProps } from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';

/** Maps technical `posted` status to plain-English `Confirmed` for everyday UI display. */
export function displayStatusLabel(status: string, fallbackLabel: string): string {
  return status === 'posted' ? 'Confirmed' : fallbackLabel;
}

/** Plain-English explanation shown on hover/focus for document statuses. */
export function statusTooltip(status: string): string | null {
  switch (status) {
    case 'posted':
      return 'Posted to accounts';
    case 'draft':
      return 'Saved as a draft — not yet sent for approval or counted in accounts';
    case 'submitted':
      return 'Waiting for the Owner to review and approve';
    case 'approved':
      return 'Approved by the Owner — ready to confirm into accounts (locked from direct edits)';
    case 'rejected':
      return 'Sent back by the Owner — check the review comment, edit, and submit again';
    case 'returned':
      return 'Returned for correction — edit and submit again';
    case 'settled':
    case 'paid':
      return 'Fully paid and settled';
    case 'partial':
    case 'partially_paid':
      return 'Partially paid — some balance is still due';
    case 'reversed':
      return 'Cancelled with an audited reversal entry';
    default:
      return null;
  }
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
 * explaining `Posted to accounts` and plain-English tooltips for all lifecycle statuses.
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
    (isConfirmed || status === 'approved' || status === 'settled' || status === 'paid'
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

  const tip = statusTooltip(status);
  if (!tip) return chip;
  return (
    <Tooltip describeChild title={tip} enterTouchDelay={0}>
      {chip}
    </Tooltip>
  );
}
