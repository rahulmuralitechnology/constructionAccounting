import type { CSSProperties } from 'react';
import { createTheme } from '@mui/material/styles';

declare module '@mui/material/styles' {
  interface TypographyVariants {
    /** Machine-readable strings users copy exactly: keys, recovery codes. */
    code: CSSProperties;
  }
  interface TypographyVariantsOptions {
    code?: CSSProperties;
  }
}

declare module '@mui/material/Typography' {
  interface TypographyPropsVariantOverrides {
    code: true;
  }
}

export const theme = createTheme({
  palette: {
    primary: { main: '#0f172a' },
    secondary: { main: '#d97706' },
    background: { default: '#f1f5f9' },
  },
  shape: { borderRadius: 8 },
  typography: {
    button: { textTransform: 'none', fontWeight: 600 },
    code: {
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
      fontSize: '0.9375rem',
      letterSpacing: '0.04em',
    },
  },
  components: {
    MuiTypography: {
      defaultProps: { variantMapping: { code: 'code' } },
    },
    MuiContainer: {
      styleOverrides: {
        root: ({ theme: muiTheme }) => ({
          paddingLeft: muiTheme.spacing(1.5),
          paddingRight: muiTheme.spacing(1.5),
          [muiTheme.breakpoints.up('sm')]: {
            paddingLeft: muiTheme.spacing(3),
            paddingRight: muiTheme.spacing(3),
          },
        }),
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: ({ theme: muiTheme }) => ({
          [muiTheme.breakpoints.down('sm')]: {
            margin: muiTheme.spacing(1.5),
            width: `calc(100% - ${muiTheme.spacing(3)})`,
            maxHeight: `calc(100% - ${muiTheme.spacing(3)})`,
          },
        }),
      },
    },
  },
});
