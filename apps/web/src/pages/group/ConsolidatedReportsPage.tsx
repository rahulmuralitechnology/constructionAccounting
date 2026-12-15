import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLoaderData, useLocation, useNavigate, useRevalidator } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import RefreshIcon from '@mui/icons-material/Refresh';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatIsoDate,
  formatPaise,
  intercompanyTypeLabel,
  natureLabel,
  type ConsolidatedReportLineRow,
  type ConsolidatedReportResponse,
  type ConsolidatedReportTotals,
  type GroupCompanySummary,
  type IntercompanyContributorLedger,
  type IntercompanyReciprocalCheck,
  type IntercompanyTransactionMismatchRow,
  type UnmappedGroupLedger,
} from '@ledgerworks/domain';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface ConsolidatedReportsPageData {
  report: ConsolidatedReportResponse | null;
  companies: GroupCompanySummary[];
  selectedCompanyIds: string[];
  includeInactive: boolean;
  fromDate: string | null;
  toDate: string | null;
  asAtDate: string | null;
  blocked: {
    message: string;
    unmappedLedgers: UnmappedGroupLedger[];
  } | null;
  errorMessage: string | null;
}

type ReportTab = 'pnl' | 'balance-sheet' | 'mismatches';

const formatSigned = (paise: number) => formatPaise(paise === 0 ? 0 : paise);
const formatDisplayDate = (iso: string) => dayjs(iso).format('DD/MM/YYYY');
const numSx = { fontVariantNumeric: 'tabular-nums' } as const;

function KpiCard({
  label,
  value,
  hint,
  highlight,
}: {
  label: string;
  value: string;
  hint: string;
  highlight?: boolean;
}) {
  return (
    <Paper variant="outlined" sx={{ p: 2.5, height: '100%' }}>
      <Stack spacing={0.5}>
        <Typography variant="body2" color="text.secondary">
          {label}
        </Typography>
        <Typography
          variant="h5"
          component="p"
          aria-label={label}
          sx={
            highlight
              ? { fontWeight: 700, color: 'primary.main', ...numSx }
              : { fontWeight: 600, ...numSx }
          }
        >
          {value}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {hint}
        </Typography>
      </Stack>
    </Paper>
  );
}

function buildColumns(companies: readonly GroupCompanySummary[]): GridColDef<ConsolidatedReportLineRow>[] {
  return [
    {
      field: 'name',
      headerName: 'Report line',
      flex: 1.7,
      minWidth: 250,
      renderCell: ({ row }) => (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', width: '100%' }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" noWrap>
              {row.name}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap display="block">
              {row.code}
            </Typography>
          </Box>
          {row.isIntercompany && (
            <Chip size="small" label="IC" color="info" variant="outlined" />
          )}
        </Stack>
      ),
    },
    ...companies.map(
      (company): GridColDef<ConsolidatedReportLineRow> => ({
        field: `company_${company.id}`,
        headerName: `${company.code} · ${company.legalName}`,
        type: 'number',
        flex: 1,
        minWidth: 165,
        align: 'right',
        headerAlign: 'right',
        valueGetter: (_value, row) => row.companyAmounts[company.id] ?? 0,
        valueFormatter: (value: number) => formatSigned(value ?? 0),
      }),
    ),
    {
      field: 'eliminationPaise',
      headerName: 'Eliminations',
      type: 'number',
      flex: 0.95,
      minWidth: 150,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ value }) => {
        const amount = Number(value ?? 0);
        return (
          <Typography
            variant="body2"
            sx={{
              ...numSx,
              fontWeight: amount !== 0 ? 600 : 400,
              color: amount !== 0 ? 'warning.dark' : 'text.secondary',
            }}
          >
            {formatSigned(amount)}
          </Typography>
        );
      },
    },
    {
      field: 'groupTotalPaise',
      headerName: 'Group total',
      type: 'number',
      flex: 1,
      minWidth: 165,
      align: 'right',
      headerAlign: 'right',
      renderCell: ({ value }) => (
        <Typography variant="body2" sx={{ ...numSx, fontWeight: 600 }}>
          {formatSigned(Number(value ?? 0))}
        </Typography>
      ),
    },
  ];
}

