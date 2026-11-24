import { useMemo } from 'react';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { buildChart, flattenChart, type LedgerGroup } from '@ledgerworks/domain';

/** Picks a ledger group; options are indented to show the chart's hierarchy. */
export function GroupSelect({
  label,
  groups,
  value,
  onChange,
  error,
}: {
  label: string;
  groups: LedgerGroup[];
  value: string;
  onChange: (groupId: string) => void;
  error?: string;
}) {
  const options = useMemo(() => flattenChart(buildChart(groups, [])), [groups]);
  return (
    <TextField
      label={label}
      select
      required
      fullWidth
      value={value}
      onChange={(event) => onChange(event.target.value)}
      error={Boolean(error)}
      helperText={error}
      slotProps={{ select: { MenuProps: { slotProps: { paper: { sx: { maxHeight: 360 } } } } } }}
    >
      {options.map(({ group, depth }) => (
        <MenuItem
          key={group.id}
          value={group.id}
          sx={{ pl: 2 + depth * 2, fontWeight: group.isPrimary ? 600 : undefined }}
        >
          {group.name}
        </MenuItem>
      ))}
    </TextField>
  );
}
