import { Link as RouterLink, useLoaderData, useNavigate } from 'react-router';
import Checkbox from '@mui/material/Checkbox';
import Container from '@mui/material/Container';
import FormControlLabel from '@mui/material/FormControlLabel';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  formatIsoDate,
  formatPaise,
  netLabel,
  type CompanySummary,
  type FinancialYear,
  type ProfitLoss,
  type ProfitLossRow,
  type ProfitLossSection,
} from '@ledgerworks/domain';
import { ReportExportButtons } from '../../components/ReportExportButtons';
import { ReportSummaryStrip } from '../../components/ReportSummaryStrip';
import { CompanyHeader } from '../company/CompanyHeader';
import { UnsyncedReportBanner } from './UnsyncedReportBanner';

export interface ProfitLossData {
  company: CompanySummary;
  years: FinancialYear[];
  report: ProfitLoss;
}

const WHOLE_YEAR = 'year';

/** Losses and negative figures read as "−₹x". */
const signed = (paise: number) => (paise < 0 ? `−${formatPaise(-paise)}` : formatPaise(paise));

const amountColumn = (
  field: 'amountPaise' | 'comparePaise',
  headerName: string,
): GridColDef<ProfitLossRow> => ({
  field,
  headerName,
  type: 'number',
  flex: 1,
  minWidth: 150,
  align: 'right',
  headerAlign: 'right',
  valueFormatter: (value: number | null) => (value === null ? '' : signed(value)),
});

function columnsFor(companyId: string, report: ProfitLoss): GridColDef<ProfitLossRow>[] {
  const { from, to } = report.range;
  return [
    {
      field: 'ledgerName',
      headerName: 'Ledger',
      flex: 2,
      minWidth: 200,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={`/c/${companyId}/general-ledger?ledger=${row.ledgerId}&from=${from}&to=${to}`}
        >
          {row.ledgerName}
        </Link>
      ),
    },
    { field: 'groupName', headerName: 'Group', flex: 1.2, minWidth: 150 },
    amountColumn('amountPaise', report.range.label),
    ...(report.comparison ? [amountColumn('comparePaise', report.comparison.label)] : []),
  ];
}

function Section({
  title,
  empty,
  section,
  columns,
}: {
  title: string;
  empty: string;
  section: ProfitLossSection;
  columns: GridColDef<ProfitLossRow>[];
}) {
  const id = `pl-${title.toLowerCase()}`;
  return (
    <Paper variant="outlined" component="section" aria-labelledby={id}>
      <Typography id={id} variant="h6" component="h2" sx={{ px: 2, pt: 2, pb: 1 }}>
        {title}
      </Typography>
      <DataGrid
        aria-label={title}
        rows={section.rows}
        columns={columns}
        getRowId={(row) => row.ledgerId}
        autoHeight
        disableRowSelectionOnClick
        hideFooter={section.rows.length <= 100}
        localeText={{ noRowsLabel: empty }}
        sx={{ border: 0 }}
      />
    </Paper>
  );
}

