import { useState, type FormEvent } from 'react';
import { Link as RouterLink, useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatIsoDate,
  formatPaise,
  type BalanceSheet,
  type BalanceSheetRow,
  type BalanceSheetSection,
  type CompanySummary,
} from '@ledgerworks/domain';
import { ReportExportButtons } from '../../components/ReportExportButtons';
import { ReportSummaryStrip } from '../../components/ReportSummaryStrip';
import { CompanyHeader } from '../company/CompanyHeader';
import { UnsyncedReportBanner } from './UnsyncedReportBanner';

export interface BalanceSheetData {
  company: CompanySummary;
  sheet: BalanceSheet;
}

/** Negative figures (an overdrawn bank, a loss) read as "−₹x". */
const signed = (paise: number) => (paise < 0 ? `−${formatPaise(-paise)}` : formatPaise(paise));

function columnsFor(companyId: string, sheet: BalanceSheet): GridColDef<BalanceSheetRow>[] {
  const from = sheet.yearStart ?? sheet.asAt;
  return [
    {
      field: 'name',
      headerName: 'Ledger',
      flex: 2,
      minWidth: 200,
      renderCell: ({ row }) =>
        row.ledgerId ? (
          <Link
            component={RouterLink}
            to={`/c/${companyId}/general-ledger?ledger=${row.ledgerId}&from=${from}&to=${sheet.asAt}`}
          >
            {row.name}
          </Link>
        ) : (
          row.name
        ),
    },
    { field: 'groupName', headerName: 'Group', flex: 1.2, minWidth: 150 },
    {
      field: 'amountPaise',
      headerName: 'Amount',
      type: 'number',
      flex: 1,
      minWidth: 150,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => signed(value),
    },
  ];
}

function Section({
  title,
  section,
  columns,
}: {
  title: string;
  section: BalanceSheetSection;
  columns: GridColDef<BalanceSheetRow>[];
}) {
  const id = `bs-${title.toLowerCase()}`;
  return (
    <Paper variant="outlined" component="section" aria-labelledby={id}>
      <Stack direction="row" sx={{ px: 2, pt: 2, pb: 1, justifyContent: 'space-between' }}>
        <Typography id={id} variant="h6" component="h2">
          {title}
        </Typography>
        <Typography variant="h6" component="p" aria-label={`Total ${title.toLowerCase()}`}>
          {signed(section.totalPaise)}
        </Typography>
      </Stack>
      <DataGrid
        aria-label={title}
        rows={section.rows}
        columns={columns}
        autoHeight
        disableRowSelectionOnClick
        hideFooter={section.rows.length <= 100}
        localeText={{ noRowsLabel: `No ${title.toLowerCase()} on this date.` }}
        sx={{ border: 0 }}
      />
    </Paper>
  );
}

export function BalanceSheetPage() {
  const { company, sheet } = useLoaderData() as BalanceSheetData;
  return <BalanceSheetView key={sheet.asAt} company={company} sheet={sheet} />;
}

function BalanceSheetView({ company, sheet }: BalanceSheetData) {
  const navigate = useNavigate();
  const [asAt, setAsAt] = useState<Dayjs | null>(dayjs(sheet.asAt));
  const columns = columnsFor(company.id, sheet);

  function show(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!asAt?.isValid()) return;
    navigate(`/c/${company.id}/balance-sheet?asAt=${asAt.format('YYYY-MM-DD')}`);
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Balance Sheet"
          subtitle="Snapshot of what the company owns, owes, and its net worth"
          actions={
            <ReportExportButtons
              company={company}
              report="balance-sheet"
              params={{ asAt: sheet.asAt }}
            />
          }
        />
        <UnsyncedReportBanner companyId={company.id} />
        <ReportSummaryStrip
          headline={`In plain English: As of ${formatIsoDate(sheet.asAt)}, the company owns ${signed(sheet.assets.totalPaise)} in assets against ${signed(sheet.liabilities.totalPaise)} owed, leaving ${signed(sheet.equity.totalPaise)} in net worth (equity).`}
          cards={[
            { label: 'What the company owns (Assets)', value: signed(sheet.assets.totalPaise) },
            {
              label: 'What the company owes (Liabilities)',
              value: signed(sheet.liabilities.totalPaise),
            },
            { label: 'Net worth (Equity)', value: signed(sheet.equity.totalPaise) },
            {
              label: 'Balance check',
              value: sheet.balanced ? 'Balanced' : 'Mismatch',
              tone: sheet.balanced ? 'success.main' : 'error.main',
              hint: sheet.balanced
                ? 'Assets equal Liabilities + Equity'
                : 'Assets differ from Liabilities + Equity',
            },
          ]}
        />
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          spacing={2}
          sx={{ alignItems: { md: 'center' }, justifyContent: 'space-between' }}
        >
          <Box
            component="form"
            onSubmit={show}
            noValidate
            sx={{ display: 'flex', gap: 2, alignItems: 'center' }}
          >
            <DatePicker
              label="As at"
              value={asAt}
              onChange={setAsAt}
              format="DD/MM/YYYY"
              slotProps={{ textField: { required: true } }}
            />
            <Button type="submit" variant="outlined" disabled={!asAt?.isValid()}>
              Show balance sheet
            </Button>
          </Box>
          <Typography color="text.secondary" aria-label="Report date">
            As at {formatIsoDate(sheet.asAt)}
            {sheet.yearLabel ? ` in ${sheet.yearLabel}` : ''}, posted vouchers only
          </Typography>
        </Stack>

        <Section title="Assets" section={sheet.assets} columns={columns} />
        <Section title="Liabilities" section={sheet.liabilities} columns={columns} />
        <Section title="Equity" section={sheet.equity} columns={columns} />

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
              aria-label="Balance check"
              color={sheet.balanced ? 'success' : 'error'}
              label={
                sheet.balanced
                  ? 'Assets equal liabilities and equity'
                  : 'Assets and liabilities plus equity differ'
              }
            />
          </Stack>
          <TableContainer>
            <Table aria-label="Balance sheet totals">
              <TableBody>
                {[
                  { label: 'Total assets', amount: sheet.assets.totalPaise },
                  { label: 'Total liabilities', amount: sheet.liabilities.totalPaise },
                  { label: 'Total equity', amount: sheet.equity.totalPaise },
                  { label: 'Liabilities and equity', amount: sheet.liabilitiesAndEquityPaise },
                ].map((line) => (
                  <TableRow key={line.label}>
                    <TableCell component="th" scope="row">
                      {line.label}
                    </TableCell>
                    <TableCell align="right">{signed(line.amount)}</TableCell>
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
