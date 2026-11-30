import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { Link as RouterLink, Outlet, useLoaderData, useLocation, useParams } from 'react-router';
import Alert from '@mui/material/Alert';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import ListSubheader from '@mui/material/ListSubheader';
import Toolbar from '@mui/material/Toolbar';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import SavingsIcon from '@mui/icons-material/Savings';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import ArticleIcon from '@mui/icons-material/Article';
import AssessmentIcon from '@mui/icons-material/Assessment';
import BackupIcon from '@mui/icons-material/Backup';
import ListAltIcon from '@mui/icons-material/ListAlt';
import BusinessIcon from '@mui/icons-material/Business';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import ComputerIcon from '@mui/icons-material/Computer';
import DashboardIcon from '@mui/icons-material/Dashboard';
import CallReceivedIcon from '@mui/icons-material/CallReceived';
import DescriptionIcon from '@mui/icons-material/Description';
import RequestQuoteIcon from '@mui/icons-material/RequestQuote';
import PaymentsIcon from '@mui/icons-material/Payments';
import PendingActionsIcon from '@mui/icons-material/PendingActions';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import RuleFolderIcon from '@mui/icons-material/RuleFolder';
import ContactsIcon from '@mui/icons-material/Contacts';
import EngineeringIcon from '@mui/icons-material/Engineering';
import EventIcon from '@mui/icons-material/Event';
import EventRepeatIcon from '@mui/icons-material/EventRepeat';
import HomeIcon from '@mui/icons-material/Home';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import LockClockIcon from '@mui/icons-material/LockClock';
import MenuIcon from '@mui/icons-material/Menu';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import NotificationsOutlinedIcon from '@mui/icons-material/NotificationsOutlined';
import NumbersIcon from '@mui/icons-material/Numbers';
import PeopleIcon from '@mui/icons-material/People';
import BalanceIcon from '@mui/icons-material/Balance';
import InputIcon from '@mui/icons-material/Input';
import SellIcon from '@mui/icons-material/Sell';
import PostAddIcon from '@mui/icons-material/PostAdd';
import BadgeIcon from '@mui/icons-material/Badge';
import CardTravelIcon from '@mui/icons-material/CardTravel';
import CategoryIcon from '@mui/icons-material/Category';
import PolicyIcon from '@mui/icons-material/Policy';
import PointOfSaleIcon from '@mui/icons-material/PointOfSale';
import PriceCheckIcon from '@mui/icons-material/PriceCheck';
import ReceiptIcon from '@mui/icons-material/Receipt';
import PercentIcon from '@mui/icons-material/Percent';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import ScheduleIcon from '@mui/icons-material/Schedule';
import SearchIcon from '@mui/icons-material/Search';
import SecurityIcon from '@mui/icons-material/Security';
import ShowChartIcon from '@mui/icons-material/ShowChart';
import SmartToyIcon from '@mui/icons-material/SmartToy';
import SyncProblemIcon from '@mui/icons-material/SyncProblem';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import SyncAltIcon from '@mui/icons-material/SyncAlt';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import WaterfallChartIcon from '@mui/icons-material/WaterfallChart';
import type { ServerConnection, SessionInfo } from '@ledgerworks/core';
import {
  can,
  type CompanySummary,
  type NotificationsResponse,
  type OfflineLimitStage,
  type SyncStatus,
} from '@ledgerworks/domain';
import { getNotifications } from '../api';
import { GlobalSearchDialog } from '../components/GlobalSearchDialog';
import {
  NotificationBell,
  NOTIFICATIONS_UPDATED_EVENT,
} from '../pages/notifications/NotificationBell';
import { CompanySwitcher } from './CompanySwitcher';

export interface LayoutData {
  session: SessionInfo;
  companies: CompanySummary[];
  syncStatus?: SyncStatus | null;
}

const SyncStatusContext = createContext<SyncStatus | null>(null);

export function useSyncStatus(): SyncStatus | null {
  return useContext(SyncStatusContext);
}

