import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  Link as RouterLink,
  Outlet,
  useLoaderData,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router';
import Alert from '@mui/material/Alert';
import Container from '@mui/material/Container';
import { PageHelpFallback, PageHelpProvider } from '../components/PageHelpLine';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Collapse from '@mui/material/Collapse';
import Divider from '@mui/material/Divider';
import Drawer from '@mui/material/Drawer';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Toolbar from '@mui/material/Toolbar';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import AddIcon from '@mui/icons-material/Add';
import AssessmentIcon from '@mui/icons-material/Assessment';
import BackupIcon from '@mui/icons-material/Backup';
import BalanceIcon from '@mui/icons-material/Balance';
import BusinessIcon from '@mui/icons-material/Business';
import CategoryIcon from '@mui/icons-material/Category';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ClearIcon from '@mui/icons-material/Clear';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import ComputerIcon from '@mui/icons-material/Computer';
import ContactsIcon from '@mui/icons-material/Contacts';
import DashboardIcon from '@mui/icons-material/Dashboard';
import DescriptionIcon from '@mui/icons-material/Description';
import EngineeringIcon from '@mui/icons-material/Engineering';
import EventIcon from '@mui/icons-material/Event';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import HomeIcon from '@mui/icons-material/Home';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import MenuIcon from '@mui/icons-material/Menu';
import NotificationsOutlinedIcon from '@mui/icons-material/NotificationsOutlined';
import PeopleIcon from '@mui/icons-material/People';
import PercentIcon from '@mui/icons-material/Percent';
import PostAddIcon from '@mui/icons-material/PostAdd';
import ReceiptIcon from '@mui/icons-material/Receipt';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import RequestQuoteIcon from '@mui/icons-material/RequestQuote';
import RuleFolderIcon from '@mui/icons-material/RuleFolder';
import ScheduleIcon from '@mui/icons-material/Schedule';
import SearchIcon from '@mui/icons-material/Search';
import SecurityIcon from '@mui/icons-material/Security';
import SellIcon from '@mui/icons-material/Sell';
import ShowChartIcon from '@mui/icons-material/ShowChart';
import SmartToyIcon from '@mui/icons-material/SmartToy';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import SyncProblemIcon from '@mui/icons-material/SyncProblem';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import WaterfallChartIcon from '@mui/icons-material/WaterfallChart';
import type { ServerConnection, SessionInfo } from '@ledgerworks/core';
import { BrandLogo } from '@ledgerworks/ui';
import {
  can,
  type CompanySummary,
  type NotificationsResponse,
  type OfflineLimitStage,
  type SyncStatus,
} from '@ledgerworks/domain';
import { ApiError, getNotifications, getSession } from '../api';
import {
  resolveAuthRedirectPath,
  SESSION_KEEPALIVE_POLL_MS,
  shouldSendSessionKeepAlive,
} from '../networkResilience';
import { GlobalSearchDialog } from '../components/GlobalSearchDialog';
import { TaskChooserDialog } from '../components/TaskChooserDialog';
import {
  NotificationBell,
  NOTIFICATIONS_UPDATED_EVENT,
} from '../pages/notifications/NotificationBell';
import { CompanySwitcher } from './CompanySwitcher';
import {
  companyNavItemMatches,
  getCompanyNavGroups,
  getQuickCreateActions,
  type CompanyNavItem,
  type NavGroupId,
} from './navigation';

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
  keywords?: readonly string[];
}

const DRAWER_WIDTH = 268;
const NAV_STORAGE_KEY = 'ledgerworks.nav.expandedGroups';
const SIMPLE_SIDEBAR_KEY = 'ledgerworks.nav.simpleSidebar';

const SIMPLE_GROUP_PATHS = new Set([
  '/home',
  '/search',
  '/notifications',
  '/sync-issues',
  '/owner-dashboard',
  '/help',
  '/security',
]);

