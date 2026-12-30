import { useEffect } from 'react';
import { useNavigate, useRouteError } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { ApiError } from '../api';
import {
  isStaleChunkError,
  resolveAuthRedirectPath,
  shouldAttemptChunkReload,
} from '../networkResilience';

export function ErrorPage() {
  const error = useRouteError();
  const navigate = useNavigate();

  const isUnauthorized = error instanceof ApiError && error.status === 401;
  const authRedirect = isUnauthorized ? resolveAuthRedirectPath(error.code) : null;
  const isChunkError = !isUnauthorized && isStaleChunkError(error);

  useEffect(() => {
    if (authRedirect) {
      navigate(authRedirect, { replace: true });
      return;
    }
    if (isChunkError && shouldAttemptChunkReload(window.sessionStorage)) {
      window.location.reload();
    }
  }, [authRedirect, isChunkError, navigate]);

  // Missing records and records in companies the user cannot open: the server's message says which.
  if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
    return (
      <Container component="main" maxWidth="sm" sx={{ py: 6 }}>
        <Stack spacing={3}>
          <Typography variant="h4" component="h1">
            {error.status === 403 ? 'Access denied' : 'Not found'}
          </Typography>
          <Alert severity="warning">{error.message}</Alert>
          <Stack direction="row">
            <Button variant="contained" onClick={() => navigate('/home')}>
              Go to home
            </Button>
          </Stack>
        </Stack>
      </Container>
    );
  }

  if (isUnauthorized && authRedirect) {
    return (
      <Container component="main" maxWidth="sm" sx={{ py: 6 }}>
        <Stack spacing={3}>
          <Typography variant="h4" component="h1">
            {error.code === 'DEVICE_DEREGISTERED' ? 'Device sign-in required' : 'Session expired'}
          </Typography>
          <Alert severity="info">Your session has ended. Redirecting to sign in…</Alert>
          <Stack direction="row">
            <Button variant="contained" onClick={() => navigate(authRedirect, { replace: true })}>
              Sign in
            </Button>
          </Stack>
        </Stack>
      </Container>
    );
  }

  if (isChunkError) {
    return (
      <Container component="main" maxWidth="sm" sx={{ py: 6 }}>
        <Stack spacing={3}>
          <Typography variant="h4" component="h1">
            Updating SAAMS Accountings
          </Typography>
          <Alert severity="info">
            A newer version of SAAMS Accountings is available. Reloading this page…
          </Alert>
          <Stack direction="row">
            <Button variant="contained" onClick={() => window.location.reload()}>
              Reload now
            </Button>
          </Stack>
        </Stack>
      </Container>
    );
  }

  const diagnostic =
    error instanceof ApiError
      ? `Error ${error.status} (${error.code}): ${error.message}`
      : error instanceof Error && error.message
        ? `Details: ${error.message}`
        : null;

  return (
    <Container component="main" maxWidth="sm" sx={{ py: 6 }}>
      <Stack spacing={3}>
        <Typography variant="h4" component="h1">
          Something went wrong
        </Typography>
        <Alert severity="error">
          <Stack spacing={0.5}>
            <Typography variant="body2">
              SAAMS Accountings could not load this page. The server may be temporarily unreachable
              or restarting.
            </Typography>
            {diagnostic ? (
              <Typography variant="caption" color="text.secondary">
                {diagnostic}
              </Typography>
            ) : null}
          </Stack>
        </Alert>
        <Stack direction="row" spacing={1.5} flexWrap="wrap">
          <Button variant="contained" onClick={() => window.location.reload()}>
            Try again
          </Button>
          <Button variant="outlined" onClick={() => navigate(-1)}>
            Go back
          </Button>
          <Button variant="text" onClick={() => navigate('/home')}>
            Go to home
          </Button>
        </Stack>
      </Stack>
    </Container>
  );
}
