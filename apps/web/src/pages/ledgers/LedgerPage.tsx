import { useState, type FormEvent } from 'react';
import { Link as RouterLink, useLoaderData, useNavigate, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import FormHelperText from '@mui/material/FormHelperText';
import FormLabel from '@mui/material/FormLabel';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/Edit';
import {
  can,
  defaultLedgerOpeningBalanceType,
  groupPath,
  dimensionLabel,
  DIMENSIONS,
  formatBalance,
  type DimensionKey,
  formatPaise,
  natureLabel,
  OPENING_BALANCE_TYPES,
  rupeesToPaise,
  validateLedger,
  // taxCodeLabel,
  type AuditEntry,
  type CompanySummary,
  type Ledger,
  type LedgerGroup,
  type LedgerStatement,
  type OpeningBalanceType,
  type TaxCode,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import { ApiError, deleteLedger, updateLedger } from '../../api';
import { GroupSelect } from '../chart/GroupSelect';
import { UnsyncedReportBanner } from '../reports/UnsyncedReportBanner';
import { LedgerEntries } from './LedgerEntries';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface LedgerData {
  company: CompanySummary;
  ledger: Ledger;
  groups: LedgerGroup[];
  taxCodes: TaxCode[];
  history: AuditEntry[];
  statement: LedgerStatement;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

function Detail({ label, children }: { label: string; children: string }) {
  return (
    <Box>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography aria-label={label}>{children}</Typography>
    </Box>
  );
}

export function LedgerPage() {
  const { company, ledger, groups, history, statement } = useLoaderData() as LedgerData;
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const canEdit = can(company.role, 'accounting', 'edit');
  // Default tax code hidden while tax is disabled

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(`/c/${company.id}/ledgers`)}
            sx={{ mb: 1 }}
          >
            All ledgers
          </Button>
          <Typography variant="overline" color="secondary" component="p">
            {company.legalName}
          </Typography>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Typography variant="h4" component="h1">
              {ledger.name}
            </Typography>
            {canEdit && (
              <Stack
                direction="row"
                spacing={1.5}
                useFlexGap
                sx={{ flexWrap: 'wrap', flexShrink: 0 }}
              >
                <Button
                  variant="outlined"
                  startIcon={<EditIcon />}
                  onClick={() => setDialog('edit')}
                  sx={{ whiteSpace: 'nowrap' }}
                >
                  Edit ledger
                </Button>
                <Button
                  variant="outlined"
                  color="error"
                  startIcon={<DeleteIcon />}
                  onClick={() => setDialog('delete')}
                  sx={{ whiteSpace: 'nowrap' }}
                >
                  Delete ledger
                </Button>
              </Stack>
            )}
          </Stack>
          <PageHelpLine />
        </Box>
        <UnsyncedReportBanner companyId={company.id} />
        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={{ xs: 2, sm: 4 }}
            useFlexGap
            sx={{ flexWrap: 'wrap' }}
          >
            <Detail label="Group">{groupPath(groups, ledger.groupId)}</Detail>
            <Detail label="Nature">{natureLabel(ledger.nature)}</Detail>
            <Detail label="Balance">{formatBalance(ledger.balancePaise, formatPaise)}</Detail>
            <Detail label="Required dimensions">
              {ledger.requiredDimensions.map(dimensionLabel).join(', ') || 'None'}
            </Detail>
            {/* Default tax code detail hidden while tax is disabled */}
            <Detail label="Created">
              {new Date(ledger.createdAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
            </Detail>
          </Stack>
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ mt: 2, pt: 2, borderTop: 1, borderColor: 'divider', flexWrap: 'wrap' }}
          >
            <Chip
              component={RouterLink}
              to={`/c/${company.id}/general-ledger?ledger=${ledger.id}`}
              clickable
              size="small"
              variant="outlined"
              label="Open in General Ledger"
            />
            {ledger.linkedBankAccount && (
              <Chip
                component={RouterLink}
                to={`/c/${company.id}/banking/${ledger.linkedBankAccount.id}`}
                clickable
                size="small"
                color="primary"
                variant="outlined"
                label={`Cash & Bank Account: ${ledger.linkedBankAccount.name}${
                  ledger.linkedBankAccount.active ? '' : ' (Inactive)'
                }`}
              />
            )}
            {(ledger.linkedPettyCashFunds ?? []).map((fund) => (
              <Chip
                key={fund.id}
                component={RouterLink}
                to={`/c/${company.id}/petty-cash/${fund.id}`}
                clickable
                size="small"
                color="primary"
                variant="outlined"
                label={`Petty Cash Fund: ${fund.name}${fund.active ? '' : ' (Inactive)'}`}
              />
            ))}
          </Stack>
        </Paper>
        <LedgerEntries
          companyId={company.id}
          statement={statement}
          onShowFromDate={(earliestDate) => {
            const params = new URLSearchParams({ ledger: ledger.id, from: earliestDate });
            if (statement.to) params.set('to', statement.to);
            if (statement.filter) {
              params.set('dimension', statement.filter.dimension);
              params.set('value', statement.filter.valueId);
            }
            navigate(`/c/${company.id}/general-ledger?${params.toString()}`);
          }}
        />
        <RecordHistory entries={history} />
      </Stack>

      {dialog === 'edit' && (
        <EditLedgerDialog
          companyId={company.id}
          ledger={ledger}
          groups={groups}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            setNotice('Ledger saved.');
          }}
        />
      )}
      {dialog === 'delete' && (
        <DeleteLedgerDialog
          companyId={company.id}
          ledger={ledger}
          onClose={() => setDialog(null)}
          onDeleted={() => navigate(`/c/${company.id}/chart`, { replace: true })}
        />
      )}
      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}

