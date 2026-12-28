import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
  useSearchParams,
} from 'react-router';
import type { Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AssessmentOutlinedIcon from '@mui/icons-material/AssessmentOutlined';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import PersonRemoveIcon from '@mui/icons-material/PersonRemove';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  can,
  collectNonBillableProjectItems,
  computeApprovedVariationsPaise,
  effectiveContractValuePaise,
  formatIsoDate,
  formatPaise,
  formatProjectBillingMarkup,
  PROJECT_COST_CATEGORIES,
  PROJECT_COST_SOURCE_LABELS,
  PROJECT_STATUSES,
  projectCostCategoryLabel,
  roleLabel,
  UNASSIGNED_PROJECT_SITE_FILTER,
  validateProjectSite,
  type AuditEntry,
  type BankAccount,
  type BillSummary,
  type Material,
  type CompanySummary,
  type Ledger,
  type LedgerGroup,
  type Party,
  type PettyCashFundSummary,
  type ProjectCostCategory,
  type ProjectCostEntry,
  type ProjectCostReport,
  type ProjectDetail,
  type ProjectMember,
  type ProjectProfitabilityReport,
  type ProjectSite,
  type ProjectSiteInput,
  type ProjectStatus,
  type TaxCode,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  addProjectMember,
  ApiError,
  closeProject,
  createProjectSite,
  deleteProjectSite,
  getProjectCosts,
  removeProjectMember,
  reopenProject,
  updateProjectSite,
} from '../../api';
import { PageBreadcrumbs } from '../../components/PageBreadcrumbs';
import { UnsyncedReportBanner } from '../reports/UnsyncedReportBanner';
import { AgreedRateSection } from './AgreedRateSection';
import { AttendanceSection } from './AttendanceSection';
import { BudgetVsActualSection } from './BudgetVsActualSection';
import { MaterialsSection } from './MaterialsSection';
import { EquipmentHireSection } from './EquipmentHireSection';
import { MilestonesSection } from './MilestonesSection';
import { ProfitabilitySection } from './ProfitabilitySection';
import { ProjectPeriodBillingSection } from './ProjectPeriodBillingSection';
import { formatProjectDate, ProjectFormDialog, ProjectStatusChip } from './ProjectFormDialog';
import { VariationsSection } from './VariationsSection';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface ProjectData {
  company: CompanySummary;
  project: ProjectDetail;
  costs: ProjectCostReport;
  profitability: ProjectProfitabilityReport;
  /** Company members who can be assigned; empty when the viewer cannot edit the project. */
  people: ProjectMember[];
  customers: Party[];
  /** Active labour contractors and subcontractors for attendance. */
  contractors: Party[];
  /** Company material master (F5.06). */
  materials?: Material[];
  /** Active payable parties (suppliers, labour contractors, subcontractors, other). */
  suppliers?: Party[];
  /** Supplier bills a goods receipt can be linked to (empty without accounting access). */
  bills?: BillSummary[];
  /** Income ledgers for rate schedules and agreed-rate billing (F5.12). */
  incomeLedgers?: Ledger[];
  /** Expense ledgers for inline attendance billing. */
  expenseLedgers?: Ledger[];
  /** Asset ledgers (cash/bank & receivables) for recording client payments in period billing. */
  assetLedgers?: Ledger[];
  /** Chart of accounts groups for classifying bank/cash accounts. */
  ledgerGroups?: LedgerGroup[];
  /** Registered bank, cash, and petty cash accounts. */
  bankAccounts?: BankAccount[];
  /** Petty cash funds (custodians) for direct material purchases. */
  pettyCashFunds?: PettyCashFundSummary[];
  /** Company state code for GST preview in agreed-rate billing (F5.12). */
  companyStateCode?: string;
  /** Company tax codes for material defaults (F6.06). */
  taxCodes?: TaxCode[];
  history: AuditEntry[];
}

const ALL_FILTER = 'all';

export function projectCostEntryPath(
  companyId: string,
  entry: ProjectCostEntry,
  projectId?: string,
): string {
  const projectPrefix = projectId ? `/c/${companyId}/projects/${projectId}` : '';
  switch (entry.sourceType) {
    case 'bill':
    case 'debit_note':
      return `/c/${companyId}/bills/${entry.sourceId}`;
    case 'office_expense':
      return `/c/${companyId}/expenses/${entry.sourceId}`;
    case 'expense_claim':
      return `/c/${companyId}/claims/${entry.sourceId}`;
    case 'petty_cash':
      return `/c/${companyId}/petty-cash/${entry.sourceId}`;
    case 'voucher':
      return `/c/${companyId}/vouchers/${entry.sourceId}`;
    case 'material_issue':
      return `${projectPrefix}?tab=operations#materials-heading`;
    case 'equipment_hire':
      return `${projectPrefix}?tab=operations#equipment-heading`;
  }
}

type ProjectTab = 'overview' | 'billing' | 'operations' | 'setup';

const PROJECT_GUIDE_DISMISSED_KEY = 'ledgerworks.projectGuide.dismissed';

