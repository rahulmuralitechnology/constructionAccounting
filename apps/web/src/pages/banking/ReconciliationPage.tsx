import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link as RouterLink, useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { styled } from '@mui/material/styles';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import CloseIcon from '@mui/icons-material/Close';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import SyncAltIcon from '@mui/icons-material/SyncAlt';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  BANK_STATEMENT_FORMATS,
  BANK_STATEMENT_FORMAT_HINTS,
  BANK_STATEMENT_FORMAT_LABELS,
  BANK_STATEMENT_LINE_STATUS_LABELS,
  bankAccountTypeLabel,
  can,
  formatIsoDate,
  formatPaise,
  natureLabel,
  paymentModeLabel,
  rupeesToPaise,
  type BankReconciliationView,
  type BankStatementFormat,
  type BankStatementLineStatus,
  type BankStatementLineView,
  type CompanySummary,
  type Ledger,
  type ReconciliationBookLine,
} from '@ledgerworks/domain';
import {
  ApiError,
  adjustBankStatementLine,
  getBankReconciliation,
  importBankStatement,
  matchBankStatementLine,
  unmatchBankStatementLine,
} from '../../api';
import { readBase64 } from '../attachments/file-utils';
import { UnsyncedReportBanner } from '../reports/UnsyncedReportBanner';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface ReconciliationData {
  company: CompanySummary;
  reconciliation: BankReconciliationView;
  ledgers: Ledger[];
}

type LineFilterTab = 'all' | BankStatementLineStatus;

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const RECONCILIATION_GUIDE_KEY = 'ledgerworks.reconciliationGuide.dismissed';

