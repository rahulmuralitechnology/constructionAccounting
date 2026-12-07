import { Fragment, useMemo, useState, type FormEvent } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Grid from '@mui/material/Grid';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import { useNavigate } from 'react-router';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  attendanceManDays,
  billableAttendance,
  buildLabourBillLines,
  formatHoursCenti,
  formatIsoDate,
  formatPaise,
  isLabourParty,
  labourWages,
  parseHoursCenti,
  rupeesToPaise,
  sortLabourAttendance,
  summarizeLabourAttendance,
  todayInIndia,
  validateLabourBillRequest,
  type LabourAttendance,
  type LabourAttendanceTotal,
  type Party,
  type ProjectDetail,
} from '@ledgerworks/domain';
import { QuickEntryGrid, type QuickEntryColumn } from '@ledgerworks/ui';
import {
  ApiError,
  createLabourBill,
  recordProjectAttendance,
  toggleProjectAttendanceBillable,
} from '../../api';
import { QuickAddContactDialog } from '../../components/QuickAddDialogs';
import { WorkEntryEditDialog, type WorkEntryEdit } from './WorkEntryEditDialog';

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

interface AttendanceEntryRow {
  id: string;
  siteId: string;
  contractorId: string;
  activity: string;
  workers: string;
  hours: string;
  rate: string;
  otWorkers: string;
  otHours: string;
  otRate: string;
  isBillable: boolean;
}

const paiseToInputString = (amountPaise: number): string =>
  amountPaise > 0 ? (amountPaise / 100).toFixed(2).replace(/\.00$/, '') : '';

/** Parses a rupee input to paise; blank is 0, invalid is NaN. */
const moneyInput = (text: string): number => (text.trim() ? rupeesToPaise(text) : 0);

/** Wages for a grid row, or null while any number is still invalid. */
function rowWages(row: AttendanceEntryRow) {
  const workers = /^\d+$/.test(row.workers.trim()) ? Number(row.workers.trim()) : 0;
  const otWorkers = /^\d+$/.test(row.otWorkers.trim()) ? Number(row.otWorkers.trim()) : 0;
  const otHoursCenti = row.otHours.trim() ? parseHoursCenti(row.otHours) : 0;
  const ratePaise = moneyInput(row.rate);
  const otRatePaise = moneyInput(row.otRate);
  if (![otHoursCenti, ratePaise, otRatePaise].every(Number.isFinite)) return null;
  return labourWages({ workers, ratePaise, otWorkers, otHoursCenti, otRatePaise });
}

let nextAttRowSeq = 1;
const makeAttendanceRow = (defaultSiteId = ''): AttendanceEntryRow => ({
  id: `att-row-${nextAttRowSeq++}`,
  siteId: defaultSiteId,
  contractorId: '',
  activity: '',
  workers: '',
  hours: '8',
  rate: '',
  otWorkers: '',
  otHours: '',
  otRate: '',
  isBillable: false,
});

function TotalsTable({
  label,
  heading,
  rows,
}: {
  label: string;
  heading: string;
  rows: LabourAttendanceTotal[];
}) {
  const total = rows.reduce(
    (acc, row) => ({
      entries: acc.entries + row.entries,
      workerDays: acc.workerDays + row.workerDays,
      hoursCenti: acc.hoursCenti + row.hoursCenti,
    }),
    { entries: 0, workerDays: 0, hoursCenti: 0 },
  );
  return (
    <TableContainer>
      <Table size="small" aria-label={label}>
        <TableHead>
          <TableRow>
            <TableCell>{heading}</TableCell>
            <TableCell align="right">Entries</TableCell>
            <TableCell align="right">Worker-days</TableCell>
            <TableCell align="right">Hours</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell colSpan={4}>
                <Typography variant="body2" color="text.secondary">
                  No attendance recorded yet.
                </Typography>
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>{row.label}</TableCell>
                <TableCell align="right">{row.entries}</TableCell>
                <TableCell align="right">{row.workerDays}</TableCell>
                <TableCell align="right">{formatHoursCenti(row.hoursCenti)}</TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
        {rows.length > 0 && (
          <TableFooter>
            <TableRow>
              <TableCell sx={{ fontWeight: 600 }}>Total</TableCell>
              <TableCell align="right">{total.entries}</TableCell>
              <TableCell align="right">{total.workerDays}</TableCell>
              <TableCell align="right">{formatHoursCenti(total.hoursCenti)}</TableCell>
            </TableRow>
          </TableFooter>
        )}
      </Table>
    </TableContainer>
  );
}

