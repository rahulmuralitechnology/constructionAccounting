import { memo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import type { Theme } from '@mui/material/styles';
import type { CompanySummary } from '@ledgerworks/domain';

/** Company sections a user can stay on when switching company; detail pages go to their list. */
const SECTIONS = [
  'overview',
  'chart',
  'ledgers',
  'banking/cheques',
  'banking',
  'cash-position',
  'vouchers',
  'opening-balances',
  'import',
  'migration',
  'trial-balance',
  'general-ledger',
  'profit-and-loss',
  'balance-sheet',
  'cash-flow',
  'ageing',
  'expense-reports',
  'project-reports',
  'dimensions',
  'tax-codes',
  'tax-reports',
  'tds',
  'parties',
  'bills',
  'recurring-bills',
  'retention-payable',
  'payments',
  'payables',
  'invoices',
  'receipts',
  'netting',
  'expense-policies',
  'expense-categories',
  'expenses',
  'tada-grades',
  'claims',
  'employee-advances',
  'reimbursements',
  'petty-cash',
  'billable-costs',
  'approvals',
  'approval-workflows',
  'document-templates',
  'period-close',
  'financial-years',
  'voucher-numbering',
  'projects',
] as const;

/**
 * The current company, always shown inside a company. Users with access to more than one
 * company can switch here and stay in the same section.
 */
export const CompanySwitcher = memo(function CompanySwitcher({
  current,
  companies,
}: {
  current: CompanySummary;
  companies: CompanySummary[];
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  // Phones have room for the short company code only; the full name would be cut to a few letters.
  const compact = useMediaQuery((theme: Theme) => theme.breakpoints.down('sm'));
  const choices = companies.filter(
    (company) => company.status === 'active' || company.id === current.id,
  );

  if (choices.length <= 1) {
    return (
      <Typography
        aria-label="Current company"
        sx={{
          fontWeight: 600,
          minWidth: 0,
          maxWidth: { xs: 108, sm: 180, md: 260, lg: 360 },
          fontSize: { xs: '0.875rem', sm: '1rem' },
        }}
        noWrap
      >
        {compact ? current.code : current.legalName}
      </Typography>
    );
  }

  const section = SECTIONS.find((path) => pathname.includes(`/${path}`)) ?? 'overview';
  const visibleChoices = !menuOpen && choices.length > 25 ? [current] : choices;
  return (
    <TextField
      select
      size="small"
      value={current.id}
      onChange={(event) => navigate(`/c/${event.target.value}/${section}`)}
      slotProps={{
        // Named for screen readers; a floating label is cut off by the top bar.
        select: {
          SelectDisplayProps: { 'aria-label': 'Current company', 'aria-labelledby': undefined },
          onOpen: () => setMenuOpen(true),
          onClose: () => setMenuOpen(false),
          renderValue: () => (compact ? current.code : current.legalName),
        },
      }}
      sx={{
        minWidth: { xs: 84, sm: 136, md: 190, lg: 240 },
        maxWidth: { xs: 124, sm: 185, md: 260, lg: 360 },
        flexShrink: 1,
        '& .MuiSelect-select': {
          pl: { xs: 1.25, sm: 1.75 },
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        },
      }}
    >
      {visibleChoices.map((company) => (
        <MenuItem key={company.id} value={company.id}>
          {company.legalName}
        </MenuItem>
      ))}
    </TextField>
  );
});
