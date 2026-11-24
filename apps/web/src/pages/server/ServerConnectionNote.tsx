import { useNavigate } from 'react-router';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { SERVER_NETWORK_LABELS, type ServerConnection } from '@ledgerworks/core';

/** Desktop sign-in footer: which server the app found, and a way to change it. */
export function ServerConnectionNote({
  connection,
}: {
  connection: Extract<ServerConnection, { state: 'connected' }>;
}) {
  const navigate = useNavigate();
  return (
    <Stack
      component="section"
      aria-label="Server connection"
      spacing={0.5}
      sx={{ mt: 3, pt: 2, borderTop: 1, borderColor: 'divider' }}
    >
      <Typography variant="body2">
        Connected over {SERVER_NETWORK_LABELS[connection.network]}
      </Typography>
      <Typography variant="code" color="text.secondary">
        {connection.url}
      </Typography>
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
