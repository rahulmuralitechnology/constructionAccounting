import { useNavigate } from 'react-router';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { SERVER_NETWORK_LABELS, type ServerConnection } from '@ledgerworks/core';

/** Desktop sign-in footer: which server the app found (or offline mode), and a way to change it. */
export function ServerConnectionNote({
  connection,
  offlineReady = true,
}: {
  connection: ServerConnection;
  offlineReady?: boolean;
}) {
  const navigate = useNavigate();
  return (
    <Stack
      component="section"
      aria-label="Server connection"
      spacing={0.5}
      sx={{ mt: 3, pt: 2, borderTop: 1, borderColor: 'divider' }}
    >
      {connection.state === 'connected' ? (
        <>
          <Typography variant="body2">
            Connected over {SERVER_NETWORK_LABELS[connection.network]}
          </Typography>
          <Typography variant="code" color="text.secondary">
            {connection.url}
          </Typography>
        </>
      ) : offlineReady ? (
        <>
          <Typography variant="body2">Working offline — server unreachable</Typography>
          <Typography variant="body2" color="text.secondary">
            Sign in with your synced password to view offline records.
          </Typography>
        </>
      ) : (
        <>
          <Typography variant="body2">Server unreachable — offline sign-in unavailable</Typography>
          <Typography variant="body2" color="text.secondary">
            Connect to your SAAMS Accountings server to sign in and register this device.
          </Typography>
        </>
      )}
      <Link
        component="button"
        type="button"
        variant="body2"
        onClick={() => navigate('/server')}
        sx={{ alignSelf: 'flex-start' }}
      >
        Change server
      </Link>
    </Stack>
  );
}
