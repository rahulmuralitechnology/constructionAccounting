import { useState } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Divider from '@mui/material/Divider';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import BusinessIcon from '@mui/icons-material/Business';
import ComputerIcon from '@mui/icons-material/Computer';
import DashboardIcon from '@mui/icons-material/Dashboard';
import DevicesIcon from '@mui/icons-material/Devices';
import LogoutIcon from '@mui/icons-material/Logout';
import PeopleIcon from '@mui/icons-material/People';
import SecurityIcon from '@mui/icons-material/Security';
import type { SessionInfo } from '@ledgerworks/core';
import {
  formatPaise,
  roleLabel,
  type CompanySummary,
  type DeviceInfo,
  type SyncStatus,
} from '@ledgerworks/domain';
import { ThisDeviceCard } from './devices/ThisDeviceCard';
import { logout, logoutAll } from '../api';
import { PageHelpLine } from '../components/PageHelpLine';

export interface HomeCompanyCardSummary {
  companyId: string;
  cashAndBankPaise: number | null;
  toCollectPaise: number | null;
  toPayPaise: number | null;
  activeProjectCount: number | null;
  pendingApprovalsCount: number | null;
}

export interface HomeData {
  session: SessionInfo;
  companies: CompanySummary[];
  companyCards?: Record<string, HomeCompanyCardSummary>;
  /** Present only in the desktop app. */
  device?: { info: DeviceInfo | null; error?: string };
  syncStatus?: SyncStatus | null;
}

