import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import {
  buildBudgetVsActual,
  formatIsoDate,
  formatPaise,
  PROJECT_COST_SOURCE_LABELS,
  type BudgetVsActualRow,
  type ProjectCategoryBudgets,
  type ProjectCostCategory,
  type ProjectCostEntry,
} from '@ledgerworks/domain';

interface BudgetVsActualSectionProps {
  budgets: ProjectCategoryBudgets;
  entries: readonly ProjectCostEntry[];
  entryPath: (entry: ProjectCostEntry) => string;
}

const num = { fontVariantNumeric: 'tabular-nums' } as const;
const bold = { ...num, fontWeight: 600, color: 'text.primary' } as const;

function formatPercent(value: number | null): string {
  if (value === null) return '—';
  return `${Number.isInteger(value) ? value : value.toFixed(2)}%`;
}

function VarianceChip({ row }: { row: BudgetVsActualRow }) {
  if (row.status === 'over') {
    return (
      <Chip
        size="small"
        color="error"
        label={`${formatPercent(row.variancePercent)} overspend`}
      />
    );
  }
  if (row.status === 'under') {
    return (
      <Chip
        size="small"
        color="success"
        variant="outlined"
        label={`${formatPercent(row.variancePercent === null ? null : Math.abs(row.variancePercent))} under`}
      />
    );
  }
  if (row.status === 'unbudgeted') {
    return <Chip size="small" color="warning" variant="outlined" label="No budget" />;
  }
  return <Chip size="small" variant="outlined" label="On budget" />;
}

export function BudgetVsActualSection({ budgets, entries, entryPath }: BudgetVsActualSectionProps) {
  const report = useMemo(() => buildBudgetVsActual({ budgets, entries }), [budgets, entries]);
  const [drill, setDrill] = useState<ProjectCostCategory | null>(null);
  const drillRow = report.rows.find((row) => row.category === drill) ?? null;
  const drillEntries = drill ? entries.filter((entry) => entry.category === drill) : [];

  const cells = (row: BudgetVsActualRow, sx: object) => (
    <>
      <TableCell align="right" sx={sx}>
        {formatPaise(row.budgetPaise)}
      </TableCell>
      <TableCell align="right" sx={sx}>
        {formatPaise(row.actualPaise)}
      </TableCell>
      <TableCell
        align="right"
        sx={{ ...sx, color: row.variancePaise > 0 ? 'error.main' : undefined }}
      >
        {formatPaise(row.variancePaise)}
      </TableCell>
      <TableCell align="right" sx={sx}>
        {formatPercent(row.variancePercent)}
      </TableCell>
      <TableCell align="right">
        <VarianceChip row={row} />
      </TableCell>
    </>
  );

  return (
    <Paper variant="outlined" component="section" aria-label="Budget vs actual">
      <Box sx={{ px: 3, pt: 2.5, pb: 1.5 }}>
        <Typography variant="h6" component="h2">
          Budget vs actual
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Variance = actual − budget. Select a category to see its transactions.
        </Typography>
      </Box>
      <TableContainer>
        <Table size="small" aria-label="Budget vs actual by category">
          <TableHead>
            <TableRow>
              <TableCell>Category</TableCell>
              <TableCell align="right">Budget</TableCell>
              <TableCell align="right">Actual</TableCell>
              <TableCell align="right">Variance</TableCell>
              <TableCell align="right">Variance %</TableCell>
              <TableCell align="right">Status</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {report.rows.map((row) => (
              <TableRow
                key={row.category}
                hover
                onClick={() => setDrill(row.category as ProjectCostCategory)}
                sx={{ cursor: 'pointer' }}
              >
                <TableCell>
                  <Link
                    component="button"
                    type="button"
                    underline="hover"
                    onClick={(event) => {
                      event.stopPropagation();
                      setDrill(row.category as ProjectCostCategory);
                    }}
                  >
                    {row.label}
                  </Link>
                </TableCell>
                {cells(row, num)}
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell sx={bold}>Total</TableCell>
              {cells(report.total, bold)}
            </TableRow>
          </TableFooter>
        </Table>
      </TableContainer>

      <Dialog open={drillRow !== null} onClose={() => setDrill(null)} maxWidth="md" fullWidth>
        <DialogTitle>{drillRow ? `${drillRow.label} transactions` : ''}</DialogTitle>
        <DialogContent>
          {drillRow && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Budget {formatPaise(drillRow.budgetPaise)} · Actual{' '}
              {formatPaise(drillRow.actualPaise)} · Variance {formatPaise(drillRow.variancePaise)}
            </Typography>
          )}
          {drillEntries.length === 0 ? (
            <Typography color="text.secondary">No posted transactions in this category.</Typography>
          ) : (
            <TableContainer>
              <Table size="small" aria-label="Category transactions">
                <TableHead>
                  <TableRow>
                    <TableCell>Date</TableCell>
                    <TableCell>Document</TableCell>
                    <TableCell>Source</TableCell>
                    <TableCell>Party</TableCell>
                    <TableCell>Description</TableCell>
                    <TableCell align="right">Amount</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {drillEntries.map((entry) => {
                    const path = entryPath(entry);
                    return (
                      <TableRow key={entry.id}>
                        <TableCell>{formatIsoDate(entry.date)}</TableCell>
                        <TableCell>
                          {path.startsWith('#') ? (
                            entry.documentNumber
                          ) : (
                            <Link component={RouterLink} to={path}>
                              {entry.documentNumber}
                            </Link>
                          )}
                        </TableCell>
                        <TableCell>{PROJECT_COST_SOURCE_LABELS[entry.sourceType]}</TableCell>
                        <TableCell>{entry.partyName ?? '—'}</TableCell>
                        <TableCell>{entry.description}</TableCell>
                        <TableCell align="right" sx={num}>
                          {formatPaise(entry.amountPaise)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDrill(null)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
