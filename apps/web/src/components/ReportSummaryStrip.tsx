import Box from '@mui/material/Box';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

export interface ReportSummaryCardItem {
  label: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'success.main' | 'warning.main' | 'error.main';
}

/**
 * Plain-English executive summary strip placed at the top of core accounting & project reports
 * so owners and non-accountants can grasp the key figures immediately above detailed tables.
 */
export function ReportSummaryStrip({
  headline,
  cards,
}: {
  headline: string;
  cards: readonly ReportSummaryCardItem[];
}) {
  return (
    <Paper
      variant="outlined"
      component="section"
      aria-label="Plain-English report summary"
      sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 1.5 }}
    >
      <Stack spacing={2}>
        <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 500 }}>
          {headline}
        </Typography>
        <Grid container spacing={2}>
          {cards.map((card) => (
            <Grid key={card.label} size={{ xs: 12, sm: 6, md: 3 }}>
              <Box
                sx={{
                  borderRadius: 1.5,
                  overflow: 'hidden',
                  bgcolor: 'background.default',
                  border: 1,
                  borderColor: 'divider',
                  height: '100%',
                }}
              >
                <Box
                  aria-hidden="true"
                  sx={{
                    height: 3,
                    bgcolor: card.tone && card.tone !== 'default' ? card.tone : 'primary.main',
                  }}
                />
                <Box sx={{ p: 1.75 }}>
                  <Typography variant="overline" color="text.secondary" component="p">
                    {card.label}
                  </Typography>
                  <Typography
                    variant="h6"
                    component="p"
                    aria-label={card.label}
                    color={card.tone ?? 'text.primary'}
                    sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700, mt: 0.25 }}
                  >
                    {card.value}
                  </Typography>
                  {card.hint && (
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      component="p"
                      sx={{ mt: 0.25 }}
                    >
                      {card.hint}
                    </Typography>
                  )}
                </Box>
              </Box>
            </Grid>
          ))}
        </Grid>
      </Stack>
    </Paper>
  );
}
