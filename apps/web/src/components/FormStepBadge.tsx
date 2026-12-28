import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

export interface FormStepBadgeProps {
  step: number;
  title: string;
  subtitle?: string;
  optional?: boolean;
}

/** Numbered step heading for multi-section transaction entry forms. */
export function FormStepBadge({ step, title, subtitle, optional }: FormStepBadgeProps) {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
      <Box
        aria-hidden="true"
        sx={{
          width: 28,
          height: 28,
          borderRadius: '50%',
          bgcolor: (theme) => theme.palette.pastel.lavender,
          color: 'primary.dark',
          border: 1,
          borderColor: (theme) => theme.palette.pastel.lavenderBorder,
          boxShadow: (theme) => theme.palette.pastel.shadowBadge,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontWeight: 700,
          fontSize: '0.875rem',
          flexShrink: 0,
        }}
      >
        {step}
      </Box>
      <Box>
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{ alignItems: 'center', flexWrap: 'wrap' }}
        >
          <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700, lineHeight: 1.25 }}>
            {title}
          </Typography>
          {optional && <Chip label="Optional" size="small" variant="outlined" />}
        </Stack>
        {subtitle && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
            {subtitle}
          </Typography>
        )}
      </Box>
    </Stack>
  );
}
