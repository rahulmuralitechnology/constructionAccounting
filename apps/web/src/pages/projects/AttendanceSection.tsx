import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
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
import EditIcon from '@mui/icons-material/Edit';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Tooltip from '@mui/material/Tooltip';
import IconButton from '@mui/material/IconButton';
import DialogContentText from '@mui/material/DialogContentText';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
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
import AttachFileIcon from '@mui/icons-material/AttachFile';
import CheckIcon from '@mui/icons-material/Check';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import { Link as RouterLink, useNavigate } from 'react-router';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  attendanceEntryBillTotalPaise,
  attendanceManDays,
  attendanceOtAmountPaise,
  billableAttendance,
  buildLabourBillLines,
  DOCUMENT_EXTENSIONS,
  formatFileSize,
  formatHoursCenti,
  formatIsoDate,
  formatPaise,
  isAttendanceParty,
  parseHoursCenti,
  partyTypeLabel,
  resolveDocumentMimeType,
  rupeesToPaise,
  sortLabourAttendance,
  summarizeLabourAttendance,
  todayInIndia,
  validateDocumentUpload,
  validateLabourBillRequest,
  type AttendanceBillPricingMode,
  type Bill,
  type LabourAttendance,
  type LabourAttendanceTotal,
  type Ledger,
  type Party,
  type ProjectDetail,
} from '@ledgerworks/domain';
import { QuickEntryGrid, type QuickEntryColumn } from '@ledgerworks/ui';
import {
  ApiError,
  createLabourBill,
  recordProjectAttendance,
  recordProjectAttendanceWithBills,
  toggleProjectAttendanceBillable,
  uploadBillAttachment,
  deleteProjectAttendance,
  updateProjectAttendance,
} from '../../api';
import { QuickAddContactDialog } from '../../components/QuickAddDialogs';
import { CameraCaptureDialog } from '../attachments/CameraCaptureDialog';
import { readBase64 } from '../attachments/file-utils';

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

interface AttendanceEntryRow {
  id: string;
  siteId: string;
  contractorId: string;
  activity: string;
  workers: string;
  hours: string;
  isBillable: boolean;
  pricingMode: AttendanceBillPricingMode;
  rate: string;
  otRate: string;
  billNumber: string;
}

let nextAttRowSeq = 1;
const makeAttendanceRow = (defaultSiteId = ''): AttendanceEntryRow => ({
  id: `att-row-${nextAttRowSeq++}`,
  siteId: defaultSiteId,
  contractorId: '',
  activity: '',
  workers: '',
  hours: '',
  isBillable: false,
  pricingMode: 'per_day',
  rate: '',
  otRate: '',
  billNumber: '',
});

