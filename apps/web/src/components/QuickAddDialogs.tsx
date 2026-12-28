import { useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import {
  defaultOpeningBalanceType,
  EMPTY_PARTY,
  EMPTY_PROJECT_BUDGETS,
  INDIAN_STATES,
  OPENING_BALANCE_TYPES,
  PARTY_TYPES,
  rupeesToPaise,
  todayInIndia,
  validatePartyOpeningBalance,
  type Ledger,
  type LedgerGroup,
  type OpeningBalanceType,
  type Party,
  type PartyType,
  type Project,
} from '@ledgerworks/domain';
import { ApiError, createParty, createProject } from '../api';
import { NewLedgerDialog } from '../pages/chart/ChartDialogs';

/** Inline modal to create a Contact without leaving an active transaction form. */
export function QuickAddContactDialog({
  open,
  companyId,
  defaultType = 'supplier',
  initialName,
  onClose,
  onCreated,
}: {
  open: boolean;
  companyId: string;
  defaultType?: PartyType;
  initialName?: string;
  onClose: () => void;
  onCreated: (party: Party) => void;
}) {
  if (!open) return null;
  return (
    <QuickAddContactForm
      companyId={companyId}
      defaultType={defaultType}
      initialName={initialName}
      onClose={onClose}
      onCreated={onCreated}
    />
  );
}

function QuickAddContactForm({
  companyId,
  defaultType,
  initialName,
  onClose,
  onCreated,
}: {
  companyId: string;
  defaultType: PartyType;
  initialName?: string;
  onClose: () => void;
  onCreated: (party: Party) => void;
}) {
  const [name, setName] = useState(() => initialName?.trim() ?? '');
  const [type, setType] = useState<PartyType>(defaultType);
  const [openingBalance, setOpeningBalance] = useState('');
  const [openingBalanceType, setOpeningBalanceType] = useState<OpeningBalanceType>(() =>
    defaultOpeningBalanceType(defaultType),
  );
  const [balanceTypeTouched, setBalanceTypeTouched] = useState(false);
  const [stateCode, setStateCode] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError('Enter the contact name.');
      return;
    }
    const openingBalancePaise = openingBalance.trim() ? rupeesToPaise(openingBalance) : 0;
    const obErrors = validatePartyOpeningBalance({ openingBalancePaise, openingBalanceType });
    if (Object.keys(obErrors).length > 0) {
      setFieldErrors(obErrors);
      setError('Check the highlighted fields.');
      return;
    }
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      const created = await createParty(companyId, {
        ...EMPTY_PARTY,
        type,
        name: name.trim(),
        code: '',
        gstin: '',
        stateCode,
        phone: phone.trim(),
        openingBalancePaise,
        openingBalanceType,
      });
      setSaving(false);
      onCreated(created);
    } catch (caught) {
      if (caught instanceof ApiError) {
        setFieldErrors(caught.fieldErrors);
        setError(caught.message);
      } else {
        setError(
          'Could not reach the SAAMS Accountings server. Check your connection and try again.',
        );
      }
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      aria-labelledby="quick-add-contact-title"
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle id="quick-add-contact-title">Quick add contact</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField
              select
              label="Contact type"
              value={type}
              onChange={(event) => {
                const nextType = event.target.value as PartyType;
                setType(nextType);
                if (!balanceTypeTouched) {
                  setOpeningBalanceType(defaultOpeningBalanceType(nextType));
                }
              }}
              fullWidth
            >
              {PARTY_TYPES.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              autoFocus
              required
              label="Contact name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              fullWidth
            />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="Opening balance (₹)"
                value={openingBalance}
                onChange={(event) => {
                  setOpeningBalance(event.target.value);
                  setFieldErrors((current) => ({ ...current, openingBalancePaise: '' }));
                }}
                fullWidth
                placeholder="0.00"
                slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
                error={Boolean(fieldErrors.openingBalancePaise)}
                helperText={fieldErrors.openingBalancePaise || 'Optional. Defaults to ₹0.00.'}
              />
              <TextField
                select
                label="Balance type"
                value={openingBalanceType}
                onChange={(event) => {
                  setOpeningBalanceType(event.target.value as OpeningBalanceType);
                  setBalanceTypeTouched(true);
                  setFieldErrors((current) => ({ ...current, openingBalanceType: '' }));
                }}
                sx={{ minWidth: { sm: 170 } }}
                error={Boolean(fieldErrors.openingBalanceType)}
                helperText={
                  fieldErrors.openingBalanceType ||
                  (openingBalanceType === 'debit'
                    ? 'Contact owes you (Dr)'
                    : 'You owe contact (Cr)')
                }
              >
                {OPENING_BALANCE_TYPES.map((option) => (
                  <MenuItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
            <TextField
              label="Phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              fullWidth
            />
            {/* GSTIN hidden while tax is disabled */}
            <TextField
              select
              label="State"
              value={stateCode}
              onChange={(event) => setStateCode(event.target.value)}
              fullWidth
            >
              <MenuItem value="">
                <em>Not set</em>
              </MenuItem>
              {INDIAN_STATES.map((state) => (
                <MenuItem key={state.code} value={state.code}>
                  {state.name}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button type="button" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Add contact
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

/** Inline modal to create a single-location Project without leaving an active form. */
export function QuickAddProjectDialog({
  open,
  companyId,
  clients,
  defaultClientId = '',
  onClose,
  onCreated,
}: {
  open: boolean;
  companyId: string;
  clients: Party[];
  defaultClientId?: string;
  onClose: () => void;
  onCreated: (project: Project) => void;
}) {
  const [name, setName] = useState('');
  const [clientId, setClientId] = useState(defaultClientId);
  const [contractValue, setContractValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError('Enter the project name.');
      return;
    }
    const parsedValue = contractValue.trim() ? rupeesToPaise(contractValue) : 0;
    if (contractValue.trim() && (!Number.isFinite(parsedValue) || parsedValue < 0)) {
      setError('Enter a valid contract value in rupees.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await createProject(companyId, {
        name: name.trim(),
        clientId: clientId || null,
        contractValuePaise: parsedValue,
        status: 'active',
        startDate: todayInIndia(),
        budgets: EMPTY_PROJECT_BUDGETS,
      });
      setName('');
      setContractValue('');
      setSaving(false);
      onCreated(created);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : 'Could not reach the SAAMS Accountings server. Check your connection and try again.',
      );
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="xs"
      aria-labelledby="quick-add-project-title"
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle id="quick-add-project-title">Quick add project</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField
              autoFocus
              required
              label="Project name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              fullWidth
            />
            <TextField
              select
              label="Client"
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
              fullWidth
            >
              <MenuItem value="">
                <em>Not linked yet</em>
              </MenuItem>
              {clients.map((client) => (
                <MenuItem key={client.id} value={client.id}>
                  {client.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Contract value (₹)"
              value={contractValue}
              onChange={(event) => setContractValue(event.target.value)}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button type="button" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Add project
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

/** Inline modal to create a Ledger without leaving an active voucher or transaction form. */
export function QuickAddLedgerDialog({
  open,
  companyId,
  groups,
  initialName,
  initialGroupId,
  onClose,
  onCreated,
}: {
  open: boolean;
  companyId: string;
  groups: LedgerGroup[];
  initialName?: string;
  initialGroupId?: string;
  onClose: () => void;
  onCreated: (ledger: Ledger) => void;
}) {
  if (!open) return null;
  return (
    <NewLedgerDialog
      title="Quick add ledger"
      submitLabel="Add ledger"
      companyId={companyId}
      groups={groups}
      initialName={initialName}
      initialGroupId={initialGroupId}
      onClose={onClose}
      onCreated={onCreated}
    />
  );
}
