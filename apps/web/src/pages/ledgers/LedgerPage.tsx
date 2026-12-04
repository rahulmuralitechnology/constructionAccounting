import { useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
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
  groupPath,
  dimensionLabel,
  DIMENSIONS,
  formatBalance,
  type DimensionKey,
  formatPaise,
  natureLabel,
  taxCodeLabel,
  type AuditEntry,
  type CompanySummary,
  type Ledger,
  type LedgerGroup,
  type LedgerStatement,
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

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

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
  const { company, ledger, groups, taxCodes, history, statement } = useLoaderData() as LedgerData;
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const canEdit = can(company.role, 'accounting', 'edit');
  const defaultTaxCode = ledger.defaultTaxCodeId
    ? taxCodes.find((tc) => tc.id === ledger.defaultTaxCodeId) ?? null
    : null;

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
              <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap', flexShrink: 0 }}>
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
            <Detail label="Default tax code">
              {defaultTaxCode ? taxCodeLabel(defaultTaxCode) : 'None'}
            </Detail>
            <Detail label="Created">
              {new Date(ledger.createdAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
            </Detail>
          </Stack>
        </Paper>
        <LedgerEntries companyId={company.id} statement={statement} />
        <RecordHistory entries={history} />
      </Stack>

      {dialog === 'edit' && (
        <EditLedgerDialog
          companyId={company.id}
          ledger={ledger}
          groups={groups}
          taxCodes={taxCodes}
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
  taxCodes,
  onClose,
  onSaved,
}: {
  companyId: string;
  ledger: Ledger;
  groups: LedgerGroup[];
  taxCodes: TaxCode[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const revalidator = useRevalidator();
  const [name, setName] = useState(ledger.name);
  const [groupId, setGroupId] = useState(ledger.groupId);
  const [required, setRequired] = useState<DimensionKey[]>(ledger.requiredDimensions);
  const [defaultTaxCodeId, setDefaultTaxCodeId] = useState(ledger.defaultTaxCodeId ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      await updateLedger(companyId, ledger.id, {
        name,
        groupId,
        requiredDimensions: required,
        defaultTaxCodeId: defaultTaxCodeId || null,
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
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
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
            <TextField
              select
              fullWidth
              label="Default tax code"
              value={defaultTaxCodeId}
              onChange={(event) => setDefaultTaxCodeId(event.target.value)}
              error={Boolean(errors.defaultTaxCodeId)}
              helperText={
                errors.defaultTaxCodeId ??
                'Optional default tax code applied when lines charge this ledger.'
              }
            >
              <MenuItem value="">None</MenuItem>
              {taxCodes
                .filter((tc) => tc.active || tc.id === ledger.defaultTaxCodeId)
                .map((tc) => (
                  <MenuItem key={tc.id} value={tc.id}>
                    {taxCodeLabel(tc)}
                  </MenuItem>
                ))}
            </TextField>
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
