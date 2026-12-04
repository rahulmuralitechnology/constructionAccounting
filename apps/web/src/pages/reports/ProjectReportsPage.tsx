import { useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useLoaderData } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip, { type ChipProps } from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { DataGrid, type GridColDef, type GridValidRowModel } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  BILL_STATUS_LABELS,
  formatIsoDate,
  formatPaise,
  INVOICE_BILLING_MODE_LABELS,
  INVOICE_STATUS_LABELS,
  partyTypeLabel,
  PROJECT_COST_CATEGORIES,
  PROJECT_COST_SOURCE_LABELS,
  projectStatusLabel,
  UNASSIGNED_PROJECT_SITE_FILTER,
  type BudgetVsActualRow,
  type CompanySummary,
  type FinancialYear,
  type Project,
  type ProjectCostEntry,
  type ProjectOverheadAllocation,
  type ProjectReportCommittedLineRow,
  type ProjectReportContractorBillRow,
  type ProjectReportCreditNoteRow,
  type ProjectReportInvoiceRow,
  type ProjectReportPack,
  type ProjectStatus,
} from '@ledgerworks/domain';
import { ApiError, getProjectReport } from '../../api';
import { ReportExportButtons } from '../../components/ReportExportButtons';
import { ReportSummaryStrip } from '../../components/ReportSummaryStrip';
import { CompanyHeader } from '../company/CompanyHeader';
import { projectCostEntryPath } from '../projects/ProjectPage';
import { UnsyncedReportBanner } from './UnsyncedReportBanner';

export type ProjectReportTabKey =
  | 'costs'
  | 'variance'
  | 'billing'
  | 'contractors'
  | 'profitability';

export interface ProjectReportsPageData {
  company: CompanySummary;
  years: FinancialYear[];
  projects: Project[];
  report: ProjectReportPack;
  initialTab: ProjectReportTabKey;
}

const ALL_VALUE = 'all';
const CUSTOM_PERIOD = 'custom';
const NONE_PROJECT = '__none__';

const numSx = { fontVariantNumeric: 'tabular-nums' } as const;
const boldNumSx = { ...numSx, fontWeight: 700 } as const;

const PROJECT_STATUS_COLORS: Record<ProjectStatus, ChipProps['color']> = {
  active: 'success',
  on_hold: 'warning',
  completed: 'primary',
  closed: 'default',
};

const CATEGORY_LABELS = new Map<string, string>(
  PROJECT_COST_CATEGORIES.map((item) => [item.value, item.label]),
);

function categoryLabel(category: string): string {
  return CATEGORY_LABELS.get(category) ?? category;
}

function toDayjs(iso: string | null): Dayjs | null {
  return iso ? dayjs(iso) : null;
}

function resolvePickerIso(value: Dayjs | null): { valid: boolean; iso: string | null } {
  if (value === null) return { valid: true, iso: null };
  if (!value.isValid() || value.year() < 1900 || value.year() > 2100) {
    return { valid: false, iso: null };
  }
  return { valid: true, iso: value.format('YYYY-MM-DD') };
}

function formatPercent(value: number | null): string {
  if (value === null) return '—';
  return `${Number.isInteger(value) ? value : value.toFixed(2)}%`;
}

function paiseColumn<T extends GridValidRowModel>(
  field: keyof T & string,
  headerName: string,
  width = 135,
): GridColDef<T> {
  return {
    field,
    headerName,
    width,
    align: 'right',
    headerAlign: 'right',
    valueFormatter: (value: number) => formatPaise(value ?? 0),
  };
}

function SummaryStat({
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
    <Paper variant="outlined" role="region" aria-label={label} sx={{ p: 2, height: '100%' }}>
      <Typography variant="overline" color="text.secondary" sx={{ display: 'block' }}>
        {label}
      </Typography>
      <Typography variant="h5" sx={{ mt: 0.5, fontVariantNumeric: 'tabular-nums', color: tone }}>
        {value}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
        {hint}
      </Typography>
    </Paper>
  );
}