function LabourBillForm({
  companyId,
  project,
  records,
  onClose,
}: {
  companyId: string;
  project: ProjectDetail;
  records: LabourAttendance[];
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const contractorOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string; count: number }>();
    for (const r of records) {
      if (r.billedBillId) continue;
      const existing = map.get(r.contractorId);
      const label = `${r.contractorCode} · ${r.contractorName}`;
      map.set(r.contractorId, {
        id: r.contractorId,
        label,
        count: (existing?.count ?? 0) + 1,
      });
    }
    return [...map.values()];
  }, [records]);

  const [contractorId, setContractorId] = useState(contractorOptions[0]?.id ?? '');
  const billable = useMemo(
    () => billableAttendance(records, contractorId),
    [records, contractorId],
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(() => billable.map((r) => r.id));
  const [rate, setRate] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [billDate, setBillDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [dueDate, setDueDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  function selectContractor(nextId: string) {
    setContractorId(nextId);
    setSelectedIds(billableAttendance(records, nextId).map((r) => r.id));
    setErrors({});
  }

  function toggle(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  const chosen = billable.filter((r) => selectedIds.includes(r.id));
  const ratePaise = rupeesToPaise(rate);
  const totalDays = chosen.reduce((sum, r) => sum + attendanceManDays(r), 0);
  const gross = Number.isFinite(ratePaise) && ratePaise > 0 ? totalDays * ratePaise : 0;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const request = {
      contractorId,
      attendanceIds: selectedIds,
      ratePaise,
      supplierInvoiceNumber: billNumber.trim(),
      invoiceDate: billDate && billDate.isValid() ? billDate.format('YYYY-MM-DD') : '',
      dueDate: dueDate && dueDate.isValid() ? dueDate.format('YYYY-MM-DD') : '',
    };
    const clientErrors = validateLabourBillRequest(request, records);
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      const bill = await createLabourBill(companyId, project.id, request);
      onClose();
      navigate(`/c/${companyId}/bills/${bill.id}`, {
        state: {
          notice: `Draft contractor bill created from ${chosen.length} attendance entries.`,
        },
      });
    } catch (caught) {
      setErrors(
        caught instanceof ApiError
          ? { ...caught.fieldErrors, form: caught.message }
          : { form: UNREACHABLE_MESSAGE },
      );
      setSaving(false);
    }
  }

  const previewLines =
    Number.isFinite(ratePaise) && ratePaise > 0 ? buildLabourBillLines(chosen, ratePaise) : [];
  void previewLines;

  return (
    <Box component="form" onSubmit={handleSubmit} noValidate>
      <DialogTitle>Create bill from attendance</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          {contractorOptions.length === 0 && (
            <Alert severity="info">Record attendance first before raising a contractor bill.</Alert>
          )}
          <TextField
            select
            label="Contractor"
            value={contractorId}
            onChange={(event) => selectContractor(event.target.value)}
            required
            fullWidth
            error={Boolean(errors.contractorId)}
            helperText={errors.contractorId}
          >
            {contractorOptions.map((opt) => (
              <MenuItem key={opt.id} value={opt.id}>
                {`${opt.label} (${opt.count} unbilled)`}
              </MenuItem>
            ))}
          </TextField>
          <TableContainer>
            <Table size="small" aria-label="Billable attendance">
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox" />
                  <TableCell>Date</TableCell>
                  <TableCell>Site</TableCell>
                  <TableCell>Activity</TableCell>
                  <TableCell align="right">Man-days</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {billable.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell padding="checkbox">
                      <Checkbox
                        checked={selectedIds.includes(r.id)}
                        onChange={() => toggle(r.id)}
                        aria-label={`Select ${r.workDate} ${r.activity}`}
                      />
                    </TableCell>
                    <TableCell>{formatIsoDate(r.workDate)}</TableCell>
                    <TableCell>{`${r.siteCode} · ${r.siteName}`}</TableCell>
                    <TableCell>{r.activity}</TableCell>
                    <TableCell align="right">{attendanceManDays(r)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={4} sx={{ fontWeight: 600 }}>
                    Total man-days
                  </TableCell>
                  <TableCell align="right" sx={{ fontWeight: 600 }}>
                    {totalDays}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </TableContainer>
          {errors.attendanceIds && <Alert severity="error">{errors.attendanceIds}</Alert>}
          <TextField
            label="Agreed rate per man-day (₹)"
            value={rate}
            onChange={(event) => setRate(event.target.value)}
            required
            fullWidth
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            error={Boolean(errors.ratePaise)}
            helperText={errors.ratePaise}
          />
          <TextField
            label="Contractor bill number"
            value={billNumber}
            onChange={(event) => setBillNumber(event.target.value)}
            required
            fullWidth
            error={Boolean(errors.supplierInvoiceNumber)}
            helperText={errors.supplierInvoiceNumber}
          />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <DatePicker
              label="Bill date"
              value={billDate}
              onChange={(next) => setBillDate(next)}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  fullWidth: true,
                  required: true,
                  error: Boolean(errors.invoiceDate),
                  helperText: errors.invoiceDate,
                },
              }}
            />
            <DatePicker
              label="Due date"
              value={dueDate}
              onChange={(next) => setDueDate(next)}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  fullWidth: true,
                  required: true,
                  error: Boolean(errors.dueDate),
                  helperText: errors.dueDate,
                },
              }}
            />
          </Stack>
          <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
            <Typography variant="subtitle1">Gross amount</Typography>
            <Typography variant="subtitle1" aria-label="Gross amount">
              {formatPaise(gross)}
            </Typography>
          </Stack>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" variant="contained" disabled={saving || billable.length === 0}>
          Create bill
        </Button>
      </DialogActions>
    </Box>
  );
}

