import type { ClipboardEvent, KeyboardEvent, ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { alpha, useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';

export interface QuickEntryRowBase {
  id: string;
}

export interface QuickEntryCellContext {
  rowIndex: number;
  fieldErrors: Record<string, string>;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

export interface QuickEntryColumn<TRow extends QuickEntryRowBase> {
  key: string;
  label: string;
  align?: 'left' | 'right';
  width?: number | string;
  minWidth?: number | string;
  required?: boolean;
  helpText?: string;
  renderCell: (row: TRow, rowIndex: number, ctx: QuickEntryCellContext) => ReactNode;
}

export interface QuickEntryGridProps<TRow extends QuickEntryRowBase> {
  ariaLabel: string;
  columns: readonly QuickEntryColumn<TRow>[];
  rows: readonly TRow[];
  /** Field errors keyed by row index -> column key. */
  errors?: Record<number, Record<string, string>>;
  /** Whole-row error message keyed by row index. */
  rowErrors?: Record<number, string>;
  /** Row IDs flagged for review (e.g. Copy Yesterday counts), shown in warning tint. */
  reviewRows?: Record<string, boolean>;
  onAddRow: () => void;
  onRemoveRow?: (rowIndex: number) => void;
  minRows?: number;
  disabled?: boolean;
  addLabel?: string;
  pasteHint?: string;
  onPasteMatrix?: (matrix: string[][], startRowIndex: number) => void;
  batchError?: string | null;
  toolbarExtra?: ReactNode;
  footer?: ReactNode;
}

/** Parses tab/newline-separated Excel or Google Sheets clipboard text into cell rows. */
export function parseSpreadsheetPaste(raw: string): string[][] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 1 && lines.at(-1) === '') {
    lines.pop();
  }
  return lines
    .filter((line) => line.length > 0)
    .map((line) => line.split('\t').map((cell) => cell.trim()));
}

/**
 * Shared spreadsheet-speed multi-row entry grid with Tab/Enter keyboard flow, Excel/Sheets paste,
 * atomic batch error highlighting, Needs-review highlights, and automatic mobile stacked cards.
 */
export function QuickEntryGrid<TRow extends QuickEntryRowBase>({
  ariaLabel,
  columns,
  rows,
  errors = {},
  rowErrors = {},
  reviewRows = {},
  onAddRow,
  onRemoveRow,
  minRows = 1,
  disabled = false,
  addLabel = 'Add row',
  pasteHint,
  onPasteMatrix,
  batchError,
  toolbarExtra,
  footer,
}: QuickEntryGridProps<TRow>) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));

  function handlePaste(event: ClipboardEvent<HTMLElement>) {
    if (!onPasteMatrix || disabled) return;
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (!text.includes('\t') && !text.includes('\n')) return;
    const matrix = parseSpreadsheetPaste(text);
    if (matrix.length === 0) return;
    event.preventDefault();
    const target = event.target instanceof HTMLElement ? event.target : null;
    const rowHolder = target?.closest<HTMLElement>('[data-row-index]');
    const startIndex = rowHolder ? Number(rowHolder.dataset.rowIndex ?? 0) : 0;
    onPasteMatrix(matrix, Number.isFinite(startIndex) ? startIndex : 0);
  }

  function makeKeyDown(rowIndex: number) {
    return (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'Enter' || disabled) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.tagName === 'TEXTAREA') return;
      if (target?.getAttribute('aria-expanded') === 'true') return;
      if (rowIndex === rows.length - 1) {
        event.preventDefault();
        onAddRow();
      }
    };
  }

  const rowHasErrors = (index: number) =>
    Boolean(rowErrors[index]) || Object.keys(errors[index] ?? {}).length > 0;

  return (
    <Stack spacing={1.5} onPaste={handlePaste}>
      {(pasteHint || toolbarExtra) && (
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1}
          sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
        >
          {pasteHint ? (
            <Typography variant="caption" color="text.secondary">
              {pasteHint}
            </Typography>
          ) : (
            <Box />
          )}
          {toolbarExtra}
        </Stack>
      )}

      {batchError && <Alert severity="error">{batchError}</Alert>}

      {isMobile ? (
        <Stack
          component="div"
          role="list"
          aria-label={ariaLabel}
          data-testid="quick-entry-mobile-cards"
          spacing={1.5}
        >
          {rows.map((row, rowIndex) => {
            const hasErr = rowHasErrors(rowIndex);
            const needsReview = Boolean(reviewRows[row.id]);
            const ctx: QuickEntryCellContext = {
              rowIndex,
              fieldErrors: errors[rowIndex] ?? {},
              onKeyDown: makeKeyDown(rowIndex),
            };
            return (
              <Card
                key={row.id}
                role="listitem"
                data-row-index={rowIndex}
                variant="outlined"
                sx={{
                  borderColor: hasErr
                    ? 'error.main'
                    : needsReview
                      ? 'warning.main'
                      : 'divider',
                  bgcolor: hasErr
                    ? alpha(theme.palette.error.main, 0.04)
                    : needsReview
                      ? alpha(theme.palette.warning.main, 0.06)
                      : 'background.paper',
                }}
              >
                <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                  <Stack spacing={1.5}>
                    <Stack
                      direction="row"
                      sx={{ justifyContent: 'space-between', alignItems: 'center' }}
                    >
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <Typography variant="subtitle2">Row {rowIndex + 1}</Typography>
                        {needsReview && (
                          <Chip size="small" color="warning" label="Needs review" />
                        )}
                      </Stack>
                      {onRemoveRow && (
                        <IconButton
                          size="small"
                          aria-label={`Remove row ${rowIndex + 1}`}
                          disabled={disabled || rows.length <= minRows}
                          onClick={() => onRemoveRow(rowIndex)}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      )}
                    </Stack>

                    {rowErrors[rowIndex] && (
                      <Alert severity="error" sx={{ py: 0 }}>
                        {rowErrors[rowIndex]}
                      </Alert>
                    )}

                    {columns.map((column) => (
                      <Box key={column.key}>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ display: 'block', mb: 0.5 }}
                        >
                          {column.label}
                          {column.required ? ' *' : ''}
                        </Typography>
                        {column.renderCell(row, rowIndex, ctx)}
                      </Box>
                    ))}
                  </Stack>
                </CardContent>
              </Card>
            );
          })}
        </Stack>
      ) : (
        <TableContainer>
          <Table size="small" aria-label={ariaLabel}>
            <TableHead>
              <TableRow>
                <TableCell sx={{ width: 44 }}>#</TableCell>
                {columns.map((column) => (
                  <TableCell
                    key={column.key}
                    align={column.align ?? 'left'}
                    sx={{ width: column.width, minWidth: column.minWidth }}
                  >
                    <Stack
                      direction="row"
                      spacing={0.5}
                      sx={{
                        alignItems: 'center',
                        justifyContent: column.align === 'right' ? 'flex-end' : 'flex-start',
                      }}
                    >
                      <span>
                        {column.label}
                        {column.required ? ' *' : ''}
                      </span>
                      {column.helpText && (
                        <Tooltip title={column.helpText}>
                          <HelpOutlineIcon
                            fontSize="inherit"
                            color="action"
                            aria-label={`Help: ${column.label}`}
                          />
                        </Tooltip>
                      )}
                    </Stack>
                  </TableCell>
                ))}
                {onRemoveRow && <TableCell aria-label="Actions" sx={{ width: 52 }} />}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row, rowIndex) => {
                const hasErr = rowHasErrors(rowIndex);
                const needsReview = Boolean(reviewRows[row.id]);
                const ctx: QuickEntryCellContext = {
                  rowIndex,
                  fieldErrors: errors[rowIndex] ?? {},
                  onKeyDown: makeKeyDown(rowIndex),
                };
                return (
                  <TableRow
                    key={row.id}
                    data-row-index={rowIndex}
                    sx={{
                      bgcolor: hasErr
                        ? alpha(theme.palette.error.main, 0.05)
                        : needsReview
                          ? alpha(theme.palette.warning.main, 0.07)
                          : undefined,
                    }}
                  >
                    <TableCell sx={{ verticalAlign: 'top', pt: 1.5 }}>
                      <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}>
                        <Typography variant="caption" color="text.secondary">
                          {rowIndex + 1}
                        </Typography>
                        {needsReview && (
                          <Chip size="small" color="warning" label="Needs review" />
                        )}
                      </Stack>
                    </TableCell>
                    {columns.map((column) => (
                      <TableCell
                        key={column.key}
                        align={column.align ?? 'left'}
                        sx={{ verticalAlign: 'top', pt: 1 }}
                      >
                        {column.renderCell(row, rowIndex, ctx)}
                      </TableCell>
                    ))}
                    {onRemoveRow && (
                      <TableCell align="right" sx={{ verticalAlign: 'top', pt: 1 }}>
                        <IconButton
                          size="small"
                          aria-label={`Remove row ${rowIndex + 1}`}
                          disabled={disabled || rows.length <= minRows}
                          onClick={() => onRemoveRow(rowIndex)}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
      >
        <Button
          type="button"
          size="small"
          startIcon={<AddIcon />}
          disabled={disabled}
          onClick={onAddRow}
        >
          {addLabel}
        </Button>
        {footer}
      </Stack>
    </Stack>
  );
}
