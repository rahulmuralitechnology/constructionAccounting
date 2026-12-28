import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';

export interface PlainMoneySummaryProps {
  children: ReactNode;
  hint?: string;
}

/** Live plain-English summary strip shown on transaction forms before saving. */
export function PlainMoneySummary({ children, hint }: PlainMoneySummaryProps) {
  return (
    <Paper
      variant="outlined"
      role="status"
      aria-label="Plain-English summary"
      sx={{
        p: 2,
        borderRadius: 1.5,
        borderColor: (theme) => theme.palette.pastel.lavenderBorder,
        bgcolor: (theme) => theme.palette.pastel.lavender,
      }}
    >
      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'flex-start' }}>
        <InfoOutlinedIcon color="primary" fontSize="small" sx={{ mt: 0.25, flexShrink: 0 }} />
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>
            {children}
          </Typography>
          {hint && (
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', mt: 0.35 }}
            >
              {hint}
            </Typography>
          )}
        </Box>
      </Stack>
    </Paper>
  );
}
