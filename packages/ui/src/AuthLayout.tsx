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
        background: (theme) =>
          `radial-gradient(circle at 18% 15%, rgba(217, 119, 6, 0.09) 0%, transparent 45%),
           radial-gradient(circle at 82% 85%, rgba(15, 23, 42, 0.08) 0%, transparent 48%),
           linear-gradient(180deg, ${theme.palette.background.default} 0%, #e9eef5 100%)`,
      }}
    >
      <Paper
        variant="outlined"
        sx={{
          width: '100%',
          maxWidth: 420,
          overflow: 'hidden',
          borderRadius: 2,
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.1), 0 4px 12px rgba(15, 23, 42, 0.04)',
          borderColor: 'rgba(15, 23, 42, 0.09)',
        }}
      >
        <Box
          aria-hidden="true"
          sx={{
            height: 4,
            background: (theme) =>
              `linear-gradient(90deg, ${theme.palette.primary.main} 0%, ${theme.palette.secondary.light} 100%)`,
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
