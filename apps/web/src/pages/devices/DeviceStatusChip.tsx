import Chip from '@mui/material/Chip';
import { DEVICE_STATUS_LABELS, type DeviceStatus } from '@ledgerworks/domain';

const COLORS = { pending: 'warning', approved: 'success', revoked: 'default' } as const;

export function DeviceStatusChip({ status }: { status: DeviceStatus }) {
  return <Chip size="small" label={DEVICE_STATUS_LABELS[status]} color={COLORS[status]} />;
}
