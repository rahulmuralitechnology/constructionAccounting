import { useEffect, useState } from 'react';
import { useLoaderData } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import LinearProgress from '@mui/material/LinearProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import CloudDownloadIcon from '@mui/icons-material/CloudDownload';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import SystemUpdateAltIcon from '@mui/icons-material/SystemUpdateAlt';
import type { DesktopAboutInfo, DesktopUpdateStatus } from '@ledgerworks/core';
import { BrandLogo } from '@ledgerworks/ui';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface AboutPageData {
  desktopAbout: DesktopAboutInfo | null;
  initialUpdateStatus: DesktopUpdateStatus | null;
}

export function AboutPage() {
  const { desktopAbout, initialUpdateStatus } = useLoaderData() as AboutPageData;
  const desktopApp = window.ledgerworks?.app;
  const [about, setAbout] = useState<DesktopAboutInfo | null>(desktopAbout);
  const [update, setUpdate] = useState<DesktopUpdateStatus | null>(initialUpdateStatus);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setAbout(desktopAbout);
    setUpdate(initialUpdateStatus);
  }, [desktopAbout, initialUpdateStatus]);

  async function refreshStatus() {
    if (!desktopApp) return;
    const [nextAbout, nextUpdate] = await Promise.all([
      desktopApp.about(),
      desktopApp.updateStatus(),
    ]);
    setAbout(nextAbout);
    setUpdate(nextUpdate);
  }

  async function handleCheckUpdates() {
    if (!desktopApp) return;
    setBusy(true);
    try {
      const next = await desktopApp.checkForUpdates();
      setUpdate(next);
      setAbout(await desktopApp.about());
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadUpdate() {
    if (!desktopApp) return;
    setBusy(true);
    try {
      const next = await desktopApp.downloadUpdate();
      setUpdate(next);
    } finally {
      setBusy(false);
    }
  }

  async function handleInstallAndRelaunch() {
    if (!desktopApp) return;
    setBusy(true);
    try {
      await desktopApp.installUpdateAndRelaunch();
    } catch {
      await refreshStatus();
      setBusy(false);
    }
  }

  const version = about?.version ?? 'Web client';

  return (
    <Container maxWidth="md" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          justifyContent="space-between"
          alignItems={{ sm: 'center' }}
        >
          <Box>
            <Stack direction="row" spacing={1} alignItems="center">
              <InfoOutlinedIcon color="primary" />
              <Typography variant="h4" component="h1">
                About
              </Typography>
            </Stack>
            <PageHelpLine />
            <Typography color="text.secondary" sx={{ mt: 0.5 }}>
              Application version, Windows NSIS installer channel, and on-premise auto-update
              status.
            </Typography>
          </Box>
          <BrandLogo variant="compact" />
        </Stack>

        <Grid container spacing={2}>
          <Grid size={{ xs: 12, sm: 6 }}>
            <Card variant="outlined">
              <CardContent>
                <Typography variant="overline" color="text.secondary">
                  Installed version
                </Typography>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.5 }}>
                  <Typography variant="h5" component="p">
                    {about ? `v${version}` : version}
                  </Typography>
                  {about?.updatedFromVersion && (
                    <Chip
                      size="small"
                      color="success"
                      label={`Updated from v${about.updatedFromVersion}`}
                    />
                  )}
                </Stack>
                {about && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                    Channel: NSIS signed installer (generic provider) · {about.platform} (
                    {about.arch})
                  </Typography>
                )}
              </CardContent>
            </Card>
          </Grid>

          <Grid size={{ xs: 12, sm: 6 }}>
            <Card variant="outlined">
              <CardContent>
                <Typography variant="overline" color="text.secondary">
                  Update server feed
                </Typography>
                <Typography
                  variant="body1"
                  fontWeight={500}
                  sx={{ mt: 0.5, wordBreak: 'break-all' }}
                >
                  {about?.updateFeedUrl ?? 'Served from connected on-prem host (/updates)'}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  Manifest verified with SHA-512 checksum and Authenticode signature checks.
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        </Grid>

        {desktopApp ? (
          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={2}>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={2}
                justifyContent="space-between"
                alignItems={{ sm: 'center' }}
              >
                <Box>
                  <Typography variant="h6" component="h2">
                    Desktop software updates
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Check your on-premise SAAMS Accountings server for newer signed Windows
                    releases.
                  </Typography>
                </Box>

                <Stack direction="row" spacing={1.5} useFlexGap flexWrap="wrap">
                  <Button
                    variant="outlined"
                    startIcon={
                      busy && update?.state === 'checking' ? (
                        <CircularProgress size={16} />
                      ) : (
                        <SystemUpdateAltIcon />
                      )
                    }
                    disabled={busy}
                    onClick={() => void handleCheckUpdates()}
                  >
                    Check for updates
                  </Button>

                  {update?.state === 'available' && (
                    <Button
                      variant="contained"
                      startIcon={<CloudDownloadIcon />}
                      disabled={busy}
                      onClick={() => void handleDownloadUpdate()}
                    >
                      Download update
                    </Button>
                  )}

                  {update?.state === 'downloaded' && (
                    <Button
                      variant="contained"
                      color="success"
                      startIcon={<RestartAltIcon />}
                      disabled={busy}
                      onClick={() => void handleInstallAndRelaunch()}
                    >
                      Install update &amp; relaunch
                    </Button>
                  )}
                </Stack>
              </Stack>

              {update?.state === 'downloading' && (
                <LinearProgress variant="determinate" value={update.downloadProgress} />
              )}

              {update?.state === 'available' && (
                <Alert severity="info">
                  Update available: <strong>v{update.availableVersion}</strong>
                  {update.releaseNotes ? ` — ${update.releaseNotes}` : ''}
                </Alert>
              )}

              {update?.state === 'downloaded' && (
                <Alert severity="success" icon={<CheckCircleOutlineIcon />}>
                  Update v{update.availableVersion} verified and ready to install (SHA-512
                  verified).
                </Alert>
              )}

              {update?.state === 'up-to-date' && (
                <Alert severity="success">
                  SAAMS Accountings Desktop v{update.currentVersion} is up to date.
                </Alert>
              )}

              {update?.state === 'error' && update.error && (
                <Alert severity="error">{update.error}</Alert>
              )}
            </Stack>
          </Paper>
        ) : (
          <Alert severity="info">
            You are using the SAAMS Accountings web application. Automatic NSIS installer updates
            run inside the Windows Desktop client connected to this server’s <code>/updates</code>{' '}
            feed.
          </Alert>
        )}
      </Stack>
    </Container>
  );
}