function readSimpleSidebar(): boolean {
  try {
    return window.localStorage.getItem(SIMPLE_SIDEBAR_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSimpleSidebar(next: boolean) {
  try {
    window.localStorage.setItem(SIMPLE_SIDEBAR_KEY, next ? '1' : '0');
  } catch {
    // Ignore storage write errors.
  }
}

function readStoredGroups(): Partial<Record<NavGroupId, boolean>> {
  try {
    const raw = window.localStorage.getItem(NAV_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') {
      return parsed as Partial<Record<NavGroupId, boolean>>;
    }
  } catch {
    // Ignore storage read errors in restricted contexts.
  }
  return {};
}

function writeStoredGroups(next: Partial<Record<NavGroupId, boolean>>) {
  try {
    window.localStorage.setItem(NAV_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage write errors.
  }
}

function companyNavIcon(key: CompanyNavItem['iconKey']): ReactNode {
  switch (key) {
    case 'overview':
      return <DashboardIcon />;
    case 'projects':
      return <EngineeringIcon />;
    case 'contacts':
      return <ContactsIcon />;
    case 'purchases':
      return <RequestQuoteIcon />;
    case 'sales':
      return <DescriptionIcon />;
    case 'receivable_payable':
      return <SwapHorizIcon />;
    case 'expenses':
      return <ReceiptIcon />;
    case 'banking':
      return <AccountBalanceIcon />;
    case 'vouchers':
      return <PostAddIcon />;
    case 'ageing':
      return <ScheduleIcon />;
    case 'profit_loss':
      return <TrendingUpIcon />;
    case 'balance_sheet':
      return <AccountBalanceIcon />;
    case 'cash_flow':
      return <WaterfallChartIcon />;
    case 'project_reports':
      return <AssessmentIcon />;
    case 'expense_reports':
      return <AssessmentIcon />;
    case 'tax_reports':
      return <AssessmentIcon />;
    case 'tds':
      return <ReceiptLongIcon />;
    case 'trial_balance':
      return <BalanceIcon />;
    case 'general_ledger':
      return <MenuBookIcon />;
    case 'accounts':
      return <AccountTreeIcon />;
    case 'tax_codes':
      return <PercentIcon />;
    case 'categories':
      return <CategoryIcon />;
    case 'dimensions':
      return <SellIcon />;
    case 'templates':
      return <RuleFolderIcon />;
    case 'financial_years':
      return <EventIcon />;
    case 'import':
      return <UploadFileIcon />;
  }
}

function groupItems(
  session: SessionInfo,
  companies: CompanySummary[],
  syncStatus?: SyncStatus | null,
  current?: CompanySummary,
  notificationsCount = 0,
): NavItem[] {
  const { isOwner } = session.user;
  const managesUsers = isOwner;
  const managesDevices = isOwner;
  const canViewIntercompany =
    isOwner ||
    companies.filter(
      (company) => company.status === 'active' && can(company.role, 'accounting', 'view'),
    ).length >= 2;
  const showSyncIssues = Boolean(window.ledgerworks) || (syncStatus?.issuesCount ?? 0) > 0;
  return [
    { label: 'Home', to: '/home', icon: <HomeIcon />, keywords: ['start', 'companies'] },
    { label: 'Search', to: '/search', icon: <SearchIcon />, keywords: ['find', 'global'] },
    {
      label: 'Notifications',
      to: current ? `/c/${current.id}/notifications` : '/notifications',
      icon: <NotificationsOutlinedIcon />,
      badgeCount: notificationsCount,
      keywords: ['alerts', 'inbox'],
    },
    ...(showSyncIssues
      ? [
          {
            label: 'Sync issues',
            to: '/sync-issues',
            icon: <SyncProblemIcon />,
            keywords: ['offline'],
          },
        ]
      : []),
    ...(isOwner
      ? [
          {
            label: 'Owner dashboard',
            to: '/owner-dashboard',
            icon: <DashboardIcon />,
            keywords: ['kpi', 'group'],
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

function CollapsibleNavGroup({
  id,
  title,
  subtitle,
  expanded,
  onToggle,
  items,
  onNavigate,
}: {
  id: NavGroupId;
  title: string;
  subtitle?: string;
  expanded: boolean;
  onToggle: () => void;
  items: Array<NavItem & { selected: boolean }>;
  onNavigate: () => void;
}) {
  const listId = `nav-group-${id}`;
  const headerButton = (
    <ListItemButton
      onClick={onToggle}
      aria-expanded={expanded}
      aria-controls={listId}
      sx={{ borderRadius: 1, py: 0.5, px: 1.5 }}
    >
      <ListItemText
        primary={
          <Typography variant="overline" color="text.secondary" noWrap>
            {title}
          </Typography>
        }
      />
      {expanded ? (
        <ExpandMoreIcon fontSize="small" color="action" />
      ) : (
        <ChevronRightIcon fontSize="small" color="action" />
      )}
    </ListItemButton>
  );
  return (
    <Box sx={{ px: 1, pt: 0.5 }}>
      {subtitle ? (
        <Tooltip describeChild title={subtitle} placement="right" arrow>
          {headerButton}
        </Tooltip>
      ) : (
        headerButton
      )}
      <Collapse in={expanded} unmountOnExit={false}>
        <List id={listId} aria-label={title} dense disablePadding>
          {items.map((item) => (
            <ListItemButton
              key={item.to}
              component={RouterLink}
              to={item.to}
              aria-label={(item.badgeCount ?? 0) > 0 ? item.label : undefined}
              selected={item.selected}
              onClick={onNavigate}
              sx={{
                position: 'relative',
                borderRadius: 2,
                mb: 0.35,
                py: 0.7,
                transition: 'background-color 140ms ease, color 140ms ease',
                '&.Mui-selected': {
                  bgcolor: (theme) => theme.palette.pastel.lavender,
                  color: 'primary.dark',
                  '&:hover': { bgcolor: (theme) => theme.palette.pastel.lavenderBorder },
                  '&::before': {
                    content: '""',
                    position: 'absolute',
                    left: 4,
                    top: 6,
                    bottom: 6,
                    width: 3.5,
                    borderRadius: 99,
                    background: (theme) => theme.palette.pastel.accentBar,
                  },
                },
              }}
            >
              <ListItemIcon
                sx={{
                  minWidth: 34,
                  color: item.selected ? 'primary.main' : 'text.secondary',
                }}
              >
                {item.icon}
              </ListItemIcon>
              <ListItemText
                primary={item.label}
                slotProps={{
                  primary: {
                    fontSize: '0.875rem',
                    fontWeight: item.selected ? 600 : 500,
                  },
                }}
              />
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
      </Collapse>
    </Box>
  );
}

/** Frame for signed-in pages: app bar with the current company, and consolidated role-based navigation. */
export function AppLayout() {
  const { session, companies, syncStatus } = useLoaderData() as LayoutData;
  const { companyId } = useParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const theme = useTheme();
  const wide = useMediaQuery(theme.breakpoints.up('md'));
  const [open, setOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [taskChooserOpen, setTaskChooserOpen] = useState(false);
  const [quickCreateAnchor, setQuickCreateAnchor] = useState<HTMLElement | null>(null);
  const [menuFilter, setMenuFilter] = useState('');
  const [simpleSidebar, setSimpleSidebar] = useState<boolean>(readSimpleSidebar);
  const [expandedGroups, setExpandedGroups] =
    useState<Partial<Record<NavGroupId, boolean>>>(readStoredGroups);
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

  const companyGroups = useMemo(() => (current ? getCompanyNavGroups(current) : []), [current]);
  const quickCreateActions = useMemo(
    () => (current ? getQuickCreateActions(current) : []),
    [current],
  );
  const rawGroupItems = useMemo(
    () => groupItems(session, companies, syncStatus, current, notifications?.activeCount ?? 0),
    [session, companies, syncStatus, current, notifications?.activeCount],
  );

  const stage: OfflineLimitStage = syncStatus?.offline
    ? (syncStatus.offlineLimitState?.stage ?? 'normal')
    : 'normal';
  const isOfflineReadOnly = stage === 'read_only';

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

  // Auto-expand whichever section matches the active route and persist it.
  useEffect(() => {
    if (!current) {
      setExpandedGroups((prev) => {
        if (prev.group === true) return prev;
        const next = { ...prev, group: true };
        writeStoredGroups(next);
        return next;
      });
      return;
    }
    const activeGroup = companyGroups.find((group) =>
      group.items.some((item) => companyNavItemMatches(item, pathname, current.id)),
    );
    if (activeGroup) {
      setExpandedGroups((prev) => {
        if (prev[activeGroup.id] === true) return prev;
        const next = { ...prev, [activeGroup.id]: true };
        writeStoredGroups(next);
        return next;
      });
    }
  }, [current, companyGroups, pathname]);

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

  // Keep the server session alive while the user is actively typing/clicking inside a form.
  // Stops sending pings once the user is genuinely idle so the server's 30-min idle timeout holds.
  useEffect(() => {
    if (syncStatus?.offline) return;
    let lastActivityAt = Date.now();
    let lastPingAt = Date.now();
    let inFlight = false;
    let cancelled = false;

    const recordActivity = () => {
      lastActivityAt = Date.now();
    };
    const activityEvents = ['pointerdown', 'keydown', 'input', 'change', 'scroll'] as const;
    for (const eventName of activityEvents) {
      window.addEventListener(eventName, recordActivity, { passive: true });
    }

    const pingIfNeeded = async () => {
      if (cancelled || inFlight) return;
      if (
        !shouldSendSessionKeepAlive({
          now: Date.now(),
          lastActivityAt,
          lastPingAt,
          visible: document.visibilityState === 'visible',
          offline: Boolean(syncStatus?.offline),
        })
      ) {
        return;
      }
      inFlight = true;
      lastPingAt = Date.now();
      try {
        await getSession();
      } catch (error) {
        if (!cancelled && error instanceof ApiError && error.status === 401) {
          navigate(resolveAuthRedirectPath(error.code), { replace: true });
        }
      } finally {
        inFlight = false;
      }
    };

    const handleVisibilityChange = () => {
      void pingIfNeeded();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    const intervalId = window.setInterval(() => {
      void pingIfNeeded();
    }, SESSION_KEEPALIVE_POLL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      for (const eventName of activityEvents) {
        window.removeEventListener(eventName, recordActivity);
      }
    };
  }, [navigate, session.user.id, syncStatus?.offline]);

  function toggleGroup(id: NavGroupId, currentExpanded: boolean) {
    setExpandedGroups((prev) => {
      const next = { ...prev, [id]: !currentExpanded };
      writeStoredGroups(next);
      return next;
    });
  }

  const normalizedFilter = menuFilter.trim().toLowerCase();
  const matchesFilter = (label: string, keywords?: readonly string[]) => {
    if (!normalizedFilter) return true;
    if (label.toLowerCase().includes(normalizedFilter)) return true;
    return (keywords ?? []).some((kw) => kw.toLowerCase().includes(normalizedFilter));
  };

  const filteredCompanyGroups = companyGroups
    .filter((group) =>
      simpleSidebar && !normalizedFilter
        ? group.id === 'workspace' || group.id === 'operations'
        : true,
    )
    .map((group) => ({
      ...group,
      items: group.items
        .filter((item) => {
          if (simpleSidebar && !normalizedFilter && item.id === 'vouchers') return false;
          return matchesFilter(item.label, item.keywords);
        })
        .map((item) => ({
          label: item.label,
          to: `/c/${current!.id}/${item.path}`,
          icon: companyNavIcon(item.iconKey),
          selected: companyNavItemMatches(item, pathname, current!.id),
        })),
    }))
    .filter((group) => group.items.length > 0);

  const filteredGroupSectionItems = rawGroupItems
    .filter((item) => {
      const itemPath = item.to.split('?')[0] ?? item.to;
      if (simpleSidebar && !normalizedFilter) {
        const isAllowed = SIMPLE_GROUP_PATHS.has(itemPath) || itemPath.endsWith('/notifications');
        if (!isAllowed) return false;
      }
      return matchesFilter(item.label, item.keywords);
    })
    .map((item) => {
      const itemPath = item.to.split('?')[0] ?? item.to;
      return {
        ...item,
        selected: pathname === itemPath || pathname.startsWith(`${itemPath}/`),
      };
    });

  const navigation = (
    <Box component="nav" aria-label="Side navigation" sx={{ overflowY: 'auto', pb: 2 }}>
      <Box sx={{ px: 2, pt: 1.5, pb: 0.5 }}>
        <TextField
          size="small"
          fullWidth
          label="Filter menu"
          placeholder="Filter menu..."
          value={menuFilter}
          onChange={(event) => setMenuFilter(event.target.value)}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" color="action" />
                </InputAdornment>
              ),
              endAdornment: menuFilter ? (
                <InputAdornment position="end">
                  <IconButton
                    size="small"
                    aria-label="Clear menu filter"
                    onClick={() => setMenuFilter('')}
                  >
                    <ClearIcon fontSize="small" />
                  </IconButton>
                </InputAdornment>
              ) : undefined,
            },
          }}
        />
        <Tooltip
          describeChild
          title="Show only everyday screens and hide CA reports & setup"
          placement="right"
        >
          <FormControlLabel
            sx={{ mt: 0.5, ml: 0 }}
            control={
              <Switch
                size="small"
                checked={simpleSidebar}
                onChange={(event) => {
                  const next = event.target.checked;
                  setSimpleSidebar(next);
                  writeSimpleSidebar(next);
                }}
              />
            }
            label={
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 500 }}>
                Simple sidebar
              </Typography>
            }
          />
        </Tooltip>
      </Box>

      {current && (
        <Box sx={{ px: 2, pb: 1 }}>
          <Box
            sx={{
              px: 1.5,
              py: 0.85,
              borderRadius: 2,
              bgcolor: (theme) => theme.palette.pastel.lavender,
              border: 1,
              borderColor: (theme) => theme.palette.pastel.lavenderBorder,
            }}
          >
            <Typography
              variant="caption"
              color="primary.dark"
              noWrap
              component="p"
              sx={{ fontWeight: 600 }}
            >
              {current.legalName}
            </Typography>
          </Box>
        </Box>
      )}

      {filteredCompanyGroups.map((group) => {
        const isExpanded = normalizedFilter
          ? true
          : (expandedGroups[group.id] ?? group.defaultOpen);
        return (
          <CollapsibleNavGroup
            key={group.id}
            id={group.id}
            title={group.title}
            subtitle={group.subtitle}
            expanded={isExpanded}
            onToggle={() => toggleGroup(group.id, isExpanded)}
            items={group.items}
            onNavigate={() => setOpen(false)}
          />
        );
      })}

      {current && filteredCompanyGroups.length > 0 && filteredGroupSectionItems.length > 0 && (
        <Divider sx={{ my: 1 }} />
      )}

      {filteredGroupSectionItems.length > 0 && (
        <CollapsibleNavGroup
          id="group"
          title="Group"
          expanded={normalizedFilter ? true : (expandedGroups.group ?? !current)}
          onToggle={() => toggleGroup('group', expandedGroups.group ?? !current)}
          items={filteredGroupSectionItems}
          onNavigate={() => setOpen(false)}
        />
      )}

      {normalizedFilter &&
        filteredCompanyGroups.length === 0 &&
        filteredGroupSectionItems.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ px: 2.5, py: 2 }}>
            No matching pages
          </Typography>
        )}

      {simpleSidebar && !normalizedFilter && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: 'block', px: 2.5, pt: 1.5 }}
        >
          Simple sidebar is on — toggle off anytime for Reports &amp; CA setup.
        </Typography>
      )}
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
          sx={{
            zIndex: theme.zIndex.drawer + 1,
            borderBottom: 1,
            borderColor: 'divider',
            bgcolor: (muiTheme) => muiTheme.palette.pastel.glassBar,
            backdropFilter: 'blur(14px)',
          }}
        >
          <Box
            aria-hidden="true"
            sx={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: 2.5,
              background: (muiTheme) => muiTheme.palette.pastel.accentBar,
            }}
          />
          <Toolbar
            sx={{
              gap: { xs: 0.5, sm: 1.5, md: 2 },
              px: { xs: 1.5, sm: 2, md: 3 },
              minHeight: { xs: 62, sm: 66 },
              pt: 0.5,
            }}
          >
            {!wide && (
              <IconButton edge="start" aria-label="Open navigation" onClick={() => setOpen(true)}>
                <MenuIcon />
              </IconButton>
            )}
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                mr: 'auto',
                flexShrink: 0,
              }}
            >
              <BrandLogo variant="compact" compactLabelOnMobile />
            </Box>
            {session.tunnelReadOnly && (
              <Chip
                size="small"
                color="info"
                variant="outlined"
                label="Read-only tunnel"
                aria-label="Tunnel mode"
                sx={{ display: { xs: 'none', lg: 'inline-flex' } }}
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
                sx={{ display: { xs: 'none', lg: 'inline-flex' } }}
              />
            )}
            {syncStatus?.offline && (
              <Chip
                size="small"
                color="warning"
                variant="outlined"
                label="Working offline"
                sx={{ display: { xs: 'none', lg: 'inline-flex' } }}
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
                sx={{ display: { xs: 'none', lg: 'inline-flex' } }}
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
                sx={{ display: { xs: 'none', lg: 'inline-flex' } }}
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
                sx={{ display: { xs: 'none', lg: 'inline-flex' } }}
              />
            )}
            {!session.user.mfaSetupRequired && current && quickCreateActions.length > 0 && (
              <>
                <Button
                  variant="contained"
                  size="small"
                  startIcon={<AddIcon />}
                  aria-label="Quick create"
                  aria-haspopup="menu"
                  aria-expanded={Boolean(quickCreateAnchor)}
                  disabled={isOfflineReadOnly}
                  onClick={(event) => setQuickCreateAnchor(event.currentTarget)}
                  sx={{
                    whiteSpace: 'nowrap',
                    minWidth: { xs: 34, sm: 'auto' },
                    px: { xs: 0.75, sm: 1.5 },
                    flexShrink: 0,
                    '& .MuiButton-startIcon': { mr: { xs: 0, sm: 0.75 } },
                  }}
                >
                  <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                    New
                  </Box>
                </Button>
                <Menu
                  anchorEl={quickCreateAnchor}
                  open={Boolean(quickCreateAnchor)}
                  onClose={() => setQuickCreateAnchor(null)}
                  slotProps={{ paper: { sx: { maxWidth: 340 } } }}
                >
                  {quickCreateActions.map((action) => (
                    <MenuItem
                      key={action.id}
                      onClick={() => {
                        setQuickCreateAnchor(null);
                        navigate(action.to);
                      }}
                      sx={{ py: 0.9 }}
                    >
                      <ListItemText
                        primary={action.label}
                        secondary={action.description}
                        slotProps={{
                          primary: { variant: 'body2', fontWeight: 600 },
                          secondary: { variant: 'caption', sx: { whiteSpace: 'normal' } },
                        }}
                      />
                    </MenuItem>
                  ))}
                  <Divider />
                  <MenuItem
                    onClick={() => {
                      setQuickCreateAnchor(null);
                      setTaskChooserOpen(true);
                    }}
                    sx={{ py: 1 }}
                  >
                    <ListItemText
                      primary="Not sure which one? Help me choose…"
                      secondary="Pick what happened in plain English"
                      slotProps={{
                        primary: { variant: 'body2', fontWeight: 600, color: 'primary.main' },
                        secondary: { variant: 'caption' },
                      }}
                    />
                  </MenuItem>
                </Menu>
              </>
            )}
            {!session.user.mfaSetupRequired && (
              <Tooltip title="Global search & quick jump (Ctrl+K)">
                <Button
                  color="inherit"
                  variant="outlined"
                  size="small"
                  startIcon={<SearchIcon />}
                  aria-label="Global search"
                  onClick={() => setSearchOpen(true)}
                  sx={{
                    bgcolor: (muiTheme) => muiTheme.palette.pastel.surfaceMuted,
                    color: 'text.secondary',
                    borderColor: 'divider',
                    whiteSpace: 'nowrap',
                    minWidth: { xs: 36, sm: 'auto' },
                    px: { xs: 0.75, sm: 1.5 },
                    flexShrink: 0,
                    '&:hover': {
                      bgcolor: (muiTheme) => muiTheme.palette.pastel.lavender,
                      borderColor: (muiTheme) => muiTheme.palette.pastel.lavenderBorder,
                      color: 'text.primary',
                    },
                    '& .MuiButton-startIcon': { mr: { xs: 0, sm: 1 } },
                  }}
                >
                  <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                    Search
                  </Box>
                  <Box component="span" sx={{ display: { xs: 'none', lg: 'inline' } }}>
                    {' '}
                    (Ctrl+K)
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
            '& .MuiDrawer-paper': {
              width: { xs: 'min(268px, 85vw)', sm: DRAWER_WIDTH },
              boxSizing: 'border-box',
            },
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
          <PageHelpProvider>
            {(pageHasOwnLine) => (
              <>
                {!pageHasOwnLine && (
                  <Container maxWidth="lg" sx={{ pt: 2 }}>
                    <PageHelpFallback />
                  </Container>
                )}
                <Outlet />
              </>
            )}
          </PageHelpProvider>
        </Box>
        {!session.user.mfaSetupRequired && (
          <GlobalSearchDialog
            open={searchOpen}
            companies={companies}
            currentCompany={current}
            session={session}
            onClose={() => setSearchOpen(false)}
          />
        )}
        {!session.user.mfaSetupRequired && current && (
          <TaskChooserDialog
            open={taskChooserOpen}
            onClose={() => setTaskChooserOpen(false)}
            companyId={current.id}
            canCreateAccounting={can(current.role, 'accounting', 'create')}
            canViewProjects={can(current.role, 'projects', 'view')}
            canCreateProjects={can(current.role, 'projects', 'create')}
          />
        )}
      </Box>
    </SyncStatusContext.Provider>
  );
}