function BudgetStatusChip({ row }: { row: BudgetVsActualRow }) {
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

/**
 * Consolidated Project Report Pack across Project & Site Costs, Budget Variance (with committed),
 * Client Billing & Unbilled Backlog, Contractor Costs & Payable Retention, and Profitability.
 */
export function ProjectReportsPage() {
  const { company, years, projects, report: initialReport, initialTab } =
    useLoaderData() as ProjectReportsPageData;
  const [overrideReport, setOverrideReport] = useState<{
    base: ProjectReportPack;
    value: ProjectReportPack;
  } | null>(null);
  const report =
    overrideReport && overrideReport.base === initialReport
      ? overrideReport.value
      : initialReport;

  const [tab, setTab] = useState<ProjectReportTabKey>(initialTab);
  const [projectId, setProjectId] = useState<string | null>(initialReport.filters.projectId);
  const [siteId, setSiteId] = useState<string | null>(initialReport.filters.siteId);
  const [periodId, setPeriodId] = useState<string | null>(initialReport.filters.periodId);
  const [fromDate, setFromDate] = useState<Dayjs | null>(() =>
    toDayjs(initialReport.filters.fromDate),
  );
  const [toDate, setToDate] = useState<Dayjs | null>(() => toDayjs(initialReport.filters.toDate));
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    setTab(initialTab);
    setProjectId(initialReport.filters.projectId);
    setSiteId(initialReport.filters.siteId);
    setPeriodId(initialReport.filters.periodId);
    setFromDate(toDayjs(initialReport.filters.fromDate));
    setToDate(toDayjs(initialReport.filters.toDate));
    setError(null);
  }, [initialReport, initialTab]);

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
    if (projects.length === 0 && !projectId) return;

    const current = report.filters;
    const unchanged =
      projectId === current.projectId &&
      siteId === current.siteId &&
      periodId === current.periodId &&
      parsedFrom.iso === current.fromDate &&
      parsedTo.iso === current.toDate;
    if (unchanged) return;

    const seq = ++requestSeq.current;
    void getProjectReport(company.id, {
      projectId,
      siteId,
      periodId,
      fromDate: parsedFrom.iso,
      toDate: parsedTo.iso,
    })
      .then((next) => {
        if (seq !== requestSeq.current) return;
        setOverrideReport({ base: initialReport, value: next });
        setError(null);
      })
      .catch((err: unknown) => {
        if (seq !== requestSeq.current) return;
        setError(err instanceof ApiError ? err.message : 'Could not load project report.');
      });
  }, [
    company.id,
    initialReport,
    parsedFrom.iso,
    parsedFrom.valid,
    parsedTo.iso,
    parsedTo.valid,
    periodId,
    projectId,
    projects.length,
    rangeInvalid,
    report.filters,
    siteId,
  ]);

  const periodSelectValue = periodId
    ? periodId
    : parsedFrom.iso || parsedTo.iso
      ? CUSTOM_PERIOD
      : ALL_VALUE;

  const projectInfo = report.project;
  const activeSites = projectInfo?.sites ?? [];

  const costEntryColumns: GridColDef<ProjectCostEntry>[] = useMemo(
    () => [
      {
        field: 'date',
        headerName: 'Date',
        width: 115,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      {
        field: 'sourceType',
        headerName: 'Source',
        width: 145,
        valueFormatter: (value: ProjectCostEntry['sourceType']) =>
          PROJECT_COST_SOURCE_LABELS[value] ?? value,
      },
      {
        field: 'documentNumber',
        headerName: 'Document #',
        width: 150,
        renderCell: ({ row }) =>
          projectInfo ? (
            <Link
              component={RouterLink}
              to={projectCostEntryPath(company.id, row, projectInfo.id)}
              underline="hover"
            >
              {row.documentNumber}
            </Link>
          ) : (
            row.documentNumber
          ),
      },
      {
        field: 'category',
        headerName: 'Category',
        width: 130,
        valueFormatter: (value: string) => categoryLabel(value),
      },
      {
        field: 'siteLabel',
        headerName: 'Site',
        width: 155,
        valueFormatter: (value: string | null) => value ?? 'Project-wide',
      },
      {
        field: 'partyName',
        headerName: 'Party / Payee',
        flex: 1,
        minWidth: 160,
        valueFormatter: (value: string | null) => value ?? '—',
      },
      {
        field: 'description',
        headerName: 'Description',
        flex: 1.2,
        minWidth: 190,
      },
      paiseColumn<ProjectCostEntry>('amountPaise', 'Amount'),
    ],
    [company.id, projectInfo],
  );

  const committedColumns: GridColDef<ProjectReportCommittedLineRow>[] = useMemo(
    () => [
      {
        field: 'invoiceDate',
        headerName: 'Date',
        width: 115,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      {
        field: 'billNumber',
        headerName: 'Bill #',
        width: 145,
        renderCell: ({ row }) => (
          <Link component={RouterLink} to={`/c/${company.id}/bills/${row.billId}`} underline="hover">
            {row.billNumber}
          </Link>
        ),
      },
      {
        field: 'status',
        headerName: 'Status',
        width: 115,
        valueFormatter: (value: ProjectReportCommittedLineRow['status']) =>
          BILL_STATUS_LABELS[value] ?? value,
      },
      { field: 'partyName', headerName: 'Supplier / Contractor', flex: 1, minWidth: 165 },
      {
        field: 'category',
        headerName: 'Category',
        width: 130,
        valueFormatter: (value: string) => categoryLabel(value),
      },
      {
        field: 'siteLabel',
        headerName: 'Site',
        width: 150,
        valueFormatter: (value: string | null) => value ?? 'Project-wide',
      },
      { field: 'ledgerName', headerName: 'Ledger', width: 150 },
      { field: 'description', headerName: 'Description', flex: 1, minWidth: 170 },
      paiseColumn<ProjectReportCommittedLineRow>('amountPaise', 'Committed'),
    ],
    [company.id],
  );

  const invoiceColumns: GridColDef<ProjectReportInvoiceRow>[] = useMemo(
    () => [
      {
        field: 'invoiceNumber',
        headerName: 'Invoice #',
        width: 140,
        renderCell: ({ row }) => (
          <Link component={RouterLink} to={`/c/${company.id}/invoices/${row.id}`} underline="hover">
            {row.invoiceNumber}
          </Link>
        ),
      },
      {
        field: 'invoiceDate',
        headerName: 'Date',
        width: 115,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      {
        field: 'billingMode',
        headerName: 'Mode',
        width: 125,
        valueFormatter: (value: ProjectReportInvoiceRow['billingMode']) =>
          INVOICE_BILLING_MODE_LABELS[value] ?? value,
      },
      {
        field: 'status',
        headerName: 'Status',
        width: 110,
        valueFormatter: (value: ProjectReportInvoiceRow['status']) =>
          INVOICE_STATUS_LABELS[value] ?? value,
      },
      {
        field: 'siteName',
        headerName: 'Site',
        width: 150,
        valueFormatter: (value: string | null) => value ?? 'Project-wide',
      },
      { field: 'partyName', headerName: 'Client', flex: 1, minWidth: 155 },
      paiseColumn<ProjectReportInvoiceRow>('subtotalPaise', 'Subtotal'),
      paiseColumn<ProjectReportInvoiceRow>('taxPaise', 'GST', 115),
      paiseColumn<ProjectReportInvoiceRow>('totalPaise', 'Total'),
      paiseColumn<ProjectReportInvoiceRow>('retentionHeldPaise', 'Retention held', 135),
      paiseColumn<ProjectReportInvoiceRow>('creditNotePaise', 'Credit notes', 130),
      paiseColumn<ProjectReportInvoiceRow>('receivedPaise', 'Received', 130),
      paiseColumn<ProjectReportInvoiceRow>('outstandingPaise', 'Outstanding', 135),
    ],
    [company.id],
  );

  const creditNoteColumns: GridColDef<ProjectReportCreditNoteRow>[] = useMemo(
    () => [
      { field: 'creditNoteNumber', headerName: 'Credit note #', width: 150 },
      {
        field: 'noteDate',
        headerName: 'Date',
        width: 115,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      {
        field: 'invoiceNumber',
        headerName: 'Invoice #',
        width: 140,
        renderCell: ({ row }) => (
          <Link
            component={RouterLink}
            to={`/c/${company.id}/invoices/${row.invoiceId}`}
            underline="hover"
          >
            {row.invoiceNumber}
          </Link>
        ),
      },
      { field: 'reason', headerName: 'Reason', flex: 1, minWidth: 200 },
      paiseColumn<ProjectReportCreditNoteRow>('amountPaise', 'Pre-tax'),
      paiseColumn<ProjectReportCreditNoteRow>('taxPaise', 'GST', 115),
      paiseColumn<ProjectReportCreditNoteRow>('totalPaise', 'Total'),
    ],
    [company.id],
  );

  const contractorBillColumns: GridColDef<ProjectReportContractorBillRow>[] = useMemo(
    () => [
      {
        field: 'supplierInvoiceNumber',
        headerName: 'Bill #',
        width: 140,
        renderCell: ({ row }) => (
          <Link component={RouterLink} to={`/c/${company.id}/bills/${row.billId}`} underline="hover">
            {row.supplierInvoiceNumber}
          </Link>
        ),
      },
      {
        field: 'invoiceDate',
        headerName: 'Date',
        width: 110,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      { field: 'partyName', headerName: 'Contractor', flex: 1, minWidth: 165 },
      {
        field: 'partyType',
        headerName: 'Type',
        width: 140,
        valueFormatter: (value: ProjectReportContractorBillRow['partyType']) => partyTypeLabel(value),
      },
      {
        field: 'siteLabels',
        headerName: 'Site(s)',
        width: 155,
        valueFormatter: (value: string[]) => (value?.length ? value.join(', ') : 'Project-wide'),
      },
      paiseColumn<ProjectReportContractorBillRow>('grossTotalPaise', 'Gross', 125),
      paiseColumn<ProjectReportContractorBillRow>('advanceRecoveryPaise', 'Adv. recovery', 125),
      paiseColumn<ProjectReportContractorBillRow>('retentionHeldPaise', 'Retention', 120),
      paiseColumn<ProjectReportContractorBillRow>('recoveryPaise', 'Recoveries', 120),
      paiseColumn<ProjectReportContractorBillRow>('otherDeductionPaise', 'Other ded.', 120),
      paiseColumn<ProjectReportContractorBillRow>('tdsPaise', 'TDS', 110),
      paiseColumn<ProjectReportContractorBillRow>('netPayablePaise', 'Net payable', 130),
      paiseColumn<ProjectReportContractorBillRow>('paidPaise', 'Paid', 120),
      paiseColumn<ProjectReportContractorBillRow>('outstandingPaise', 'Outstanding', 130),
      paiseColumn<ProjectReportContractorBillRow>('retentionReleasedPaise', 'Ret. released', 125),
      paiseColumn<ProjectReportContractorBillRow>('retentionBalancePaise', 'Ret. balance', 125),
    ],
    [company.id],
  );

  const overheadColumns: GridColDef<ProjectOverheadAllocation>[] = useMemo(
    () => [
      {
        field: 'allocationDate',
        headerName: 'Date',
        width: 120,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      { field: 'description', headerName: 'Description', flex: 1, minWidth: 220 },
      { field: 'notes', headerName: 'Notes', flex: 1, minWidth: 180 },
      paiseColumn<ProjectOverheadAllocation>('amountPaise', 'Amount'),
    ],
    [],
  );

  const { summary, costs, budgetVariance, billing, contractorCosts, profitability } = report;

  return (
    <Container maxWidth="xl" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Project Reports"
          subtitle="Cost, billing, and margin breakdown across projects"
          actions={
            <ReportExportButtons
              company={company}
              report="project-reports"
              disabled={!report.project || rangeInvalid}
              params={{
                projectId: report.project?.id ?? report.filters.projectId,
                siteId: report.filters.siteId,
                periodId: report.filters.periodId,
                fromDate: report.filters.fromDate,
                toDate: report.filters.toDate,
              }}
            />
          }
        />
        <UnsyncedReportBanner companyId={company.id} />

        {/* Filter bar */}
        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 } }}>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            useFlexGap
            sx={{ alignItems: { md: 'center' }, flexWrap: 'wrap' }}
          >
            <TextField
              select
              label="Project"
              value={projectId ?? (projects[0]?.id ?? NONE_PROJECT)}
              disabled={projects.length === 0}
              onChange={(event) => {
                const next = event.target.value;
                if (next !== NONE_PROJECT) {
                  setProjectId(next);
                  setSiteId(null);
                }
              }}
              sx={{ width: { xs: '100%', md: 'auto' }, minWidth: { xs: 0, md: 250 }, maxWidth: '100%', flex: { md: 1.2 } }}
            >
              {projects.length === 0 ? (
                <MenuItem value={NONE_PROJECT}>No projects available</MenuItem>
              ) : (
                projects.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.code} · {p.name}
                  </MenuItem>
                ))
              )}
            </TextField>

            <TextField
              select
              label="Site"
              value={siteId ?? ALL_VALUE}
              disabled={!projectInfo}
              onChange={(event) =>
                setSiteId(event.target.value === ALL_VALUE ? null : event.target.value)
              }
              sx={{ width: { xs: '100%', md: 'auto' }, minWidth: { xs: 0, md: 210 }, maxWidth: '100%', flex: { md: 1 } }}
            >
              <MenuItem value={ALL_VALUE}>All sites</MenuItem>
              {activeSites.map((site) => (
                <MenuItem key={site.id} value={site.id}>
                  {site.code} · {site.name}
                </MenuItem>
              ))}
              <MenuItem value={UNASSIGNED_PROJECT_SITE_FILTER}>Project-wide (no site)</MenuItem>
            </TextField>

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
              sx={{ width: { xs: '100%', md: 'auto' }, minWidth: { xs: 0, md: 210 }, maxWidth: '100%', flex: { md: 1 } }}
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
              slotProps={{ textField: { label: 'From date', sx: { width: { xs: '100%', md: 'auto' }, minWidth: { xs: 0, md: 165 } } } }}
            />

            <DatePicker
              label="To date"
              value={toDate}
              onChange={(next) => {
                setPeriodId(null);
                setToDate(next);
              }}
              format="DD/MM/YYYY"
              slotProps={{ textField: { label: 'To date', sx: { width: { xs: '100%', md: 'auto' }, minWidth: { xs: 0, md: 165 } } } }}
            />

            <Button
              variant="outlined"
              onClick={() => {
                setSiteId(null);
                setPeriodId(null);
                setFromDate(null);
                setToDate(null);
              }}
            >
              Clear filters
            </Button>
          </Stack>
        </Paper>

        {rangeInvalid && (
          <Alert severity="warning">To date must be on or after From date.</Alert>
        )}
        {error && <Alert severity="error">{error}</Alert>}

        {!projectInfo ? (
          <Alert severity="info">
            No projects are visible to your account yet. Create a project or ask your administrator
            to assign you to one.
          </Alert>
        ) : (
          <>
            {/* Project metadata strip */}
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={2}
                sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, flexWrap: 'wrap' }}
              >
                <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <Typography variant="h6">
                    {projectInfo.code} · {projectInfo.name}
                  </Typography>
                  <Chip
                    size="small"
                    color={PROJECT_STATUS_COLORS[projectInfo.status]}
                    label={projectStatusLabel(projectInfo.status)}
                  />
                  {report.periodLabel && (
                    <Chip size="small" variant="outlined" label={report.periodLabel} />
                  )}
                  {projectInfo.clientName && (
                    <Typography variant="body2" color="text.secondary">
                      Client: {projectInfo.clientName}
                    </Typography>
                  )}
                  {projectInfo.managerName && (
                    <Typography variant="body2" color="text.secondary">
                      Manager: {projectInfo.managerName}
                    </Typography>
                  )}
                </Stack>
                <Button
                  component={RouterLink}
                  to={`/c/${company.id}/projects/${projectInfo.id}`}
                  variant="outlined"
                  size="small"
                  endIcon={<OpenInNewIcon />}
                >
                  Open project
                </Button>
              </Stack>
            </Paper>

            {/* Plain-English summary strip */}
            <ReportSummaryStrip
              headline={`In plain English: Against a ${formatPaise(summary.effectiveContractValuePaise)} contract for ${projectInfo.name}, ${formatPaise(summary.totalCostsPaise)} in costs and ${formatPaise(summary.billedRevenuePaise)} in client billing yield a ${formatPaise(summary.netMarginPaise)} net margin.`}
              cards={[
                {
                  label: 'Project contract value',
                  value: formatPaise(summary.effectiveContractValuePaise),
                },
                {
                  label: 'Costs recorded',
                  value: formatPaise(summary.totalCostsPaise),
                },
                {
                  label: 'Billed to client',
                  value: formatPaise(summary.billedRevenuePaise),
                },
                {
                  label: 'Current project margin',
                  value: formatPaise(summary.netMarginPaise),
                  tone: summary.netMarginPaise < 0 ? 'error.main' : 'success.main',
                },
              ]}
            />

            {/* Top summary KPI cards */}
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
                <SummaryStat
                  label="Effective contract value"
                  value={formatPaise(summary.effectiveContractValuePaise)}
                  hint={`Base ${formatPaise(summary.baseContractValuePaise)} + Variations ${formatPaise(summary.approvedVariationsPaise)}`}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
                <SummaryStat
                  label="Net billed revenue"
                  value={formatPaise(summary.billedRevenuePaise)}
                  hint={`Unbilled contract ${formatPaise(summary.unbilledContractPaise)}`}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
                <SummaryStat
                  label="Total project costs"
                  value={formatPaise(summary.totalCostsPaise)}
                  hint={`Direct ${formatPaise(summary.directCostsPaise)} + Overheads ${formatPaise(summary.allocatedOverheadsPaise)}`}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
                <SummaryStat
                  label="Net margin"
                  value={formatPaise(summary.netMarginPaise)}
                  tone={summary.netMarginPaise < 0 ? 'error.main' : 'success.main'}
                  hint={`Gross ${formatPaise(summary.grossMarginPaise)} · Margin ${formatPercent(summary.marginPercent)}`}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
                <SummaryStat
                  label="Contractor balance due"
                  value={formatPaise(summary.contractorOutstandingPaise)}
                  hint={`Net payable ${formatPaise(summary.contractorNetPayablePaise)} · Ret. bal. ${formatPaise(summary.contractorRetentionBalancePaise)}`}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
                <SummaryStat
                  label="Unbilled backlog"
                  value={formatPaise(summary.unbilledBacklogPaise)}
                  hint={`Committed bills ${formatPaise(summary.totalCommittedPaise)}`}
                />
              </Grid>
            </Grid>

            {/* 5 Report Pack Tabs */}
            <Paper variant="outlined">
              <Tabs
                value={tab}
                onChange={(_event, next: ProjectReportTabKey) => setTab(next)}
                aria-label="Project report sections"
                variant="scrollable"
                scrollButtons="auto"
                sx={{ borderBottom: 1, borderColor: 'divider', px: 2 }}
              >
                <Tab value="costs" label="Project & site costs" />
                <Tab value="variance" label="Budget variance" />
                <Tab value="billing" label="Client billing" />
                <Tab value="contractors" label="Contractor costs" />
                <Tab value="profitability" label="Profitability" />
              </Tabs>

              <Box sx={{ p: 3 }}>
                {/* Tab 1: Project & site costs */}
                {tab === 'costs' && (
                  <Stack spacing={3}>
                    <Grid container spacing={3}>
                      <Grid size={{ xs: 12, lg: 5 }}>
                        <Typography variant="h6" sx={{ mb: 1.5 }}>
                          Costs by category
                        </Typography>
                        <TableContainer component={Paper} variant="outlined">
                          <Table size="small" aria-label="Project costs by category">
                            <TableHead>
                              <TableRow>
                                <TableCell>Category</TableCell>
                                <TableCell align="right">Budget</TableCell>
                                <TableCell align="right">Actual</TableCell>
                                <TableCell align="right">Share</TableCell>
                                <TableCell align="right">Entries</TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {costs.categories.map((row) => (
                                <TableRow key={row.category}>
                                  <TableCell>{row.label}</TableCell>
                                  <TableCell align="right" sx={numSx}>
                                    {formatPaise(row.budgetPaise)}
                                  </TableCell>
                                  <TableCell align="right" sx={numSx}>
                                    {formatPaise(row.actualPaise)}
                                  </TableCell>
                                  <TableCell align="right" sx={numSx}>
                                    {formatPercent(row.sharePercent)}
                                  </TableCell>
                                  <TableCell align="right" sx={numSx}>
                                    {row.transactionCount}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                            <TableFooter>
                              <TableRow>
                                <TableCell sx={{ fontWeight: 700, color: 'text.primary' }}>
                                  Total direct costs
                                </TableCell>
                                <TableCell align="right" sx={boldNumSx}>
                                  {formatPaise(costs.totalBudgetPaise)}
                                </TableCell>
                                <TableCell align="right" sx={boldNumSx}>
                                  {formatPaise(costs.totalCostPaise)}
                                </TableCell>
                                <TableCell align="right" sx={boldNumSx}>
                                  {costs.totalCostPaise > 0 ? '100%' : '—'}
                                </TableCell>
                                <TableCell align="right" sx={boldNumSx}>
                                  {costs.transactionCount}
                                </TableCell>
                              </TableRow>
                            </TableFooter>
                          </Table>
                        </TableContainer>
                      </Grid>

                      <Grid size={{ xs: 12, lg: 7 }}>
                        <Typography variant="h6" sx={{ mb: 1.5 }}>
                          Costs by site
                        </Typography>
                        <TableContainer component={Paper} variant="outlined">
                          <Table size="small" aria-label="Project costs by site">
                            <TableHead>
                              <TableRow>
                                <TableCell>Site</TableCell>
                                <TableCell align="right">Labour</TableCell>
                                <TableCell align="right">Subcontractor</TableCell>
                                <TableCell align="right">Material</TableCell>
                                <TableCell align="right">Equipment</TableCell>
                                <TableCell align="right">Travel</TableCell>
                                <TableCell align="right">Other</TableCell>
                                <TableCell align="right">Total</TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {costs.bySite.length === 0 ? (
                                <TableRow>
                                  <TableCell colSpan={8}>
                                    <Typography variant="body2" color="text.secondary">
                                      No site breakdown for the current filter.
                                    </Typography>
                                  </TableCell>
                                </TableRow>
                              ) : (
                                costs.bySite.map((site) => (
                                  <TableRow key={site.siteId ?? 'unassigned'}>
                                    <TableCell>{site.siteLabel}</TableCell>
                                    <TableCell align="right" sx={numSx}>
                                      {formatPaise(site.byCategory.labour)}
                                    </TableCell>
                                    <TableCell align="right" sx={numSx}>
                                      {formatPaise(site.byCategory.subcontractor)}
                                    </TableCell>
                                    <TableCell align="right" sx={numSx}>
                                      {formatPaise(site.byCategory.material)}
                                    </TableCell>
                                    <TableCell align="right" sx={numSx}>
                                      {formatPaise(site.byCategory.equipment)}
                                    </TableCell>
                                    <TableCell align="right" sx={numSx}>
                                      {formatPaise(site.byCategory.travel)}
                                    </TableCell>
                                    <TableCell align="right" sx={numSx}>
                                      {formatPaise(site.byCategory.other)}
                                    </TableCell>
                                    <TableCell align="right" sx={boldNumSx}>
                                      {formatPaise(site.totalPaise)}
                                    </TableCell>
                                  </TableRow>
                                ))
                              )}
                            </TableBody>
                          </Table>
                        </TableContainer>
                      </Grid>
                    </Grid>

                    <Box>
                      <Typography variant="h6" sx={{ mb: 1.5 }}>
                        Project cost ledger ({costs.entries.length} entries)
                      </Typography>
                      <Paper variant="outlined">
                        <DataGrid
                          aria-label="Project cost entries"
                          rows={costs.entries}
                          columns={costEntryColumns}
                          disableVirtualization
                          disableRowSelectionOnClick
                          autoHeight
                          pageSizeOptions={[10, 25, 50]}
                          initialState={{ pagination: { paginationModel: { pageSize: 10 } } }}
                          sx={{ border: 0 }}
                        />
                      </Paper>
                    </Box>
                  </Stack>
                )}

                {/* Tab 2: Budget variance */}
                {tab === 'variance' && (
                  <Stack spacing={3}>
                    <Box>
                      <Typography variant="h6" sx={{ mb: 1.5 }}>
                        Budget vs actual &amp; committed variance
                      </Typography>
                      <TableContainer component={Paper} variant="outlined">
                        <Table size="small" aria-label="Budget variance table">
                          <TableHead>
                            <TableRow>
                              <TableCell>Category</TableCell>
                              <TableCell align="right">Budget</TableCell>
                              <TableCell align="right">Actual</TableCell>
                              <TableCell align="right">Committed</TableCell>
                              <TableCell align="right">Variance</TableCell>
                              <TableCell align="right">Variance %</TableCell>
                              <TableCell>Status</TableCell>
                              <TableCell align="right">Entries</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {budgetVariance.rows.map((row) => (
                              <TableRow key={row.category}>
                                <TableCell>{row.label}</TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(row.budgetPaise)}
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(row.actualPaise)}
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(row.committedPaise)}
                                </TableCell>
                                <TableCell
                                  align="right"
                                  sx={{
                                    ...numSx,
                                    color: row.variancePaise > 0 ? 'error.main' : 'text.primary',
                                  }}
                                >
                                  {formatPaise(row.variancePaise)}
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPercent(row.variancePercent)}
                                </TableCell>
                                <TableCell>
                                  <BudgetStatusChip row={row} />
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {row.transactionCount}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                          <TableFooter>
                            <TableRow>
                              <TableCell sx={{ fontWeight: 700, color: 'text.primary' }}>
                                {budgetVariance.total.label}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPaise(budgetVariance.total.budgetPaise)}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPaise(budgetVariance.total.actualPaise)}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPaise(budgetVariance.total.committedPaise)}
                              </TableCell>
                              <TableCell
                                align="right"
                                sx={{
                                  ...boldNumSx,
                                  color:
                                    budgetVariance.total.variancePaise > 0
                                      ? 'error.main'
                                      : 'text.primary',
                                }}
                              >
                                {formatPaise(budgetVariance.total.variancePaise)}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPercent(budgetVariance.total.variancePercent)}
                              </TableCell>
                              <TableCell>
                                <BudgetStatusChip row={budgetVariance.total} />
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {budgetVariance.total.transactionCount}
                              </TableCell>
                            </TableRow>
                          </TableFooter>
                        </Table>
                      </TableContainer>
                    </Box>

                    <Box>
                      <Typography variant="h6" sx={{ mb: 1.5 }}>
                        Committed unposted bills ({budgetVariance.committedBillCount} bills ·{' '}
                        {budgetVariance.committedLineCount} lines)
                      </Typography>
                      <Paper variant="outlined">
                        <DataGrid
                          aria-label="Committed unposted bills"
                          rows={budgetVariance.committedLines}
                          columns={committedColumns}
                          disableVirtualization
                          disableRowSelectionOnClick
                          autoHeight
                          pageSizeOptions={[10, 25]}
                          initialState={{ pagination: { paginationModel: { pageSize: 10 } } }}
                          sx={{ border: 0 }}
                        />
                      </Paper>
                    </Box>
                  </Stack>
                )}

                {/* Tab 3: Client billing */}
                {tab === 'billing' && (
                  <Stack spacing={3}>
                    <Grid container spacing={2}>
                      <Grid size={{ xs: 6, md: 3 }}>
                        <SummaryStat
                          label="Gross billed subtotal"
                          value={formatPaise(billing.grossBilledSubtotalPaise)}
                          hint={`${billing.postedCount} posted invoice(s) · GST ${formatPaise(billing.postedTaxPaise)}`}
                        />
                      </Grid>
                      <Grid size={{ xs: 6, md: 3 }}>
                        <SummaryStat
                          label="Less: Credit notes"
                          value={formatPaise(billing.creditNoteSubtotalPaise)}
                          hint={`${billing.creditNoteCount} credit note(s) · Net ${formatPaise(billing.netBilledRevenuePaise)}`}
                        />
                      </Grid>
                      <Grid size={{ xs: 6, md: 3 }}>
                        <SummaryStat
                          label="Retention held & receivable"
                          value={formatPaise(billing.postedRetentionHeldPaise)}
                          hint={`Outstanding ${formatPaise(billing.postedOutstandingPaise)} · Received ${formatPaise(billing.postedReceivedPaise)}`}
                        />
                      </Grid>
                      <Grid size={{ xs: 6, md: 3 }}>
                        <SummaryStat
                          label="Unposted drafts & pending"
                          value={formatPaise(billing.unpostedSubtotalPaise)}
                          hint={`${billing.unpostedCount} unposted invoice(s) · Total ${formatPaise(billing.unpostedTotalPaise)}`}
                        />
                      </Grid>
                    </Grid>

                    <Grid container spacing={3}>
                      <Grid size={{ xs: 12, lg: 5 }}>
                        <Typography variant="h6" sx={{ mb: 1.5 }}>
                          Unbilled backlog
                        </Typography>
                        <TableContainer component={Paper} variant="outlined">
                          <Table size="small" aria-label="Unbilled backlog summary">
                            <TableHead>
                              <TableRow>
                                <TableCell>Backlog stream</TableCell>
                                <TableCell align="right">Items</TableCell>
                                <TableCell align="right">Pre-tax amount</TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              <TableRow>
                                <TableCell>Billable costs ready to bill</TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {billing.unbilledBacklog.billableCostsCount}
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(billing.unbilledBacklog.billableCostsPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Approved agreed-rate work entries</TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {billing.unbilledBacklog.agreedRateCount}
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(billing.unbilledBacklog.agreedRatePaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Approved contract milestones</TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {billing.unbilledBacklog.milestonesCount}
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(billing.unbilledBacklog.milestonesPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Approved variations</TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {billing.unbilledBacklog.variationsCount}
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(billing.unbilledBacklog.variationsPaise)}
                                </TableCell>
                              </TableRow>
                            </TableBody>
                            <TableFooter>
                              <TableRow>
                                <TableCell sx={{ fontWeight: 700, color: 'text.primary' }}>
                                  Total unbilled backlog
                                </TableCell>
                                <TableCell align="right" sx={boldNumSx}>
                                  {billing.unbilledBacklog.totalCount}
                                </TableCell>
                                <TableCell align="right" sx={boldNumSx}>
                                  {formatPaise(billing.unbilledBacklog.totalPaise)}
                                </TableCell>
                              </TableRow>
                            </TableFooter>
                          </Table>
                        </TableContainer>
                      </Grid>

                      <Grid size={{ xs: 12, lg: 7 }}>
                        <Typography variant="h6" sx={{ mb: 1.5 }}>
                          Posted billing by mode
                        </Typography>
                        <TableContainer component={Paper} variant="outlined">
                          <Table size="small" aria-label="Billing by mode">
                            <TableHead>
                              <TableRow>
                                <TableCell>Billing mode</TableCell>
                                <TableCell align="right">Invoices</TableCell>
                                <TableCell align="right">Subtotal</TableCell>
                                <TableCell align="right">Markup</TableCell>
                                <TableCell align="right">GST</TableCell>
                                <TableCell align="right">Total</TableCell>
                                <TableCell align="right">Retention held</TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {billing.byBillingMode.length === 0 ? (
                                <TableRow>
                                  <TableCell colSpan={7}>
                                    <Typography variant="body2" color="text.secondary">
                                      No posted invoices match the current filter.
                                    </Typography>
                                  </TableCell>
                                </TableRow>
                              ) : (
                                billing.byBillingMode.map((row) => (
                                  <TableRow key={row.billingMode}>
                                    <TableCell>{row.label}</TableCell>
                                    <TableCell align="right" sx={numSx}>
                                      {row.invoiceCount}
                                    </TableCell>
                                    <TableCell align="right" sx={numSx}>
                                      {formatPaise(row.subtotalPaise)}
                                    </TableCell>
                                    <TableCell align="right" sx={numSx}>
                                      {formatPaise(row.markupPaise)}
                                    </TableCell>
                                    <TableCell align="right" sx={numSx}>
                                      {formatPaise(row.taxPaise)}
                                    </TableCell>
                                    <TableCell align="right" sx={boldNumSx}>
                                      {formatPaise(row.totalPaise)}
                                    </TableCell>
                                    <TableCell align="right" sx={numSx}>
                                      {formatPaise(row.retentionHeldPaise)}
                                    </TableCell>
                                  </TableRow>
                                ))
                              )}
                            </TableBody>
                          </Table>
                        </TableContainer>
                      </Grid>
                    </Grid>

                    <Box>
                      <Typography variant="h6" sx={{ mb: 1.5 }}>
                        Project invoices ({billing.invoices.length})
                      </Typography>
                      <Paper variant="outlined">
                        <DataGrid
                          aria-label="Project invoices"
                          rows={billing.invoices}
                          columns={invoiceColumns}
                          disableVirtualization
                          disableRowSelectionOnClick
                          autoHeight
                          pageSizeOptions={[10, 25]}
                          initialState={{ pagination: { paginationModel: { pageSize: 10 } } }}
                          sx={{ border: 0 }}
                        />
                      </Paper>
                    </Box>

                    {billing.creditNotes.length > 0 && (
                      <Box>
                        <Typography variant="h6" sx={{ mb: 1.5 }}>
                          Linked credit notes ({billing.creditNotes.length})
                        </Typography>
                        <Paper variant="outlined">
                          <DataGrid
                            aria-label="Project credit notes"
                            rows={billing.creditNotes}
                            columns={creditNoteColumns}
                            disableVirtualization
                            disableRowSelectionOnClick
                            autoHeight
                            pageSizeOptions={[10, 25]}
                            initialState={{ pagination: { paginationModel: { pageSize: 10 } } }}
                            sx={{ border: 0 }}
                          />
                        </Paper>
                      </Box>
                    )}
                  </Stack>
                )}

                {/* Tab 4: Contractor costs */}
                {tab === 'contractors' && (
                  <Stack spacing={3}>
                    <Grid container spacing={2}>
                      <Grid size={{ xs: 6, md: 3 }}>
                        <SummaryStat
                          label="Contractor gross billed"
                          value={formatPaise(contractorCosts.totals.grossTotalPaise)}
                          hint={`${contractorCosts.totals.billCount} posted bill(s) · Pre-tax ${formatPaise(contractorCosts.totals.subtotalPaise)}`}
                        />
                      </Grid>
                      <Grid size={{ xs: 6, md: 3 }}>
                        <SummaryStat
                          label="Total deductions & TDS"
                          value={formatPaise(
                            contractorCosts.totals.totalDeductionsPaise +
                            contractorCosts.totals.tdsPaise,
                          )}
                          hint={`Adv. ${formatPaise(contractorCosts.totals.advanceRecoveryPaise)} · Ret. ${formatPaise(contractorCosts.totals.retentionHeldPaise)} · TDS ${formatPaise(contractorCosts.totals.tdsPaise)}`}
                        />
                      </Grid>
                      <Grid size={{ xs: 6, md: 3 }}>
                        <SummaryStat
                          label="Contractor net payable"
                          value={formatPaise(contractorCosts.totals.netPayablePaise)}
                          hint={`Paid ${formatPaise(contractorCosts.totals.paidPaise)} · Outstanding ${formatPaise(contractorCosts.totals.outstandingPaise)}`}
                        />
                      </Grid>
                      <Grid size={{ xs: 6, md: 3 }}>
                        <SummaryStat
                          label="Payable retention balance"
                          value={formatPaise(contractorCosts.totals.retentionBalancePaise)}
                          hint={`Held ${formatPaise(contractorCosts.totals.retentionHeldPaise)} · Released ${formatPaise(contractorCosts.totals.retentionReleasedPaise)}`}
                        />
                      </Grid>
                    </Grid>

                    <Box>
                      <Typography variant="h6" sx={{ mb: 1.5 }}>
                        Summary by contractor
                      </Typography>
                      <TableContainer component={Paper} variant="outlined">
                        <Table size="small" aria-label="Contractor summary">
                          <TableHead>
                            <TableRow>
                              <TableCell>Contractor</TableCell>
                              <TableCell>Type</TableCell>
                              <TableCell align="right">Bills</TableCell>
                              <TableCell align="right">Gross</TableCell>
                              <TableCell align="right">Adv. recovery</TableCell>
                              <TableCell align="right">Retention held</TableCell>
                              <TableCell align="right">Recoveries</TableCell>
                              <TableCell align="right">Other ded.</TableCell>
                              <TableCell align="right">TDS</TableCell>
                              <TableCell align="right">Net payable</TableCell>
                              <TableCell align="right">Paid</TableCell>
                              <TableCell align="right">Outstanding</TableCell>
                              <TableCell align="right">Ret. released</TableCell>
                              <TableCell align="right">Ret. balance</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {contractorCosts.byContractor.length === 0 ? (
                              <TableRow>
                                <TableCell colSpan={14}>
                                  <Typography variant="body2" color="text.secondary">
                                    No posted labour contractor or subcontractor bills match the
                                    current filter.
                                  </Typography>
                                </TableCell>
                              </TableRow>
                            ) : (
                              contractorCosts.byContractor.map((row) => (
                                <TableRow key={row.partyId}>
                                  <TableCell>{row.partyName}</TableCell>
                                  <TableCell>{partyTypeLabel(row.partyType)}</TableCell>
                                  <TableCell align="right" sx={numSx}>
                                    {row.billCount}
                                  </TableCell>
                                  <TableCell align="right" sx={numSx}>
                                    {formatPaise(row.grossTotalPaise)}
                                  </TableCell>
                                  <TableCell align="right" sx={numSx}>
                                    {formatPaise(row.advanceRecoveryPaise)}
                                  </TableCell>
                                  <TableCell align="right" sx={numSx}>
                                    {formatPaise(row.retentionHeldPaise)}
                                  </TableCell>
                                  <TableCell align="right" sx={numSx}>
                                    {formatPaise(row.recoveryPaise)}
                                  </TableCell>
                                  <TableCell align="right" sx={numSx}>
                                    {formatPaise(row.otherDeductionPaise)}
                                  </TableCell>
                                  <TableCell align="right" sx={numSx}>
                                    {formatPaise(row.tdsPaise)}
                                  </TableCell>
                                  <TableCell align="right" sx={boldNumSx}>
                                    {formatPaise(row.netPayablePaise)}
                                  </TableCell>
                                  <TableCell align="right" sx={numSx}>
                                    {formatPaise(row.paidPaise)}
                                  </TableCell>
                                  <TableCell align="right" sx={boldNumSx}>
                                    {formatPaise(row.outstandingPaise)}
                                  </TableCell>
                                  <TableCell align="right" sx={numSx}>
                                    {formatPaise(row.retentionReleasedPaise)}
                                  </TableCell>
                                  <TableCell align="right" sx={numSx}>
                                    {formatPaise(row.retentionBalancePaise)}
                                  </TableCell>
                                </TableRow>
                              ))
                            )}
                          </TableBody>
                          <TableFooter>
                            <TableRow>
                              <TableCell colSpan={2} sx={{ fontWeight: 700, color: 'text.primary' }}>
                                Total contractor costs
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {contractorCosts.totals.billCount}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPaise(contractorCosts.totals.grossTotalPaise)}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPaise(contractorCosts.totals.advanceRecoveryPaise)}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPaise(contractorCosts.totals.retentionHeldPaise)}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPaise(contractorCosts.totals.recoveryPaise)}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPaise(contractorCosts.totals.otherDeductionPaise)}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPaise(contractorCosts.totals.tdsPaise)}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPaise(contractorCosts.totals.netPayablePaise)}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPaise(contractorCosts.totals.paidPaise)}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPaise(contractorCosts.totals.outstandingPaise)}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPaise(contractorCosts.totals.retentionReleasedPaise)}
                              </TableCell>
                              <TableCell align="right" sx={boldNumSx}>
                                {formatPaise(contractorCosts.totals.retentionBalancePaise)}
                              </TableCell>
                            </TableRow>
                          </TableFooter>
                        </Table>
                      </TableContainer>
                    </Box>

                    <Box>
                      <Typography variant="h6" sx={{ mb: 1.5 }}>
                        Contractor bills ({contractorCosts.bills.length})
                      </Typography>
                      <Paper variant="outlined">
                        <DataGrid
                          aria-label="Contractor bills"
                          rows={contractorCosts.bills}
                          columns={contractorBillColumns}
                          disableVirtualization
                          disableRowSelectionOnClick
                          autoHeight
                          pageSizeOptions={[10, 25]}
                          initialState={{ pagination: { paginationModel: { pageSize: 10 } } }}
                          sx={{ border: 0 }}
                        />
                      </Paper>
                    </Box>
                  </Stack>
                )}

                {/* Tab 5: Profitability */}
                {tab === 'profitability' && (
                  <Stack spacing={3}>
                    <Grid container spacing={3}>
                      <Grid size={{ xs: 12, lg: 7 }}>
                        <Typography variant="h6" sx={{ mb: 1.5 }}>
                          Project profitability statement
                        </Typography>
                        <TableContainer component={Paper} variant="outlined">
                          <Table size="small" aria-label="Project profitability statement">
                            <TableHead>
                              <TableRow>
                                <TableCell>Line item</TableCell>
                                <TableCell align="right">Amount / Ratio</TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              <TableRow>
                                <TableCell>Base contract value</TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(profitability.contractValuePaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Approved variations</TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(profitability.approvedVariationsPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell sx={{ fontWeight: 700 }}>
                                  Effective contract value
                                </TableCell>
                                <TableCell align="right" sx={boldNumSx}>
                                  {formatPaise(profitability.effectiveContractValuePaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>
                                  Gross billed revenue ({profitability.invoiceCount} posted
                                  invoice(s))
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(profitability.grossBilledPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>
                                  Less: Credit notes ({profitability.creditNoteCount})
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(profitability.creditNotesPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell sx={{ fontWeight: 700 }}>Net billed revenue</TableCell>
                                <TableCell align="right" sx={boldNumSx}>
                                  {formatPaise(profitability.billedRevenuePaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Unbilled contract value</TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(profitability.unbilledContractPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Direct project costs</TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(profitability.directCostsPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>
                                  Allocated overheads ({profitability.overheadCount})
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(profitability.allocatedOverheadsPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell sx={{ fontWeight: 700 }}>Total project costs</TableCell>
                                <TableCell align="right" sx={boldNumSx}>
                                  {formatPaise(profitability.totalCostsPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>
                                  Gross margin (before overheads ·{' '}
                                  {formatPercent(profitability.grossMarginPercent)})
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(profitability.grossMarginPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell sx={{ fontWeight: 700 }}>Net project margin</TableCell>
                                <TableCell
                                  align="right"
                                  sx={{
                                    ...boldNumSx,
                                    color:
                                      profitability.marginPaise < 0
                                        ? 'error.main'
                                        : 'success.main',
                                  }}
                                >
                                  {formatPaise(profitability.marginPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell sx={{ fontWeight: 700 }}>Net margin %</TableCell>
                                <TableCell align="right" sx={boldNumSx}>
                                  {formatPercent(profitability.marginPercent)}
                                </TableCell>
                              </TableRow>
                            </TableBody>
                          </Table>
                        </TableContainer>
                      </Grid>

                      <Grid size={{ xs: 12, lg: 5 }}>
                        <Typography variant="h6" sx={{ mb: 1.5 }}>
                          Variations &amp; contract adjustments
                        </Typography>
                        <TableContainer component={Paper} variant="outlined">
                          <Table size="small" aria-label="Project variations summary">
                            <TableHead>
                              <TableRow>
                                <TableCell>Variation status</TableCell>
                                <TableCell align="right">Count</TableCell>
                                <TableCell align="right">Amount</TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              <TableRow>
                                <TableCell>Approved &amp; unbilled</TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {profitability.variations.approvedUnbilledCount}
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(profitability.variations.approvedUnbilledPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Approved &amp; billed</TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {profitability.variations.billedCount}
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(profitability.variations.billedPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Pending approval (excluded)</TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {profitability.variations.pendingCount}
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(profitability.variations.pendingPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Rejected (excluded)</TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {profitability.variations.rejectedCount}
                                </TableCell>
                                <TableCell align="right" sx={numSx}>
                                  {formatPaise(profitability.variations.rejectedPaise)}
                                </TableCell>
                              </TableRow>
                            </TableBody>
                            <TableFooter>
                              <TableRow>
                                <TableCell sx={{ fontWeight: 700, color: 'text.primary' }}>
                                  Effective approved variations
                                </TableCell>
                                <TableCell align="right" sx={boldNumSx}>
                                  {profitability.variations.approvedUnbilledCount +
                                    profitability.variations.billedCount}
                                </TableCell>
                                <TableCell align="right" sx={boldNumSx}>
                                  {formatPaise(profitability.approvedVariationsPaise)}
                                </TableCell>
                              </TableRow>
                            </TableFooter>
                          </Table>
                        </TableContainer>
                      </Grid>
                    </Grid>

                    <Box>
                      <Typography variant="h6" sx={{ mb: 1.5 }}>
                        Allocated overheads ({profitability.overheads.length})
                      </Typography>
                      <Paper variant="outlined">
                        <DataGrid
                          aria-label="Allocated project overheads"
                          rows={profitability.overheads}
                          columns={overheadColumns}
                          disableVirtualization
                          disableRowSelectionOnClick
                          autoHeight
                          pageSizeOptions={[10, 25]}
                          initialState={{ pagination: { paginationModel: { pageSize: 10 } } }}
                          sx={{ border: 0 }}
                        />
                      </Paper>
                    </Box>
                  </Stack>
                )}
              </Box>
            </Paper>
          </>
        )}
      </Stack>
    </Container>
  );
}