function EditLedgerDialog({
  companyId,
  ledger,
  groups,
  onClose,
  onSaved,
}: {
  companyId: string;
  ledger: Ledger;
  groups: LedgerGroup[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const revalidator = useRevalidator();
  const isOpeningEquity = ledger.name.trim().toLowerCase() === 'opening balance equity';
  const initialOpeningPaise = ledger.openingBalancePaise ?? 0;
  const [name, setName] = useState(ledger.name);
  const [groupId, setGroupId] = useState(ledger.groupId);
  const [openingBalance, setOpeningBalance] = useState(() => {
    if (!initialOpeningPaise) return '';
    const abs = Math.abs(initialOpeningPaise);
    return abs % 100 === 0 ? String(abs / 100) : (abs / 100).toFixed(2);
  });
  const [openingBalanceType, setOpeningBalanceType] = useState<OpeningBalanceType>(() =>
    initialOpeningPaise < 0
      ? 'credit'
      : initialOpeningPaise > 0
        ? 'debit'
        : defaultLedgerOpeningBalanceType(ledger.nature),
  );
  const [required, setRequired] = useState<DimensionKey[]>(ledger.requiredDimensions);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const openingBalancePaise = openingBalance.trim() ? rupeesToPaise(openingBalance) : 0;
    const localErrors: Record<string, string> = isOpeningEquity
      ? {}
      : {
          ...validateLedger({
            name: name.trim(),
            groupId,
            openingBalancePaise: Number.isSafeInteger(openingBalancePaise)
              ? openingBalancePaise
              : -1,
            openingBalanceType,
          }),
        };
    if (!isOpeningEquity && !Number.isSafeInteger(openingBalancePaise)) {
      localErrors.openingBalancePaise = 'Enter a valid amount in rupees.';
    }
    if (Object.keys(localErrors).length > 0) {
      setErrors({ ...localErrors, form: 'Check the highlighted fields.' });
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      await updateLedger(companyId, ledger.id, {
        name,
        groupId,
        requiredDimensions: required,
        defaultTaxCodeId: ledger.defaultTaxCodeId ?? null,
        ...(!isOpeningEquity ? { openingBalancePaise, openingBalanceType } : {}),
      });
      await revalidator.revalidate();
      onSaved();
    } catch (error) {
      setErrors(
        error instanceof ApiError
          ? { ...error.fieldErrors, form: error.message }
          : { form: UNREACHABLE },
      );
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>Edit ledger</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            <TextField
              label="Ledger name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              autoFocus
              fullWidth
              error={Boolean(errors.name)}
              helperText={errors.name}
            />
            <GroupSelect
              label="Group"
              groups={groups}
              value={groupId}
              onChange={setGroupId}
              error={errors.groupId}
            />
            {!isOpeningEquity && (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  label="Opening balance (₹)"
                  value={openingBalance}
                  onChange={(event) => {
                    setOpeningBalance(event.target.value);
                    setErrors((current) => ({ ...current, openingBalancePaise: undefined }));
                  }}
                  fullWidth
                  placeholder="0.00"
                  slotProps={{
                    htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                  }}
                  error={Boolean(errors.openingBalancePaise)}
                  helperText={errors.openingBalancePaise ?? 'Optional. Defaults to ₹0.00.'}
                />
                <TextField
                  select
                  label="Balance type"
                  value={openingBalanceType}
                  onChange={(event) => {
                    setOpeningBalanceType(event.target.value as OpeningBalanceType);
                    setErrors((current) => ({ ...current, openingBalanceType: undefined }));
                  }}
                  sx={{ minWidth: { sm: 170 } }}
                  error={Boolean(errors.openingBalanceType)}
                  helperText={
                    errors.openingBalanceType ??
                    (openingBalanceType === 'debit' ? 'Debit balance (Dr)' : 'Credit balance (Cr)')
                  }
                >
                  {OPENING_BALANCE_TYPES.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuItem>
                  ))}
                </TextField>
              </Stack>
            )}
            {/* Default tax code select hidden while tax is disabled */}
            <FormControl component="fieldset" error={Boolean(errors.requiredDimensions)}>
              <FormLabel component="legend">Required on every voucher line</FormLabel>
              <FormGroup>
                {DIMENSIONS.map((dimension) => (
                  <FormControlLabel
                    key={dimension.value}
                    label={`Requires ${dimension.label.toLowerCase()}`}
                    control={
                      <Checkbox
                        checked={required.includes(dimension.value)}
                        onChange={(event) =>
                          setRequired((current) =>
                            event.target.checked
                              ? [...current, dimension.value]
                              : current.filter((key) => key !== dimension.value),
                          )
                        }
                      />
                    }
                  />
                ))}
              </FormGroup>
              <FormHelperText>
                {errors.requiredDimensions ??
                  'Vouchers cannot be posted until these lines carry the chosen dimensions.'}
              </FormHelperText>
            </FormControl>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Save changes
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function DeleteLedgerDialog({
  companyId,
  ledger,
  onClose,
  onDeleted,
}: {
  companyId: string;
  ledger: Ledger;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function confirm() {
    setDeleting(true);
    setError(null);
    try {
      await deleteLedger(companyId, ledger.id);
      onDeleted();
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : UNREACHABLE);
      setDeleting(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Delete {ledger.name}?</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {error && <Alert severity="error">{error}</Alert>}
          <DialogContentText>
            Only ledgers without transactions can be deleted. Its history stays in the audit log.
          </DialogContentText>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={deleting}>
          Cancel
        </Button>
        <Button variant="contained" color="error" onClick={confirm} disabled={deleting}>
          Delete ledger
        </Button>
      </DialogActions>
    </Dialog>
  );
}
