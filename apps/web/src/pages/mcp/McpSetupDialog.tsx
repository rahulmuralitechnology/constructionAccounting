import { useMemo, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { buildMcpClientConfigs, type CreatedMcpTokenResponse } from '@ledgerworks/domain';

export interface McpSetupDialogProps {
  created: CreatedMcpTokenResponse | null;
  endpointUrlOverride?: string;
  onClose: () => void;
  onCopy: (text: string, label: string) => void;
}

export function McpSetupDialog({
  created,
  endpointUrlOverride,
  onClose,
  onCopy,
}: McpSetupDialogProps) {
  const [tab, setTab] = useState(0);

  const effectiveEndpoint = endpointUrlOverride || created?.endpointUrl || '';

  const configs = useMemo(() => {
    if (!created) return null;
    return buildMcpClientConfigs({
      endpointUrl: effectiveEndpoint,
      token: created.token,
    });
  }, [created, effectiveEndpoint]);

  const tabContent = useMemo(() => {
    if (!configs) return { label: '', code: '', note: '' };
    switch (tab) {
      case 0:
        return {
          label: 'Streamable HTTP config',
          code: configs.streamableHttpJson,
          note: 'Paste into Cursor (.cursor/mcp.json), Windsurf, VS Code MCP settings, or Antigravity.',
        };
      case 1:
        return {
          label: 'Claude Code command',
          code: configs.claudeCodeCommand,
          note: 'Run once in your terminal to register SAAMS Accountings with Claude Code.',
        };
      case 2:
        return {
          label: 'Claude Desktop config',
          code: configs.claudeDesktopJson,
          note: 'Paste into claude_desktop_config.json (uses mcp-remote bridge for Streamable HTTP).',
        };
      default:
        return {
          label: 'curl test command',
          code: configs.curlTestCommand,
          note: 'Use for any custom HTTP MCP client (transport: Streamable HTTP 2025-03-26) or quick terminal verification.',
        };
    }
  }, [configs, tab]);

  return (
    <Dialog open={Boolean(created)} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>MCP connection ready: {created?.connection.name}</DialogTitle>
      <DialogContent>
        {created && configs && (
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <Alert severity="warning">
              Copy your MCP access token now. For security, SAAMS Accountings stores only a
              cryptographic hash and will not show this token again after you close this dialog.
            </Alert>

            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              sx={{ alignItems: 'flex-start' }}
            >
              <TextField
                label="MCP access token"
                value={created.token}
                fullWidth
                slotProps={{ input: { readOnly: true } }}
              />
              <Button
                variant="contained"
                startIcon={<ContentCopyIcon />}
                onClick={() => onCopy(created.token, 'Access token')}
                sx={{ flexShrink: 0, mt: { sm: 1 } }}
              >
                Copy token
              </Button>
            </Stack>

            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              sx={{ alignItems: 'flex-start' }}
            >
              <TextField
                label="MCP Streamable HTTP endpoint"
                value={effectiveEndpoint}
                fullWidth
                slotProps={{ input: { readOnly: true } }}
              />
              <Button
                variant="outlined"
                startIcon={<ContentCopyIcon />}
                onClick={() => onCopy(effectiveEndpoint, 'Endpoint URL')}
                sx={{ flexShrink: 0, mt: { sm: 1 } }}
              >
                Copy URL
              </Button>
            </Stack>

            <Box>
              <Typography variant="subtitle1" sx={{ mb: 1 }}>
                Connect your AI agent
              </Typography>
              <Tabs
                value={tab}
                onChange={(_e, next: number) => setTab(next)}
                variant="scrollable"
                scrollButtons="auto"
              >
                <Tab label="Cursor / Windsurf / VS Code / Antigravity" />
                <Tab label="Claude Code" />
                <Tab label="Claude Desktop" />
                <Tab label="Generic HTTP / curl" />
              </Tabs>
              <Paper
                variant="outlined"
                sx={{
                  mt: 1.5,
                  p: 2,
                  bgcolor: 'action.hover',
                }}
              >
                <Stack spacing={1.5}>
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{ justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <Typography variant="body2" color="text.secondary">
                      {tabContent.note}
                    </Typography>
                    <Button
                      size="small"
                      startIcon={<ContentCopyIcon />}
                      onClick={() => onCopy(tabContent.code, tabContent.label)}
                    >
                      Copy snippet
                    </Button>
                  </Stack>
                  <Box
                    component="pre"
                    sx={{
                      m: 0,
                      p: 1.5,
                      borderRadius: 1,
                      bgcolor: 'background.paper',
                      border: 1,
                      borderColor: 'divider',
                      overflowX: 'auto',
                      fontFamily: 'monospace',
                      fontSize: '0.82rem',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-all',
                    }}
                  >
                    {tabContent.code}
                  </Box>
                </Stack>
              </Paper>
            </Box>

            <Alert severity="info">
              When connecting over a local self-signed HTTPS address such as localhost:8443, ensure
              your machine trusts the Caddy local root CA or connect through your HTTPS ngrok /
              Tailscale domain.
            </Alert>
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={onClose}>
          I have saved my token
        </Button>
      </DialogActions>
    </Dialog>
  );
}
