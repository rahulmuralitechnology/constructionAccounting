import { useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import {
  normalizeServerAddresses,
  SERVER_NETWORK_LABELS,
  type ServerAddresses,
  type ServerConnection,
} from '@ledgerworks/core';
import { AuthLayout } from '@ledgerworks/ui';

export interface ServerConnectionData {
  connection: ServerConnection;
  addresses: ServerAddresses;
  offlineReady?: boolean;
  wipedByAdmin?: boolean;
}

function describe(connection: ServerConnection) {
  if (connection.state === 'connected') {
    return `Connected to ${connection.url} over ${SERVER_NETWORK_LABELS[connection.network]}.`;
  }
  return connection.tried.length > 0
    ? `Could not reach the SAAMS Accountings server at ${connection.tried.join(' or ')}. Check the addresses below and your network connection.`
    : 'Enter the address of your SAAMS Accountings server to get started.';
}

/** Desktop only: where the app looks for the server (office network first, then Tailscale). */
export function ServerConnectionPage() {
  const data = useLoaderData() as ServerConnectionData;
  const navigate = useNavigate();
  const [connection, setConnection] = useState(data.connection);
  const [addresses, setAddresses] = useState(data.addresses);
  const [errors, setErrors] = useState<Partial<ServerAddresses>>({});
  const [busy, setBusy] = useState(false);
  const server = window.ledgerworks!.server;

  async function connect(attempt: () => Promise<ServerConnection>) {
    setBusy(true);
    const result = await attempt().catch((): ServerConnection => ({
      state: 'unreachable',
      tried: [],
    }));
    setBusy(false);
    setConnection(result);
    if (result.state === 'connected') navigate('/', { replace: true });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = normalizeServerAddresses(addresses);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setAddresses(result.addresses);
    void connect(() => server.saveAddresses(result.addresses));
  }

  return (
    <AuthLayout
      title="Server connection"
      description="SAAMS Accountings looks for your server on the office network first, then over Tailscale."
    >
      <Stack component="form" spacing={2} onSubmit={handleSubmit} noValidate>
        <Alert severity={connection.state === 'connected' ? 'success' : 'warning'} role="status">
          {describe(connection)}
        </Alert>
        <TextField
          label={`${SERVER_NETWORK_LABELS.lan} address`}
          value={addresses.lan}
          onChange={(event) => setAddresses({ ...addresses, lan: event.target.value })}
          error={!!errors.lan}
          helperText={errors.lan ?? 'For example https://ledgerworks.office:8443'}
          fullWidth
        />
        <TextField
          label={`${SERVER_NETWORK_LABELS.tailscale} address`}
          value={addresses.tailscale}
          onChange={(event) => setAddresses({ ...addresses, tailscale: event.target.value })}
          error={!!errors.tailscale}
          helperText={errors.tailscale ?? 'Used when you are away from the office'}
          fullWidth
        />
        <Button type="submit" variant="contained" size="large" fullWidth disabled={busy}>
          {busy ? 'Connecting…' : 'Save and connect'}
        </Button>
        <Button variant="text" onClick={() => connect(server.reconnect)} disabled={busy}>
          Try again
        </Button>
        {data.offlineReady && connection.state === 'unreachable' && (
          <Button variant="outlined" onClick={() => navigate('/')} disabled={busy}>
            Work offline
          </Button>
        )}
        {data.wipedByAdmin && !data.offlineReady && connection.state === 'unreachable' && (
          <Button variant="outlined" onClick={() => navigate('/register-device')} disabled={busy}>
            Back to device registration
          </Button>
        )}
      </Stack>
    </AuthLayout>
  );
}
