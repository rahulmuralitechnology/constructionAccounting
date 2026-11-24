import Chip from '@mui/material/Chip';
import { DEVICE_STATUS_LABELS, type DeviceStatus } from '@ledgerworks/domain';

const COLORS = {
  pending: 'warning',
  approved: 'success',
  revoked: 'default',
  deregistered: 'error',
} as const;

export function DeviceStatusChip({
  status,
  wipedAt,
}: {
  status: DeviceStatus;
  wipedAt?: string | null;
}) {
  const label =
    status === 'deregistered'
      ? wipedAt
        ? 'De-registered · Wiped'
        : 'De-registered · Wipe pending'
      : DEVICE_STATUS_LABELS[status];
  return <Chip size="small" label={label} color={COLORS[status]} />;
}
