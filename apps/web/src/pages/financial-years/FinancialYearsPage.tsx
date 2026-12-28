import { useMemo, useState, type FormEvent } from 'react';
import { Link as RouterLink, useLoaderData, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import LockIcon from '@mui/icons-material/Lock';
import {
  can,
  currentPeriod,
  financialYearLabel,
  formatIsoDate,
  formatPaise,
  PERIOD_STATUS_LABELS,
  RETAINED_EARNINGS,
  todayInIndia,
  type AuditEntry,
  type CompanySummary,
  type FinancialYear,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import { ApiError, closeFinancialYear, createFinancialYear, reopenFinancialYear } from '../../api';
import { CompanyHeader } from '../company/CompanyHeader';

export interface FinancialYearsData {
  company: CompanySummary;
  years: FinancialYear[];
  histories: Record<string, AuditEntry[]>;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';
const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : UNREACHABLE);

const startYearOf = (year: FinancialYear) => Number(year.startDate.slice(0, 4));

function YearSection({
  company,
  year,
  history,
  currentPeriodId,
  onAction,
}: {
  company: CompanySummary;
  year: FinancialYear;
  history: AuditEntry[];
  currentPeriodId?: string;
  onAction: (action: 'close' | 'reopen', year: FinancialYear) => void;
}) {
  const headingId = `fy-${year.id}`;
  const isCurrent = year.periods.some((period) => period.id === currentPeriodId);
  const closed = year.status === 'closed';
  // Only the group owner (no company role) may hard close or reopen a year.
  const isOwner = company.role === null;
  return (
    <Paper variant="outlined" component="section" aria-labelledby={headingId}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{ px: 3, pt: 2.5, justifyContent: 'space-between', alignItems: { sm: 'center' } }}
      >
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <Typography id={headingId} variant="h6" component="h2">
            {year.label}
          </Typography>
          {isCurrent && <Chip size="small" color="primary" label="Current year" />}
          <Chip
            size="small"
            aria-label="Year status"
            label={closed ? 'Closed' : 'Open'}
            color={closed ? 'warning' : 'default'}
            variant={closed ? 'filled' : 'outlined'}
          />
        </Stack>
        {isOwner &&
          (closed ? (
            <Button variant="outlined" color="warning" onClick={() => onAction('reopen', year)}>
              Reopen year
            </Button>
          ) : (
            <Button
              variant="outlined"
              startIcon={<LockIcon />}
              onClick={() => onAction('close', year)}
            >
              Close year
            </Button>
          ))}
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ px: 3, pb: 1 }}>
        {formatIsoDate(year.startDate)} to {formatIsoDate(year.endDate)}
      </Typography>
      {closed && (
        <Alert severity="info" role="note" aria-label="Year close" sx={{ mx: 3, mb: 1 }}>
          Closed by {year.closedBy}
          {year.closedAt ? ` on ${formatIsoDate(year.closedAt.slice(0, 10))}` : ''}. Every month is
          locked.
          {year.closingVoucher && (
            <>
              {' '}
              Profit or loss moved to {RETAINED_EARNINGS} by{' '}
              <Link
                component={RouterLink}
                to={`/c/${company.id}/vouchers/${year.closingVoucher.id}`}
              >
                {year.closingVoucher.number}
              </Link>
              .
            </>
          )}
        </Alert>
      )}
      <TableContainer>
        <Table size="small" aria-label={`Periods of ${year.label}`}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ pl: 3 }}>Period</TableCell>
              <TableCell>From</TableCell>
              <TableCell>To</TableCell>
              <TableCell>Status</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {year.periods.map((period) => {
              const current = period.id === currentPeriodId;
              return (
                <TableRow key={period.id} selected={current}>
                  <TableCell sx={{ pl: 3 }}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <span>{period.label}</span>
                      {current && <Chip size="small" color="primary" label="Current" />}
                    </Stack>
                  </TableCell>
                  <TableCell>{formatIsoDate(period.startDate)}</TableCell>
                  <TableCell>{formatIsoDate(period.endDate)}</TableCell>
                  <TableCell>{PERIOD_STATUS_LABELS[period.status]}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      <Box sx={{ p: 2 }}>
        <RecordHistory entries={history} />
      </Box>
    </Paper>
  );
}

export function FinancialYearsPage() {
  const { company, years, histories } = useLoaderData() as FinancialYearsData;
  const revalidator = useRevalidator();
  const [creating, setCreating] = useState(false);
  const [action, setAction] = useState<{ kind: 'close' | 'reopen'; year: FinancialYear } | null>(
    null,
  );
  const [notice, setNotice] = useState<string | null>(null);
  const today = todayInIndia();
  const current = currentPeriod(years, today);

  return (
    <Container component="main" maxWidth="md" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Financial years"
          actions={
            can(company.role, 'accounting', 'admin') && (
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>
                New financial year
              </Button>
            )
          }
        />
        {current ? (
          <Alert severity="info" role="status" aria-label="Current period">
            Current period: <strong>{current.period.label}</strong> in {current.year.label}
          </Alert>
        ) : (
          <Alert severity="warning" role="status" aria-label="Current period">
            Today ({formatIsoDate(today)}) is not in any financial year. Vouchers cannot be posted
            until one is created.
          </Alert>
        )}
        {years.length === 0 ? (
          <Typography color="text.secondary">No financial years yet.</Typography>
        ) : (
          years.map((year) => (
            <YearSection
              key={year.id}
              company={company}
              year={year}
              history={histories[year.id] ?? []}
              currentPeriodId={current?.period.id}
              onAction={(kind, chosen) => setAction({ kind, year: chosen })}
            />
          ))
        )}
      </Stack>

      {creating && (
        <NewFinancialYearDialog
          companyId={company.id}
          years={years}
          onClose={() => setCreating(false)}
          onCreated={(year) => {
            setCreating(false);
            setNotice(`${year.label} created with ${year.periods.length} monthly periods.`);
            void revalidator.revalidate();
          }}
        />
      )}
      {action?.kind === 'close' && (
        <CloseYearDialog
          year={action.year}
          onClose={() => setAction(null)}
          onConfirm={async () => {
            const result = await closeFinancialYear(company.id, action.year.id);
            setAction(null);
            setNotice(
              `${action.year.label} closed.` +
                (result.closingVoucherNumber
                  ? ` ${result.profitPaise < 0 ? 'Loss' : 'Profit'} of ${formatPaise(Math.abs(result.profitPaise))} moved to ${RETAINED_EARNINGS}.`
                  : ''),
            );
            await revalidator.revalidate();
          }}
        />
      )}
      {action?.kind === 'reopen' && (
        <ReopenYearDialog
          year={action.year}
          onClose={() => setAction(null)}
          onReopen={async (reason) => {
            await reopenFinancialYear(company.id, action.year.id, reason);
            setAction(null);
            setNotice(`${action.year.label} reopened. Its months stay soft closed.`);
            await revalidator.revalidate();
          }}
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

function NewFinancialYearDialog({
  companyId,
  years,
  onClose,
  onCreated,
}: {
  companyId: string;
  years: FinancialYear[];
  onClose: () => void;
  onCreated: (year: FinancialYear) => void;
}) {
  const startMonth = years[0] ? Number(years[0].startDate.slice(5, 7)) : 4;
  const options = useMemo(() => {
    const taken = new Set(years.map(startYearOf));
    const thisYear = Number(todayInIndia().slice(0, 4));
    const starts = years.length > 0 ? years.map(startYearOf) : [thisYear];
    const from = Math.min(...starts) - 2;
    const to = Math.max(...starts) + 2;
    return Array.from({ length: to - from + 1 }, (_, index) => from + index).filter(
      (year) => !taken.has(year),
    );
  }, [years]);
  const latest = years.length > 0 ? Math.max(...years.map(startYearOf)) : undefined;
  const [startYear, setStartYear] = useState(
    latest !== undefined && options.includes(latest + 1) ? latest + 1 : (options[0] ?? 0),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      onCreated(await createFinancialYear(companyId, { startYear }));
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? failure.message
          : 'Could not reach the SAAMS Accountings server. Check your connection and try again.',
      );
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>New financial year</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            {error && <Alert severity="error">{error}</Alert>}
            <DialogContentText>
              The year is split into twelve monthly accounting periods.
            </DialogContentText>
            <TextField
              label="Financial year"
              select
              required
              fullWidth
              value={startYear}
              onChange={(event) => setStartYear(Number(event.target.value))}
            >
              {options.map((year) => (
                <MenuItem key={year} value={year}>
                  {financialYearLabel(year, startMonth)}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Create financial year
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function CloseYearDialog({
  year,
  onClose,
  onConfirm,
}: {
  year: FinancialYear;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onClose={onClose} aria-labelledby="close-year-title" fullWidth maxWidth="sm">
      <DialogTitle id="close-year-title">Close {year.label}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {error && <Alert severity="error">{error}</Alert>}
          <DialogContentText>
            A closing journal moves the year&apos;s profit or loss to {RETAINED_EARNINGS}, so income
            and expense ledgers start the next year at zero. Every month of {year.label} is then
            locked and nothing more can be posted in it. Only the owner can reopen it.
          </DialogContentText>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="contained"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await onConfirm();
            } catch (err) {
              setError(messageOf(err));
              setBusy(false);
            }
          }}
        >
          Close year
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function ReopenYearDialog({
  year,
  onClose,
  onReopen,
}: {
  year: FinancialYear;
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
    <Dialog open onClose={onClose} aria-labelledby="reopen-year-title" fullWidth maxWidth="sm">
      <DialogTitle id="reopen-year-title">Reopen {year.label}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            The closing journal is reversed and the months go back to soft closed. Reopen a month to
            post into it. The reason is kept in the year&apos;s history.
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
          Reopen year
        </Button>
      </DialogActions>
    </Dialog>
  );
}
