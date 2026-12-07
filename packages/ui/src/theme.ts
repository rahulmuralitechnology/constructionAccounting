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

const SLATE_INK = '#2f2b4a';
const SLATE_SURFACE = '#f7f5fc';
const BORDER_SUBTLE = 'rgba(47, 43, 74, 0.08)';
const BORDER_INPUT = 'rgba(47, 43, 74, 0.14)';
const SHADOW_CARD = '0 1px 2px rgba(47, 43, 74, 0.04), 0 1px 3px rgba(47, 43, 74, 0.02)';
const SHADOW_CARD_HOVER = '0 6px 18px rgba(47, 43, 74, 0.08), 0 2px 6px rgba(47, 43, 74, 0.04)';

export const theme = createTheme({
  palette: {
    primary: {
      main: '#6366c9',
      light: '#a5a8ec',
      dark: '#4b4ea8',
      contrastText: '#ffffff',
    },
    secondary: {
      main: '#c06a52',
      light: '#f4b9a6',
      dark: '#9a4f3b',
      contrastText: '#ffffff',
    },
    success: {
      main: '#3f9a7a',
      light: '#a8e0c8',
      dark: '#2f7a5f',
      contrastText: '#ffffff',
    },
    warning: {
      main: '#c08a2e',
      light: '#f6dca0',
      dark: '#9a6d1e',
      contrastText: '#ffffff',
    },
    error: {
      main: '#c95b6e',
      light: '#f4b6c2',
      dark: '#a44558',
      contrastText: '#ffffff',
    },
    info: {
      main: '#4f8cc9',
      light: '#b3d4f2',
      dark: '#3a6fa3',
      contrastText: '#ffffff',
    },
    background: {
      default: SLATE_SURFACE,
      paper: '#ffffff',
    },
    text: {
      primary: SLATE_INK,
      secondary: '#5f5a7d',
      disabled: '#a9a4c2',
    },
    divider: BORDER_SUBTLE,
    action: {
      hover: 'rgba(47, 43, 74, 0.04)',
      selected: 'rgba(47, 43, 74, 0.07)',
      focus: 'rgba(47, 43, 74, 0.1)',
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
            backgroundColor: '#f1eefa',
            borderBottom: `1px solid ${BORDER_SUBTLE}`,
          },
          '& .MuiDataGrid-columnHeader': {
            backgroundColor: '#f1eefa',
          },
          '& .MuiDataGrid-columnHeaderTitle': {
            fontSize: '0.72rem',
            fontWeight: 700,
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
            color: '#5f5a7d',
          },
          '& .MuiDataGrid-cell': {
            borderColor: 'rgba(47, 43, 74, 0.06)',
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
              backgroundColor: 'rgba(47, 43, 74, 0.025)',
            },
          },
          '& .MuiDataGrid-footerContainer': {
            borderTop: `1px solid ${BORDER_SUBTLE}`,
            backgroundColor: '#f6f4fc',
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
              borderColor: 'rgba(47, 43, 74, 0.18)',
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
          // Short labels stay on one line; full-width buttons may wrap inside their column.
          '@media (min-width:600px)': {
            '&:not(.MuiButton-fullWidth)': { whiteSpace: 'nowrap', flexShrink: 0 },
          },
          transition: 'background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease, transform 120ms ease',
        },
        containedPrimary: {
          background: '#d9daf7',
          color: '#2f2f6e',
          boxShadow: '0 1px 2px rgba(47, 43, 74, 0.08)',
          '&:hover': { background: '#c9cbf2', boxShadow: '0 3px 10px rgba(47, 43, 74, 0.12)' },
        },
        containedSecondary: {
          background: '#fadcd1',
          color: '#6b3424',
          boxShadow: '0 1px 2px rgba(47, 43, 74, 0.08)',
          '&:hover': { background: '#f6cbbb', boxShadow: '0 3px 10px rgba(47, 43, 74, 0.12)' },
        },
        containedSuccess: {
          background: '#d3efe2',
          color: '#1f5a44',
          boxShadow: '0 1px 2px rgba(47, 43, 74, 0.08)',
          '&:hover': { background: '#c0e7d5', boxShadow: '0 3px 10px rgba(47, 43, 74, 0.12)' },
        },
        containedWarning: {
          background: '#faecc8',
          color: '#6b4c12',
          boxShadow: '0 1px 2px rgba(47, 43, 74, 0.08)',
          '&:hover': { background: '#f6e0ac', boxShadow: '0 3px 10px rgba(47, 43, 74, 0.12)' },
        },
        containedError: {
          background: '#f9d7de',
          color: '#7a2a3a',
          boxShadow: '0 1px 2px rgba(47, 43, 74, 0.08)',
          '&:hover': { background: '#f4c4ce', boxShadow: '0 3px 10px rgba(47, 43, 74, 0.12)' },
        },
        containedInfo: {
          background: '#d6e7f8',
          color: '#244e78',
          boxShadow: '0 1px 2px rgba(47, 43, 74, 0.08)',
          '&:hover': { background: '#c3dbf3', boxShadow: '0 3px 10px rgba(47, 43, 74, 0.12)' },
        },
        outlined: {
          backgroundColor: '#ffffff',
          borderColor: 'rgba(47, 43, 74, 0.16)',
          '&:hover': {
            backgroundColor: '#f1eefa',
            borderColor: 'rgba(47, 43, 74, 0.3)',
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
          '&.MuiChip-filled.MuiChip-colorPrimary': { backgroundColor: '#e3e4f9', color: '#2f2f6e' },
          '&.MuiChip-filled.MuiChip-colorSecondary': { backgroundColor: '#fbe3da', color: '#6b3424' },
          '&.MuiChip-filled.MuiChip-colorSuccess': { backgroundColor: '#dcf2e8', color: '#1f5a44' },
          '&.MuiChip-filled.MuiChip-colorWarning': { backgroundColor: '#fbefcf', color: '#6b4c12' },
          '&.MuiChip-filled.MuiChip-colorError': { backgroundColor: '#fadfe5', color: '#7a2a3a' },
          '&.MuiChip-filled.MuiChip-colorInfo': { backgroundColor: '#deebf9', color: '#244e78' },
          '&.MuiChip-outlined.MuiChip-colorSuccess': {
            backgroundColor: 'rgba(63, 154, 122, 0.06)',
          },
          '&.MuiChip-outlined.MuiChip-colorWarning': {
            backgroundColor: 'rgba(192, 138, 46, 0.08)',
          },
          '&.MuiChip-outlined.MuiChip-colorError': {
            backgroundColor: 'rgba(201, 91, 110, 0.06)',
          },
          '&.MuiChip-outlined.MuiChip-colorInfo': {
            backgroundColor: 'rgba(79, 140, 201, 0.06)',
          },
        },
      },
    },
    MuiTabs: {
      // Tab strips scroll sideways with arrows on every screen instead of being cut off at the edges.
      defaultProps: { variant: 'scrollable', scrollButtons: 'auto', allowScrollButtonsMobile: true },
      styleOverrides: {
        scrollButtons: {
          width: 32,
          borderRadius: 8,
          '&.Mui-disabled': { opacity: 0, width: 0 },
        },
        indicator: {
          height: 2.5,
          borderRadius: '2px 2px 0 0',
        },
      },
    },
    MuiAutocomplete: {
      // Multi-pickers (company lists) show a few chips and a "+N" count instead of every selection.
      defaultProps: { limitTags: 2 },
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
            backgroundColor: 'rgba(47, 43, 74, 0.035)',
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
            borderColor: 'rgba(47, 43, 74, 0.3)',
          },
          '&.Mui-focused': {
            boxShadow: '0 0 0 3px rgba(47, 43, 74, 0.08)',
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
          backgroundColor: '#f1eefa',
          color: '#5f5a7d',
          fontSize: '0.72rem',
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          borderBottomColor: BORDER_SUBTLE,
        },
        body: {
          borderBottomColor: 'rgba(47, 43, 74, 0.06)',
        },
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: {
          '&.MuiTableRow-hover:hover': {
            backgroundColor: 'rgba(47, 43, 74, 0.025)',
          },
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        root: {
          '& .MuiBackdrop-root': {
            backgroundColor: 'rgba(47, 43, 74, 0.45)',
            backdropFilter: 'blur(4px)',
          },
        },
        paper: ({ theme: muiTheme }) => ({
          borderRadius: 16,
          boxShadow: '0 24px 48px rgba(47, 43, 74, 0.18), 0 4px 12px rgba(47, 43, 74, 0.08)',
          [muiTheme.breakpoints.down('sm')]: {
            margin: muiTheme.spacing(1.5),
            width: `calc(100% - ${muiTheme.spacing(3)})`,
            maxHeight: `calc(100% - ${muiTheme.spacing(3)})`,
          },
        }),
      },
    },
    MuiStack: {
      // Real gaps, not margins: wrapped rows stay aligned with the first row.
      defaultProps: { useFlexGap: true },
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
          // MUI removes the top padding after a title, which cuts off the first field's label.
          '.MuiDialogTitle-root + &.MuiDialogContent-root': { paddingTop: 8 },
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
          '& > :not(style) ~ :not(style)': { marginLeft: 0 },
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
          boxShadow: '0 12px 32px rgba(47, 43, 74, 0.12), 0 2px 6px rgba(47, 43, 74, 0.06)',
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
          backgroundColor: 'rgba(47, 43, 74, 0.08)',
        },
        bar: {
          borderRadius: 999,
        },
      },
    },
  },
});
