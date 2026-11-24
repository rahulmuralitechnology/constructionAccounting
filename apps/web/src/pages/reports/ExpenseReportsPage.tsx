import { useEffect, useMemo, useRef, useState } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip, { type ChipProps } from '@mui/material/Chip';
import Container from '@mui/material/Container';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  ADVANCE_STATUS_LABELS,
  CLAIM_METHOD_LABELS,
  CLAIM_STATUS_LABELS,
  EXPENSE_REPORT_STATUS_LABELS,
  EXPENSE_REPORT_STATUSES,
  formatIsoDate,
  formatPaise,
  OFFICE_EXPENSE_STATUS_LABELS,
  partyLabel,
  REIMBURSEMENT_ROW_STATUS_LABELS,
  type AdvanceReportRow,
  type AdvanceStatus,
  type ClaimMethod,
  type ClaimStatus,
  type CompanySummary,
  type DimensionValue,
  type ExpenseCategory,
  type ExpenseReport,
  type ExpenseReportStatus,
  type FinancialYear,
  type OfficeExpenseCategoryBreakdown,
  type OfficeExpenseReportRow,
  type OfficeExpenseStatus,
  type Party,
  type PettyCashReportRow,
  type Project,
  type ReimbursementReportRow,
  type ReimbursementRowStatus,
  type TadaClaimReportRow,
} from '@ledgerworks/domain';
import { ApiError, getExpenseReport } from '../../api';
import { ReportExportButtons } from '../../components/ReportExportButtons';
import { CompanyHeader } from '../company/CompanyHeader';
import { UnsyncedReportBanner } from './UnsyncedReportBanner';

export interface ExpenseReportsPageData {
  company: CompanySummary;
  years: FinancialYear[];
  employees: Party[];
  categories: ExpenseCategory[];
  projects: Project[];
  sites: DimensionValue[];
  report: ExpenseReport;
}

export type ExpenseReportTabKey =
  'office-expenses' | 'tada-claims' | 'advances' | 'reimbursements' | 'petty-cash';

const ALL_VALUE = 'all';
const CUSTOM_PERIOD = 'custom';

const OFFICE_STATUS_COLOR: Record<OfficeExpenseStatus, ChipProps['color']> = {
  draft: 'default',
  submitted: 'info',
  approved: 'warning',
  rejected: 'error',
  posted: 'success',
};

const CLAIM_STATUS_COLOR: Record<ClaimStatus, ChipProps['color']> = {
  draft: 'default',
  submitted: 'info',
  returned: 'warning',
  approved: 'warning',
  rejected: 'error',
  posted: 'primary',
  settled: 'success',
};

const ADVANCE_STATUS_COLOR: Record<AdvanceStatus, ChipProps['color']> = {
  open: 'warning',
  part_settled: 'info',
  settled: 'success',
};

const REIMBURSEMENT_STATUS_COLOR: Record<ReimbursementRowStatus, ChipProps['color']> = {
  payable: 'warning',
  settled: 'success',
};

function moneyColumn<T>(
  field: keyof T & string,
  headerName: string,
  minWidth = 130,
): GridColDef<T & { id: string }> {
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

function SummaryStat({
  label,
  valuePaise,
  hint,
}: {
  label: string;
  valuePaise: number;
  hint: string;
}) {
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography
        variant="h6"
        component="p"
        aria-label={label}
        sx={{ fontVariantNumeric: 'tabular-nums', mt: 0.5 }}
      >
        {formatPaise(valuePaise)}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
        {hint}
      </Typography>
    </Paper>
  );
}

function parseIsoDayjs(iso: string | null): Dayjs | null {
  return iso ? dayjs(iso) : null;
}

function resolvePickerIso(value: Dayjs | null): { valid: boolean; iso: string | null } {
  if (value === null) return { valid: true, iso: null };
  if (!value.isValid() || value.year() < 1900 || value.year() > 2100) {
    return { valid: false, iso: null };
  }
  return { valid: true, iso: value.format('YYYY-MM-DD') };
}

export function ExpenseReportsPage() {
  const data = useLoaderData() as ExpenseReportsPageData;
  return <ExpenseReportsView key={data.company.id} {...data} />;
}

