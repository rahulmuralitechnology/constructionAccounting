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
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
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
  buildMilestoneBillingPreview,
  calculateMilestoneAmountPaise,
  dueDateFor,
  formatIsoDate,
  formatMilestonePercentage,
  formatPaise,
  GST_RATES,
  INDIAN_STATES,
  invoiceTotals,
  isInterState,
  isMilestoneEligibleForBilling,
  MAX_MILESTONE_PERCENTAGE_BP,
  MILESTONE_STATUS_LABELS,
  parseMilestonePercentage,
  partyLabel,
  projectLabel,
  QUANTITY_SCALE,
  sortMilestones,
  summarizeProjectMilestones,
  todayInIndia,
  validateMilestone,
  validateMilestoneBilling,
  validateMilestoneClaim,
  type Invoice,
  type IsoDate,
  type Ledger,
  type MilestoneBillingInput,
  type Party,
  type ProjectDetail,
  type ProjectMilestone,
  type ProjectMilestoneInput,
} from '@ledgerworks/domain';
import {
  ApiError,
  approveProjectMilestone,
  createMilestoneInvoice,
  createProjectMilestone,
  submitProjectMilestoneClaim,
  updateProjectMilestone,
} from '../../api';
import { InvoiceTotals } from '../invoices/InvoiceTotals';

const UNREACHABLE_MESSAGE =
  'Could not reach the LedgerWorks server. Check your connection and try again.';

const DEFAULT_TERMS_DAYS = 15;
const money = { align: 'right', headerAlign: 'right' } as const;

function isoOf(value: Dayjs | null): string {
  return value && value.isValid() ? value.format('YYYY-MM-DD') : '';
}

function pctBpToInput(bp: number): string {
  if (!Number.isFinite(bp) || bp <= 0) return '';
  return (bp / 100).toFixed(2).replace(/\.?0+$/, '');
}

const MilestonesContext = createContext<ReadonlyMap<string, ProjectMilestone>>(new Map());

