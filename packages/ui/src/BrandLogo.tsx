import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import saamsLogoUrl from './assets/saams-logo.png';
import saamsMarkUrl from './assets/saams-mark.png';

export const APP_NAME = 'SAAMS Accountings';

export interface BrandLogoProps {
  /** 'compact' renders the emblem + app name inline (for AppBar); 'full' renders the full emblem lockup (for Auth/About). */
  variant?: 'compact' | 'full';
  /** Shorten the inline wordmark to "SAAMS" below the `sm` breakpoint so narrow mobile toolbars never overflow. */
  compactLabelOnMobile?: boolean;
}

/** Brand lockup for SAAMS Accountings using the official SAAMS emblem and wordmark. */
export function BrandLogo({ variant = 'compact', compactLabelOnMobile = false }: BrandLogoProps) {
  if (variant === 'full') {
    return (
      <Stack spacing={1} sx={{ alignItems: 'center' }}>
        <Box
          component="img"
          src={saamsLogoUrl}
          alt={APP_NAME}
          sx={{
            height: 84,
            width: 'auto',
            maxWidth: '100%',
            objectFit: 'contain',
            display: 'block',
          }}
        />
        <Typography
          variant="overline"
          color="primary"
          sx={{ fontWeight: 700, letterSpacing: '0.08em' }}
        >
          {APP_NAME}
        </Typography>
      </Stack>
    );
  }

  return (
    <Stack
      direction="row"
      spacing={compactLabelOnMobile ? { xs: 0.75, sm: 1.25 } : 1.25}
      sx={{ alignItems: 'center' }}
    >
      <Box
        component="img"
        src={saamsMarkUrl}
        alt=""
        aria-hidden="true"
        sx={{
          width: compactLabelOnMobile ? { xs: 28, sm: 34 } : 34,
          height: compactLabelOnMobile ? { xs: 28, sm: 34 } : 34,
          objectFit: 'contain',
          display: 'block',
          flexShrink: 0,
        }}
      />
      <Typography
        variant="h6"
        component="div"
        color="primary"
        noWrap
        sx={{
          fontWeight: 800,
          letterSpacing: '-0.025em',
          fontSize: compactLabelOnMobile
            ? { xs: '0.95rem', sm: '1.15rem' }
            : { xs: '1rem', sm: '1.15rem' },
          lineHeight: 1.1,
        }}
      >
        {compactLabelOnMobile ? (
          <>
            SAAMS
            <Box component="span" sx={{ display: { xs: 'none', md: 'inline' } }}>
              {' '}
              Accountings
            </Box>
          </>
        ) : (
          APP_NAME
        )}
      </Typography>
    </Stack>
  );
}
