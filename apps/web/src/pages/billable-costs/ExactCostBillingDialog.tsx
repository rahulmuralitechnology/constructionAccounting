import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Grid from '@mui/material/Grid';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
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
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import dayjs, { type Dayjs } from 'dayjs';
import {
  BILLABLE_COST_SOURCE_LABELS,
  GST_RATES,
  INDIAN_STATES,
  PROJECT_BILLING_MARKUP_TYPES,
  QUANTITY_SCALE,
  computeCostPlusBreakdown,
  dueDateFor,
  formatBillingMarkupRate,
  formatCostPlusMarkupLineDescription,
  formatExactCostLineDescription,
  formatIsoDate,
  formatPaise,
  formatProjectBillingMarkup,
  invoiceTotals,
  isInterState,
  parseBillingMarkupRate,
  partyLabel,
  projectLabel,
  rupeesToPaise,
  sortExactCostItems,
  summarizeExactCostSelection,
  todayInIndia,
  validateCostPlusBilling,
  validateExactCostBilling,
  type BillableCostItem,
  type Invoice,
  type IsoDate,
  type Ledger,
  type Party,
  type Project,
  type ProjectBillingMarkupType,
} from '@ledgerworks/domain';
import { ApiError, createCostPlusInvoice, createExactCostInvoice } from '../../api';
import { InvoiceTotals } from '../invoices/InvoiceTotals';

export interface ExactCostBillingDialogProps {
  open: boolean;
  companyId: string;
  companyStateCode: string;
  selectedItems: BillableCostItem[];
  clients: Party[];
  projects: Project[];
  incomeLedgers: Ledger[];
  onClose: () => void;
  onCreated: (invoice: Invoice) => void;
}

const DEFAULT_TERMS_DAYS = 15;
const paiseToInput = (paise: number) =>
  paise > 0 ? (paise / 100).toFixed(2).replace(/\.00$/, '') : '';

