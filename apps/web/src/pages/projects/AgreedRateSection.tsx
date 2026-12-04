import {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import { Link as RouterLink, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import {
  DataGrid,
  GridRowCheckbox,
  useGridApiRef,
  type GridColDef,
  type GridRowSelectionModel,
  type GridSlotProps,
} from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  AGREED_RATE_UNIT_SUGGESTIONS,
  agreedRateAmountPaise,
  buildAgreedRateBillingPreview,
  dueDateFor,
  formatIsoDate,
  formatPaise,
  formatQuantity,
  GST_RATES,
  INDIAN_STATES,
  invoiceTotals,
  isInterState,
  isWorkEntryEligibleForBilling,
  parseQuantity,
  partyLabel,
  projectLabel,
  rupeesToPaise,
  sortRateSchedules,
  sortWorkEntries,
  todayInIndia,
  validateAgreedRateBilling,
  validateRateSchedule,
  validateWorkEntry,
  WORK_ENTRY_STATUS_LABELS,
  type AgreedRateBillingInput,
  type Invoice,
  type IsoDate,
  type Ledger,
  type Party,
  type ProjectDetail,
  type ProjectRateSchedule,
  type ProjectRateScheduleInput,
  type ProjectWorkEntry,
  type ProjectWorkEntryInput,
} from '@ledgerworks/domain';
import {
  ApiError,
  approveProjectWorkEntry,
  createAgreedRateInvoice,
  createProjectRateSchedule,
  createProjectWorkEntry,
  toggleProjectWorkEntryBillable,
  updateProjectRateSchedule,
} from '../../api';
import { InvoiceTotals } from '../invoices/InvoiceTotals';

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const DEFAULT_TERMS_DAYS = 15;
const money = { align: 'right', headerAlign: 'right' } as const;

const paiseToInput = (paise: number) =>
  paise > 0 ? (paise / 100).toFixed(2).replace(/\.00$/, '') : '';

function isoOf(value: Dayjs | null): string {
  return value && value.isValid() ? value.format('YYYY-MM-DD') : '';
}

const WorkEntriesContext = createContext<ReadonlyMap<string, ProjectWorkEntry>>(new Map());

const WorkEntryRowCheckbox = forwardRef<HTMLButtonElement, GridSlotProps['rowCheckbox']>(
  function WorkEntryRowCheckbox({ slotProps, ...props }, ref) {
    const entriesById = useContext(WorkEntriesContext);
    const entry = entriesById.get(String(props.rowId));
    const entryDescriptor = entry
      ? `${entry.itemName} (${formatQuantity(entry.quantityMilli)} ${entry.unit})`
      : '';
    const label = entry
      ? props.disabled
        ? `${entryDescriptor} unavailable for billing`
        : `Select ${entryDescriptor}`
      : slotProps?.htmlInput?.['aria-label'];
    return (
      <GridRowCheckbox
        ref={ref}
        {...props}
        slotProps={{
          ...slotProps,
          htmlInput: {
            ...slotProps?.htmlInput,
            ...(label ? { 'aria-label': label } : {}),
          },
        }}
      />
    );
  },
);

function RateScheduleDialog({
  open,
  companyId,
  projectId,
  schedule,
  incomeLedgers,
  onClose,
  onSaved,
}: {
  open: boolean;
  companyId: string;
  projectId: string;
  schedule: ProjectRateSchedule | null;
  incomeLedgers: Ledger[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const isEdit = Boolean(schedule);
  const [itemName, setItemName] = useState('');
  const [unit, setUnit] = useState('');
  const [rateText, setRateText] = useState('');
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [taxRate, setTaxRate] = useState<number>(18);
  const [active, setActive] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setItemName(schedule?.itemName ?? '');
    setUnit(schedule?.unit ?? 'Units');
    setRateText(schedule ? paiseToInput(schedule.ratePaise) : '');
    setLedger(
      schedule?.ledgerId ? (incomeLedgers.find((l) => l.id === schedule.ledgerId) ?? null) : null,
    );
    setTaxRate(schedule?.taxRate ?? 18);
    setActive(schedule?.active ?? true);
    setErrors({});
    setSaving(false);
  }, [open, schedule, incomeLedgers]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ratePaise = rupeesToPaise(rateText);
    const input: ProjectRateScheduleInput = {
      itemName,
      unit,
      ratePaise,
      ledgerId: ledger?.id ?? null,
      taxRate,
      active,
    };
    const clientErrors = validateRateSchedule(input);
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      if (schedule) {
        await updateProjectRateSchedule(companyId, projectId, schedule.id, input);
        onSaved(`Updated rate schedule "${input.itemName.trim()}".`);
      } else {
        await createProjectRateSchedule(companyId, projectId, input);
        onSaved(`Added rate schedule "${input.itemName.trim()}".`);
      }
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
    <Dialog
      open={open}
      onClose={() => !saving && onClose()}
      fullWidth
      maxWidth="sm"
      aria-labelledby="rate-schedule-dialog-title"
    >
      <Box component="form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <DialogTitle id="rate-schedule-dialog-title">
          {isEdit ? 'Edit rate schedule' : 'Add rate schedule'}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            <TextField
              label="Item / activity name"
              required
              autoFocus
              fullWidth
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              error={Boolean(errors.itemName)}
              helperText={
                errors.itemName ?? 'For example: Retaining Wall Masonry, Site Supervision'
              }
            />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <Autocomplete
                freeSolo
                options={[...AGREED_RATE_UNIT_SUGGESTIONS]}
                value={unit}
                inputValue={unit}
                onChange={(_, next) => setUnit(next ?? '')}
                onInputChange={(_, next) => setUnit(next)}
                fullWidth
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Unit"
                    required
                    error={Boolean(errors.unit)}
                    helperText={errors.unit ?? 'Units, Days, Hours, Sq.m, Cu.m…'}
                  />
                )}
              />
              <TextField
                label="Agreed rate (₹)"
                required
                fullWidth
                value={rateText}
                onChange={(e) => setRateText(e.target.value)}
                slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
                error={Boolean(errors.ratePaise)}
                helperText={errors.ratePaise}
              />
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <Autocomplete
                options={incomeLedgers}
                value={ledger}
                onChange={(_, next) => setLedger(next)}
                getOptionLabel={(option) => option.name}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                fullWidth
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Default income ledger"
                    error={Boolean(errors.ledgerId)}
                    helperText={errors.ledgerId ?? 'Optional default for agreed-rate invoices'}
                  />
                )}
              />
              <TextField
                select
                label="Default GST (%)"
                value={taxRate}
                onChange={(e) => setTaxRate(Number(e.target.value))}
                error={Boolean(errors.taxRate)}
                helperText={errors.taxRate}
                sx={{ minWidth: { sm: 160 } }}
              >
                {GST_RATES.map((rate) => (
                  <MenuItem key={rate} value={rate}>
                    {rate}%
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
            {isEdit && (
              <FormControlLabel
                control={<Switch checked={active} onChange={(e) => setActive(e.target.checked)} />}
                label="Active"
              />
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {isEdit ? 'Save schedule' : 'Add schedule'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function WorkEntryDialog({
  open,
  companyId,
  project,
  schedules,
  onClose,
  onSaved,
}: {
  open: boolean;
  companyId: string;
  project: ProjectDetail;
  schedules: ProjectRateSchedule[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const activeSchedules = useMemo(() => schedules.filter((s) => s.active), [schedules]);
  const openSites = useMemo(
    () => project.sites.filter((site) => site.status !== 'closed'),
    [project.sites],
  );
  const [rateScheduleId, setRateScheduleId] = useState('');
  const [workDate, setWorkDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [siteId, setSiteId] = useState('');
  const [quantityText, setQuantityText] = useState('');
  const [description, setDescription] = useState('');
  const [isBillable, setIsBillable] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRateScheduleId(activeSchedules.length === 1 ? activeSchedules[0]!.id : '');
    setWorkDate(dayjs(todayInIndia()));
    setSiteId(openSites.length === 1 ? openSites[0]!.id : '');
    setQuantityText('');
    setDescription('');
    setIsBillable(true);
    setErrors({});
    setSaving(false);
  }, [open, activeSchedules, openSites]);

  const selectedSchedule = activeSchedules.find((s) => s.id === rateScheduleId) ?? null;
  const quantityMilli = parseQuantity(quantityText);
  const previewAmountPaise =
    selectedSchedule && Number.isSafeInteger(quantityMilli) && quantityMilli > 0
      ? agreedRateAmountPaise(quantityMilli, selectedSchedule.ratePaise)
      : 0;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input: ProjectWorkEntryInput = {
      rateScheduleId,
      siteId: siteId || null,
      workDate: isoOf(workDate),
      description,
      quantityMilli,
      isBillable,
    };
    const clientErrors = validateWorkEntry(input, schedules, project.sites, {
      projectStatus: project.status,
    });
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      await createProjectWorkEntry(companyId, project.id, input);
      onSaved(
        isBillable ? 'Work entry recorded as draft.' : 'Non-billable work entry recorded as draft.',
      );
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
    <Dialog
      open={open}
      onClose={() => !saving && onClose()}
      fullWidth
      maxWidth="sm"
      aria-labelledby="work-entry-dialog-title"
    >
      <Box component="form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <DialogTitle id="work-entry-dialog-title">Record work entry</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            <TextField
              select
              label="Rate schedule"
              required
              fullWidth
              value={rateScheduleId}
              onChange={(e) => setRateScheduleId(e.target.value)}
              error={Boolean(errors.rateScheduleId)}
              helperText={errors.rateScheduleId}
            >
              {activeSchedules.map((s) => (
                <MenuItem key={s.id} value={s.id}>
                  {`${s.itemName} (${formatPaise(s.ratePaise)} / ${s.unit})`}
                </MenuItem>
              ))}
            </TextField>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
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
                fullWidth
                value={siteId}
                onChange={(e) => setSiteId(e.target.value)}
                error={Boolean(errors.siteId)}
                helperText={errors.siteId}
              >
                <MenuItem value="">Project-wide (no site)</MenuItem>
                {openSites.map((site) => (
                  <MenuItem key={site.id} value={site.id}>
                    {`${site.code} · ${site.name}`}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={2}
              sx={{ alignItems: 'center' }}
            >
              <TextField
                label="Quantity"
                required
                fullWidth
                value={quantityText}
                onChange={(e) => setQuantityText(e.target.value)}
                slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
                error={Boolean(errors.quantityMilli)}
                helperText={
                  errors.quantityMilli ??
                  (selectedSchedule
                    ? `In ${selectedSchedule.unit} at ${formatPaise(selectedSchedule.ratePaise)} per ${selectedSchedule.unit}`
                    : 'Enter approved units, days or hours')
                }
              />
              <Box sx={{ minWidth: { xs: 0, sm: 180 }, textAlign: { sm: 'right' } }}>
                <Typography variant="caption" color="text.secondary" component="p">
                  Pre-tax amount
                </Typography>
                <Typography
                  variant="subtitle1"
                  fontWeight={600}
                  aria-label="Pre-tax work amount"
                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatPaise(previewAmountPaise)}
                </Typography>
              </Box>
            </Stack>
            <TextField
              label="Description"
              fullWidth
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              error={Boolean(errors.description)}
              helperText={errors.description ?? 'Optional measurement / log reference'}
            />
            <FormControlLabel
              control={
                <Checkbox checked={isBillable} onChange={(e) => setIsBillable(e.target.checked)} />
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
            Save work entry
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function AgreedRateBillingDialog({
  open,
  companyId,
  companyStateCode,
  project,
  selectedEntries,
  customers,
  incomeLedgers,
  onClose,
  onCreated,
}: {
  open: boolean;
  companyId: string;
  companyStateCode: string;
  project: ProjectDetail;
  selectedEntries: ProjectWorkEntry[];
  customers: Party[];
  incomeLedgers: Ledger[];
  onClose: () => void;
  onCreated: (invoice: Invoice) => void;
}) {
  const projectClient = useMemo(
    () => (project.clientId ? (customers.find((c) => c.id === project.clientId) ?? null) : null),
    [customers, project.clientId],
  );
  const [customer, setCustomer] = useState<Party | null>(null);
  const [incomeLedger, setIncomeLedger] = useState<Ledger | null>(null);
  const [taxRateChoice, setTaxRateChoice] = useState<string>('18');
  const [invoiceDate, setInvoiceDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [dueDate, setDueDate] = useState<Dayjs | null>(
    dayjs(dueDateFor(todayInIndia(), DEFAULT_TERMS_DAYS)),
  );
  const [dueEdited, setDueEdited] = useState(false);
  const [placeOfSupply, setPlaceOfSupply] = useState(companyStateCode || INDIAN_STATES[0].code);
  const [narration, setNarration] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const hasMixedScheduleTaxes = useMemo(() => {
    const rates = new Set(selectedEntries.map((entry) => entry.defaultTaxRate));
    return rates.size > 1;
  }, [selectedEntries]);

  const allHaveScheduleLedger = useMemo(
    () =>
      selectedEntries.length > 0 &&
      selectedEntries.every((entry) => Boolean(entry.defaultLedgerId)),
    [selectedEntries],
  );

  useEffect(() => {
    if (!open) return;
    const today = todayInIndia();
    const resolvedCustomer = projectClient;
    const terms = resolvedCustomer?.paymentTermsDays ?? DEFAULT_TERMS_DAYS;
    const distinctLedgerIds = [
      ...new Set(selectedEntries.map((e) => e.defaultLedgerId).filter(Boolean)),
    ];
    const defaultLedger =
      distinctLedgerIds.length === 1 && selectedEntries.every((e) => e.defaultLedgerId)
        ? (incomeLedgers.find((l) => l.id === distinctLedgerIds[0]) ?? null)
        : null;
    const distinctTaxes = [...new Set(selectedEntries.map((e) => e.defaultTaxRate))];

    setCustomer(resolvedCustomer);
    setIncomeLedger(defaultLedger);
    setTaxRateChoice(distinctTaxes.length === 1 ? String(distinctTaxes[0]!) : 'default');
    setInvoiceDate(dayjs(today));
    setDueDate(dayjs(dueDateFor(today, terms)));
    setDueEdited(false);
    setPlaceOfSupply(resolvedCustomer?.stateCode || companyStateCode || INDIAN_STATES[0].code);
    setNarration('');
    setErrors({});
    setSubmitError(null);
    setSaving(false);
  }, [open, projectClient, selectedEntries, incomeLedgers, companyStateCode]);

  const effectiveCustomer = projectClient ?? customer;
  const interState = isInterState(companyStateCode, placeOfSupply);
  const taxOverride = taxRateChoice === 'default' ? null : Number(taxRateChoice);
  const preview = useMemo(
    () =>
      buildAgreedRateBillingPreview(selectedEntries, {
        incomeLedgerId: incomeLedger?.id ?? null,
        taxRate: taxOverride,
        interState,
      }),
    [selectedEntries, incomeLedger?.id, taxOverride, interState],
  );
  const previewTotals = useMemo(
    () =>
      invoiceTotals(
        preview.lines.map((line) => ({
          quantityMilli: line.quantityMilli,
          ratePaise: line.ratePaise,
          taxRate: (GST_RATES as readonly number[]).includes(line.taxRate) ? line.taxRate : 0,
        })),
        interState,
      ),
    [preview.lines, interState],
  );

  function handleInvoiceDateChange(next: Dayjs | null) {
    setInvoiceDate(next);
    if (!dueEdited && next?.isValid()) {
      const iso = next.format('YYYY-MM-DD') as IsoDate;
      setDueDate(dayjs(dueDateFor(iso, effectiveCustomer?.paymentTermsDays ?? DEFAULT_TERMS_DAYS)));
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;

    const payload: AgreedRateBillingInput = {
      workEntryIds: selectedEntries.map((entry) => entry.id),
      partyId: project.clientId ?? customer?.id ?? null,
      incomeLedgerId: incomeLedger?.id ?? null,
      taxRate: taxOverride,
      invoiceDate: isoOf(invoiceDate),
      dueDate: isoOf(dueDate),
      placeOfSupply,
      narration: narration.trim(),
    };

    const validation = validateAgreedRateBilling(
      selectedEntries,
      payload,
      { id: project.id, clientId: project.clientId },
      { interState },
    );

    if (Object.keys(validation.fieldErrors).length > 0 || !validation.invoiceInput) {
      setErrors(validation.fieldErrors);
      setSubmitError(
        validation.conflictMessage ??
          validation.fieldErrors.workEntryIds ??
          validation.fieldErrors.partyId ??
          validation.fieldErrors.incomeLedgerId ??
          'Check the billing details and try again.',
      );
      return;
    }

    setErrors({});
    setSubmitError(null);
    setSaving(true);
    try {
      const created = await createAgreedRateInvoice(companyId, project.id, payload);
      onCreated(created);
    } catch (caught) {
      if (caught instanceof ApiError) {
        setErrors(caught.fieldErrors);
        setSubmitError(caught.message);
      } else {
        setSubmitError(UNREACHABLE_MESSAGE);
      }
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={() => !saving && onClose()}
      maxWidth="md"
      fullWidth
      aria-labelledby="agreed-rate-billing-title"
    >
      <Box component="form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <DialogTitle id="agreed-rate-billing-title">Create agreed-rate invoice</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5}>
            <Typography variant="body2" color="text.secondary">
              Approved billable work entries are billed at their contract schedule rates (quantity ×
              rate pre-tax), with GST calculated separately. Selected work entries are locked to the
              resulting invoice.
            </Typography>

            {incomeLedgers.length === 0 && (
              <Alert severity="warning">
                Create an active income ledger under Chart of accounts before billing.
              </Alert>
            )}
            {submitError && <Alert severity="error">{submitError}</Alert>}

            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={2}
                sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
              >
                <Stack spacing={0.5}>
                  <Typography variant="caption" color="text.secondary">
                    Client
                  </Typography>
                  <Typography variant="subtitle1" fontWeight={600}>
                    {project.clientName ??
                      (customer ? partyLabel(customer) : 'Choose a customer below')}
                  </Typography>
                </Stack>
                <Stack spacing={0.5}>
                  <Typography variant="caption" color="text.secondary">
                    Project
                  </Typography>
                  <Typography variant="body1">{projectLabel(project)}</Typography>
                </Stack>
                <Stack spacing={0.5} sx={{ alignItems: { sm: 'flex-end' } }}>
                  <Typography variant="caption" color="text.secondary">
                    Pre-tax work value
                  </Typography>
                  <Typography
                    variant="h6"
                    fontWeight={700}
                    color="primary.main"
                    aria-label="Pre-tax work value"
                  >
                    {formatPaise(preview.subtotalPaise)}
                  </Typography>
                </Stack>
              </Stack>
            </Paper>

            <Grid container spacing={2}>
              {!project.clientId && (
                <Grid size={{ xs: 12 }}>
                  <Autocomplete
                    options={customers}
                    value={customer}
                    onChange={(_, next) => {
                      setCustomer(next);
                      if (next?.stateCode) setPlaceOfSupply(next.stateCode);
                      if (!dueEdited && next && invoiceDate?.isValid()) {
                        setDueDate(
                          dayjs(
                            dueDateFor(
                              isoOf(invoiceDate),
                              next.paymentTermsDays ?? DEFAULT_TERMS_DAYS,
                            ),
                          ),
                        );
                      }
                    }}
                    getOptionLabel={(party) => partyLabel(party)}
                    isOptionEqualToValue={(a, b) => a.id === b.id}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Client"
                        required
                        error={Boolean(errors.partyId)}
                        helperText={errors.partyId}
                      />
                    )}
                  />
                </Grid>
              )}

              <Grid size={{ xs: 12, sm: 6 }}>
                <Autocomplete
                  options={incomeLedgers}
                  value={incomeLedger}
                  onChange={(_, next) => setIncomeLedger(next)}
                  getOptionLabel={(ledger) => ledger.name}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Income ledger"
                      required={!allHaveScheduleLedger}
                      error={Boolean(errors.incomeLedgerId)}
                      helperText={
                        errors.incomeLedgerId ??
                        (allHaveScheduleLedger
                          ? 'Optional override; defaults to each rate schedule’s ledger'
                          : 'Required when a schedule has no default ledger')
                      }
                    />
                  )}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 3 }}>
                <TextField
                  select
                  label="Place of supply"
                  value={placeOfSupply}
                  onChange={(e) => setPlaceOfSupply(e.target.value)}
                  error={Boolean(errors.placeOfSupply)}
                  helperText={errors.placeOfSupply}
                  fullWidth
                >
                  {INDIAN_STATES.map((state) => (
                    <MenuItem key={state.code} value={state.code}>
                      {state.code} · {state.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              <Grid size={{ xs: 12, sm: 3 }}>
                <TextField
                  select
                  label="GST rate"
                  value={taxRateChoice}
                  onChange={(e) => setTaxRateChoice(e.target.value)}
                  error={Boolean(errors.taxRate)}
                  helperText={errors.taxRate ?? 'Calculated separately'}
                  fullWidth
                >
                  {hasMixedScheduleTaxes && <MenuItem value="default">Schedule default</MenuItem>}
                  {GST_RATES.map((rate) => (
                    <MenuItem key={rate} value={String(rate)}>
                      {rate}%
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              <Grid size={{ xs: 12, sm: 4 }}>
                <DatePicker
                  label="Invoice date"
                  value={invoiceDate}
                  onChange={handleInvoiceDateChange}
                  format="DD/MM/YYYY"
                  slotProps={{
                    textField: {
                      required: true,
                      fullWidth: true,
                      error: Boolean(errors.invoiceDate),
                      helperText: errors.invoiceDate,
                    },
                  }}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 4 }}>
                <DatePicker
                  label="Due date"
                  value={dueDate}
                  onChange={(next) => {
                    setDueEdited(true);
                    setDueDate(next);
                  }}
                  format="DD/MM/YYYY"
                  slotProps={{
                    textField: {
                      required: true,
                      fullWidth: true,
                      error: Boolean(errors.dueDate),
                      helperText: errors.dueDate,
                    },
                  }}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField
                  label="Narration"
                  value={narration}
                  onChange={(e) => setNarration(e.target.value)}
                  error={Boolean(errors.narration)}
                  helperText={errors.narration}
                  placeholder="Agreed-rate progress billing"
                  fullWidth
                />
              </Grid>
            </Grid>

            <TableContainer component={Paper} variant="outlined">
              <Table size="small" aria-label="Selected work entries to invoice">
                <TableHead>
                  <TableRow>
                    <TableCell>Date</TableCell>
                    <TableCell>Item / activity</TableCell>
                    <TableCell align="right">Quantity</TableCell>
                    <TableCell align="right">Rate</TableCell>
                    <TableCell align="right">Pre-tax amount</TableCell>
                    <TableCell align="right">GST</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {preview.lines.map((line) => (
                    <TableRow key={line.workEntryId}>
                      <TableCell>{formatIsoDate(line.workDate)}</TableCell>
                      <TableCell>{line.description}</TableCell>
                      <TableCell align="right">
                        {`${formatQuantity(line.quantityMilli)} ${line.unit}`}
                      </TableCell>
                      <TableCell align="right">{formatPaise(line.ratePaise)}</TableCell>
                      <TableCell align="right">{formatPaise(line.amountPaise)}</TableCell>
                      <TableCell align="right">
                        {`${formatPaise(line.taxPaise)} (${line.taxRate}%)`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={4} align="right">
                      <Typography variant="subtitle2">Pre-tax invoice subtotal</Typography>
                    </TableCell>
                    <TableCell align="right">
                      <Typography variant="subtitle2" aria-label="Pre-tax invoice subtotal">
                        {formatPaise(preview.subtotalPaise)}
                      </Typography>
                    </TableCell>
                    <TableCell align="right">
                      <Typography variant="subtitle2">{formatPaise(preview.taxPaise)}</Typography>
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </TableContainer>

            <InvoiceTotals totals={previewTotals} interState={interState} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={saving || selectedEntries.length === 0 || incomeLedgers.length === 0}
          >
            {saving ? 'Creating invoice...' : 'Create invoice'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

export function AgreedRateSection({
  companyId,
  project,
  customers,
  incomeLedgers,
  companyStateCode,
  canEdit,
  canApprove,
  canBill,
  onUpdated,
}: {
  companyId: string;
  project: ProjectDetail;
  customers: Party[];
  incomeLedgers: Ledger[];
  companyStateCode: string;
  canEdit: boolean;
  canApprove: boolean;
  canBill: boolean;
  onUpdated: () => void;
}) {
  const navigate = useNavigate();
  const schedules = useMemo(
    () => sortRateSchedules(project.rateSchedules ?? []),
    [project.rateSchedules],
  );
  const workEntries = useMemo(
    () => sortWorkEntries(project.workEntries ?? []),
    [project.workEntries],
  );
  const activeSchedules = useMemo(() => schedules.filter((s) => s.active), [schedules]);

  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<ProjectRateSchedule | null>(null);
  const [workDialogOpen, setWorkDialogOpen] = useState(false);
  const [billingDialogOpen, setBillingDialogOpen] = useState(false);
  const [workView, setWorkView] = useState<'all' | 'ready_to_bill' | 'non_billable'>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyEntryId, setBusyEntryId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const apiRef = useGridApiRef();

  const entriesById = useMemo(
    () => new Map(workEntries.map((entry) => [entry.id, entry])),
    [workEntries],
  );
  const eligibleEntries = useMemo(
    () => workEntries.filter(isWorkEntryEligibleForBilling),
    [workEntries],
  );
  const nonBillableEntries = useMemo(
    () => workEntries.filter((entry) => !entry.isBillable),
    [workEntries],
  );
  const visibleWorkEntries = useMemo(() => {
    if (workView === 'ready_to_bill') return eligibleEntries;
    if (workView === 'non_billable') return nonBillableEntries;
    return workEntries;
  }, [eligibleEntries, nonBillableEntries, workEntries, workView]);
  const selectedEntries = useMemo(() => {
    const idSet = new Set(selectedIds);
    return eligibleEntries.filter((entry) => idSet.has(entry.id));
  }, [eligibleEntries, selectedIds]);
  const selectedSubtotalPaise = useMemo(
    () => selectedEntries.reduce((sum, entry) => sum + entry.amountPaise, 0),
    [selectedEntries],
  );

  function clearSelection() {
    setSelectedIds([]);
    apiRef.current?.setRowSelectionModel({ type: 'include', ids: new Set() });
  }

  function handleSelectionModelChange(model: GridRowSelectionModel) {
    const eligibleIdSet = new Set(eligibleEntries.map((entry) => entry.id));
    if (model.type === 'include') {
      setSelectedIds([...model.ids].map(String).filter((id) => eligibleIdSet.has(id)));
      return;
    }
    setSelectedIds(eligibleEntries.map((entry) => entry.id).filter((id) => !model.ids.has(id)));
  }

  async function handleApprove(entry: ProjectWorkEntry) {
    setBusyEntryId(entry.id);
    try {
      await approveProjectWorkEntry(companyId, project.id, entry.id);
      setToast(
        `Approved ${entry.itemName} (${formatQuantity(entry.quantityMilli)} ${entry.unit}).`,
      );
      onUpdated();
    } catch (caught) {
      setToast(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setBusyEntryId(null);
    }
  }

  async function handleToggleBillable(entry: ProjectWorkEntry) {
    setBusyEntryId(entry.id);
    try {
      await toggleProjectWorkEntryBillable(companyId, project.id, entry.id, !entry.isBillable);
      if (entry.isBillable) {
        setSelectedIds((prev) => prev.filter((id) => id !== entry.id));
      }
      setToast(
        entry.isBillable
          ? `Marked ${entry.itemName} as non-billable.`
          : `Marked ${entry.itemName} as billable.`,
      );
      onUpdated();
    } catch (caught) {
      setToast(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setBusyEntryId(null);
    }
  }

  const workColumns: GridColDef<ProjectWorkEntry>[] = [
    {
      field: 'workDate',
      headerName: 'Date',
      width: 110,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    { field: 'itemName', headerName: 'Schedule / activity', flex: 1, minWidth: 165 },
    {
      field: 'description',
      headerName: 'Description',
      flex: 1,
      minWidth: 150,
      valueGetter: (_v, row) => row.description || '—',
    },
    {
      field: 'siteCode',
      headerName: 'Site',
      width: 120,
      valueGetter: (_v, row) =>
        row.siteCode ? `${row.siteCode} · ${row.siteName}` : 'Project-wide',
    },
    { field: 'unit', headerName: 'Unit', width: 85 },
    {
      field: 'quantityMilli',
      headerName: 'Quantity',
      ...money,
      width: 100,
      valueFormatter: (value: number) => formatQuantity(value ?? 0),
    },
    {
      field: 'ratePaise',
      headerName: 'Rate',
      ...money,
      width: 120,
      valueFormatter: (value: number) => formatPaise(value ?? 0),
    },
    {
      field: 'amountPaise',
      headerName: 'Pre-tax amount',
      ...money,
      width: 140,
      valueFormatter: (value: number) => formatPaise(value ?? 0),
    },
    {
      field: 'isBillable',
      headerName: 'Billable',
      width: 125,
      renderCell: ({ row }) => (
        <Chip
          size="small"
          color={row.isBillable ? 'success' : 'default'}
          variant="outlined"
          label={row.isBillable ? 'Billable' : 'Non-billable'}
        />
      ),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 160,
      renderCell: ({ row }) =>
        row.billedInvoiceId && row.billedInvoiceNumber ? (
          <Chip
            component={RouterLink}
            to={`/c/${companyId}/invoices/${row.billedInvoiceId}`}
            clickable
            onClick={(event) => event.stopPropagation()}
            size="small"
            color="info"
            variant="outlined"
            label={`Billed (${row.billedInvoiceNumber})`}
          />
        ) : (
          <Chip
            size="small"
            color={row.status === 'approved' ? 'success' : 'warning'}
            variant={row.status === 'approved' ? 'filled' : 'outlined'}
            label={WORK_ENTRY_STATUS_LABELS[row.status]}
          />
        ),
    },
    ...(canApprove || (canEdit && project.status !== 'closed')
      ? ([
          {
            field: 'actions',
            headerName: 'Actions',
            width: 210,
            sortable: false,
            filterable: false,
            renderCell: ({ row }) => (
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', height: '100%' }}>
                {row.status === 'draft' && canApprove && (
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={busyEntryId !== null}
                    aria-label={`Approve ${row.itemName} (${formatQuantity(row.quantityMilli)} ${row.unit})`}
                    onClick={(event) => {
                      event.stopPropagation();
                      void handleApprove(row);
                    }}
                  >
                    Approve
                  </Button>
                )}
                {!row.billedInvoiceId && canEdit && project.status !== 'closed' && (
                  <Button
                    size="small"
                    variant="text"
                    disabled={busyEntryId !== null}
                    aria-label={`${row.isBillable ? 'Mark non-billable' : 'Mark billable'} ${row.itemName} (${formatQuantity(row.quantityMilli)} ${row.unit})`}
                    onClick={(event) => {
                      event.stopPropagation();
                      void handleToggleBillable(row);
                    }}
                  >
                    {row.isBillable ? 'Mark non-billable' : 'Mark billable'}
                  </Button>
                )}
              </Stack>
            ),
          },
        ] satisfies GridColDef<ProjectWorkEntry>[])
      : []),
  ];

  const isOpen = project.status !== 'closed';

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby="agreed-rate-heading"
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
        <Box>
          <Typography variant="h6" component="h2" id="agreed-rate-heading">
            Agreed-rate schedules &amp; billing
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Contract rate schedules by unit, day or hour. Approve billable work entries to create
            agreed-rate client invoices.
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          {canEdit && isOpen && (
            <>
              <Button
                variant="outlined"
                size="small"
                startIcon={<AddIcon />}
                onClick={() => {
                  setEditingSchedule(null);
                  setScheduleDialogOpen(true);
                }}
              >
                Add rate schedule
              </Button>
              <Button
                variant="outlined"
                size="small"
                startIcon={<AddIcon />}
                disabled={activeSchedules.length === 0}
                onClick={() => setWorkDialogOpen(true)}
              >
                Record work
              </Button>
            </>
          )}
          {canBill && (
            <Button
              variant="contained"
              size="small"
              startIcon={<ReceiptLongOutlinedIcon />}
              disabled={selectedEntries.length === 0}
              onClick={() => setBillingDialogOpen(true)}
            >
              Create agreed-rate invoice
            </Button>
          )}
        </Stack>
      </Stack>

      <Box sx={{ px: 3, pb: 2 }}>
        <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
          Rate schedules
        </Typography>
        {schedules.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            No rate schedules configured for this project yet.
          </Typography>
        ) : (
          <TableContainer>
            <Table size="small" aria-label="Rate schedules">
              <TableHead>
                <TableRow>
                  <TableCell>Item / activity</TableCell>
                  <TableCell>Unit</TableCell>
                  <TableCell align="right">Agreed rate</TableCell>
                  <TableCell>Default ledger</TableCell>
                  <TableCell align="right">Default GST</TableCell>
                  <TableCell>Status</TableCell>
                  {canEdit && isOpen && <TableCell align="right">Actions</TableCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {schedules.map((schedule) => (
                  <TableRow key={schedule.id}>
                    <TableCell>{schedule.itemName}</TableCell>
                    <TableCell>{schedule.unit}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatPaise(schedule.ratePaise)}
                    </TableCell>
                    <TableCell>{schedule.ledgerName ?? '—'}</TableCell>
                    <TableCell align="right">{schedule.taxRate}%</TableCell>
                    <TableCell>
                      <Chip
                        size="small"
                        color={schedule.active ? 'success' : 'default'}
                        variant="outlined"
                        label={schedule.active ? 'Active' : 'Inactive'}
                      />
                    </TableCell>
                    {canEdit && isOpen && (
                      <TableCell align="right">
                        <IconButton
                          size="small"
                          aria-label={`Edit schedule ${schedule.itemName}`}
                          onClick={() => {
                            setEditingSchedule(schedule);
                            setScheduleDialogOpen(true);
                          }}
                        >
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Box>

      <Box sx={{ pb: 2 }}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1}
          sx={{
            px: 3,
            py: 1.5,
            borderTop: 1,
            borderBottom: 1,
            borderColor: 'divider',
            alignItems: { sm: 'center' },
            justifyContent: 'space-between',
            bgcolor: 'background.default',
          }}
        >
          <Typography variant="subtitle2" component="h3">
            Work entries
          </Typography>
          {canBill && (
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              {selectedEntries.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  Select approved billable work entries to create an agreed-rate invoice.
                </Typography>
              ) : (
                <>
                  <Typography variant="body2">
                    {selectedEntries.length} {selectedEntries.length === 1 ? 'entry' : 'entries'}{' '}
                    selected · Pre-tax{' '}
                    <Typography
                      component="span"
                      variant="body2"
                      fontWeight={700}
                      aria-label="Selected agreed-rate subtotal"
                    >
                      {formatPaise(selectedSubtotalPaise)}
                    </Typography>
                  </Typography>
                  <Button size="small" onClick={clearSelection}>
                    Clear selection
                  </Button>
                </>
              )}
            </Stack>
          )}
        </Stack>

        <Box sx={{ borderBottom: 1, borderColor: 'divider', px: 2 }}>
          <Tabs
            value={workView}
            onChange={(_event, next: 'all' | 'ready_to_bill' | 'non_billable') => setWorkView(next)}
            aria-label="Work entry views"
            variant="scrollable"
            scrollButtons="auto"
            allowScrollButtonsMobile
          >
            <Tab value="all" label={`All entries (${workEntries.length})`} />
            <Tab value="ready_to_bill" label={`Ready to bill (${eligibleEntries.length})`} />
            <Tab value="non_billable" label={`Non-billable (${nonBillableEntries.length})`} />
          </Tabs>
        </Box>

        <WorkEntriesContext.Provider value={entriesById}>
          <DataGrid
            apiRef={apiRef}
            aria-label="Work entries"
            rows={visibleWorkEntries}
            columns={workColumns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            checkboxSelection={canBill && workView !== 'non_billable'}
            isRowSelectable={(params) => isWorkEntryEligibleForBilling(params.row)}
            onRowSelectionModelChange={handleSelectionModelChange}
            slots={{ rowCheckbox: WorkEntryRowCheckbox }}
            hideFooter={visibleWorkEntries.length <= 50}
            localeText={{
              noRowsLabel:
                workView === 'ready_to_bill'
                  ? 'No approved billable work entries ready to bill.'
                  : workView === 'non_billable'
                    ? 'No non-billable work entries on this project.'
                    : 'No agreed-rate work entries recorded yet.',
            }}
            sx={{ border: 0 }}
          />
        </WorkEntriesContext.Provider>
      </Box>

      <RateScheduleDialog
        open={scheduleDialogOpen}
        companyId={companyId}
        projectId={project.id}
        schedule={editingSchedule}
        incomeLedgers={incomeLedgers}
        onClose={() => {
          setScheduleDialogOpen(false);
          setEditingSchedule(null);
        }}
        onSaved={(message) => {
          setScheduleDialogOpen(false);
          setEditingSchedule(null);
          setToast(message);
          onUpdated();
        }}
      />

      <WorkEntryDialog
        open={workDialogOpen}
        companyId={companyId}
        project={project}
        schedules={schedules}
        onClose={() => setWorkDialogOpen(false)}
        onSaved={(message) => {
          setWorkDialogOpen(false);
          setToast(message);
          onUpdated();
        }}
      />

      <AgreedRateBillingDialog
        open={billingDialogOpen}
        companyId={companyId}
        companyStateCode={companyStateCode}
        project={project}
        selectedEntries={selectedEntries}
        customers={customers}
        incomeLedgers={incomeLedgers}
        onClose={() => setBillingDialogOpen(false)}
        onCreated={(invoice) => {
          setBillingDialogOpen(false);
          clearSelection();
          navigate(`/c/${companyId}/invoices/${invoice.id}`);
        }}
      />

      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={4000}
        onClose={() => setToast('')}
        message={toast}
      />
    </Paper>
  );
}