const MilestoneRowCheckbox = forwardRef<HTMLButtonElement, GridSlotProps['rowCheckbox']>(
  function MilestoneRowCheckbox({ slotProps, ...props }, ref) {
    const milestonesById = useContext(MilestonesContext);
    const milestone = milestonesById.get(String(props.rowId));
    const label = milestone
      ? props.disabled
        ? `${milestone.title} unavailable for billing`
        : `Select ${milestone.title}`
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

function SummaryMetric({
  label,
  value,
  ariaLabel,
  emphasis = false,
}: {
  label: string;
  value: string;
  ariaLabel: string;
  emphasis?: boolean;
}) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" component="p">
        {label}
      </Typography>
      <Typography
        variant={emphasis ? 'subtitle1' : 'body1'}
        fontWeight={emphasis ? 700 : 600}
        color={emphasis ? 'primary.main' : 'text.primary'}
        aria-label={ariaLabel}
        sx={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {value}
      </Typography>
    </Box>
  );
}

function MilestoneDialog({
  open,
  companyId,
  project,
  milestones,
  milestone,
  onClose,
  onSaved,
}: {
  open: boolean;
  companyId: string;
  project: ProjectDetail;
  milestones: ProjectMilestone[];
  milestone: ProjectMilestone | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const isEdit = Boolean(milestone);
  const [title, setTitle] = useState('');
  const [percentageText, setPercentageText] = useState('');
  const [dueDate, setDueDate] = useState<Dayjs | null>(null);
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(milestone?.title ?? '');
    setPercentageText(milestone ? pctBpToInput(milestone.percentageBp) : '');
    setDueDate(milestone?.dueDate ? dayjs(milestone.dueDate) : null);
    setDescription(milestone?.description ?? '');
    setErrors({});
    setSaving(false);
  }, [open, milestone]);

  const parsedPctBp = parseMilestonePercentage(percentageText);
  const otherAllocatedBp = useMemo(
    () =>
      milestones.filter((m) => m.id !== milestone?.id).reduce((sum, m) => sum + m.percentageBp, 0),
    [milestones, milestone?.id],
  );
  const remainingBp = Math.max(0, MAX_MILESTONE_PERCENTAGE_BP - otherAllocatedBp);
  const previewAmountPaise =
    Number.isSafeInteger(parsedPctBp) &&
    parsedPctBp > 0 &&
    parsedPctBp <= MAX_MILESTONE_PERCENTAGE_BP
      ? calculateMilestoneAmountPaise(project.contractValuePaise, parsedPctBp)
      : 0;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalidDueDate = dueDate !== null && !dueDate.isValid();
    if (invalidDueDate) {
      setErrors({ dueDate: 'Enter a valid due date.' });
      return;
    }
    const input: ProjectMilestoneInput = {
      title,
      description,
      percentageBp: parsedPctBp,
      dueDate: dueDate ? (isoOf(dueDate) as IsoDate) : null,
    };
    const clientErrors = validateMilestone(input, milestones, {
      editingId: milestone?.id,
      projectStatus: project.status,
    });
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      if (milestone) {
        await updateProjectMilestone(companyId, project.id, milestone.id, input);
        onSaved(`Updated milestone "${input.title.trim()}".`);
      } else {
        await createProjectMilestone(companyId, project.id, input);
        onSaved(`Added milestone "${input.title.trim()}".`);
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
      aria-labelledby="milestone-dialog-title"
    >
      <Box component="form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <DialogTitle id="milestone-dialog-title">
          {isEdit ? 'Edit milestone' : 'Add milestone'}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            <TextField
              label="Milestone title"
              required
              autoFocus
              fullWidth
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              error={Boolean(errors.title)}
              helperText={errors.title ?? 'For example: Foundation & Plinth Completion'}
            />
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={2}
              sx={{ alignItems: 'center' }}
            >
              <TextField
                label="Percentage (%)"
                required
                fullWidth
                value={percentageText}
                onChange={(e) => setPercentageText(e.target.value)}
                slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
                error={Boolean(errors.percentageBp)}
                helperText={
                  errors.percentageBp ??
                  `${formatMilestonePercentage(remainingBp)} unallocated out of 100%`
                }
              />
              <Box sx={{ minWidth: 190, textAlign: { sm: 'right' } }}>
                <Typography variant="caption" color="text.secondary" component="p">
                  Milestone amount
                </Typography>
                <Typography
                  variant="subtitle1"
                  fontWeight={600}
                  aria-label="Computed milestone amount"
                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatPaise(previewAmountPaise)}
                </Typography>
              </Box>
            </Stack>
            <DatePicker
              label="Due date"
              value={dueDate}
              onChange={setDueDate}
              format="DD/MM/YYYY"
              slotProps={{
                field: { clearable: true },
                textField: {
                  fullWidth: true,
                  error: Boolean(errors.dueDate),
                  helperText: errors.dueDate ?? 'Optional target completion date',
                },
              }}
            />
            <TextField
              label="Description"
              fullWidth
              multiline
              minRows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              error={Boolean(errors.description)}
              helperText={errors.description ?? 'Optional deliverable or inspection criteria'}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {isEdit ? 'Save milestone' : 'Add milestone'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function SubmitClaimDialog({
  open,
  companyId,
  projectId,
  milestone,
  onClose,
  onSubmitted,
}: {
  open: boolean;
  companyId: string;
  projectId: string;
  milestone: ProjectMilestone | null;
  onClose: () => void;
  onSubmitted: (message: string) => void;
}) {
  const [claimNotes, setClaimNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setClaimNotes(milestone?.claimNotes ?? '');
    setErrors({});
    setSaving(false);
  }, [open, milestone]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!milestone) return;
    const clientErrors = validateMilestoneClaim({ claimNotes });
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      await submitProjectMilestoneClaim(companyId, projectId, milestone.id, {
        claimNotes: claimNotes.trim(),
      });
      onSubmitted(`Submitted progress claim for "${milestone.title}".`);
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
      aria-labelledby="submit-claim-dialog-title"
    >
      <Box component="form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <DialogTitle id="submit-claim-dialog-title">Submit progress claim</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            {milestone && (
              <Paper variant="outlined" sx={{ p: 2 }}>
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1.5}
                  sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
                >
                  <Box>
                    <Typography variant="subtitle2">
                      #{milestone.sequenceNo} · {milestone.title}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Contract share: {formatMilestonePercentage(milestone.percentageBp)}
                    </Typography>
                  </Box>
                  <Typography
                    variant="subtitle1"
                    fontWeight={700}
                    sx={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {formatPaise(milestone.amountPaise)}
                  </Typography>
                </Stack>
              </Paper>
            )}
            <TextField
              label="Progress claim notes"
              fullWidth
              multiline
              minRows={3}
              autoFocus
              value={claimNotes}
              onChange={(e) => setClaimNotes(e.target.value)}
              error={Boolean(errors.claimNotes)}
              helperText={
                errors.claimNotes ??
                'Inspection certificate, completion percentage evidence, or measurement reference'
              }
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Submit claim
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function MilestoneBillingDialog({
  open,
  companyId,
  companyStateCode,
  project,
  selectedMilestones,
  customers,
  incomeLedgers,
  onClose,
  onCreated,
}: {
  open: boolean;
  companyId: string;
  companyStateCode: string;
  project: ProjectDetail;
  selectedMilestones: ProjectMilestone[];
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
  const [taxRate, setTaxRate] = useState<number>(18);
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

  useEffect(() => {
    if (!open) return;
    const today = todayInIndia();
    const resolvedCustomer = projectClient;
    const terms = resolvedCustomer?.paymentTermsDays ?? DEFAULT_TERMS_DAYS;
    setCustomer(resolvedCustomer);
    setIncomeLedger(incomeLedgers.length === 1 ? incomeLedgers[0]! : null);
    setTaxRate(18);
    setInvoiceDate(dayjs(today));
    setDueDate(dayjs(dueDateFor(today, terms)));
    setDueEdited(false);
    setPlaceOfSupply(resolvedCustomer?.stateCode || companyStateCode || INDIAN_STATES[0].code);
    setNarration('');
    setErrors({});
    setSubmitError(null);
    setSaving(false);
  }, [open, projectClient, incomeLedgers, companyStateCode]);

  const effectiveCustomer = projectClient ?? customer;
  const interState = isInterState(companyStateCode, placeOfSupply);
  const preview = useMemo(
    () =>
      buildMilestoneBillingPreview(project.contractValuePaise, selectedMilestones, {
        incomeLedgerId: incomeLedger?.id ?? null,
        taxRate,
        interState,
      }),
    [project.contractValuePaise, selectedMilestones, incomeLedger?.id, taxRate, interState],
  );
  const previewTotals = useMemo(
    () =>
      invoiceTotals(
        preview.lines.map((line) => ({
          quantityMilli: QUANTITY_SCALE,
          ratePaise: line.amountPaise,
          taxRate: line.taxRate,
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

    const payload: MilestoneBillingInput = {
      milestoneIds: selectedMilestones.map((m) => m.id),
      partyId: project.clientId ?? customer?.id ?? null,
      incomeLedgerId: incomeLedger?.id ?? '',
      taxRate,
      invoiceDate: isoOf(invoiceDate),
      dueDate: isoOf(dueDate),
      placeOfSupply,
      narration: narration.trim(),
    };

    const validation = validateMilestoneBilling(
      project.contractValuePaise,
      selectedMilestones,
      payload,
      { id: project.id, clientId: project.clientId },
      { interState },
    );

    if (Object.keys(validation.fieldErrors).length > 0 || !validation.invoiceInput) {
      setErrors(validation.fieldErrors);
      setSubmitError(
        validation.conflictMessage ??
          validation.fieldErrors.milestoneIds ??
          validation.fieldErrors.contractValuePaise ??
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
      const created = await createMilestoneInvoice(companyId, project.id, payload);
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
      aria-labelledby="milestone-billing-title"
    >
      <Box component="form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <DialogTitle id="milestone-billing-title">Create milestone invoice</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5}>
            <Typography variant="body2" color="text.secondary">
              Approved milestones are billed at their contract percentage of{' '}
              {formatPaise(project.contractValuePaise)} pre-tax, with GST calculated separately.
              Selected milestones are locked to the resulting invoice.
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
                    Pre-tax milestone value
                  </Typography>
                  <Typography
                    variant="h6"
                    fontWeight={700}
                    color="primary.main"
                    aria-label="Pre-tax milestone value"
                    sx={{ fontVariantNumeric: 'tabular-nums' }}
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
                        label="Customer"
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
                      required
                      error={Boolean(errors.incomeLedgerId)}
                      helperText={errors.incomeLedgerId}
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
                  value={String(taxRate)}
                  onChange={(e) => setTaxRate(Number(e.target.value))}
                  error={Boolean(errors.taxRate)}
                  helperText={errors.taxRate ?? 'Calculated separately'}
                  fullWidth
                >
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
                  placeholder="Milestone progress billing"
                  fullWidth
                />
              </Grid>
            </Grid>

            <TableContainer component={Paper} variant="outlined">
              <Table size="small" aria-label="Selected milestones to invoice">
                <TableHead>
                  <TableRow>
                    <TableCell>#</TableCell>
                    <TableCell>Milestone</TableCell>
                    <TableCell align="right">Share (%)</TableCell>
                    <TableCell align="right">Pre-tax amount</TableCell>
                    <TableCell align="right">GST</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {preview.lines.map((line) => (
                    <TableRow key={line.milestoneId}>
                      <TableCell>{line.sequenceNo}</TableCell>
                      <TableCell>{line.description}</TableCell>
                      <TableCell align="right">
                        {formatMilestonePercentage(line.percentageBp)}
                      </TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        {formatPaise(line.amountPaise)}
                      </TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        {`${formatPaise(line.taxPaise)} (${line.taxRate}%)`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={3} align="right">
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
            disabled={saving || selectedMilestones.length === 0 || incomeLedgers.length === 0}
          >
            {saving ? 'Creating invoice...' : 'Create invoice'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

export function MilestonesSection({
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
  const milestones = useMemo(() => sortMilestones(project.milestones ?? []), [project.milestones]);
  const summary = useMemo(
    () => summarizeProjectMilestones(project.contractValuePaise, milestones),
    [project.contractValuePaise, milestones],
  );

  const [milestoneDialogOpen, setMilestoneDialogOpen] = useState(false);
  const [editingMilestone, setEditingMilestone] = useState<ProjectMilestone | null>(null);
  const [claimDialogMilestone, setClaimDialogMilestone] = useState<ProjectMilestone | null>(null);
  const [billingDialogOpen, setBillingDialogOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyMilestoneId, setBusyMilestoneId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const apiRef = useGridApiRef();

  const milestonesById = useMemo(() => new Map(milestones.map((m) => [m.id, m])), [milestones]);
  const eligibleMilestones = useMemo(
    () => milestones.filter(isMilestoneEligibleForBilling),
    [milestones],
  );
  const selectedMilestones = useMemo(() => {
    const idSet = new Set(selectedIds);
    return eligibleMilestones.filter((m) => idSet.has(m.id));
  }, [eligibleMilestones, selectedIds]);
  const selectedSubtotalPaise = useMemo(
    () => selectedMilestones.reduce((sum, m) => sum + m.amountPaise, 0),
    [selectedMilestones],
  );

  function clearSelection() {
    setSelectedIds([]);
    apiRef.current?.setRowSelectionModel({ type: 'include', ids: new Set() });
  }

  function handleSelectionModelChange(model: GridRowSelectionModel) {
    const eligibleIdSet = new Set(eligibleMilestones.map((m) => m.id));
    if (model.type === 'include') {
      setSelectedIds([...model.ids].map(String).filter((id) => eligibleIdSet.has(id)));
      return;
    }
    setSelectedIds(eligibleMilestones.map((m) => m.id).filter((id) => !model.ids.has(id)));
  }

  async function handleApprove(milestone: ProjectMilestone) {
    setBusyMilestoneId(milestone.id);
    try {
      await approveProjectMilestone(companyId, project.id, milestone.id);
      setToast(`Approved milestone "${milestone.title}".`);
      onUpdated();
    } catch (caught) {
      setToast(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setBusyMilestoneId(null);
    }
  }

  const isOpen = project.status !== 'closed';

  const columns: GridColDef<ProjectMilestone>[] = [
    {
      field: 'sequenceNo',
      headerName: '#',
      width: 65,
    },
    {
      field: 'title',
      headerName: 'Milestone',
      flex: 1.2,
      minWidth: 190,
    },
    {
      field: 'dueDate',
      headerName: 'Due date',
      width: 115,
      valueFormatter: (value: string | null) => (value ? formatIsoDate(value) : '—'),
    },
    {
      field: 'percentageBp',
      headerName: '%',
      ...money,
      width: 85,
      valueFormatter: (value: number) => formatMilestonePercentage(value ?? 0),
    },
    {
      field: 'amountPaise',
      headerName: 'Amount',
      ...money,
      width: 140,
      valueFormatter: (value: number) => formatPaise(value ?? 0),
    },
    {
      field: 'claimNotes',
      headerName: 'Progress claim',
      flex: 1,
      minWidth: 150,
      valueGetter: (_v, row) => row.claimNotes || (row.claimSubmittedAt ? 'Claim submitted' : '—'),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 170,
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
            color={
              row.status === 'approved'
                ? 'success'
                : row.status === 'claim_submitted'
                  ? 'info'
                  : 'warning'
            }
            variant={row.status === 'approved' ? 'filled' : 'outlined'}
            label={MILESTONE_STATUS_LABELS[row.status]}
          />
        ),
    },
    ...(canApprove || (canEdit && isOpen)
      ? ([
          {
            field: 'actions',
            headerName: 'Actions',
            width: 245,
            sortable: false,
            filterable: false,
            renderCell: ({ row }) => (
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', height: '100%' }}>
                {!row.billedInvoiceId &&
                  row.status !== 'approved' &&
                  row.status !== 'billed' &&
                  canEdit &&
                  isOpen && (
                    <IconButton
                      size="small"
                      aria-label={`Edit milestone ${row.title}`}
                      disabled={busyMilestoneId !== null}
                      onClick={(event) => {
                        event.stopPropagation();
                        setEditingMilestone(row);
                        setMilestoneDialogOpen(true);
                      }}
                    >
                      <EditOutlinedIcon fontSize="small" />
                    </IconButton>
                  )}
                {row.status === 'pending' && canEdit && isOpen && (
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={busyMilestoneId !== null}
                    aria-label={`Submit progress claim for ${row.title}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      setClaimDialogMilestone(row);
                    }}
                  >
                    Submit progress claim
                  </Button>
                )}
                {(row.status === 'pending' || row.status === 'claim_submitted') && canApprove && (
                  <Button
                    size="small"
                    variant="outlined"
                    color="success"
                    disabled={busyMilestoneId !== null}
                    aria-label={`Approve ${row.title}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      void handleApprove(row);
                    }}
                  >
                    Approve
                  </Button>
                )}
              </Stack>
            ),
          },
        ] satisfies GridColDef<ProjectMilestone>[])
      : []),
  ];

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby="milestones-heading"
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
          <Typography variant="h6" component="h2" id="milestones-heading">
            Milestones &amp; progress claims
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Fixed / lump-sum contract milestones as percentages of contract value. Submit progress
            claims and approve milestones before invoicing.
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          {canEdit && isOpen && (
            <Button
              variant="outlined"
              size="small"
              startIcon={<AddIcon />}
              onClick={() => {
                setEditingMilestone(null);
                setMilestoneDialogOpen(true);
              }}
            >
              Add milestone
            </Button>
          )}
          {canBill && (
            <Button
              variant="contained"
              size="small"
              startIcon={<ReceiptLongOutlinedIcon />}
              disabled={selectedMilestones.length === 0}
              onClick={() => setBillingDialogOpen(true)}
            >
              Bill selected milestones
            </Button>
          )}
        </Stack>
      </Stack>

      <Divider />

      <Box
        aria-label="Milestone billing summary"
        sx={{
          px: 3,
          py: 2,
          bgcolor: 'background.default',
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <Grid container spacing={2}>
          <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
            <SummaryMetric
              label="Contract value"
              value={formatPaise(summary.contractValuePaise)}
              ariaLabel="Milestone contract value"
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
            <SummaryMetric
              label="Total milestones"
              value={`${formatMilestonePercentage(summary.totalScheduledPercentageBp)} (${formatPaise(summary.totalScheduledPaise)})`}
              ariaLabel="Total scheduled milestones"
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
            <SummaryMetric
              label="Approved unbilled"
              value={formatPaise(summary.approvedUnbilledPaise)}
              ariaLabel="Approved unbilled milestones"
              emphasis={summary.approvedUnbilledPaise > 0}
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 6, md: 2.4 }}>
            <SummaryMetric
              label="Billed"
              value={formatPaise(summary.billedPaise)}
              ariaLabel="Billed milestones amount"
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 6, md: 2.4 }}>
            <SummaryMetric
              label="Remaining contract"
              value={formatPaise(summary.remainingUnbilledPaise)}
              ariaLabel="Remaining unbilled contract"
            />
          </Grid>
        </Grid>
      </Box>

      {project.contractValuePaise <= 0 && (
        <Alert severity="info" sx={{ mx: 3, mt: 2 }}>
          Set a contract value on this project to compute milestone amounts and generate milestone
          invoices.
        </Alert>
      )}

      <Box sx={{ pb: 2 }}>
        {canBill && (
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1}
            sx={{
              px: 3,
              py: 1.5,
              borderBottom: 1,
              borderColor: 'divider',
              alignItems: { sm: 'center' },
              justifyContent: 'space-between',
            }}
          >
            {selectedMilestones.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                Select approved milestones to generate a milestone invoice.
              </Typography>
            ) : (
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="body2">
                  {selectedMilestones.length}{' '}
                  {selectedMilestones.length === 1 ? 'milestone' : 'milestones'} selected · Pre-tax{' '}
                  <Typography
                    component="span"
                    variant="body2"
                    fontWeight={700}
                    aria-label="Selected milestone subtotal"
                  >
                    {formatPaise(selectedSubtotalPaise)}
                  </Typography>
                </Typography>
                <Button size="small" onClick={clearSelection}>
                  Clear selection
                </Button>
              </Stack>
            )}
          </Stack>
        )}

        <MilestonesContext.Provider value={milestonesById}>
          <DataGrid
            apiRef={apiRef}
            aria-label="Milestones"
            rows={milestones}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            checkboxSelection={canBill}
            isRowSelectable={(params) => isMilestoneEligibleForBilling(params.row)}
            onRowSelectionModelChange={handleSelectionModelChange}
            slots={{ rowCheckbox: MilestoneRowCheckbox }}
            hideFooter={milestones.length <= 50}
            localeText={{ noRowsLabel: 'No contract milestones defined for this project yet.' }}
            sx={{ border: 0 }}
          />
        </MilestonesContext.Provider>
      </Box>

      <MilestoneDialog
        open={milestoneDialogOpen}
        companyId={companyId}
        project={project}
        milestones={milestones}
        milestone={editingMilestone}
        onClose={() => {
          setMilestoneDialogOpen(false);
          setEditingMilestone(null);
        }}
        onSaved={(message) => {
          setMilestoneDialogOpen(false);
          setEditingMilestone(null);
          setToast(message);
          onUpdated();
        }}
      />

      <SubmitClaimDialog
        open={Boolean(claimDialogMilestone)}
        companyId={companyId}
        projectId={project.id}
        milestone={claimDialogMilestone}
        onClose={() => setClaimDialogMilestone(null)}
        onSubmitted={(message) => {
          setClaimDialogMilestone(null);
          setToast(message);
          onUpdated();
        }}
      />

      <MilestoneBillingDialog
        open={billingDialogOpen}
        companyId={companyId}
        companyStateCode={companyStateCode}
        project={project}
        selectedMilestones={selectedMilestones}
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