export function useOfflineRestrictions() {
  const syncStatus = useContext(SyncStatusContext);
  const stage: OfflineLimitStage = syncStatus?.offline
    ? (syncStatus.offlineLimitState?.stage ?? 'normal')
    : 'normal';
  const isOfflineReadOnly = stage === 'read_only';
  const isOfflinePostingBlocked = stage === 'posting_blocked' || isOfflineReadOnly;
  return {
    syncStatus,
    stage,
    isOfflinePostingBlocked,
    isOfflineReadOnly,
  };
}

interface NavItem {
  label: string;
  to: string;
  icon: ReactNode;
  badgeCount?: number;
}

const DRAWER_WIDTH = 248;

function groupItems(
  session: SessionInfo,
  companies: CompanySummary[],
  syncStatus?: SyncStatus | null,
  current?: CompanySummary,
  notificationsCount = 0,
): NavItem[] {
  const { isOwner } = session.user;
  const managesUsers = isOwner || companies.some((company) => company.role === 'company_admin');
  const managesDevices =
    isOwner ||
    companies.some((company) => company.status === 'active' && company.role === 'company_admin');
  const canViewIntercompany =
    isOwner ||
    companies.filter(
      (company) => company.status === 'active' && can(company.role, 'accounting', 'view'),
    ).length >= 2;
  const showSyncIssues = Boolean(window.ledgerworks) || (syncStatus?.issuesCount ?? 0) > 0;
  return [
    { label: 'Home', to: '/home', icon: <HomeIcon /> },
    { label: 'Search', to: '/search', icon: <SearchIcon /> },
    {
      label: 'Notifications',
      to: current ? `/c/${current.id}/notifications` : '/notifications',
      icon: <NotificationsOutlinedIcon />,
      badgeCount: notificationsCount,
    },
    ...(showSyncIssues
      ? [{ label: 'Sync issues', to: '/sync-issues', icon: <SyncProblemIcon /> }]
      : []),
    ...(isOwner
      ? [
          {
            label: 'Owner dashboard',
            to: '/owner-dashboard',
            icon: <DashboardIcon />,
          },
          { label: 'Companies', to: '/companies', icon: <BusinessIcon /> },
          {
            label: 'Group cash position',
            to: '/cash-position',
            icon: <AccountBalanceWalletIcon />,
          },
          {
            label: 'Group account mapping',
            to: '/group/account-mapping',
            icon: <AccountTreeIcon />,
          },
          {
            label: 'Consolidated reports',
            to: '/group/consolidation',
            icon: <AssessmentIcon />,
          },
          {
            label: 'Consolidated cash flow',
            to: '/group/cash-flow',
            icon: <ShowChartIcon />,
          },
          {
            label: 'Backups & recovery',
            to: '/backups',
            icon: <BackupIcon />,
          },
        ]
      : []),
    ...(canViewIntercompany
      ? [{ label: 'Inter-company', to: '/inter-company', icon: <CompareArrowsIcon /> }]
      : []),
    ...(managesUsers ? [{ label: 'Users', to: '/users', icon: <PeopleIcon /> }] : []),
    ...(managesDevices ? [{ label: 'Devices', to: '/devices', icon: <ComputerIcon /> }] : []),
    { label: 'AI & MCP', to: '/mcp', icon: <SmartToyIcon /> },
    {
      label: 'Help centre',
      to: current ? `/help?companyId=${current.id}` : '/help',
      icon: <HelpOutlineIcon />,
    },
    { label: 'About', to: '/about', icon: <InfoOutlinedIcon /> },
    { label: 'Security settings', to: '/security', icon: <SecurityIcon /> },
  ];
}

