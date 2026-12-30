import { useMemo, useState } from 'react';
import { Link as RouterLink, useLoaderData, useNavigate } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import AddIcon from '@mui/icons-material/Add';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CloseIcon from '@mui/icons-material/Close';
import DescriptionIcon from '@mui/icons-material/Description';
import EngineeringIcon from '@mui/icons-material/Engineering';
import EventRepeatIcon from '@mui/icons-material/EventRepeat';
import GroupAddIcon from '@mui/icons-material/GroupAdd';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import PaymentsIcon from '@mui/icons-material/Payments';
import PlayCircleOutlineIcon from '@mui/icons-material/PlayCircleOutline';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import ReceiptIcon from '@mui/icons-material/Receipt';
import RequestQuoteIcon from '@mui/icons-material/RequestQuote';
import ScheduleIcon from '@mui/icons-material/Schedule';
import {
  can,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  type BankAccount,
  type BillSummary,
  type CompanyCashPosition,
  type CompanySummary,
  type FinancialYear,
  type InvoiceSummary,
  type Ledger,
  type Party,
  type Project,
  type RecurringBillReminder,
  type TaxCode,
  type TdsSectionConfig,
  type VoucherSummary,
} from '@ledgerworks/domain';
import { DailyWorkflowGuide } from '../../components/DailyWorkflowGuide';
import { GettingStartedDialog } from '../../components/GettingStartedDialog';
import { TaskChooserDialog } from '../../components/TaskChooserDialog';
import { CompanyHeader } from './CompanyHeader';

export interface CompanyOverviewData {
  company: CompanySummary;
  cashPosition: CompanyCashPosition | null;
  bills: BillSummary[];
  invoices: InvoiceSummary[];
  vouchers?: VoucherSummary[];
  projects: Project[];
  recurringReminders: RecurringBillReminder[];
  bankAccounts: BankAccount[];
  parties: Party[];
  ledgers: Ledger[];
  taxCodes: TaxCode[];
  tdsSections: TdsSectionConfig[];
  financialYears: FinancialYear[];
}

function setupDismissedKey(companyId: string): string {
  return `ledgerworks.setupStrip.dismissed.${companyId}`;
}

function readSetupDismissed(companyId: string): boolean {
  try {
    return window.localStorage.getItem(setupDismissedKey(companyId)) === '1';
  } catch {
    return false;
  }
}

function writeSetupDismissed(companyId: string, dismissed: boolean): void {
  try {
    if (dismissed) {
      window.localStorage.setItem(setupDismissedKey(companyId), '1');
    } else {
      window.localStorage.removeItem(setupDismissedKey(companyId));
    }
  } catch {
    // Ignore storage errors.
  }
}

function dailyGuideDismissedKey(companyId: string): string {
  return `ledgerworks.dailyGuide.dismissed.${companyId}`;
}

function readDailyGuideDismissed(companyId: string): boolean {
  try {
    return window.localStorage.getItem(dailyGuideDismissedKey(companyId)) === '1';
  } catch {
    return false;
  }
}

function writeDailyGuideDismissed(companyId: string, dismissed: boolean): void {
  try {
    if (dismissed) {
      window.localStorage.setItem(dailyGuideDismissedKey(companyId), '1');
    } else {
      window.localStorage.removeItem(dailyGuideDismissedKey(companyId));
    }
  } catch {
    // Ignore storage errors.
  }
}

function billOutstandingPaise(bill: BillSummary): number {
  const payable =
    bill.totalPaise -
    bill.tdsPaise -
    (bill.deductionsPaise ?? 0) +
    (bill.retentionReleasedPaise ?? 0);
  const settled = bill.paidPaise + bill.debitNotePaise + bill.nettedPaise;
  return Math.max(0, payable - settled);
}

function invoiceOutstandingPaise(invoice: InvoiceSummary): number {
  const collectible = invoice.totalPaise - invoice.retentionPaise + invoice.retentionReleasedPaise;
  const settled = invoice.receivedPaise + invoice.creditNotePaise + invoice.nettedPaise;
  return Math.max(0, collectible - settled);
}

