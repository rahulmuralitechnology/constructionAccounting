import { useState } from 'react';
import { useLoaderData, useNavigate, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import ListSubheader from '@mui/material/ListSubheader';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import {
  can,
  formatIsoDate,
  pendingChecks,
  PERIOD_STATUS_LABELS,
  type AuditEntry,
  type CloseCheck,
  type CompanySummary,
  type FinancialYear,
  type PeriodClose,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import { ApiError, closePeriod, reopenPeriod, setCloseCheck } from '../../api';
import { CompanyHeader } from '../company/CompanyHeader';

export interface PeriodCloseData {
  company: CompanySummary;
  years: FinancialYear[];
  close: PeriodClose | null;
  history: AuditEntry[];
}

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';
const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : UNREACHABLE);

export function PeriodClosePage() {
  const { company, years, close, history } = useLoaderData() as PeriodCloseData;
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reopening, setReopening] = useState(false);
  const isAdmin = can(company.role, 'accounting', 'admin');

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      await revalidator.revalidate();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  if (!close) {
    return (
      <Container component="main" maxWidth="md" sx={{ py: 4 }}>
        <Stack spacing={3}>
          <CompanyHeader
            company={company}
            title="Month-End Lock"
            subtitle="Lock completed months to protect finalized accounting records"
          />
          <Typography color="text.secondary">
            No financial years yet. Create one before closing months.
          </Typography>
        </Stack>
      </Container>
    );
  }

  const { period } = close;
  const isOpen = period.status === 'open';
  const pending = pendingChecks(close.checks);

  return (
    <Container component="main" maxWidth="md" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Month-End Lock"
          subtitle="Lock completed months to protect finalized accounting records"
          actions={
            isAdmin &&
            (isOpen ? (
              <Button
                variant="contained"
                disabled={busy || pending.length > 0}
                onClick={() => void run(() => closePeriod(company.id, period.id))}
              >
                Close month
              </Button>
            ) : (
              <Button variant="outlined" color="warning" onClick={() => setReopening(true)}>
                Reopen month
              </Button>
            ))
          }
        />

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: 'center' }}>
          <TextField
            select
            label="Month"
            value={period.id}
            onChange={(event) =>
              navigate(`/c/${company.id}/period-close?period=${event.target.value}`)
            }
            sx={{ minWidth: { xs: 0, sm: 260 } }}
          >
            {years.flatMap((year) => [
              <ListSubheader key={year.id}>{year.label}</ListSubheader>,
              ...year.periods.map((option) => (
                <MenuItem key={option.id} value={option.id}>
                  {option.label}
                </MenuItem>
              )),
            ])}
          </TextField>
          <Chip
            aria-label="Period status"
            label={PERIOD_STATUS_LABELS[period.status]}
            color={isOpen ? 'default' : 'warning'}
            variant={isOpen ? 'outlined' : 'filled'}
          />
        </Stack>

        {error && <Alert severity="error">{error}</Alert>}
        {isOpen ? (
          <Alert
            severity={pending.length > 0 ? 'warning' : 'success'}
            role="status"
            aria-label="Checklist status"
          >
            {pending.length > 0
              ? `${pending.length} of ${close.checks.length} checklist items left before ${period.label} can be closed.`
              : `Every checklist item is done. ${period.label} is ready to close.`}
          </Alert>
        ) : (
          <Alert severity="info" role="status" aria-label="Checklist status">
            {period.label} was closed by {close.closedBy}
            {close.closedAt ? ` on ${formatIsoDate(close.closedAt.slice(0, 10))}` : ''}. Vouchers
            dated in it need an approved late entry, or an administrator must reopen the month.
          </Alert>
        )}

        <Paper variant="outlined" component="section" aria-labelledby="close-checklist-title">
          <Typography id="close-checklist-title" variant="h6" component="h2" sx={{ px: 3, pt: 2 }}>
            Close checklist
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ px: 3 }}>
            {formatIsoDate(period.startDate)} to {formatIsoDate(period.endDate)} in{' '}
            {close.yearLabel}
          </Typography>
          <List aria-label="Close checklist">
            {close.checks.map((check) => (
              <CheckItem
                key={check.key}
                check={check}
                editable={isAdmin && isOpen && !check.automatic}
                disabled={busy}
                onChange={(done) =>
                  run(() => setCloseCheck(company.id, period.id, check.key, done))
                }
              />
            ))}
          </List>
        </Paper>

        <RecordHistory entries={history} />
      </Stack>

      {reopening && (
        <ReopenDialog
          label={period.label}
          onClose={() => setReopening(false)}
          onReopen={async (reason) => {
            await reopenPeriod(company.id, period.id, reason);
            setReopening(false);
            await revalidator.revalidate();
          }}
        />
      )}
    </Container>
  );
}

function CheckItem({
  check,
  editable,
  disabled,
  onChange,
}: {
  check: CloseCheck;
  editable: boolean;
  disabled: boolean;
  onChange: (done: boolean) => Promise<void>;
}) {
  const labelId = `close-check-${check.key}`;
  const [saving, setSaving] = useState<boolean | null>(null);
  const secondary =
    check.detail ?? (check.automatic ? 'Checked automatically' : 'Needs confirmation');
  return (
    <ListItem aria-label={check.label} sx={{ px: 3 }}>
      <ListItemIcon>
        {editable ? (
          <Checkbox
            edge="start"
            checked={saving ?? check.done}
            disabled={disabled}
            onChange={(event) => {
              setSaving(event.target.checked);
              void onChange(event.target.checked).finally(() => setSaving(null));
            }}
            slotProps={{ input: { 'aria-labelledby': labelId } }}
          />
        ) : check.done ? (
          <CheckCircleIcon color="success" titleAccess="Done" />
        ) : (
          <RadioButtonUncheckedIcon color="disabled" titleAccess="Pending" />
        )}
      </ListItemIcon>
      <ListItemText
        id={labelId}
        primary={check.label}
        secondary={check.done ? `Done — ${secondary}` : `Pending — ${secondary}`}
      />
    </ListItem>
  );
}

function ReopenDialog({
  label,
  onClose,
  onReopen,
}: {
  label: string;
  onClose: () => void;
  onReopen: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function reopen() {
    setBusy(true);
    setErrors({});
    try {
      await onReopen(reason.trim());
    } catch (err) {
      setErrors({ ...(err instanceof ApiError ? err.fieldErrors : {}), form: messageOf(err) });
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} aria-labelledby="reopen-title" fullWidth maxWidth="sm">
      <DialogTitle id="reopen-title">Reopen {label}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            Vouchers dated in {label} can be posted again once it is reopened. The reason is kept in
            the month&apos;s history.
          </DialogContentText>
          <TextField
            label="Reason"
            required
            multiline
            minRows={2}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            error={Boolean(errors.reason)}
            helperText={errors.reason}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" color="warning" onClick={() => void reopen()} disabled={busy}>
          Reopen month
        </Button>
      </DialogActions>
    </Dialog>
  );
}
