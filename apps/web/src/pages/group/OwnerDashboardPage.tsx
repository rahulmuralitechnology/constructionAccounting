import { useEffect, useMemo, useState, type FormEvent } from 'react';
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
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Checkbox from '@mui/material/Checkbox';
import Chip, { type ChipProps } from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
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
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import RefreshIcon from '@mui/icons-material/Refresh';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatIsoDate,
  formatPaise,
  formatUnsyncedReportMessage,
  intercompanyTypeLabel,
  projectStatusLabel,
  type OwnerDashboardCompanyMetrics,
  type OwnerDashboardCompanyOption,
  type OwnerDashboardProjectSummary,
  type OwnerDashboardResponse,
  type ProjectStatus,
} from '@ledgerworks/domain';
import { useSyncStatus } from '../../layout/AppLayout';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface OwnerDashboardPageData {
  dashboard: OwnerDashboardResponse;
}

interface DashboardProjectRow extends OwnerDashboardProjectSummary {
  id: string;
  companyId: string;
  companyCode: string;
  companyName: string;
}

interface PendingItemRow {
  key: string;
  companyLabel: string;
  typeLabel: string;
  title: string;
  subtitle: string;
  amountPaise: number | null;
  path: string;
}

const numSx = { fontVariantNumeric: 'tabular-nums' } as const;

const PROJECT_STATUS_COLORS: Record<ProjectStatus, ChipProps['color']> = {
  active: 'success',
  on_hold: 'warning',
  completed: 'primary',
  closed: 'default',
};

function KpiCard({
  label,
  value,
  hint,
  tone = 'text.primary',
}: {
  label: string;
  value: string;
  hint: string;
  tone?: string;
}) {
  return (
    <Card variant="outlined" sx={{ height: '100%', overflow: 'hidden' }}>
      <Box
        aria-hidden="true"
        sx={{
          height: 3,
          bgcolor: tone === 'text.primary' ? 'primary.main' : tone,
        }}
      />
      <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
        <Stack spacing={0.5}>
          <Typography variant="overline" color="text.secondary">
            {label}
          </Typography>
          <Typography
            variant="h5"
            component="p"
            aria-label={label}
            sx={{ fontWeight: 700, fontSize: '1.375rem', color: tone, ...numSx }}
          >
            {value}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {hint}
          </Typography>
        </Stack>
      </CardContent>
    </Card>
  );
}

function moneyColumn(
  field: keyof OwnerDashboardCompanyMetrics & string,
  headerName: string,
  minWidth = 140,
): GridColDef<OwnerDashboardCompanyMetrics> {
  return {
    field,
    headerName,
    type: 'number',
    flex: 1,
    minWidth,
    align: 'right',
    headerAlign: 'right',
    valueFormatter: (value: number) => formatPaise(value ?? 0),
  };
}

function formatActionKind(kind: 'approval' | 'variation' | 'milestone'): string {
  if (kind === 'approval') return 'Approval';
  if (kind === 'variation') return 'Variation';
  return 'Milestone claim';
}

