import Chip from '@mui/material/Chip';
import { USER_STATUS_LABELS, type UserStatus } from '@ledgerworks/domain';

const COLORS = { active: 'success', invited: 'info', disabled: 'default' } as const;

export function UserStatusChip({ status }: { status: UserStatus }) {
  return <Chip size="small" label={USER_STATUS_LABELS[status]} color={COLORS[status]} />;
}
