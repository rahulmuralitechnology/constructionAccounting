import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useLoaderData, useSearchParams } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardActions from '@mui/material/CardActions';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Divider from '@mui/material/Divider';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import LaunchIcon from '@mui/icons-material/Launch';
import MenuBookIcon from '@mui/icons-material/MenuBook';
import PlayCircleOutlineIcon from '@mui/icons-material/PlayCircleOutline';
import {
  HELP_ROLE_LABELS,
  availableHelpRolesForUser,
  findHelpGuide,
  guidesForRole,
  helpRoleForMember,
  isHelpRole,
  searchHelpGuides,
  type CompanySummary,
  type HelpGuide,
  type HelpRole,
} from '@ledgerworks/domain';
import type { SessionInfo } from '@ledgerworks/core';
import { GettingStartedDialog } from '../../components/GettingStartedDialog';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface HelpCentreData {
  session: SessionInfo;
  companies: CompanySummary[];
}

export function HelpCentrePage() {
  const { session, companies } = useLoaderData() as HelpCentreData;
  const [searchParams, setSearchParams] = useSearchParams();

  const companyIdParam = searchParams.get('companyId');
  const activeCompany =
    (companyIdParam && companies.find((c) => c.id === companyIdParam)) ||
    (companies.length === 1 ? companies[0] : undefined);

  const permittedRoles = useMemo(
    () =>
      availableHelpRolesForUser({
        isOwner: session.user.isOwner,
        activeCompanyRole: activeCompany?.role ?? undefined,
        allCompanyRoles: companies.map((c) => c.role),
      }),
    [activeCompany?.role, companies, session.user.isOwner],
  );

  const defaultRole: HelpRole = activeCompany
    ? helpRoleForMember(session.user.isOwner, activeCompany.role)
    : (permittedRoles[0] ?? 'owner');

  const roleParam = searchParams.get('role');
  const initialRole: HelpRole =
    isHelpRole(roleParam) && permittedRoles.includes(roleParam) ? roleParam : defaultRole;

  const [selectedRole, setSelectedRole] = useState<HelpRole>(initialRole);
  const [query, setQuery] = useState('');
  const [tourOpen, setTourOpen] = useState(false);

  useEffect(() => {
    setSelectedRole(initialRole);
  }, [initialRole]);

  const guideParam = searchParams.get('guide');
  const deepLinkedGuide = useMemo(() => findHelpGuide(guideParam), [guideParam]);

  const roleGuides = useMemo(() => guidesForRole(selectedRole), [selectedRole]);
  const filteredGuides = useMemo(() => searchHelpGuides(roleGuides, query), [roleGuides, query]);

  // If a contextual link points to a guide that wasn't in the primary role filter (e.g. Auditor opening Claims guide),
  // surface that contextual guide first so contextual help never lands on an empty result.
  const displayedGuides: HelpGuide[] = useMemo(() => {
    if (!deepLinkedGuide) return filteredGuides;
    if (query.trim()) return filteredGuides;
    const withoutTarget = filteredGuides.filter((g) => g.id !== deepLinkedGuide.id);
    return [deepLinkedGuide, ...withoutTarget];
  }, [deepLinkedGuide, filteredGuides, query]);

  const canSwitchRoles = session.user.isOwner || permittedRoles.length > 1;

  function handleRoleTab(nextRole: HelpRole) {
    setSelectedRole(nextRole);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('role', nextRole);
    nextParams.delete('guide');
    setSearchParams(nextParams, { replace: true });
  }

  return (
    <Container maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          justifyContent="space-between"
          alignItems={{ sm: 'center' }}
        >
          <Box>
            <Stack direction="row" spacing={1} alignItems="center">
              <MenuBookIcon color="primary" />
              <Typography variant="h4" component="h1">
                Help centre
              </Typography>
            </Stack>
            <PageHelpLine />
            <Typography color="text.secondary" sx={{ mt: 0.5 }}>
              Role-based operational guides and step-by-step workflows for SAAMS Accountings teams.
            </Typography>
          </Box>
          <Stack
            direction="row"
            spacing={1.5}
            useFlexGap
            sx={{ alignItems: 'center', flexWrap: 'wrap' }}
          >
            <Button
              variant="outlined"
              size="small"
              startIcon={<PlayCircleOutlineIcon />}
              onClick={() => setTourOpen(true)}
            >
              Launch 2-min interactive tour
            </Button>
            <Chip
              icon={<HelpOutlineIcon />}
              color="primary"
              variant="outlined"
              label={`Role view: ${HELP_ROLE_LABELS[selectedRole]}`}
            />
          </Stack>
        </Stack>

        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Stack spacing={2}>
            {canSwitchRoles && (
              <Tabs
                value={selectedRole}
                onChange={(_, next: HelpRole) => handleRoleTab(next)}
                variant="scrollable"
                scrollButtons="auto"
                aria-label="Help role guides"
              >
                {permittedRoles.map((r) => (
                  <Tab key={r} value={r} label={HELP_ROLE_LABELS[r]} />
                ))}
              </Tabs>
            )}

            <TextField
              label="Search help guides"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              size="small"
              fullWidth
              placeholder="Search vouchers, claims, petty cash, billing, migration…"
            />
          </Stack>
        </Paper>

        {deepLinkedGuide && (
          <Alert severity="info">
            Opened contextual guide: <strong>{deepLinkedGuide.title}</strong>
          </Alert>
        )}

        {displayedGuides.length === 0 ? (
          <Alert severity="warning">
            No guides match “{query}” for the {HELP_ROLE_LABELS[selectedRole]} role.
          </Alert>
        ) : (
          <Stack spacing={2.5} aria-label="Role guide set">
            {displayedGuides.map((guide) => {
              const isHighlighted = deepLinkedGuide?.id === guide.id;
              const openPath =
                guide.companyRouteSegment && activeCompany
                  ? `/c/${activeCompany.id}/${guide.companyRouteSegment}`
                  : guide.groupRoutePath;
              return (
                <Card
                  key={guide.id}
                  id={`guide-${guide.id}`}
                  variant="outlined"
                  sx={{
                    borderColor: isHighlighted ? 'primary.main' : 'divider',
                    borderWidth: isHighlighted ? 2 : 1,
                  }}
                >
                  <CardContent>
                    <Stack spacing={1.5}>
                      <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        spacing={1}
                        justifyContent="space-between"
                        alignItems={{ sm: 'center' }}
                      >
                        <Typography variant="h5" component="h2">
                          {guide.title}
                        </Typography>
                        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
                          {guide.roles.map((r) => (
                            <Chip
                              key={r}
                              size="small"
                              label={HELP_ROLE_LABELS[r]}
                              color={r === selectedRole ? 'primary' : 'default'}
                              variant="outlined"
                            />
                          ))}
                        </Stack>
                      </Stack>

                      <Typography color="text.secondary">{guide.summary}</Typography>
                      <Divider />

                      <Stack spacing={2}>
                        {guide.sections.map((section) => (
                          <Box key={section.heading}>
                            <Typography variant="subtitle1" fontWeight={600}>
                              {section.heading}
                            </Typography>
                            <List dense disablePadding>
                              {section.steps.map((step) => (
                                <ListItem key={step} disableGutters sx={{ py: 0.25 }}>
                                  <ListItemText primary={`• ${step}`} />
                                </ListItem>
                              ))}
                            </List>
                          </Box>
                        ))}
                      </Stack>
                    </Stack>
                  </CardContent>
                  {openPath && (
                    <CardActions sx={{ px: 2, pb: 2, pt: 0 }}>
                      <Button
                        component={RouterLink}
                        to={openPath}
                        size="small"
                        endIcon={<LaunchIcon />}
                      >
                        Open {guide.shortTitle}
                      </Button>
                    </CardActions>
                  )}
                </Card>
              );
            })}
          </Stack>
        )}
      </Stack>

      <GettingStartedDialog
        open={tourOpen}
        onClose={() => setTourOpen(false)}
        isOwner={session.user.isOwner}
      />
    </Container>
  );
}
