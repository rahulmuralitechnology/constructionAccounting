import type { ReactNode } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { resolveContextualHelpGuide, roleLabel, type CompanySummary } from '@ledgerworks/domain';
import { HelpLink } from '../help/HelpLink';

const SECTIONS = [
  { label: 'Chart of accounts', path: 'chart' },
  { label: 'Ledgers', path: 'ledgers' },
  { label: 'Vouchers', path: 'vouchers' },
  { label: 'Financial years', path: 'financial-years' },
  { label: 'Projects', path: 'projects' },
] as const;

/** Title block for pages inside a company: company name, role, section tabs and page actions. */
export function CompanyHeader({
  company,
  title,
  actions,
}: {
  company: CompanySummary;
  title: string;
  actions?: ReactNode;
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const section = SECTIONS.find(({ path }) => pathname.includes(`/${path}`))?.path ?? false;
  const contextualGuide = resolveContextualHelpGuide(pathname);

  return (
    <Box>
      <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/home')} sx={{ mb: 1 }}>
        Back to home
      </Button>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="overline" color="secondary">
            {company.legalName}
          </Typography>
          <Typography variant="h4" component="h1">
            {title}
          </Typography>
          <Typography variant="body2" color="text.secondary" aria-label="Your role">
            {company.role ? roleLabel(company.role) : 'Owner'}
          </Typography>
        </Box>
        {(contextualGuide || actions) && (
          <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            {contextualGuide && (
              <HelpLink
                guideId={contextualGuide.id}
                label={contextualGuide.linkLabel}
                companyId={company.id}
              />
            )}
            {actions}
          </Stack>
        )}
      </Stack>
      <Tabs
        value={section}
        aria-label="Company sections"
        variant="scrollable"
        scrollButtons="auto"
        sx={{ mt: 2, maxWidth: '100%' }}
      >
        {SECTIONS.map(({ label, path }) => (
          <Tab
            key={path}
            label={label}
            value={path}
            component={RouterLink}
            to={`/c/${company.id}/${path}`}
          />
        ))}
      </Tabs>
    </Box>
  );
}
