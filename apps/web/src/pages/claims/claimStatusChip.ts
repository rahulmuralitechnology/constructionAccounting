import type { ChipProps } from '@mui/material/Chip';
import type { ClaimStatus } from '@ledgerworks/domain';

export function claimStatusChipProps(status: ClaimStatus): Pick<ChipProps, 'color' | 'variant'> {
  switch (status) {
    case 'draft':
      return { color: 'default', variant: 'outlined' };
    case 'submitted':
      return { color: 'info', variant: 'filled' };
    case 'returned':
      return { color: 'warning', variant: 'filled' };
    case 'approved':
      return { color: 'success', variant: 'outlined' };
    case 'rejected':
      return { color: 'error', variant: 'filled' };
    case 'posted':
      return { color: 'primary', variant: 'filled' };
    case 'settled':
      return { color: 'success', variant: 'filled' };
  }
}
