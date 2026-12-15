import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { BrandLogo } from './BrandLogo';

export interface AuthLayoutProps {
  title: string;
  description: string;
  children: ReactNode;
}

/** Centred card used by the signed-out screens (sign in, password reset). */
export function AuthLayout({ title, description, children }: AuthLayoutProps) {
  return (
    <Box
      component="main"
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        px: 2,
        py: 4,
        background: (theme) => theme.palette.pastel.authGradient,
      }}
    >
      <Paper
        variant="outlined"
        sx={{
          width: '100%',
          maxWidth: 420,
          overflow: 'hidden',
          borderRadius: 2.5,
          bgcolor: 'rgba(255, 255, 255, 0.94)',
          backdropFilter: 'blur(14px)',
          boxShadow: (theme) => theme.palette.pastel.shadowElevated,
          borderColor: (theme) => theme.palette.pastel.lavenderBorder,
        }}
      >
        <Box
          aria-hidden="true"
          sx={{
            height: 4,
            background: (theme) => theme.palette.pastel.accentBar,
          }}
        />
        <Box sx={{ p: { xs: 3, sm: 4.5 } }}>
          <Box sx={{ mb: 2.5 }}>
            <BrandLogo variant="full" />
          </Box>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
            {title}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
            {description}
          </Typography>
          <Box sx={{ mt: 3 }}>{children}</Box>
        </Box>
      </Paper>
    </Box>
  );
}
