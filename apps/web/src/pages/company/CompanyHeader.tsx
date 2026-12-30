import type { ReactNode } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { resolveContextualHelpGuide, roleLabel, type CompanySummary } from '@ledgerworks/domain';
import { findWorkspaceForPath } from '../../layout/navigation';
import { HelpLink } from '../help/HelpLink';
import { PageHelpLine } from '../../components/PageHelpLine';

/** Title block for pages inside a company: company name, role, consolidated workspace tabs and page actions. */
export function CompanyHeader({
  company,
  title,
  subtitle,
  actions,
}: {
  company: CompanySummary;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const matchedWorkspace = findWorkspaceForPath(pathname, company);
  const contextualGuide = resolveContextualHelpGuide(pathname);

  return (
    <Box>
      <Button
        size="small"
        color="inherit"
        startIcon={<ArrowBackIcon />}
        onClick={() => navigate('/home')}
        sx={{ mb: 1, color: 'text.secondary', px: 1, ml: -1 }}
      >
        Back to home
      </Button>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-end' } }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="overline" color="secondary" component="p">
            {company.legalName}
          </Typography>
          <Stack
            direction="row"
            spacing={1.25}
            useFlexGap
            sx={{ alignItems: 'center', flexWrap: 'wrap' }}
          >
            <Typography variant="h4" component="h1">
              {title}
            </Typography>
            <Typography
              variant="caption"
              color="primary.dark"
              aria-label="Your role"
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                px: 1.25,
                py: 0.25,
                borderRadius: 99,
                bgcolor: (theme) => theme.palette.pastel.lavender,
                border: 1,
                borderColor: (theme) => theme.palette.pastel.lavenderBorder,
                fontWeight: 600,
              }}
            >
              {company.role ? roleLabel(company.role) : 'Owner'}
            </Typography>
          </Stack>
          {subtitle && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              {subtitle}
            </Typography>
          )}
          <PageHelpLine />
        </Box>
        {(contextualGuide || actions) && (
          <Stack
            direction="row"
            spacing={1.5}
            useFlexGap
            sx={{ alignItems: 'center', flexWrap: 'wrap' }}
          >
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
      {matchedWorkspace && matchedWorkspace.visibleTabs.length > 1 && (() => {
        const groupLabels = [
          ...new Set(
            matchedWorkspace.visibleTabs
              .map((tab) => tab.groupLabel)
              .filter((label): label is string => Boolean(label)),
          ),
        ];
        const activeTabDef = matchedWorkspace.visibleTabs.find(
          (tab) => tab.path === matchedWorkspace.activeTab,
        );
        const activeGroup = activeTabDef?.groupLabel;
        const otherGroup = groupLabels.find((label) => label !== activeGroup);
        const firstOtherTab = otherGroup
          ? matchedWorkspace.visibleTabs.find((tab) => tab.groupLabel === otherGroup)
          : undefined;

        return (
          <Box sx={{ mt: 2 }}>
            {groupLabels.length > 1 && activeGroup && (
              <Stack
                direction="row"
                spacing={1}
                useFlexGap
                sx={{ alignItems: 'center', mb: 0.75, flexWrap: 'wrap' }}
              >
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                  Section: {activeGroup}
                </Typography>
                {firstOtherTab && otherGroup && (
                  <Chip
                    component={RouterLink}
                    to={`/c/${company.id}/${firstOtherTab.path}`}
                    clickable
                    size="small"
                    variant="outlined"
                    label={`Jump to ${otherGroup}: ${firstOtherTab.label}`}
                  />
                )}
              </Stack>
            )}
            <Tabs
              value={matchedWorkspace.activeTab}
              aria-label={`${matchedWorkspace.workspace.label} tabs`}
              variant="scrollable"
              scrollButtons="auto"
              sx={{ maxWidth: '100%', borderBottom: 1, borderColor: 'divider' }}
            >
              {matchedWorkspace.visibleTabs.map((tab) => (
                <Tab
                  key={tab.path}
                  label={
                    tab.tooltip ? (
                      <Tooltip describeChild title={tab.tooltip} arrow>
                        <span>{tab.label}</span>
                      </Tooltip>
                    ) : (
                      tab.label
                    )
                  }
                  value={tab.path}
                  component={RouterLink}
                  to={`/c/${company.id}/${tab.path}`}
                />
              ))}
            </Tabs>
          </Box>
        );
      })()}
    </Box>
  );
}
