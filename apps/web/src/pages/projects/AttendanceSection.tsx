import { useMemo, useState, type FormEvent } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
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
import Chip from '@mui/material/Chip';
import AddIcon from '@mui/icons-material/Add';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import { useNavigate } from 'react-router';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  attendanceManDays,
  attendanceStatus,
  billableAttendance,
  buildLabourBillLines,
  formatPaise,
  rupeesToPaise,
  LABOUR_ATTENDANCE_STATUS_LABELS,
  type LabourAttendance,
  formatHoursCenti,
  formatIsoDate,
  parseHoursCenti,
  sortLabourAttendance,
  summarizeLabourAttendance,
  todayInIndia,
  type LabourAttendanceInput,
  type LabourAttendanceTotal,
  type Party,
  type ProjectDetail,
} from '@ledgerworks/domain';
import {
  ApiError,
  approveProjectAttendance,
  createLabourBill,
  recordProjectAttendance,
  toggleProjectAttendanceBillable,
} from '../../api';

const UNREACHABLE_MESSAGE =
  'Could not reach the LedgerWorks server. Check your connection and try again.';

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

function AttendanceForm({
  companyId,
  project,
  contractors,
  onClose,
  onSaved,
}: {
  companyId: string;
  project: ProjectDetail;
  contractors: Party[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const sites = project.sites.filter((site) => site.status !== 'closed');
  const [workDate, setWorkDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [siteId, setSiteId] = useState(sites.length === 1 ? sites[0]!.id : '');
  const [contractorId, setContractorId] = useState('');
  const [activity, setActivity] = useState('');
  const [workers, setWorkers] = useState('');
  const [hours, setHours] = useState('');
  const [notes, setNotes] = useState('');
  const [isBillable, setIsBillable] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clientErrors: Record<string, string> = {};
    const iso = workDate && workDate.isValid() ? workDate.format('YYYY-MM-DD') : '';
    if (!iso) clientErrors.workDate = 'Enter the work date.';
    if (!siteId) clientErrors.siteId = 'Choose the site.';
    if (!contractorId) clientErrors.contractorId = 'Choose the contractor.';
    if (!activity.trim()) clientErrors.activity = 'Enter the activity.';
    const workerCount = /^\d+$/.test(workers.trim()) ? Number(workers.trim()) : Number.NaN;
    if (!Number.isInteger(workerCount) || workerCount < 1) {
      clientErrors.workers = 'Enter a whole number of workers (at least 1).';
    }
    const hoursCenti = parseHoursCenti(hours);
    if (!Number.isFinite(hoursCenti) || hoursCenti <= 0) {
      clientErrors.hoursCenti = 'Enter the hours worked.';
    }
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }
    const input: LabourAttendanceInput = {
      workDate: iso,
      siteId,
      contractorId,
      activity: activity.trim(),
      workers: workerCount,
      hoursCenti,
      notes: notes.trim(),
      isBillable,
    };
    setSaving(true);
    setErrors({});
    try {
      await recordProjectAttendance(companyId, project.id, input);
      onSaved();
    } catch (caught) {
      setErrors(
        caught instanceof ApiError
          ? { ...caught.fieldErrors, form: caught.message }
          : { form: UNREACHABLE_MESSAGE },
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Box component="form" onSubmit={handleSubmit} noValidate>
      <DialogTitle>Record attendance</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DatePicker
            label="Work date"
            value={workDate}
            onChange={(next) => setWorkDate(next)}
            format="DD/MM/YYYY"
            slotProps={{
              textField: {
                fullWidth: true,
                required: true,
                error: Boolean(errors.workDate),
                helperText: errors.workDate,
              },
            }}
          />
          <TextField
            select
            label="Site"
            value={siteId}
            onChange={(event) => setSiteId(event.target.value)}
            required
            fullWidth
            error={Boolean(errors.siteId)}
            helperText={errors.siteId}
          >
            {sites.map((site) => (
              <MenuItem key={site.id} value={site.id}>
                {`${site.code} · ${site.name}`}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Contractor"
            value={contractorId}
            onChange={(event) => setContractorId(event.target.value)}
            required
            fullWidth
            error={Boolean(errors.contractorId)}
            helperText={errors.contractorId ?? 'Labour contractors and subcontractors'}
          >
            {contractors.map((party) => (
              <MenuItem key={party.id} value={party.id}>
                {`${party.code} · ${party.name}`}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Activity"
            value={activity}
            onChange={(event) => setActivity(event.target.value)}
            required
            fullWidth
            error={Boolean(errors.activity)}
            helperText={errors.activity ?? 'For example: Shuttering, Brickwork, Excavation'}
          />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Workers present"
              value={workers}
              onChange={(event) => setWorkers(event.target.value)}
              required
              fullWidth
              slotProps={{ htmlInput: { inputMode: 'numeric' } }}
              error={Boolean(errors.workers)}
              helperText={errors.workers}
            />
            <TextField
              label="Total hours"
              value={hours}
              onChange={(event) => setHours(event.target.value)}
              required
              fullWidth
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              error={Boolean(errors.hoursCenti)}
              helperText={errors.hoursCenti ?? 'Total labour hours for the gang'}
            />
          </Stack>
          <TextField
            label="Notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            fullWidth
            multiline
            minRows={2}
            error={Boolean(errors.notes)}
            helperText={errors.notes}
          />
          <FormControlLabel
            control={
              <Checkbox
                checked={isBillable}
                onChange={(event) => setIsBillable(event.target.checked)}
              />
            }
            label="Billable to client"
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" variant="contained" disabled={saving}>
          Save attendance
        </Button>
      </DialogActions>
    </Box>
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
    const map = new Map<string, string>();
    for (const r of records) {
      if (billableAttendance([r], r.contractorId).length) {
        map.set(r.contractorId, `${r.contractorCode} · ${r.contractorName}`);
      }
    }
    return [...map.entries()];
  }, [records]);
  const [contractorId, setContractorId] = useState(
    contractorOptions.length === 1 ? contractorOptions[0]![0] : '',
  );
  const [rate, setRate] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [billDate, setBillDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [dueDate, setDueDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const billable = useMemo(
    () => (contractorId ? billableAttendance(records, contractorId) : []),
    [records, contractorId],
  );
  const totalDays = billable.reduce((sum, r) => sum + attendanceManDays(r), 0);
  const ratePaise = rupeesToPaise(rate);
  const lines =
    Number.isFinite(ratePaise) && ratePaise > 0 ? buildLabourBillLines(billable, ratePaise) : [];
  const gross = lines.reduce((sum, l) => sum + l.amountPaise, 0);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clientErrors: Record<string, string> = {};
    if (!contractorId) clientErrors.contractorId = 'Choose the contractor.';
    if (!Number.isFinite(ratePaise) || ratePaise <= 0) {
      clientErrors.ratePaise = 'Enter the agreed rate per man-day.';
    }
    if (!billNumber.trim())
      clientErrors.supplierInvoiceNumber = "Enter the contractor's bill number.";
    const invoiceDate = billDate && billDate.isValid() ? billDate.format('YYYY-MM-DD') : '';
    const due = dueDate && dueDate.isValid() ? dueDate.format('YYYY-MM-DD') : '';
    if (!invoiceDate) clientErrors.invoiceDate = 'Enter the bill date.';
    if (!due) clientErrors.dueDate = 'Enter the due date.';
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      const bill = await createLabourBill(companyId, project.id, {
        contractorId,
        attendanceIds: billable.map((r) => r.id),
        ratePaise,
        supplierInvoiceNumber: billNumber.trim(),
        invoiceDate,
        dueDate: due,
      });
      navigate(`/c/${companyId}/bills/${bill.id}`);
    } catch (caught) {
      setErrors(
        caught instanceof ApiError
          ? { ...caught.fieldErrors, form: caught.message }
          : { form: UNREACHABLE_MESSAGE },
      );
      setSaving(false);
    }
  }

  return (
    <Box component="form" onSubmit={handleSubmit} noValidate>
      <DialogTitle>Create bill from attendance</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          {contractorOptions.length === 0 && (
            <Alert severity="info">No approved attendance is waiting to be billed.</Alert>
          )}
          <TextField
            select
            label="Contractor"
            value={contractorId}
            onChange={(event) => setContractorId(event.target.value)}
            required
            fullWidth
            error={Boolean(errors.contractorId)}
            helperText={errors.contractorId ?? 'Contractors with approved, unbilled attendance'}
          >
            {contractorOptions.map(([id, label]) => (
              <MenuItem key={id} value={id}>
                {label}
              </MenuItem>
            ))}
          </TextField>
          <TableContainer>
            <Table size="small" aria-label="Approved attendance to bill">
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  <TableCell>Site</TableCell>
                  <TableCell>Activity</TableCell>
                  <TableCell align="right">Man-days</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {billable.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4}>
                      <Typography variant="body2" color="text.secondary">
                        Choose a contractor to list approved attendance.
                      </Typography>
                    </TableCell>
                  </TableRow>
                ) : (
                  billable.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{formatIsoDate(r.workDate)}</TableCell>
                      <TableCell>{r.siteCode}</TableCell>
                      <TableCell>{r.activity}</TableCell>
                      <TableCell align="right">{attendanceManDays(r)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={3}>Total man-days</TableCell>
                  <TableCell align="right" aria-label="Total man-days">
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
  canApprove = false,
  canBill = false,
  onRecorded,
}: {
  companyId: string;
  project: ProjectDetail;
  contractors: Party[];
  canRecord: boolean;
  canApprove?: boolean;
  canBill?: boolean;
  onRecorded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [billOpen, setBillOpen] = useState(false);
  const [approving, setApproving] = useState<string | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function approve(record: LabourAttendance) {
    setApproving(record.id);
    try {
      await approveProjectAttendance(companyId, project.id, record.id);
      setNotice('Attendance approved.');
      onRecorded();
    } catch (caught) {
      setNotice(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setApproving(null);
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
  const records = useMemo(() => sortLabourAttendance(project.attendance ?? []), [project]);
  const summary = useMemo(() => summarizeLabourAttendance(records), [records]);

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
        <Typography variant="h6" component="h2">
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
          {canRecord && project.status !== 'closed' && (
            <Button
              variant="outlined"
              size="small"
              startIcon={<AddIcon />}
              onClick={() => setOpen(true)}
            >
              Record attendance
            </Button>
          )}
        </Stack>
      </Stack>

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
                <TableCell>Billability</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {records.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9}>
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
                    <TableCell>{`${record.contractorCode} · ${record.contractorName}`}</TableCell>
                    <TableCell>{record.activity}</TableCell>
                    <TableCell align="right">{record.workers}</TableCell>
                    <TableCell align="right">{formatHoursCenti(record.hoursCenti)}</TableCell>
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
                        color={
                          record.billedBillId
                            ? 'default'
                            : attendanceStatus(record) === 'approved'
                              ? 'success'
                              : 'warning'
                        }
                        label={
                          record.billedBillId
                            ? 'Billed'
                            : LABOUR_ATTENDANCE_STATUS_LABELS[attendanceStatus(record)]
                        }
                      />
                    </TableCell>
                    <TableCell align="right">
                      <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end' }}>
                        {canApprove && attendanceStatus(record) === 'pending' && (
                          <Button
                            size="small"
                            disabled={approving !== null || toggling !== null}
                            onClick={() => void approve(record)}
                            aria-label={`Approve attendance ${formatIsoDate(record.workDate)} ${record.activity}`}
                          >
                            Approve
                          </Button>
                        )}
                        {canRecord && (
                          <Button
                            size="small"
                            disabled={approving !== null || toggling !== null}
                            onClick={() => void toggleBillable(record)}
                            aria-label={`${record.isBillable ? 'Mark non-billable' : 'Mark billable'} attendance ${formatIsoDate(record.workDate)} ${record.activity}`}
                          >
                            {record.isBillable ? 'Mark non-billable' : 'Mark billable'}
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

      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm">
        {open && (
          <AttendanceForm
            companyId={companyId}
            project={project}
            contractors={contractors}
            onClose={() => setOpen(false)}
            onSaved={() => {
              setOpen(false);
              setNotice('Attendance recorded.');
              onRecorded();
            }}
          />
        )}
      </Dialog>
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