function readReconciliationGuideDismissed(): boolean {
  try {
    return window.localStorage.getItem(RECONCILIATION_GUIDE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeReconciliationGuideDismissed(dismissed: boolean): void {
  try {
    if (dismissed) {
      window.localStorage.setItem(RECONCILIATION_GUIDE_KEY, '1');
    } else {
      window.localStorage.removeItem(RECONCILIATION_GUIDE_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
}

const HiddenFileInput = styled('input')({
  clip: 'rect(0 0 0 0)',
  clipPath: 'inset(50%)',
  height: 1,
  overflow: 'hidden',
  position: 'absolute',
  bottom: 0,
  left: 0,
  whiteSpace: 'nowrap',
  width: 1,
});

function ReportStat({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'primary' | 'success' | 'warning';
}) {
  const color =
    tone === 'success'
      ? 'success.main'
      : tone === 'warning'
        ? 'warning.main'
        : tone === 'primary'
          ? 'primary.main'
          : undefined;
  return (
    <Box>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography
        variant="h6"
        component="p"
        aria-label={label}
        sx={{ fontWeight: 700, ...(color ? { color } : {}) }}
      >
        {value}
      </Typography>
      {hint && (
        <Typography variant="caption" color="text.secondary">
          {hint}
        </Typography>
      )}
    </Box>
  );
}

function ImportStatementDialog({
  companyId,
  accountId,
  onClose,
  onImported,
}: {
  companyId: string;
  accountId: string;
  onClose: () => void;
  onImported: (view: BankReconciliationView) => void;
}) {
  const [format, setFormat] = useState<BankStatementFormat>('hdfc');
  const [file, setFile] = useState<File | null>(null);
  const [closingRupees, setClosingRupees] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState(false);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0] ?? null;
    setFile(picked);
    setErrors((prev) => ({ ...prev, file: '', form: '' }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!file) {
      nextErrors.file = 'Choose a CSV or Excel (.xlsx) statement file.';
    }
    let closingBalancePaise: number | null = null;
    if (closingRupees.trim()) {
      const parsed = rupeesToPaise(closingRupees);
      if (!Number.isSafeInteger(parsed)) {
        nextErrors.closingBalancePaise = 'Enter a valid closing balance in rupees.';
      } else {
        closingBalancePaise = parsed;
      }
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors({ ...nextErrors, form: 'Check the highlighted fields.' });
      return;
    }

    setImporting(true);
    setErrors({});
    try {
      const fileBase64 = await readBase64(file!);
      const view = await importBankStatement(companyId, accountId, {
        format,
        fileName: file!.name,
        fileBase64,
        ...(closingBalancePaise !== null ? { closingBalancePaise } : {}),
      });
      onImported(view);
    } catch (error) {
      setErrors(
        error instanceof ApiError
          ? { ...error.fieldErrors, form: error.message }
          : { form: UNREACHABLE },
      );
      setImporting(false);
    }
  }

  return (
    <Dialog open onClose={importing ? undefined : onClose} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>Import bank statement</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <DialogContentText>
              Upload a CSV or Excel (`.xlsx`) statement exported from your bank to match entries and
              identify unrecorded items.
            </DialogContentText>

            {errors.form && <Alert severity="error">{errors.form}</Alert>}

            <TextField
              select
              label="Bank format"
              value={format}
              onChange={(event) => setFormat(event.target.value as BankStatementFormat)}
              fullWidth
              helperText={BANK_STATEMENT_FORMAT_HINTS[format]}
            >
              {BANK_STATEMENT_FORMATS.map((fmt) => (
                <MenuItem key={fmt} value={fmt}>
                  {BANK_STATEMENT_FORMAT_LABELS[fmt]}
                </MenuItem>
              ))}
            </TextField>

            <Stack spacing={1}>
              <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Button component="label" variant="outlined" startIcon={<UploadFileIcon />}>
                  Choose CSV / Excel file
                  <HiddenFileInput
                    type="file"
                    accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    aria-label="Statement file"
                    onChange={handleFileChange}
                  />
                </Button>
                <Typography variant="body2" color={file ? 'text.primary' : 'text.secondary'}>
                  {file ? file.name : 'No file selected'}
                </Typography>
              </Stack>
              {errors.file && (
                <Typography variant="caption" color="error">
                  {errors.file}
                </Typography>
              )}
            </Stack>

            <TextField
              label="Closing balance (INR)"
              value={closingRupees}
              onChange={(event) => {
                setClosingRupees(event.target.value);
                setErrors((prev) => ({ ...prev, closingBalancePaise: '', form: '' }));
              }}
              fullWidth
              placeholder="Optional"
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              error={Boolean(errors.closingBalancePaise)}
              helperText={
                errors.closingBalancePaise ??
                'Optional — uses the statement balance column automatically when left blank.'
              }
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={importing}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={importing}>
            {importing ? 'Importing…' : 'Import statement'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function ManualMatchDialog({
  companyId,
  accountId,
  line,
  unreconciledBookLines,
  onClose,
  onMatched,
}: {
  companyId: string;
  accountId: string;
  line: BankStatementLineView;
  unreconciledBookLines: ReconciliationBookLine[];
  onClose: () => void;
  onMatched: (view: BankReconciliationView) => void;
}) {
  const isWithdrawal = line.debitPaise > 0;
  const targetAmount = isWithdrawal ? line.debitPaise : line.creditPaise;

  const eligibleLines = useMemo(() => {
    const suggestedIds = new Set(line.suggestions.map((s) => s.voucherLineId));
    const filtered = unreconciledBookLines.filter((book) =>
      isWithdrawal
        ? book.creditPaise === targetAmount && book.debitPaise === 0
        : book.debitPaise === targetAmount && book.creditPaise === 0,
    );
    return filtered.sort((a, b) => {
      const aSuggested = suggestedIds.has(a.voucherLineId) ? 0 : 1;
      const bSuggested = suggestedIds.has(b.voucherLineId) ? 0 : 1;
      return aSuggested - bSuggested || b.voucherDate.localeCompare(a.voucherDate);
    });
  }, [isWithdrawal, line.suggestions, targetAmount, unreconciledBookLines]);

  const [selectedBook, setSelectedBook] = useState<ReconciliationBookLine | null>(
    () => eligibleLines[0] ?? null,
  );
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedBook) {
      setError('Choose a book voucher entry to match.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const view = await matchBankStatementLine(companyId, accountId, line.id, {
        voucherLineId: selectedBook.voucherLineId,
        notes,
      });
      onMatched(view);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : UNREACHABLE);
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>Manual match</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack spacing={0.5}>
                <Typography variant="body2" color="text.secondary">
                  Statement line #{line.lineNo} · {formatIsoDate(line.txnDate)}
                </Typography>
                <Typography fontWeight={600}>
                  {line.description || line.reference || 'Bank entry'} —{' '}
                  {isWithdrawal ? 'Withdrawal' : 'Deposit'} {formatPaise(targetAmount)}
                </Typography>
                {line.reference && (
                  <Typography variant="caption" color="text.secondary">
                    Reference: {line.reference}
                  </Typography>
                )}
              </Stack>
            </Paper>

            {error && <Alert severity="error">{error}</Alert>}

            {eligibleLines.length === 0 ? (
              <Alert severity="info">
                No unreconciled posted {isWithdrawal ? 'payment/credit' : 'receipt/debit'} entries
                for {formatPaise(targetAmount)} exist on this account ledger. Record the voucher
                first or use Create adjustment.
              </Alert>
            ) : (
              <Autocomplete
                options={eligibleLines}
                value={selectedBook}
                onChange={(_, value) => {
                  setSelectedBook(value);
                  setError(null);
                }}
                getOptionLabel={(option) => {
                  const parts = [
                    option.voucherNumber ?? option.voucherType,
                    formatIsoDate(option.voucherDate),
                    option.partyName || option.transactionKind,
                    option.reference,
                  ].filter(Boolean);
                  return parts.join(' · ');
                }}
                isOptionEqualToValue={(a, b) => a.voucherLineId === b.voucherLineId}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Book voucher entry"
                    required
                    helperText={`Showing unreconciled ${isWithdrawal ? 'credit' : 'debit'} entries of ${formatPaise(targetAmount)}`}
                  />
                )}
              />
            )}

            <TextField
              label="Notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              fullWidth
              multiline
              minRows={2}
              placeholder="Optional reconciliation note"
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={saving || eligibleLines.length === 0}
          >
            {saving ? 'Matching…' : 'Confirm match'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function CreateAdjustmentDialog({
  companyId,
  accountId,
  bankAccountName,
  bankLedgerId,
  line,
  ledgers,
  onClose,
  onAdjusted,
}: {
  companyId: string;
  accountId: string;
  bankAccountName: string;
  bankLedgerId: string;
  line: BankStatementLineView;
  ledgers: Ledger[];
  onClose: () => void;
  onAdjusted: (view: BankReconciliationView) => void;
}) {
  const isWithdrawal = line.debitPaise > 0;
  const amountPaise = isWithdrawal ? line.debitPaise : line.creditPaise;

  const contraOptions = useMemo(
    () => ledgers.filter((ledger) => ledger.id !== bankLedgerId),
    [bankLedgerId, ledgers],
  );

  const [contraLedger, setContraLedger] = useState<Ledger | null>(null);
  const [entryDate, setEntryDate] = useState<Dayjs | null>(() => dayjs(line.txnDate));
  const [narration, setNarration] = useState(() =>
    [line.description, line.reference ? `Ref ${line.reference}` : '']
      .filter(Boolean)
      .join(' · ') || 'Bank statement adjustment',
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!contraLedger) {
      nextErrors.contraLedgerId = 'Choose a contra ledger.';
    }
    if (!entryDate || !entryDate.isValid()) {
      nextErrors.entryDate = 'Enter a valid adjustment date.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors({ ...nextErrors, form: 'Check the highlighted fields.' });
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const view = await adjustBankStatementLine(companyId, accountId, line.id, {
        contraLedgerId: contraLedger!.id,
        entryDate: entryDate!.format('YYYY-MM-DD'),
        narration: narration.trim(),
      });
      onAdjusted(view);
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
    <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>Create adjustment entry</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack spacing={0.5}>
                <Typography variant="body2" color="text.secondary">
                  Statement line #{line.lineNo} · {formatIsoDate(line.txnDate)}
                </Typography>
                <Typography fontWeight={600}>
                  {line.description || line.reference || 'Unmatched bank entry'} —{' '}
                  {formatPaise(amountPaise)}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {isWithdrawal
                    ? `Posts an adjustment voucher: Debit selected contra ledger / Credit ${bankAccountName}`
                    : `Posts an adjustment voucher: Debit ${bankAccountName} / Credit selected contra ledger`}
                </Typography>
              </Stack>
            </Paper>

            {errors.form && <Alert severity="error">{errors.form}</Alert>}

            <Autocomplete
              options={contraOptions}
              value={contraLedger}
              onChange={(_, value) => {
                setContraLedger(value);
                setErrors((prev) => ({ ...prev, contraLedgerId: '', form: '' }));
              }}
              getOptionLabel={(option) => `${option.name} (${natureLabel(option.nature)})`}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Contra ledger"
                  required
                  error={Boolean(errors.contraLedgerId)}
                  helperText={
                    errors.contraLedgerId ??
                    'e.g. Bank Charges for fees or Interest Received for bank interest'
                  }
                />
              )}
            />

            <DatePicker
              label="Entry date"
              value={entryDate}
              onChange={(value) => {
                setEntryDate(value);
                setErrors((prev) => ({ ...prev, entryDate: '', form: '' }));
              }}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  required: true,
                  error: Boolean(errors.entryDate),
                  helperText: errors.entryDate,
                },
              }}
            />

            <TextField
              label="Narration"
              value={narration}
              onChange={(event) => setNarration(event.target.value)}
              fullWidth
              multiline
              minRows={2}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {saving ? 'Posting…' : 'Post adjustment'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

export function ReconciliationPage() {
  const data = useLoaderData() as ReconciliationData;
  return <ReconciliationView key={data.reconciliation.account.id} {...data} />;
}

function ReconciliationView({
  company,
  reconciliation: initialReconciliation,
  ledgers,
}: ReconciliationData) {
  const navigate = useNavigate();
  const [viewState, setViewState] = useState<{
    base: BankReconciliationView;
    value: BankReconciliationView;
  } | null>(null);
  const view =
    viewState?.base === initialReconciliation ? viewState.value : initialReconciliation;

  const [statusTab, setStatusTab] = useState<LineFilterTab>('all');
  const [importOpen, setImportOpen] = useState(false);
  const [manualMatchLine, setManualMatchLine] = useState<BankStatementLineView | null>(null);
  const [adjustLine, setAdjustLine] = useState<BankStatementLineView | null>(null);
  const [busyLineId, setBusyLineId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [guideDismissed, setGuideDismissed] = useState(readReconciliationGuideDismissed);

  function dismissGuide() {
    setGuideDismissed(true);
    writeReconciliationGuideDismissed(true);
  }

  const canCreate = can(company.role, 'accounting', 'create');
  const canEdit = can(company.role, 'accounting', 'edit');

  const { account, imports, activeImport, lines, unreconciledBookLines, report } = view;

  const updateView = (next: BankReconciliationView, message?: string) => {
    setViewState({ base: initialReconciliation, value: next });
    setErrorBanner(null);
    if (message) setNotice(message);
  };

  async function handleSelectImport(importId: string) {
    setErrorBanner(null);
    try {
      const next = await getBankReconciliation(company.id, account.id, { importId });
      updateView(next);
    } catch (error) {
      setErrorBanner(error instanceof ApiError ? error.message : UNREACHABLE);
    }
  }

  async function handleAcceptMatch(line: BankStatementLineView) {
    const top = line.suggestions[0];
    if (!top) return;
    setBusyLineId(line.id);
    setErrorBanner(null);
    try {
      const next = await matchBankStatementLine(company.id, account.id, line.id, {
        voucherLineId: top.voucherLineId,
      });
      updateView(
        next,
        `Matched line #${line.lineNo} to ${top.voucherNumber ?? 'voucher'}.`,
      );
    } catch (error) {
      setErrorBanner(error instanceof ApiError ? error.message : UNREACHABLE);
    } finally {
      setBusyLineId(null);
    }
  }

  async function handleUnmatch(line: BankStatementLineView) {
    setBusyLineId(line.id);
    setErrorBanner(null);
    try {
      const next = await unmatchBankStatementLine(company.id, account.id, line.id);
      updateView(next, `Unmatched statement line #${line.lineNo}.`);
    } catch (error) {
      setErrorBanner(error instanceof ApiError ? error.message : UNREACHABLE);
    } finally {
      setBusyLineId(null);
    }
  }

  const visibleLines = useMemo(
    () => (statusTab === 'all' ? lines : lines.filter((line) => line.status === statusTab)),
    [lines, statusTab],
  );

  const statementColumns: GridColDef<BankStatementLineView>[] = [
    {
      field: 'txnDate',
      headerName: 'Date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'description',
      headerName: 'Description / Reference',
      flex: 1.4,
      minWidth: 210,
      renderCell: ({ row }) => (
        <Stack spacing={0.25} sx={{ py: 0.5 }}>
          <Typography variant="body2">{row.description || '—'}</Typography>
          {row.reference && (
            <Typography variant="caption" color="text.secondary">
              Ref: {row.reference}
            </Typography>
          )}
        </Stack>
      ),
    },
    {
      field: 'debitPaise',
      headerName: 'Withdrawal (Dr)',
      type: 'number',
      width: 140,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => (value > 0 ? formatPaise(value) : ''),
    },
    {
      field: 'creditPaise',
      headerName: 'Deposit (Cr)',
      type: 'number',
      width: 140,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => (value > 0 ? formatPaise(value) : ''),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 115,
      renderCell: ({ row }) => {
        const color =
          row.status === 'matched'
            ? 'success'
            : row.status === 'adjusted'
              ? 'info'
              : 'warning';
        return (
          <Chip
            size="small"
            color={color}
            variant={row.status === 'unmatched' ? 'outlined' : 'filled'}
            label={BANK_STATEMENT_LINE_STATUS_LABELS[row.status]}
          />
        );
      },
    },
    {
      field: 'matchedVoucherNumber',
      headerName: 'Match / Voucher',
      flex: 1.5,
      minWidth: 240,
      sortable: false,
      renderCell: ({ row }) => {
        if (row.status === 'matched' && row.matchedVoucherId) {
          return (
            <Stack spacing={0.25} sx={{ py: 0.5 }}>
              <Link
                component={RouterLink}
                to={`/c/${company.id}/vouchers/${row.matchedVoucherId}`}
                underline="hover"
              >
                {row.matchedVoucherNumber ?? 'Matched voucher'}
              </Link>
              {row.matchedVoucherDate && (
                <Typography variant="caption" color="text.secondary">
                  {formatIsoDate(row.matchedVoucherDate)}
                  {row.matchedVoucherNarration ? ` · ${row.matchedVoucherNarration}` : ''}
                </Typography>
              )}
            </Stack>
          );
        }
        if (row.status === 'adjusted' && row.adjustmentVoucherId) {
          return (
            <Stack spacing={0.25} sx={{ py: 0.5 }}>
              <Link
                component={RouterLink}
                to={`/c/${company.id}/vouchers/${row.adjustmentVoucherId}`}
                underline="hover"
              >
                {row.adjustmentVoucherNumber ?? 'Adjustment voucher'}
              </Link>
              <Typography variant="caption" color="text.secondary">
                Posted adjustment entry
              </Typography>
            </Stack>
          );
        }
        const top = row.suggestions[0];
        if (top) {
          return (
            <Stack spacing={0.5} sx={{ py: 0.5 }}>
              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Chip
                  size="small"
                  color={top.confidence === 'high' ? 'success' : 'default'}
                  variant="outlined"
                  label={top.confidence === 'high' ? 'High confidence' : 'Medium confidence'}
                />
                <Typography variant="body2" fontWeight={600}>
                  {top.voucherNumber ?? 'Suggested voucher'}
                </Typography>
              </Stack>
              <Typography variant="caption" color="text.secondary">
                {top.partyName ? `${top.partyName} · ` : ''}
                {top.reason}
              </Typography>
            </Stack>
          );
        }
        return (
          <Typography variant="body2" color="text.secondary">
            No matching book entry
          </Typography>
        );
      },
    },
    {
      field: 'actions',
      headerName: 'Actions',
      width: 330,
      sortable: false,
      filterable: false,
      renderCell: ({ row }) => {
        const busy = busyLineId === row.id;
        if (row.status === 'unmatched') {
          return (
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', py: 0.75 }}>
              {canEdit && row.suggestions.length > 0 && (
                <Button
                  size="small"
                  variant="contained"
                  startIcon={<CheckCircleOutlineIcon />}
                  disabled={busy}
                  onClick={() => void handleAcceptMatch(row)}
                >
                  Accept match
                </Button>
              )}
              {canEdit && (
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<SyncAltIcon />}
                  disabled={busy}
                  onClick={() => setManualMatchLine(row)}
                >
                  Manual match
                </Button>
              )}
              {canCreate && (
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<AutoFixHighIcon />}
                  disabled={busy}
                  onClick={() => setAdjustLine(row)}
                >
                  Create adjustment
                </Button>
              )}
            </Stack>
          );
        }
        if (row.status === 'matched' && canEdit) {
          return (
            <Button
              size="small"
              variant="outlined"
              startIcon={<LinkOffIcon />}
              disabled={busy}
              onClick={() => void handleUnmatch(row)}
            >
              Unmatch
            </Button>
          );
        }
        return null;
      },
    },
  ];

  const bookColumns: GridColDef<ReconciliationBookLine>[] = [
    {
      field: 'voucherDate',
      headerName: 'Date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'voucherNumber',
      headerName: 'Voucher #',
      width: 155,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={`/c/${company.id}/vouchers/${row.voucherId}`}
          underline="hover"
        >
          {row.voucherNumber ?? 'Unnumbered'}
        </Link>
      ),
    },
    { field: 'transactionKind', headerName: 'Type', width: 125 },
    {
      field: 'partyName',
      headerName: 'Party / Narration',
      flex: 1.3,
      minWidth: 200,
      valueGetter: (_value, row) => row.partyName || row.narration || '—',
    },
    {
      field: 'reference',
      headerName: 'Reference',
      flex: 1,
      minWidth: 140,
      valueGetter: (_value, row) => {
        const parts: string[] = [];
        if (row.mode) parts.push(paymentModeLabel(row.mode));
        if (row.reference) parts.push(row.reference);
        if (row.bankReference) parts.push(row.bankReference);
        return parts.length > 0 ? parts.join(' · ') : '—';
      },
    },
    {
      field: 'debitPaise',
      headerName: 'Receipt (Dr)',
      type: 'number',
      width: 135,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => (value > 0 ? formatPaise(value) : ''),
    },
    {
      field: 'creditPaise',
      headerName: 'Payment (Cr)',
      type: 'number',
      width: 135,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => (value > 0 ? formatPaise(value) : ''),
    },
  ];

  const differenceText =
    report.differencePaise !== null ? formatPaise(report.differencePaise) : '—';
  const differenceTone =
    report.differencePaise === 0 && report.unmatchedCount === 0
      ? 'success'
      : report.differencePaise !== null
        ? 'warning'
        : 'default';

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(`/c/${company.id}/banking/${account.id}`)}
            sx={{ mb: 1 }}
          >
            Back to {account.name}
          </Button>
          <Typography variant="overline" color="secondary" component="p">
            {company.legalName}
          </Typography>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <Typography variant="h4" component="h1">
                {`Bank reconciliation · ${account.name}`}
              </Typography>
              <Chip
                size="small"
                variant="outlined"
                label={bankAccountTypeLabel(account.accountType)}
              />
            </Stack>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              {imports.length > 1 && activeImport && (
                <TextField
                  select
                  size="small"
                  label="Statement batch"
                  value={activeImport.id}
                  onChange={(event) => void handleSelectImport(event.target.value)}
                  sx={{ minWidth: { xs: 0, sm: 260 } }}
                >
                  {imports.map((imp) => (
                    <MenuItem key={imp.id} value={imp.id}>
                      {`${imp.fileName} (${formatIsoDate(imp.statementFrom)} – ${formatIsoDate(imp.statementTo)})`}
                    </MenuItem>
                  ))}
                </TextField>
              )}
              {canCreate && (
                <Button
                  variant="contained"
                  startIcon={<UploadFileIcon />}
                  onClick={() => setImportOpen(true)}
                >
                  Import statement
                </Button>
              )}
            </Stack>
          </Stack>
          <PageHelpLine />
        </Box>

        <UnsyncedReportBanner companyId={company.id} />

        {!guideDismissed && (
          <Paper
            variant="outlined"
            role="region"
            aria-label="How bank reconciliation works"
            sx={{ p: 2, borderRadius: 1.5 }}
          >
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-start' } }}
            >
              <Stack spacing={0.5}>
                <Typography variant="subtitle2" component="h2">
                  How bank reconciliation works
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  1. Download CSV or Excel from your bank and click <strong>Import statement</strong>.{' '}
                  2. Click <strong>Accept match</strong> on high-confidence lines.{' '}
                  3. Click <strong>Create adjustment</strong> for bank charges or interest until Difference reaches ₹0.00.
                </Typography>
              </Stack>
              <IconButton
                size="small"
                aria-label="Dismiss reconciliation guide"
                onClick={dismissGuide}
                sx={{ alignSelf: { xs: 'flex-end', sm: 'flex-start' } }}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            </Stack>
          </Paper>
        )}

        {errorBanner && (
          <Alert severity="error" onClose={() => setErrorBanner(null)}>
            {errorBanner}
          </Alert>
        )}

        <Paper variant="outlined" sx={{ p: 3 }} component="section" aria-labelledby="brs-title">
          <Stack spacing={2.5}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
            >
              <Box>
                <Typography id="brs-title" variant="h6" component="h2">
                  Reconciliation report
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {activeImport
                    ? `${BANK_STATEMENT_FORMAT_LABELS[activeImport.format]} · ${activeImport.fileName} (${formatIsoDate(activeImport.statementFrom)} to ${formatIsoDate(activeImport.statementTo)})`
                    : 'Import a CSV or Excel bank statement to begin reconciling.'}
                </Typography>
              </Box>
              {activeImport && (
                <Chip
                  color={report.isReconciled ? 'success' : 'warning'}
                  label={report.isReconciled ? 'Reconciled' : 'Needs attention'}
                />
              )}
            </Stack>

            <Divider />

            <Grid container spacing={3}>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <ReportStat
                  label="Book balance"
                  value={formatPaise(report.bookBalancePaise)}
                  hint={account.ledgerName}
                  tone="primary"
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <ReportStat
                  label="Statement closing balance"
                  value={
                    report.statementClosingBalancePaise !== null
                      ? formatPaise(report.statementClosingBalancePaise)
                      : 'Not supplied'
                  }
                  hint={activeImport ? activeImport.fileName : 'No statement imported'}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <ReportStat
                  label="Reconciled book balance"
                  value={formatPaise(report.reconciledBookBalancePaise)}
                  hint={`Book + ${formatPaise(report.unpresentedPaymentsPaise)} unpresented − ${formatPaise(report.uncreditedDepositsPaise)} uncredited`}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <ReportStat
                  label="Difference"
                  value={differenceText}
                  hint={
                    report.differencePaise === 0 && report.unmatchedCount === 0
                      ? 'Book and statement match'
                      : `${report.unmatchedCount} unmatched line(s)`
                  }
                  tone={differenceTone}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <ReportStat
                  label="Matched"
                  value={`${report.matchedCount}`}
                  hint={`${formatPaise(report.matchedWithdrawalsPaise + report.matchedDepositsPaise)} matched`}
                  tone="success"
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <ReportStat
                  label="Unmatched statement lines"
                  value={`${report.unmatchedCount}`}
                  hint={
                    report.unmatchedCount > 0
                      ? `${formatPaise(report.unmatchedWithdrawalsPaise + report.unmatchedDepositsPaise)} pending`
                      : 'All statement lines resolved'
                  }
                  tone={report.unmatchedCount > 0 ? 'warning' : 'default'}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <ReportStat
                  label="Adjusted"
                  value={`${report.adjustedCount}`}
                  hint={`${formatPaise(report.adjustedWithdrawalsPaise + report.adjustedDepositsPaise)} adjusted`}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <ReportStat
                  label="Unreconciled book entries"
                  value={`${report.unreconciledBookCount}`}
                  hint="Unpresented payments / uncredited deposits"
                />
              </Grid>
            </Grid>

            {activeImport && report.unmatchedCount > 0 && (
              <Alert severity="warning" aria-label="Unmatched statement lines alert">
                {`${report.unmatchedCount} unmatched statement line${report.unmatchedCount === 1 ? '' : 's'} remaining. Match each line to a posted voucher or create an adjustment entry.`}
              </Alert>
            )}
          </Stack>
        </Paper>

        {!activeImport ? (
          <Paper variant="outlined" sx={{ p: 4, textAlign: 'center' }}>
            <Stack spacing={1.5} sx={{ alignItems: 'center' }}>
              <Typography variant="h6">No bank statement imported yet</Typography>
              <Typography variant="body2" color="text.secondary">
                Import a CSV or Excel (`.xlsx`) bank statement for {account.name} to automatically
                match entries and post bank charges or interest adjustments.
              </Typography>
              {canCreate && (
                <Button
                  variant="contained"
                  startIcon={<UploadFileIcon />}
                  onClick={() => setImportOpen(true)}
                >
                  Import statement
                </Button>
              )}
            </Stack>
          </Paper>
        ) : (
          <Paper variant="outlined" component="section" aria-labelledby="statement-lines-title">
            <Stack
              direction={{ xs: 'column', md: 'row' }}
              spacing={2}
              sx={{
                px: 3,
                pt: 2,
                justifyContent: 'space-between',
                alignItems: { md: 'center' },
              }}
            >
              <Typography id="statement-lines-title" variant="h6" component="h2">
                Statement lines
              </Typography>
              <Tabs
                value={statusTab}
                onChange={(_event, next: LineFilterTab) => setStatusTab(next)}
                aria-label="Statement line status"
                variant="scrollable"
                scrollButtons="auto"
                allowScrollButtonsMobile
              >
                <Tab value="all" label={`All (${lines.length})`} />
                <Tab value="unmatched" label={`Unmatched (${report.unmatchedCount})`} />
                <Tab value="matched" label={`Matched (${report.matchedCount})`} />
                <Tab value="adjusted" label={`Adjusted (${report.adjustedCount})`} />
              </Tabs>
            </Stack>
            <DataGrid
              aria-label="Statement lines"
              rows={visibleLines}
              columns={statementColumns}
              autoHeight
              getRowHeight={() => 'auto'}
              disableVirtualization
              disableRowSelectionOnClick
              hideFooter={visibleLines.length <= 50}
              localeText={{
                noRowsLabel:
                  statusTab === 'unmatched'
                    ? 'No unmatched statement lines remaining.'
                    : 'No statement lines in this filter.',
              }}
              sx={{
                border: 0,
                '& .MuiDataGrid-cell': {
                  py: 1,
                  display: 'flex',
                  alignItems: 'center',
                },
              }}
            />
          </Paper>
        )}

        <Paper variant="outlined" component="section" aria-labelledby="unreconciled-book-title">
          <Box sx={{ px: 3, pt: 2.5, pb: 1.5 }}>
            <Typography id="unreconciled-book-title" variant="h6" component="h2">
              Unreconciled book entries
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Posted ledger entries on {account.ledgerName} not yet matched to a bank statement line
            </Typography>
          </Box>
          <DataGrid
            aria-label="Unreconciled book entries"
            rows={unreconciledBookLines}
            getRowId={(row) => row.voucherLineId}
            columns={bookColumns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={unreconciledBookLines.length <= 50}
            localeText={{ noRowsLabel: 'All posted book entries on this ledger are reconciled.' }}
            sx={{ border: 0 }}
          />
        </Paper>
      </Stack>

      {importOpen && (
        <ImportStatementDialog
          companyId={company.id}
          accountId={account.id}
          onClose={() => setImportOpen(false)}
          onImported={(next) => {
            setImportOpen(false);
            setStatusTab('all');
            updateView(
              next,
              `Imported ${next.activeImport?.lineCount ?? next.lines.length} statement line(s).`,
            );
          }}
        />
      )}

      {manualMatchLine && (
        <ManualMatchDialog
          companyId={company.id}
          accountId={account.id}
          line={manualMatchLine}
          unreconciledBookLines={unreconciledBookLines}
          onClose={() => setManualMatchLine(null)}
          onMatched={(next) => {
            const lineNo = manualMatchLine.lineNo;
            setManualMatchLine(null);
            updateView(next, `Matched statement line #${lineNo}.`);
          }}
        />
      )}

      {adjustLine && (
        <CreateAdjustmentDialog
          companyId={company.id}
          accountId={account.id}
          bankAccountName={account.name}
          bankLedgerId={account.ledgerId}
          line={adjustLine}
          ledgers={ledgers}
          onClose={() => setAdjustLine(null)}
          onAdjusted={(next) => {
            const lineNo = adjustLine.lineNo;
            setAdjustLine(null);
            updateView(next, `Posted adjustment voucher for statement line #${lineNo}.`);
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