export function HomePage() {
  const { session, companies, companyCards, device, syncStatus } = useLoaderData() as HomeData;
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canManageUsers =
    session.user.isOwner || companies.some((company) => company.role === 'company_admin');
  const canManageDevices =
    session.user.isOwner ||
    companies.some((company) => company.status === 'active' && company.role === 'company_admin');

  async function signOut(everywhere: boolean) {
    setBusy(true);
    setError(null);
    try {
      await (everywhere ? logoutAll() : logout());
      navigate(everywhere ? '/?reason=signed-out-everywhere' : '/', { replace: true });
    } catch {
      setError('Sign-out failed. Check your connection and try again.');
      setBusy(false);
    }
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 3, sm: 5 } }}>
      <Paper
        elevation={0}
        sx={{
          p: { xs: 2.5, sm: 4 },
          borderRadius: 2,
          color: '#ffffff',
          background:
            'radial-gradient(circle at 92% 14%, rgba(217, 119, 6, 0.2) 0%, transparent 45%), linear-gradient(135deg, #0f172a 0%, #1e293b 65%, #273549 100%)',
          boxShadow: '0 18px 40px rgba(15, 23, 42, 0.16), 0 4px 12px rgba(15, 23, 42, 0.08)',
        }}
      >
        <Stack spacing={2.5}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Box>
              <Typography
                variant="overline"
                sx={{ color: 'secondary.light', display: 'block', mb: 0.25 }}
              >
                SAAMS Accountings
              </Typography>
              <Typography variant="h4" component="h1" sx={{ color: '#ffffff' }}>
                Welcome, {session.user.displayName}
              </Typography>
              <PageHelpLine />
              <Typography sx={{ color: 'rgba(255, 255, 255, 0.72)', mt: 0.25 }}>
                Signed in as {session.user.email}
              </Typography>
            </Box>
            {session.user.isOwner && (
              <Button
                variant="contained"
                color="secondary"
                size="large"
                startIcon={<DashboardIcon />}
                onClick={() => navigate('/owner-dashboard')}
                disabled={busy}
                sx={{ boxShadow: '0 6px 18px rgba(180, 83, 9, 0.35)', flexShrink: 0 }}
              >
                Owner Dashboard
              </Button>
            )}
          </Stack>
          {error && <Alert severity="error">{error}</Alert>}
          <Stack
            component="nav"
            aria-label="Main menu"
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1}
            useFlexGap
            sx={{ flexWrap: 'wrap', pt: 0.5 }}
          >
            <Button
              variant="outlined"
              size="small"
              startIcon={<LogoutIcon />}
              onClick={() => signOut(false)}
              disabled={busy}
              sx={{
                color: '#ffffff',
                bgcolor: 'rgba(255, 255, 255, 0.08)',
                borderColor: 'rgba(255, 255, 255, 0.24)',
                '&:hover': {
                  bgcolor: 'rgba(255, 255, 255, 0.16)',
                  borderColor: 'rgba(255, 255, 255, 0.4)',
                },
              }}
            >
              Sign out
            </Button>
            <Button
              variant="outlined"
              size="small"
              startIcon={<DevicesIcon />}
              onClick={() => signOut(true)}
              disabled={busy}
              sx={{
                color: '#ffffff',
                bgcolor: 'rgba(255, 255, 255, 0.08)',
                borderColor: 'rgba(255, 255, 255, 0.24)',
                '&:hover': {
                  bgcolor: 'rgba(255, 255, 255, 0.16)',
                  borderColor: 'rgba(255, 255, 255, 0.4)',
                },
              }}
            >
              Sign out of all devices
            </Button>
            {session.user.isOwner && (
              <Button
                variant="text"
                size="small"
                startIcon={<BusinessIcon />}
                onClick={() => navigate('/companies')}
                disabled={busy}
                sx={{
                  color: 'rgba(255, 255, 255, 0.9)',
                  '&:hover': { bgcolor: 'rgba(255, 255, 255, 0.12)' },
                }}
              >
                Companies
              </Button>
            )}
            {canManageDevices && (
              <Button
                variant="text"
                size="small"
                startIcon={<ComputerIcon />}
                onClick={() => navigate('/devices')}
                disabled={busy}
                sx={{
                  color: 'rgba(255, 255, 255, 0.9)',
                  '&:hover': { bgcolor: 'rgba(255, 255, 255, 0.12)' },
                }}
              >
                Devices
              </Button>
            )}
            {canManageUsers && (
              <Button
                variant="text"
                size="small"
                startIcon={<PeopleIcon />}
                onClick={() => navigate('/users')}
                disabled={busy}
                sx={{
                  color: 'rgba(255, 255, 255, 0.9)',
                  '&:hover': { bgcolor: 'rgba(255, 255, 255, 0.12)' },
                }}
              >
                Users
              </Button>
            )}
            <Button
              variant="text"
              size="small"
              startIcon={<SecurityIcon />}
              onClick={() => navigate('/security')}
              disabled={busy}
              sx={{
                color: 'rgba(255, 255, 255, 0.9)',
                '&:hover': { bgcolor: 'rgba(255, 255, 255, 0.12)' },
              }}
            >
              Security settings
            </Button>
          </Stack>
        </Stack>
      </Paper>

      <Box sx={{ mt: 3 }}>
        <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
          Your companies
        </Typography>
        {companies.length === 0 ? (
          <Paper variant="outlined" sx={{ p: 3 }}>
            <Typography color="text.secondary">
              You have not been given access to any company yet. Ask the owner to add you.
            </Typography>
          </Paper>
        ) : (
          <Grid container spacing={2} aria-label="Your companies">
            {companies.map((company) => {
              const summary = companyCards?.[company.id];
              return (
                <Grid key={company.id} size={{ xs: 12, md: 6 }}>
                  <Card variant="outlined" sx={{ height: '100%' }}>
                    <CardActionArea
                      onClick={() => navigate(`/c/${company.id}/overview`)}
                      sx={{ height: '100%', alignItems: 'stretch' }}
                    >
                      <CardContent>
                        <Stack spacing={1.5}>
                          <Stack
                            direction="row"
                            spacing={1}
                            sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
                          >
                            <Box sx={{ minWidth: 0 }}>
                              <Typography variant="h6" component="h3" noWrap>
                                {company.legalName}
                              </Typography>
                              <Typography variant="body2" color="text.secondary">
                                {company.role
                                  ? `${company.code} · ${roleLabel(company.role)}`
                                  : company.code}
                              </Typography>
                            </Box>
                            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                              {company.status === 'inactive' && (
                                <Chip size="small" label="Inactive" />
                              )}
                              {summary &&
                                summary.pendingApprovalsCount !== null &&
                                summary.pendingApprovalsCount > 0 && (
                                  <Chip
                                    size="small"
                                    color="warning"
                                    label={`${summary.pendingApprovalsCount} pending`}
                                  />
                                )}
                              <ArrowForwardIcon fontSize="small" color="action" />
                            </Stack>
                          </Stack>

                          {summary && (
                            <>
                              <Divider />
                              <Grid container spacing={1.25}>
                                {summary.cashAndBankPaise !== null && (
                                  <Grid size={{ xs: 6, sm: 3 }}>
                                    <Box
                                      sx={{
                                        p: 1,
                                        borderRadius: 2,
                                        bgcolor: 'background.default',
                                      }}
                                    >
                                      <Typography variant="caption" color="text.secondary">
                                        Cash &amp; Bank
                                      </Typography>
                                      <Typography
                                        variant="body2"
                                        sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                                      >
                                        {formatPaise(summary.cashAndBankPaise)}
                                      </Typography>
                                    </Box>
                                  </Grid>
                                )}
                                {summary.toCollectPaise !== null && (
                                  <Grid size={{ xs: 6, sm: 3 }}>
                                    <Box
                                      sx={{
                                        p: 1,
                                        borderRadius: 2,
                                        bgcolor: 'background.default',
                                      }}
                                    >
                                      <Typography variant="caption" color="text.secondary">
                                        To Collect
                                      </Typography>
                                      <Typography
                                        variant="body2"
                                        sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                                      >
                                        {formatPaise(summary.toCollectPaise)}
                                      </Typography>
                                    </Box>
                                  </Grid>
                                )}
                                {summary.toPayPaise !== null && (
                                  <Grid size={{ xs: 6, sm: 3 }}>
                                    <Box
                                      sx={{
                                        p: 1,
                                        borderRadius: 2,
                                        bgcolor: 'background.default',
                                      }}
                                    >
                                      <Typography variant="caption" color="text.secondary">
                                        To Pay
                                      </Typography>
                                      <Typography
                                        variant="body2"
                                        sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                                      >
                                        {formatPaise(summary.toPayPaise)}
                                      </Typography>
                                    </Box>
                                  </Grid>
                                )}
                                {summary.activeProjectCount !== null && (
                                  <Grid size={{ xs: 6, sm: 3 }}>
                                    <Box
                                      sx={{
                                        p: 1,
                                        borderRadius: 2,
                                        bgcolor: 'background.default',
                                      }}
                                    >
                                      <Typography variant="caption" color="text.secondary">
                                        Active Projects
                                      </Typography>
                                      <Typography
                                        variant="body2"
                                        sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                                      >
                                        {summary.activeProjectCount}
                                      </Typography>
                                    </Box>
                                  </Grid>
                                )}
                              </Grid>
                            </>
                          )}
                        </Stack>
                      </CardContent>
                    </CardActionArea>
                  </Card>
                </Grid>
              );
            })}
          </Grid>
        )}
      </Box>

      {device && (
        <ThisDeviceCard device={device.info} error={device.error} syncStatus={syncStatus} />
      )}
    </Container>
  );
}
