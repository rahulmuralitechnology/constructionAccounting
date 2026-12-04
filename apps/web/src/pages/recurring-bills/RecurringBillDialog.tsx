import { useState } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatPaise,
  GST_RATES,
  partyLabel,
  projectOptionLabel,
  RECURRING_ACTION_LABELS,
  RECURRING_BILL_CATEGORIES,
  RECURRING_FREQUENCIES,
  recurringBillTotals,
  rupeesToPaise,
  todayInIndia,
  validateRecurringBill,
  type Ledger,
  type Party,
  type Project,
  type RecurringBill,
  type RecurringBillAction,
  type RecurringBillCategory,
  type RecurringBillInput,
  type RecurringFrequency,
} from '@ledgerworks/domain';
import { ApiError, createRecurringBill, updateRecurringBill } from '../../api';

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';
const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');

/** Creates or edits a recurring bill template. */
export function RecurringBillDialog({
  companyId,
  template,
  suppliers,
  ledgers,
  projects,
  onClose,
  onSaved,
}: {
  companyId: string;
  template: RecurringBill | null;
  suppliers: Party[];
  ledgers: Ledger[];
  projects: Project[];
  onClose: () => void;
  onSaved: (template: RecurringBill) => Promise<void>;
}) {
  const chargeable = ledgers.filter(
    (ledger) => ledger.nature === 'expense' || ledger.nature === 'asset',
  );
  const [name, setName] = useState(template?.name ?? '');
  const [category, setCategory] = useState<RecurringBillCategory>(template?.category ?? 'rent');
  const [supplier, setSupplier] = useState<Party | null>(
    suppliers.find((party) => party.id === template?.partyId) ?? null,
  );
  const [ledger, setLedger] = useState<Ledger | null>(
    chargeable.find((option) => option.id === template?.ledgerId) ?? null,
  );
  const [projectId, setProjectId] = useState(template?.projectId ?? '');
  const [description, setDescription] = useState(template?.description ?? '');
  const [amount, setAmount] = useState(template ? (template.amountPaise / 100).toFixed(2) : '');
  const [taxRate, setTaxRate] = useState<number>(template?.taxRate ?? 18);
  const [frequency, setFrequency] = useState<RecurringFrequency>(template?.frequency ?? 'monthly');
  const [startDate, setStartDate] = useState<Dayjs | null>(
    dayjs(template?.startDate ?? todayInIndia()),
  );
  const [endDate, setEndDate] = useState<Dayjs | null>(
    template?.endDate ? dayjs(template.endDate) : null,
  );
  const [action, setAction] = useState<RecurringBillAction>(template?.action ?? 'draft');
  const [reminderDays, setReminderDays] = useState(String(template?.reminderDays ?? 7));
  const [active, setActive] = useState(template?.active ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const amountPaise = amount.trim() ? rupeesToPaise(amount) : Number.NaN;
  const totals = recurringBillTotals(Number.isSafeInteger(amountPaise) ? amountPaise : 0, taxRate);
  const input: RecurringBillInput = {
    name: name.trim(),
    category,
    partyId: supplier?.id ?? '',
    ledgerId: ledger?.id ?? '',
    projectId: projectId || null,
    description: description.trim(),
    amountPaise,
    taxRate,
    frequency,
    startDate: toIso(startDate),
    endDate: endDate ? toIso(endDate) || 'invalid' : null,
    action,
    reminderDays: /^\d+$/.test(reminderDays.trim()) ? Number(reminderDays) : Number.NaN,
    active,
  };

  async function save() {
    const fieldErrors = validateRecurringBill(input);
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      await onSaved(
        template
          ? await updateRecurringBill(companyId, template.id, input)
          : await createRecurringBill(companyId, input),
      );
    } catch (error) {
      setErrors(
        error instanceof ApiError
          ? { ...error.fieldErrors, form: error.message }
          : { form: UNREACHABLE },
      );
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} aria-labelledby="recurring-bill-title" fullWidth maxWidth="md">
      <DialogTitle id="recurring-bill-title">
        {template ? `Edit recurring bill ${template.name}` : 'New recurring bill'}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Name"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              error={Boolean(errors.name)}
              helperText={errors.name ?? 'For example, Site office rent.'}
              sx={{ flexGrow: 1 }}
            />
            <TextField
              select
              label="Category"
              value={category}
              onChange={(event) => setCategory(event.target.value as RecurringBillCategory)}
              error={Boolean(errors.category)}
              helperText={errors.category}
              sx={{ minWidth: { xs: 0, sm: 180 } }}
            >
              {RECURRING_BILL_CATEGORIES.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <Autocomplete
              options={suppliers}
              value={supplier}
              onChange={(_, next) => setSupplier(next)}
              getOptionLabel={(party) => partyLabel(party)}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              sx={{ flexGrow: 1 }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Supplier"
                  required
                  error={Boolean(errors.partyId)}
                  helperText={errors.partyId}
                />
              )}
            />
            <Autocomplete
              options={chargeable}
              value={ledger}
              onChange={(_, next) => setLedger(next)}
              getOptionLabel={(option) => option.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              sx={{ flexGrow: 1 }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Expense ledger"
                  required
                  error={Boolean(errors.ledgerId)}
                  helperText={errors.ledgerId}
                />
              )}
            />
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Description"
              required
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              error={Boolean(errors.description)}
              helperText={errors.description ?? 'Shown on each bill line with the month.'}
              sx={{ flexGrow: 1 }}
            />
            {projects.length > 0 && (
              <TextField
                select
                label="Project"
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
                error={Boolean(errors.projectId)}
                helperText={errors.projectId}
                sx={{ minWidth: { xs: 0, sm: 200 } }}
              >
                <MenuItem value="">None</MenuItem>
                {projects.map((project) => (
                  <MenuItem key={project.id} value={project.id}>
                    {projectOptionLabel(project)}
                  </MenuItem>
                ))}
              </TextField>
            )}
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Amount before GST (₹)"
              required
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              error={Boolean(errors.amountPaise)}
              helperText={errors.amountPaise}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              sx={{ flexGrow: 1 }}
            />
            <TextField
              select
              label="GST rate"
              value={taxRate}
              onChange={(event) => setTaxRate(Number(event.target.value))}
              error={Boolean(errors.taxRate)}
              helperText={errors.taxRate}
              sx={{ minWidth: 140 }}
            >
              {GST_RATES.map((rate) => (
                <MenuItem key={rate} value={rate}>
                  {rate}%
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label="Frequency"
              value={frequency}
              onChange={(event) => setFrequency(event.target.value as RecurringFrequency)}
              error={Boolean(errors.frequency)}
              helperText={errors.frequency}
              sx={{ minWidth: 160 }}
            >
              {RECURRING_FREQUENCIES.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <DatePicker
              label="First bill date"
              value={startDate}
              onChange={setStartDate}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  required: true,
                  error: Boolean(errors.startDate),
                  helperText: errors.startDate ?? 'Later bills fall on the same day of the month.',
                },
              }}
            />
            <DatePicker
              label="End date"
              value={endDate}
              onChange={setEndDate}
              format="DD/MM/YYYY"
              slotProps={{
                field: { clearable: true },
                textField: {
                  error: Boolean(errors.endDate),
                  helperText: errors.endDate ?? 'Leave blank to continue until stopped.',
                },
              }}
            />
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              select
              label="On each bill date"
              value={action}
              onChange={(event) => setAction(event.target.value as RecurringBillAction)}
              error={Boolean(errors.action)}
              helperText={
                errors.action ??
                (action === 'draft'
                  ? 'A draft bill is created for review and approval.'
                  : 'A reminder is shown until the bill is entered.')
              }
              sx={{ flexGrow: 1 }}
            >
              {(Object.keys(RECURRING_ACTION_LABELS) as RecurringBillAction[]).map((value) => (
                <MenuItem key={value} value={value}>
                  {RECURRING_ACTION_LABELS[value]}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Remind days before"
              value={reminderDays}
              onChange={(event) => setReminderDays(event.target.value)}
              error={Boolean(errors.reminderDays)}
              helperText={errors.reminderDays ?? 'Reminders start this many days ahead.'}
              slotProps={{ htmlInput: { inputMode: 'numeric' } }}
              sx={{ minWidth: { xs: 0, sm: 200 } }}
            />
          </Stack>
          {template && (
            <FormControlLabel
              control={
                <Switch checked={active} onChange={(event) => setActive(event.target.checked)} />
              }
              label="Active"
            />
          )}
          <Typography>
            Total per bill{' '}
            <Typography component="span" sx={{ fontWeight: 600 }} aria-label="Total per bill">
              {formatPaise(totals.totalPaise)}
            </Typography>
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void save()} disabled={busy}>
          {template ? 'Save changes' : 'Create recurring bill'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
