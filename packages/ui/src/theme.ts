import type { CSSProperties } from 'react';
import { createTheme } from '@mui/material/styles';

export interface PastelTokens {
  canvas: string;
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  lavender: string;
  lavenderBorder: string;
  peach: string;
  peachBorder: string;
  mint: string;
  mintBorder: string;
  sky: string;
  skyBorder: string;
  butter: string;
  butterBorder: string;
  blush: string;
  blushBorder: string;
  heroGradient: string;
  authGradient: string;
  accentBar: string;
  glassBar: string;
  glassSticky: string;
  shadowCard: string;
  shadowElevated: string;
  shadowBadge: string;
  shadowSticky: string;
}

declare module '@mui/material/styles' {
  interface TypographyVariants {
    /** Machine-readable strings users copy exactly: keys, recovery codes. */
    code: CSSProperties;
  }
  interface TypographyVariantsOptions {
    code?: CSSProperties;
  }
  interface Palette {
    pastel: PastelTokens;
  }
  interface PaletteOptions {
    pastel?: PastelTokens;
  }
}

declare module '@mui/material/Typography' {
  interface TypographyPropsVariantOverrides {
    code: true;
  }
}

const SHADOW_CARD =
  '0 2px 8px rgba(30, 50, 102, 0.05), 0 1px 2px rgba(24, 34, 56, 0.04)';
const SHADOW_CARD_HOVER =
  '0 10px 28px rgba(39, 85, 152, 0.12), 0 2px 8px rgba(24, 34, 56, 0.05)';
const SHADOW_ELEVATED =
  '0 20px 50px rgba(30, 50, 102, 0.13), 0 4px 14px rgba(24, 34, 56, 0.05)';
const SHADOW_BADGE = '0 2px 6px rgba(39, 85, 152, 0.12)';
const SHADOW_STICKY = '0 -10px 28px rgba(30, 50, 102, 0.08)';

export const PASTEL: PastelTokens = {
  canvas: '#F4F6FA',
  surface: '#F8FAFD',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#EDF1F7',
  lavender: '#E8F0FA',
  lavenderBorder: '#C2D6F0',
  peach: '#FEF1E6',
  peachBorder: '#F7CFA8',
  mint: '#E4F5EE',
  mintBorder: '#B7E4D1',
  sky: '#E6F2FC',
  skyBorder: '#B8D9F6',
  butter: '#FEF5E1',
  butterBorder: '#F7D994',
  blush: '#FDECEE',
  blushBorder: '#F4C0C6',
  heroGradient:
    'radial-gradient(circle at 90% 10%, rgba(243, 132, 32, 0.16) 0%, transparent 46%), radial-gradient(circle at 8% 92%, rgba(40, 109, 175, 0.15) 0%, transparent 50%), linear-gradient(135deg, #EDF3FB 0%, #F7F9FC 55%, #FFF6EE 100%)',
  authGradient:
    'radial-gradient(circle at 14% 16%, rgba(40, 109, 175, 0.16) 0%, transparent 46%), radial-gradient(circle at 86% 18%, rgba(243, 132, 32, 0.15) 0%, transparent 44%), radial-gradient(circle at 75% 88%, rgba(39, 85, 152, 0.14) 0%, transparent 48%), linear-gradient(180deg, #F4F6FA 0%, #E9EFF8 100%)',
  accentBar: 'linear-gradient(90deg, #2C2B67 0%, #275598 42%, #286DAF 68%, #F38420 100%)',
  glassBar: 'rgba(250, 252, 255, 0.88)',
  glassSticky: 'rgba(250, 252, 255, 0.94)',
  shadowCard: SHADOW_CARD,
  shadowElevated: SHADOW_ELEVATED,
  shadowBadge: SHADOW_BADGE,
  shadowSticky: SHADOW_STICKY,
};

const TEXT_PRIMARY = '#182238';
const TEXT_SECONDARY = '#525B6B';
const TEXT_DISABLED = '#8F98A8';
const PRIMARY_MAIN = '#275598';
const PRIMARY_LIGHT = '#286DAF';
const PRIMARY_DARK = '#1E3266';
const SECONDARY_MAIN = '#BC550F';
const SECONDARY_LIGHT = '#F38420';
const SECONDARY_DARK = '#963F08';
const SUCCESS_MAIN = '#1E7E5C';
const SUCCESS_LIGHT = '#4FA886';
const SUCCESS_DARK = '#145C42';
const WARNING_MAIN = '#A85F08';
const WARNING_LIGHT = '#F4971B';
const WARNING_DARK = '#824705';
const ERROR_MAIN = '#C43E4B';
const ERROR_LIGHT = '#E67C86';
const ERROR_DARK = '#962934';
const INFO_MAIN = '#286DAF';
const INFO_LIGHT = '#5A9BD4';
const INFO_DARK = '#1D5085';