export function ExactCostBillingDialog({
  open,
  companyId,
  companyStateCode,
  selectedItems,
  clients,
  projects,
  incomeLedgers,
  onClose,
  onCreated,
}: ExactCostBillingDialogProps) {
  const orderedItems = useMemo(() => sortExactCostItems(selectedItems), [selectedItems]);
  const summary = useMemo(() => summarizeExactCostSelection(orderedItems), [orderedItems]);
  const client = useMemo(
    () => clients.find((c) => c.id === summary.singleClientId) ?? null,
    [clients, summary.singleClientId],
  );
  const project = useMemo(
    () => projects.find((p) => p.id === summary.singleProjectId) ?? null,
    [projects, summary.singleProjectId],
  );

  const [incomeLedger, setIncomeLedger] = useState<Ledger | null>(null);
  const [invoiceDate, setInvoiceDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [dueDate, setDueDate] = useState<Dayjs | null>(
    dayjs(dueDateFor(todayInIndia(), DEFAULT_TERMS_DAYS)),
  );
  const [dueEdited, setDueEdited] = useState(false);
  const [placeOfSupply, setPlaceOfSupply] = useState<string>(
    companyStateCode || INDIAN_STATES[0].code,
  );
  const [taxRate, setTaxRate] = useState<number>(0);
  const [narration, setNarration] = useState('');
  const [markupType, setMarkupType] = useState<ProjectBillingMarkupType>('none');
  const [markupRateText, setMarkupRateText] = useState('');
  const [markupFixedText, setMarkupFixedText] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const today = todayInIndia();
    const terms = client?.paymentTermsDays ?? DEFAULT_TERMS_DAYS;
    const resolvedLedger =
      incomeLedgers.find(
        (ledger) =>
          ledger.name.toLowerCase().includes('reimburs') ||
          ledger.name.toLowerCase().includes('recover'),
      ) ??
      incomeLedgers[0] ??
      null;

    setIncomeLedger(resolvedLedger);
    setInvoiceDate(dayjs(today));
    setDueDate(dayjs(dueDateFor(today, terms)));
    setDueEdited(false);
    setPlaceOfSupply(client?.stateCode || companyStateCode || INDIAN_STATES[0].code);
    setTaxRate(0);
    setNarration('');

    if (
      project &&
      summary.projectIds.length <= 1 &&
      (project.billingMarkupType === 'percent' || project.billingMarkupType === 'fixed')
    ) {
      setMarkupType(project.billingMarkupType);
      setMarkupRateText(
        project.billingMarkupRateBp ? String(project.billingMarkupRateBp / 100) : '',
      );
      setMarkupFixedText(paiseToInput(project.billingMarkupFixedPaise ?? 0));
    } else {
      setMarkupType('none');
      setMarkupRateText('');
      setMarkupFixedText('');
    }

    setErrors({});
    setSubmitError(null);
    setSaving(false);
  }, [open, client, project, summary.projectIds.length, companyStateCode, incomeLedgers]);

  const parsedRateBp = markupType === 'percent' ? parseBillingMarkupRate(markupRateText) : 0;
  const parsedFixedPaise =
    markupType === 'fixed'
      ? markupFixedText.trim() === ''
        ? 0
        : rupeesToPaise(markupFixedText)
      : 0;
  const breakdown = useMemo(
    () =>
      computeCostPlusBreakdown(summary.subtotalPaise, {
        billingMarkupType: markupType,
        billingMarkupRateBp: Number.isSafeInteger(parsedRateBp) ? parsedRateBp : 0,
        billingMarkupFixedPaise: Number.isSafeInteger(parsedFixedPaise) ? parsedFixedPaise : 0,
      }),
    [summary.subtotalPaise, markupType, parsedRateBp, parsedFixedPaise],
  );
  const isCostPlus = markupType !== 'none';

  const interState = isInterState(companyStateCode, placeOfSupply);
  const previewLines = useMemo(
    () => [
      ...orderedItems.map((item) => ({
        quantityMilli: QUANTITY_SCALE,
        ratePaise: item.amountPaise,
        taxRate,
      })),
      ...(isCostPlus && breakdown.markupPaise > 0
        ? [
            {
              quantityMilli: QUANTITY_SCALE,
              ratePaise: breakdown.markupPaise,
              taxRate,
            },
          ]
        : []),
    ],
    [orderedItems, taxRate, isCostPlus, breakdown.markupPaise],
  );
  const previewTotals = useMemo(
    () => invoiceTotals(previewLines, interState),
    [previewLines, interState],
  );

  function handleInvoiceDateChange(value: Dayjs | null) {
    setInvoiceDate(value);
    if (!dueEdited && value?.isValid()) {
      const iso = value.format('YYYY-MM-DD') as IsoDate;
      setDueDate(dayjs(dueDateFor(iso, client?.paymentTermsDays ?? DEFAULT_TERMS_DAYS)));
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;

    const invoiceIso = (invoiceDate?.isValid() ? invoiceDate.format('YYYY-MM-DD') : '') as IsoDate;
    const dueIso = (dueDate?.isValid() ? dueDate.format('YYYY-MM-DD') : '') as IsoDate;
    const basePayload = {
      items: orderedItems.map((item) => ({
        sourceType: item.sourceType,
        sourceId: item.sourceId,
      })),
      incomeLedgerId: incomeLedger?.id ?? '',
      invoiceDate: invoiceIso,
      dueDate: dueIso,
      placeOfSupply,
      taxRate,
      narration: narration.trim(),
      projectId: summary.singleProjectId,
      siteId: summary.singleSiteId,
    };

    if (isCostPlus) {
      const payload = {
        ...basePayload,
        billingMarkupType: markupType,
        billingMarkupRateBp: parsedRateBp,
        billingMarkupFixedPaise: parsedFixedPaise,
      };
      const validation = validateCostPlusBilling(orderedItems, payload, {
        refs: payload.items,
        requireMarkup: true,
      });
      if (Object.keys(validation.fieldErrors).length > 0 || !validation.invoiceInput) {
        setErrors(validation.fieldErrors);
        setSubmitError(
          validation.conflictMessage ??
            validation.fieldErrors.items ??
            validation.fieldErrors.billingMarkupRateBp ??
            validation.fieldErrors.billingMarkupFixedPaise ??
            'Check the billing details and try again.',
        );
        return;
      }

      setErrors({});
      setSubmitError(null);
      setSaving(true);
      try {
        const created = await createCostPlusInvoice(companyId, payload);
        onCreated(created);
      } catch (error) {
        if (error instanceof ApiError) {
          setErrors(error.fieldErrors);
          setSubmitError(error.message);
        } else {
          setSubmitError(
            error instanceof Error ? error.message : 'Could not create cost-plus invoice.',
          );
        }
        setSaving(false);
      }
      return;
    }

    const validation = validateExactCostBilling(orderedItems, basePayload, {
      refs: basePayload.items,
    });
    if (Object.keys(validation.fieldErrors).length > 0 || !validation.invoiceInput) {
      setErrors(validation.fieldErrors);
      setSubmitError(
        validation.conflictMessage ??
          validation.fieldErrors.items ??
          'Check the billing details and try again.',
      );
      return;
    }

    setErrors({});
    setSubmitError(null);
    setSaving(true);
    try {
      const created = await createExactCostInvoice(companyId, basePayload);
      onCreated(created);
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors(error.fieldErrors);
        setSubmitError(error.message);
      } else {
        setSubmitError(
          error instanceof Error ? error.message : 'Could not create exact-cost invoice.',
        );
      }
      setSaving(false);
    }
  }

  const clientDisplay = client
    ? partyLabel(client)
    : (orderedItems[0]?.clientName ?? 'Selected client');
  const projectDisplay = project
    ? projectLabel(project)
    : summary.projectIds.length > 1
      ? 'Multiple projects'
      : (orderedItems[0]?.projectName ?? '—');
  const hasProjectContractMarkup = Boolean(
    project &&
    summary.projectIds.length <= 1 &&
    (project.billingMarkupType === 'percent' || project.billingMarkupType === 'fixed'),
  );

  return (
    <Dialog
      open={open}
      onClose={() => !saving && onClose()}
      maxWidth="md"
      fullWidth
      aria-labelledby="exact-cost-billing-title"
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle id="exact-cost-billing-title">
          {isCostPlus ? 'Create cost-plus invoice' : 'Create exact-cost invoice'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ mt: 1 }}>
            <Typography variant="body2" color="text.secondary">
              {isCostPlus
                ? 'Selected costs plus the contract markup form the pre-tax invoice subtotal, with GST calculated after markup. Once created, the source records are locked against editing, re-classification, or re-billing.'
                : 'Each selected cost is invoiced at its exact pre-tax amount with tax added separately. Once created, the source records are locked against editing, re-classification, or re-billing.'}
            </Typography>

            {incomeLedgers.length === 0 ? (
              <Alert severity="warning">
                Create an active income ledger under Chart of accounts before billing costs.
              </Alert>
            ) : null}

            {summary.validationError ? (
              <Alert severity="warning">{summary.validationError}</Alert>
            ) : null}

            {submitError ? <Alert severity="error">{submitError}</Alert> : null}

            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack spacing={1.5}>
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
                      {clientDisplay}
                    </Typography>
                  </Stack>
                  <Stack spacing={0.5}>
                    <Typography variant="caption" color="text.secondary">
                      Project
                    </Typography>
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                    >
                      <Typography variant="body1">{projectDisplay}</Typography>
                      {hasProjectContractMarkup && project ? (
                        <Chip
                          size="small"
                          color="primary"
                          variant="outlined"
                          label={formatProjectBillingMarkup(project)}
                        />
                      ) : null}
                    </Stack>
                  </Stack>
                  {!isCostPlus ? (
                    <Stack spacing={0.5} sx={{ alignItems: { sm: 'flex-end' } }}>
                      <Typography variant="caption" color="text.secondary">
                        Pre-tax recoverable cost
                      </Typography>
                      <Typography
                        variant="h6"
                        fontWeight={700}
                        aria-label="Selected exact-cost subtotal"
                      >
                        {formatPaise(summary.subtotalPaise)}
                      </Typography>
                    </Stack>
                  ) : null}
                </Stack>

                {isCostPlus ? (
                  <Grid
                    container
                    spacing={2}
                    sx={{ pt: 1.5, borderTop: 1, borderColor: 'divider' }}
                  >
                    <Grid size={{ xs: 12, sm: 4 }}>
                      <Typography variant="caption" color="text.secondary" component="p">
                        Base recoverable cost
                      </Typography>
                      <Typography
                        variant="subtitle1"
                        fontWeight={600}
                        aria-label="Base recoverable cost"
                      >
                        {formatPaise(breakdown.costSubtotalPaise)}
                      </Typography>
                    </Grid>
                    <Grid size={{ xs: 12, sm: 4 }}>
                      <Typography variant="caption" color="text.secondary" component="p">
                        Markup (
                        {breakdown.markupType === 'percent'
                          ? formatBillingMarkupRate(breakdown.markupRateBp)
                          : 'Fixed'}
                        )
                      </Typography>
                      <Typography variant="subtitle1" fontWeight={600} aria-label="Markup amount">
                        {formatPaise(breakdown.markupPaise)}
                      </Typography>
                    </Grid>
                    <Grid size={{ xs: 12, sm: 4 }}>
                      <Typography variant="caption" color="text.secondary" component="p">
                        Pre-tax invoice subtotal
                      </Typography>
                      <Typography
                        variant="h6"
                        fontWeight={700}
                        color="primary.main"
                        aria-label="Pre-tax invoice subtotal"
                      >
                        {formatPaise(breakdown.preTaxSubtotalPaise)}
                      </Typography>
                    </Grid>
                  </Grid>
                ) : null}
              </Stack>
            </Paper>

            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Autocomplete
                  options={incomeLedgers}
                  value={incomeLedger}
                  onChange={(_, value) => setIncomeLedger(value)}
                  getOptionLabel={(ledger) => ledger.name}
                  isOptionEqualToValue={(option, value) => option.id === value.id}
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
                  onChange={(event) => setPlaceOfSupply(event.target.value)}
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
                  value={taxRate}
                  onChange={(event) => setTaxRate(Number(event.target.value))}
                  error={Boolean(errors.taxRate)}
                  helperText={
                    errors.taxRate ??
                    (isCostPlus ? 'Calculated after markup' : 'Added separately to pre-tax cost')
                  }
                  fullWidth
                >
                  {GST_RATES.map((rate) => (
                    <MenuItem key={rate} value={rate}>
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
                  onChange={(value) => {
                    setDueEdited(true);
                    setDueDate(value);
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
                  onChange={(event) => setNarration(event.target.value)}
                  error={Boolean(errors.narration)}
                  helperText={errors.narration}
                  placeholder={isCostPlus ? 'Cost-plus billing' : 'Exact-cost recovery'}
                  fullWidth
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  select
                  label="Billing terms"
                  value={markupType}
                  disabled={summary.projectIds.length > 1}
                  onChange={(event) => {
                    const next = event.target.value as ProjectBillingMarkupType;
                    setMarkupType(next);
                    setErrors((curr) => ({
                      ...curr,
                      billingMarkupType: '',
                      billingMarkupRateBp: '',
                      billingMarkupFixedPaise: '',
                    }));
                  }}
                  error={Boolean(errors.billingMarkupType)}
                  helperText={
                    errors.billingMarkupType ??
                    (summary.projectIds.length > 1
                      ? 'Select costs from a single project to apply cost-plus markup.'
                      : 'Defaults to project contract terms when configured.')
                  }
                  fullWidth
                >
                  {PROJECT_BILLING_MARKUP_TYPES.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.value === 'none' ? 'None (exact cost)' : option.label}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              {markupType === 'percent' && (
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    label="Markup percentage (%)"
                    required
                    value={markupRateText}
                    onChange={(event) => setMarkupRateText(event.target.value)}
                    slotProps={{
                      htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                    }}
                    error={Boolean(errors.billingMarkupRateBp)}
                    helperText={errors.billingMarkupRateBp ?? 'Applied before GST'}
                    fullWidth
                  />
                </Grid>
              )}
              {markupType === 'fixed' && (
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    label="Fixed markup amount (₹)"
                    required
                    value={markupFixedText}
                    onChange={(event) => setMarkupFixedText(event.target.value)}
                    slotProps={{
                      htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                    }}
                    error={Boolean(errors.billingMarkupFixedPaise)}
                    helperText={errors.billingMarkupFixedPaise ?? 'Added before GST'}
                    fullWidth
                  />
                </Grid>
              )}
            </Grid>

            <TableContainer component={Paper} variant="outlined">
              <Table
                size="small"
                aria-label={
                  isCostPlus
                    ? 'Selected costs and markup for cost-plus billing'
                    : 'Selected costs to bill at exact cost'
                }
              >
                <TableHead>
                  <TableRow>
                    <TableCell>Document</TableCell>
                    <TableCell>Source</TableCell>
                    <TableCell>Date</TableCell>
                    <TableCell>Invoice line description</TableCell>
                    <TableCell align="right">
                      {isCostPlus ? 'Pre-tax amount' : 'Exact cost'}
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {orderedItems.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>
                          {item.documentNumber}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          variant="outlined"
                          label={BILLABLE_COST_SOURCE_LABELS[item.sourceType]}
                        />
                      </TableCell>
                      <TableCell>{formatIsoDate(item.costDate)}</TableCell>
                      <TableCell>{formatExactCostLineDescription(item)}</TableCell>
                      <TableCell align="right">{formatPaise(item.amountPaise)}</TableCell>
                    </TableRow>
                  ))}
                  {isCostPlus && breakdown.markupPaise > 0 ? (
                    <TableRow>
                      <TableCell>
                        <Typography variant="body2" fontWeight={600}>
                          MARKUP
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Chip size="small" color="primary" variant="outlined" label="Cost-plus" />
                      </TableCell>
                      <TableCell>—</TableCell>
                      <TableCell>{formatCostPlusMarkupLineDescription(breakdown)}</TableCell>
                      <TableCell align="right">{formatPaise(breakdown.markupPaise)}</TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={4} align="right">
                      <Typography variant="subtitle2">
                        {isCostPlus
                          ? 'Pre-tax invoice subtotal (cost + markup)'
                          : 'Subtotal at exact cost'}
                      </Typography>
                    </TableCell>
                    <TableCell align="right">
                      <Typography variant="subtitle2">
                        {formatPaise(
                          isCostPlus ? breakdown.preTaxSubtotalPaise : summary.subtotalPaise,
                        )}
                      </Typography>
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
            disabled={saving || !summary.canBill || incomeLedgers.length === 0}
          >
            {saving ? 'Creating invoice...' : 'Create invoice'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
