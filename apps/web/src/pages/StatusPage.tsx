import { useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import RefreshIcon from '@mui/icons-material/Refresh';
import type { HealthResponse } from '@ledgerworks/core';
import { ServiceStatusChip } from '@ledgerworks/ui';
import { fetchHealth } from '../api';

const SERVICE_LABELS: Record<string, string> = {
  database: 'Database',
  storage: 'Storage',
};

type LoadState =
  { kind: 'loading' } | { kind: 'loaded'; health: HealthResponse } | { kind: 'unreachable' };

export function StatusPage() {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchHealth().then(
      (health) => {
        if (!cancelled) setState({ kind: 'loaded', health });
      },
      () => {
        if (!cancelled) setState({ kind: 'unreachable' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  function refresh() {
    setState({ kind: 'loading' });
    setAttempt((count) => count + 1);
  }

  return (
    <Container component="main" maxWidth="sm" sx={{ py: 6 }}>
      <Stack spacing={3}>
        <Typography variant="h4" component="h1">
          System status
        </Typography>

        {state.kind === 'loading' && (
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            <CircularProgress size={24} aria-label="Checking system status" />
            <Typography color="text.secondary">Checking services…</Typography>
          </Stack>
        )}

        {state.kind === 'unreachable' && (
          <Alert severity="error">The SAAMS Accountings server could not be reached.</Alert>
        )}

        {state.kind === 'loaded' && (
          <>
            <Alert severity={state.health.status === 'ok' ? 'success' : 'warning'}>
              {state.health.status === 'ok'
                ? 'All services are working.'
                : 'Some services are unavailable.'}
            </Alert>
            <TableContainer component={Paper} variant="outlined">
              <Table aria-label="Service health">
                <TableHead>
                  <TableRow>
                    <TableCell>Service</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell align="right">Response time</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {Object.entries(state.health.services).map(([name, service]) => (
                    <TableRow key={name}>
                      <TableCell component="th" scope="row">
                        {SERVICE_LABELS[name] ?? name}
                      </TableCell>
                      <TableCell>
                        <ServiceStatusChip status={service.status} />
                      </TableCell>
                      <TableCell align="right">
                        {service.latencyMs === undefined ? '—' : `${service.latencyMs} ms`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </>
        )}

        <Box>
          <Button
            variant="outlined"
            startIcon={<RefreshIcon />}
            onClick={refresh}
            disabled={state.kind === 'loading'}
          >
            Check again
          </Button>
        </Box>
      </Stack>
    </Container>
  );
}
