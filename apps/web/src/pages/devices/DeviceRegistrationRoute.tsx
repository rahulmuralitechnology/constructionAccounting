import { useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { AuthLayout, MfaChallengePage } from '@ledgerworks/ui';
import { ApiError, login, registerDevice, verifyMfa } from '../../api';
import { resolveLandingPath, type DeviceRegistrationData } from '../../session';
import { ServerConnectionNote } from '../server/ServerConnectionNote';

const OFFLINE_WIPED_MESSAGE =
  'Offline sign-in is unavailable because local data was wiped. Connect to your SAAMS Accountings server to sign in and register this device.';

export function DeviceRegistrationRoute() {
  const { connection, syncStatus } = useLoaderData() as DeviceRegistrationData;
  const navigate = useNavigate();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [challengeToken, setChallengeToken] = useState<string | null>(null);

  function fail(error: unknown) {
    setErrorMessage(error instanceof ApiError ? error.message : OFFLINE_WIPED_MESSAGE);
    setSubmitting(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '');
    const password = String(form.get('password') ?? '');
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await login({ email, password });
      if (result.mfaRequired) {
        setChallengeToken(result.challengeToken);
        setSubmitting(false);
      } else {
        await registerDevice().catch(() => null);
        navigate(await resolveLandingPath(result.session), { replace: true });
      }
    } catch (error) {
      fail(error);
    }
  }

  async function handleCode(code: string) {
    if (!challengeToken) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const session = await verifyMfa(challengeToken, code);
      await registerDevice().catch(() => null);
      navigate(await resolveLandingPath(session), { replace: true });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'MFA_CHALLENGE_EXPIRED') {
        setChallengeToken(null);
      }
      fail(error);
    }
  }

  if (challengeToken) {
    return (
      <MfaChallengePage
        onSubmit={handleCode}
        onCancel={() => {
          setChallengeToken(null);
          setErrorMessage(null);
        }}
        errorMessage={errorMessage}
        submitting={submitting}
      />
    );
  }

  return (
    <AuthLayout
      title="Device registration"
      description="Register this desktop computer with your SAAMS Accountings server to request offline access."
    >
      <Stack component="form" spacing={2} onSubmit={handleSubmit}>
        <Alert severity="warning">
          This device was de-registered by an administrator and its local offline database has been
          wiped. Sign in while connected to request a new device registration.
        </Alert>
        {syncStatus?.deviceId && (
          <Typography variant="body2" color="text.secondary">
            New device ID{' '}
            <Typography component="span" variant="code" aria-label="Device ID">
              {syncStatus.deviceId}
            </Typography>
          </Typography>
        )}
        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          required
          fullWidth
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          fullWidth
        />
        <Button type="submit" variant="contained" size="large" fullWidth disabled={submitting}>
          {submitting ? 'Registering…' : 'Sign in to register device'}
        </Button>
      </Stack>
      {connection && <ServerConnectionNote connection={connection} offlineReady={false} />}
    </AuthLayout>
  );
}
