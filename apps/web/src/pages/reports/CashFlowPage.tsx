import { Fragment, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link as RouterLink, useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import RefreshIcon from '@mui/icons-material/Refresh';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatIsoDate,
  type CashFlowSection,
  type CompanyCashFlowReport,
  type CompanySummary,
  type FinancialYear,
} from '@ledgerworks/domain';
import { ReportExportButtons } from '../../components/ReportExportButtons';
import { ReportSummaryStrip } from '../../components/ReportSummaryStrip';
import { CompanyHeader } from '../company/CompanyHeader';
import { UnsyncedReportBanner } from './UnsyncedReportBanner';
import {
  buildCashFlowPresets,
  CashFlowKpiStrip,
  CashMovementCheckChip,
  formatCashAmount,
  numSx,
} from './cash-flow-shared';

export interface CashFlowPageData {
  company: CompanySummary;
  years: FinancialYear[];
  report: CompanyCashFlowReport;
}

const CUSTOM_PRESET = 'custom';

function SectionRows({
  prefix,
  section,
  totalLabel,
  emptyLabel,
  companyId,
  fromDate,
  toDate,
}: {
  prefix: string;
  section: CashFlowSection;
  totalLabel: string;
  emptyLabel: string;
  companyId: string;
  fromDate: string;
  toDate: string;
}) {
  return (
    <Fragment>
      <TableRow sx={{ bgcolor: 'action.hover' }}>
        <TableCell colSpan={3} sx={{ fontWeight: 700 }}>
          {`${prefix}. Cash flow from ${section.title.toLowerCase()}`}
        </TableCell>
      </TableRow>
      {section.lines.length === 0 ? (
        <TableRow>
          <TableCell colSpan={3}>
            <Typography variant="body2" color="text.secondary">
              {emptyLabel}
            </Typography>
          </TableCell>
        </TableRow>
      ) : (
        section.lines.map((line) => (
          <TableRow key={line.id}>
            <TableCell>
              {line.ledgerId ? (
                <Link
                  component={RouterLink}
                  to={`/c/${companyId}/general-ledger?ledger=${line.ledgerId}&from=${fromDate}&to=${toDate}`}
                  underline="hover"
                >
                  {line.label}
                </Link>
              ) : (
                line.label
              )}
            </TableCell>
            <TableCell>
              <Typography variant="body2" color="text.secondary">
                {line.groupName}
              </Typography>
            </TableCell>
            <TableCell align="right" sx={numSx}>
              {formatCashAmount(line.amountPaise)}
            </TableCell>
          </TableRow>
        ))
      )}
      <TableRow>
        <TableCell component="th" scope="row" colSpan={2} sx={{ fontWeight: 700 }}>
          {totalLabel}
        </TableCell>
        <TableCell align="right" sx={{ fontWeight: 700, ...numSx }}>
          {formatCashAmount(section.totalPaise)}
        </TableCell>
      </TableRow>
    </Fragment>
  );
}