function companyItems(company: CompanySummary): NavItem[] {
  const base = `/c/${company.id}`;
  return [
    ...(can(company.role, 'accounting', 'view')
      ? [
          { label: 'Chart of accounts', to: `${base}/chart`, icon: <AccountTreeIcon /> },
          { label: 'Ledgers', to: `${base}/ledgers`, icon: <ReceiptLongIcon /> },
          { label: 'Cash & bank', to: `${base}/banking`, icon: <AccountBalanceIcon /> },
          {
            label: 'Cash position',
            to: `${base}/cash-position`,
            icon: <AccountBalanceWalletIcon />,
          },
          { label: 'Cheque register', to: `${base}/banking/cheques`, icon: <ListAltIcon /> },
          { label: 'Vouchers', to: `${base}/vouchers`, icon: <PostAddIcon /> },
          { label: 'Parties', to: `${base}/parties`, icon: <ContactsIcon /> },
          { label: 'Supplier bills', to: `${base}/bills`, icon: <RequestQuoteIcon /> },
          {
            label: 'Recurring bills',
            to: `${base}/recurring-bills`,
            icon: <EventRepeatIcon />,
          },
          { label: 'Supplier payments', to: `${base}/payments`, icon: <PaymentsIcon /> },
          { label: 'Payables', to: `${base}/payables`, icon: <PendingActionsIcon /> },
          {
            label: 'Retention payable',
            to: `${base}/retention-payable`,
            icon: <SavingsIcon />,
          },
          { label: 'Client invoices', to: `${base}/invoices`, icon: <DescriptionIcon /> },
          { label: 'Customer receipts', to: `${base}/receipts`, icon: <CallReceivedIcon /> },
          { label: 'Party netting', to: `${base}/netting`, icon: <CompareArrowsIcon /> },
          { label: 'Office expenses', to: `${base}/expenses`, icon: <ReceiptIcon /> },
          { label: 'Expense categories', to: `${base}/expense-categories`, icon: <CategoryIcon /> },
          { label: 'TA/DA claims', to: `${base}/claims`, icon: <CardTravelIcon /> },
          { label: 'TA/DA grades', to: `${base}/tada-grades`, icon: <BadgeIcon /> },
          { label: 'Expense policies', to: `${base}/expense-policies`, icon: <PolicyIcon /> },
          {
            label: 'Employee advances',
            to: `${base}/employee-advances`,
            icon: <AccountBalanceWalletIcon />,
          },
          {
            label: 'Employee reimbursements',
            to: `${base}/reimbursements`,
            icon: <PriceCheckIcon />,
          },
          {
            label: 'Petty cash',
            to: `${base}/petty-cash`,
            icon: <PointOfSaleIcon />,
          },
          {
            label: 'Billable costs',
            to: `${base}/billable-costs`,
            icon: <RequestQuoteIcon />,
          },
          ...(can(company.role, 'accounting', 'approve')
            ? [{ label: 'Approvals', to: `${base}/approvals`, icon: <FactCheckIcon /> }]
            : []),
          { label: 'Opening balances', to: `${base}/opening-balances`, icon: <InputIcon /> },
          { label: 'Trial balance', to: `${base}/trial-balance`, icon: <BalanceIcon /> },
          { label: 'General ledger', to: `${base}/general-ledger`, icon: <MenuBookIcon /> },
          { label: 'Profit and loss', to: `${base}/profit-and-loss`, icon: <TrendingUpIcon /> },
          { label: 'Balance sheet', to: `${base}/balance-sheet`, icon: <AccountBalanceIcon /> },
          { label: 'Cash flow', to: `${base}/cash-flow`, icon: <WaterfallChartIcon /> },
          { label: 'Ageing reports', to: `${base}/ageing`, icon: <ScheduleIcon /> },
          { label: 'Expense reports', to: `${base}/expense-reports`, icon: <AssessmentIcon /> },
          ...(can(company.role, 'projects', 'view')
            ? [
                {
                  label: 'Project reports',
                  to: `${base}/project-reports`,
                  icon: <AssessmentIcon />,
                },
              ]
            : []),
          { label: 'Cost dimensions', to: `${base}/dimensions`, icon: <SellIcon /> },
          { label: 'Tax codes', to: `${base}/tax-codes`, icon: <PercentIcon /> },
          { label: 'TDS & summaries', to: `${base}/tds`, icon: <ReceiptLongIcon /> },
          { label: 'Tax reports', to: `${base}/tax-reports`, icon: <AssessmentIcon /> },
          { label: 'Period close', to: `${base}/period-close`, icon: <LockClockIcon /> },
          { label: 'Financial years', to: `${base}/financial-years`, icon: <EventIcon /> },
          { label: 'Voucher numbering', to: `${base}/voucher-numbering`, icon: <NumbersIcon /> },
          {
            label: 'Approval workflows',
            to: `${base}/approval-workflows`,
            icon: <RuleFolderIcon />,
          },
          {
            label: 'Document templates',
            to: `${base}/document-templates`,
            icon: <ArticleIcon />,
          },
        ]
      : []),
    ...(can(company.role, 'projects', 'view')
      ? [{ label: 'Projects', to: `${base}/projects`, icon: <EngineeringIcon /> }]
      : []),
    ...(can(company.role, 'accounting', 'create') || can(company.role, 'projects', 'create')
      ? [{ label: 'Bulk import', to: `${base}/import`, icon: <UploadFileIcon /> }]
      : []),
    ...(can(company.role, 'accounting', 'view')
      ? [{ label: 'Data migration', to: `${base}/migration`, icon: <SyncAltIcon /> }]
      : []),
  ];
}

