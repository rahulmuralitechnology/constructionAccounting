import { Link as RouterLink, useLoaderData, useNavigate } from 'react-router';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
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
  formatBalance,
  formatIsoDate,
  formatPaise,
  trialBalanceTotals,
  type CompanySummary,
  type FinancialYear,
  type TrialBalance,
  type TrialBalanceRow,
} from '@ledgerworks/domain';
import { ReportExportButtons } from '../../components/ReportExportButtons';
import { CompanyHeader } from '../company/CompanyHeader';
import { UnsyncedReportBanner } from './UnsyncedReportBanner';

export interface TrialBalanceData {
  company: CompanySummary;
  years: FinancialYear[];
  report: TrialBalance;
}

const amount = (
  field: keyof TrialBalanceRow,
  headerName: string,
  signed: boolean,
): GridColDef<TrialBalanceRow> => ({
  field,
  headerName,
  type: 'number',
  flex: 1,
  minWidth: 150,
  align: 'right',
  headerAlign: 'right',
  valueFormatter: (value: number) =>
    signed ? formatBalance(value, formatPaise) : value ? formatPaise(value) : '',
});

/** Ledger names link to the ledger's entries for the same dates. */
const columnsFor = (companyId: string, report: TrialBalance): GridColDef<TrialBalanceRow>[] => [
  {
    field: 'ledgerName',
    headerName: 'Ledger',
    flex: 2,
    minWidth: 200,
    renderCell: ({ row }) => (
      <Link
        component={RouterLink}
        to={`/c/${companyId}/ledgers/${row.ledgerId}?from=${report.from}&to=${report.to}`}
      >
        {row.ledgerName}
      </Link>
    ),
  },
  { field: 'groupName', headerName: 'Group', flex: 1.2, minWidth: 150 },
  amount('openingPaise', 'Opening', true),
  amount('debitPaise', 'Debit', false),
  amount('creditPaise', 'Credit', false),
  amount('closingPaise', 'Closing', true),
];

const WHOLE_YEAR = 'year';

export function TrialBalancePage() {
  const { company, years, report } = useLoaderData() as TrialBalanceData;
  const navigate = useNavigate();
  const totals = trialBalanceTotals(report.rows);
  const agree =
    totals.openingDebit === totals.openingCredit &&
    totals.debit === totals.credit &&
    totals.closingDebit === totals.closingCredit;
  const summary = [
    { label: 'Opening', debit: totals.openingDebit, credit: totals.openingCredit },
    { label: 'Transactions', debit: totals.debit, credit: totals.credit },
    { label: 'Closing', debit: totals.closingDebit, credit: totals.closingCredit },
  ];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Trial Balance"
          subtitle="Summary of all account balances verifying debits equal credits"
          actions={
            <ReportExportButtons
              company={company}
              report="trial-balance"
              params={{
                year: report.year.id,
                period: report.period?.id ?? null,
              }}
            />
          }
        />
        <UnsyncedReportBanner companyId={company.id} />
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}
        >
          <Stack direction="row" spacing={2}>
            <TextField
              select
              label="Financial year"
              value={report.year.id}
              onChange={(event) =>
                navigate(`/c/${company.id}/trial-balance?year=${event.target.value}`)
              }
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
                navigate(
                  `/c/${company.id}/trial-balance?year=${report.year.id}` +
                    (event.target.value === WHOLE_YEAR ? '' : `&period=${event.target.value}`),
                )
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
          </Stack>
          <Typography color="text.secondary" aria-label="Report period">
            {formatIsoDate(report.from)} to {formatIsoDate(report.to)}, posted vouchers only
          </Typography>
        </Stack>

        <Paper variant="outlined">
          <DataGrid
            aria-label="Trial balance"
            rows={report.rows}
            columns={columnsFor(company.id, report)}
            getRowId={(row) => row.ledgerId}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={report.rows.length <= 100}
            localeText={{ noRowsLabel: 'No balances or transactions in this period.' }}
            sx={{ border: 0 }}
          />
        </Paper>

        <Paper variant="outlined">
          <Stack
            direction="row"
            sx={{ px: 2, pt: 2, justifyContent: 'space-between', alignItems: 'center' }}
          >
            <Typography variant="h6" component="h2">
              Totals
            </Typography>
            <Chip
              role="status"
              aria-label="Totals check"
              color={agree ? 'success' : 'error'}
              label={agree ? 'Debits equal credits' : 'Debits and credits differ'}
            />
          </Stack>
          <TableContainer>
            <Table aria-label="Trial balance totals">
              <TableHead>
                <TableRow>
                  <TableCell />
                  <TableCell align="right">Debit</TableCell>
                  <TableCell align="right">Credit</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {summary.map((line) => (
                  <TableRow key={line.label}>
                    <TableCell component="th" scope="row">
                      {line.label}
                    </TableCell>
                    <TableCell align="right">{formatPaise(line.debit)}</TableCell>
                    <TableCell align="right">{formatPaise(line.credit)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      </Stack>
    </Container>
  );
}