const BORDER_SUBTLE = 'rgba(39, 85, 152, 0.12)';
const BORDER_INPUT = 'rgba(39, 85, 152, 0.22)';

export const theme = createTheme({
  palette: {
    primary: {
      main: PRIMARY_MAIN,
      light: PRIMARY_LIGHT,
      dark: PRIMARY_DARK,
      contrastText: '#FFFFFF',
    },
    secondary: {
      main: SECONDARY_MAIN,
      light: SECONDARY_LIGHT,
      dark: SECONDARY_DARK,
      contrastText: '#FFFFFF',
    },
    success: {
      main: SUCCESS_MAIN,
      light: SUCCESS_LIGHT,
      dark: SUCCESS_DARK,
      contrastText: '#FFFFFF',
    },
    warning: {
      main: WARNING_MAIN,
      light: WARNING_LIGHT,
      dark: WARNING_DARK,
      contrastText: '#FFFFFF',
    },
    error: {
      main: ERROR_MAIN,
      light: ERROR_LIGHT,
      dark: ERROR_DARK,
      contrastText: '#FFFFFF',
    },
    info: {
      main: INFO_MAIN,
      light: INFO_LIGHT,
      dark: INFO_DARK,
      contrastText: '#FFFFFF',
    },
    background: {
      default: PASTEL.canvas,
      paper: PASTEL.surfaceElevated,
    },
    text: {
      primary: TEXT_PRIMARY,
      secondary: TEXT_SECONDARY,
      disabled: TEXT_DISABLED,
    },
    divider: BORDER_SUBTLE,
    action: {
      hover: 'rgba(39, 85, 152, 0.05)',
      selected: 'rgba(39, 85, 152, 0.10)',
      focus: 'rgba(39, 85, 152, 0.15)',
    },
    pastel: PASTEL,
  },
  shape: { borderRadius: 10 },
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
          backgroundColor: PASTEL.canvas,
          backgroundImage:
            'radial-gradient(ellipse at 12% 0%, rgba(40, 109, 175, 0.10) 0%, transparent 52%), radial-gradient(ellipse at 92% 4%, rgba(243, 132, 32, 0.09) 0%, transparent 48%)',
          backgroundAttachment: 'fixed',
          color: TEXT_PRIMARY,
        },
        '*::-webkit-scrollbar': {
          width: 8,
          height: 8,
        },
        '*::-webkit-scrollbar-track': {
          backgroundColor: 'transparent',
        },
        '*::-webkit-scrollbar-thumb': {
          backgroundColor: 'rgba(39, 85, 152, 0.22)',
          borderRadius: 999,
          border: '2px solid transparent',
          backgroundClip: 'content-box',
        },
        '*::-webkit-scrollbar-thumb:hover': {
          backgroundColor: 'rgba(39, 85, 152, 0.38)',
        },
        '.MuiDataGrid-root': {
          border: 0,
          width: '100%',
          minWidth: 0,
          maxWidth: '100%',
          fontSize: '0.875rem',
          '& .MuiDataGrid-cell:focus, & .MuiDataGrid-columnHeader:focus': {
            outlineColor: PRIMARY_LIGHT,
          },
          '& .MuiDataGrid-columnHeaders': {
            backgroundColor: '#EEF2F8',
            borderBottom: `1px solid ${BORDER_SUBTLE}`,
          },
          '& .MuiDataGrid-columnHeader': {
            backgroundColor: '#EEF2F8',
          },
          '& .MuiDataGrid-columnHeaderTitle': {
            fontSize: '0.72rem',
            fontWeight: 700,
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
            color: TEXT_SECONDARY,
          },
          '& .MuiDataGrid-cell': {
            borderColor: 'rgba(39, 85, 152, 0.08)',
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
              backgroundColor: 'rgba(40, 109, 175, 0.06)',
            },
          },
          '& .MuiDataGrid-footerContainer': {
            borderTop: `1px solid ${BORDER_SUBTLE}`,
            backgroundColor: '#F7F9FC',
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
          minWidth: 0,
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
          borderRadius: 14,
          borderColor: BORDER_SUBTLE,
          boxShadow: SHADOW_CARD,
          backgroundColor: PASTEL.surfaceElevated,
          overflow: 'clip',
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          '&.MuiPaper-outlined': {
            borderRadius: 16,
            borderColor: BORDER_SUBTLE,
            boxShadow: SHADOW_CARD,
            transition: 'border-color 180ms ease, box-shadow 180ms ease, transform 180ms ease',
            '&:has(.MuiCardActionArea-root):hover': {
              borderColor: PASTEL.lavenderBorder,
              boxShadow: SHADOW_CARD_HOVER,
              transform: 'translateY(-2px)',
            },
          },
        },
      },
    },
    MuiDrawer: {
      styleOverrides: {
        paper: {
          backgroundColor: PASTEL.surface,
          borderRightColor: BORDER_SUBTLE,
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          transition:
            'background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease, transform 120ms ease',
        },
        containedPrimary: {
          background: 'linear-gradient(180deg, #286DAF 0%, #275598 100%)',
          boxShadow:
            '0 2px 8px rgba(39, 85, 152, 0.26), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
          '&:hover': {
            background: 'linear-gradient(180deg, #275598 0%, #1E3266 100%)',
            boxShadow: '0 6px 16px rgba(30, 50, 102, 0.30)',
          },
        },
        containedSecondary: {
          background: 'linear-gradient(180deg, #D96917 0%, #BC550F 100%)',
          boxShadow: '0 2px 8px rgba(188, 85, 15, 0.26)',
          '&:hover': {
            background: 'linear-gradient(180deg, #C95E12 0%, #963F08 100%)',
            boxShadow: '0 6px 16px rgba(188, 85, 15, 0.30)',
          },
        },
        outlined: {
          backgroundColor: '#FFFFFF',
          borderColor: 'rgba(39, 85, 152, 0.24)',
          '&:hover': {
            backgroundColor: PASTEL.surfaceMuted,
            borderColor: 'rgba(39, 85, 152, 0.42)',
          },
        },
        text: {
          '&:hover': {
            backgroundColor: 'rgba(39, 85, 152, 0.06)',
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
          '&.MuiChip-filled.MuiChip-colorDefault': {
            backgroundColor: PASTEL.surfaceMuted,
            color: TEXT_PRIMARY,
            border: `1px solid ${BORDER_SUBTLE}`,
          },
          '&.MuiChip-outlined.MuiChip-colorDefault': {
            backgroundColor: PASTEL.surface,
            color: TEXT_SECONDARY,
            borderColor: PASTEL.lavenderBorder,
          },
          '&.MuiChip-filled.MuiChip-colorPrimary, &.MuiChip-outlined.MuiChip-colorPrimary': {
            backgroundColor: PASTEL.lavender,
            color: PRIMARY_DARK,
            borderColor: PASTEL.lavenderBorder,
          },
          '&.MuiChip-filled.MuiChip-colorPrimary': {
            border: `1px solid ${PASTEL.lavenderBorder}`,
          },
          '&.MuiChip-filled.MuiChip-colorSecondary, &.MuiChip-outlined.MuiChip-colorSecondary': {
            backgroundColor: PASTEL.peach,
            color: SECONDARY_DARK,
            borderColor: PASTEL.peachBorder,
          },
          '&.MuiChip-filled.MuiChip-colorSecondary': {
            border: `1px solid ${PASTEL.peachBorder}`,
          },
          '&.MuiChip-filled.MuiChip-colorSuccess, &.MuiChip-outlined.MuiChip-colorSuccess': {
            backgroundColor: PASTEL.mint,
            color: SUCCESS_DARK,
            borderColor: PASTEL.mintBorder,
          },
          '&.MuiChip-filled.MuiChip-colorSuccess': {
            border: `1px solid ${PASTEL.mintBorder}`,
          },
          '&.MuiChip-filled.MuiChip-colorWarning, &.MuiChip-outlined.MuiChip-colorWarning': {
            backgroundColor: PASTEL.butter,
            color: WARNING_DARK,
            borderColor: PASTEL.butterBorder,
          },
          '&.MuiChip-filled.MuiChip-colorWarning': {
            border: `1px solid ${PASTEL.butterBorder}`,
          },
          '&.MuiChip-filled.MuiChip-colorError, &.MuiChip-outlined.MuiChip-colorError': {
            backgroundColor: PASTEL.blush,
            color: ERROR_DARK,
            borderColor: PASTEL.blushBorder,
          },
          '&.MuiChip-filled.MuiChip-colorError': {
            border: `1px solid ${PASTEL.blushBorder}`,
          },
          '&.MuiChip-filled.MuiChip-colorInfo, &.MuiChip-outlined.MuiChip-colorInfo': {
            backgroundColor: PASTEL.sky,
            color: INFO_DARK,
            borderColor: PASTEL.skyBorder,
          },
          '&.MuiChip-filled.MuiChip-colorInfo': {
            border: `1px solid ${PASTEL.skyBorder}`,
          },
        },
      },
    },
    MuiTabs: {
      styleOverrides: {
        indicator: {
          height: 3,
          borderRadius: '3px 3px 0 0',
          background: PASTEL.accentBar,
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          minHeight: 42,
          fontWeight: 600,
          fontSize: '0.875rem',
          borderRadius: '10px 10px 0 0',
          paddingLeft: 14,
          paddingRight: 14,
          transition: 'background-color 140ms ease, color 140ms ease',
          '&:hover': {
            backgroundColor: 'rgba(39, 85, 152, 0.05)',
          },
          '&.Mui-selected': {
            color: PRIMARY_DARK,
          },
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 11,
          backgroundColor: '#FFFFFF',
          transition: 'box-shadow 150ms ease, border-color 150ms ease',
          '& .MuiOutlinedInput-notchedOutline': {
            borderColor: BORDER_INPUT,
          },
          '&:hover .MuiOutlinedInput-notchedOutline': {
            borderColor: 'rgba(39, 85, 152, 0.40)',
          },
          '&.Mui-focused': {
            boxShadow: '0 0 0 3.5px rgba(40, 109, 175, 0.22)',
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
          backgroundColor: '#EEF2F8',
          color: TEXT_SECONDARY,
          fontSize: '0.72rem',
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          borderBottomColor: BORDER_SUBTLE,
        },
        body: {
          borderBottomColor: 'rgba(39, 85, 152, 0.08)',
        },
      },
    },
    MuiTableRow: {
      styleOverrides: {
        root: {
          '&.MuiTableRow-hover:hover': {
            backgroundColor: 'rgba(40, 109, 175, 0.06)',
          },
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        root: {
          '& .MuiBackdrop-root': {
            backgroundColor: 'rgba(24, 34, 56, 0.32)',
            backdropFilter: 'blur(6px)',
          },
        },
        paper: ({ theme: muiTheme }) => ({
          borderRadius: 20,
          border: '1px solid rgba(39, 85, 152, 0.16)',
          boxShadow:
            '0 24px 56px rgba(30, 50, 102, 0.18), 0 4px 16px rgba(24, 34, 56, 0.07)',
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
          borderRadius: 14,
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
          borderRadius: 12,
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
        standardSuccess: {
          backgroundColor: PASTEL.mint,
          color: SUCCESS_DARK,
          border: `1px solid ${PASTEL.mintBorder}`,
          '& .MuiAlert-icon': { color: SUCCESS_MAIN },
        },
        outlinedSuccess: {
          backgroundColor: PASTEL.mint,
          color: SUCCESS_DARK,
          borderColor: PASTEL.mintBorder,
          '& .MuiAlert-icon': { color: SUCCESS_MAIN },
        },
        standardInfo: {
          backgroundColor: PASTEL.sky,
          color: INFO_DARK,
          border: `1px solid ${PASTEL.skyBorder}`,
          '& .MuiAlert-icon': { color: INFO_MAIN },
        },
        outlinedInfo: {
          backgroundColor: PASTEL.sky,
          color: INFO_DARK,
          borderColor: PASTEL.skyBorder,
          '& .MuiAlert-icon': { color: INFO_MAIN },
        },
        standardWarning: {
          backgroundColor: PASTEL.butter,
          color: WARNING_DARK,
          border: `1px solid ${PASTEL.butterBorder}`,
          '& .MuiAlert-icon': { color: WARNING_MAIN },
        },
        outlinedWarning: {
          backgroundColor: PASTEL.butter,
          color: WARNING_DARK,
          borderColor: PASTEL.butterBorder,
          '& .MuiAlert-icon': { color: WARNING_MAIN },
        },
        standardError: {
          backgroundColor: PASTEL.blush,
          color: ERROR_DARK,
          border: `1px solid ${PASTEL.blushBorder}`,
          '& .MuiAlert-icon': { color: ERROR_MAIN },
        },
        outlinedError: {
          backgroundColor: PASTEL.blush,
          color: ERROR_DARK,
          borderColor: PASTEL.blushBorder,
          '& .MuiAlert-icon': { color: ERROR_MAIN },
        },
      },
    },
    MuiMenu: {
      styleOverrides: {
        paper: {
          borderRadius: 14,
          border: `1px solid ${BORDER_SUBTLE}`,
          boxShadow:
            '0 14px 36px rgba(30, 50, 102, 0.15), 0 2px 8px rgba(24, 34, 56, 0.06)',
        },
        list: {
          padding: 6,
        },
      },
    },
    MuiMenuItem: {
      styleOverrides: {
        root: {
          borderRadius: 9,
          fontSize: '0.875rem',
          transition: 'background-color 120ms ease',
          '&:hover': {
            backgroundColor: PASTEL.surfaceMuted,
          },
          '&.Mui-selected': {
            backgroundColor: PASTEL.lavender,
            color: PRIMARY_DARK,
            '&:hover': {
              backgroundColor: PASTEL.lavenderBorder,
            },
          },
        },
      },
    },
    MuiTooltip: {
      styleOverrides: {
        tooltip: {
          backgroundColor: '#1E2B4A',
          borderRadius: 9,
          fontSize: '0.75rem',
          fontWeight: 500,
          padding: '6px 10px',
        },
        arrow: {
          color: '#1E2B4A',
        },
      },
    },
    MuiLinearProgress: {
      styleOverrides: {
        root: {
          height: 8,
          borderRadius: 999,
          backgroundColor: PASTEL.lavender,
        },
        bar: {
          borderRadius: 999,
        },
      },
    },
    MuiSwitch: {
      styleOverrides: {
        track: {
          backgroundColor: '#CDD9EC',
          opacity: 1,
        },
        switchBase: {
          '&.Mui-checked + .MuiSwitch-track': {
            backgroundColor: PRIMARY_LIGHT,
            opacity: 1,
          },
        },
      },
    },
    MuiListItemButton: {
      styleOverrides: {
        root: {
          transition: 'background-color 140ms ease, color 140ms ease',
          '&:hover': {
            backgroundColor: 'rgba(39, 85, 152, 0.05)',
          },
        },
      },
    },
    MuiLink: {
      styleOverrides: {
        root: {
          color: PRIMARY_DARK,
          transition: 'color 140ms ease',
        },
      },
    },
    MuiPopover: {
      styleOverrides: {
        paper: {
          borderRadius: 14,
          border: '1px solid rgba(39, 85, 152, 0.14)',
          maxWidth: 'calc(100vw - 24px)',
          boxShadow:
            '0 14px 36px rgba(30, 50, 102, 0.15), 0 2px 8px rgba(24, 34, 56, 0.06)',
        },
      },
    },
    MuiAutocomplete: {
      styleOverrides: {
        paper: {
          borderRadius: 14,
          border: `1px solid ${BORDER_SUBTLE}`,
          boxShadow:
            '0 14px 36px rgba(30, 50, 102, 0.15), 0 2px 8px rgba(24, 34, 56, 0.06)',
        },
        listbox: {
          padding: 6,
        },
        option: {
          borderRadius: 9,
          fontSize: '0.875rem',
          transition: 'background-color 120ms ease',
          '&:hover': {
            backgroundColor: PASTEL.surfaceMuted,
          },
          '&[aria-selected="true"], &.Mui-focused': {
            backgroundColor: PASTEL.lavender,
            color: PRIMARY_DARK,
          },
        },
      },
    },
    MuiToggleButtonGroup: {
      styleOverrides: {
        root: {
          borderRadius: 10,
        },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          borderRadius: 10,
          borderColor: PASTEL.lavenderBorder,
          color: TEXT_SECONDARY,
          fontWeight: 600,
          textTransform: 'none',
          transition: 'background-color 140ms ease, color 140ms ease, border-color 140ms ease',
          '&:hover': {
            backgroundColor: PASTEL.surfaceMuted,
          },
          '&.Mui-selected': {
            backgroundColor: PASTEL.lavender,
            color: PRIMARY_DARK,
            borderColor: PRIMARY_LIGHT,
            '&:hover': {
              backgroundColor: PASTEL.lavenderBorder,
            },
          },
        },
      },
    },
    MuiStepIcon: {
      styleOverrides: {
        root: {
          color: PASTEL.lavenderBorder,
          '&.Mui-active': {
            color: PRIMARY_MAIN,
          },
          '&.Mui-completed': {
            color: SUCCESS_MAIN,
          },
        },
      },
    },
    MuiStepConnector: {
      styleOverrides: {
        line: {
          borderColor: PASTEL.lavenderBorder,
        },
      },
    },
    MuiBadge: {
      styleOverrides: {
        badge: {
          fontWeight: 700,
          boxShadow: '0 0 0 2px #FFFFFF',
        },
      },
    },
    MuiSnackbarContent: {
      styleOverrides: {
        root: {
          backgroundColor: '#1E2B4A',
          borderRadius: 12,
        },
      },
    },
  },
});
