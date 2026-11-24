import type { ChipProps } from '@mui/material/Chip';
import type { AdvanceStatus } from '@ledgerworks/domain';

export function advanceStatusChipProps(
  status: AdvanceStatus,
): Pick<ChipProps, 'color' | 'variant'> {
  switch (status) {
    case 'open':
      return { color: 'warning', variant: 'filled' };
    case 'part_settled':
      return { color: 'info', variant: 'filled' };
    case 'settled':
      return { color: 'success', variant: 'outlined' };
  }
}
