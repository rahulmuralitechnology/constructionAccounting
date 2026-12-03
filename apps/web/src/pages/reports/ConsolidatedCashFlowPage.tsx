import { Fragment, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
} from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import RefreshIcon from '@mui/icons-material/Refresh';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatIsoDate,
  formatUnsyncedReportMessage,
  type CashFlowCompanyInfo,
  type ConsolidatedCashFlowCompanySummary,
  type ConsolidatedCashFlowReport,
  type ConsolidatedCashFlowSection,
} from '@ledgerworks/domain';
import { useSyncStatus } from '../../layout/AppLayout';
import {
  CashFlowKpiStrip,
  CashMovementCheckChip,
  formatCashAmount,
  numSx,
} from './cash-flow-shared';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface ConsolidatedCashFlowPageData {
  report: ConsolidatedCashFlowReport;
}

interface ConsolidatedStatementRow {
  id: string;
  rowType: 'section' | 'line' | 'subtotal' | 'summary' | 'empty';
  label: string;
  groupName?: string;
  companyAmounts: Record<string, number> | null;
  totalPaise: number | null;
}

function appendSectionRows(
  rows: ConsolidatedStatementRow[],
  prefix: string,
  section: ConsolidatedCashFlowSection,
  totalLabel: string,
  emptyLabel: string,
) {
  rows.push({
    id: `section-${section.key}`,
    rowType: 'section',
    label: `${prefix}. Cash flow from ${section.title.toLowerCase()}`,
    companyAmounts: null,
    totalPaise: null,
  });

  if (section.lines.length === 0) {
    rows.push({
      id: `empty-${section.key}`,
      rowType: 'empty',
      label: emptyLabel,
      companyAmounts: null,
      totalPaise: null,
    });
  } else {
    for (const line of section.lines) {
      rows.push({
        id: line.id,
        rowType: 'line',
        label: line.label,
        groupName: line.groupName,
        companyAmounts: line.companyAmounts,
        totalPaise: line.totalPaise,
      });
    }
  }

  rows.push({
    id: `subtotal-${section.key}`,
    rowType: 'subtotal',
    label: totalLabel,
    companyAmounts: section.totals.companyAmounts,
    totalPaise: section.totals.totalPaise,
  });
}

function buildStatementRows(report: ConsolidatedCashFlowReport): ConsolidatedStatementRow[] {
  const rows: ConsolidatedStatementRow[] = [];
  appendSectionRows(
    rows,
    'A',
    report.operating,
    'Net cash from operating activities',
    'No operating movements in this period.',
  );
  appendSectionRows(
    rows,
    'B',
    report.investing,
    'Net cash from investing activities',
    'No investing movements in this period.',
  );
  appendSectionRows(
    rows,
    'C',
    report.financing,
    'Net cash from financing activities',
    'No financing movements in this period.',
  );

  rows.push(
    {
      id: 'summary-net-movement',
      rowType: 'summary',
      label: 'Net cash movement (A + B + C)',
      companyAmounts: report.netCashMovementTotals.companyAmounts,
      totalPaise: report.netCashMovementTotals.totalPaise,
    },
    {
      id: 'summary-opening-cash',
      rowType: 'subtotal',
      label: 'Opening cash & bank balance',
      companyAmounts: report.openingCashTotals.companyAmounts,
      totalPaise: report.openingCashTotals.totalPaise,
    },
    {
      id: 'summary-closing-cash',
      rowType: 'summary',
      label: 'Closing cash & bank balance',
      companyAmounts: report.closingCashTotals.companyAmounts,
      totalPaise: report.closingCashTotals.totalPaise,
    },
    {
      id: 'summary-cash-change',
      rowType: 'subtotal',
      label: 'Change in cash & bank balances (Closing − Opening)',
      companyAmounts: report.cashBalanceChangeTotals.companyAmounts,
      totalPaise: report.cashBalanceChangeTotals.totalPaise,
    },
  );
  return rows;
}

