import { useState, type ReactNode } from 'react';
import { Link as RouterLink, Outlet, useLoaderData, useLocation, useParams } from 'react-router';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import ListSubheader from '@mui/material/ListSubheader';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import BusinessIcon from '@mui/icons-material/Business';
import ComputerIcon from '@mui/icons-material/Computer';
import RequestQuoteIcon from '@mui/icons-material/RequestQuote';
import PaymentsIcon from '@mui/icons-material/Payments';
import PendingActionsIcon from '@mui/icons-material/PendingActions';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import RuleFolderIcon from '@mui/icons-material/RuleFolder';
import ContactsIcon from '@mui/icons-material/Contacts';
import EngineeringIcon from '@mui/icons-material/Engineering';
import EventIcon from '@mui/icons-material/Event';
import HomeIcon from '@mui/icons-material/Home';
import LockClockIcon from '@mui/icons-material/LockClock';
import MenuIcon from '@mui/icons-material/Menu';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import NumbersIcon from '@mui/icons-material/Numbers';
import PeopleIcon from '@mui/icons-material/People';
import BalanceIcon from '@mui/icons-material/Balance';
import InputIcon from '@mui/icons-material/Input';
import SellIcon from '@mui/icons-material/Sell';
import PostAddIcon from '@mui/icons-material/PostAdd';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import SecurityIcon from '@mui/icons-material/Security';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import type { SessionInfo } from '@ledgerworks/core';
import { can, type CompanySummary } from '@ledgerworks/domain';
import { CompanySwitcher } from './CompanySwitcher';

export interface LayoutData {
  session: SessionInfo;
  companies: CompanySummary[];
}

interface NavItem {
  label: string;
  to: string;
  icon: ReactNode;
}

const DRAWER_WIDTH = 248;

function groupItems(session: SessionInfo, companies: CompanySummary[]): NavItem[] {
  const { isOwner } = session.user;
  const managesUsers = isOwner || companies.some((company) => company.role === 'company_admin');
  return [
    { label: 'Home', to: '/home', icon: <HomeIcon /> },
    ...(isOwner ? [{ label: 'Companies', to: '/companies', icon: <BusinessIcon /> }] : []),
    ...(managesUsers ? [{ label: 'Users', to: '/users', icon: <PeopleIcon /> }] : []),
    ...(isOwner ? [{ label: 'Devices', to: '/devices', icon: <ComputerIcon /> }] : []),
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
          { label: 'Vouchers', to: `${base}/vouchers`, icon: <PostAddIcon /> },
          { label: 'Parties', to: `${base}/parties`, icon: <ContactsIcon /> },
          { label: 'Supplier bills', to: `${base}/bills`, icon: <RequestQuoteIcon /> },
          { label: 'Supplier payments', to: `${base}/payments`, icon: <PaymentsIcon /> },
          { label: 'Payables', to: `${base}/payables`, icon: <PendingActionsIcon /> },
          ...(can(company.role, 'accounting', 'approve')
            ? [{ label: 'Approvals', to: `${base}/approvals`, icon: <FactCheckIcon /> }]
            : []),
          { label: 'Opening balances', to: `${base}/opening-balances`, icon: <InputIcon /> },
          { label: 'Trial balance', to: `${base}/trial-balance`, icon: <BalanceIcon /> },
          { label: 'General ledger', to: `${base}/general-ledger`, icon: <MenuBookIcon /> },
          { label: 'Profit and loss', to: `${base}/profit-and-loss`, icon: <TrendingUpIcon /> },
          { label: 'Balance sheet', to: `${base}/balance-sheet`, icon: <AccountBalanceIcon /> },
          { label: 'Cost dimensions', to: `${base}/dimensions`, icon: <SellIcon /> },
          { label: 'Period close', to: `${base}/period-close`, icon: <LockClockIcon /> },
          { label: 'Financial years', to: `${base}/financial-years`, icon: <EventIcon /> },
          { label: 'Voucher numbering', to: `${base}/voucher-numbering`, icon: <NumbersIcon /> },
          {
            label: 'Approval workflows',
            to: `${base}/approval-workflows`,
            icon: <RuleFolderIcon />,
          },
        ]
      : []),
    ...(can(company.role, 'projects', 'view')
      ? [{ label: 'Projects', to: `${base}/projects`, icon: <EngineeringIcon /> }]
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
          selected={pathname === item.to || pathname.startsWith(`${item.to}/`)}
          onClick={onNavigate}
          sx={{ mx: 1, borderRadius: 1 }}
        >
          <ListItemIcon sx={{ minWidth: 36 }}>{item.icon}</ListItemIcon>
          <ListItemText primary={item.label} />
        </ListItemButton>
      ))}
    </List>
  );
}

/** Frame for signed-in pages: app bar with the current company, and navigation by permission. */
export function AppLayout() {
  const { session, companies } = useLoaderData() as LayoutData;
  const { companyId } = useParams();
  const theme = useTheme();
  const wide = useMediaQuery(theme.breakpoints.up('md'));
  const [open, setOpen] = useState(false);
  const current = companyId ? companies.find((company) => company.id === companyId) : undefined;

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
        items={groupItems(session, companies)}
        onNavigate={() => setOpen(false)}
      />
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      <AppBar
        position="fixed"
        color="inherit"
        elevation={0}
        sx={{ zIndex: theme.zIndex.drawer + 1, borderBottom: 1, borderColor: 'divider' }}
      >
        <Toolbar sx={{ gap: 2 }}>
          {!wide && (
            <IconButton edge="start" aria-label="Open navigation" onClick={() => setOpen(true)}>
              <MenuIcon />
            </IconButton>
          )}
          <Typography variant="h6" component="div" color="primary" sx={{ fontWeight: 700 }}>
            LedgerWorks
          </Typography>
          <Box sx={{ flexGrow: 1 }} />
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
        <Outlet />
      </Box>
    </Box>
  );
}