export function ProfitLossPage() {
  const { company, years, report } = useLoaderData() as ProfitLossData;
  const navigate = useNavigate();
  const compare = report.comparison !== null;
  const columns = columnsFor(company.id, report);

  function go(changes: { year?: string; period?: string | null; compare?: boolean }) {
    const params = new URLSearchParams({ year: changes.year ?? report.year.id });
    const period = changes.period === undefined ? report.period?.id : changes.period;
    if (period) params.set('period', period);
    if (changes.compare ?? compare) params.set('compare', 'previous');
    navigate(`/c/${company.id}/profit-and-loss?${params.toString()}`);
  }

  const summary = [
    {
      label: 'Total income',
      amount: report.income.totalPaise,
      compare: report.income.compareTotalPaise,
    },
    {
      label: 'Total expenses',
      amount: report.expenses.totalPaise,
      compare: report.expenses.compareTotalPaise,
    },
  ];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Profit & Loss"
          subtitle="Income earned minus expenses for the selected period"
          actions={
            <ReportExportButtons
              company={company}
              report="profit-and-loss"
              params={{
                year: report.year.id,
                period: report.period?.id ?? null,
                compare: compare ? 'previous' : null,
              }}
            />
          }
        />
        <UnsyncedReportBanner companyId={company.id} />
        <ReportSummaryStrip
          headline={`In plain English: You earned ${signed(report.income.totalPaise)} and spent ${signed(report.expenses.totalPaise)} in ${report.range.label}, leaving a net ${report.netPaise < 0 ? 'loss' : 'profit'} of ${signed(Math.abs(report.netPaise))}.`}
          cards={[
            { label: 'Total earned (Income)', value: signed(report.income.totalPaise) },
            { label: 'Total spent (Expenses)', value: signed(report.expenses.totalPaise) },
            {
              label: `Net ${netLabel(report.netPaise)}`,
              value: signed(report.netPaise),
              tone: report.netPaise < 0 ? 'error.main' : 'success.main',
            },
            {
              label: 'Profit margin',
              value:
                report.income.totalPaise > 0
                  ? `${((report.netPaise / report.income.totalPaise) * 100).toFixed(1)}%`
                  : '—',
            },
          ]}
        />
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          spacing={2}
          sx={{ alignItems: { md: 'center' }, justifyContent: 'space-between' }}
        >
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <TextField
              select
              label="Financial year"
              value={report.year.id}
              onChange={(event) => go({ year: event.target.value, period: null })}
              sx={{ minWidth: { xs: 0, sm: 180 } }}
            >
              {years.map((year) => (
                <MenuItem key={year.id} value={year.id}>
                  {year.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label="Period"
              value={report.period?.id ?? WHOLE_YEAR}
              onChange={(event) =>
                go({ period: event.target.value === WHOLE_YEAR ? null : event.target.value })
              }
              sx={{ minWidth: { xs: 0, sm: 180 } }}
            >
              <MenuItem value={WHOLE_YEAR}>Whole year</MenuItem>
              {report.year.periods.map((period) => (
                <MenuItem key={period.id} value={period.id}>
                  {period.label}
                </MenuItem>
              ))}
            </TextField>
            <FormControlLabel
              control={
                <Checkbox
                  checked={compare}
                  onChange={(event) => go({ compare: event.target.checked })}
                />
              }
              label={report.period ? 'Compare with previous month' : 'Compare with previous year'}
            />
          </Stack>
          <Typography color="text.secondary" aria-label="Report period">
            {formatIsoDate(report.range.from)} to {formatIsoDate(report.range.to)}, posted vouchers
            only
          </Typography>
        </Stack>

        <Section
          title="Income"
          empty="No income in this period."
          section={report.income}
          columns={columns}
        />
        <Section
          title="Expenses"
          empty="No expenses in this period."
          section={report.expenses}
          columns={columns}
        />

        <Paper variant="outlined">
          <TableContainer>
            <Table aria-label="Profit and loss summary">
              <TableHead>
                <TableRow>
                  <TableCell />
                  <TableCell align="right">{report.range.label}</TableCell>
                  {report.comparison && (
                    <TableCell align="right">{report.comparison.label}</TableCell>
                  )}
                </TableRow>
              </TableHead>
              <TableBody>
                {summary.map((line) => (
                  <TableRow key={line.label}>
                    <TableCell component="th" scope="row">
                      {line.label}
                    </TableCell>
                    <TableCell align="right">{signed(line.amount)}</TableCell>
                    {report.comparison && (
                      <TableCell align="right">{signed(line.compare ?? 0)}</TableCell>
                    )}
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell component="th" scope="row" sx={{ fontWeight: 600 }}>
                    {netLabel(report.netPaise)}
                  </TableCell>
                  <TableCell
                    align="right"
                    aria-label="Net result"
                    sx={{
                      fontWeight: 600,
                      color: report.netPaise < 0 ? 'error.main' : 'success.main',
                    }}
                  >
                    {signed(report.netPaise)}
                  </TableCell>
                  {report.comparison && (
                    <TableCell
                      align="right"
                      aria-label="Comparison net result"
                      sx={{ fontWeight: 600 }}
                    >
                      {signed(report.compareNetPaise ?? 0)}
                    </TableCell>
                  )}
                </TableRow>
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      </Stack>
    </Container>
  );
}