const formatPaiseInput = (paiseVal: number): string =>
  (paiseVal / 100).toFixed(2).replace(/\.?0+$/, '');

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
            <TableCell align="right">Total OT hours</TableCell>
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
  expenseLedgers = [],
  onClose,
}: {
  companyId: string;
  project: ProjectDetail;
  records: LabourAttendance[];
  expenseLedgers?: Ledger[];
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const contractorOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string; count: number }>();
    for (const r of records) {
      if (r.billedBillId) continue;
      const existing = map.get(r.contractorId);
      const label = r.contractorName;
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
  const [otRate, setOtRate] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [billDate, setBillDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [dueDate, setDueDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [ledgerId, setLedgerId] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  function selectContractor(nextId: string) {
    setContractorId(nextId);
    setSelectedIds(billableAttendance(records, nextId).map((r) => r.id));
    setErrors({});
  }

  function addFiles(nextFiles: File[]) {
    setFileError(null);
    const accepted: File[] = [];
    for (const file of nextFiles) {
      const errs = validateDocumentUpload({
        category: 'invoice',
        fileName: file.name,
        sizeBytes: file.size,
      });
      if (errs.file) setFileError(`${file.name}: ${errs.file}`);
      else accepted.push(file);
    }
    if (accepted.length > 0) setFiles((prev) => [...prev, ...accepted]);
  }

  function toggle(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  const chosen = billable.filter((r) => selectedIds.includes(r.id));
  const ratePaise = rupeesToPaise(rate);
  const otRatePaise = otRate.trim() === '' ? 0 : rupeesToPaise(otRate);
  const totalDays = chosen.reduce((sum, r) => sum + attendanceManDays(r), 0);
  const totalOtHoursCenti = chosen.reduce((sum, r) => sum + r.hoursCenti, 0);
  const baseGross = Number.isFinite(ratePaise) && ratePaise > 0 ? totalDays * ratePaise : 0;
  const otGross = attendanceOtAmountPaise(totalOtHoursCenti, otRatePaise);
  const gross = baseGross + otGross;

  async function handleSubmit(event: FormEvent<HTMLFormElement>, autoPost = false) {
    event.preventDefault();
    const request = {
      contractorId,
      attendanceIds: selectedIds,
      ratePaise,
      otRatePaise,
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
      const bill = await createLabourBill(companyId, project.id, {
        ...request,
        ...(ledgerId ? { ledgerId } : {}),
        autoPost,
      });
      if (files.length > 0) {
        for (const file of files) {
          try {
            await uploadBillAttachment(companyId, bill.id, {
              category: 'invoice',
              fileName: file.name,
              contentType:
                file.type ||
                resolveDocumentMimeType({ fileName: file.name, contentType: file.type }) ||
                'application/octet-stream',
              dataBase64: await readBase64(file),
            });
          } catch {
            // Non-blocking: user lands on bill page and can retry attachment upload there.
          }
        }
      }
      onClose();
      navigate(`/c/${companyId}/bills/${bill.id}`, {
        state: {
          notice: autoPost
            ? `Contractor bill posted from ${chosen.length} attendance entries.`
            : `Draft contractor bill created from ${chosen.length} attendance entries.`,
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
    Number.isFinite(ratePaise) && ratePaise > 0
      ? buildLabourBillLines(chosen, ratePaise, Number.isFinite(otRatePaise) ? otRatePaise : 0)
      : [];
  void previewLines;

  return (
    <Box component="form" onSubmit={handleSubmit} noValidate>
      <DialogTitle>Create bill from attendance</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          {contractorOptions.length === 0 && (
            <Alert severity="info">No unbilled attendance entries found for this project.</Alert>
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
                  <TableCell align="right">Total OT hours</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {billable.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell padding="checkbox">
                      <Checkbox
                        checked={selectedIds.includes(r.id)}
                        onChange={() => toggle(r.id)}
                        slotProps={{
                          input: { 'aria-label': `Select ${r.workDate} ${r.activity}` },
                        }}
                      />
                    </TableCell>
                    <TableCell>{formatIsoDate(r.workDate)}</TableCell>
                    <TableCell>{`${r.siteCode} · ${r.siteName}`}</TableCell>
                    <TableCell>{r.activity}</TableCell>
                    <TableCell align="right">{attendanceManDays(r)}</TableCell>
                    <TableCell align="right">{formatHoursCenti(r.hoursCenti)}</TableCell>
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
                  <TableCell align="right" sx={{ fontWeight: 600 }}>
                    {formatHoursCenti(totalOtHoursCenti)}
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
            label="OT rate per hour (₹)"
            value={otRate}
            onChange={(event) => setOtRate(event.target.value)}
            fullWidth
            placeholder="0.00"
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            error={Boolean(errors.otRatePaise)}
            helperText={errors.otRatePaise}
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
          <TextField
            select
            label="Expense account"
            value={ledgerId}
            onChange={(event) => setLedgerId(event.target.value)}
            fullWidth
          >
            <MenuItem value="">Auto (create default account if needed)</MenuItem>
            {expenseLedgers.map((ledger) => (
              <MenuItem key={ledger.id} value={ledger.id}>
                {ledger.name}
              </MenuItem>
            ))}
          </TextField>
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
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ flexWrap: 'wrap', alignItems: 'center' }}
          >
            <Button
              component="label"
              variant="outlined"
              size="small"
              startIcon={<AttachFileIcon />}
              disabled={saving}
            >
              Attach bill (PDF / image)
              <input
                type="file"
                hidden
                multiple
                accept={DOCUMENT_EXTENSIONS.map((ext) => `.${ext}`).join(',')}
                onChange={(event) => {
                  const list = event.target.files ? [...event.target.files] : [];
                  event.target.value = '';
                  if (list.length > 0) addFiles(list);
                }}
              />
            </Button>
            <Button
              type="button"
              variant="outlined"
              size="small"
              startIcon={<PhotoCameraIcon />}
              disabled={saving}
              onClick={() => setCameraOpen(true)}
            >
              Take photo
            </Button>
            {files.map((file, idx) => (
              <Chip
                key={`${file.name}-${file.size}-${idx}`}
                size="small"
                label={`${file.name} (${formatFileSize(file.size)})`}
                onDelete={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
              />
            ))}
          </Stack>
          {fileError && <Alert severity="error">{fileError}</Alert>}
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
        <Button type="submit" variant="outlined" disabled={saving || billable.length === 0}>
          Create bill
        </Button>
        <Button
          type="button"
          variant="contained"
          disabled={saving || billable.length === 0}
          onClick={(event) =>
            void handleSubmit(event as unknown as FormEvent<HTMLFormElement>, true)
          }
        >
          Create &amp; post bill
        </Button>
      </DialogActions>
      <CameraCaptureDialog
        open={cameraOpen}
        title="Capture bill photo"
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => addFiles([file])}
      />
    </Box>
  );
}

export function AttendanceSection({
  companyId,
  project,
  contractors,
  expenseLedgers = [],
  canRecord,
  canBill = false,
  onRecorded,
}: {
  companyId: string;
  project: ProjectDetail;
  contractors: Party[];
  expenseLedgers?: Ledger[];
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
      if (c.active && isAttendanceParty(c)) map.set(c.id, c);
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

  const [createBillNow, setCreateBillNow] = useState(false);
  const [postBillsImmediately, setPostBillsImmediately] = useState(true);
  const [billDate, setBillDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [dueDate, setDueDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [defaultBillNumber, setDefaultBillNumber] = useState('');
  const [selectedLedgerId, setSelectedLedgerId] = useState('');
  const [billFiles, setBillFiles] = useState<File[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [createdBills, setCreatedBills] = useState<Bill[]>([]);

  const [billOpen, setBillOpen] = useState(false);
  const [toggling, setToggling] = useState<string | null>(null);
  const [editingRecord, setEditingRecord] = useState<LabourAttendance | null>(null);
  const [editDate, setEditDate] = useState<Dayjs | null>(null);
  const [editSiteId, setEditSiteId] = useState('');
  const [editContractorId, setEditContractorId] = useState('');
  const [editActivity, setEditActivity] = useState('');
  const [editWorkers, setEditWorkers] = useState('');
  const [editHours, setEditHours] = useState('');
  const [editOtRate, setEditOtRate] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editBillable, setEditBillable] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingRecord, setDeletingRecord] = useState<LabourAttendance | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  function openEditDialog(record: LabourAttendance) {
    setEditingRecord(record);
    setEditDate(dayjs(record.workDate));
    setEditSiteId(record.siteId);
    setEditContractorId(record.contractorId);
    setEditActivity(record.activity);
    setEditWorkers(String(record.workers));
    setEditHours(record.hoursCenti > 0 ? String(record.hoursCenti / 100) : '');
    setEditOtRate((record.otRatePaise ?? 0) > 0 ? String((record.otRatePaise ?? 0) / 100) : '');
    setEditNotes(record.notes);
    setEditBillable(Boolean(record.isBillable));
    setEditError(null);
  }

  async function handleSaveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingRecord) return;
    const workDate = editDate && editDate.isValid() ? editDate.format('YYYY-MM-DD') : '';
    const workers = Number(editWorkers);
    const hoursParsed = editHours.trim() ? Math.round(Number(editHours) * 100) : 0;
    const otRateParsed = editOtRate.trim() ? rupeesToPaise(editOtRate) : 0;
    if (
      !workDate ||
      !editContractorId ||
      !editActivity.trim() ||
      !Number.isInteger(workers) ||
      workers <= 0
    ) {
      setEditError('Enter a valid date, contractor/labour, activity, and positive worker count.');
      return;
    }
    if (
      !Number.isSafeInteger(hoursParsed) ||
      hoursParsed < 0 ||
      !Number.isSafeInteger(otRateParsed) ||
      otRateParsed < 0
    ) {
      setEditError('Enter valid non-negative OT hours and OT rate.');
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      await updateProjectAttendance(companyId, project.id, editingRecord.id, {
        siteId: editSiteId || defaultSiteId,
        contractorId: editContractorId,
        workDate,
        activity: editActivity.trim(),
        workers,
        hoursCenti: hoursParsed,
        otRatePaise: otRateParsed,
        notes: editNotes.trim(),
        isBillable: editBillable,
      });
      setEditingRecord(null);
      setNotice('Attendance updated.');
      onRecorded();
    } catch (caught) {
      setEditError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingRecord) return;
    setDeletingBusy(true);
    try {
      await deleteProjectAttendance(companyId, project.id, deletingRecord.id);
      setDeletingRecord(null);
      setNotice('Attendance deleted.');
      onRecorded();
    } catch (caught) {
      setNotice(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
      setDeletingRecord(null);
    } finally {
      setDeletingBusy(false);
    }
  }
  const [notice, setNotice] = useState<string | null>(null);

  const records = useMemo(() => sortLabourAttendance(project.attendance ?? []), [project]);
  const summary = useMemo(() => summarizeLabourAttendance(records), [records]);
  const unconfirmedCount = rows.filter((row) => reviewRows[row.id]).length;
  const hasAnyRate =
    canBill && rows.some((row) => row.rate.trim() !== '' || row.otRate.trim() !== '');
  const billingActive = canBill && (createBillNow || hasAnyRate);

  const totalBillPaise = useMemo(() => {
    if (!billingActive) return 0;
    let sum = 0;
    for (const row of rows) {
      const rawRate = rupeesToPaise(row.rate);
      const ratePaise = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 0;
      const rawOtRate = rupeesToPaise(row.otRate);
      const otRatePaise = Number.isFinite(rawOtRate) && rawOtRate > 0 ? rawOtRate : 0;
      const workers = /^\d+$/.test(row.workers.trim()) ? Number(row.workers.trim()) : 0;
      const rawHours = row.hours.trim() === '' ? 0 : parseHoursCenti(row.hours);
      const hoursCenti = Number.isFinite(rawHours) && rawHours > 0 ? rawHours : 0;
      sum += attendanceEntryBillTotalPaise({
        workers,
        hoursCenti,
        pricingMode: row.pricingMode,
        ratePaise,
        otRatePaise,
      });
    }
    return sum;
  }, [billingActive, rows]);

  function handleAddFiles(files: File[]) {
    setAttachmentError(null);
    const accepted: File[] = [];
    for (const file of files) {
      const errs = validateDocumentUpload({
        category: 'invoice',
        fileName: file.name,
        sizeBytes: file.size,
      });
      if (errs.file) {
        setAttachmentError(`${file.name}: ${errs.file}`);
      } else {
        accepted.push(file);
      }
    }
    if (accepted.length > 0) {
      setBillFiles((prev) => [...prev, ...accepted]);
    }
  }

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const list = event.target.files ? [...event.target.files] : [];
    event.target.value = '';
    if (list.length > 0) handleAddFiles(list);
  }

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
        if (key === 'otRate') delete updated.otRatePaise;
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
      otRate: entry.otRatePaise && entry.otRatePaise > 0 ? formatPaiseInput(entry.otRatePaise) : '',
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
      `Copied ${copied.length} attendance ${copied.length === 1 ? 'row' : 'rows'} from ${formatIsoDate(sourceDate)} — review workers & OT hours before saving.`,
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
      otRatePaise: number;
      notes: string;
      isBillable: boolean;
      pricingMode: AttendanceBillPricingMode;
      ratePaise: number;
      supplierInvoiceNumber: string;
      ledgerId: string;
    }> = [];

    const billIso = billDate && billDate.isValid() ? billDate.format('YYYY-MM-DD') : '';
    const dueIso = dueDate && dueDate.isValid() ? dueDate.format('YYYY-MM-DD') : '';
    if (billingActive) {
      if (!billIso) {
        setBatchError('Choose a valid bill date before saving.');
        return;
      }
      if (!dueIso || dueIso < billIso) {
        setBatchError('Due date must be on or after the bill date.');
        return;
      }
    }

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
      const hoursCenti = row.hours.trim() === '' ? 0 : parseHoursCenti(row.hours);
      if (!Number.isFinite(hoursCenti) || hoursCenti < 0) {
        fieldErrors.hours = 'OT hours >= 0';
      }
      const hasRowRate = row.rate.trim() !== '';
      const ratePaise = hasRowRate ? rupeesToPaise(row.rate) : 0;
      const hasRowOtRate = row.otRate.trim() !== '';
      const otRatePaise = hasRowOtRate ? rupeesToPaise(row.otRate) : 0;
      if (hasRowOtRate && (!Number.isSafeInteger(otRatePaise) || otRatePaise < 0)) {
        fieldErrors.otRate = 'OT rate >= 0';
      }
      if (
        (createBillNow || hasRowRate || hasRowOtRate) &&
        (!Number.isSafeInteger(ratePaise) || ratePaise <= 0)
      ) {
        fieldErrors.rate = 'Enter rate / amount > 0';
      }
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
          otRatePaise,
          notes: '',
          isBillable: row.isBillable,
          pricingMode: row.pricingMode,
          ratePaise,
          supplierInvoiceNumber: row.billNumber.trim(),
          ledgerId: selectedLedgerId,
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
    setAttachmentError(null);
    setRowErrors({});
    try {
      const withRate = prepared.filter((p) => p.ratePaise > 0);
      const withoutRate = prepared.filter((p) => p.ratePaise <= 0);

      for (const payload of withoutRate) {
        await recordProjectAttendance(companyId, project.id, {
          siteId: payload.siteId,
          contractorId: payload.contractorId,
          workDate: payload.workDate,
          activity: payload.activity,
          workers: payload.workers,
          hoursCenti: payload.hoursCenti,
          otRatePaise: payload.otRatePaise,
          notes: payload.notes,
          isBillable: payload.isBillable,
        });
      }

      if (withRate.length > 0) {
        const result = await recordProjectAttendanceWithBills(companyId, project.id, {
          entries: withRate,
          supplierInvoiceNumber: defaultBillNumber.trim(),
          invoiceDate: billIso,
          dueDate: dueIso,
          autoPost: postBillsImmediately,
        });

        let attachFailed = 0;
        if (billFiles.length > 0 && result.bills.length > 0) {
          const encoded = await Promise.all(
            billFiles.map(async (file) => ({
              category: 'invoice' as const,
              fileName: file.name,
              contentType:
                file.type ||
                resolveDocumentMimeType({ fileName: file.name, contentType: file.type }) ||
                'application/octet-stream',
              dataBase64: await readBase64(file),
            })),
          );
          for (const bill of result.bills) {
            for (const upload of encoded) {
              try {
                await uploadBillAttachment(companyId, bill.id, upload);
              } catch {
                attachFailed += 1;
              }
            }
          }
        }

        setDefaultBillNumber('');
        setBillFiles([]);
        setCreatedBills(result.bills);
        setNotice(
          attachFailed > 0
            ? `Recorded ${prepared.length} attendance ${prepared.length === 1 ? 'entry' : 'entries'} and created ${result.bills.length} ${result.bills.length === 1 ? 'bill' : 'bills'} (${attachFailed} attachment upload failed — you can upload on the bill page).`
            : `Recorded ${prepared.length} attendance ${prepared.length === 1 ? 'entry' : 'entries'} and created ${result.bills.length} ${result.bills.length === 1 ? 'bill' : 'bills'}.`,
        );
      } else {
        setNotice(
          `Recorded ${prepared.length} attendance ${prepared.length === 1 ? 'entry' : 'entries'}.`,
        );
      }
      setRows([makeAttendanceRow(defaultSiteId)]);
      setReviewRows({});
      onRecorded();
    } catch (caught) {
      setBatchError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setSavingBatch(false);
    }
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
      label: 'Contractor',
      minWidth: 190,
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          select
          size="small"
          fullWidth
          value={row.contractorId}
          disabled={savingBatch}
          onChange={(event) => updateRow(rowIndex, { contractorId: event.target.value })}
          error={Boolean(ctx.fieldErrors.contractorId)}
          helperText={ctx.fieldErrors.contractorId}
          slotProps={{
            select: { SelectDisplayProps: { 'aria-label': `Contractor row ${rowIndex + 1}` } },
          }}
        >
          {contractorOptions.map((party) => (
            <MenuItem key={party.id} value={party.id}>
              {`${party.name} (${partyTypeLabel(party.type)})`}
            </MenuItem>
          ))}
        </TextField>
      ),
    },
    {
      key: 'activity',
      label: 'Activity',
      minWidth: 170,
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          placeholder="Shuttering / Brickwork"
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
      label: 'Total OT hours',
      width: 125,
      align: 'right',
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          placeholder="0"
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
              'aria-label': `Total OT hours row ${rowIndex + 1}`,
            },
          }}
        />
      ),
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
    ...(canBill
      ? [
          ...(billingActive
            ? [
                {
                  key: 'pricingMode',
                  label: 'Pricing',
                  width: 135,
                  renderCell: (row, rowIndex) => (
                    <TextField
                      select
                      size="small"
                      fullWidth
                      value={row.pricingMode}
                      disabled={savingBatch}
                      onChange={(event) =>
                        updateRow(rowIndex, {
                          pricingMode: event.target.value as AttendanceBillPricingMode,
                        })
                      }
                      slotProps={{
                        select: {
                          SelectDisplayProps: { 'aria-label': `Pricing row ${rowIndex + 1}` },
                        },
                      }}
                    >
                      <MenuItem value="per_day">Per man-day</MenuItem>
                      <MenuItem value="fixed">Fixed amount</MenuItem>
                    </TextField>
                  ),
                } satisfies QuickEntryColumn<AttendanceEntryRow>,
              ]
            : []),
          {
            key: 'rate',
            label: 'Rate / Amount (₹)',
            width: 145,
            align: 'right',
            required: createBillNow,
            renderCell: (row, rowIndex, ctx) => {
              const ratePaise = rupeesToPaise(row.rate);
              const workers = /^\d+$/.test(row.workers.trim()) ? Number(row.workers.trim()) : 0;
              const lineTotal =
                Number.isFinite(ratePaise) && ratePaise > 0
                  ? row.pricingMode === 'fixed'
                    ? ratePaise
                    : workers * ratePaise
                  : 0;
              return (
                <TextField
                  size="small"
                  fullWidth
                  placeholder={createBillNow ? '0.00' : 'Optional'}
                  value={row.rate}
                  disabled={savingBatch}
                  onChange={(event) => updateRow(rowIndex, { rate: event.target.value })}
                  onKeyDown={ctx.onKeyDown}
                  error={Boolean(ctx.fieldErrors.rate)}
                  helperText={
                    ctx.fieldErrors.rate ??
                    (lineTotal > 0 ? `= ${formatPaise(lineTotal)}` : undefined)
                  }
                  slotProps={{
                    htmlInput: {
                      inputMode: 'decimal',
                      'aria-label': `Rate or amount row ${rowIndex + 1}`,
                    },
                  }}
                />
              );
            },
          } satisfies QuickEntryColumn<AttendanceEntryRow>,
          {
            key: 'otRate',
            label: 'OT rate per hour (₹)',
            width: 155,
            align: 'right',
            renderCell: (row, rowIndex, ctx) => {
              const otRatePaise = row.otRate.trim() === '' ? 0 : rupeesToPaise(row.otRate);
              const rawHours = row.hours.trim() === '' ? 0 : parseHoursCenti(row.hours);
              const otTotal =
                Number.isFinite(otRatePaise) &&
                otRatePaise > 0 &&
                Number.isFinite(rawHours) &&
                rawHours > 0
                  ? attendanceOtAmountPaise(rawHours, otRatePaise)
                  : 0;
              return (
                <TextField
                  size="small"
                  fullWidth
                  placeholder={createBillNow ? '0.00' : 'Optional'}
                  value={row.otRate}
                  disabled={savingBatch}
                  onChange={(event) => updateRow(rowIndex, { otRate: event.target.value })}
                  onKeyDown={ctx.onKeyDown}
                  error={Boolean(ctx.fieldErrors.otRate)}
                  helperText={
                    ctx.fieldErrors.otRate ??
                    (otTotal > 0 ? `+ ${formatPaise(otTotal)}` : undefined)
                  }
                  slotProps={{
                    htmlInput: {
                      inputMode: 'decimal',
                      'aria-label': `OT rate per hour row ${rowIndex + 1}`,
                    },
                  }}
                />
              );
            },
          } satisfies QuickEntryColumn<AttendanceEntryRow>,
          ...(billingActive
            ? [
                {
                  key: 'billNumber',
                  label: 'Bill no.',
                  width: 125,
                  renderCell: (row, rowIndex, ctx) => (
                    <TextField
                      size="small"
                      fullWidth
                      placeholder="Auto"
                      value={row.billNumber}
                      disabled={savingBatch}
                      onChange={(event) => updateRow(rowIndex, { billNumber: event.target.value })}
                      onKeyDown={ctx.onKeyDown}
                      slotProps={{ htmlInput: { 'aria-label': `Bill number row ${rowIndex + 1}` } }}
                    />
                  ),
                } satisfies QuickEntryColumn<AttendanceEntryRow>,
              ]
            : []),
          {
            key: 'rowAmount',
            label: 'Amount',
            width: 120,
            align: 'right',
            renderCell: (row) => {
              const ratePaise = rupeesToPaise(row.rate);
              const workers = /^\d+$/.test(row.workers.trim()) ? Number(row.workers.trim()) : 0;
              const baseTotal =
                Number.isFinite(ratePaise) && ratePaise > 0
                  ? row.pricingMode === 'fixed'
                    ? ratePaise
                    : workers * ratePaise
                  : 0;
              const otRatePaise = row.otRate.trim() === '' ? 0 : rupeesToPaise(row.otRate);
              const rawHours = row.hours.trim() === '' ? 0 : parseHoursCenti(row.hours);
              const otTotal =
                Number.isFinite(otRatePaise) &&
                otRatePaise > 0 &&
                Number.isFinite(rawHours) &&
                rawHours > 0
                  ? attendanceOtAmountPaise(rawHours, otRatePaise)
                  : 0;
              const combined = baseTotal + otTotal;
              return (
                <Typography
                  variant="body2"
                  sx={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', pr: 1 }}
                  color={combined > 0 ? 'text.primary' : 'text.secondary'}
                >
                  {combined > 0 ? formatPaise(combined) : '—'}
                </Typography>
              );
            },
          } satisfies QuickEntryColumn<AttendanceEntryRow>,
        ]
      : []),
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
          Labour attendance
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
                  onChange={(next) => {
                    setWorkDate(next);
                    if (next && next.isValid()) {
                      setBillDate(next);
                      setDueDate(next);
                    }
                  }}
                  format="DD/MM/YYYY"
                  slotProps={{ textField: { size: 'small', required: true } }}
                />
                <Stack
                  direction="row"
                  spacing={1}
                  useFlexGap
                  sx={{ flexWrap: 'wrap', alignItems: 'center' }}
                >
                  {canBill && (
                    <FormControlLabel
                      control={
                        <Switch
                          size="small"
                          checked={createBillNow}
                          disabled={savingBatch}
                          onChange={(event) => {
                            setCreateBillNow(event.target.checked);
                            setRowErrors({});
                            setBatchError(null);
                          }}
                        />
                      }
                      label="Also create bill now (labour / contractor / supplier)"
                    />
                  )}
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
                    + Quick add contractor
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
                  worker and OT hour review — edit a count or click Confirm before saving.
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

              {billingActive && (
                <Paper variant="outlined" sx={{ p: 2, bgcolor: 'background.default' }}>
                  <Stack spacing={2}>
                    <Stack
                      direction={{ xs: 'column', sm: 'row' }}
                      spacing={1}
                      sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
                    >
                      <Typography variant="subtitle2">Bill details &amp; attachment</Typography>
                      <Typography variant="subtitle2" aria-label="Total bill amount">
                        Total: {formatPaise(totalBillPaise)}
                      </Typography>
                    </Stack>
                    <FormControlLabel
                      control={
                        <Checkbox
                          size="small"
                          checked={postBillsImmediately}
                          disabled={savingBatch}
                          onChange={(event) => setPostBillsImmediately(event.target.checked)}
                        />
                      }
                      label="Post bills immediately (update party ledger)"
                    />
                    <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                      <DatePicker
                        label="Bill date"
                        value={billDate}
                        onChange={(next) => setBillDate(next)}
                        format="DD/MM/YYYY"
                        slotProps={{
                          textField: { size: 'small', fullWidth: true, required: true },
                        }}
                      />
                      <DatePicker
                        label="Due date"
                        value={dueDate}
                        onChange={(next) => setDueDate(next)}
                        format="DD/MM/YYYY"
                        slotProps={{
                          textField: { size: 'small', fullWidth: true, required: true },
                        }}
                      />
                      <TextField
                        size="small"
                        fullWidth
                        label="Default bill number"
                        placeholder="Auto-generated if blank"
                        value={defaultBillNumber}
                        disabled={savingBatch}
                        onChange={(event) => setDefaultBillNumber(event.target.value)}
                      />
                      <TextField
                        select
                        size="small"
                        fullWidth
                        label="Expense account"
                        value={selectedLedgerId}
                        disabled={savingBatch}
                        onChange={(event) => setSelectedLedgerId(event.target.value)}
                      >
                        <MenuItem value="">Auto (by party type)</MenuItem>
                        {expenseLedgers.map((ledger) => (
                          <MenuItem key={ledger.id} value={ledger.id}>
                            {ledger.name}
                          </MenuItem>
                        ))}
                      </TextField>
                    </Stack>
                    <Stack
                      direction="row"
                      spacing={1}
                      useFlexGap
                      sx={{ flexWrap: 'wrap', alignItems: 'center' }}
                    >
                      <Button
                        component="label"
                        variant="outlined"
                        size="small"
                        startIcon={<AttachFileIcon />}
                        disabled={savingBatch}
                      >
                        Attach bill (PDF / image)
                        <input
                          type="file"
                          hidden
                          multiple
                          accept={DOCUMENT_EXTENSIONS.map((ext) => `.${ext}`).join(',')}
                          onChange={handleFileInputChange}
                        />
                      </Button>
                      <Button
                        type="button"
                        variant="outlined"
                        size="small"
                        startIcon={<PhotoCameraIcon />}
                        disabled={savingBatch}
                        onClick={() => setCameraOpen(true)}
                      >
                        Take photo
                      </Button>
                      {billFiles.map((file, idx) => (
                        <Chip
                          key={`${file.name}-${file.size}-${idx}`}
                          size="small"
                          label={`${file.name} (${formatFileSize(file.size)})`}
                          onDelete={() => setBillFiles((prev) => prev.filter((_, i) => i !== idx))}
                        />
                      ))}
                    </Stack>
                    {attachmentError && <Alert severity="error">{attachmentError}</Alert>}
                  </Stack>
                </Paper>
              )}

              {createdBills.length > 0 && (
                <Alert severity="success" onClose={() => setCreatedBills([])}>
                  <Stack
                    direction="row"
                    spacing={1}
                    useFlexGap
                    sx={{ flexWrap: 'wrap', alignItems: 'center' }}
                  >
                    <Typography variant="body2">
                      Created{' '}
                      {createdBills.length === 1
                        ? 'draft bill'
                        : `${createdBills.length} draft bills`}
                      :
                    </Typography>
                    {createdBills.map((bill) => (
                      <Button
                        key={bill.id}
                        component={RouterLink}
                        to={`/c/${companyId}/bills/${bill.id}`}
                        size="small"
                        endIcon={<OpenInNewIcon fontSize="small" />}
                      >
                        Open bill {bill.supplierInvoiceNumber}
                      </Button>
                    ))}
                  </Stack>
                </Alert>
              )}

              <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
                <Button
                  type="button"
                  variant="contained"
                  disabled={savingBatch}
                  onClick={() => void saveAttendanceBatch()}
                >
                  {billingActive ? 'Save attendance & create bill' : 'Save attendance'}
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
                <TableCell align="right">Total OT hours</TableCell>
                <TableCell align="right">OT rate / hr</TableCell>
                <TableCell>Billability</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {records.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10}>
                    <Typography variant="body2" color="text.secondary">
                      No attendance recorded yet.
                    </Typography>
                  </TableCell>
                </TableRow>
              ) : (
                records.map((record) => (
                  <TableRow key={record.id}>
                    <TableCell>{formatIsoDate(record.workDate)}</TableCell>
                    <TableCell>{`${record.siteCode} · ${record.siteName}`}</TableCell>
                    <TableCell>{record.contractorName}</TableCell>
                    <TableCell>{record.activity}</TableCell>
                    <TableCell align="right">{record.workers}</TableCell>
                    <TableCell align="right">{formatHoursCenti(record.hoursCenti)}</TableCell>
                    <TableCell align="right">
                      {record.otRatePaise ? formatPaise(record.otRatePaise) : '—'}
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
                        color={record.billedBillId ? 'default' : 'success'}
                        label={record.billedBillId ? 'Billed' : 'Recorded'}
                      />
                    </TableCell>
                    <TableCell align="right">
                      <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end' }}>
                        {canRecord && (
                          <>
                            <Button
                              size="small"
                              disabled={toggling !== null}
                              onClick={() => void toggleBillable(record)}
                              aria-label={`${record.isBillable ? 'Mark non-billable' : 'Mark billable'} attendance ${formatIsoDate(record.workDate)} ${record.activity}`}
                            >
                              {record.isBillable ? 'Mark non-billable' : 'Mark billable'}
                            </Button>
                            <Tooltip title="Edit attendance">
                              <IconButton
                                size="small"
                                aria-label={`Edit attendance ${formatIsoDate(record.workDate)} ${record.activity}`}
                                onClick={() => openEditDialog(record)}
                              >
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip
                              title={
                                record.billedBillId
                                  ? 'Delete attendance & linked bill'
                                  : 'Delete attendance'
                              }
                            >
                              <IconButton
                                size="small"
                                color="error"
                                aria-label={`Delete attendance ${formatIsoDate(record.workDate)} ${record.activity}`}
                                onClick={() => setDeletingRecord(record)}
                              >
                                <DeleteOutlineIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </>
                        )}
                        {record.billedBillId && (
                          <Button
                            size="small"
                            component={RouterLink}
                            to={`/c/${companyId}/bills/${record.billedBillId}`}
                            endIcon={<OpenInNewIcon fontSize="small" />}
                          >
                            View bill
                          </Button>
                        )}
                      </Stack>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Box>

      <Dialog
        open={Boolean(editingRecord)}
        onClose={() => !savingEdit && setEditingRecord(null)}
        fullWidth
        maxWidth="sm"
        aria-labelledby="edit-attendance-title"
      >
        <Box component="form" onSubmit={handleSaveEdit} noValidate>
          <DialogTitle id="edit-attendance-title">Edit attendance</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 1 }}>
              {editError && <Alert severity="error">{editError}</Alert>}
              <DatePicker
                label="Date"
                value={editDate}
                onChange={setEditDate}
                slotProps={{ textField: { fullWidth: true, required: true } }}
              />
              {showSite && (
                <TextField
                  select
                  label="Site"
                  value={editSiteId}
                  onChange={(event) => setEditSiteId(event.target.value)}
                  fullWidth
                >
                  {activeSites.map((site) => (
                    <MenuItem key={site.id} value={site.id}>
                      {site.code} · {site.name}
                    </MenuItem>
                  ))}
                </TextField>
              )}
              <TextField
                select
                label="Labour / Contractor"
                value={editContractorId}
                onChange={(event) => setEditContractorId(event.target.value)}
                required
                fullWidth
              >
                {contractorOptions.map((c) => (
                  <MenuItem key={c.id} value={c.id}>
                    {c.name}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Activity"
                value={editActivity}
                onChange={(event) => setEditActivity(event.target.value)}
                required
                fullWidth
              />
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  label="Workers"
                  value={editWorkers}
                  onChange={(event) => setEditWorkers(event.target.value)}
                  required
                  fullWidth
                  slotProps={{ htmlInput: { inputMode: 'numeric', style: { textAlign: 'right' } } }}
                />
                <TextField
                  label="Total OT hours"
                  value={editHours}
                  onChange={(event) => setEditHours(event.target.value)}
                  fullWidth
                  placeholder="0"
                  slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
                />
                <TextField
                  label="OT rate (₹/hr)"
                  value={editOtRate}
                  onChange={(event) => setEditOtRate(event.target.value)}
                  fullWidth
                  placeholder="0.00"
                  slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
                />
              </Stack>
              <TextField
                label="Notes"
                value={editNotes}
                onChange={(event) => setEditNotes(event.target.value)}
                fullWidth
              />
              {project.clientId && (
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={editBillable}
                      onChange={(event) => setEditBillable(event.target.checked)}
                    />
                  }
                  label="Billable to client"
                />
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setEditingRecord(null)} disabled={savingEdit}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={savingEdit}>
              {savingEdit ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      <Dialog
        open={Boolean(deletingRecord)}
        onClose={() => !deletingBusy && setDeletingRecord(null)}
        aria-labelledby="delete-attendance-title"
      >
        <DialogTitle id="delete-attendance-title">Delete attendance entry?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Delete the attendance entry on{' '}
            {deletingRecord ? formatIsoDate(deletingRecord.workDate) : ''} for{' '}
            {deletingRecord?.contractorName} ({deletingRecord?.activity}, {deletingRecord?.workers}{' '}
            workers)?
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeletingRecord(null)} disabled={deletingBusy}>
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => void handleConfirmDelete()}
            disabled={deletingBusy}
          >
            {deletingBusy ? 'Deleting…' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>

      <QuickAddContactDialog
        open={quickAddOpen}
        companyId={companyId}
        defaultType="labour_contractor"
        onClose={() => setQuickAddOpen(false)}
        onCreated={(party) => {
          setQuickAddOpen(false);
          setAddedContractors((prev) => [...prev, party]);
          if (isAttendanceParty(party)) {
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

      <CameraCaptureDialog
        open={cameraOpen}
        title="Capture bill photo"
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => handleAddFiles([file])}
      />

      <Dialog open={billOpen} onClose={() => setBillOpen(false)} fullWidth maxWidth="md">
        {billOpen && (
          <LabourBillForm
            companyId={companyId}
            project={project}
            records={records}
            expenseLedgers={expenseLedgers}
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