export function AttendanceSection({
  companyId,
  project,
  contractors,
  canRecord,
  canBill = false,
  onRecorded,
}: {
  companyId: string;
  project: ProjectDetail;
  contractors: Party[];
  canRecord: boolean;
  canBill?: boolean;
  onRecorded: () => void;
}) {
  const activeSites = useMemo(
    () => project.sites.filter((site) => site.status !== 'closed'),
    [project.sites],
  );
  const showSite = activeSites.length >= 2;
  const defaultSiteId = activeSites.length === 1 ? activeSites[0]!.id : '';

  const [addedContractors, setAddedContractors] = useState<Party[]>([]);
  const contractorOptions = useMemo(() => {
    const map = new Map<string, Party>();
    for (const c of contractors) map.set(c.id, c);
    for (const c of addedContractors) {
      if (c.active && isLabourParty(c)) map.set(c.id, c);
    }
    return [...map.values()];
  }, [contractors, addedContractors]);

  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [workDate, setWorkDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [rows, setRows] = useState<AttendanceEntryRow[]>(() => [makeAttendanceRow(defaultSiteId)]);
  const [rowErrors, setRowErrors] = useState<Record<number, Record<string, string>>>({});
  const [reviewRows, setReviewRows] = useState<Record<string, boolean>>({});
  const [batchError, setBatchError] = useState<string | null>(null);
  const [savingBatch, setSavingBatch] = useState(false);

  const [billOpen, setBillOpen] = useState(false);
  const [editing, setEditing] = useState<WorkEntryEdit | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const records = useMemo(() => sortLabourAttendance(project.attendance ?? []), [project]);
  const summary = useMemo(() => summarizeLabourAttendance(records), [records]);
  const unconfirmedCount = rows.filter((row) => reviewRows[row.id]).length;
  const entryTotalPaise = rows.reduce((sum, row) => sum + (rowWages(row)?.totalPaise ?? 0), 0);
  /** Register rows grouped by work date (newest first), with each day's wage total. */
  const days = useMemo(() => {
    const map = new Map<string, LabourAttendance[]>();
    for (const r of records) map.set(r.workDate, [...(map.get(r.workDate) ?? []), r]);
    return [...map.entries()].map(([date, list]) => ({
      date,
      list,
      totalPaise: list.reduce((sum, r) => sum + (r.amountPaise ?? 0), 0),
    }));
  }, [records]);

  function updateRow(
    index: number,
    patch: Partial<AttendanceEntryRow>,
    options?: { clearReview?: boolean },
  ) {
    const targetId = rows[index]?.id;
    setRows((current) => current.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
    setRowErrors((current) => {
      if (!current[index]) return current;
      const next = { ...current };
      const updated = { ...next[index] };
      for (const key of Object.keys(patch)) {
        delete updated[key];
        if (key === 'hours') delete updated.hoursCenti;
      }
      if (Object.keys(updated).length === 0) delete next[index];
      else next[index] = updated;
      return next;
    });
    if (options?.clearReview && targetId) {
      setReviewRows((current) => {
        if (!current[targetId]) return current;
        const next = { ...current };
        delete next[targetId];
        return next;
      });
    }
    setBatchError(null);
  }

  /** Picks the person for a row and fills in the work and rates they had last time. */
  function selectPerson(index: number, contractorId: string) {
    const last = records.find((r) => r.contractorId === contractorId);
    const row = rows[index];
    const patch: Partial<AttendanceEntryRow> = { contractorId };
    if (last && row) {
      if (!row.activity.trim()) patch.activity = last.activity;
      if (!row.rate.trim() && last.ratePaise) patch.rate = paiseToInputString(last.ratePaise);
      if (!row.otRate.trim() && last.otRatePaise) {
        patch.otRate = paiseToInputString(last.otRatePaise);
      }
    }
    updateRow(index, patch);
  }

  function handleCopyYesterday() {
    if (records.length === 0) return;
    const targetIso = workDate?.isValid() ? workDate.format('YYYY-MM-DD') : todayInIndia();
    const prior = records.filter((r) => r.workDate < targetIso);
    const sourceDate = prior[0]?.workDate ?? records[0]!.workDate;
    const sourceRows = records.filter((r) => r.workDate === sourceDate);
    if (sourceRows.length === 0) return;

    const copied = sourceRows.map((entry) => ({
      ...makeAttendanceRow(entry.siteId || defaultSiteId),
      contractorId: entry.contractorId,
      activity: entry.activity,
      workers: String(entry.workers),
      hours: formatHoursCenti(entry.hoursCenti),
      rate: entry.ratePaise ? paiseToInputString(entry.ratePaise) : '',
      otWorkers: '',
      otHours: '',
      otRate: entry.otRatePaise ? paiseToInputString(entry.otRatePaise) : '',
      isBillable: Boolean(entry.isBillable),
    }));
    const nextReview: Record<string, boolean> = {};
    for (const row of copied) {
      nextReview[row.id] = true;
    }
    setRows(copied);
    setReviewRows(nextReview);
    setRowErrors({});
    setBatchError(null);
    setNotice(
      `Copied ${copied.length} attendance ${copied.length === 1 ? 'row' : 'rows'} from ${formatIsoDate(sourceDate)} — review workers & hours before saving.`,
    );
  }

  function confirmAllCopied() {
    setReviewRows({});
    setBatchError(null);
  }

  function confirmOneRow(rowId: string) {
    setReviewRows((current) => {
      const next = { ...current };
      delete next[rowId];
      return next;
    });
    setBatchError(null);
  }

  function handlePasteMatrix(matrix: string[][], startRowIndex: number) {
    setRows((current) => {
      const next = [...current];
      matrix.forEach((cells, offset) => {
        const idx = startRowIndex + offset;
        while (next.length <= idx) next.push(makeAttendanceRow(defaultSiteId));
        const target = { ...next[idx]! };
        if (cells.length >= 4) {
          const contractorHint = cells[0]!.toLowerCase();
          const match = contractorOptions.find(
            (c) =>
              c.name.toLowerCase().includes(contractorHint) ||
              c.code.toLowerCase() === contractorHint,
          );
          if (match) target.contractorId = match.id;
          target.activity = cells[1]!;
          target.workers = cells[2]!;
          target.hours = cells[3]!;
        } else if (cells.length === 3) {
          target.activity = cells[0]!;
          target.workers = cells[1]!;
          target.hours = cells[2]!;
        } else if (cells.length === 2) {
          target.activity = cells[0]!;
          target.workers = cells[1]!;
        }
        next[idx] = target;
      });
      return next;
    });
    setRowErrors({});
    setBatchError(null);
  }

  async function saveAttendanceBatch() {
    const iso = workDate && workDate.isValid() ? workDate.format('YYYY-MM-DD') : '';
    if (!iso) {
      setBatchError('Choose a valid work date before saving.');
      return;
    }
    if (unconfirmedCount > 0) {
      setBatchError(
        `Review and confirm ${unconfirmedCount} copied ${unconfirmedCount === 1 ? 'row' : 'rows'} marked "Needs review" before saving.`,
      );
      return;
    }

    const nextErrors: Record<number, Record<string, string>> = {};
    const prepared: Array<{
      siteId: string;
      contractorId: string;
      workDate: string;
      activity: string;
      workers: number;
      hoursCenti: number;
      notes: string;
      isBillable: boolean;
      ratePaise: number;
      otWorkers: number;
      otHoursCenti: number;
      otRatePaise: number;
    }> = [];

    rows.forEach((row, index) => {
      const fieldErrors: Record<string, string> = {};
      const resolvedSiteId = row.siteId || defaultSiteId;
      if (showSite && !resolvedSiteId) fieldErrors.siteId = 'Choose site';
      if (!row.contractorId) fieldErrors.contractorId = 'Choose contractor';
      if (!row.activity.trim()) fieldErrors.activity = 'Enter activity';
      const workerCount = /^\d+$/.test(row.workers.trim())
        ? Number(row.workers.trim())
        : Number.NaN;
      if (!Number.isInteger(workerCount) || workerCount < 1) {
        fieldErrors.workers = 'Workers >= 1';
      }
      const hoursCenti = parseHoursCenti(row.hours);
      if (!Number.isFinite(hoursCenti) || hoursCenti <= 0) {
        fieldErrors.hours = 'Hours > 0';
      }
      const ratePaise = moneyInput(row.rate);
      if (!Number.isFinite(ratePaise) || ratePaise < 0) fieldErrors.rate = 'Invalid rate';
      const otWorkers = row.otWorkers.trim()
        ? /^\d+$/.test(row.otWorkers.trim())
          ? Number(row.otWorkers.trim())
          : Number.NaN
        : 0;
      if (!Number.isInteger(otWorkers)) fieldErrors.otWorkers = 'Whole number';
      else if (otWorkers > workerCount) fieldErrors.otWorkers = 'More than workers';
      const otHoursCenti = row.otHours.trim() ? parseHoursCenti(row.otHours) : 0;
      if (!Number.isFinite(otHoursCenti) || otHoursCenti > 2400)
        fieldErrors.otHours = 'Invalid hours';
      else if (otWorkers > 0 && otHoursCenti === 0) fieldErrors.otHours = 'Enter OT hours';
      const otRatePaise = moneyInput(row.otRate);
      if (!Number.isFinite(otRatePaise) || otRatePaise < 0) fieldErrors.otRate = 'Invalid rate';
      if (Object.keys(fieldErrors).length > 0) {
        nextErrors[index] = fieldErrors;
      } else {
        prepared.push({
          siteId: resolvedSiteId,
          contractorId: row.contractorId,
          workDate: iso,
          activity: row.activity.trim(),
          workers: workerCount,
          hoursCenti,
          notes: '',
          isBillable: row.isBillable,
          ratePaise,
          otWorkers: otWorkers > 0 ? otWorkers : 0,
          otHoursCenti: otWorkers > 0 ? otHoursCenti : 0,
          otRatePaise,
        });
      }
    });

    if (Object.keys(nextErrors).length > 0) {
      const count = Object.keys(nextErrors).length;
      setRowErrors(nextErrors);
      setBatchError(
        `Please fix the highlighted ${count === 1 ? 'row' : `${count} rows`} — nothing was saved yet.`,
      );
      return;
    }

    setSavingBatch(true);
    setBatchError(null);
    setRowErrors({});
    try {
      for (const payload of prepared) {
        await recordProjectAttendance(companyId, project.id, payload);
      }
      setRows([makeAttendanceRow(defaultSiteId)]);
      setReviewRows({});
      setNotice(
        `Recorded ${prepared.length} attendance ${prepared.length === 1 ? 'entry' : 'entries'}.`,
      );
      onRecorded();
    } catch (caught) {
      setBatchError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setSavingBatch(false);
    }
  }

  function editAttendance(record: LabourAttendance) {
    const people = contractorOptions.some((c) => c.id === record.contractorId)
      ? contractorOptions
      : [
          ...contractorOptions,
          { id: record.contractorId, code: record.contractorCode, name: record.contractorName },
        ];
    setEditing({
      title: 'Edit attendance',
      path: 'attendance',
      id: record.id,
      fields: [
        { key: 'workDate', label: 'Work date', value: record.workDate, type: 'date' },
        {
          key: 'siteId',
          label: 'Site',
          value: record.siteId,
          options: project.sites.map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` })),
        },
        {
          key: 'contractorId',
          label: 'Labour / contractor',
          value: record.contractorId,
          options: people.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })),
        },
        { key: 'activity', label: 'Work', value: record.activity },
        { key: 'workers', label: 'Workers', value: String(record.workers) },
        { key: 'hours', label: 'Hours', value: formatHoursCenti(record.hoursCenti) },
        { key: 'rate', label: 'Rate per day', value: paiseToInputString(record.ratePaise ?? 0) },
        { key: 'otWorkers', label: 'OT people', value: String(record.otWorkers ?? 0) },
        { key: 'otHours', label: 'OT hours', value: formatHoursCenti(record.otHoursCenti ?? 0) },
        {
          key: 'otRate',
          label: 'OT rate per hour',
          value: paiseToInputString(record.otRatePaise ?? 0),
        },
      ],
      toInput: (v) => ({
        siteId: v.siteId,
        contractorId: v.contractorId,
        workDate: v.workDate,
        activity: v.activity?.trim(),
        workers: Number(v.workers),
        hoursCenti: parseHoursCenti(v.hours ?? ''),
        ratePaise: moneyInput(v.rate ?? ''),
        otWorkers: Number(v.otWorkers || 0),
        otHoursCenti: Number(v.otHours || 0) === 0 ? 0 : parseHoursCenti(v.otHours ?? ''),
        otRatePaise: moneyInput(v.otRate ?? ''),
        isBillable: Boolean(record.isBillable),
      }),
    });
  }

  async function toggleBillable(record: LabourAttendance) {
    setToggling(record.id);
    try {
      const next = !record.isBillable;
      await toggleProjectAttendanceBillable(companyId, project.id, record.id, next);
      setNotice(`Marked labour activity as ${next ? 'Billable' : 'Non-billable'}.`);
      onRecorded();
    } catch (caught) {
      setNotice(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setToggling(null);
    }
  }

  const columns: QuickEntryColumn<AttendanceEntryRow>[] = [
    ...(showSite
      ? [
          {
            key: 'siteId',
            label: 'Site',
            minWidth: 150,
            required: true,
            renderCell: (row, rowIndex, ctx) => (
              <TextField
                select
                size="small"
                fullWidth
                value={row.siteId}
                disabled={savingBatch}
                onChange={(event) => updateRow(rowIndex, { siteId: event.target.value })}
                error={Boolean(ctx.fieldErrors.siteId)}
                helperText={ctx.fieldErrors.siteId}
                slotProps={{
                  select: { SelectDisplayProps: { 'aria-label': `Site row ${rowIndex + 1}` } },
                }}
              >
                {activeSites.map((site) => (
                  <MenuItem key={site.id} value={site.id}>
                    {`${site.code} · ${site.name}`}
                  </MenuItem>
                ))}
              </TextField>
            ),
          } satisfies QuickEntryColumn<AttendanceEntryRow>,
        ]
      : []),
    {
      key: 'contractorId',
      label: 'Labour / contractor',
      minWidth: 190,
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          select
          size="small"
          fullWidth
          value={row.contractorId}
          disabled={savingBatch}
          onChange={(event) => selectPerson(rowIndex, event.target.value)}
          error={Boolean(ctx.fieldErrors.contractorId)}
          helperText={ctx.fieldErrors.contractorId}
          slotProps={{
            select: { SelectDisplayProps: { 'aria-label': `Contractor row ${rowIndex + 1}` } },
          }}
        >
          {contractorOptions.map((party) => (
            <MenuItem key={party.id} value={party.id}>
              {`${party.code} · ${party.name}`}
            </MenuItem>
          ))}
        </TextField>
      ),
    },
    {
      key: 'activity',
      label: 'Work',
      minWidth: 150,
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          placeholder="Mason / Shuttering"
          value={row.activity}
          disabled={savingBatch}
          onChange={(event) => updateRow(rowIndex, { activity: event.target.value })}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.activity)}
          helperText={ctx.fieldErrors.activity}
          slotProps={{ htmlInput: { 'aria-label': `Activity row ${rowIndex + 1}` } }}
        />
      ),
    },
    {
      key: 'workers',
      label: 'Workers',
      width: 110,
      align: 'right',
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          value={row.workers}
          disabled={savingBatch}
          onChange={(event) =>
            updateRow(rowIndex, { workers: event.target.value }, { clearReview: true })
          }
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.workers)}
          helperText={ctx.fieldErrors.workers}
          slotProps={{
            htmlInput: {
              inputMode: 'numeric',
              'aria-label': `Workers row ${rowIndex + 1}`,
            },
          }}
        />
      ),
    },
    {
      key: 'hours',
      label: 'Hours',
      width: 110,
      align: 'right',
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          value={row.hours}
          disabled={savingBatch}
          onChange={(event) =>
            updateRow(rowIndex, { hours: event.target.value }, { clearReview: true })
          }
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.hours)}
          helperText={ctx.fieldErrors.hours}
          slotProps={{
            htmlInput: {
              inputMode: 'decimal',
              'aria-label': `Hours row ${rowIndex + 1}`,
            },
          }}
        />
      ),
    },
    {
      key: 'rate',
      label: 'Rate/day ₹',
      width: 110,
      align: 'right',
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          value={row.rate}
          disabled={savingBatch}
          onChange={(event) => updateRow(rowIndex, { rate: event.target.value })}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.rate)}
          helperText={ctx.fieldErrors.rate}
          slotProps={{
            htmlInput: { inputMode: 'decimal', 'aria-label': `Rate per day row ${rowIndex + 1}` },
          }}
        />
      ),
    },
    {
      key: 'otWorkers',
      label: 'OT people',
      width: 95,
      align: 'right',
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          value={row.otWorkers}
          disabled={savingBatch}
          onChange={(event) => updateRow(rowIndex, { otWorkers: event.target.value })}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.otWorkers)}
          helperText={ctx.fieldErrors.otWorkers}
          slotProps={{
            htmlInput: { inputMode: 'numeric', 'aria-label': `OT people row ${rowIndex + 1}` },
          }}
        />
      ),
    },
    {
      key: 'otHours',
      label: 'OT hrs',
      width: 90,
      align: 'right',
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          value={row.otHours}
          disabled={savingBatch}
          onChange={(event) => updateRow(rowIndex, { otHours: event.target.value })}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.otHours)}
          helperText={ctx.fieldErrors.otHours}
          slotProps={{
            htmlInput: { inputMode: 'decimal', 'aria-label': `OT hours row ${rowIndex + 1}` },
          }}
        />
      ),
    },
    {
      key: 'otRate',
      label: 'OT ₹/hr',
      width: 100,
      align: 'right',
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          value={row.otRate}
          disabled={savingBatch}
          onChange={(event) => updateRow(rowIndex, { otRate: event.target.value })}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.otRate)}
          helperText={ctx.fieldErrors.otRate}
          slotProps={{
            htmlInput: {
              inputMode: 'decimal',
              'aria-label': `OT rate per hour row ${rowIndex + 1}`,
            },
          }}
        />
      ),
    },
    {
      key: 'total',
      label: 'Total ₹',
      width: 110,
      align: 'right',
      renderCell: (row) => {
        const wages = rowWages(row);
        return (
          <Typography variant="body2" sx={{ fontWeight: 600, textAlign: 'right' }}>
            {wages ? formatPaise(wages.totalPaise) : '—'}
          </Typography>
        );
      },
    },
    {
      key: 'isBillable',
      label: 'Billable',
      width: 85,
      renderCell: (row, rowIndex) => (
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <Checkbox
            size="small"
            checked={row.isBillable}
            disabled={savingBatch}
            onChange={(event) => updateRow(rowIndex, { isBillable: event.target.checked })}
            slotProps={{ input: { 'aria-label': `Billable row ${rowIndex + 1}` } }}
          />
          {reviewRows[row.id] && (
            <Button
              type="button"
              size="small"
              color="warning"
              onClick={() => confirmOneRow(row.id)}
              aria-label={`Confirm row ${rowIndex + 1}`}
            >
              Confirm
            </Button>
          )}
        </Stack>
      ),
    },
  ];

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-label="Labour attendance"
      sx={{ overflow: 'hidden' }}
    >
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        sx={{
          px: { xs: 2, sm: 3 },
          pt: 2.5,
          pb: 1.5,
          justifyContent: 'space-between',
          alignItems: { sm: 'center' },
        }}
      >
        <Typography variant="h6" component="h2" id="attendance-heading">
          Daily work book · Labour
        </Typography>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          {canBill && (
            <Button
              variant="outlined"
              size="small"
              startIcon={<ReceiptLongIcon />}
              onClick={() => setBillOpen(true)}
            >
              Create bill from attendance
            </Button>
          )}
        </Stack>
      </Stack>

      {canRecord && project.status !== 'closed' && (
        <Box sx={{ px: { xs: 2, sm: 3 }, pb: 2.5 }}>
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Stack spacing={2}>
              <Stack
                direction={{ xs: 'column', md: 'row' }}
                spacing={1.5}
                sx={{ justifyContent: 'space-between', alignItems: { md: 'center' } }}
              >
                <DatePicker
                  label="Work date"
                  value={workDate}
                  onChange={(next) => setWorkDate(next)}
                  format="DD/MM/YYYY"
                  slotProps={{ textField: { size: 'small', required: true } }}
                />
                <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                  <Button
                    type="button"
                    size="small"
                    variant="outlined"
                    startIcon={<ContentCopyIcon />}
                    disabled={savingBatch || records.length === 0}
                    onClick={handleCopyYesterday}
                  >
                    Copy Yesterday
                  </Button>
                  <Button
                    type="button"
                    size="small"
                    variant="outlined"
                    startIcon={<AddIcon />}
                    disabled={savingBatch}
                    onClick={() => setQuickAddOpen(true)}
                  >
                    + New labour / contractor
                  </Button>
                  {unconfirmedCount > 0 && (
                    <Button
                      type="button"
                      size="small"
                      variant="outlined"
                      color="warning"
                      startIcon={<CheckIcon />}
                      disabled={savingBatch}
                      onClick={confirmAllCopied}
                    >
                      Confirm all counts
                    </Button>
                  )}
                </Stack>
              </Stack>

              {unconfirmedCount > 0 && (
                <Alert severity="warning">
                  {unconfirmedCount} copied {unconfirmedCount === 1 ? 'row needs' : 'rows need'}{' '}
                  worker and hour review — edit a count or click Confirm before saving.
                </Alert>
              )}

              <QuickEntryGrid
                ariaLabel="Quick attendance entry"
                columns={columns}
                rows={rows}
                errors={rowErrors}
                reviewRows={reviewRows}
                batchError={batchError}
                disabled={savingBatch}
                addLabel="Add attendance row"
                pasteHint="Press Enter on the last row to add another, or paste from Excel / Sheets."
                onPasteMatrix={handlePasteMatrix}
                onAddRow={() => setRows((curr) => [...curr, makeAttendanceRow(defaultSiteId)])}
                onRemoveRow={(idx) => {
                  const target = rows[idx];
                  setRows((curr) => curr.filter((_, i) => i !== idx));
                  if (target) confirmOneRow(target.id);
                  setRowErrors({});
                }}
              />

              <Stack
                direction="row"
                spacing={2}
                sx={{ justifyContent: 'flex-end', alignItems: 'center' }}
              >
                <Typography variant="subtitle1" aria-label="Entry total">
                  {`Total for this entry: ${formatPaise(entryTotalPaise)}`}
                </Typography>
                <Button
                  type="button"
                  variant="contained"
                  disabled={savingBatch}
                  onClick={() => void saveAttendanceBatch()}
                >
                  Save attendance
                </Button>
              </Stack>
            </Stack>
          </Paper>
        </Box>
      )}

      <Grid container spacing={3} sx={{ px: { xs: 2, sm: 3 }, pb: 2 }}>
        <Grid size={{ xs: 12, md: 6 }}>
          <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
            Totals by contractor
          </Typography>
          <TotalsTable
            label="Attendance by contractor"
            heading="Contractor"
            rows={summary.byContractor}
          />
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
            Totals by site
          </Typography>
          <TotalsTable label="Attendance by site" heading="Site" rows={summary.bySite} />
        </Grid>
      </Grid>

      <Box sx={{ px: { xs: 2, sm: 3 }, pb: 3 }}>
        <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
          Daily register
        </Typography>
        <TableContainer>
          <Table size="small" aria-label="Attendance register">
            <TableHead>
              <TableRow>
                <TableCell>Date</TableCell>
                <TableCell>Site</TableCell>
                <TableCell>Contractor</TableCell>
                <TableCell>Activity</TableCell>
                <TableCell align="right">Workers</TableCell>
                <TableCell align="right">Hours</TableCell>
                <TableCell align="right">Rate</TableCell>
                <TableCell>OT</TableCell>
                <TableCell align="right">Amount</TableCell>
                <TableCell>Billability</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {records.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={12}>
                    <Typography variant="body2" color="text.secondary">
                      No attendance recorded yet.
                    </Typography>
                  </TableCell>
                </TableRow>
              ) : (
                days.map((day) => (
                  <Fragment key={day.date}>
                    {day.list.map((record) => (
                      <TableRow key={record.id}>
                        <TableCell>{formatIsoDate(record.workDate)}</TableCell>
                        <TableCell>{`${record.siteCode} · ${record.siteName}`}</TableCell>
                        <TableCell>{`${record.contractorCode} · ${record.contractorName}`}</TableCell>
                        <TableCell>{record.activity}</TableCell>
                        <TableCell align="right">{record.workers}</TableCell>
                        <TableCell align="right">{formatHoursCenti(record.hoursCenti)}</TableCell>
                        <TableCell align="right">
                          {record.ratePaise ? formatPaise(record.ratePaise) : '—'}
                        </TableCell>
                        <TableCell>
                          {record.otWorkers
                            ? `${record.otWorkers} × ${formatHoursCenti(record.otHoursCenti ?? 0)} hrs @ ${formatPaise(record.otRatePaise ?? 0)}`
                            : '—'}
                        </TableCell>
                        <TableCell align="right">
                          {record.amountPaise ? formatPaise(record.amountPaise) : '—'}
                        </TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            color={record.isBillable ? 'success' : 'default'}
                            variant={record.isBillable ? 'filled' : 'outlined'}
                            label={record.isBillable ? 'Billable' : 'Non-billable'}
                          />
                        </TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            label={record.billedBillId ? 'Billed' : 'Not billed'}
                          />
                        </TableCell>
                        <TableCell align="right">
                          <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end' }}>
                            {canRecord && project.status !== 'closed' && (
                              <Button
                                size="small"
                                onClick={() => editAttendance(record)}
                                aria-label={`Edit attendance ${formatIsoDate(record.workDate)} ${record.activity}`}
                              >
                                Edit
                              </Button>
                            )}
                            {canRecord && (
                              <Button
                                size="small"
                                disabled={toggling !== null}
                                onClick={() => void toggleBillable(record)}
                                aria-label={`${record.isBillable ? 'Mark non-billable' : 'Mark billable'} attendance ${formatIsoDate(record.workDate)} ${record.activity}`}
                              >
                                {record.isBillable ? 'Mark non-billable' : 'Mark billable'}
                              </Button>
                            )}
                          </Stack>
                        </TableCell>
                      </TableRow>
                    ))}
                    <TableRow sx={{ bgcolor: 'action.hover' }}>
                      <TableCell colSpan={9} sx={{ fontWeight: 600 }}>
                        {`Day total · ${formatIsoDate(day.date as LabourAttendance['workDate'])}`}
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600 }}>
                        {formatPaise(day.totalPaise)}
                      </TableCell>
                      <TableCell colSpan={2} />
                    </TableRow>
                  </Fragment>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Box>

      <QuickAddContactDialog
        open={quickAddOpen}
        companyId={companyId}
        defaultType="labour_contractor"
        onClose={() => setQuickAddOpen(false)}
        onCreated={(party) => {
          setQuickAddOpen(false);
          setAddedContractors((prev) => [...prev, party]);
          if (isLabourParty(party)) {
            setRows((current) => {
              const targetIdx = current.findIndex((r) => !r.contractorId);
              if (targetIdx === -1) return current;
              return current.map((r, i) =>
                i === targetIdx ? { ...r, contractorId: party.id } : r,
              );
            });
          }
          setNotice(`Contractor ${party.name} added.`);
        }}
      />

      {editing && (
        <WorkEntryEditDialog
          companyId={companyId}
          projectId={project.id}
          entry={editing}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            setNotice(message);
            onRecorded();
          }}
        />
      )}

      <Dialog open={billOpen} onClose={() => setBillOpen(false)} fullWidth maxWidth="md">
        {billOpen && (
          <LabourBillForm
            companyId={companyId}
            project={project}
            records={records}
            onClose={() => setBillOpen(false)}
          />
        )}
      </Dialog>

      <Snackbar
        open={notice !== null}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Paper>
  );
}