function ExpenseReportsView({
  company,
  years,
  employees,
  categories,
  projects,
  sites,
  report: initialReport,
}: ExpenseReportsPageData) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<ExpenseReportTabKey>('office-expenses');
  const [overrideReport, setOverrideReport] = useState<{
    base: ExpenseReport;
    value: ExpenseReport;
  } | null>(null);
  const report = overrideReport?.base === initialReport ? overrideReport.value : initialReport;

  const [periodId, setPeriodId] = useState<string | null>(initialReport.filters.periodId);
  const [fromDate, setFromDate] = useState<Dayjs | null>(
    parseIsoDayjs(initialReport.filters.fromDate),
  );
  const [toDate, setToDate] = useState<Dayjs | null>(parseIsoDayjs(initialReport.filters.toDate));
  const [employeeId, setEmployeeId] = useState<string | null>(initialReport.filters.employeeId);
  const [categoryId, setCategoryId] = useState<string | null>(initialReport.filters.categoryId);
  const [projectId, setProjectId] = useState<string | null>(initialReport.filters.projectId);
  const [siteId, setSiteId] = useState<string | null>(initialReport.filters.siteId);
  const [status, setStatus] = useState<ExpenseReportStatus | null>(initialReport.filters.status);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const periods = useMemo(
    () =>
      years
        .flatMap((year) =>
          year.periods.map((period) => ({
            ...period,
            yearLabel: year.label,
          })),
        )
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [years],
  );

  const parsedFrom = resolvePickerIso(fromDate);
  const parsedTo = resolvePickerIso(toDate);

  const rangeInvalid =
    parsedFrom.valid &&
    parsedTo.valid &&
    parsedFrom.iso !== null &&
    parsedTo.iso !== null &&
    parsedTo.iso < parsedFrom.iso;

  useEffect(() => {
    if (!parsedFrom.valid || !parsedTo.valid || rangeInvalid) return;

    const current = report.filters;
    const unchanged =
      periodId === current.periodId &&
      parsedFrom.iso === current.fromDate &&
      parsedTo.iso === current.toDate &&
      employeeId === current.employeeId &&
      categoryId === current.categoryId &&
      projectId === current.projectId &&
      siteId === current.siteId &&
      status === current.status;
    if (unchanged) return;

    const seq = ++requestSeq.current;
    void getExpenseReport(company.id, {
      periodId,
      fromDate: parsedFrom.iso,
      toDate: parsedTo.iso,
      employeeId,
      categoryId,
      projectId,
      siteId,
      status,
    })
      .then((next) => {
        if (seq !== requestSeq.current) return;
        setOverrideReport({ base: initialReport, value: next });
        setError(null);
      })
      .catch((err: unknown) => {
        if (seq !== requestSeq.current) return;
        setError(err instanceof ApiError ? err.message : 'Could not load expense report.');
      });
  }, [
    company.id,
    initialReport,
    report.filters,
    periodId,
    parsedFrom.valid,
    parsedFrom.iso,
    parsedTo.valid,
    parsedTo.iso,
    rangeInvalid,
    employeeId,
    categoryId,
    projectId,
    siteId,
    status,
  ]);

  const periodSelectValue = periodId
    ? periodId
    : parsedFrom.iso || parsedTo.iso
      ? CUSTOM_PERIOD
      : ALL_VALUE;

  const hasActiveFilter = Boolean(
    periodId || fromDate || toDate || employeeId || categoryId || projectId || siteId || status,
  );

  const clearFilters = () => {
    setPeriodId(null);
    setFromDate(null);
    setToDate(null);
    setEmployeeId(null);
    setCategoryId(null);
    setProjectId(null);
    setSiteId(null);
    setStatus(null);
    setError(null);
  };

  const categoryColumns: GridColDef<OfficeExpenseCategoryBreakdown & { id: string }>[] = [
    { field: 'categoryName', headerName: 'Category', flex: 1.5, minWidth: 180 },
    {
      field: 'expenseCount',
      headerName: 'Expenses',
      type: 'number',
      width: 110,
      align: 'right',
      headerAlign: 'right',
    },
    moneyColumn<OfficeExpenseCategoryBreakdown>('amountPaise', 'Taxable amount', 140),
    moneyColumn<OfficeExpenseCategoryBreakdown>('taxPaise', 'GST', 120),
    moneyColumn<OfficeExpenseCategoryBreakdown>('totalPaise', 'Total', 140),
  ];

  const officeExpenseColumns: GridColDef<OfficeExpenseReportRow>[] = [
    { field: 'expenseNumber', headerName: 'Expense no.', width: 130 },
    {
      field: 'expenseDate',
      headerName: 'Date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    { field: 'categoryName', headerName: 'Category', width: 150 },
    {
      field: 'payeeLabel',
      headerName: 'Vendor / Payee',
      flex: 1.2,
      minWidth: 160,
      valueFormatter: (value: string) => value || '—',
    },
    {
      field: 'projectName',
      headerName: 'Project',
      flex: 1,
      minWidth: 150,
      valueFormatter: (value: string | null) => value ?? '—',
    },
    {
      field: 'siteName',
      headerName: 'Site',
      flex: 1,
      minWidth: 140,
      valueFormatter: (value: string | null) => value ?? '—',
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 125,
      renderCell: ({ row }) => (
        <Chip
          size="small"
          variant="outlined"
          color={OFFICE_STATUS_COLOR[row.status]}
          label={OFFICE_EXPENSE_STATUS_LABELS[row.status]}
        />
      ),
    },
    moneyColumn<OfficeExpenseReportRow>('totalPaise', 'Total', 135),
  ];

  const claimColumns: GridColDef<TadaClaimReportRow>[] = [
    { field: 'claimNumber', headerName: 'Claim no.', width: 130 },
    {
      field: 'fromDate',
      headerName: 'From',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'toDate',
      headerName: 'To',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'employeeName',
      headerName: 'Employee',
      flex: 1.2,
      minWidth: 160,
      valueGetter: (_, row) => partyLabel({ code: row.employeeCode, name: row.employeeName }),
    },
    {
      field: 'method',
      headerName: 'Method',
      width: 155,
      valueFormatter: (value: ClaimMethod) => CLAIM_METHOD_LABELS[value],
    },
    {
      field: 'projectName',
      headerName: 'Project',
      flex: 1,
      minWidth: 150,
      valueFormatter: (value: string | null) => value ?? '—',
    },
    {
      field: 'siteName',
      headerName: 'Site',
      flex: 1,
      minWidth: 140,
      valueFormatter: (value: string | null) => value ?? '—',
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 155,
      renderCell: ({ row }) => (
        <Chip
          size="small"
          variant="outlined"
          color={CLAIM_STATUS_COLOR[row.status]}
          label={CLAIM_STATUS_LABELS[row.status]}
        />
      ),
    },
    moneyColumn<TadaClaimReportRow>('totalPaise', 'Total', 135),
  ];

  const advanceColumns: GridColDef<AdvanceReportRow>[] = [
    { field: 'advanceNumber', headerName: 'Advance no.', width: 130 },
    {
      field: 'advanceDate',
      headerName: 'Date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'employeeName',
      headerName: 'Employee',
      flex: 1.2,
      minWidth: 160,
      valueGetter: (_, row) => partyLabel({ code: row.employeeCode, name: row.employeeName }),
    },
    { field: 'purpose', headerName: 'Purpose', flex: 1.2, minWidth: 160 },
    {
      field: 'projectName',
      headerName: 'Project',
      flex: 1,
      minWidth: 150,
      valueFormatter: (value: string | null) => value ?? '—',
    },
    {
      field: 'siteName',
      headerName: 'Site',
      flex: 1,
      minWidth: 140,
      valueFormatter: (value: string | null) => value ?? '—',
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 130,
      renderCell: ({ row }) => (
        <Chip
          size="small"
          variant="outlined"
          color={ADVANCE_STATUS_COLOR[row.status]}
          label={ADVANCE_STATUS_LABELS[row.status]}
        />
      ),
    },
    moneyColumn<AdvanceReportRow>('amountPaise', 'Issued', 125),
    moneyColumn<AdvanceReportRow>('settledPaise', 'Settled', 125),
    moneyColumn<AdvanceReportRow>('outstandingPaise', 'Outstanding', 130),
  ];

  const reimbursementColumns: GridColDef<ReimbursementReportRow>[] = [
    { field: 'reference', headerName: 'Reference', width: 135 },
    {
      field: 'date',
      headerName: 'Date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'employeeName',
      headerName: 'Employee',
      flex: 1.2,
      minWidth: 160,
      valueGetter: (_, row) => partyLabel({ code: row.employeeCode, name: row.employeeName }),
    },
    {
      field: 'details',
      headerName: 'Details',
      flex: 1.3,
      minWidth: 170,
      valueFormatter: (value: string) => value || '—',
    },
    {
      field: 'projectName',
      headerName: 'Project',
      flex: 1,
      minWidth: 150,
      valueFormatter: (value: string | null) => value ?? '—',
    },
    {
      field: 'siteName',
      headerName: 'Site',
      flex: 1,
      minWidth: 140,
      valueFormatter: (value: string | null) => value ?? '—',
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 120,
      renderCell: ({ row }) => (
        <Chip
          size="small"
          variant="outlined"
          color={REIMBURSEMENT_STATUS_COLOR[row.status]}
          label={REIMBURSEMENT_ROW_STATUS_LABELS[row.status]}
        />
      ),
    },
    moneyColumn<ReimbursementReportRow>('amountPaise', 'Amount', 135),
  ];

  const pettyCashColumns: GridColDef<PettyCashReportRow>[] = [
    { field: 'entryNumber', headerName: 'Voucher no.', width: 130 },
    {
      field: 'entryDate',
      headerName: 'Date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    { field: 'fundName', headerName: 'Fund', flex: 1, minWidth: 140 },
    {
      field: 'custodianName',
      headerName: 'Custodian',
      flex: 1,
      minWidth: 150,
      valueGetter: (_, row) => partyLabel({ code: row.custodianCode, name: row.custodianName }),
    },
    { field: 'categoryName', headerName: 'Category', width: 140 },
    {
      field: 'payeeName',
      headerName: 'Payee',
      flex: 1,
      minWidth: 130,
      valueFormatter: (value: string) => value || '—',
    },
    {
      field: 'projectName',
      headerName: 'Project',
      flex: 1,
      minWidth: 140,
      valueFormatter: (value: string | null) => value ?? '—',
    },
    {
      field: 'siteName',
      headerName: 'Site',
      flex: 1,
      minWidth: 130,
      valueFormatter: (value: string | null) => value ?? '—',
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 110,
      renderCell: () => <Chip size="small" variant="outlined" color="success" label="Posted" />,
    },
    moneyColumn<PettyCashReportRow>('amountPaise', 'Amount', 130),
  ];

  const { totals } = report;

  return (
    <Container component="main" maxWidth="xl" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Expense and advance reports"
          actions={
            <ReportExportButtons
              company={company}
              report="expense-reports"
              disabled={rangeInvalid}
              params={{
                periodId: report.filters.periodId,
                fromDate: report.filters.fromDate,
                toDate: report.filters.toDate,
                employeeId: report.filters.employeeId,
                categoryId: report.filters.categoryId,
                projectId: report.filters.projectId,
                siteId: report.filters.siteId,
                status: report.filters.status,
              }}
            />
          }
        />
        <UnsyncedReportBanner companyId={company.id} />

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Box
            component="form"
            aria-label="Expense report filters"
            onSubmit={(event) => event.preventDefault()}
            sx={{
              display: 'grid',
              gridTemplateColumns: {
                xs: '1fr',
                sm: 'repeat(2, minmax(0, 1fr))',
                md: 'repeat(4, minmax(0, 1fr))',
              },
              gap: 2,
              alignItems: 'center',
            }}
          >
            <TextField
              select
              label="Accounting period"
              value={periodSelectValue}
              onChange={(event) => {
                const val = event.target.value;
                if (val === ALL_VALUE) {
                  setPeriodId(null);
                  setFromDate(null);
                  setToDate(null);
                } else if (val === CUSTOM_PERIOD) {
                  setPeriodId(null);
                } else {
                  const chosen = periods.find((item) => item.id === val);
                  if (chosen) {
                    setPeriodId(chosen.id);
                    setFromDate(dayjs(chosen.startDate));
                    setToDate(dayjs(chosen.endDate));
                  }
                }
              }}
            >
              <MenuItem value={ALL_VALUE}>All periods</MenuItem>
              {periodSelectValue === CUSTOM_PERIOD && (
                <MenuItem value={CUSTOM_PERIOD}>Custom dates</MenuItem>
              )}
              {periods.map((period) => (
                <MenuItem key={period.id} value={period.id}>
                  {period.label}
                </MenuItem>
              ))}
            </TextField>

            <DatePicker
              label="From date"
              value={fromDate}
              onChange={(next) => {
                setPeriodId(null);
                setFromDate(next);
              }}
              format="DD/MM/YYYY"
              slotProps={{ textField: { fullWidth: true } }}
            />

            <DatePicker
              label="To date"
              value={toDate}
              onChange={(next) => {
                setPeriodId(null);
                setToDate(next);
              }}
              format="DD/MM/YYYY"
              slotProps={{ textField: { fullWidth: true } }}
            />

            <TextField
              select
              label="Employee"
              value={employeeId ?? ALL_VALUE}
              onChange={(event) =>
                setEmployeeId(event.target.value === ALL_VALUE ? null : event.target.value)
              }
            >
              <MenuItem value={ALL_VALUE}>All employees</MenuItem>
              {employees.map((emp) => (
                <MenuItem key={emp.id} value={emp.id}>
                  {partyLabel(emp)}
                </MenuItem>
              ))}
            </TextField>

            <TextField
              select
              label="Category"
              value={categoryId ?? ALL_VALUE}
              onChange={(event) =>
                setCategoryId(event.target.value === ALL_VALUE ? null : event.target.value)
              }
            >
              <MenuItem value={ALL_VALUE}>All categories</MenuItem>
              {categories.map((category) => (
                <MenuItem key={category.id} value={category.id}>
                  {category.name}
                </MenuItem>
              ))}
            </TextField>

            <TextField
              select
              label="Project"
              value={projectId ?? ALL_VALUE}
              onChange={(event) =>
                setProjectId(event.target.value === ALL_VALUE ? null : event.target.value)
              }
            >
              <MenuItem value={ALL_VALUE}>All projects</MenuItem>
              {projects.map((project) => (
                <MenuItem key={project.id} value={project.id}>
                  {`${project.code} · ${project.name}`}
                </MenuItem>
              ))}
            </TextField>

            <TextField
              select
              label="Site"
              value={siteId ?? ALL_VALUE}
              onChange={(event) =>
                setSiteId(event.target.value === ALL_VALUE ? null : event.target.value)
              }
            >
              <MenuItem value={ALL_VALUE}>All sites</MenuItem>
              {sites.map((site) => (
                <MenuItem key={site.id} value={site.id}>
                  {site.code ? `${site.code} · ${site.name}` : site.name}
                </MenuItem>
              ))}
            </TextField>

            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <TextField
                select
                label="Status"
                value={status ?? ALL_VALUE}
                onChange={(event) =>
                  setStatus(
                    event.target.value === ALL_VALUE
                      ? null
                      : (event.target.value as ExpenseReportStatus),
                  )
                }
                sx={{ flexGrow: 1 }}
              >
                <MenuItem value={ALL_VALUE}>All statuses</MenuItem>
                {EXPENSE_REPORT_STATUSES.map((key) => (
                  <MenuItem key={key} value={key}>
                    {EXPENSE_REPORT_STATUS_LABELS[key]}
                  </MenuItem>
                ))}
              </TextField>
              <Button
                variant="outlined"
                onClick={clearFilters}
                disabled={!hasActiveFilter}
                sx={{ whiteSpace: 'nowrap', minHeight: 56 }}
              >
                Clear filters
              </Button>
            </Stack>
          </Box>
        </Paper>

        {rangeInvalid && <Alert severity="error">To date cannot be earlier than from date.</Alert>}
        {error && <Alert severity="error">{error}</Alert>}

        <Box
          component="section"
          aria-label="Expense report summary"
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: '1fr',
              sm: 'repeat(2, minmax(0, 1fr))',
              md: 'repeat(4, minmax(0, 1fr))',
              lg: 'repeat(7, minmax(0, 1fr))',
            },
            gap: 2,
          }}
        >
          <SummaryStat
            label="Office expenses"
            valuePaise={totals.officeExpenseTotalPaise}
            hint={`${totals.officeExpenseCount} ${totals.officeExpenseCount === 1 ? 'expense' : 'expenses'}`}
          />
          <SummaryStat
            label="TA/DA claims"
            valuePaise={totals.tadaClaimTotalPaise}
            hint={`${totals.tadaClaimCount} ${totals.tadaClaimCount === 1 ? 'claim' : 'claims'}`}
          />
          <SummaryStat
            label="Advances issued"
            valuePaise={totals.advanceIssuedPaise}
            hint={`Settled ${formatPaise(totals.advanceSettledPaise)}`}
          />
          <SummaryStat
            label="Advances outstanding"
            valuePaise={totals.advanceOutstandingPaise}
            hint={`${totals.advanceCount} ${totals.advanceCount === 1 ? 'advance' : 'advances'}`}
          />
          <SummaryStat
            label="Reimbursements paid"
            valuePaise={totals.reimbursementPaidPaise}
            hint="Settled payments"
          />
          <SummaryStat
            label="Reimbursements payable"
            valuePaise={totals.reimbursementPayablePaise}
            hint="Open payable claims"
          />
          <SummaryStat
            label="Petty cash expenses"
            valuePaise={totals.pettyCashExpensePaise}
            hint={`${totals.pettyCashVoucherCount} ${totals.pettyCashVoucherCount === 1 ? 'voucher' : 'vouchers'}`}
          />
        </Box>

        <Paper variant="outlined">
          <Tabs
            value={tab}
            onChange={(_, next: ExpenseReportTabKey) => setTab(next)}
            aria-label="Expense report streams"
            variant="scrollable"
            scrollButtons="auto"
            sx={{ px: 2, borderBottom: 1, borderColor: 'divider' }}
          >
            <Tab value="office-expenses" label="Office expenses" />
            <Tab value="tada-claims" label="TA/DA claims" />
            <Tab value="advances" label="Employee advances" />
            <Tab value="reimbursements" label="Reimbursements" />
            <Tab value="petty-cash" label="Petty cash" />
          </Tabs>

          {tab === 'office-expenses' && (
            <Stack spacing={2} sx={{ py: 2 }}>
              <Box>
                <Typography
                  variant="subtitle1"
                  component="h2"
                  sx={{ px: 3, pb: 1, fontWeight: 600 }}
                >
                  Office expenses by category
                </Typography>
                <DataGrid
                  aria-label="Office expenses by category"
                  rows={report.officeExpenses.byCategory.map((item) => ({
                    ...item,
                    id: item.categoryId,
                  }))}
                  columns={categoryColumns}
                  autoHeight
                  disableVirtualization
                  disableRowSelectionOnClick
                  hideFooter={report.officeExpenses.byCategory.length <= 25}
                  localeText={{ noRowsLabel: 'No office expenses match these filters.' }}
                  sx={{ border: 0 }}
                />
              </Box>

              <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 2 }}>
                <Typography
                  variant="subtitle1"
                  component="h2"
                  sx={{ px: 3, pb: 1, fontWeight: 600 }}
                >
                  Office expense register
                </Typography>
                <DataGrid
                  aria-label="Office expenses report"
                  rows={report.officeExpenses.rows}
                  columns={officeExpenseColumns}
                  autoHeight
                  disableVirtualization
                  disableRowSelectionOnClick
                  hideFooter={report.officeExpenses.rows.length <= 50}
                  onRowClick={({ row }) => navigate(`/c/${company.id}/expenses/${row.id}`)}
                  localeText={{ noRowsLabel: 'No office expenses match these filters.' }}
                  sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
                />
              </Box>
            </Stack>
          )}

          {tab === 'tada-claims' && (
            <Box sx={{ py: 2 }}>
              <Typography variant="subtitle1" component="h2" sx={{ px: 3, pb: 1, fontWeight: 600 }}>
                TA/DA claims register
              </Typography>
              <DataGrid
                aria-label="TA/DA claims report"
                rows={report.tadaClaims.rows}
                columns={claimColumns}
                autoHeight
                disableVirtualization
                disableRowSelectionOnClick
                hideFooter={report.tadaClaims.rows.length <= 50}
                onRowClick={({ row }) => navigate(`/c/${company.id}/claims/${row.id}`)}
                localeText={{ noRowsLabel: 'No TA/DA claims match these filters.' }}
                sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
              />
            </Box>
          )}

          {tab === 'advances' && (
            <Box sx={{ py: 2 }}>
              <Typography variant="subtitle1" component="h2" sx={{ px: 3, pb: 1, fontWeight: 600 }}>
                Employee advances register
              </Typography>
              <DataGrid
                aria-label="Employee advances report"
                rows={report.advances.rows}
                columns={advanceColumns}
                autoHeight
                disableVirtualization
                disableRowSelectionOnClick
                hideFooter={report.advances.rows.length <= 50}
                onRowClick={({ row }) => navigate(`/c/${company.id}/employee-advances/${row.id}`)}
                localeText={{ noRowsLabel: 'No employee advances match these filters.' }}
                sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
              />
            </Box>
          )}

          {tab === 'reimbursements' && (
            <Box sx={{ py: 2 }}>
              <Typography variant="subtitle1" component="h2" sx={{ px: 3, pb: 1, fontWeight: 600 }}>
                Employee reimbursements &amp; open payable claims
              </Typography>
              <DataGrid
                aria-label="Reimbursements report"
                rows={report.reimbursements.rows}
                columns={reimbursementColumns}
                autoHeight
                disableVirtualization
                disableRowSelectionOnClick
                hideFooter={report.reimbursements.rows.length <= 50}
                onRowClick={({ row }) => {
                  if (row.kind === 'reimbursement' && row.reimbursementId) {
                    navigate(`/c/${company.id}/reimbursements/${row.reimbursementId}`);
                  } else if (row.claimId) {
                    navigate(`/c/${company.id}/claims/${row.claimId}`);
                  }
                }}
                localeText={{ noRowsLabel: 'No employee reimbursements match these filters.' }}
                sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
              />
            </Box>
          )}

          {tab === 'petty-cash' && (
            <Stack spacing={2} sx={{ py: 2 }}>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={3}
                aria-label="Petty cash movement totals"
                sx={{ px: 3, pb: 1, borderBottom: 1, borderColor: 'divider' }}
              >
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Floats &amp; replenishments
                  </Typography>
                  <Typography variant="subtitle1" aria-label="Floats and replenishments">
                    {formatPaise(report.pettyCash.replenishmentPaise)}
                  </Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Voucher expenses
                  </Typography>
                  <Typography variant="subtitle1" aria-label="Voucher expenses">
                    {formatPaise(report.pettyCash.expensePaise)}
                  </Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Count adjustments
                  </Typography>
                  <Typography variant="subtitle1" aria-label="Count adjustments">
                    {formatPaise(report.pettyCash.adjustmentPaise)}
                  </Typography>
                </Box>
              </Stack>

              <Box>
                <Typography
                  variant="subtitle1"
                  component="h2"
                  sx={{ px: 3, pb: 1, fontWeight: 600 }}
                >
                  Petty cash vouchers
                </Typography>
                <DataGrid
                  aria-label="Petty cash vouchers report"
                  rows={report.pettyCash.rows}
                  columns={pettyCashColumns}
                  autoHeight
                  disableVirtualization
                  disableRowSelectionOnClick
                  hideFooter={report.pettyCash.rows.length <= 50}
                  onRowClick={({ row }) => navigate(`/c/${company.id}/petty-cash/${row.fundId}`)}
                  localeText={{ noRowsLabel: 'No petty cash vouchers match these filters.' }}
                  sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
                />
              </Box>
            </Stack>
          )}
        </Paper>
      </Stack>
    </Container>
  );
}
