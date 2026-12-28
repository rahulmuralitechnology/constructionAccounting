import type { ReactNode } from 'react';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';

/** Sticky bottom footer holding running summary metrics and primary Save / Submit actions. */
export function StickyActionBar({ summary, actions }: { summary?: ReactNode; actions: ReactNode }) {
  return (
    <Paper
      elevation={0}
      component="section"
      aria-label="Form actions"
      sx={{
        position: 'sticky',
        bottom: 0,
        zIndex: (theme) => theme.zIndex.appBar - 1,
        p: 2,
        borderTop: 1,
        borderColor: (theme) => theme.palette.pastel.lavenderBorder,
        borderRadius: '14px 14px 0 0',
        bgcolor: (theme) => theme.palette.pastel.glassSticky,
        backdropFilter: 'blur(12px)',
        boxShadow: (theme) => theme.palette.pastel.shadowSticky,
      }}
    >
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
      >
        <Stack
          direction="row"
          spacing={2}
          useFlexGap
          sx={{ alignItems: 'center', flexWrap: 'wrap' }}
        >
          {summary}
        </Stack>
        <Stack
          direction="row"
          spacing={1.5}
          useFlexGap
          sx={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}
        >
          {actions}
        </Stack>
      </Stack>
    </Paper>
  );
}
