import type { ChipProps } from '@mui/material/Chip';
import type { ClaimStatus } from '@ledgerworks/domain';

export function claimStatusChipProps(status: ClaimStatus): Pick<ChipProps, 'color' | 'variant'> {
  switch (status) {
    case 'draft':
      return { color: 'default', variant: 'outlined' };
    case 'posted':
      return { color: 'primary', variant: 'filled' };
    case 'settled':
      return { color: 'success', variant: 'filled' };
  }
}
