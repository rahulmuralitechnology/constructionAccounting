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

const SLATE_INK = '#0f172a';
const SLATE_SURFACE = '#f5f7fa';
const BORDER_SUBTLE = 'rgba(15, 23, 42, 0.08)';
const BORDER_INPUT = 'rgba(15, 23, 42, 0.14)';
const SHADOW_CARD = '0 1px 2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(15, 23, 42, 0.02)';
const SHADOW_CARD_HOVER = '0 6px 18px rgba(15, 23, 42, 0.08), 0 2px 6px rgba(15, 23, 42, 0.04)';

export const theme = createTheme({
  palette: {
    primary: {
      main: SLATE_INK,
      light: '#334155',
      dark: '#020617',
      contrastText: '#ffffff',
    },
    secondary: {
      main: '#b45309',
      light: '#d97706',
      dark: '#92400e',
      contrastText: '#ffffff',
    },
    success: {
      main: '#059669',
      light: '#10b981',
      dark: '#047857',
      contrastText: '#ffffff',
    },
    warning: {
      main: '#d97706',
      light: '#f59e0b',
      dark: '#b45309',
      contrastText: '#ffffff',
    },
    error: {
      main: '#dc2626',
      light: '#ef4444',
      dark: '#b91c1c',
      contrastText: '#ffffff',
    },
    info: {
      main: '#2563eb',
      light: '#3b82f6',
      dark: '#1d4ed8',
      contrastText: '#ffffff',
    },
    background: {
      default: SLATE_SURFACE,
      paper: '#ffffff',
    },
    text: {
      primary: SLATE_INK,
      secondary: '#475569',
      disabled: '#94a3b8',
    },
    divider: BORDER_SUBTLE,
    action: {
      hover: 'rgba(15, 23, 42, 0.04)',
      selected: 'rgba(15, 23, 42, 0.07)',
      focus: 'rgba(15, 23, 42, 0.1)',
    },
  },
  shape: { borderRadius: 8 },
  typography: {
    fontFamily: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    h4: {
      fontSize: '1.375rem',
      fontWeight: 700,
      letterSpacing: '-0.025em',
      lineHeight: 1.25,
      overflowWrap: 'break-word',
      '@media (min-width:600px)': {
        fontSize: '1.625rem',
      },
    },
    h5: {
      fontSize: '1.25rem',
      fontWeight: 700,
      letterSpacing: '-0.02em',
      lineHeight: 1.3,
    },
    h6: {
      fontSize: '1.0625rem',
      fontWeight: 600,
      letterSpacing: '-0.015em',
      lineHeight: 1.35,
    },
    subtitle1: {
      fontWeight: 600,
      letterSpacing: '-0.01em',
    },
    subtitle2: {
      fontWeight: 600,
      letterSpacing: '-0.005em',
    },
    body2: {
      lineHeight: 1.55,
    },
    overline: {
      fontSize: '0.6875rem',
      fontWeight: 700,
      letterSpacing: '0.08em',
      lineHeight: 1.5,
    },
    button: {
      textTransform: 'none',
      fontWeight: 600,
      letterSpacing: '-0.005em',
    },
    code: {
      fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: '0.9rem',
      letterSpacing: '0.03em',
    },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          WebkitFontSmoothing: 'antialiased',
          MozOsxFontSmoothing: 'grayscale',
          backgroundColor: SLATE_SURFACE,
        },
        '.MuiDataGrid-root': {
          border: 0,
          maxWidth: '100%',
          fontSize: '0.875rem',
          '& .MuiDataGrid-columnHeaders': {
            backgroundColor: '#f8fafc',
            borderBottom: `1px solid ${BORDER_SUBTLE}`,
          },
          '& .MuiDataGrid-columnHeader': {
            backgroundColor: '#f8fafc',
          },
          '& .MuiDataGrid-columnHeaderTitle': {
            fontSize: '0.72rem',
            fontWeight: 700,
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
            color: '#475569',
          },
          '& .MuiDataGrid-cell': {
            borderColor: 'rgba(15, 23, 42, 0.06)',
            display: 'flex',
            alignItems: 'center',
          },
          '& .MuiDataGrid-cell--textRight': {
            justifyContent: 'flex-end',
            fontVariantNumeric: 'tabular-nums',
            fontWeight: 500,
          },
          '& .MuiDataGrid-row': {
            transition: 'background-color 140ms ease',
            '&:hover': {
              backgroundColor: 'rgba(15, 23, 42, 0.025)',
            },
          },
          '& .MuiDataGrid-footerContainer': {
            borderTop: `1px solid ${BORDER_SUBTLE}`,
            backgroundColor: '#fafbfc',
            '& .MuiTablePagination-toolbar': {
              flexWrap: 'wrap',
              justifyContent: 'flex-end',
              rowGap: 4,
              paddingLeft: 8,
              paddingRight: 8,
            },
          },
        },
      },
    },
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
    MuiPaper: {
      styleOverrides: {
        outlined: {
          borderRadius: 12,
          borderColor: BORDER_SUBTLE,
          boxShadow: SHADOW_CARD,
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          '&.MuiPaper-outlined': {
            borderRadius: 14,
            borderColor: BORDER_SUBTLE,
            boxShadow: SHADOW_CARD,
            transition: 'border-color 180ms ease, box-shadow 180ms ease, transform 180ms ease',
            '&:has(.MuiCardActionArea-root):hover': {
              borderColor: 'rgba(15, 23, 42, 0.18)',
              boxShadow: SHADOW_CARD_HOVER,
              transform: 'translateY(-1px)',
            },
          },
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: 9,
          transition: 'background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease, transform 120ms ease',
        },
        containedPrimary: {
          background: 'linear-gradient(180deg, #1e293b 0%, #0f172a 100%)',
          boxShadow: '0 1px 2px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.1)',
          '&:hover': {
            background: 'linear-gradient(180deg, #334155 0%, #0f172a 100%)',
            boxShadow: '0 4px 12px rgba(15, 23, 42, 0.2)',
          },
        },
        outlined: {
          backgroundColor: '#ffffff',
          borderColor: 'rgba(15, 23, 42, 0.16)',
          '&:hover': {
            backgroundColor: '#f8fafc',
            borderColor: 'rgba(15, 23, 42, 0.3)',
          },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          fontWeight: 600,
          fontSize: '0.75rem',
          borderRadius: 999,
          '&.MuiChip-outlined.MuiChip-colorSuccess': {
            backgroundColor: 'rgba(5, 150, 105, 0.06)',
          },
          '&.MuiChip-outlined.MuiChip-colorWarning': {
            backgroundColor: 'rgba(217, 119, 6, 0.08)',
          },
          '&.MuiChip-outlined.MuiChip-colorError': {
            backgroundColor: 'rgba(220, 38, 38, 0.06)',
          },
          '&.MuiChip-outlined.MuiChip-colorInfo': {
            backgroundColor: 'rgba(37, 99, 235, 0.06)',
          },
        },
      },
    },
    MuiTabs: {
      styleOverrides: {
        indicator: {
          height: 2.5,
          borderRadius: '2px 2px 0 0',
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          minHeight: 42,
          fontWeight: 600,
          fontSize: '0.875rem',
          borderRadius: '8px 8px 0 0',
          paddingLeft: 14,
          paddingRight: 14,
          '&:hover': {
            backgroundColor: 'rgba(15, 23, 42, 0.035)',
          },
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          backgroundColor: '#ffffff',
          transition: 'box-shadow 150ms ease, border-color 150ms ease',
          '& .MuiOutlinedInput-notchedOutline': {
            borderColor: BORDER_INPUT,
          },
          '&:hover .MuiOutlinedInput-notchedOutline': {
            borderColor: 'rgba(15, 23, 42, 0.3)',
          },
          '&.Mui-focused': {
            boxShadow: '0 0 0 3px rgba(15, 23, 42, 0.08)',
          },
        },
      },
    },
    MuiTableContainer: {
      styleOverrides: {
        root: {
          width: '100%',
          overflowX: 'auto',
          WebkitOverflowScrolling: 'touch',
        },
      },
    },
    MuiTableCell: {
      styleOverrides: {
        head: {
          backgroundColor: '#f8fafc',
          color: '#475569',
          fontSize: '0.72rem',
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          borderBottomColor: BORDER_SUBTLE,
        },
        body: {
          borderBottomColor: 'rgba(15, 23, 42, 0.06)',
        },
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: {
          '&.MuiTableRow-hover:hover': {
            backgroundColor: 'rgba(15, 23, 42, 0.025)',
          },
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        root: {
          '& .MuiBackdrop-root': {
            backgroundColor: 'rgba(15, 23, 42, 0.45)',
            backdropFilter: 'blur(4px)',
          },
        },
        paper: ({ theme: muiTheme }) => ({
          borderRadius: 16,
          boxShadow: '0 24px 48px rgba(15, 23, 42, 0.18), 0 4px 12px rgba(15, 23, 42, 0.08)',
          [muiTheme.breakpoints.down('sm')]: {
            margin: muiTheme.spacing(1.5),
            width: `calc(100% - ${muiTheme.spacing(3)})`,
            maxHeight: `calc(100% - ${muiTheme.spacing(3)})`,
          },
        }),
      },
    },
    MuiDialogTitle: {
      styleOverrides: {
        root: ({ theme: muiTheme }) => ({
          fontWeight: 700,
          fontSize: '1.125rem',
          letterSpacing: '-0.015em',
          paddingTop: 20,
          paddingBottom: 12,
          [muiTheme.breakpoints.down('sm')]: {
            paddingLeft: muiTheme.spacing(2),
            paddingRight: muiTheme.spacing(2),
          },
        }),
      },
    },
    MuiDialogContent: {
      styleOverrides: {
        root: ({ theme: muiTheme }) => ({
          [muiTheme.breakpoints.down('sm')]: {
            paddingLeft: muiTheme.spacing(2),
            paddingRight: muiTheme.spacing(2),
          },
        }),
      },
    },
    MuiDialogActions: {
      styleOverrides: {
        root: ({ theme: muiTheme }) => ({
          paddingLeft: 24,
          paddingRight: 24,
          paddingBottom: 20,
          paddingTop: 12,
          gap: 8,
          flexWrap: 'wrap',
          [muiTheme.breakpoints.down('sm')]: {
            paddingLeft: muiTheme.spacing(2),
            paddingRight: muiTheme.spacing(2),
          },
        }),
      },
    },
    MuiAccordion: {
      styleOverrides: {
        root: {
          borderRadius: 12,
          borderColor: BORDER_SUBTLE,
          overflow: 'hidden',
          boxShadow: SHADOW_CARD,
          '&::before': {
            display: 'none',
          },
          '&.Mui-expanded': {
            margin: 0,
          },
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: ({ theme: muiTheme }) => ({
          borderRadius: 10,
          alignItems: 'center',
          [muiTheme.breakpoints.down('sm')]: {
            flexWrap: 'wrap',
            alignItems: 'flex-start',
            '& .MuiAlert-message': {
              flex: '1 1 180px',
              minWidth: 0,
            },
            '& .MuiAlert-action': {
              marginLeft: 'auto',
              paddingLeft: 0,
              paddingTop: 4,
              flexShrink: 0,
            },
          },
        }),
      },
    },
    MuiMenu: {
      styleOverrides: {
        paper: {
          borderRadius: 12,
          border: `1px solid ${BORDER_SUBTLE}`,
          boxShadow: '0 12px 32px rgba(15, 23, 42, 0.12), 0 2px 6px rgba(15, 23, 42, 0.06)',
        },
        list: {
          padding: 6,
        },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          fontSize: '0.875rem',
        },
      },
    },
    MuiTooltip: {
      styleOverrides: {
        tooltip: {
          backgroundColor: SLATE_INK,
          borderRadius: 8,
          fontSize: '0.75rem',
          fontWeight: 500,
          padding: '6px 10px',
        },
        arrow: {
          color: SLATE_INK,
        },
      },
    },
    MuiLinearProgress: {
      styleOverrides: {
        root: {
          height: 7,
          borderRadius: 999,
          backgroundColor: 'rgba(15, 23, 42, 0.08)',
        },
        bar: {
          borderRadius: 999,
        },
      },
    },
  },
});
