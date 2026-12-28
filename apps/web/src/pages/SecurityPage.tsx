import { useEffect, useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import type { MfaSetup, RemoteAccessConfigStatus, SessionInfo } from '@ledgerworks/core';
import { ApiError, disableMfa, enableMfa, getRemoteAccessConfig, setupMfa } from '../api';
import { PageHelpLine } from '../components/PageHelpLine';

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

function messageOf(error: unknown) {
  return error instanceof ApiError ? error.message : UNREACHABLE_MESSAGE;
}

export function SecurityPage() {
  const session = useLoaderData() as SessionInfo;
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disableOpen, setDisableOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [remoteAccess, setRemoteAccess] = useState<RemoteAccessConfigStatus | null>(null);

  const { mfaEnabled, mfaSetupRequired } = session.user;

  useEffect(() => {
    if (!session.user.isOwner || mfaSetupRequired) return;
    let active = true;
    void getRemoteAccessConfig()
      .then((status) => {
        if (active) setRemoteAccess(status);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mfaSetupRequired, session.user.isOwner]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  function startSetup() {
    void run(async () => setSetup(await setupMfa()));
  }

  function confirmSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get('code') ?? '');
    void run(async () => {
      const result = await enableMfa(code);
      setSetup(null);
      setRecoveryCodes(result.recoveryCodes);
    });
  }

  function finishSetup() {
    setRecoveryCodes(null);
    if (mfaSetupRequired) navigate('/home', { replace: true });
    else void revalidator.revalidate();
  }

  return (
    <Container component="main" maxWidth="sm" sx={{ py: 6 }}>
      <Stack spacing={3}>
        <Box>
          {!mfaSetupRequired && (
            <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/home')} sx={{ mb: 1 }}>
              Back to home
            </Button>
          )}
          <Typography variant="h4" component="h1">
            Security
          </Typography>
          <PageHelpLine />
          <Typography color="text.secondary">{session.user.email}</Typography>
        </Box>

        {mfaSetupRequired && !recoveryCodes && (
          <Alert severity="warning">
            Your administrator requires two-step verification. Set it up to continue.
          </Alert>
        )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Typography variant="h6" component="h2">
                Two-step verification
              </Typography>
              <Chip
                size="small"
                label={mfaEnabled || recoveryCodes ? 'On' : 'Off'}
                color={mfaEnabled || recoveryCodes ? 'success' : 'default'}
              />
            </Stack>
            <Typography variant="body2" color="text.secondary">
              After your password, SAAMS Accountings asks for a code from an authenticator app such
              as Google Authenticator or Microsoft Authenticator.
            </Typography>

            {error && <Alert severity="error">{error}</Alert>}

            {recoveryCodes ? (
              <RecoveryCodes codes={recoveryCodes} onDone={finishSetup} />
            ) : setup ? (
              <Stack component="form" spacing={2} onSubmit={confirmSetup}>
                <Typography variant="body2">
                  1. Scan this QR code with your authenticator app.
                </Typography>
                <Box
                  component="img"
                  src={setup.qrCode}
                  alt="QR code for your authenticator app"
                  sx={{ width: 200, height: 200, alignSelf: 'center' }}
                />
                <Typography variant="body2" color="text.secondary">
                  Can&apos;t scan it? Enter this key instead:
                </Typography>
                <Typography variant="code" aria-label="Setup key" sx={{ wordBreak: 'break-all' }}>
                  {setup.secret}
                </Typography>
                <Typography variant="body2">2. Enter the 6-digit code the app shows.</Typography>
                <TextField
                  label="6-digit code"
                  name="code"
                  autoComplete="one-time-code"
                  required
                  slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 7 } }}
                />
                <Stack direction="row" spacing={1.5}>
                  <Button type="submit" variant="contained" disabled={busy}>
                    Turn on
                  </Button>
                  <Button onClick={() => setSetup(null)} disabled={busy}>
                    Cancel
                  </Button>
                </Stack>
              </Stack>
            ) : mfaEnabled ? (
              <Box>
                <Button
                  variant="outlined"
                  color="error"
                  onClick={() => setDisableOpen(true)}
                  disabled={busy}
                >
                  Turn off two-step verification
                </Button>
              </Box>
            ) : (
              <Box>
                <Button variant="contained" onClick={startSetup} disabled={busy}>
                  Set up two-step verification
                </Button>
              </Box>
            )}
          </Stack>
        </Paper>

        {remoteAccess && (
          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={1.5}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                <Typography variant="h6" component="h2">
                  Remote access
                </Typography>
                <Chip
                  size="small"
                  color={remoteAccess.currentChannel === 'tailscale' ? 'info' : 'default'}
                  label={
                    remoteAccess.currentChannel === 'tailscale'
                      ? 'Tailscale HTTPS'
                      : remoteAccess.currentChannel === 'cloudflare_tunnel'
                        ? 'Cloudflare Tunnel (read-only)'
                        : 'Office LAN'
                  }
                />
              </Stack>
              <Typography variant="body2" color="text.secondary">
                Staff connect via the office LAN or Tailscale/Headscale mesh HTTPS address. External
                auditors use the dedicated Cloudflare Tunnel hostname, which enforces strictly
                read-only access at the server boundary.
              </Typography>
              <Stack spacing={0.5}>
                <Typography variant="body2">
                  <strong>Tailscale / Headscale hostname:</strong> {remoteAccess.tailscaleHost}
                </Typography>
                <Typography variant="body2">
                  <strong>External auditor tunnel hostname:</strong>{' '}
                  {remoteAccess.cloudflareAuditorHost}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Cloudflare Access header enforcement:{' '}
                  {remoteAccess.cloudflareAccessEnforced
                    ? 'Required'
                    : 'Optional (tunnel-header enforced)'}
                </Typography>
              </Stack>
            </Stack>
          </Paper>
        )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack spacing={1.5}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Typography variant="h6" component="h2">
                AI &amp; MCP connections
              </Typography>
              <Chip size="small" label="Read-only" color="info" variant="outlined" />
            </Stack>
            <Typography variant="body2" color="text.secondary">
              Create scoped read-only MCP access tokens to connect Cursor, Claude, Antigravity, or
              other AI agents and ask live SAAMS Accountings accounting, project, and policy
              questions.
            </Typography>
            <Box>
              <Button variant="outlined" onClick={() => navigate('/mcp')}>
                Manage MCP connections
              </Button>
            </Box>
          </Stack>
        </Paper>
      </Stack>

      <DisableMfaDialog
        open={disableOpen}
        onClose={() => setDisableOpen(false)}
        onDisabled={() => {
          setDisableOpen(false);
          void revalidator.revalidate();
        }}
      />
    </Container>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <Stack spacing={2}>
      <Alert severity="success">
        Two-step verification is on. Save these recovery codes somewhere safe. If you lose your
        phone, each code lets you sign in once. They will not be shown again.
      </Alert>
      <Grid
        container
        component="ul"
        aria-label="Recovery codes"
        spacing={1}
        sx={{ listStyle: 'none', p: 0, m: 0 }}
      >
        {codes.map((code) => (
          <Grid key={code} component="li" size={6}>
            <Typography variant="code">{code}</Typography>
          </Grid>
        ))}
      </Grid>
      <Box>
        <Button variant="contained" onClick={onDone}>
          I have saved my recovery codes
        </Button>
      </Box>
    </Stack>
  );
}

function DisableMfaDialog({
  open,
  onClose,
  onDisabled,
}: {
  open: boolean;
  onClose: () => void;
  onDisabled: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await disableMfa(String(new FormData(event.currentTarget).get('password') ?? ''));
      onDisabled();
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      slotProps={{ transition: { onExited: () => setError(null) } }}
    >
      <Box component="form" onSubmit={handleSubmit}>
        <DialogTitle>Turn off two-step verification?</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <DialogContentText>
              Your account will be protected by your password only. Your recovery codes will stop
              working.
            </DialogContentText>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField
              label="Current password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              fullWidth
              autoFocus
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" color="error" variant="contained" disabled={busy}>
            Turn off
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
