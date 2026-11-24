import { useLocation, useNavigate } from 'react-router';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { CompanySummary } from '@ledgerworks/domain';

/** Company sections a user can stay on when switching company; detail pages go to their list. */
const SECTIONS = [
  'chart',
  'ledgers',
  'vouchers',
  'opening-balances',
  'trial-balance',
  'general-ledger',
  'profit-and-loss',
  'balance-sheet',
  'dimensions',
  'parties',
  'bills',
  'payments',
  'payables',
  'approvals',
  'approval-workflows',
  'period-close',
  'financial-years',
  'voucher-numbering',
  'projects',
] as const;

/**
 * The current company, always shown inside a company. Users with access to more than one
 * company can switch here and stay in the same section.
 */
export function CompanySwitcher({
  current,
  companies,
}: {
  current: CompanySummary;
  companies: CompanySummary[];
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const choices = companies.filter(
    (company) => company.status === 'active' || company.id === current.id,
  );

  if (choices.length <= 1) {
    return (
      <Typography aria-label="Current company" sx={{ fontWeight: 600 }} noWrap>
        {current.legalName}
      </Typography>
    );
  }

  const section = SECTIONS.find((path) => pathname.includes(`/${path}`)) ?? 'ledgers';
  return (
    <TextField
      select
      size="small"
      label="Current company"
      value={current.id}
      onChange={(event) => navigate(`/c/${event.target.value}/${section}`)}
      sx={{ minWidth: 260, maxWidth: 420 }}
    >
      {choices.map((company) => (
        <MenuItem key={company.id} value={company.id}>
          {company.legalName}
        </MenuItem>
      ))}
    </TextField>
  );
}