function NavSection({
  title,
  items,
  onNavigate,
}: {
  title: string;
  items: NavItem[];
  onNavigate: () => void;
}) {
  const { pathname } = useLocation();
  return (
    <List
      aria-label={title}
      subheader={
        <ListSubheader disableSticky sx={{ lineHeight: 2.5, pt: 1 }}>
          <Typography variant="overline" color="text.secondary" noWrap component="span">
            {title}
          </Typography>
        </ListSubheader>
      }
    >
      {items.map((item) => (
        <ListItemButton
          key={item.to}
          component={RouterLink}
          to={item.to}
          aria-label={(item.badgeCount ?? 0) > 0 ? item.label : undefined}
          selected={(() => {
            const itemPath = item.to.split('?')[0] ?? item.to;
            return (
              pathname === itemPath ||
              (pathname.startsWith(`${itemPath}/`) &&
                !(itemPath.endsWith('/banking') && pathname.includes('/banking/cheques')))
            );
          })()}
          onClick={onNavigate}
          sx={{ mx: 1, borderRadius: 1 }}
        >
          <ListItemIcon sx={{ minWidth: 36 }}>{item.icon}</ListItemIcon>
          <ListItemText primary={item.label} />
          {(item.badgeCount ?? 0) > 0 && (
            <Chip
              aria-hidden="true"
              size="small"
              color="warning"
              label={item.badgeCount}
              sx={{ ml: 1, height: 20, fontSize: '0.75rem' }}
            />
          )}
        </ListItemButton>
      ))}
    </List>
  );
}

