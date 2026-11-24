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
  buildVariationBillingPreview,
  dueDateFor,
  formatIsoDate,
  formatPaise,
  GST_RATES,
  INDIAN_STATES,
  invoiceTotals,
  isInterState,
  isVariationEligibleForBilling,
  partyLabel,
  projectLabel,
  QUANTITY_SCALE,
  rupeesToPaise,
  sortVariations,
  summarizeProjectVariations,
  todayInIndia,
  validateProjectVariation,
  validateVariationBilling,
  validateVariationRejection,
  VARIATION_STATUS_LABELS,
  type Invoice,
  type IsoDate,
  type Ledger,
  type Party,
  type ProjectDetail,
  type ProjectVariation,
  type ProjectVariationInput,
  type VariationBillingInput,
} from '@ledgerworks/domain';
import {
  ApiError,
  approveProjectVariation,
  createVariationInvoice,
  rejectProjectVariation,
  requestProjectVariation,
} from '../../api';
import { InvoiceTotals } from '../invoices/InvoiceTotals';

const UNREACHABLE_MESSAGE =
  'Could not reach the LedgerWorks server. Check your connection and try again.';

const DEFAULT_TERMS_DAYS = 15;
const money = { align: 'right', headerAlign: 'right' } as const;

function isoOf(value: Dayjs | null): string {
  return value && value.isValid() ? value.format('YYYY-MM-DD') : '';
}

const VariationsContext = createContext<ReadonlyMap<string, ProjectVariation>>(new Map());