function readProjectGuideDismissed(): boolean {
  try {
    return window.localStorage.getItem(PROJECT_GUIDE_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeProjectGuideDismissed(dismissed: boolean): void {
  try {
    if (dismissed) {
      window.localStorage.setItem(PROJECT_GUIDE_DISMISSED_KEY, '1');
    } else {
      window.localStorage.removeItem(PROJECT_GUIDE_DISMISSED_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
}

const OPERATIONS_HASHES = new Set([
  '#materials-heading',
  '#equipment-heading',
  '#attendance-heading',
]);

function resolveProjectTab(tabParam: string | null, hash: string): ProjectTab {
  if (OPERATIONS_HASHES.has(hash)) return 'operations';
  if (
    tabParam === 'overview' ||
    tabParam === 'billing' ||
    tabParam === 'operations' ||
    tabParam === 'setup'
  ) {
    return tabParam;
  }
  return 'overview';
}

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

function resolvePickerIso(value: Dayjs | null): { valid: boolean; iso: string | null } {
  if (value === null) return { valid: true, iso: null };
  if (!value.isValid() || value.year() < 1900 || value.year() > 2100) {
    return { valid: false, iso: null };
  }
  return { valid: true, iso: value.format('YYYY-MM-DD') };
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" component="p">
        {label}
      </Typography>
      <Typography variant="body1" aria-label={label}>
        {value}
      </Typography>
    </Box>
  );
}

export function ProjectPage() {
  const {
    company,
    project,
    costs: initialCosts,
    profitability,
    people,
    customers,
    contractors,
    materials,
    suppliers,
    bills,
    incomeLedgers,
    expenseLedgers,
    assetLedgers,
    ledgerGroups,
    bankAccounts,
    pettyCashFunds,
    companyStateCode,
    taxCodes,
    history,
  } = useLoaderData() as ProjectData;
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const activeTab = resolveProjectTab(searchParams.get('tab'), location.hash);

  useEffect(() => {
    if (!location.hash) return;
    const targetId = location.hash.slice(1);
    const el = document.getElementById(targetId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [location.hash, activeTab]);

  function handleTabChange(next: ProjectTab) {
    navigate(`/c/${company.id}/projects/${project.id}?tab=${next}`);
  }

  const [personId, setPersonId] = useState('');
  const [guideDismissed, setGuideDismissed] = useState(readProjectGuideDismissed);

  function dismissProjectGuide() {
    setGuideDismissed(true);
    writeProjectGuideDismissed(true);
  }
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [editingProject, setEditingProject] = useState(false);
  const [confirmingClose, setConfirmingClose] = useState(false);
  const [siteDialogOpen, setSiteDialogOpen] = useState(false);
  const [editingSite, setEditingSite] = useState<ProjectSite | null>(null);
  const [deletingSite, setDeletingSite] = useState<ProjectSite | null>(null);
  const [reassignSiteId, setReassignSiteId] = useState('');
  const [deleteSiteError, setDeleteSiteError] = useState<string | null>(null);
  const [deletingSiteBusy, setDeletingSiteBusy] = useState(false);

  const [costSiteId, setCostSiteId] = useState<string | null>(null);
  const [costCategory, setCostCategory] = useState<ProjectCostCategory | null>(null);
  const [costFromDate, setCostFromDate] = useState<Dayjs | null>(null);
  const [costToDate, setCostToDate] = useState<Dayjs | null>(null);
  const [overrideCosts, setOverrideCosts] = useState<{
    base: ProjectCostReport;
    value: ProjectCostReport;
  } | null>(null);
  const [costError, setCostError] = useState<string | null>(null);
  const costRequestSeq = useRef(0);

  const activeCosts = overrideCosts?.base === initialCosts ? overrideCosts.value : initialCosts;

  const parsedCostFrom = resolvePickerIso(costFromDate);
  const parsedCostTo = resolvePickerIso(costToDate);
  const costRangeInvalid =
    parsedCostFrom.valid &&
    parsedCostTo.valid &&
    parsedCostFrom.iso !== null &&
    parsedCostTo.iso !== null &&
    parsedCostTo.iso < parsedCostFrom.iso;

  const hasCostFilters = Boolean(costSiteId || costCategory || costFromDate || costToDate);

  useEffect(() => {
    if (!parsedCostFrom.valid || !parsedCostTo.valid || costRangeInvalid) return;

    const current = activeCosts.filters;
    const unchanged =
      costSiteId === current.siteId &&
      costCategory === current.category &&
      parsedCostFrom.iso === current.fromDate &&
      parsedCostTo.iso === current.toDate;
    if (unchanged) return;

    const seq = ++costRequestSeq.current;
    void getProjectCosts(company.id, project.id, {
      siteId: costSiteId,
      category: costCategory,
      fromDate: parsedCostFrom.iso,
      toDate: parsedCostTo.iso,
    })
      .then((next) => {
        if (seq !== costRequestSeq.current) return;
        setOverrideCosts({ base: initialCosts, value: next });
        setCostError(null);
      })
      .catch((caught: unknown) => {
        if (seq !== costRequestSeq.current) return;
        setCostError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
      });
  }, [
    company.id,
    project.id,
    initialCosts,
    activeCosts.filters,
    costSiteId,
    costCategory,
    parsedCostFrom.valid,
    parsedCostFrom.iso,
    parsedCostTo.valid,
    parsedCostTo.iso,
    costRangeInvalid,
  ]);

  function clearCostFilters() {
    costRequestSeq.current += 1;
    setCostSiteId(null);
    setCostCategory(null);
    setCostFromDate(null);
    setCostToDate(null);
    setOverrideCosts(null);
    setCostError(null);
  }

  const costColumns = useMemo<GridColDef<ProjectCostEntry>[]>(
    () => [
      {
        field: 'date',
        headerName: 'Date',
        width: 115,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      {
        field: 'documentNumber',
        headerName: 'Document',
        width: 150,
      },
      {
        field: 'sourceType',
        headerName: 'Source',
        width: 140,
        valueFormatter: (value: ProjectCostEntry['sourceType']) =>
          PROJECT_COST_SOURCE_LABELS[value],
      },
      {
        field: 'category',
        headerName: 'Category',
        width: 145,
        renderCell: ({ row }) => (
          <Chip size="small" variant="outlined" label={projectCostCategoryLabel(row.category)} />
        ),
      },
      {
        field: 'siteLabel',
        headerName: 'Site',
        flex: 1,
        minWidth: 140,
        valueFormatter: (value: string | null) => value ?? 'Project-wide',
      },
      {
        field: 'partyName',
        headerName: 'Party / Employee',
        flex: 1,
        minWidth: 160,
        valueFormatter: (value: string | null) => value ?? '—',
      },
      {
        field: 'description',
        headerName: 'Description',
        flex: 1.4,
        minWidth: 190,
      },
      {
        field: 'amountPaise',
        headerName: 'Amount',
        type: 'number',
        width: 145,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatPaise(value ?? 0),
      },
    ],
    [],
  );

  const canEdit = can(company.role, 'projects', 'edit');
  const canManageTeam = can(company.role, 'projects', 'admin');
  const candidates = people.filter(
    (person) => !project.members.some((member) => member.userId === person.userId),
  );

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await revalidator.revalidate();
      return true;
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!personId) {
      setError('Choose a person to add.');
      return;
    }
    if (await run(() => addProjectMember(company.id, project.id, personId))) setPersonId('');
  }

  async function handleCloseProject() {
    if (await run(() => closeProject(company.id, project.id))) {
      setConfirmingClose(false);
    }
  }

  const approvedVariationsPaise = computeApprovedVariationsPaise(project.variations ?? []);
  const adjustedContractValuePaise = effectiveContractValuePaise(
    project.contractValuePaise,
    project.variations ?? [],
  );
  const budgetVariancePaise =
    project.contractValuePaise > 0 ? project.contractValuePaise - project.totalBudgetPaise : null;
  const currentMarginPaise =
    adjustedContractValuePaise > 0 ? adjustedContractValuePaise - activeCosts.totalCostPaise : null;

  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <Paper
          variant="outlined"
          component="header"
          aria-label="Project workspace header"
          sx={{
            position: 'sticky',
            top: 0,
            zIndex: (theme) => theme.zIndex.appBar - 1,
            px: { xs: 2, sm: 3 },
            pt: 2,
            pb: 0,
            bgcolor: 'background.paper',
          }}
        >
          <PageBreadcrumbs
            items={[
              { label: 'Overview', to: `/c/${company.id}` },
              { label: 'Projects', to: `/c/${company.id}/projects` },
              { label: project.name },
            ]}
          />
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-start' } }}
          >
            <Box sx={{ minWidth: 0 }}>
              <Stack
                direction="row"
                spacing={1.5}
                sx={{ alignItems: 'center', mb: 0.5, flexWrap: 'wrap' }}
              >
                <Button
                  size="small"
                  startIcon={<ArrowBackIcon />}
                  onClick={() => navigate(`/c/${company.id}/projects`)}
                >
                  All projects
                </Button>
                <Typography
                  variant="overline"
                  color="secondary"
                  component="p"
                  aria-label="Current company"
                  sx={{ m: 0 }}
                >
                  {company.legalName}
                </Typography>
              </Stack>
              <Stack
                direction="row"
                spacing={1.5}
                useFlexGap
                sx={{ alignItems: 'center', flexWrap: 'wrap' }}
              >
                <Typography variant="h4" component="h1">
                  {project.name}
                </Typography>
                <ProjectStatusChip status={project.status} ariaLabel="Project status" />
              </Stack>
              <PageHelpLine />
              <Stack direction="row" spacing={3} useFlexGap sx={{ flexWrap: 'wrap', mt: 1 }}>
                <Typography variant="body2" color="text.secondary" aria-label="Header client">
                  Client: <strong>{project.clientName ?? 'Internal'}</strong>
                </Typography>
                <Typography
                  variant="body2"
                  color="text.secondary"
                  aria-label="Header contract value"
                >
                  Contract:{' '}
                  <strong>
                    {adjustedContractValuePaise > 0 ? formatPaise(adjustedContractValuePaise) : '—'}
                  </strong>
                </Typography>
                <Typography variant="body2" color="text.secondary" aria-label="Header actual cost">
                  Actual cost: <strong>{formatPaise(activeCosts.totalCostPaise)}</strong>
                </Typography>
                <Typography
                  variant="body2"
                  color={
                    currentMarginPaise !== null && currentMarginPaise < 0
                      ? 'error.main'
                      : 'text.secondary'
                  }
                  aria-label="Header margin"
                >
                  Margin:{' '}
                  <strong>
                    {currentMarginPaise !== null ? formatPaise(currentMarginPaise) : '—'}
                  </strong>
                </Typography>
              </Stack>
            </Box>

            {(can(company.role, 'projects', 'view') ||
              canEdit ||
              can(company.role, 'accounting', 'view')) && (
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                {can(company.role, 'projects', 'view') && (
                  <Button
                    component={RouterLink}
                    to={`/c/${company.id}/project-reports?projectId=${project.id}`}
                    variant="outlined"
                    size="small"
                    startIcon={<AssessmentOutlinedIcon />}
                  >
                    Open in Project reports
                  </Button>
                )}
                {can(company.role, 'accounting', 'view') && (
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<ReceiptLongOutlinedIcon />}
                    onClick={() =>
                      navigate(
                        `/c/${company.id}/billable-costs?projectId=${project.id}&view=ready_to_bill`,
                      )
                    }
                  >
                    Billable costs
                  </Button>
                )}
                {canEdit && (
                  <>
                    <Button
                      variant="outlined"
                      size="small"
                      startIcon={<EditOutlinedIcon />}
                      disabled={busy}
                      onClick={() => setEditingProject(true)}
                    >
                      Edit project
                    </Button>
                    {project.status === 'closed' ? (
                      <Button
                        variant="contained"
                        size="small"
                        startIcon={<LockOpenOutlinedIcon />}
                        disabled={busy}
                        onClick={() => void run(() => reopenProject(company.id, project.id))}
                      >
                        Reopen project
                      </Button>
                    ) : (
                      <Button
                        variant="outlined"
                        size="small"
                        color="warning"
                        startIcon={<LockOutlinedIcon />}
                        disabled={busy}
                        onClick={() => setConfirmingClose(true)}
                      >
                        Close project
                      </Button>
                    )}
                  </>
                )}
              </Stack>
            )}
          </Stack>

          <Tabs
            value={activeTab}
            onChange={(_event, next: ProjectTab) => handleTabChange(next)}
            variant="scrollable"
            scrollButtons="auto"
            aria-label="Project sections"
            sx={{ mt: 1.5, borderTop: 1, borderColor: 'divider' }}
          >
            <Tab
              value="overview"
              label={
                <Tooltip
                  describeChild
                  placement="bottom"
                  title="Contract summary, Budget vs Actual, Profitability, and every cost booked to this project"
                  arrow
                >
                  <span>Overview &amp; Costs</span>
                </Tooltip>
              }
            />
            <Tab
              value="billing"
              label={
                <Tooltip
                  describeChild
                  placement="bottom"
                  title="Client milestones, extra work variations, and agreed-rate billing"
                  arrow
                >
                  <span>Billing &amp; Revenue</span>
                </Tooltip>
              }
            />
            <Tab
              value="operations"
              label={
                <Tooltip
                  describeChild
                  placement="bottom"
                  title="Daily labour attendance, site materials received/issued, and equipment hire"
                  arrow
                >
                  <span>Site Operations</span>
                </Tooltip>
              }
            />
            <Tab
              value="setup"
              label={
                <Tooltip
                  describeChild
                  placement="bottom"
                  title="Optional sub-sites (e.g. Tower A / B), assigned team members, and audit log"
                  arrow
                >
                  <span>Sub-sites, Team &amp; History</span>
                </Tooltip>
              }
            />
          </Tabs>
        </Paper>

        {!guideDismissed && (
          <Paper
            variant="outlined"
            role="region"
            aria-label="Project workspace guide"
            sx={{ p: 2, borderRadius: 1.5 }}
          >
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
            >
              <Stack spacing={1} sx={{ flex: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  New to this project workspace? Jump straight to what you need:
                </Typography>
                <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => handleTabChange('operations')}
                  >
                    Log labour attendance
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => handleTabChange('operations')}
                  >
                    Track site materials
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => handleTabChange('overview')}
                  >
                    Check profit &amp; budget
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => handleTabChange('billing')}
                  >
                    Record milestone / variation
                  </Button>
                </Stack>
              </Stack>
              <IconButton
                size="small"
                aria-label="Dismiss project guide"
                onClick={dismissProjectGuide}
                sx={{ alignSelf: { xs: 'flex-end', sm: 'flex-start' } }}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            </Stack>
          </Paper>
        )}

        {project.status === 'closed' && (
          <Alert severity="warning">
            This project is closed and cannot accept new costs. Existing transactions and reports
            remain available.
          </Alert>
        )}

        <UnsyncedReportBanner companyId={company.id} />

        {notice && (
          <Alert severity="success" onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        )}

        {error && <Alert severity="error">{error}</Alert>}

        {activeTab === 'overview' && (
          <Stack spacing={3} role="tabpanel" aria-label="Overview & Costs">
            <Paper variant="outlined" aria-label="Project details" sx={{ p: 3 }}>
              <Typography variant="h6" component="h2" sx={{ mb: 2 }}>
                Project details
              </Typography>
              <Grid container spacing={2.5}>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <DetailField label="Client" value={project.clientName ?? '—'} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <DetailField label="Location" value={project.location || '—'} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                  <DetailField
                    label="Project manager"
                    value={project.managerName ?? 'Unassigned'}
                  />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <DetailField
                    label="Contract value (base)"
                    value={
                      project.contractValuePaise > 0 ? formatPaise(project.contractValuePaise) : '—'
                    }
                  />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <DetailField label="Variations" value={formatPaise(approvedVariationsPaise)} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <DetailField
                    label="Effective contract value"
                    value={
                      adjustedContractValuePaise > 0 ? formatPaise(adjustedContractValuePaise) : '—'
                    }
                  />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <DetailField
                    label="Total budget"
                    value={
                      project.totalBudgetPaise > 0 ? formatPaise(project.totalBudgetPaise) : '—'
                    }
                  />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <DetailField label="Billing markup" value={formatProjectBillingMarkup(project)} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <DetailField label="Start date" value={formatProjectDate(project.startDate)} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <DetailField label="End date" value={formatProjectDate(project.endDate)} />
                </Grid>
                {project.notes && (
                  <Grid size={{ xs: 12 }}>
                    <DetailField label="Notes" value={project.notes} />
                  </Grid>
                )}
              </Grid>
            </Paper>

            <Paper variant="outlined" aria-label="Project budget">
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1}
                sx={{
                  px: 3,
                  pt: 2.5,
                  pb: 1.5,
                  justifyContent: 'space-between',
                  alignItems: { sm: 'baseline' },
                }}
              >
                <Typography variant="h6" component="h2">
                  Budget by cost category
                </Typography>
                {budgetVariancePaise !== null && (
                  <Typography
                    variant="body2"
                    color={budgetVariancePaise < 0 ? 'error.main' : 'text.secondary'}
                  >
                    {budgetVariancePaise >= 0
                      ? `Estimated margin vs contract: ${formatPaise(budgetVariancePaise)}`
                      : `Budget exceeds contract by ${formatPaise(Math.abs(budgetVariancePaise))}`}
                  </Typography>
                )}
              </Stack>
              <TableContainer>
                <Table size="small" aria-label="Budget by cost category">
                  <TableHead>
                    <TableRow>
                      <TableCell>Cost category</TableCell>
                      <TableCell align="right">Budget</TableCell>
                      <TableCell align="right">Share of budget</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {PROJECT_COST_CATEGORIES.map(({ value: category, label }) => {
                      const amount = project.budgets[category] ?? 0;
                      const share =
                        project.totalBudgetPaise > 0 && amount > 0
                          ? `${((amount / project.totalBudgetPaise) * 100).toFixed(1)}%`
                          : '—';
                      return (
                        <TableRow key={category}>
                          <TableCell>{label}</TableCell>
                          <TableCell align="right">{formatPaise(amount)}</TableCell>
                          <TableCell align="right">{share}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell sx={{ fontWeight: 600, color: 'text.primary' }}>
                        Total budget
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600, color: 'text.primary' }}>
                        {formatPaise(project.totalBudgetPaise)}
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600, color: 'text.primary' }}>
                        {project.totalBudgetPaise > 0 ? '100.0%' : '—'}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </TableContainer>
            </Paper>

            <Paper
              variant="outlined"
              component="section"
              aria-label="Project cost tracking"
              sx={{ overflow: 'hidden' }}
            >
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={2}
                sx={{
                  px: { xs: 2, sm: 3 },
                  pt: 2.5,
                  pb: 2,
                  justifyContent: 'space-between',
                  alignItems: { sm: 'flex-start' },
                }}
              >
                <Box>
                  <Typography variant="h6" component="h2">
                    Project cost tracking
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Posted costs collected across bills, debit notes, office expenses, TA/DA claims,
                    petty cash, and standalone vouchers.
                  </Typography>
                </Box>
                <Box sx={{ textAlign: { sm: 'right' } }}>
                  <Typography variant="caption" color="text.secondary" component="p">
                    Total actual cost
                  </Typography>
                  <Typography
                    variant="h5"
                    component="p"
                    aria-label="Total actual cost"
                    sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}
                  >
                    {formatPaise(activeCosts.totalCostPaise)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" component="p">
                    {activeCosts.transactionCount}{' '}
                    {activeCosts.transactionCount === 1 ? 'posted entry' : 'posted entries'}
                  </Typography>
                </Box>
              </Stack>

              <Box aria-label="Project cost filters" sx={{ px: 3, pb: 2 }}>
                <Grid container spacing={2} sx={{ alignItems: 'center' }}>
                  {project.sites.length >= 2 && (
                    <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                      <TextField
                        select
                        fullWidth
                        size="small"
                        label="Site"
                        value={costSiteId ?? ALL_FILTER}
                        onChange={(event) =>
                          setCostSiteId(
                            event.target.value === ALL_FILTER ? null : event.target.value,
                          )
                        }
                      >
                        <MenuItem value={ALL_FILTER}>All sites</MenuItem>
                        {project.sites.map((site) => (
                          <MenuItem key={site.id} value={site.id}>
                            {`${site.code} · ${site.name}`}
                          </MenuItem>
                        ))}
                        <MenuItem value={UNASSIGNED_PROJECT_SITE_FILTER}>
                          Project-wide (no site)
                        </MenuItem>
                      </TextField>
                    </Grid>
                  )}

                  <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
                    <TextField
                      select
                      fullWidth
                      size="small"
                      label="Cost category"
                      value={costCategory ?? ALL_FILTER}
                      onChange={(event) =>
                        setCostCategory(
                          event.target.value === ALL_FILTER
                            ? null
                            : (event.target.value as ProjectCostCategory),
                        )
                      }
                    >
                      <MenuItem value={ALL_FILTER}>All categories</MenuItem>
                      {PROJECT_COST_CATEGORIES.map((option) => (
                        <MenuItem key={option.value} value={option.value}>
                          {option.label}
                        </MenuItem>
                      ))}
                    </TextField>
                  </Grid>

                  <Grid size={{ xs: 12, sm: 6, lg: 2.5 }}>
                    <DatePicker
                      label="From date"
                      value={costFromDate}
                      onChange={(next) => setCostFromDate(next)}
                      format="DD/MM/YYYY"
                      slotProps={{ textField: { size: 'small', fullWidth: true } }}
                    />
                  </Grid>

                  <Grid size={{ xs: 12, sm: 6, lg: 2.5 }}>
                    <DatePicker
                      label="To date"
                      value={costToDate}
                      onChange={(next) => setCostToDate(next)}
                      format="DD/MM/YYYY"
                      slotProps={{ textField: { size: 'small', fullWidth: true } }}
                    />
                  </Grid>

                  {hasCostFilters && (
                    <Grid size={{ xs: 12, lg: 1 }}>
                      <Button variant="text" size="small" onClick={clearCostFilters}>
                        Clear filters
                      </Button>
                    </Grid>
                  )}
                </Grid>
              </Box>

              {costRangeInvalid && (
                <Alert severity="error" sx={{ mx: 3, mb: 2 }}>
                  From date must be on or before To date.
                </Alert>
              )}
              {costError && (
                <Alert severity="error" sx={{ mx: 3, mb: 2 }}>
                  {costError}
                </Alert>
              )}

              <Divider />

              <TableContainer>
                <Table size="small" aria-label="Costs by category">
                  <TableHead>
                    <TableRow>
                      <TableCell>Category</TableCell>
                      <TableCell align="right">Budget</TableCell>
                      <TableCell align="right">Actual cost</TableCell>
                      <TableCell align="right">Entries</TableCell>
                      <TableCell align="right">Share of cost</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {activeCosts.categories.map((cat) => (
                      <TableRow key={cat.category}>
                        <TableCell>{cat.label}</TableCell>
                        <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                          {formatPaise(cat.budgetPaise)}
                        </TableCell>
                        <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                          {formatPaise(cat.actualPaise)}
                        </TableCell>
                        <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                          {cat.transactionCount}
                        </TableCell>
                        <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                          {cat.sharePercent !== null ? `${cat.sharePercent.toFixed(1)}%` : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell sx={{ fontWeight: 600, color: 'text.primary' }}>Total</TableCell>
                      <TableCell
                        align="right"
                        sx={{
                          fontWeight: 600,
                          color: 'text.primary',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {formatPaise(activeCosts.totalBudgetPaise)}
                      </TableCell>
                      <TableCell
                        align="right"
                        sx={{
                          fontWeight: 600,
                          color: 'text.primary',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {formatPaise(activeCosts.totalCostPaise)}
                      </TableCell>
                      <TableCell
                        align="right"
                        sx={{
                          fontWeight: 600,
                          color: 'text.primary',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {activeCosts.transactionCount}
                      </TableCell>
                      <TableCell
                        align="right"
                        sx={{
                          fontWeight: 600,
                          color: 'text.primary',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {activeCosts.totalCostPaise > 0 ? '100.0%' : '—'}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </TableContainer>

              {activeCosts.bySite.length > 0 && (
                <>
                  <Divider />
                  <Typography
                    variant="subtitle2"
                    component="h3"
                    sx={{ px: 3, pt: 2, pb: 1, fontWeight: 600 }}
                  >
                    Costs by site
                  </Typography>
                  <TableContainer>
                    <Table size="small" aria-label="Costs by site">
                      <TableHead>
                        <TableRow>
                          <TableCell>Site</TableCell>
                          <TableCell align="right">Entries</TableCell>
                          <TableCell align="right">Actual cost</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {activeCosts.bySite.map((siteRow) => (
                          <TableRow key={siteRow.siteId ?? UNASSIGNED_PROJECT_SITE_FILTER}>
                            <TableCell>{siteRow.siteLabel}</TableCell>
                            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              {siteRow.transactionCount}
                            </TableCell>
                            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              {formatPaise(siteRow.totalPaise)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </>
              )}

              <Divider />
              <Box sx={{ py: 2 }}>
                <Typography
                  variant="subtitle2"
                  component="h3"
                  sx={{ px: 3, pb: 1, fontWeight: 600 }}
                >
                  Posted cost entries
                </Typography>
                <DataGrid
                  aria-label="Project cost entries"
                  rows={activeCosts.entries}
                  columns={costColumns}
                  autoHeight
                  disableVirtualization
                  disableRowSelectionOnClick
                  hideFooter={activeCosts.entries.length <= 50}
                  onRowClick={({ row }) =>
                    navigate(projectCostEntryPath(company.id, row, project.id))
                  }
                  localeText={{
                    noRowsLabel: hasCostFilters
                      ? 'No posted project costs match these filters.'
                      : 'No posted costs recorded for this project yet.',
                  }}
                  sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
                />
              </Box>
            </Paper>

            <BudgetVsActualSection
              budgets={project.budgets}
              entries={activeCosts.entries}
              entryPath={(entry) => projectCostEntryPath(company.id, entry, project.id)}
            />

            <ProfitabilitySection
              companyId={company.id}
              project={project}
              profitability={profitability}
              canAllocate={canEdit}
              onAllocated={() => revalidator.revalidate()}
            />
          </Stack>
        )}

        {activeTab === 'billing' && (
          <Stack spacing={3} role="tabpanel" aria-label="Billing & Revenue">
            <ProjectPeriodBillingSection
              companyId={company.id}
              companyCode={company.code}
              companyLegalName={company.legalName}
              project={project}
              customers={customers}
              incomeLedgers={incomeLedgers ?? []}
              assetLedgers={assetLedgers ?? []}
              companyStateCode={companyStateCode ?? ''}
              canView={can(company.role, 'accounting', 'view')}
              canBill={can(company.role, 'accounting', 'create')}
              canExport={can(company.role, 'accounting', 'export')}
              canRecordPayment={can(company.role, 'accounting', 'post')}
              onUpdated={() => void revalidator.revalidate()}
            />

            <MilestonesSection
              companyId={company.id}
              project={project}
              customers={customers}
              incomeLedgers={incomeLedgers ?? []}
              companyStateCode={companyStateCode ?? ''}
              canEdit={canEdit}
              canBill={can(company.role, 'accounting', 'create')}
              onUpdated={() => void revalidator.revalidate()}
            />

            <VariationsSection
              companyId={company.id}
              project={project}
              customers={customers}
              incomeLedgers={incomeLedgers ?? []}
              companyStateCode={companyStateCode ?? ''}
              canEdit={canEdit}
              canBill={can(company.role, 'accounting', 'create')}
              onUpdated={() => void revalidator.revalidate()}
            />

            <AgreedRateSection
              companyId={company.id}
              project={project}
              customers={customers}
              incomeLedgers={incomeLedgers ?? []}
              companyStateCode={companyStateCode ?? ''}
              canEdit={canEdit}
              canBill={can(company.role, 'accounting', 'create')}
              onUpdated={() => void revalidator.revalidate()}
            />

            {(() => {
              const nonBillableItems = collectNonBillableProjectItems(project);
              return (
                <Paper
                  variant="outlined"
                  component="section"
                  aria-label="Non-billable costs and activities"
                >
                  <Box sx={{ px: 3, pt: 2.5, pb: 1.5 }}>
                    <Typography variant="h6" component="h2">
                      Non-billable costs and activities
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Excluded from all client billing selections. Posted direct costs remain
                      included in project cost tracking and profitability.
                    </Typography>
                  </Box>
                  <Box sx={{ px: 3, pb: 3 }}>
                    <TableContainer>
                      <Table size="small" aria-label="Non-billable project work">
                        <TableHead>
                          <TableRow>
                            <TableCell>Date</TableCell>
                            <TableCell>Type</TableCell>
                            <TableCell>Site</TableCell>
                            <TableCell>Activity / description</TableCell>
                            <TableCell>Quantity / metric</TableCell>
                            <TableCell align="right">Direct cost</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {nonBillableItems.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={6}>
                                <Typography variant="body2" color="text.secondary">
                                  No non-billable project costs or activities recorded yet.
                                </Typography>
                              </TableCell>
                            </TableRow>
                          ) : (
                            nonBillableItems.map((item) => (
                              <TableRow key={item.id}>
                                <TableCell>{formatIsoDate(item.itemDate)}</TableCell>
                                <TableCell>{item.kindLabel}</TableCell>
                                <TableCell>{item.siteLabel}</TableCell>
                                <TableCell>{item.description}</TableCell>
                                <TableCell>{item.metricLabel}</TableCell>
                                <TableCell
                                  align="right"
                                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {item.amountPaise !== null ? formatPaise(item.amountPaise) : '—'}
                                </TableCell>
                              </TableRow>
                            ))
                          )}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Box>
                </Paper>
              );
            })()}
          </Stack>
        )}

        {activeTab === 'operations' && (
          <Stack spacing={3} role="tabpanel" aria-label="Site Operations">
            <AttendanceSection
              companyId={company.id}
              project={project}
              contractors={contractors ?? []}
              expenseLedgers={expenseLedgers ?? []}
              canRecord={canEdit}
              canBill={can(company.role, 'accounting', 'create')}
              onRecorded={() => revalidator.revalidate()}
            />

            <MaterialsSection
              companyId={company.id}
              project={project}
              materials={materials ?? []}
              suppliers={suppliers ?? []}
              assetLedgers={assetLedgers ?? []}
              ledgerGroups={ledgerGroups ?? []}
              bankAccounts={bankAccounts ?? []}
              pettyCashFunds={pettyCashFunds ?? []}
              bills={bills ?? []}
              taxCodes={taxCodes ?? []}
              canRecord={canEdit}
              onRecorded={() => revalidator.revalidate()}
            />

            <EquipmentHireSection
              companyId={company.id}
              project={project}
              suppliers={suppliers ?? []}
              bills={bills ?? []}
              canRecord={canEdit}
              onRecorded={() => revalidator.revalidate()}
            />
          </Stack>
        )}

        {activeTab === 'setup' && (
          <Stack spacing={3} role="tabpanel" aria-label="Sub-sites, Team & History">
            <Paper variant="outlined" aria-label="Project sites">
              <Stack
                direction="row"
                spacing={2}
                sx={{
                  px: 3,
                  pt: 2.5,
                  pb: 1.5,
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Box>
                  <Typography variant="h6" component="h2">
                    Sub-sites
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Optional — single-location projects work seamlessly without adding any
                    sub-sites. Add sub-sites only if this project has multiple blocks, phases, or
                    locations.
                  </Typography>
                </Box>
                {canEdit && (
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<AddIcon />}
                    disabled={busy}
                    onClick={() => {
                      setEditingSite(null);
                      setSiteDialogOpen(true);
                    }}
                  >
                    Add site
                  </Button>
                )}
              </Stack>

              {project.sites.length === 0 ? (
                <Typography color="text.secondary" sx={{ px: 3, pb: 2.5, pt: 0.5 }}>
                  No sub-sites added — single-location mode active.
                </Typography>
              ) : (
                <TableContainer>
                  <Table size="small" aria-label="Project sites table">
                    <TableHead>
                      <TableRow>
                        <TableCell>Code</TableCell>
                        <TableCell>Site</TableCell>
                        <TableCell>Location</TableCell>
                        <TableCell>Site manager</TableCell>
                        <TableCell>Status</TableCell>
                        {canEdit && <TableCell align="right">Actions</TableCell>}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {project.sites.map((site) => (
                        <TableRow key={site.id}>
                          <TableCell>{site.code}</TableCell>
                          <TableCell>{site.name}</TableCell>
                          <TableCell>{site.location || '—'}</TableCell>
                          <TableCell>{site.managerName ?? 'Unassigned'}</TableCell>
                          <TableCell>
                            <ProjectStatusChip status={site.status} />
                          </TableCell>
                          {canEdit && (
                            <TableCell align="right">
                              <Stack
                                direction="row"
                                spacing={0.5}
                                sx={{ justifyContent: 'flex-end' }}
                              >
                                <IconButton
                                  size="small"
                                  aria-label={`Edit site ${site.code}`}
                                  onClick={() => {
                                    setEditingSite(site);
                                    setSiteDialogOpen(true);
                                  }}
                                >
                                  <EditOutlinedIcon fontSize="small" />
                                </IconButton>
                                <IconButton
                                  size="small"
                                  color="error"
                                  aria-label={`Delete site ${site.code}`}
                                  disabled={busy}
                                  onClick={() => {
                                    const otherActive = project.sites.filter(
                                      (candidate) =>
                                        candidate.id !== site.id && candidate.status !== 'closed',
                                    );
                                    const mainSite = otherActive.find((candidate) =>
                                      candidate.code.toUpperCase().endsWith('-MAIN'),
                                    );
                                    setReassignSiteId(mainSite?.id ?? otherActive[0]?.id ?? '');
                                    setDeleteSiteError(null);
                                    setDeletingSite(site);
                                  }}
                                >
                                  <DeleteOutlineIcon fontSize="small" />
                                </IconButton>
                              </Stack>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </Paper>

            <Paper variant="outlined">
              <Typography variant="h6" component="h2" sx={{ px: 3, pt: 2.5 }}>
                Project team
              </Typography>
              {project.members.length === 0 ? (
                <Typography color="text.secondary" sx={{ px: 3, py: 2 }}>
                  Nobody is assigned to this project yet.
                </Typography>
              ) : (
                <List aria-label="Project team">
                  {project.members.map((member) => (
                    <ListItem
                      key={member.userId}
                      sx={{ px: 3 }}
                      secondaryAction={
                        canManageTeam && (
                          <IconButton
                            edge="end"
                            aria-label={`Remove ${member.displayName} from the project`}
                            disabled={busy}
                            onClick={() =>
                              run(() => removeProjectMember(company.id, project.id, member.userId))
                            }
                          >
                            <PersonRemoveIcon />
                          </IconButton>
                        )
                      }
                    >
                      <ListItemText
                        primary={member.displayName}
                        secondary={`${member.email} · ${roleLabel(member.role)}`}
                      />
                    </ListItem>
                  ))}
                </List>
              )}
              {canManageTeam && (
                <Stack
                  component="form"
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={2}
                  onSubmit={handleAdd}
                  sx={{ px: 3, pb: 3, pt: 1, alignItems: { sm: 'flex-start' } }}
                >
                  <TextField
                    select
                    label="Person"
                    value={personId}
                    onChange={(event) => setPersonId(event.target.value)}
                    sx={{ minWidth: { sm: 300 } }}
                    helperText={
                      candidates.length === 0 ? 'Everyone with access is already on the team.' : ' '
                    }
                  >
                    {candidates.map((person) => (
                      <MenuItem key={person.userId} value={person.userId}>
                        {person.displayName} ({roleLabel(person.role)})
                      </MenuItem>
                    ))}
                  </TextField>
                  <Button
                    type="submit"
                    variant="outlined"
                    disabled={busy}
                    sx={{ height: { sm: 56 } }}
                  >
                    Add to project
                  </Button>
                </Stack>
              )}
            </Paper>

            <RecordHistory entries={history} />
          </Stack>
        )}
      </Stack>

      <ProjectFormDialog
        companyId={company.id}
        open={editingProject}
        project={project}
        customers={customers}
        people={people}
        onClose={() => setEditingProject(false)}
        onSaved={() => {
          setEditingProject(false);
          void revalidator.revalidate();
        }}
      />

      <SiteFormDialog
        companyId={company.id}
        projectId={project.id}
        open={siteDialogOpen}
        site={editingSite}
        people={people}
        onClose={() => {
          setSiteDialogOpen(false);
          setEditingSite(null);
        }}
        onSaved={() => {
          setSiteDialogOpen(false);
          setEditingSite(null);
          void revalidator.revalidate();
        }}
      />

      <Dialog
        open={deletingSite !== null}
        onClose={deletingSiteBusy ? undefined : () => setDeletingSite(null)}
        maxWidth="sm"
        fullWidth
      >
        {deletingSite &&
          (() => {
            const otherActiveSites = project.sites.filter(
              (candidate) => candidate.id !== deletingSite.id && candidate.status !== 'closed',
            );
            return (
              <>
                <DialogTitle>Delete site {deletingSite.code}?</DialogTitle>
                <DialogContent>
                  <Stack spacing={2} sx={{ mt: 0.5 }}>
                    <DialogContentText>
                      Deleting{' '}
                      <strong>
                        {deletingSite.code} · {deletingSite.name}
                      </strong>{' '}
                      permanently removes this sub-site from the project.
                    </DialogContentText>
                    {otherActiveSites.length > 0 ? (
                      <TextField
                        select
                        fullWidth
                        label="Move existing entries to"
                        value={reassignSiteId}
                        onChange={(event) => setReassignSiteId(event.target.value)}
                        helperText="All attendance, bills, vouchers, materials, equipment, and petty cash entries on this site will be moved to the selected site before deletion."
                      >
                        {otherActiveSites.map((option) => (
                          <MenuItem key={option.id} value={option.id}>
                            {option.code} · {option.name}
                          </MenuItem>
                        ))}
                      </TextField>
                    ) : (
                      <Alert severity="info">
                        If this site has any linked entries, add another active site first so those
                        entries can be moved before deleting.
                      </Alert>
                    )}
                    {deleteSiteError && <Alert severity="error">{deleteSiteError}</Alert>}
                  </Stack>
                </DialogContent>
                <DialogActions>
                  <Button onClick={() => setDeletingSite(null)} disabled={deletingSiteBusy}>
                    Cancel
                  </Button>
                  <Button
                    variant="contained"
                    color="error"
                    disabled={deletingSiteBusy}
                    onClick={async () => {
                      const target = deletingSite;
                      setDeletingSiteBusy(true);
                      setDeleteSiteError(null);
                      try {
                        await deleteProjectSite(
                          company.id,
                          project.id,
                          target.id,
                          reassignSiteId || null,
                        );
                        setDeletingSite(null);
                        setNotice(
                          reassignSiteId
                            ? `Moved entries and deleted site ${target.code}.`
                            : `Site ${target.code} deleted.`,
                        );
                        await revalidator.revalidate();
                      } catch (caught) {
                        setDeleteSiteError(
                          caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE,
                        );
                      } finally {
                        setDeletingSiteBusy(false);
                      }
                    }}
                  >
                    Delete site
                  </Button>
                </DialogActions>
              </>
            );
          })()}
      </Dialog>

      <Dialog
        open={confirmingClose}
        onClose={busy ? undefined : () => setConfirmingClose(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Close project?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Closing <strong>{project.name}</strong> blocks new supplier bills, vouchers, office
            expenses, claims, petty cash vouchers, and advances from being tagged to this project or
            its sites. You can reopen the project later if needed.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmingClose(false)} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color="warning"
            disabled={busy}
            onClick={() => void handleCloseProject()}
          >
            Confirm close project
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
}

function SiteFormDialog({
  companyId,
  projectId,
  open,
  site,
  people,
  onClose,
  onSaved,
}: {
  companyId: string;
  projectId: string;
  open: boolean;
  site: ProjectSite | null;
  people: ProjectMember[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [saving, setSaving] = useState(false);

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="sm">
      {open && (
        <SiteFormContent
          key={`${site?.id ?? 'new'}-${site?.code ?? ''}-${site?.status ?? ''}`}
          companyId={companyId}
          projectId={projectId}
          site={site}
          people={people}
          saving={saving}
          setSaving={setSaving}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </Dialog>
  );
}

function SiteFormContent({
  companyId,
  projectId,
  site,
  people,
  saving,
  setSaving,
  onClose,
  onSaved,
}: {
  companyId: string;
  projectId: string;
  site: ProjectSite | null;
  people: ProjectMember[];
  saving: boolean;
  setSaving: (next: boolean) => void;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isEdit = Boolean(site);
  const [code, setCode] = useState(site?.code ?? '');
  const [name, setName] = useState(site?.name ?? '');
  const [location, setLocation] = useState(site?.location ?? '');
  const [managerUserId, setManagerUserId] = useState(site?.managerUserId ?? '');
  const [status, setStatus] = useState<ProjectStatus>(site?.status ?? 'active');
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input: ProjectSiteInput = {
      code,
      name,
      location,
      managerUserId: managerUserId || null,
      status,
    };
    const clientErrors = validateProjectSite(input);
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      if (site) {
        await updateProjectSite(companyId, projectId, site.id, input);
      } else {
        await createProjectSite(companyId, projectId, input);
      }
      onSaved();
    } catch (caught) {
      setErrors(
        caught instanceof ApiError
          ? { ...caught.fieldErrors, form: caught.message }
          : { form: UNREACHABLE_MESSAGE },
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Box component="form" onSubmit={handleSubmit} noValidate>
      <DialogTitle>{isEdit ? 'Edit site' : 'Add site'}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Site code"
              required
              autoFocus={!isEdit}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              error={Boolean(errors.code)}
              helperText={errors.code ?? 'For example SITE-A'}
              sx={{ width: { xs: '100%', sm: 200 } }}
            />
            <TextField
              label="Site name"
              required
              fullWidth
              value={name}
              onChange={(event) => setName(event.target.value)}
              error={Boolean(errors.name)}
              helperText={errors.name}
            />
          </Stack>
          <TextField
            label="Site location"
            fullWidth
            value={location}
            onChange={(event) => setLocation(event.target.value)}
            error={Boolean(errors.location)}
            helperText={errors.location}
          />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              select
              label="Site manager"
              fullWidth
              value={managerUserId}
              onChange={(event) => setManagerUserId(event.target.value)}
              error={Boolean(errors.managerUserId)}
              helperText={errors.managerUserId}
            >
              <MenuItem value="">Unassigned</MenuItem>
              {people.map((person) => (
                <MenuItem key={person.userId} value={person.userId}>
                  {person.displayName} ({roleLabel(person.role)})
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label="Site status"
              fullWidth
              value={status}
              onChange={(event) => setStatus(event.target.value as ProjectStatus)}
              error={Boolean(errors.status)}
              helperText={errors.status}
            >
              {PROJECT_STATUSES.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" variant="contained" disabled={saving}>
          {isEdit ? 'Save site' : 'Add site'}
        </Button>
      </DialogActions>
    </Box>
  );
}