function StatementSection({
  title,
  ariaLabel,
  emptyLabel,
  rows,
  columns,
}: {
  title: string;
  ariaLabel: string;
  emptyLabel: string;
  rows: ConsolidatedReportLineRow[];
  columns: GridColDef<ConsolidatedReportLineRow>[];
}) {
  return (
    <Paper variant="outlined">
      <Typography variant="h6" component="h2" sx={{ px: 2, pt: 2, pb: 1 }}>
        {title}
      </Typography>
      <DataGrid
        aria-label={ariaLabel}
        rows={rows}
        columns={columns}
        autoHeight
        rowHeight={56}
        disableVirtualization
        disableRowSelectionOnClick
        hideFooter={rows.length <= 100}
        localeText={{ noRowsLabel: emptyLabel }}
        sx={{
          border: 0,
          '& .MuiDataGrid-cell': {
            display: 'flex',
            alignItems: 'center',
          },
        }}
      />
    </Paper>
  );
}

function TotalsSummaryTable({
  title,
  ariaLabel,
  companies,
  rows,
  statusChip,
}: {
  title: string;
  ariaLabel: string;
  companies: readonly GroupCompanySummary[];
  rows: {
    label: string;
    totals: ConsolidatedReportTotals;
    bold?: boolean;
    highlightNet?: boolean;
    cellAriaLabel?: string;
  }[];
  statusChip?: React.ReactNode;
}) {
  return (
    <Paper variant="outlined">
      <Stack
        direction="row"
        sx={{ px: 2, pt: 2, pb: 1, justifyContent: 'space-between', alignItems: 'center', gap: 1 }}
      >
        <Typography variant="h6" component="h2">
          {title}
        </Typography>
        {statusChip}
      </Stack>
      <TableContainer>
        <Table aria-label={ariaLabel} size="small">
          <TableHead>
            <TableRow>
              <TableCell>Summary line</TableCell>
              {companies.map((company) => (
                <TableCell key={company.id} align="right">
                  {`${company.code} · ${company.legalName}`}
                </TableCell>
              ))}
              <TableCell align="right">Eliminations</TableCell>
              <TableCell align="right">Group total</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((line) => {
              const rowWeight = line.bold ? 700 : 400;
              const netColor = line.highlightNet
                ? line.totals.groupTotalPaise < 0
                  ? 'error.main'
                  : 'success.main'
                : undefined;
              return (
                <TableRow key={line.label}>
                  <TableCell component="th" scope="row" sx={{ fontWeight: rowWeight }}>
                    {line.label}
                  </TableCell>
                  {companies.map((company) => (
                    <TableCell
                      key={company.id}
                      align="right"
                      sx={{ ...numSx, fontWeight: rowWeight }}
                    >
                      {formatSigned(line.totals.companyAmounts[company.id] ?? 0)}
                    </TableCell>
                  ))}
                  <TableCell
                    align="right"
                    sx={{
                      ...numSx,
                      fontWeight: rowWeight,
                      color: line.totals.eliminationPaise !== 0 ? 'warning.dark' : 'text.secondary',
                    }}
                  >
                    {formatSigned(line.totals.eliminationPaise)}
                  </TableCell>
                  <TableCell
                    align="right"
                    aria-label={line.cellAriaLabel}
                    sx={{
                      ...numSx,
                      fontWeight: 700,
                      color: netColor,
                    }}
                  >
                    {formatSigned(line.totals.groupTotalPaise)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
    </Paper>
  );
}

function ContributorTable({
  title,
  ariaLabel,
  leftTitle,
  rightTitle,
  leftRows,
  rightRows,
}: {
  title: string;
  ariaLabel: string;
  leftTitle: string;
  rightTitle: string;
  leftRows: readonly IntercompanyContributorLedger[];
  rightRows: readonly IntercompanyContributorLedger[];
}) {
  const combined = [
    ...leftRows.map((item) => ({ ...item, side: leftTitle })),
    ...rightRows.map((item) => ({ ...item, side: rightTitle })),
  ];
  return (
    <Paper variant="outlined">
      <Typography variant="subtitle1" component="h3" sx={{ px: 2, pt: 2, pb: 1, fontWeight: 600 }}>
        {title}
      </Typography>
      <TableContainer>
        <Table aria-label={ariaLabel} size="small">
          <TableHead>
            <TableRow>
              <TableCell>Side</TableCell>
              <TableCell>Company</TableCell>
              <TableCell>Ledger</TableCell>
              <TableCell>Group line</TableCell>
              <TableCell align="right">Amount</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {combined.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} sx={{ color: 'text.secondary' }}>
                  No ledgers mapped to inter-company lines in this section.
                </TableCell>
              </TableRow>
            ) : (
              combined.map((item) => (
                <TableRow key={`${item.companyId}:${item.ledgerId}:${item.side}`}>
                  <TableCell>{item.side}</TableCell>
                  <TableCell>{`${item.companyCode} · ${item.companyName}`}</TableCell>
                  <TableCell>{item.ledgerName}</TableCell>
                  <TableCell>{`${item.groupLineCode} · ${item.groupLineName}`}</TableCell>
                  <TableCell align="right" sx={numSx}>
                    {formatSigned(item.amountPaise)}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Paper>
  );
}

export function ConsolidatedReportsPage() {
  const loaderData = useLoaderData() as ConsolidatedReportsPageData;
  const navigate = useNavigate();
  const location = useLocation();
  const revalidator = useRevalidator();

  const [tab, setTab] = useState<ReportTab>('pnl');
  const [selectedIds, setSelectedIds] = useState<string[]>(loaderData.selectedCompanyIds);
  const [fromPicker, setFromPicker] = useState<Dayjs | null>(
    loaderData.fromDate ? dayjs(loaderData.fromDate) : null,
  );
  const [toPicker, setToPicker] = useState<Dayjs | null>(
    loaderData.toDate ? dayjs(loaderData.toDate) : null,
  );
  const [asAtPicker, setAsAtPicker] = useState<Dayjs | null>(
    loaderData.asAtDate ? dayjs(loaderData.asAtDate) : null,
  );
  const [includeInactive, setIncludeInactive] = useState<boolean>(loaderData.includeInactive);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedIds(loaderData.selectedCompanyIds);
    setFromPicker(loaderData.fromDate ? dayjs(loaderData.fromDate) : null);
    setToPicker(loaderData.toDate ? dayjs(loaderData.toDate) : null);
    setAsAtPicker(loaderData.asAtDate ? dayjs(loaderData.asAtDate) : null);
    setIncludeInactive(loaderData.includeInactive);
    setFormError(null);
  }, [
    loaderData.fromDate,
    loaderData.toDate,
    loaderData.asAtDate,
    loaderData.includeInactive,
    loaderData.selectedCompanyIds,
  ]);

  const selectedCompanies = useMemo(
    () => loaderData.companies.filter((company) => selectedIds.includes(company.id)),
    [loaderData.companies, selectedIds],
  );

  function buildTargetUrl(overrides?: {
    companyIds?: readonly string[] | null;
    includeInactive?: boolean;
    from?: string | null;
    to?: string | null;
    asAt?: string | null;
  }) {
    const params = new URLSearchParams();
    const ids = overrides?.companyIds !== undefined ? overrides.companyIds : selectedIds;
    const allActive =
      !includeInactive &&
      loaderData.companies.length > 0 &&
      ids !== null &&
      ids.length === loaderData.companies.filter((c) => c.status === 'active').length &&
      loaderData.companies.filter((c) => c.status === 'active').every((c) => ids.includes(c.id));

    if (ids !== null && !allActive) {
      params.set('companyIds', ids.join(','));
    }

    const nextInactive = overrides?.includeInactive ?? includeInactive;
    if (nextInactive) {
      params.set('includeInactive', 'true');
    }

    const nextFrom =
      overrides?.from !== undefined
        ? overrides.from
        : fromPicker?.isValid()
          ? fromPicker.format('YYYY-MM-DD')
          : loaderData.fromDate;
    const nextTo =
      overrides?.to !== undefined
        ? overrides.to
        : toPicker?.isValid()
          ? toPicker.format('YYYY-MM-DD')
          : loaderData.toDate;
    const nextAsAt =
      overrides?.asAt !== undefined
        ? overrides.asAt
        : asAtPicker?.isValid()
          ? asAtPicker.format('YYYY-MM-DD')
          : loaderData.asAtDate;

    if (nextFrom) params.set('from', nextFrom);
    if (nextTo) params.set('to', nextTo);
    if (nextAsAt) params.set('asAt', nextAsAt);

    const qs = params.toString();
    return qs ? `/group/consolidation?${qs}` : '/group/consolidation';
  }

  function go(url: string) {
    const current = `${location.pathname}${location.search}`;
    if (url === current) {
      void revalidator.revalidate();
    } else {
      navigate(url);
    }
  }

  function handleCompaniesChange(_event: unknown, nextSelected: GroupCompanySummary[]) {
    const nextIds = nextSelected.map((company) => company.id);
    setSelectedIds(nextIds);
    go(buildTargetUrl({ companyIds: nextIds }));
  }

  function handleIncludeInactiveChange(_event: unknown, checked: boolean) {
    setIncludeInactive(checked);
    go(buildTargetUrl({ companyIds: null, includeInactive: checked }));
  }

  function handleApplyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fromIso = fromPicker?.isValid() ? fromPicker.format('YYYY-MM-DD') : null;
    const toIso = toPicker?.isValid() ? toPicker.format('YYYY-MM-DD') : null;
    const asAtIso = asAtPicker?.isValid() ? asAtPicker.format('YYYY-MM-DD') : null;

    if ((fromPicker && !fromIso) || (toPicker && !toIso) || (asAtPicker && !asAtIso)) {
      setFormError('Enter valid dates in DD/MM/YYYY format.');
      return;
    }
    if (fromIso && toIso && fromIso > toIso) {
      setFormError('From date must be on or before To date.');
      return;
    }
    setFormError(null);
    go(buildTargetUrl({ from: fromIso, to: toIso, asAt: asAtIso }));
  }

  function openAccountMapping() {
    const params = new URLSearchParams();
    if (selectedIds.length > 0) {
      params.set('companyIds', selectedIds.join(','));
    }
    const qs = params.toString();
    navigate(qs ? `/group/account-mapping?${qs}` : '/group/account-mapping');
  }

  const report = loaderData.report;
  const columns = useMemo(
    () => (report ? buildColumns(report.header.companies) : []),
    [report],
  );

  const txCheckColumns = useMemo<GridColDef<IntercompanyTransactionMismatchRow>[]>(
    () => [
      { field: 'documentNumber', headerName: 'Document #', width: 130 },
      {
        field: 'txnDate',
        headerName: 'Date',
        width: 120,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      {
        field: 'txnType',
        headerName: 'Type',
        width: 135,
        valueFormatter: (value: IntercompanyTransactionMismatchRow['txnType']) =>
          intercompanyTypeLabel(value),
      },
      {
        field: 'sourceCompanyCode',
        headerName: 'Company A (Source)',
        flex: 1,
        minWidth: 165,
        valueGetter: (_value, row) => `${row.sourceCompanyCode} · ${row.sourceCompanyName}`,
      },
      {
        field: 'sourcePostedAmountPaise',
        headerName: 'Source amount',
        type: 'number',
        width: 150,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatSigned(value ?? 0),
      },
      {
        field: 'targetCompanyCode',
        headerName: 'Company B (Target)',
        flex: 1,
        minWidth: 165,
        valueGetter: (_value, row) => `${row.targetCompanyCode} · ${row.targetCompanyName}`,
      },
      {
        field: 'targetPostedAmountPaise',
        headerName: 'Target amount',
        type: 'number',
        width: 150,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatSigned(value ?? 0),
      },
      {
        field: 'discrepancyPaise',
        headerName: 'Discrepancy',
        type: 'number',
        width: 145,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatSigned(value ?? 0),
      },
      {
        field: 'status',
        headerName: 'Status',
        width: 120,
        renderCell: ({ row }) => (
          <Chip
            size="small"
            color={row.status === 'matched' ? 'success' : 'error'}
            label={row.status === 'matched' ? 'Matched' : 'Mismatch'}
          />
        ),
      },
      { field: 'reason', headerName: 'Details', flex: 1.4, minWidth: 220 },
    ],
    [],
  );

  const reciprocalRows: IntercompanyReciprocalCheck[] = report
    ? [report.mismatches.pnlCheck, report.mismatches.balanceSheetCheck]
    : [];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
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
                Consolidated financial reports
              </Typography>
              <PageHelpLine />
              <Typography color="text.secondary">
                Line-by-line Profit &amp; Loss and Balance Sheet across selected companies with
                automatic inter-company eliminations and mismatch diagnostics.
              </Typography>
            </Box>
            <Button
              variant="outlined"
              startIcon={<AccountTreeIcon />}
              onClick={openAccountMapping}
            >
              Group account mapping
            </Button>
          </Stack>
        </Box>

        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Box component="form" onSubmit={handleApplyFilters} noValidate>
            <Stack spacing={2}>
              <Stack
                direction={{ xs: 'column', md: 'row' }}
                spacing={2}
                sx={{ alignItems: { md: 'center' } }}
              >
                <Autocomplete
                  multiple
                  disableCloseOnSelect
                  limitTags={3}
                  size="small"
                  options={loaderData.companies}
                  value={selectedCompanies}
                  onChange={handleCompaniesChange}
                  getOptionLabel={(option) => `${option.code} · ${option.legalName}`}
                  isOptionEqualToValue={(option, value) => option.id === value.id}
                  renderOption={(props, option, { selected }) => {
                    const { key, ...optionProps } = props;
                    return (
                      <li key={key} {...optionProps}>
                        <Checkbox checked={selected} size="small" sx={{ mr: 1 }} />
                        {`${option.code} · ${option.legalName}`}
                      </li>
                    );
                  }}
                  renderInput={(params) => (
                    <TextField {...params} label="Companies" placeholder="Select companies" />
                  )}
                  sx={{ flexGrow: 1, minWidth: { md: 320 } }}
                />

                <FormControlLabel
                  control={
                    <Switch checked={includeInactive} onChange={handleIncludeInactiveChange} />
                  }
                  label="Include inactive"
                />
              </Stack>

              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={2}
                useFlexGap
                sx={{ alignItems: { sm: 'center' }, flexWrap: 'wrap' }}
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
                <DatePicker
                  label="As-at date"
                  value={asAtPicker}
                  onChange={setAsAtPicker}
                  format="DD/MM/YYYY"
                  slotProps={{ textField: { size: 'small', required: true } }}
                />
                <Button
                  type="submit"
                  variant="contained"
                  startIcon={<RefreshIcon />}
                  disabled={selectedIds.length === 0}
                >
                  Refresh
                </Button>
              </Stack>
            </Stack>
          </Box>
        </Paper>

        {(formError || loaderData.errorMessage) && (
          <Alert severity="error">{formError ?? loaderData.errorMessage}</Alert>
        )}

        {loaderData.selectedCompanyIds.length === 0 && !loaderData.blocked && (
          <Alert severity="info">
            Select at least one company to run consolidated financial reports.
          </Alert>
        )}

        {loaderData.blocked && (
          <Alert
            severity="error"
            aria-label="Consolidation blocked"
            action={
              <Button color="inherit" variant="outlined" size="small" onClick={openAccountMapping}>
                Fix in Group account mapping
              </Button>
            }
          >
            <AlertTitle>
              Consolidated reports are blocked until all unmapped ledgers are mapped
            </AlertTitle>
            <Typography variant="body2" sx={{ mb: 1 }}>
              {loaderData.blocked.message}
            </Typography>
            <List dense aria-label="Unmapped ledgers" sx={{ py: 0 }}>
              {loaderData.blocked.unmappedLedgers.map((item) => (
                <ListItem key={`${item.companyId}:${item.ledgerId}`} disableGutters>
                  <ListItemText
                    primary={`${item.companyCode} · ${item.companyName} · ${item.ledgerName}`}
                    secondary={`${natureLabel(item.nature)}${item.groupName ? ` · ${item.groupName}` : ''}`}
                  />
                </ListItem>
              ))}
            </List>
          </Alert>
        )}

        {report && (
          <>
            <Paper variant="outlined" sx={{ p: 2.5 }} aria-label="Report header">
              <Stack
                direction={{ xs: 'column', md: 'row' }}
                spacing={2}
                sx={{ justifyContent: 'space-between', alignItems: { md: 'center' } }}
              >
                <Stack spacing={0.75}>
                  <Typography variant="body2" color="text.secondary">
                    <strong>Companies:</strong>{' '}
                    {report.header.companies
                      .map((company) => `${company.code} · ${company.legalName}`)
                      .join(', ')}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" aria-label="Reporting period">
                    <strong>Period:</strong>{' '}
                    {`From ${formatDisplayDate(report.header.fromDate)} to ${formatDisplayDate(report.header.toDate)} · Balance sheet as at ${formatDisplayDate(report.header.asAtDate)}`}
                  </Typography>
                </Stack>
                <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                  <Chip
                    size="small"
                    color={report.balanceSheet.balanced ? 'success' : 'error'}
                    label={
                      report.balanceSheet.balanced
                        ? 'Balance sheet balanced'
                        : 'Balance sheet out of balance'
                    }
                  />
                  <Chip
                    size="small"
                    color={report.mismatches.hasMismatch ? 'warning' : 'success'}
                    label={
                      report.mismatches.hasMismatch
                        ? `${report.mismatches.mismatchCount} inter-company ${
                            report.mismatches.mismatchCount === 1 ? 'mismatch' : 'mismatches'
                          }`
                        : 'Inter-company matched'
                    }
                  />
                </Stack>
              </Stack>
            </Paper>

            {report.mismatches.hasMismatch && (
              <Alert
                severity="warning"
                aria-label="Inter-company mismatch warning"
                action={
                  <Button color="inherit" size="small" onClick={() => setTab('mismatches')}>
                    View mismatch report
                  </Button>
                }
              >
                <AlertTitle>Inter-company disagreement detected</AlertTitle>
                {`${report.mismatches.mismatchCount} inter-company ${
                  report.mismatches.mismatchCount === 1 ? 'check flags' : 'checks flag'
                } a disagreement between selected companies. Review the Inter-company Mismatch Report tab for details.`}
              </Alert>
            )}

            <Grid container spacing={2.5}>
              <Grid size={{ xs: 12, md: 4 }}>
                <KpiCard
                  label="Consolidated revenue"
                  value={formatSigned(report.pnl.totalIncome.groupTotalPaise)}
                  hint={`Combined ${formatSigned(report.pnl.totalIncome.combinedPaise)} · Eliminations ${formatSigned(report.pnl.totalIncome.eliminationPaise)}`}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <KpiCard
                  label="Consolidated net profit"
                  value={formatSigned(report.pnl.netProfit.groupTotalPaise)}
                  hint={`${report.header.companies.length} ${
                    report.header.companies.length === 1 ? 'company' : 'companies'
                  } · Posted vouchers only`}
                  highlight
                />
              </Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <KpiCard
                  label="Consolidated total assets"
                  value={formatSigned(report.balanceSheet.totalAssets.groupTotalPaise)}
                  hint={`Eliminations ${formatSigned(report.balanceSheet.totalAssets.eliminationPaise)} · ${
                    report.balanceSheet.balanced ? 'Balanced' : 'Unbalanced'
                  }`}
                />
              </Grid>
            </Grid>

            <Paper variant="outlined">
              <Tabs
                value={tab}
                onChange={(_event, next: ReportTab) => setTab(next)}
                aria-label="Consolidated report sections"
                sx={{ borderBottom: 1, borderColor: 'divider', px: 1 }}
                variant="scrollable"
                scrollButtons="auto"
                allowScrollButtonsMobile
              >
                <Tab value="pnl" label="Consolidated P&L" />
                <Tab value="balance-sheet" label="Consolidated Balance Sheet" />
                <Tab
                  value="mismatches"
                  label={
                    report.mismatches.hasMismatch
                      ? `Inter-company Mismatch Report (${report.mismatches.mismatchCount})`
                      : 'Inter-company Mismatch Report'
                  }
                />
              </Tabs>
            </Paper>

            {tab === 'pnl' && (
              <Stack spacing={3}>
                <StatementSection
                  title="Income"
                  ariaLabel="Consolidated income"
                  emptyLabel="No income recorded in this period."
                  rows={report.pnl.incomeRows}
                  columns={columns}
                />
                <StatementSection
                  title="Expenses"
                  ariaLabel="Consolidated expenses"
                  emptyLabel="No expenses recorded in this period."
                  rows={report.pnl.expenseRows}
                  columns={columns}
                />
                <TotalsSummaryTable
                  title="Consolidated P&L summary"
                  ariaLabel="Consolidated P&L summary"
                  companies={report.header.companies}
                  rows={[
                    { label: 'Total income', totals: report.pnl.totalIncome },
                    { label: 'Total expenses', totals: report.pnl.totalExpenses },
                    {
                      label:
                        report.pnl.netProfit.groupTotalPaise < 0
                          ? 'Net loss'
                          : 'Net profit',
                      totals: report.pnl.netProfit,
                      bold: true,
                      highlightNet: true,
                      cellAriaLabel: 'Consolidated net result',
                    },
                  ]}
                />
              </Stack>
            )}

            {tab === 'balance-sheet' && (
              <Stack spacing={3}>
                <StatementSection
                  title="Assets"
                  ariaLabel="Consolidated assets"
                  emptyLabel="No assets recorded as at this date."
                  rows={report.balanceSheet.assetRows}
                  columns={columns}
                />
                <StatementSection
                  title="Liabilities"
                  ariaLabel="Consolidated liabilities"
                  emptyLabel="No liabilities recorded as at this date."
                  rows={report.balanceSheet.liabilityRows}
                  columns={columns}
                />
                <StatementSection
                  title="Equity"
                  ariaLabel="Consolidated equity"
                  emptyLabel="No equity recorded as at this date."
                  rows={report.balanceSheet.equityRows}
                  columns={columns}
                />
                <TotalsSummaryTable
                  title="Consolidated balance sheet totals"
                  ariaLabel="Consolidated balance sheet totals"
                  companies={report.header.companies}
                  statusChip={
                    <Chip
                      role="status"
                      aria-label="Consolidated balance check"
                      color={report.balanceSheet.balanced ? 'success' : 'error'}
                      label={
                        report.balanceSheet.balanced
                          ? 'Assets equal liabilities and equity'
                          : 'Assets and liabilities plus equity differ'
                      }
                    />
                  }
                  rows={[
                    { label: 'Total assets', totals: report.balanceSheet.totalAssets, bold: true },
                    { label: 'Total liabilities', totals: report.balanceSheet.totalLiabilities },
                    { label: 'Total equity', totals: report.balanceSheet.totalEquity },
                    {
                      label: 'Liabilities and equity',
                      totals: report.balanceSheet.liabilitiesAndEquity,
                      bold: true,
                      cellAriaLabel: 'Consolidated liabilities and equity',
                    },
                  ]}
                />
              </Stack>
            )}

            {tab === 'mismatches' && (
              <Stack spacing={3}>
                <Alert
                  severity={report.mismatches.hasMismatch ? 'warning' : 'success'}
                  aria-label="Mismatch summary"
                >
                  {report.mismatches.hasMismatch
                    ? `${report.mismatches.mismatchCount} inter-company ${
                        report.mismatches.mismatchCount === 1 ? 'discrepancy' : 'discrepancies'
                      } detected across the selected companies.`
                    : 'All inter-company reciprocal balances and linked transaction pairs match across the selected companies.'}
                </Alert>

                <Paper variant="outlined">
                  <Typography variant="h6" component="h2" sx={{ px: 2, pt: 2, pb: 1 }}>
                    Reciprocal balance checks
                  </Typography>
                  <TableContainer>
                    <Table aria-label="Inter-company reciprocal checks" size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Check</TableCell>
                          <TableCell>Left side</TableCell>
                          <TableCell align="right">Left total</TableCell>
                          <TableCell>Right side</TableCell>
                          <TableCell align="right">Right total</TableCell>
                          <TableCell align="right">Eliminated</TableCell>
                          <TableCell align="right">Discrepancy</TableCell>
                          <TableCell>Status</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {reciprocalRows.map((check) => (
                          <TableRow key={check.kind}>
                            <TableCell sx={{ fontWeight: 600 }}>{check.title}</TableCell>
                            <TableCell>{check.leftLabel}</TableCell>
                            <TableCell align="right" sx={numSx}>
                              {formatSigned(check.leftTotalPaise)}
                            </TableCell>
                            <TableCell>{check.rightLabel}</TableCell>
                            <TableCell align="right" sx={numSx}>
                              {formatSigned(check.rightTotalPaise)}
                            </TableCell>
                            <TableCell align="right" sx={numSx}>
                              {formatSigned(check.eliminatedPaise)}
                            </TableCell>
                            <TableCell
                              align="right"
                              sx={{
                                ...numSx,
                                fontWeight: 600,
                                color: check.discrepancyPaise !== 0 ? 'error.main' : 'text.primary',
                              }}
                            >
                              {formatSigned(check.discrepancyPaise)}
                            </TableCell>
                            <TableCell>
                              <Chip
                                size="small"
                                color={check.status === 'matched' ? 'success' : 'error'}
                                label={check.status === 'matched' ? 'Matched' : 'Mismatch'}
                              />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </Paper>

                <Grid container spacing={2.5}>
                  <Grid size={{ xs: 12, lg: 6 }}>
                    <ContributorTable
                      title="P&L inter-company contributor ledgers"
                      ariaLabel="P&L inter-company contributors"
                      leftTitle="IC Income"
                      rightTitle="IC Expense"
                      leftRows={report.mismatches.pnlCheck.leftContributors}
                      rightRows={report.mismatches.pnlCheck.rightContributors}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, lg: 6 }}>
                    <ContributorTable
                      title="Balance sheet inter-company contributor ledgers"
                      ariaLabel="Balance sheet inter-company contributors"
                      leftTitle="Due from (Asset)"
                      rightTitle="Due to (Liability)"
                      leftRows={report.mismatches.balanceSheetCheck.leftContributors}
                      rightRows={report.mismatches.balanceSheetCheck.rightContributors}
                    />
                  </Grid>
                </Grid>

                <Paper variant="outlined">
                  <Typography variant="h6" component="h2" sx={{ px: 2, pt: 2, pb: 1 }}>
                    Linked inter-company transaction verification
                  </Typography>
                  <DataGrid
                    aria-label="Linked inter-company transaction checks"
                    rows={report.mismatches.transactionChecks}
                    columns={txCheckColumns}
                    autoHeight
                    disableVirtualization
                    disableRowSelectionOnClick
                    hideFooter={report.mismatches.transactionChecks.length <= 100}
                    localeText={{
                      noRowsLabel: 'No posted inter-company transactions between selected companies up to this date.',
                    }}
                    sx={{ border: 0 }}
                  />
                </Paper>
              </Stack>
            )}
          </>
        )}
      </Stack>
    </Container>
  );
}
