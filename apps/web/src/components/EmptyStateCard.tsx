import { Link as RouterLink } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';

export interface EmptyStateCardProps {
  title: string;
  description: string;
  example?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  helpTo?: string;
  helpLabel?: string;
}

/**
 * Friendly empty state for DataGrid `noRowsOverlay` and list views.
 * Sets `pointerEvents: 'auto'` so buttons inside MUI DataGrid overlays remain clickable.
 */
export function EmptyStateCard({
  title,
  description,
  example,
  actionLabel,
  onAction,
  actionDisabled = false,
  helpTo,
  helpLabel = 'How this works',
}: EmptyStateCardProps) {
  return (
    <Box
      sx={{
        height: '100%',
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'auto',
        px: 2,
        py: 3,
      }}
    >
      <Stack spacing={1.25} sx={{ alignItems: 'center', textAlign: 'center', maxWidth: 480 }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
          {title}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {description}
        </Typography>
        {example && (
          <Chip
            size="small"
            variant="outlined"
            label={`Example: ${example}`}
            sx={{
              maxWidth: '100%',
              height: 'auto',
              '& .MuiChip-label': { whiteSpace: 'normal', py: 0.4 },
            }}
          />
        )}
        {(actionLabel || helpTo) && (
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ pt: 0.5, flexWrap: 'wrap', justifyContent: 'center' }}
          >
            {actionLabel && onAction && (
              <Button
                variant="contained"
                size="small"
                startIcon={<AddIcon />}
                disabled={actionDisabled}
                onClick={onAction}
              >
                {actionLabel}
              </Button>
            )}
            {helpTo && (
              <Button
                component={RouterLink}
                to={helpTo}
                variant="text"
                size="small"
                startIcon={<HelpOutlineIcon />}
              >
                {helpLabel}
              </Button>
            )}
          </Stack>
        )}
      </Stack>
    </Box>
  );
}