const VariationRowCheckbox = forwardRef<HTMLButtonElement, GridSlotProps['rowCheckbox']>(
  function VariationRowCheckbox({ slotProps, ...props }, ref) {
    const variationsById = useContext(VariationsContext);
    const variation = variationsById.get(String(props.rowId));
    const label = variation
      ? props.disabled
        ? `${variation.variationNumber} (${variation.title}) unavailable for billing`
        : `Select ${variation.variationNumber} (${variation.title})`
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

function RequestVariationDialog({
  open,
  companyId,
  project,
  onClose,
  onSaved,
}: {
  open: boolean;
  companyId: string;
  project: ProjectDetail;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [variationDate, setVariationDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [title, setTitle] = useState('');
  const [amountText, setAmountText] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setVariationDate(dayjs(todayInIndia()));
    setTitle('');
    setAmountText('');
    setDescription('');
    setErrors({});
    setSaving(false);
  }, [open]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (variationDate !== null && !variationDate.isValid()) {
      setErrors({ variationDate: 'Enter a valid variation date.' });
      return;
    }

    const input: ProjectVariationInput = {
      variationDate: isoOf(variationDate),
      title,
      description,
      amountPaise: amountText.trim() ? rupeesToPaise(amountText) : Number.NaN,
    };

    const clientErrors = validateProjectVariation(input, { projectStatus: project.status });
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      await requestProjectVariation(companyId, project.id, input);
      onSaved(`Requested variation "${input.title.trim()}".`);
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
      aria-labelledby="request-variation-dialog-title"
    >
      <Box component="form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <DialogTitle id="request-variation-dialog-title">Request variation</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            <DatePicker
              label="Variation date"
              value={variationDate}
              onChange={setVariationDate}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  required: true,
                  fullWidth: true,
                  error: Boolean(errors.variationDate),
                  helperText: errors.variationDate,
                },
              }}
            />
            <TextField
              label="Title"
              required
              autoFocus
              fullWidth
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              error={Boolean(errors.title)}
              helperText={errors.title ?? 'For example: Additional basement excavation'}
            />
            <TextField
              label="Amount (₹)"
              required
              fullWidth
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
              error={Boolean(errors.amountPaise)}
              helperText={errors.amountPaise ?? 'Pre-tax change order value'}
            />
            <TextField
              label="Description"
              fullWidth
              multiline
              minRows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              error={Boolean(errors.description)}
              helperText={errors.description ?? 'Optional scope change or site instruction notes'}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Submit variation request
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function RejectVariationDialog({
  open,
  companyId,
  projectId,
  variation,
  onClose,
  onRejected,
}: {
  open: boolean;
  companyId: string;
  projectId: string;
  variation: ProjectVariation | null;
  onClose: () => void;
  onRejected: (message: string) => void;
}) {
  const [rejectionReason, setRejectionReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRejectionReason('');
    setErrors({});
    setSaving(false);
  }, [open, variation]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!variation) return;
    const clientErrors = validateVariationRejection({ rejectionReason });
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      await rejectProjectVariation(companyId, projectId, variation.id, {
        rejectionReason: rejectionReason.trim(),
      });
      onRejected(`Rejected variation ${variation.variationNumber}.`);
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
      aria-labelledby="reject-variation-dialog-title"
    >
      <Box component="form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <DialogTitle id="reject-variation-dialog-title">Reject variation</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            {variation && (
              <Paper variant="outlined" sx={{ p: 2 }}>
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1.5}
                  sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
                >
                  <Box>
                    <Typography variant="subtitle2">
                      {variation.variationNumber} · {variation.title}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {formatIsoDate(variation.variationDate)}
                    </Typography>
                  </Box>
                  <Typography
                    variant="subtitle1"
                    fontWeight={700}
                    sx={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {formatPaise(variation.amountPaise)}
                  </Typography>
                </Stack>
              </Paper>
            )}
            <TextField
              label="Rejection reason"
              fullWidth
              multiline
              minRows={2}
              autoFocus
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              error={Boolean(errors.rejectionReason)}
              helperText={
                errors.rejectionReason ??
                'Optional reason for excluding this variation from the contract'
              }
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" color="error" disabled={saving}>
            Confirm reject
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function VariationBillingDialog({
  open,
  companyId,
  companyStateCode,
  project,
  selectedVariations,
  customers,
  incomeLedgers,
  onClose,
  onCreated,
}: {
  open: boolean;
  companyId: string;
  companyStateCode: string;
  project: ProjectDetail;
  selectedVariations: ProjectVariation[];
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
      buildVariationBillingPreview(selectedVariations, {
        incomeLedgerId: incomeLedger?.id ?? null,
        taxRate,
        interState,
      }),
    [selectedVariations, incomeLedger?.id, taxRate, interState],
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

    const payload: VariationBillingInput = {
      variationIds: selectedVariations.map((v) => v.id),
      partyId: project.clientId ?? customer?.id ?? null,
      incomeLedgerId: incomeLedger?.id ?? '',
      taxRate,
      invoiceDate: isoOf(invoiceDate),
      dueDate: isoOf(dueDate),
      placeOfSupply,
      narration: narration.trim(),
    };

    const validation = validateVariationBilling(
      selectedVariations,
      payload,
      { id: project.id, clientId: project.clientId },
      { interState },
    );

    if (Object.keys(validation.fieldErrors).length > 0 || !validation.invoiceInput) {
      setErrors(validation.fieldErrors);
      setSubmitError(
        validation.conflictMessage ??
          validation.fieldErrors.variationIds ??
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
      const created = await createVariationInvoice(companyId, project.id, payload);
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
      aria-labelledby="variation-billing-title"
    >
      <Box component="form" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <DialogTitle id="variation-billing-title">Invoice selected variations</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5}>
            <Typography variant="body2" color="text.secondary">
              Approved variations are billed at their approved change-order amount pre-tax, with GST
              calculated separately. Selected variations are locked to the resulting invoice.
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
                    Pre-tax variation value
                  </Typography>
                  <Typography
                    variant="h6"
                    fontWeight={700}
                    color="primary.main"
                    aria-label="Pre-tax variation value"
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
                  placeholder="Change order billing"
                  fullWidth
                />
              </Grid>
            </Grid>

            <TableContainer component={Paper} variant="outlined">
              <Table size="small" aria-label="Selected variations to invoice">
                <TableHead>
                  <TableRow>
                    <TableCell>Number</TableCell>
                    <TableCell>Date</TableCell>
                    <TableCell>Variation</TableCell>
                    <TableCell align="right">Pre-tax amount</TableCell>
                    <TableCell align="right">GST</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {preview.lines.map((line) => (
                    <TableRow key={line.variationId}>
                      <TableCell>{line.variationNumber}</TableCell>
                      <TableCell>{formatIsoDate(line.variationDate)}</TableCell>
                      <TableCell>{line.description}</TableCell>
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
            disabled={saving || selectedVariations.length === 0 || incomeLedgers.length === 0}
          >
            {saving ? 'Creating invoice...' : 'Create invoice'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

export function VariationsSection({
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
  const variations = useMemo(() => sortVariations(project.variations ?? []), [project.variations]);
  const summary = useMemo(
    () => summarizeProjectVariations(project.contractValuePaise, variations),
    [project.contractValuePaise, variations],
  );

  const [requestDialogOpen, setRequestDialogOpen] = useState(false);
  const [rejectingVariation, setRejectingVariation] = useState<ProjectVariation | null>(null);
  const [billingDialogOpen, setBillingDialogOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busyVariationId, setBusyVariationId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const apiRef = useGridApiRef();

  const variationsById = useMemo(() => new Map(variations.map((v) => [v.id, v])), [variations]);
  const eligibleVariations = useMemo(
    () => variations.filter(isVariationEligibleForBilling),
    [variations],
  );
  const selectedVariations = useMemo(() => {
    const idSet = new Set(selectedIds);
    return eligibleVariations.filter((v) => idSet.has(v.id));
  }, [eligibleVariations, selectedIds]);
  const selectedSubtotalPaise = useMemo(
    () => selectedVariations.reduce((sum, v) => sum + v.amountPaise, 0),
    [selectedVariations],
  );

  function clearSelection() {
    setSelectedIds([]);
    apiRef.current?.setRowSelectionModel({ type: 'include', ids: new Set() });
  }

  function handleSelectionModelChange(model: GridRowSelectionModel) {
    const eligibleIdSet = new Set(eligibleVariations.map((v) => v.id));
    if (model.type === 'include') {
      setSelectedIds([...model.ids].map(String).filter((id) => eligibleIdSet.has(id)));
      return;
    }
    setSelectedIds(eligibleVariations.map((v) => v.id).filter((id) => !model.ids.has(id)));
  }

  async function handleApprove(variation: ProjectVariation) {
    setBusyVariationId(variation.id);
    try {
      await approveProjectVariation(companyId, project.id, variation.id);
      setToast(`Approved variation ${variation.variationNumber}.`);
      onUpdated();
    } catch (caught) {
      setToast(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setBusyVariationId(null);
    }
  }

  const isOpen = project.status !== 'closed';

  const columns: GridColDef<ProjectVariation>[] = [
    {
      field: 'variationNumber',
      headerName: 'Number',
      width: 115,
    },
    {
      field: 'variationDate',
      headerName: 'Date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'title',
      headerName: 'Title',
      flex: 1.1,
      minWidth: 185,
    },
    {
      field: 'description',
      headerName: 'Description',
      flex: 1.1,
      minWidth: 165,
      valueGetter: (_v, row) => row.description || '—',
    },
    {
      field: 'amountPaise',
      headerName: 'Amount',
      ...money,
      width: 145,
      valueFormatter: (value: number) => formatPaise(value ?? 0),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 180,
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
                : row.status === 'rejected'
                  ? 'error'
                  : 'warning'
            }
            variant={row.status === 'approved' ? 'filled' : 'outlined'}
            label={VARIATION_STATUS_LABELS[row.status]}
            title={
              row.status === 'rejected' && row.rejectionReason ? row.rejectionReason : undefined
            }
          />
        ),
    },
    ...(canApprove
      ? ([
          {
            field: 'actions',
            headerName: 'Actions',
            width: 185,
            sortable: false,
            filterable: false,
            renderCell: ({ row }) => (
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', height: '100%' }}>
                {row.status === 'pending' && (
                  <>
                    <Button
                      size="small"
                      variant="outlined"
                      color="success"
                      disabled={busyVariationId !== null}
                      aria-label={`Approve ${row.variationNumber}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleApprove(row);
                      }}
                    >
                      Approve
                    </Button>
                    <Button
                      size="small"
                      variant="outlined"
                      color="error"
                      disabled={busyVariationId !== null}
                      aria-label={`Reject ${row.variationNumber}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setRejectingVariation(row);
                      }}
                    >
                      Reject
                    </Button>
                  </>
                )}
              </Stack>
            ),
          },
        ] satisfies GridColDef<ProjectVariation>[])
      : []),
  ];

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby="variations-heading"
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
          <Typography variant="h6" component="h2" id="variations-heading">
            Variations &amp; change orders
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Variation requests require approval before adjusting effective contract value and
            becoming eligible for client invoicing.
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          {canEdit && isOpen && (
            <Button
              variant="outlined"
              size="small"
              startIcon={<AddIcon />}
              onClick={() => setRequestDialogOpen(true)}
            >
              Request variation
            </Button>
          )}
          {canBill && (
            <Button
              variant="contained"
              size="small"
              startIcon={<ReceiptLongOutlinedIcon />}
              disabled={selectedVariations.length === 0}
              onClick={() => setBillingDialogOpen(true)}
            >
              Invoice selected variations
            </Button>
          )}
        </Stack>
      </Stack>

      <Divider />

      <Box
        aria-label="Variation summary"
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
              label="Base contract"
              value={formatPaise(summary.baseContractValuePaise)}
              ariaLabel="Variation base contract value"
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
            <SummaryMetric
              label="Approved variations"
              value={formatPaise(summary.approvedVariationsPaise)}
              ariaLabel="Approved variations total"
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
            <SummaryMetric
              label="Effective contract"
              value={formatPaise(summary.effectiveContractValuePaise)}
              ariaLabel="Effective contract value"
              emphasis={summary.approvedVariationsPaise > 0}
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 6, md: 2.4 }}>
            <SummaryMetric
              label="Approved unbilled"
              value={formatPaise(summary.approvedUnbilledPaise)}
              ariaLabel="Approved unbilled variations"
              emphasis={summary.approvedUnbilledPaise > 0}
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 6, md: 2.4 }}>
            <SummaryMetric
              label="Billed variations"
              value={formatPaise(summary.billedPaise)}
              ariaLabel="Billed variations amount"
            />
          </Grid>
        </Grid>
      </Box>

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
            {selectedVariations.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                Select approved variations to generate a variation invoice.
              </Typography>
            ) : (
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="body2">
                  {selectedVariations.length}{' '}
                  {selectedVariations.length === 1 ? 'variation' : 'variations'} selected · Pre-tax{' '}
                  <Typography
                    component="span"
                    variant="body2"
                    fontWeight={700}
                    aria-label="Selected variations subtotal"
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

        <VariationsContext.Provider value={variationsById}>
          <DataGrid
            apiRef={apiRef}
            aria-label="Variations"
            rows={variations}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            checkboxSelection={canBill}
            isRowSelectable={(params) => isVariationEligibleForBilling(params.row)}
            onRowSelectionModelChange={handleSelectionModelChange}
            slots={{ rowCheckbox: VariationRowCheckbox }}
            hideFooter={variations.length <= 50}
            localeText={{ noRowsLabel: 'No variations or change orders requested yet.' }}
            sx={{ border: 0 }}
          />
        </VariationsContext.Provider>
      </Box>

      <RequestVariationDialog
        open={requestDialogOpen}
        companyId={companyId}
        project={project}
        onClose={() => setRequestDialogOpen(false)}
        onSaved={(message) => {
          setRequestDialogOpen(false);
          setToast(message);
          onUpdated();
        }}
      />

      <RejectVariationDialog
        open={Boolean(rejectingVariation)}
        companyId={companyId}
        projectId={project.id}
        variation={rejectingVariation}
        onClose={() => setRejectingVariation(null)}
        onRejected={(message) => {
          setRejectingVariation(null);
          setToast(message);
          onUpdated();
        }}
      />

      <VariationBillingDialog
        open={billingDialogOpen}
        companyId={companyId}
        companyStateCode={companyStateCode}
        project={project}
        selectedVariations={selectedVariations}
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