export function ConsolidatedCashFlowPage() {
  const { report } = useLoaderData() as ConsolidatedCashFlowPageData;
  const navigate = useNavigate();
  const location = useLocation();
  const revalidator = useRevalidator();
  const syncStatus = useSyncStatus();

  const [selectedIds, setSelectedIds] = useState<string[]>(report.selectedCompanyIds);
  const [fromPicker, setFromPicker] = useState<Dayjs | null>(dayjs(report.fromDate));
  const [toPicker, setToPicker] = useState<Dayjs | null>(dayjs(report.toDate));
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedIds(report.selectedCompanyIds);
    setFromPicker(dayjs(report.fromDate));
    setToPicker(dayjs(report.toDate));
    setFormError(null);
  }, [report.selectedCompanyIds, report.fromDate, report.toDate]);

  const selectedCompanies = useMemo(
    () => report.companiesList.filter((company) => selectedIds.includes(company.id)),
    [report.companiesList, selectedIds],
  );

  const isFiltered =
    report.companiesList.length > 0 && selectedCompanies.length !== report.companiesList.length;

  function buildTargetUrl(overrides?: {
    companyIds?: readonly string[] | null;
    from?: string;
    to?: string;
  }) {
    const params = new URLSearchParams();
    const nextCompanyIds =
      overrides?.companyIds !== undefined
        ? overrides.companyIds
        : isFiltered
          ? selectedIds
          : null;

    if (nextCompanyIds !== null) {
      params.set('companyIds', nextCompanyIds.join(','));
    }
    const nextFrom =
      overrides?.from ??
      (fromPicker?.isValid() ? fromPicker.format('YYYY-MM-DD') : report.fromDate);
    const nextTo =
      overrides?.to ?? (toPicker?.isValid() ? toPicker.format('YYYY-MM-DD') : report.toDate);
    params.set('from', nextFrom);
    params.set('to', nextTo);
    return `/group/cash-flow?${params.toString()}`;
  }

  function go(url: string) {
    const current = `${location.pathname}${location.search}`;
    if (url === current) {
      void revalidator.revalidate();
    } else {
      navigate(url);
    }
  }

  function handleCompaniesChange(_event: unknown, nextSelected: CashFlowCompanyInfo[]) {
    const nextIds = nextSelected.map((company) => company.id);
    setSelectedIds(nextIds);
    const allSelected =
      report.companiesList.length > 0 &&
      nextIds.length === report.companiesList.length &&
      report.companiesList.every((company) => nextIds.includes(company.id));
    go(buildTargetUrl({ companyIds: allSelected ? null : nextIds }));
  }

  function handleResetCompanies() {
    setSelectedIds(report.companiesList.map((company) => company.id));
    go(buildTargetUrl({ companyIds: null }));
  }

  function handleApplyDates(event: FormEvent<HTMLFormElement>) {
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
    go(buildTargetUrl({ from: fromIso, to: toIso }));
  }

  const unsyncedCount = useMemo(() => {
    if (!syncStatus?.unsyncedPostedByCompany) return 0;
    let total = 0;
    for (const id of report.selectedCompanyIds) {
      total += syncStatus.unsyncedPostedByCompany[id] ?? 0;
    }
    return total;
  }, [syncStatus, report.selectedCompanyIds]);

  const unsyncedMessage = formatUnsyncedReportMessage(unsyncedCount);

  const cashPositionUrl = useMemo(() => {
    const params = new URLSearchParams({ asAt: report.toDate });
    if (isFiltered) params.set('companyIds', report.selectedCompanyIds.join(','));
    return `/cash-position?${params.toString()}`;
  }, [report.toDate, report.selectedCompanyIds, isFiltered]);

  const statementRows = useMemo(() => buildStatementRows(report), [report]);
  const isCompact = report.companies.length <= 15 && statementRows.length <= 80;

  const statementColumns = useMemo<GridColDef<ConsolidatedStatementRow>[]>(
    () => [
      {
        field: 'label',
        headerName: 'Particulars',
        flex: 1.8,
        minWidth: 280,
        sortable: false,
        renderCell: ({ row }) => {
          if (row.rowType === 'section') {
            return (
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                {row.label}
              </Typography>
            );
          }
          if (row.rowType === 'empty') {
            return (
              <Typography variant="body2" color="text.secondary">
                {row.label}
              </Typography>
            );
          }
          if (row.rowType === 'subtotal' || row.rowType === 'summary') {
            return (
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                {row.label}
              </Typography>
            );
          }
          return (
            <Box sx={{ py: 0.5 }}>
              <Typography variant="body2">{row.label}</Typography>
              {row.groupName && (
                <Typography variant="caption" color="text.secondary" display="block">
                  {row.groupName}
                </Typography>
              )}
            </Box>
          );
        },
      },
      ...report.companies.map(
        (company): GridColDef<ConsolidatedStatementRow> => ({
          field: `company_${company.companyId}`,
          headerName: `${company.companyCode} · ${company.legalName}`,
          type: 'number',
          flex: 1,
          minWidth: 170,
          align: 'right',
          headerAlign: 'right',
          sortable: false,
          valueGetter: (_value, row) =>
            row.companyAmounts === null ? null : (row.companyAmounts[company.companyId] ?? 0),
          valueFormatter: (value: number | null) =>
            value === null ? '' : formatCashAmount(value),
        }),
      ),
      {
        field: 'totalPaise',
        headerName: 'Consolidated total',
        type: 'number',
        flex: 1,
        minWidth: 175,
        align: 'right',
        headerAlign: 'right',
        sortable: false,
        valueGetter: (_value, row) => row.totalPaise,
        valueFormatter: (value: number | null) =>
          value === null ? '' : formatCashAmount(value),
      },
    ],
    [report.companies],
  );

  const companySummaryColumns = useMemo<GridColDef<ConsolidatedCashFlowCompanySummary>[]>(
    () => [
      {
        field: 'legalName',
        headerName: 'Company',
        flex: 1.5,
        minWidth: 220,
        renderCell: ({ row }) => (
          <Box sx={{ py: 0.5 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {row.legalName}
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block">
              {row.companyCode}
            </Typography>
          </Box>
        ),
      },
      {
        field: 'operatingCashFlowPaise',
        headerName: 'Operating',
        type: 'number',
        flex: 1,
        minWidth: 140,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatCashAmount(value ?? 0),
      },
      {
        field: 'investingCashFlowPaise',
        headerName: 'Investing',
        type: 'number',
        flex: 1,
        minWidth: 140,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatCashAmount(value ?? 0),
      },
      {
        field: 'financingCashFlowPaise',
        headerName: 'Financing',
        type: 'number',
        flex: 1,
        minWidth: 140,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatCashAmount(value ?? 0),
      },
      {
        field: 'netCashMovementPaise',
        headerName: 'Net movement',
        type: 'number',
        flex: 1,
        minWidth: 145,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatCashAmount(value ?? 0),
      },
      {
        field: 'openingCashAndBankPaise',
        headerName: 'Opening cash',
        type: 'number',
        flex: 1,
        minWidth: 145,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatCashAmount(value ?? 0),
      },
      {
        field: 'closingCashAndBankPaise',
        headerName: 'Closing cash',
        type: 'number',
        flex: 1,
        minWidth: 145,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatCashAmount(value ?? 0),
      },
      {
        field: 'reconciled',
        headerName: 'Status',
        width: 120,
        renderCell: ({ row }) => (
          <Chip
            size="small"
            color={row.reconciled ? 'success' : 'error'}
            label={row.reconciled ? 'Reconciled' : 'Mismatch'}
          />
        ),
      },
      {
        field: 'drilldown',
        headerName: 'Drill-down',
        width: 140,
        sortable: false,
        filterable: false,
        align: 'right',
        headerAlign: 'right',
        renderCell: ({ row }) => (
          <Link
            component={RouterLink}
            to={`/c/${row.companyId}/cash-flow?from=${report.fromDate}&to=${report.toDate}`}
            onClick={(event) => event.stopPropagation()}
            underline="hover"
            variant="body2"
          >
            View statement
          </Link>
        ),
      },
    ],
    [report.fromDate, report.toDate],
  );

  return (
    <Container component="main" maxWidth="xl" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/home')} sx={{ mb: 1 }}>
            Back to home
          </Button>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { md: 'center' } }}
          >
            <Box>
              <Typography variant="overline" color="secondary" display="block">
                Group report
              </Typography>
              <Typography variant="h4" component="h1">
                Consolidated cash flow statement
              </Typography>
              <PageHelpLine />
              <Typography color="text.secondary">
                Indirect-method operating, investing, and financing cash flows across selected
                companies, reconciled to opening and closing cash &amp; bank balances.
              </Typography>
            </Box>
            <Button
              variant="outlined"
              startIcon={<AccountBalanceWalletIcon />}
              onClick={() => navigate(cashPositionUrl)}
            >
              Group cash position
            </Button>
          </Stack>
        </Box>

        {unsyncedMessage && (
          <Alert severity="info" role="alert" aria-label="Unsynced report entries">
            {unsyncedMessage}
          </Alert>
        )}

        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Stack spacing={2}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={2}
              sx={{ alignItems: { sm: 'center' } }}
            >
              <Autocomplete
                multiple
                disableCloseOnSelect
                limitTags={3}
                size="small"
                options={report.companiesList}
                value={selectedCompanies}
                onChange={handleCompaniesChange}
                getOptionLabel={(option) => `${option.code} — ${option.legalName}`}
                isOptionEqualToValue={(option, value) => option.id === value.id}
                renderOption={(props, option, { selected }) => {
                  const { key, ...optionProps } = props;
                  return (
                    <li key={key} {...optionProps}>
                      <Checkbox checked={selected} size="small" sx={{ mr: 1 }} />
                      {`${option.code} — ${option.legalName}`}
                    </li>
                  );
                }}
                renderInput={(params) => (
                  <TextField {...params} label="Companies" placeholder="Select companies" />
                )}
                sx={{ flexGrow: 1, minWidth: { sm: 340 } }}
              />
              {isFiltered && (
                <Button variant="text" onClick={handleResetCompanies}>
                  All active companies
                </Button>
              )}
            </Stack>

            <Stack
              direction={{ xs: 'column', lg: 'row' }}
              spacing={2}
              sx={{ alignItems: { lg: 'center' }, justifyContent: 'space-between' }}
            >
              <Box
                component="form"
                onSubmit={handleApplyDates}
                noValidate
                sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}
              >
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
          </Stack>
        </Paper>

        {formError && <Alert severity="error">{formError}</Alert>}
        {report.warnings.map((warning) => (
          <Alert key={warning} severity="warning">
            {warning}
          </Alert>
        ))}

        {report.companies.length === 0 && (
          <Alert severity="info">
            {report.companiesList.length === 0
              ? 'No active companies exist yet.'
              : 'Select at least one company to view consolidated cash flow.'}
          </Alert>
        )}

        <CashFlowKpiStrip
          operatingPaise={report.operatingTotals.totalPaise}
          investingPaise={report.investingTotals.totalPaise}
          financingPaise={report.financingTotals.totalPaise}
          netMovementPaise={report.netCashMovementTotals.totalPaise}
          openingPaise={report.openingCashTotals.totalPaise}
          closingPaise={report.closingCashTotals.totalPaise}
        />

        {report.companies.length > 0 && (
          <Fragment>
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
                    Consolidated indirect method statement
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Company columns and consolidated group total across Operating, Investing, and
                    Financing activities.
                  </Typography>
                </Box>
                <CashMovementCheckChip
                  reconciled={report.reconciled}
                  ariaLabel="Consolidated cash movement check"
                />
              </Stack>
              <DataGrid
                aria-label="Consolidated cash flow statement"
                rows={statementRows}
                columns={statementColumns}
                autoHeight={isCompact}
                disableVirtualization={isCompact}
                disableColumnMenu
                disableRowSelectionOnClick
                hideFooter={isCompact}
                getRowHeight={() => 'auto'}
                getRowClassName={({ row }) => `cf-row-${row.rowType}`}
                sx={{
                  border: 0,
                  height: isCompact ? undefined : 560,
                  '& .MuiDataGrid-cell': {
                    display: 'flex',
                    alignItems: 'center',
                    ...numSx,
                  },
                  '& .cf-row-section': {
                    bgcolor: 'action.hover',
                  },
                  '& .cf-row-subtotal': {
                    fontWeight: 700,
                  },
                  '& .cf-row-summary': {
                    bgcolor: 'action.selected',
                    fontWeight: 700,
                  },
                }}
              />
            </Paper>

            <Paper variant="outlined">
              <Box sx={{ px: 2.5, pt: 2.5, pb: 1.5 }}>
                <Typography variant="h6" component="h2">
                  By company
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Summary cash flow reconciliation and drill-down into each company&apos;s cash
                  flow statement.
                </Typography>
              </Box>
              <DataGrid
                aria-label="Cash flow by company"
                rows={report.companies}
                getRowId={(row) => row.companyId}
                columns={companySummaryColumns}
                autoHeight={report.companies.length <= 15}
                disableVirtualization={report.companies.length <= 15}
                disableRowSelectionOnClick
                hideFooter={report.companies.length <= 25}
                pageSizeOptions={[25, 50]}
                initialState={{ pagination: { paginationModel: { pageSize: 25, page: 0 } } }}
                getRowHeight={() => 'auto'}
                sx={{
                  border: 0,
                  height: report.companies.length <= 15 ? undefined : 460,
                  '& .MuiDataGrid-cell': {
                    display: 'flex',
                    alignItems: 'center',
                    ...numSx,
                  },
                }}
              />
            </Paper>
          </Fragment>
        )}
      </Stack>
    </Container>
  );
}