export function CashFlowPage() {
  const { company, years, report } = useLoaderData() as CashFlowPageData;
  const navigate = useNavigate();

  const [fromPicker, setFromPicker] = useState<Dayjs | null>(dayjs(report.fromDate));
  const [toPicker, setToPicker] = useState<Dayjs | null>(dayjs(report.toDate));
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setFromPicker(dayjs(report.fromDate));
    setToPicker(dayjs(report.toDate));
    setFormError(null);
  }, [report.fromDate, report.toDate]);

  const presets = useMemo(() => buildCashFlowPresets(years), [years]);
  const selectedPresetKey = useMemo(() => {
    const matched = presets.find(
      (preset) => preset.from === report.fromDate && preset.to === report.toDate,
    );
    return matched?.key ?? CUSTOM_PRESET;
  }, [presets, report.fromDate, report.toDate]);

  function navigateToRange(fromIso: string, toIso: string) {
    const params = new URLSearchParams({ from: fromIso, to: toIso });
    navigate(`/c/${company.id}/cash-flow?${params.toString()}`);
  }

  function handlePresetChange(key: string) {
    if (key === CUSTOM_PRESET) return;
    const preset = presets.find((item) => item.key === key);
    if (!preset) return;
    setFromPicker(dayjs(preset.from));
    setToPicker(dayjs(preset.to));
    setFormError(null);
    navigateToRange(preset.from, preset.to);
  }

  function handleApply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fromIso = fromPicker?.isValid() ? fromPicker.format('YYYY-MM-DD') : null;
    const toIso = toPicker?.isValid() ? toPicker.format('YYYY-MM-DD') : null;
    if (!fromIso || !toIso) {
      setFormError('Enter valid dates in DD/MM/YYYY format.');
      return;
    }
    if (fromIso > toIso) {
      setFormError('From date must be on or before To date.');
      return;
    }
    setFormError(null);
    navigateToRange(fromIso, toIso);
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Cash Flow"
          subtitle="How cash moved in and out across operations, investments, and financing"
          actions={
            <Stack
              direction="row"
              spacing={1.5}
              useFlexGap
              sx={{ flexWrap: 'wrap', alignItems: 'center' }}
            >
              <ReportExportButtons
                company={company}
                report="cash-flow"
                params={{ from: report.fromDate, to: report.toDate }}
              />
              <Button
                variant="outlined"
                startIcon={<AccountBalanceWalletIcon />}
                onClick={() => navigate(`/c/${company.id}/cash-position?asAt=${report.toDate}`)}
              >
                Cash position
              </Button>
            </Stack>
          }
        />

        <UnsyncedReportBanner companyId={company.id} />

        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Stack
            direction={{ xs: 'column', lg: 'row' }}
            spacing={2}
            sx={{ alignItems: { lg: 'center' }, justifyContent: 'space-between' }}
          >
            <Box
              component="form"
              onSubmit={handleApply}
              noValidate
              sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}
            >
              <TextField
                select
                size="small"
                label="Period preset"
                value={selectedPresetKey}
                onChange={(event) => handlePresetChange(event.target.value)}
                sx={{ minWidth: { xs: 0, sm: 220 } }}
              >
                {presets.map((preset) => (
                  <MenuItem key={preset.key} value={preset.key}>
                    {preset.label}
                  </MenuItem>
                ))}
                <MenuItem value={CUSTOM_PRESET}>Custom date range</MenuItem>
              </TextField>
              <DatePicker
                label="From date"
                value={fromPicker}
                onChange={setFromPicker}
                format="DD/MM/YYYY"
                slotProps={{ textField: { size: 'small', required: true } }}
              />
              <DatePicker
                label="To date"
                value={toPicker}
                onChange={setToPicker}
                format="DD/MM/YYYY"
                slotProps={{ textField: { size: 'small', required: true } }}
              />
              <Button type="submit" variant="contained" startIcon={<RefreshIcon />}>
                Show cash flow
              </Button>
            </Box>
            <Typography variant="body2" color="text.secondary" aria-label="Report period">
              {formatIsoDate(report.fromDate)} to {formatIsoDate(report.toDate)}, posted vouchers
              only
            </Typography>
          </Stack>
        </Paper>

        {formError && <Alert severity="error">{formError}</Alert>}
        {report.warnings.map((warning) => (
          <Alert key={warning} severity="warning">
            {warning}
          </Alert>
        ))}

        <ReportSummaryStrip
          headline={`In plain English: Cash & bank balances started at ${formatCashAmount(report.openingCashAndBankPaise)} and ended at ${formatCashAmount(report.closingCashAndBankPaise)}, a net ${report.netCashMovementPaise < 0 ? 'decrease' : 'increase'} of ${formatCashAmount(Math.abs(report.netCashMovementPaise))}.`}
          cards={[
            {
              label: 'Cash & bank at start',
              value: formatCashAmount(report.openingCashAndBankPaise),
            },
            {
              label: 'Day-to-day operations cash',
              value: formatCashAmount(report.operatingCashFlowPaise),
              tone: report.operatingCashFlowPaise < 0 ? 'warning.main' : 'success.main',
            },
            {
              label: 'Net cash change',
              value: formatCashAmount(report.netCashMovementPaise),
              tone: report.netCashMovementPaise < 0 ? 'error.main' : 'success.main',
            },
            {
              label: 'Cash & bank at end',
              value: formatCashAmount(report.closingCashAndBankPaise),
            },
          ]}
        />

        <CashFlowKpiStrip
          operatingPaise={report.operatingCashFlowPaise}
          investingPaise={report.investingCashFlowPaise}
          financingPaise={report.financingCashFlowPaise}
          netMovementPaise={report.netCashMovementPaise}
          openingPaise={report.openingCashAndBankPaise}
          closingPaise={report.closingCashAndBankPaise}
        />

        <Paper variant="outlined">
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            sx={{
              px: 2.5,
              pt: 2.5,
              pb: 1.5,
              justifyContent: 'space-between',
              alignItems: { sm: 'center' },
              gap: 1,
            }}
          >
            <Box>
              <Typography variant="h6" component="h2">
                Indirect method statement
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Reconciles net profit through working capital, investing, and financing movements to
                closing cash &amp; bank.
              </Typography>
            </Box>
            <CashMovementCheckChip reconciled={report.reconciled} ariaLabel="Cash movement check" />
          </Stack>
          <TableContainer>
            <Table aria-label="Cash flow statement" size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Particulars</TableCell>
                  <TableCell>Group</TableCell>
                  <TableCell align="right">Amount</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                <SectionRows
                  prefix="A"
                  section={report.operating}
                  totalLabel="Net cash from operating activities"
                  emptyLabel="No operating movements in this period."
                  companyId={company.id}
                  fromDate={report.fromDate}
                  toDate={report.toDate}
                />
                <SectionRows
                  prefix="B"
                  section={report.investing}
                  totalLabel="Net cash from investing activities"
                  emptyLabel="No investing movements in this period."
                  companyId={company.id}
                  fromDate={report.fromDate}
                  toDate={report.toDate}
                />
                <SectionRows
                  prefix="C"
                  section={report.financing}
                  totalLabel="Net cash from financing activities"
                  emptyLabel="No financing movements in this period."
                  companyId={company.id}
                  fromDate={report.fromDate}
                  toDate={report.toDate}
                />

                <TableRow sx={{ bgcolor: 'action.selected' }}>
                  <TableCell component="th" scope="row" colSpan={2} sx={{ fontWeight: 700 }}>
                    Net increase / (decrease) in cash &amp; bank (A + B + C)
                  </TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700, ...numSx }}>
                    {formatCashAmount(report.netCashMovementPaise)}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell component="th" scope="row" colSpan={2}>
                    Opening cash &amp; bank balance (start of {formatIsoDate(report.fromDate)})
                  </TableCell>
                  <TableCell align="right" sx={numSx}>
                    {formatCashAmount(report.openingCashAndBankPaise)}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell component="th" scope="row" colSpan={2} sx={{ fontWeight: 700 }}>
                    Closing cash &amp; bank balance (as at {formatIsoDate(report.toDate)})
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{ fontWeight: 700, color: 'primary.main', ...numSx }}
                  >
                    {formatCashAmount(report.closingCashAndBankPaise)}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell component="th" scope="row" colSpan={2}>
                    Change in cash &amp; bank balances (Closing − Opening)
                  </TableCell>
                  <TableCell align="right" sx={{ fontWeight: 600, ...numSx }}>
                    {formatCashAmount(report.cashBalanceChangePaise)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>

        <Paper variant="outlined">
          <Box sx={{ px: 2.5, pt: 2.5, pb: 1.5 }}>
            <Typography variant="h6" component="h2">
              Cash &amp; bank balances breakdown
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Opening, period net movement, and closing balances per cash, petty cash, and bank
              ledger.
            </Typography>
          </Box>
          <TableContainer>
            <Table aria-label="Cash and bank balances breakdown" size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Cash / bank ledger</TableCell>
                  <TableCell>Group</TableCell>
                  <TableCell align="right">Opening</TableCell>
                  <TableCell align="right">Period movement</TableCell>
                  <TableCell align="right">Closing</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {report.cashAccounts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5}>
                      <Typography variant="body2" color="text.secondary">
                        No cash or bank ledgers found in this company.
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  report.cashAccounts.map((account) => (
                    <TableRow key={account.ledgerId}>
                      <TableCell>
                        <Link
                          component={RouterLink}
                          to={`/c/${company.id}/general-ledger?ledger=${account.ledgerId}&from=${report.fromDate}&to=${report.toDate}`}
                          underline="hover"
                        >
                          {account.ledgerName}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" color="text.secondary">
                          {account.groupName}
                        </Typography>
                      </TableCell>
                      <TableCell align="right" sx={numSx}>
                        {formatCashAmount(account.openingPaise)}
                      </TableCell>
                      <TableCell align="right" sx={numSx}>
                        {formatCashAmount(account.periodMovementPaise)}
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600, ...numSx }}>
                        {formatCashAmount(account.closingPaise)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
                <TableRow sx={{ bgcolor: 'action.hover' }}>
                  <TableCell component="th" scope="row" colSpan={2} sx={{ fontWeight: 700 }}>
                    Total cash &amp; bank
                  </TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700, ...numSx }}>
                    {formatCashAmount(report.openingCashAndBankPaise)}
                  </TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700, ...numSx }}>
                    {formatCashAmount(report.cashBalanceChangePaise)}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{ fontWeight: 700, color: 'primary.main', ...numSx }}
                  >
                    {formatCashAmount(report.closingCashAndBankPaise)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      </Stack>
    </Container>
  );
}
