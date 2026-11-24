import { useState } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import LogoutIcon from '@mui/icons-material/Logout';
import DevicesIcon from '@mui/icons-material/Devices';
import BusinessIcon from '@mui/icons-material/Business';
import SecurityIcon from '@mui/icons-material/Security';
import type { SessionInfo } from '@ledgerworks/core';
import PeopleIcon from '@mui/icons-material/People';
import ComputerIcon from '@mui/icons-material/Computer';
import { roleLabel, type CompanySummary, type DeviceInfo } from '@ledgerworks/domain';
import { ThisDeviceCard } from './devices/ThisDeviceCard';
import { logout, logoutAll } from '../api';

export interface HomeData {
  session: SessionInfo;
  companies: CompanySummary[];
  /** Present only in the desktop app. */
  device?: { info: DeviceInfo | null; error?: string };
}

export function HomePage() {
  const { session, companies, device } = useLoaderData() as HomeData;
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canManageUsers =
    session.user.isOwner || companies.some((company) => company.role === 'company_admin');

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
    <Container component="main" maxWidth="sm" sx={{ py: 6 }}>
      <Paper variant="outlined" sx={{ p: 4 }}>
        <Stack spacing={2}>
          <Typography variant="h4" component="h1">
            Welcome, {session.user.displayName}
          </Typography>
          <Typography color="text.secondary">Signed in as {session.user.email}</Typography>
          {error && <Alert severity="error">{error}</Alert>}
          <Stack
            component="nav"
            aria-label="Main menu"
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
          >
            <Button
              variant="contained"
              startIcon={<LogoutIcon />}
              onClick={() => signOut(false)}
              disabled={busy}
            >
              Sign out
            </Button>
            <Button
              variant="outlined"
              startIcon={<DevicesIcon />}
              onClick={() => signOut(true)}
              disabled={busy}
            >
              Sign out of all devices
            </Button>
            {session.user.isOwner && (
              <Button
                variant="text"
                startIcon={<BusinessIcon />}
                onClick={() => navigate('/companies')}
                disabled={busy}
              >
                Companies
              </Button>
            )}
            {session.user.isOwner && (
              <Button
                variant="text"
                startIcon={<ComputerIcon />}
                onClick={() => navigate('/devices')}
                disabled={busy}
              >
                Devices
              </Button>
            )}
            {canManageUsers && (
              <Button
                variant="text"
                startIcon={<PeopleIcon />}
                onClick={() => navigate('/users')}
                disabled={busy}
              >
                Users
              </Button>
            )}
            <Button
              variant="text"
              startIcon={<SecurityIcon />}
              onClick={() => navigate('/security')}
              disabled={busy}
            >
              Security settings
            </Button>
          </Stack>
        </Stack>
      </Paper>

      <Paper variant="outlined" sx={{ mt: 3 }}>
        <Typography variant="h6" component="h2" sx={{ px: 3, pt: 2.5, pb: 1 }}>
          Your companies
        </Typography>
        {companies.length === 0 ? (
          <Typography color="text.secondary" sx={{ px: 3, pb: 3 }}>
            You have not been given access to any company yet. Ask the owner to add you.
          </Typography>
        ) : (
          <List aria-label="Your companies">
            {companies.map((company) => (
              <ListItemButton
                key={company.id}
                onClick={() => navigate(`/c/${company.id}/ledgers`)}
                sx={{ px: 3 }}
              >
                <ListItemText
                  primary={company.legalName}
                  secondary={
                    company.role ? `${company.code} · ${roleLabel(company.role)}` : company.code
                  }
                />
                {company.status === 'inactive' && <Chip size="small" label="Inactive" />}
              </ListItemButton>
            ))}
          </List>
        )}
      </Paper>

      {device && <ThisDeviceCard device={device.info} error={device.error} />}
    </Container>
  );
}