export function CompanyOverviewPage() {
  const {
    company,
    cashPosition,
    bills,
    invoices,
    vouchers = [],
    projects,
    recurringReminders,
    bankAccounts,
    parties,
    ledgers,
    financialYears,
  } = useLoaderData() as CompanyOverviewData;
  const navigate = useNavigate();
  const base = `/c/${company.id}`;
  const today = todayInIndia();

  const [dismissed, setDismissed] = useState(() => readSetupDismissed(company.id));
  const [dailyGuideDismissed, setDailyGuideDismissed] = useState(() =>
    readDailyGuideDismissed(company.id),
  );
  const [taskChooserOpen, setTaskChooserOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [attendanceAnchor, setAttendanceAnchor] = useState<HTMLElement | null>(null);

  const canViewAccounting = can(company.role, 'accounting', 'view');
  const canCreateAccounting = can(company.role, 'accounting', 'create');
  const canViewProjects = can(company.role, 'projects', 'view');
  const canCreateProjects = can(company.role, 'projects', 'create');
  const isPm = false;

  const activeProjects = useMemo(
    () => projects.filter((project) => project.status === 'active'),
    [projects],
  );

  const draftBillsCount = useMemo(
    () => bills.filter((bill) => bill.status === 'draft').length,
    [bills],
  );
  const draftInvoicesCount = useMemo(
    () => invoices.filter((invoice) => invoice.status === 'draft').length,
    [invoices],
  );
  const draftVouchersCount = useMemo(
    () => vouchers.filter((voucher) => voucher.status === 'draft').length,
    [vouchers],
  );
  const totalDraftsCount = draftBillsCount + draftInvoicesCount + draftVouchersCount;

  const receivableStats = useMemo(() => {
    let totalPaise = 0;
    let openCount = 0;
    let overduePaise = 0;
    let overdueCount = 0;
    for (const invoice of invoices) {
      if (invoice.status !== 'posted') continue;
      const due = invoiceOutstandingPaise(invoice);
      if (due <= 0) continue;
      totalPaise += due;
      openCount += 1;
      if (invoice.dueDate < today) {
        overduePaise += due;
        overdueCount += 1;
      }
    }
    return { totalPaise, openCount, overduePaise, overdueCount };
  }, [invoices, today]);

  const payableStats = useMemo(() => {
    let totalPaise = 0;
    let openCount = 0;
    let overduePaise = 0;
    let overdueCount = 0;
    for (const bill of bills) {
      if (bill.status !== 'posted') continue;
      const due = billOutstandingPaise(bill);
      if (due <= 0) continue;
      totalPaise += due;
      openCount += 1;
      if (bill.dueDate < today) {
        overduePaise += due;
        overdueCount += 1;
      }
    }
    return { totalPaise, openCount, overduePaise, overdueCount };
  }, [bills, today]);

  const draftBills = useMemo(() => bills.filter((bill) => bill.status === 'draft'), [bills]);
  const draftInvoices = useMemo(
    () => invoices.filter((invoice) => invoice.status === 'draft'),
    [invoices],
  );
  const dueRecurring = useMemo(
    () => recurringReminders.filter((reminder) => reminder.kind === 'due'),
    [recurringReminders],
  );

  const setupItems = useMemo(() => {
    const defaultsReady = ledgers.length > 0 && financialYears.length > 0;
    return [
      {
        id: 'defaults',
        label: 'Starter Accounts & Financial Year defaults',
        done: defaultsReady,
        to: `${base}/ledgers`,
        actionLabel: 'Review Accounts',
      },
      {
        id: 'bank',
        label: 'Add a Bank or Cash account',
        done: bankAccounts.length > 0,
        to: `${base}/banking`,
        actionLabel: 'Add account',
      },
      {
        id: 'contact',
        label: 'Add your first Contact',
        done: parties.length > 0,
        to: `${base}/parties/new`,
        actionLabel: 'Add Contact',
      },
      {
        id: 'project',
        label: 'Create your first Project',
        done: projects.length > 0,
        to: `${base}/projects?new=1`,
        actionLabel: 'Add Project',
      },
    ];
  }, [
    bankAccounts.length,
    base,
    financialYears.length,
    ledgers.length,
    parties.length,
    projects.length,
  ]);

  const completedSetupCount = setupItems.filter((item) => item.done).length;
  const allSetupDone = completedSetupCount === setupItems.length;
  const showSetupStrip = canViewAccounting && !isPm && !allSetupDone;

  function handleDismissSetup(next: boolean) {
    setDismissed(next);
    writeSetupDismissed(company.id, next);
  }

  function handleDismissDailyGuide(next: boolean) {
    setDailyGuideDismissed(next);
    writeDailyGuideDismissed(company.id, next);
  }

  function handleAttendanceClick(event: React.MouseEvent<HTMLButtonElement>) {
    if (activeProjects.length === 1) {
      navigate(`${base}/projects/${activeProjects[0]!.id}`);
      return;
    }
    if (activeProjects.length === 0) {
      navigate(`${base}/projects?new=1`);
      return;
    }
    setAttendanceAnchor(event.currentTarget);
  }

  const cashTotalPaise =
    cashPosition?.totals.totalPaise ??
    bankAccounts.reduce((sum, account) => sum + (account.currentBalancePaise ?? 0), 0);

  const pendingCount =
    payableStats.overdueCount +
    receivableStats.overdueCount +
    dueRecurring.length +
    draftBills.length +
    draftInvoices.length;

  return (
    <Stack spacing={3}>
      <CompanyHeader
        company={company}
        title="Overview"
        subtitle="Daily balances, pending work, and one-click shortcuts for this company."
        actions={
          (showSetupStrip && dismissed) || dailyGuideDismissed ? (
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
              {showSetupStrip && dismissed && (
                <Button size="small" variant="outlined" onClick={() => handleDismissSetup(false)}>
                  Show setup checklist ({completedSetupCount}/{setupItems.length})
                </Button>
              )}
              {dailyGuideDismissed && (
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => handleDismissDailyGuide(false)}
                >
                  Show daily guide
                </Button>
              )}
            </Stack>
          ) : undefined
        }
      />

      {canViewAccounting && !isPm && totalDraftsCount > 0 && (
        <Alert
          severity="warning"
          role="status"
          variant="outlined"
          aria-label="Unposted drafts notice"
          sx={{ '& .MuiAlert-message': { width: '100%' } }}
        >
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.25}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Typography variant="body2">
              <strong>
                {totalDraftsCount} unposted draft{totalDraftsCount === 1 ? '' : 's'}
              </strong>{' '}
              — drafts are excluded from reports, Cash Position, and Receivable &amp; Payable until
              posted.
            </Typography>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
              {draftBillsCount > 0 && (
                <Button
                  component={RouterLink}
                  to={`${base}/bills?status=draft`}
                  size="small"
                  color="inherit"
                  variant="outlined"
                >
                  Bills ({draftBillsCount})
                </Button>
              )}
              {draftInvoicesCount > 0 && (
                <Button
                  component={RouterLink}
                  to={`${base}/invoices?status=draft`}
                  size="small"
                  color="inherit"
                  variant="outlined"
                >
                  Invoices ({draftInvoicesCount})
                </Button>
              )}
              {draftVouchersCount > 0 && (
                <Button
                  component={RouterLink}
                  to={`${base}/vouchers?status=draft`}
                  size="small"
                  color="inherit"
                  variant="outlined"
                >
                  Vouchers ({draftVouchersCount})
                </Button>
              )}
            </Stack>
          </Stack>
        </Alert>
      )}

      {/* Setup progress strip: visible until completed (or dismissed) */}
      {canViewAccounting && !isPm && !dismissed && (
        <Paper
          variant="outlined"
          sx={{
            p: { xs: 2, sm: 2.5 },
            borderColor: (theme) =>
              allSetupDone ? theme.palette.pastel.mintBorder : theme.palette.pastel.lavenderBorder,
            bgcolor: (theme) => (allSetupDone ? theme.palette.pastel.mint : 'background.paper'),
          }}
        >
          <Stack spacing={1.75}>
            <Stack
              direction="row"
              spacing={1}
              sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
            >
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700 }}>
                  {allSetupDone
                    ? 'Company setup ready'
                    : `Setup progress: ${completedSetupCount} of ${setupItems.length} ready`}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {allSetupDone
                    ? 'Starter Accounts, Bank/Cash, Contacts, and Projects are configured.'
                    : 'Starter Accounts and Financial Year were set up automatically. Complete the remaining basics below.'}
                </Typography>
              </Box>
              <IconButton
                size="small"
                aria-label="Dismiss setup checklist"
                onClick={() => handleDismissSetup(true)}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            </Stack>
            <LinearProgress
              variant="determinate"
              value={(completedSetupCount / setupItems.length) * 100}
              color={allSetupDone ? 'success' : 'primary'}
              aria-label="Company setup progress"
            />
            <Grid container spacing={1.5}>
              {setupItems.map((item) => (
                <Grid key={item.id} size={{ xs: 12, sm: 6, lg: 3 }}>
                  <Button
                    component={RouterLink}
                    to={item.to}
                    fullWidth
                    variant={item.done ? 'outlined' : 'contained'}
                    color={item.done ? 'success' : 'primary'}
                    size="small"
                    startIcon={
                      item.done ? (
                        <CheckCircleIcon fontSize="small" />
                      ) : (
                        <RadioButtonUncheckedIcon fontSize="small" />
                      )
                    }
                    sx={{
                      height: '100%',
                      justifyContent: 'flex-start',
                      textAlign: 'left',
                      py: 1,
                      px: 1.5,
                    }}
                  >
                    {item.label}
                  </Button>
                </Grid>
              ))}
            </Grid>
            {allSetupDone && bills.length === 0 && invoices.length === 0 && canCreateAccounting && (
              <Stack
                direction="row"
                spacing={1}
                useFlexGap
                sx={{ flexWrap: 'wrap', alignItems: 'center', pt: 0.5 }}
              >
                <Typography variant="body2" color="text.secondary">
                  Next: record your first transaction:
                </Typography>
                <Button
                  component={RouterLink}
                  to={`${base}/bills/new`}
                  size="small"
                  variant="contained"
                >
                  Record first Purchase Bill
                </Button>
                <Button
                  component={RouterLink}
                  to={`${base}/invoices/new`}
                  size="small"
                  variant="outlined"
                >
                  Create first Client Invoice
                </Button>
              </Stack>
            )}
          </Stack>
        </Paper>
      )}

      {/* Role-tailored daily workflow guide */}
      <DailyWorkflowGuide
        company={company}
        hasContacts={parties.length > 0}
        hasProjects={projects.length > 0}
        onOpenTaskChooser={() => setTaskChooserOpen(true)}
        dismissed={dailyGuideDismissed}
        onDismiss={() => handleDismissDailyGuide(true)}
      />

      {/* One-click quick actions */}
      {(canViewProjects || canCreateAccounting) && (
        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 1.5 }}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, mb: 1.5 }}
          >
            <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700 }}>
              Quick actions
            </Typography>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
              <Button
                size="small"
                variant="text"
                startIcon={<PlayCircleOutlineIcon />}
                onClick={() => setTourOpen(true)}
              >
                2-min tour
              </Button>
              <Button
                size="small"
                variant="outlined"
                startIcon={<HelpOutlineIcon />}
                onClick={() => setTaskChooserOpen(true)}
              >
                What happened today?
              </Button>
            </Stack>
          </Stack>
          <Stack direction="row" spacing={1.25} useFlexGap sx={{ flexWrap: 'wrap' }}>
            {canViewProjects && (
              <>
                <Button
                  variant="contained"
                  color="primary"
                  startIcon={<EngineeringIcon />}
                  onClick={handleAttendanceClick}
                >
                  Mark Today&apos;s Attendance
                </Button>
                <Menu
                  anchorEl={attendanceAnchor}
                  open={Boolean(attendanceAnchor)}
                  onClose={() => setAttendanceAnchor(null)}
                >
                  {activeProjects.map((project) => (
                    <MenuItem
                      key={project.id}
                      onClick={() => {
                        setAttendanceAnchor(null);
                        navigate(`${base}/projects/${project.id}`);
                      }}
                    >
                      {project.name}
                    </MenuItem>
                  ))}
                  <Divider />
                  <MenuItem
                    onClick={() => {
                      setAttendanceAnchor(null);
                      navigate(`${base}/projects`);
                    }}
                  >
                    All projects
                  </MenuItem>
                </Menu>
              </>
            )}
            {canCreateAccounting && (
              <Button
                variant="outlined"
                startIcon={<ReceiptIcon />}
                onClick={() => navigate(`${base}/expenses/new`)}
              >
                Quick Expense
              </Button>
            )}
            {canCreateAccounting && !isPm && (
              <>
                <Button
                  variant="outlined"
                  startIcon={<RequestQuoteIcon />}
                  onClick={() => navigate(`${base}/bills/new`)}
                >
                  New Purchase Bill
                </Button>
                <Button
                  variant="outlined"
                  startIcon={<DescriptionIcon />}
                  onClick={() => navigate(`${base}/invoices/new`)}
                >
                  New Client Invoice
                </Button>
                <Button
                  variant="outlined"
                  startIcon={<PaymentsIcon />}
                  onClick={() => navigate(`${base}/payments/new`)}
                >
                  Record Payment
                </Button>
                <Button
                  variant="outlined"
                  startIcon={<AccountBalanceIcon />}
                  onClick={() => navigate(`${base}/receipts/new`)}
                >
                  Money Received
                </Button>
              </>
            )}
            {canCreateAccounting && !isPm && (
              <Button
                variant="text"
                startIcon={<GroupAddIcon />}
                onClick={() => navigate(`${base}/parties/new`)}
              >
                New Contact
              </Button>
            )}
            {canCreateProjects && (
              <Button
                variant="text"
                startIcon={<AddIcon />}
                onClick={() => navigate(`${base}/projects?new=1`)}
              >
                New Project
              </Button>
            )}
          </Stack>
        </Paper>
      )}

      {/* Plain-English KPI cards */}
      <Grid container spacing={2}>
        {canViewAccounting && (
          <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
            <Card variant="outlined" sx={{ height: '100%', overflow: 'hidden' }}>
              <Box
                aria-hidden="true"
                sx={{ height: 3, bgcolor: (theme) => theme.palette.pastel.mintBorder }}
              />
              <CardActionArea
                component={RouterLink}
                to={`${base}/cash-position`}
                sx={{ height: '100%' }}
              >
                <CardContent sx={{ p: 2.5 }}>
                  <Stack
                    direction="row"
                    sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}
                  >
                    <Typography variant="overline" color="text.secondary">
                      Cash &amp; Bank
                    </Typography>
                    <Box
                      aria-hidden="true"
                      sx={{
                        width: 34,
                        height: 34,
                        borderRadius: 2,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        bgcolor: (theme) => theme.palette.pastel.mint,
                        color: 'success.main',
                      }}
                    >
                      <AccountBalanceIcon fontSize="small" />
                    </Box>
                  </Stack>
                  <Typography
                    variant="h5"
                    sx={{ fontWeight: 700, fontSize: '1.5rem', fontVariantNumeric: 'tabular-nums' }}
                  >
                    {formatPaise(cashTotalPaise)}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {bankAccounts.length === 1
                      ? '1 bank or cash account'
                      : `${bankAccounts.length} bank & cash accounts`}
                  </Typography>
                </CardContent>
              </CardActionArea>
            </Card>
          </Grid>
        )}

        {canViewAccounting && !isPm && (
          <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
            <Card variant="outlined" sx={{ height: '100%', overflow: 'hidden' }}>
              <Box
                aria-hidden="true"
                sx={{ height: 3, bgcolor: (theme) => theme.palette.pastel.skyBorder }}
              />
              <CardActionArea
                component={RouterLink}
                to={`${base}/invoices`}
                sx={{ height: '100%' }}
              >
                <CardContent sx={{ p: 2.5 }}>
                  <Stack
                    direction="row"
                    sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}
                  >
                    <Typography variant="overline" color="text.secondary">
                      To Collect
                    </Typography>
                    <Box
                      aria-hidden="true"
                      sx={{
                        width: 34,
                        height: 34,
                        borderRadius: 2,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        bgcolor: (theme) => theme.palette.pastel.sky,
                        color: 'info.main',
                      }}
                    >
                      <DescriptionIcon fontSize="small" />
                    </Box>
                  </Stack>
                  <Typography
                    variant="h5"
                    sx={{ fontWeight: 700, fontSize: '1.5rem', fontVariantNumeric: 'tabular-nums' }}
                  >
                    {formatPaise(receivableStats.totalPaise)}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {receivableStats.openCount === 1
                      ? '1 unpaid client invoice'
                      : `${receivableStats.openCount} unpaid client invoices`}
                  </Typography>
                </CardContent>
              </CardActionArea>
            </Card>
          </Grid>
        )}

        {canViewAccounting && !isPm && (
          <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
            <Card variant="outlined" sx={{ height: '100%', overflow: 'hidden' }}>
              <Box
                aria-hidden="true"
                sx={{ height: 3, bgcolor: (theme) => theme.palette.pastel.peachBorder }}
              />
              <CardActionArea
                component={RouterLink}
                to={`${base}/payables`}
                sx={{ height: '100%' }}
              >
                <CardContent sx={{ p: 2.5 }}>
                  <Stack
                    direction="row"
                    sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}
                  >
                    <Typography variant="overline" color="text.secondary">
                      To Pay
                    </Typography>
                    <Box
                      aria-hidden="true"
                      sx={{
                        width: 34,
                        height: 34,
                        borderRadius: 2,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        bgcolor: (theme) => theme.palette.pastel.peach,
                        color: 'secondary.main',
                      }}
                    >
                      <RequestQuoteIcon fontSize="small" />
                    </Box>
                  </Stack>
                  <Typography
                    variant="h5"
                    sx={{ fontWeight: 700, fontSize: '1.5rem', fontVariantNumeric: 'tabular-nums' }}
                  >
                    {formatPaise(payableStats.totalPaise)}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {payableStats.openCount === 1
                      ? '1 unpaid purchase bill'
                      : `${payableStats.openCount} unpaid purchase bills`}
                  </Typography>
                </CardContent>
              </CardActionArea>
            </Card>
          </Grid>
        )}

        {canViewProjects && (
          <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
            <Card variant="outlined" sx={{ height: '100%', overflow: 'hidden' }}>
              <Box
                aria-hidden="true"
                sx={{ height: 3, bgcolor: (theme) => theme.palette.pastel.lavenderBorder }}
              />
              <CardActionArea
                component={RouterLink}
                to={`${base}/projects`}
                sx={{ height: '100%' }}
              >
                <CardContent sx={{ p: 2.5 }}>
                  <Stack
                    direction="row"
                    sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1 }}
                  >
                    <Typography variant="overline" color="text.secondary">
                      Active Projects
                    </Typography>
                    <Box
                      aria-hidden="true"
                      sx={{
                        width: 34,
                        height: 34,
                        borderRadius: 2,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        bgcolor: (theme) => theme.palette.pastel.lavender,
                        color: 'primary.main',
                      }}
                    >
                      <EngineeringIcon fontSize="small" />
                    </Box>
                  </Stack>
                  <Typography
                    variant="h5"
                    sx={{ fontWeight: 700, fontSize: '1.5rem', fontVariantNumeric: 'tabular-nums' }}
                  >
                    {activeProjects.length}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {projects.length === 1
                      ? '1 total project'
                      : `${projects.length} total projects`}
                  </Typography>
                </CardContent>
              </CardActionArea>
            </Card>
          </Grid>
        )}
      </Grid>

      {/* Pending items & Active projects */}
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 7 }}>
          <Paper variant="outlined" sx={{ height: '100%', borderRadius: 1.5, overflow: 'hidden' }}>
            <Stack
              direction="row"
              sx={{ px: 2.5, py: 2, justifyContent: 'space-between', alignItems: 'center' }}
            >
              <Typography variant="h6" component="h2">
                Pending items
              </Typography>
              {pendingCount > 0 && (
                <Chip size="small" color="warning" label={`${pendingCount} open`} />
              )}
            </Stack>
            <Divider />
            {pendingCount === 0 ? (
              <Box sx={{ px: 2.5, pb: 2.5 }}>
                <Alert severity="success" variant="outlined">
                  Everything is up to date — no drafts or overdue items right now.
                </Alert>
              </Box>
            ) : (
              <List aria-label="Pending items" disablePadding>
                {payableStats.overdueCount > 0 && (
                  <ListItemButton component={RouterLink} to={`${base}/payables`}>
                    <ListItemIcon>
                      <ScheduleIcon color="error" />
                    </ListItemIcon>
                    <ListItemText
                      primary={`${payableStats.overdueCount} overdue purchase bill${payableStats.overdueCount === 1 ? '' : 's'}`}
                      secondary={`${formatPaise(payableStats.overduePaise)} past due date`}
                    />
                    <ArrowForwardIcon fontSize="small" color="action" />
                  </ListItemButton>
                )}

                {receivableStats.overdueCount > 0 && (
                  <ListItemButton component={RouterLink} to={`${base}/invoices`}>
                    <ListItemIcon>
                      <ScheduleIcon color="warning" />
                    </ListItemIcon>
                    <ListItemText
                      primary={`${receivableStats.overdueCount} overdue client invoice${receivableStats.overdueCount === 1 ? '' : 's'}`}
                      secondary={`${formatPaise(receivableStats.overduePaise)} past due date`}
                    />
                    <ArrowForwardIcon fontSize="small" color="action" />
                  </ListItemButton>
                )}

                {dueRecurring.length > 0 && (
                  <ListItemButton component={RouterLink} to={`${base}/recurring-bills`}>
                    <ListItemIcon>
                      <EventRepeatIcon color="primary" />
                    </ListItemIcon>
                    <ListItemText
                      primary={`${dueRecurring.length} due recurring bill${dueRecurring.length === 1 ? '' : 's'}`}
                      secondary="Generate or review scheduled recurring supplier bills"
                    />
                    <ArrowForwardIcon fontSize="small" color="action" />
                  </ListItemButton>
                )}

                {draftBills.slice(0, 3).map((bill) => (
                  <ListItemButton
                    key={bill.id}
                    component={RouterLink}
                    to={`${base}/bills/${bill.id}`}
                  >
                    <ListItemIcon>
                      <RequestQuoteIcon color="action" />
                    </ListItemIcon>
                    <ListItemText
                      primary={`Draft bill ${bill.supplierInvoiceNumber || '(No number)'} · ${bill.partyName}`}
                      secondary={`${formatIsoDate(bill.invoiceDate)} · ${formatPaise(bill.totalPaise)}`}
                    />
                    <Chip size="small" label="Draft" color="default" />
                  </ListItemButton>
                ))}

                {draftInvoices.slice(0, 3).map((invoice) => (
                  <ListItemButton
                    key={invoice.id}
                    component={RouterLink}
                    to={`${base}/invoices/${invoice.id}`}
                  >
                    <ListItemIcon>
                      <DescriptionIcon color="action" />
                    </ListItemIcon>
                    <ListItemText
                      primary={`Draft invoice ${invoice.invoiceNumber} · ${invoice.partyName}`}
                      secondary={`${formatIsoDate(invoice.invoiceDate)} · ${formatPaise(invoice.totalPaise)}`}
                    />
                    <Chip size="small" label="Draft" color="default" />
                  </ListItemButton>
                ))}
              </List>
            )}
          </Paper>
        </Grid>

        {canViewProjects && (
          <Grid size={{ xs: 12, md: 5 }}>
            <Paper
              variant="outlined"
              sx={{ height: '100%', borderRadius: 1.5, overflow: 'hidden' }}
            >
              <Stack
                direction="row"
                sx={{
                  px: 2.5,
                  py: 2,
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Typography variant="h6" component="h2">
                  Active projects
                </Typography>
                <Button size="small" component={RouterLink} to={`${base}/projects`}>
                  All projects
                </Button>
              </Stack>
              <Divider />
              {activeProjects.length === 0 ? (
                <Box sx={{ px: 2.5, pb: 2.5 }}>
                  <Typography color="text.secondary" variant="body2" sx={{ mb: 1.5 }}>
                    No active projects yet. Create a project to track site costs, attendance, and
                    client billing.
                  </Typography>
                  {canCreateProjects && (
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<AddIcon />}
                      onClick={() => navigate(`${base}/projects?new=1`)}
                    >
                      New Project
                    </Button>
                  )}
                </Box>
              ) : (
                <List aria-label="Active projects" disablePadding>
                  {activeProjects.slice(0, 5).map((project) => (
                    <ListItemButton
                      key={project.id}
                      component={RouterLink}
                      to={`${base}/projects/${project.id}`}
                    >
                      <ListItemText
                        primary={project.name}
                        secondary={project.clientName || project.location || undefined}
                      />
                      <Typography variant="body2" color="text.secondary" sx={{ ml: 1 }}>
                        {formatPaise(project.contractValuePaise)}
                      </Typography>
                    </ListItemButton>
                  ))}
                </List>
              )}
            </Paper>
          </Grid>
        )}
      </Grid>

      <TaskChooserDialog
        open={taskChooserOpen}
        onClose={() => setTaskChooserOpen(false)}
        companyId={company.id}
        canCreateAccounting={canCreateAccounting}
        canViewProjects={canViewProjects}
        canCreateProjects={canCreateProjects}
        activeProjects={activeProjects}
      />

      <GettingStartedDialog
        open={tourOpen}
        onClose={() => setTourOpen(false)}
        isOwner={company.role === null}
      />
    </Stack>
  );
}