export function OwnerDashboardPage() {
  const { dashboard } = useLoaderData() as OwnerDashboardPageData;
  const navigate = useNavigate();
  const location = useLocation();
  const revalidator = useRevalidator();
  const syncStatus = useSyncStatus();

  const [selectedIds, setSelectedIds] = useState<string[]>(dashboard.selectedCompanyIds);
  const [fromPicker, setFromPicker] = useState<Dayjs | null>(dayjs(dashboard.period.fromDate));
  const [toPicker, setToPicker] = useState<Dayjs | null>(dayjs(dashboard.period.toDate));
  const [asAtPicker, setAsAtPicker] = useState<Dayjs | null>(dayjs(dashboard.period.asAtDate));
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedIds(dashboard.selectedCompanyIds);
    setFromPicker(dayjs(dashboard.period.fromDate));
    setToPicker(dayjs(dashboard.period.toDate));
    setAsAtPicker(dayjs(dashboard.period.asAtDate));
    setFormError(null);
  }, [
    dashboard.selectedCompanyIds,
    dashboard.period.fromDate,
    dashboard.period.toDate,
    dashboard.period.asAtDate,
  ]);

  const selectedCompanies = useMemo(
    () => dashboard.companiesList.filter((company) => selectedIds.includes(company.id)),
    [dashboard.companiesList, selectedIds],
  );

  const isFiltered =
    dashboard.companiesList.length > 0 &&
    selectedCompanies.length !== dashboard.companiesList.length;

  function buildTargetUrl(overrides?: {
    companyIds?: readonly string[] | null;
    from?: string;
    to?: string;
    asAt?: string;
  }) {
    const params = new URLSearchParams();
    const nextCompanyIds =
      overrides?.companyIds !== undefined ? overrides.companyIds : isFiltered ? selectedIds : null;

    if (nextCompanyIds !== null) {
      params.set('companyIds', nextCompanyIds.join(','));
    }

    const nextFrom =
      overrides?.from ??
      (fromPicker?.isValid() ? fromPicker.format('YYYY-MM-DD') : dashboard.period.fromDate);
    const nextTo =
      overrides?.to ??
      (toPicker?.isValid() ? toPicker.format('YYYY-MM-DD') : dashboard.period.toDate);
    const nextAsAt =
      overrides?.asAt ??
      (asAtPicker?.isValid() ? asAtPicker.format('YYYY-MM-DD') : dashboard.period.asAtDate);

    params.set('from', nextFrom);
    params.set('to', nextTo);
    params.set('asAt', nextAsAt);
    return `/owner-dashboard?${params.toString()}`;
  }

  function go(url: string) {
    const current = `${location.pathname}${location.search}`;
    if (url === current) {
      void revalidator.revalidate();
    } else {
      navigate(url);
    }
  }

  function handleCompaniesChange(_event: unknown, nextSelected: OwnerDashboardCompanyOption[]) {
    const nextIds = nextSelected.map((company) => company.id);
    setSelectedIds(nextIds);
    const allSelected =
      dashboard.companiesList.length > 0 &&
      nextIds.length === dashboard.companiesList.length &&
      dashboard.companiesList.every((company) => nextIds.includes(company.id));
    go(buildTargetUrl({ companyIds: allSelected ? null : nextIds }));
  }

  function handleResetCompanies() {
    setSelectedIds(dashboard.companiesList.map((company) => company.id));
    go(buildTargetUrl({ companyIds: null }));
  }

  function handleApplyDates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fromIso = fromPicker?.isValid() ? fromPicker.format('YYYY-MM-DD') : null;
    const toIso = toPicker?.isValid() ? toPicker.format('YYYY-MM-DD') : null;
    const asAtIso = asAtPicker?.isValid() ? asAtPicker.format('YYYY-MM-DD') : null;
    if (!fromIso || !toIso || !asAtIso) {
      setFormError('Enter valid dates in DD/MM/YYYY format.');
      return;
    }
    if (fromIso > toIso) {
      setFormError('From date must be on or before To date.');
      return;
    }
    setFormError(null);
    go(buildTargetUrl({ from: fromIso, to: toIso, asAt: asAtIso }));
  }

  const unsyncedCount = useMemo(() => {
    if (!syncStatus?.unsyncedPostedByCompany) return 0;
    let total = 0;
    for (const id of dashboard.selectedCompanyIds) {
      total += syncStatus.unsyncedPostedByCompany[id] ?? 0;
    }
    return total;
  }, [syncStatus, dashboard.selectedCompanyIds]);

  const unsyncedMessage = formatUnsyncedReportMessage(unsyncedCount);

  const companyColumns = useMemo<GridColDef<OwnerDashboardCompanyMetrics>[]>(
    () => [
      {
        field: 'legalName',
        headerName: 'Company',
        flex: 1.5,
        minWidth: 210,
        renderCell: ({ row }) => (
          <Box sx={{ py: 0.75 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {row.legalName}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {row.companyCode}
            </Typography>
          </Box>
        ),
      },
      moneyColumn('cashAndBankPaise', 'Cash & bank'),
      moneyColumn('receivablesPaise', 'Receivables'),
      moneyColumn('payablesPaise', 'Payables'),
      moneyColumn('expensesPaise', 'Expenses'),
      moneyColumn('projectCostsPaise', 'Project costs'),
      moneyColumn('projectMarginPaise', 'Project margin'),
      {
        field: 'pendingActionsCount',
        headerName: 'Pending actions',
        type: 'number',
        width: 130,
        align: 'right',
        headerAlign: 'right',
      },
      {
        field: 'drilldown',
        headerName: 'Drill-down',
        flex: 1.7,
        minWidth: 330,
        sortable: false,
        filterable: false,
        renderCell: ({ row }) => (
          <Stack direction="row" spacing={1.25} useFlexGap sx={{ flexWrap: 'wrap', py: 0.75 }}>
            <Link
              component={RouterLink}
              to={`/c/${row.companyId}/overview`}
              onClick={(event) => event.stopPropagation()}
              underline="hover"
              variant="body2"
            >
              Overview
            </Link>
            <Link
              component={RouterLink}
              to={`/c/${row.companyId}/ledgers`}
              onClick={(event) => event.stopPropagation()}
              underline="hover"
              variant="body2"
            >
              Accounts
            </Link>
            <Link
              component={RouterLink}
              to={`/c/${row.companyId}/general-ledger`}
              onClick={(event) => event.stopPropagation()}
              underline="hover"
              variant="body2"
            >
              General ledger
            </Link>
            <Link
              component={RouterLink}
              to={`/c/${row.companyId}/cash-position?asAt=${dashboard.period.asAtDate}`}
              onClick={(event) => event.stopPropagation()}
              underline="hover"
              variant="body2"
            >
              Cash position
            </Link>
            <Link
              component={RouterLink}
              to={`/c/${row.companyId}/ageing?asAt=${dashboard.period.asAtDate}`}
              onClick={(event) => event.stopPropagation()}
              underline="hover"
              variant="body2"
            >
              Ageing
            </Link>
            <Link
              component={RouterLink}
              to={`/c/${row.companyId}/project-reports`}
              onClick={(event) => event.stopPropagation()}
              underline="hover"
              variant="body2"
            >
              Project reports
            </Link>
            <Link
              component={RouterLink}
              to={`/c/${row.companyId}/approvals`}
              onClick={(event) => event.stopPropagation()}
              underline="hover"
              variant="body2"
            >
              Approvals
            </Link>
          </Stack>
        ),
      },
    ],
    [dashboard.period.asAtDate],
  );

  const projectRows = useMemo<DashboardProjectRow[]>(
    () =>
      dashboard.companies.flatMap((company) =>
        company.projects.map((project) => ({
          ...project,
          id: `${company.companyId}:${project.projectId}`,
          companyId: company.companyId,
          companyCode: company.companyCode,
          companyName: company.legalName,
        })),
      ),
    [dashboard.companies],
  );

  const projectColumns = useMemo<GridColDef<DashboardProjectRow>[]>(
    () => [
      {
        field: 'companyName',
        headerName: 'Company',
        flex: 1.2,
        minWidth: 180,
        valueGetter: (_value, row) => `${row.companyCode} · ${row.companyName}`,
      },
      {
        field: 'projectName',
        headerName: 'Project',
        flex: 1.5,
        minWidth: 210,
        renderCell: ({ row }) => (
          <Link
            component={RouterLink}
            to={`/c/${row.companyId}/projects/${row.projectId}`}
            onClick={(event) => event.stopPropagation()}
            underline="hover"
          >
            {`${row.projectCode} — ${row.projectName}`}
          </Link>
        ),
      },
      {
        field: 'status',
        headerName: 'Status',
        width: 120,
        renderCell: ({ value }) => {
          const status = value as ProjectStatus;
          return (
            <Chip
              size="small"
              variant="outlined"
              color={PROJECT_STATUS_COLORS[status] ?? 'default'}
              label={projectStatusLabel(status)}
            />
          );
        },
      },
      {
        field: 'contractValuePaise',
        headerName: 'Contract value',
        type: 'number',
        flex: 1,
        minWidth: 145,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatPaise(value ?? 0),
      },
      {
        field: 'billedRevenuePaise',
        headerName: 'Billed revenue',
        type: 'number',
        flex: 1,
        minWidth: 145,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatPaise(value ?? 0),
      },
      {
        field: 'totalCostsPaise',
        headerName: 'Total costs',
        type: 'number',
        flex: 1,
        minWidth: 140,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatPaise(value ?? 0),
      },
      {
        field: 'marginPaise',
        headerName: 'Margin',
        type: 'number',
        flex: 1,
        minWidth: 140,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatPaise(value ?? 0),
      },
    ],
    [],
  );

  const pendingItems = useMemo<PendingItemRow[]>(() => {
    const companyItems = dashboard.companies.flatMap((company) =>
      company.pendingActions.map((action) => ({
        key: `${company.companyId}:${action.kind}:${action.id}`,
        companyLabel: `${company.companyCode} · ${company.legalName}`,
        typeLabel: formatActionKind(action.kind),
        title: action.title,
        subtitle: action.subtitle,
        amountPaise: action.amountPaise,
        path: action.path,
      })),
    );
    const icItems = dashboard.pendingIntercompany.map((ic) => ({
      key: `ic:${ic.id}`,
      companyLabel: `${ic.sourceCompanyCode} → ${ic.targetCompanyCode}`,
      typeLabel: `Inter-company (${intercompanyTypeLabel(ic.txnType)})`,
      title: ic.documentNumber,
      subtitle: `${ic.sourceCompanyName} to ${ic.targetCompanyName} · ${formatIsoDate(ic.txnDate)}`,
      amountPaise: ic.totalAmountPaise,
      path: '/inter-company',
    }));
    return [...companyItems, ...icItems];
  }, [dashboard.companies, dashboard.pendingIntercompany]);

  const { totals } = dashboard;

  return (
    <Container component="main" maxWidth="xl" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <Box>
          <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/home')} sx={{ mb: 1 }}>
            Back to home
          </Button>
          <Typography variant="overline" color="secondary" display="block">
            Group view
          </Typography>
          <Typography variant="h4" component="h1">
            Owner dashboard
          </Typography>
          <PageHelpLine />
          <Typography color="text.secondary">
            Live cash &amp; bank, receivables, payables, period P&amp;L, project profitability, and
            pending actions across selected companies.
          </Typography>
        </Box>

        {unsyncedMessage && (
          <Alert severity="info" role="alert" aria-label="Unsynced report entries">
            {unsyncedMessage}
          </Alert>
        )}

        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 } }}>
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
                options={dashboard.companiesList}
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
                sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 340 } }}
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
                  slotProps={{
                    textField: {
                      size: 'small',
                      required: true,
                      sx: { width: { xs: '100%', sm: 185 } },
                    },
                  }}
                />
                <DatePicker
                  label="To date"
                  value={toPicker}
                  onChange={setToPicker}
                  format="DD/MM/YYYY"
                  slotProps={{
                    textField: {
                      size: 'small',
                      required: true,
                      sx: { width: { xs: '100%', sm: 185 } },
                    },
                  }}
                />
                <DatePicker
                  label="As-at date"
                  value={asAtPicker}
                  onChange={setAsAtPicker}
                  format="DD/MM/YYYY"
                  slotProps={{
                    textField: {
                      size: 'small',
                      required: true,
                      sx: { width: { xs: '100%', sm: 185 } },
                    },
                  }}
                />
                <Button
                  type="submit"
                  variant="contained"
                  startIcon={<RefreshIcon />}
                  sx={{ width: { xs: '100%', sm: 'auto' } }}
                >
                  Apply filters
                </Button>
              </Box>
              <Typography variant="body2" color="text.secondary" aria-label="Dashboard period">
                {`Period ${formatIsoDate(dashboard.period.fromDate)} to ${formatIsoDate(
                  dashboard.period.toDate,
                )} · Balances as at ${formatIsoDate(dashboard.period.asAtDate)}`}
              </Typography>
            </Stack>
          </Stack>
        </Paper>

        {formError && <Alert severity="error">{formError}</Alert>}

        {dashboard.companies.length === 0 && (
          <Alert severity="info">
            {dashboard.companiesList.length === 0
              ? 'No active companies exist yet.'
              : 'Select at least one company to view dashboard figures.'}
          </Alert>
        )}

        <Grid container spacing={2.5} role="region" aria-label="Dashboard summary">
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Cash & bank"
              value={formatPaise(totals.cashAndBankPaise)}
              hint={`Bank ${formatPaise(totals.bankPaise)} · Cash ${formatPaise(
                totals.cashPaise,
              )} · Petty ${formatPaise(totals.pettyCashPaise)}`}
              tone="primary.main"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Receivables"
              value={formatPaise(totals.receivablesPaise)}
              hint={`Overdue ${formatPaise(totals.overdueReceivablesPaise)}${
                totals.unallocatedReceiptsPaise > 0
                  ? ` · Unallocated ${formatPaise(totals.unallocatedReceiptsPaise)}`
                  : ''
              }`}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Payables"
              value={formatPaise(totals.payablesPaise)}
              hint={`Overdue ${formatPaise(totals.overduePayablesPaise)}`}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Period expenses"
              value={formatPaise(totals.expensesPaise)}
              hint={`Period revenue ${formatPaise(totals.revenuePaise)}`}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Net profit"
              value={formatPaise(totals.netProfitPaise)}
              hint={`${totals.netProfitPaise < 0 ? 'Net loss' : 'Accounting P&L'} · Revenue ${formatPaise(
                totals.revenuePaise,
              )}`}
              tone={totals.netProfitPaise < 0 ? 'error.main' : 'success.main'}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Project costs"
              value={formatPaise(totals.projectCostsPaise)}
              hint={`Direct ${formatPaise(totals.projectDirectCostsPaise)} · Overheads ${formatPaise(
                totals.projectAllocatedOverheadsPaise,
              )}`}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Project margin"
              value={formatPaise(totals.projectMarginPaise)}
              hint={`Billed ${formatPaise(totals.projectBilledRevenuePaise)} · ${totals.projectCount} ${
                totals.projectCount === 1 ? 'project' : 'projects'
              }${totals.projectMarginPercent !== null ? ` (${totals.projectMarginPercent}%)` : ''}`}
              tone={totals.projectMarginPaise < 0 ? 'error.main' : 'success.main'}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Pending actions"
              value={String(totals.pendingActionsCount)}
              hint={`Approvals ${totals.pendingApprovalsCount} · Variations ${
                totals.pendingVariationsCount
              } · Inter-company ${totals.pendingIntercompanyCount}${
                totals.pendingMilestonesCount > 0
                  ? ` · Claims ${totals.pendingMilestonesCount}`
                  : ''
              }`}
              tone={totals.pendingActionsCount > 0 ? 'warning.dark' : 'text.primary'}
            />
          </Grid>
        </Grid>

        <Paper
          variant="outlined"
          component="section"
          aria-labelledby="owner-by-company-heading"
          sx={{ overflow: 'hidden' }}
        >
          <Box sx={{ px: { xs: 2, sm: 3 }, pt: 2.5, pb: 1.5 }}>
            <Typography id="owner-by-company-heading" variant="h6" component="h2">
              By company
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Per-company figures and direct drill-down into ledgers, cash position, ageing, project
              reports, and approvals.
            </Typography>
          </Box>
          <DataGrid
            aria-label="Owner dashboard by company"
            rows={dashboard.companies}
            getRowId={(row) => row.companyId}
            columns={companyColumns}
            getRowHeight={() => 'auto'}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={dashboard.companies.length <= 25}
            localeText={{ noRowsLabel: 'No companies selected.' }}
            sx={{
              border: 0,
              '& .MuiDataGrid-cell': {
                display: 'flex',
                alignItems: 'center',
              },
            }}
          />
        </Paper>

        {pendingItems.length > 0 && (
          <Paper
            variant="outlined"
            component="section"
            aria-labelledby="owner-pending-heading"
            sx={{ overflow: 'hidden' }}
          >
            <Box sx={{ px: { xs: 2, sm: 3 }, pt: 2.5, pb: 1.5 }}>
              <Typography id="owner-pending-heading" variant="h6" component="h2">
                Pending items
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Submitted approvals, pending project variations, milestone claims, and submitted
                inter-company entries awaiting action.
              </Typography>
            </Box>
            <TableContainer>
              <Table aria-label="Pending actions list" size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Company / Scope</TableCell>
                    <TableCell>Type</TableCell>
                    <TableCell>Item</TableCell>
                    <TableCell align="right">Amount</TableCell>
                    <TableCell align="right">Action</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pendingItems.map((item) => (
                    <TableRow key={item.key}>
                      <TableCell>{item.companyLabel}</TableCell>
                      <TableCell>{item.typeLabel}</TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 500 }}>
                          {item.title}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {item.subtitle}
                        </Typography>
                      </TableCell>
                      <TableCell align="right" sx={numSx}>
                        {item.amountPaise !== null ? formatPaise(item.amountPaise) : '—'}
                      </TableCell>
                      <TableCell align="right">
                        <Link component={RouterLink} to={item.path} underline="hover">
                          Review
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Paper>
        )}

        {projectRows.length > 0 && (
          <Paper
            variant="outlined"
            component="section"
            aria-labelledby="owner-projects-heading"
            sx={{ overflow: 'hidden' }}
          >
            <Box sx={{ px: { xs: 2, sm: 3 }, pt: 2.5, pb: 1.5 }}>
              <Typography id="owner-projects-heading" variant="h6" component="h2">
                Projects across selected companies
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Project costs (direct + allocated overheads) and billed profitability across
                selected companies.
              </Typography>
            </Box>
            <DataGrid
              aria-label="Projects across selected companies"
              rows={projectRows}
              columns={projectColumns}
              autoHeight
              disableVirtualization
              disableRowSelectionOnClick
              hideFooter={projectRows.length <= 25}
              localeText={{ noRowsLabel: 'No projects in selected companies.' }}
              sx={{ border: 0 }}
            />
          </Paper>
        )}
      </Stack>
    </Container>
  );
}
