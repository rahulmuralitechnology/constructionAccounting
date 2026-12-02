import { useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import FormHelperText from '@mui/material/FormHelperText';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Select from '@mui/material/Select';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type {
  CompanySummary,
  CreatedMcpTokenResponse,
} from '@ledgerworks/domain';
import { ApiError, createMcpToken } from '../../api';

export interface McpCreateDialogProps {
  open: boolean;
  companies: CompanySummary[];
  onClose: () => void;
  onCreated: (created: CreatedMcpTokenResponse) => void;
}

type ScopeMode = 'all' | 'selected';
type ExpiryOption = 'never' | '30' | '90' | '365';

export function McpCreateDialog({
  open,
  companies,
  onClose,
  onCreated,
}: McpCreateDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [scopeMode, setScopeMode] = useState<ScopeMode>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expiry, setExpiry] = useState<ExpiryOption>('90');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  function resetForm() {
    setName('');
    setDescription('');
    setScopeMode('all');
    setSelectedIds([]);
    setExpiry('90');
    setError(null);
    setFieldErrors({});
  }

  function toggleCompany(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const created = await createMcpToken({
        name,
        description,
        companyIds: scopeMode === 'selected' ? selectedIds : null,
        expiresInDays: expiry === 'never' ? null : Number(expiry),
      });
      resetForm();
      onCreated(created);
    } catch (caught) {
      if (caught instanceof ApiError) {
        setError(caught.message);
        setFieldErrors(caught.fieldErrors ?? {});
      } else {
        setError('Could not reach the SAAMS Accountings server. Check your connection and try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      maxWidth="sm"
      fullWidth
      slotProps={{ transition: { onExited: resetForm } }}
    >
      <Box component="form" onSubmit={handleSubmit}>
        <DialogTitle>Create MCP connection</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <Typography variant="body2" color="text.secondary">
              Creates a read-only bearer token tied to your SAAMS Accountings account and role
              permissions. Your AI agent will never be able to modify or post accounting data.
            </Typography>

            {error && <Alert severity="error">{error}</Alert>}

            <TextField
              label="Connection name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Cursor - Office Laptop"
              required
              fullWidth
              autoFocus
              error={Boolean(fieldErrors.name)}
              helperText={fieldErrors.name ?? 'Helps you identify which AI client uses this token.'}
            />

            <TextField
              label="Notes (optional)"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="e.g. Monthly close Q&A and project budget checks"
              fullWidth
              multiline
              minRows={2}
              error={Boolean(fieldErrors.description)}
              helperText={fieldErrors.description}
            />

            <FormControl fullWidth error={Boolean(fieldErrors.companyIds)}>
              <InputLabel id="mcp-scope-label">Company access</InputLabel>
              <Select
                labelId="mcp-scope-label"
                label="Company access"
                value={scopeMode}
                onChange={(event) => setScopeMode(event.target.value as ScopeMode)}
              >
                <MenuItem value="all">
                  All my accessible companies ({companies.length})
                </MenuItem>
                <MenuItem value="selected">Selected companies only</MenuItem>
              </Select>
              {fieldErrors.companyIds && (
                <FormHelperText>{fieldErrors.companyIds}</FormHelperText>
              )}
            </FormControl>

            {scopeMode === 'selected' && (
              <Paper variant="outlined" sx={{ p: 2 }}>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>
                  Choose companies this MCP connection can read
                </Typography>
                {companies.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    No companies are assigned to your account.
                  </Typography>
                ) : (
                  <FormGroup>
                    {companies.map((company) => (
                      <FormControlLabel
                        key={company.id}
                        control={
                          <Checkbox
                            checked={selectedIds.includes(company.id)}
                            onChange={() => toggleCompany(company.id)}
                          />
                        }
                        label={`${company.code} — ${company.legalName}`}
                      />
                    ))}
                  </FormGroup>
                )}
              </Paper>
            )}

            <FormControl fullWidth error={Boolean(fieldErrors.expiresInDays)}>
              <InputLabel id="mcp-expiry-label">Expiration</InputLabel>
              <Select
                labelId="mcp-expiry-label"
                label="Expiration"
                value={expiry}
                onChange={(event) => setExpiry(event.target.value as ExpiryOption)}
              >
                <MenuItem value="30">30 days</MenuItem>
                <MenuItem value="90">90 days (recommended)</MenuItem>
                <MenuItem value="365">1 year</MenuItem>
                <MenuItem value="never">No expiry</MenuItem>
              </Select>
              {fieldErrors.expiresInDays && (
                <FormHelperText>{fieldErrors.expiresInDays}</FormHelperText>
              )}
            </FormControl>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={busy}>
            Create token
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