/** Frame for signed-in pages: app bar with the current company, and navigation by permission. */
export function AppLayout() {
  const { session, companies, syncStatus } = useLoaderData() as LayoutData;
  const { companyId } = useParams();
  const { pathname } = useLocation();
  const theme = useTheme();
  const wide = useMediaQuery(theme.breakpoints.up('md'));
  const [open, setOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationsResponse | null>(null);
  const [desktopConnection, setDesktopConnection] = useState<ServerConnection | null>(null);
  const current = companyId ? companies.find((company) => company.id === companyId) : undefined;
  const currentCompanyId = current?.id;
  const isOwnerLargeFleet = session.user.isOwner && companies.length > 25 && !currentCompanyId;
  const routeTrigger = currentCompanyId
    ? `company:${currentCompanyId}`
    : isOwnerLargeFleet
      ? 'group'
      : pathname;

  const refreshNotifications = useCallback(async () => {
    if (session.user.mfaSetupRequired) {
      setNotifications(null);
      return;
    }
    try {
      const next = await getNotifications(
        currentCompanyId ? { companyId: currentCompanyId, preview: 5 } : { preview: 5 },
      );
      setNotifications(next);
    } catch {
      // Non-blocking badge refresh; page views surface explicit API errors when navigated to.
    }
  }, [currentCompanyId, session.user.mfaSetupRequired]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (isOwnerLargeFleet) {
      setNotifications(null);
      return;
    }
    let cancelled = false;
    const run = async () => {
      if (session.user.mfaSetupRequired) {
        if (!cancelled) setNotifications(null);
        return;
      }
      try {
        const next = await getNotifications(
          currentCompanyId ? { companyId: currentCompanyId, preview: 5 } : { preview: 5 },
        );
        if (!cancelled) setNotifications(next);
      } catch {
        // Ignore transient badge load errors.
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [
    currentCompanyId,
    isOwnerLargeFleet,
    routeTrigger,
    session.user.id,
    session.user.mfaSetupRequired,
  ]);

  useEffect(() => {
    if (session.user.mfaSetupRequired) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [session.user.mfaSetupRequired]);

  useEffect(() => {
    const server = window.ledgerworks?.server;
    if (!server) return;
    let active = true;
    void server
      .connection()
      .then((next) => {
        if (active) setDesktopConnection(next);
      })
      .catch(() => {});
    const unsubscribe = server.onConnectionChange?.((next) => {
      if (active) setDesktopConnection(next);
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [routeTrigger]);

  useEffect(() => {
    const handleUpdated = (event: Event) => {
      const detail = (event as CustomEvent<NotificationsResponse | undefined>).detail;
      if (detail && !currentCompanyId) {
        setNotifications(detail);
        return;
      }
      void refreshNotifications();
    };
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, handleUpdated);
    return () => {
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, handleUpdated);
    };
  }, [currentCompanyId, refreshNotifications]);

  const navigation = (
    <Box component="nav" aria-label="Side navigation" sx={{ overflowY: 'auto' }}>
      {current && (
        <NavSection
          title={current.legalName}
          items={companyItems(current)}
          onNavigate={() => setOpen(false)}
        />
      )}
      <NavSection
        title="Group"
        items={groupItems(session, companies, syncStatus, current, notifications?.activeCount ?? 0)}
        onNavigate={() => setOpen(false)}
      />
    </Box>
  );

  const offlineBanner =
    syncStatus?.offline &&
    syncStatus.offlineLimitState &&
    syncStatus.offlineLimitState.stage !== 'normal' &&
    syncStatus.offlineLimitState.message
      ? syncStatus.offlineLimitState
      : null;

  return (
    <SyncStatusContext.Provider value={syncStatus ?? null}>
      <Box sx={{ display: 'flex', minHeight: '100vh' }}>
        <AppBar
          position="fixed"
          color="inherit"
          elevation={0}
          sx={{ zIndex: theme.zIndex.drawer + 1, borderBottom: 1, borderColor: 'divider' }}
        >
          <Toolbar sx={{ gap: { xs: 0.5, sm: 1.5, md: 2 }, px: { xs: 1.5, sm: 2, md: 3 } }}>
            {!wide && (
              <IconButton edge="start" aria-label="Open navigation" onClick={() => setOpen(true)}>
                <MenuIcon />
              </IconButton>
            )}
            <Typography
              variant="h6"
              component="div"
              color="primary"
              noWrap
              sx={{
                fontWeight: 700,
                mr: 'auto',
                flexShrink: 0,
                fontSize: { xs: '1rem', sm: '1.25rem' },
              }}
            >
              LedgerWorks
            </Typography>
            {session.tunnelReadOnly && (
              <Chip
                size="small"
                color="info"
                variant="outlined"
                label="Read-only tunnel"
                aria-label="Tunnel mode"
                sx={{ display: { xs: 'none', sm: 'inline-flex' } }}
              />
            )}
            {desktopConnection?.state === 'connected' && (
              <Chip
                component={RouterLink}
                to="/server"
                clickable
                size="small"
                variant="outlined"
                color={desktopConnection.network === 'tailscale' ? 'info' : 'default'}
                label={desktopConnection.network === 'tailscale' ? 'Tailscale' : 'Office LAN'}
                aria-label="Desktop server network"
                sx={{ display: { xs: 'none', sm: 'inline-flex' } }}
              />
            )}
            {syncStatus?.offline && (
              <Chip
                size="small"
                color="warning"
                variant="outlined"
                label="Working offline"
                sx={{ display: { xs: 'none', sm: 'inline-flex' } }}
              />
            )}
            {(syncStatus?.issuesCount ?? 0) > 0 && (
              <Chip
                component={RouterLink}
                to="/sync-issues"
                clickable
                size="small"
                color="warning"
                label={`${syncStatus!.issuesCount} sync ${
                  syncStatus!.issuesCount === 1 ? 'issue' : 'issues'
                }`}
                sx={{ display: { xs: 'none', sm: 'inline-flex' } }}
              />
            )}
            {(syncStatus?.pendingCount ?? 0) > 0 && (
              <Chip
                size="small"
                color="info"
                variant="outlined"
                label={`${syncStatus!.pendingCount} pending ${
                  syncStatus!.pendingCount === 1 ? 'change' : 'changes'
                }`}
                sx={{ display: { xs: 'none', sm: 'inline-flex' } }}
              />
            )}
            {(syncStatus?.pendingAttachmentsCount ?? 0) > 0 && (
              <Chip
                size="small"
                color={syncStatus?.lastAttachmentError ? 'warning' : 'info'}
                variant="outlined"
                label={`${syncStatus!.pendingAttachmentsCount} pending ${
                  syncStatus!.pendingAttachmentsCount === 1 ? 'attachment' : 'attachments'
                }`}
                sx={{ display: { xs: 'none', sm: 'inline-flex' } }}
              />
            )}
            {!session.user.mfaSetupRequired && (
              <Tooltip title="Global search (Ctrl+K)">
                <Button
                  color="inherit"
                  variant="outlined"
                  size="small"
                  startIcon={<SearchIcon />}
                  aria-label="Global search"
                  onClick={() => setSearchOpen(true)}
                  sx={{
                    borderColor: 'divider',
                    whiteSpace: 'nowrap',
                    minWidth: { xs: 36, sm: 'auto' },
                    px: { xs: 0.75, sm: 1.5 },
                    flexShrink: 0,
                    '& .MuiButton-startIcon': { mr: { xs: 0, sm: 1 } },
                  }}
                >
                  <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                    Search (Ctrl+K)
                  </Box>
                </Button>
              </Tooltip>
            )}
            {!session.user.mfaSetupRequired && (
              <NotificationBell
                notifications={notifications}
                currentCompanyId={currentCompanyId}
                onOpenRefresh={() => void refreshNotifications()}
              />
            )}
            {current && <CompanySwitcher current={current} companies={companies} />}
          </Toolbar>
        </AppBar>
        <Drawer
          variant={wide ? 'permanent' : 'temporary'}
          open={wide || open}
          onClose={() => setOpen(false)}
          sx={{
            width: wide ? DRAWER_WIDTH : undefined,
            flexShrink: 0,
            '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box' },
          }}
        >
          <Toolbar />
          {navigation}
        </Drawer>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Toolbar />
          {session.tunnelReadOnly && (
            <Alert
              severity="info"
              role="status"
              aria-label="External auditor read-only access"
              sx={{ borderRadius: 0 }}
            >
              External auditor tunnel — read-only access. Creating or editing records is disabled.
            </Alert>
          )}
          {offlineBanner && (
            <Alert
              severity={
                offlineBanner.stage === 'read_only'
                  ? 'error'
                  : offlineBanner.stage === 'posting_blocked'
                    ? 'warning'
                    : 'info'
              }
              role="alert"
              aria-label="Offline time limit"
              sx={{ borderRadius: 0 }}
              action={
                window.ledgerworks?.server ? (
                  <Button component={RouterLink} to="/server" color="inherit" size="small">
                    Server connection
                  </Button>
                ) : undefined
              }
            >
              {offlineBanner.message}
            </Alert>
          )}
          <Outlet />
        </Box>
        {!session.user.mfaSetupRequired && (
          <GlobalSearchDialog
            open={searchOpen}
            companies={companies}
            onClose={() => setSearchOpen(false)}
          />
        )}
      </Box>
    </SyncStatusContext.Provider>
  );
}
