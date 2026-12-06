import type { ReactNode } from 'react';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';

/** Sticky bottom footer holding running summary metrics and primary Save / Submit actions. */
export function StickyActionBar({
  summary,
  actions,
}: {
  summary?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <Paper
      elevation={0}
      component="section"
      aria-label="Form actions"
      sx={{
        position: 'sticky',
        bottom: 0,
        zIndex: (theme) => theme.zIndex.appBar - 1,
        px: { xs: 1.5, sm: 2 },
        py: { xs: 1, sm: 2 },
        borderTop: 1,
        borderColor: 'divider',
        borderRadius: '12px 12px 0 0',
        bgcolor: 'rgba(255, 255, 255, 0.92)',
        backdropFilter: 'blur(10px)',
        boxShadow: '0 -8px 24px rgba(47, 43, 74, 0.08)',
      }}
    >
      <Stack
        direction="row"
        spacing={{ xs: 1, sm: 1.5 }}
        useFlexGap
        sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}
      >
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          {summary}
        </Stack>
        <Stack
          direction="row"
          spacing={{ xs: 0.75, sm: 1.5 }}
          useFlexGap
          sx={{
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            ml: 'auto',
            // Phones: compact buttons so summary and actions fit in one or two short rows.
            '& .MuiButton-root': { px: { xs: 1.25, sm: 2 }, py: { xs: 0.5, sm: 0.75 }, fontSize: { xs: '0.8125rem', sm: '0.875rem' } },
          }}
        >
          {actions}
        </Stack>
      </Stack>
    </Paper>
  );
}
