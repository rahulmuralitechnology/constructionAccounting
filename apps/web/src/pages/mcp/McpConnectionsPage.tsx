import { useState } from 'react';
import { useLoaderData } from 'react-router';
import {
  Alert,
  Box,
  Button,
  Chip,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Paper,
  Snackbar,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import SmartToyIcon from '@mui/icons-material/SmartToy';
import type { SessionInfo } from '@ledgerworks/core';
import type {
  CompanySummary,
  CreatedMcpTokenResponse,
  McpCatalogResponse,
  McpTokenStatus,
  McpTokenSummary,
} from '@ledgerworks/domain';
import { ApiError, listMcpTokens, revokeMcpToken } from '../../api';
import { McpCatalogSection } from './McpCatalogSection';
import { McpCreateDialog } from './McpCreateDialog';
import { McpSetupDialog } from './McpSetupDialog';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface McpConnectionsData {
  session: SessionInfo;
  companies: CompanySummary[];
  catalog: McpCatalogResponse | null;
  tokens: McpTokenSummary[];
  offlineError: string | null;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

function statusChipProps(status: McpTokenStatus): {
  label: string;
  color: 'success' | 'warning' | 'default';
} {
  switch (status) {
    case 'active':
      return { label: 'Active', color: 'success' };
    case 'expired':
      return { label: 'Expired', color: 'warning' };
    case 'revoked':
      return { label: 'Revoked', color: 'default' };
  }
}

export function McpConnectionsPage() {
  const data = useLoaderData() as McpConnectionsData;
  const [tokens, setTokens] = useState<McpTokenSummary[]>(data.tokens);
  const [createOpen, setCreateOpen] = useState(false);
  const [createdResult, setCreatedResult] = useState<CreatedMcpTokenResponse | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<McpTokenSummary | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [error, setError] = useState<string | null>(data.offlineError);
  const [toast, setToast] = useState<string | null>(null);

  const isReadOnlyTunnel = Boolean(data.session.tunnelReadOnly);
  const endpointUrl =
    data.catalog?.endpointUrl ??
    (typeof window !== 'undefined' && window.location.protocol !== 'file:'
      ? `${window.location.origin}/api/mcp`
      : '');

  function handleCopy(text: string, label: string) {
    if (!navigator.clipboard) {
      setToast(`${label} ready to copy`);
      return;
    }
    void navigator.clipboard
      .writeText(text)
      .then(() => setToast(`${label} copied to clipboard.`))
      .catch(() => setToast(`Unable to copy automatically; copy ${label} manually.`));
  }

  async function refreshTokens() {
    try {
      setTokens(await listMcpTokens());
    } catch {
      // Keep optimistic list if refresh fails transiently.
    }
  }

  function handleCreated(created: CreatedMcpTokenResponse) {
    setCreateOpen(false);
    setCreatedResult(created);
    setTokens((prev) => [created.connection, ...prev]);
    setToast(`Created MCP connection "${created.connection.name}".`);
    void refreshTokens();
  }

  async function confirmRevoke() {
    if (!revokeTarget) return;
    setRevoking(true);
    setError(null);
    try {
      await revokeMcpToken(revokeTarget.id);
      const revokedName = revokeTarget.name;
      const nowIso = new Date().toISOString();
      setTokens((prev) =>
        prev.map((item) =>
          item.id === revokeTarget.id ? { ...item, status: 'revoked', revokedAt: nowIso } : item,
        ),
      );
      setRevokeTarget(null);
      setToast(`Revoked MCP connection "${revokedName}".`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Failed to revoke MCP connection.');
    } finally {
      setRevoking(false);
    }
  }

  return (
    <Container maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
        >
          <Box>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <SmartToyIcon color="primary" />
              <Typography variant="h4" component="h1">
                AI &amp; MCP connections
              </Typography>
              <Chip size="small" label="Read-only" color="info" variant="outlined" />
            </Stack>
            <PageHelpLine />
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              Connect any AI agent over Model Context Protocol (MCP) to query live SAAMS Accountings
              accounts, project budgets, bills, and invoices using your own permissions.
            </Typography>
          </Box>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            disabled={isReadOnlyTunnel || Boolean(data.offlineError)}
            onClick={() => setCreateOpen(true)}
            sx={{ flexShrink: 0 }}
          >
            Create MCP connection
          </Button>
        </Stack>

        {isReadOnlyTunnel && (
          <Alert severity="info">
            External auditor tunnel access is read-only. Sign in from your office LAN or Tailscale
            address to create or revoke MCP tokens.
          </Alert>
        )}

        {error && <Alert severity="error">{error}</Alert>}

        {endpointUrl && (
          <Paper variant="outlined" sx={{ p: 2.5 }}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={2}
              sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
            >
              <Box>
                <Typography variant="subtitle2" color="text.secondary">
                  MCP Streamable HTTP endpoint ({data.catalog?.protocolVersion ?? '2025-03-26'})
                </Typography>
                <Typography
                  variant="body1"
                  sx={{ fontFamily: 'monospace', wordBreak: 'break-all', mt: 0.25 }}
                >
                  {endpointUrl}
                </Typography>
              </Box>
              <Button
                variant="outlined"
                startIcon={<ContentCopyIcon />}
                onClick={() => handleCopy(endpointUrl, 'Endpoint URL')}
                sx={{ flexShrink: 0 }}
              >
                Copy URL
              </Button>
            </Stack>
          </Paper>
        )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack spacing={2}>
            <Typography variant="h6" component="h2">
              Your MCP connections
            </Typography>

            {tokens.length === 0 ? (
              <Alert severity="info">
                No MCP connections created yet. Click <strong>Create MCP connection</strong> to
                generate a bearer token and copy setup instructions for Cursor, Claude, or any MCP
                client.
              </Alert>
            ) : (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Name</TableCell>
                      <TableCell>Token prefix</TableCell>
                      <TableCell>Company scope</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell align="right">Requests</TableCell>
                      <TableCell>Last used</TableCell>
                      <TableCell>Expires</TableCell>
                      <TableCell align="right">Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {tokens.map((item) => {
                      const chip = statusChipProps(item.status);
                      return (
                        <TableRow key={item.id}>
                          <TableCell>
                            <Typography variant="subtitle2">{item.name}</Typography>
                            {item.description && (
                              <Typography variant="caption" color="text.secondary">
                                {item.description}
                              </Typography>
                            )}
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>
                              {item.tokenPrefix}…
                            </Typography>
                          </TableCell>
                          <TableCell>
                            {item.allowedCompanyIds === null ? (
                              <Chip
                                size="small"
                                label="All accessible companies"
                                variant="outlined"
                              />
                            ) : (
                              <Stack
                                direction="row"
                                spacing={0.5}
                                sx={{ flexWrap: 'wrap', gap: 0.5 }}
                              >
                                {item.allowedCompanies.map((company) => (
                                  <Chip
                                    key={company.id}
                                    size="small"
                                    label={`${company.code}`}
                                    variant="outlined"
                                  />
                                ))}
                              </Stack>
                            )}
                          </TableCell>
                          <TableCell>
                            <Chip size="small" label={chip.label} color={chip.color} />
                          </TableCell>
                          <TableCell align="right">{item.usageCount}</TableCell>
                          <TableCell>{formatDate(item.lastUsedAt)}</TableCell>
                          <TableCell>
                            {item.expiresAt ? formatDate(item.expiresAt) : 'Never'}
                          </TableCell>
                          <TableCell align="right">
                            {item.status === 'active' && !isReadOnlyTunnel && (
                              <Button
                                size="small"
                                color="error"
                                startIcon={<DeleteOutlineIcon />}
                                onClick={() => setRevokeTarget(item)}
                              >
                                Revoke
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Stack>
        </Paper>

        {data.catalog && <McpCatalogSection catalog={data.catalog} onCopy={handleCopy} />}
      </Stack>

      <McpCreateDialog
        open={createOpen}
        companies={data.companies}
        onClose={() => setCreateOpen(false)}
        onCreated={handleCreated}
      />

      <McpSetupDialog
        created={createdResult}
        endpointUrlOverride={endpointUrl}
        onClose={() => setCreatedResult(null)}
        onCopy={handleCopy}
      />

      <Dialog
        open={Boolean(revokeTarget)}
        onClose={revoking ? undefined : () => setRevokeTarget(null)}
      >
        <DialogTitle>Revoke MCP connection?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Any AI agent using <strong>{revokeTarget?.name}</strong> ({revokeTarget?.tokenPrefix}…)
            will immediately lose access to SAAMS Accountings. This cannot be undone.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRevokeTarget(null)} disabled={revoking}>
            Cancel
          </Button>
          <Button color="error" variant="contained" onClick={confirmRevoke} disabled={revoking}>
            Revoke token
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={4000}
        onClose={() => setToast(null)}
        message={toast ?? ''}
      />
    </Container>
  );
}
