import { useEffect, useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  dueDateFor,
  effectiveLineTax,
  formatPaise,
  formatQuantity,
  formatTaxRateBp,
  GST_RATES,
  gstinStateMismatchHint,
  INDIAN_STATES,
  invoiceTotals,
  isInterState,
  lineAmount,
  normalizeGstin,
  parseQuantity,
  parseRetentionRate,
  partyLabel,
  resolveDefaultTaxCodeId,
  rupeesToPaise,
  stateName,
  taxCodeLabel,
  todayInIndia,
  validateInvoice,
  type CompanySummary,
  type DimensionValue,
  type Invoice,
  type InvoiceInput,
  type Ledger,
  type Party,
  type Project,
  type TaxCode,
  type TaxSignoffState,
} from '@ledgerworks/domain';
import { ApiError, createInvoice, updateInvoice } from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { resolveFormTax } from '../tax/taxCodeUtils';
import { TaxSignoffBanner } from '../tax/TaxSignoffBanner';
import { InvoiceTotals } from './InvoiceTotals';

export interface InvoiceFormData {
  company: CompanySummary;
  /** GST state of the company, to tell CGST and SGST from IGST. */
  companyStateCode: string;
  companyGstin?: string;
  /** Active customers, plus the draft's own customer. */
  customers: Party[];
  /** Income ledgers lines are credited to. */
  ledgers: Ledger[];
  projects: Project[];
  sites: DimensionValue[];
  taxCodes?: TaxCode[];
  taxSignoff?: TaxSignoffState | null;
  draft: Invoice | null;
}

interface LineDraft {
  key: number;
  description: string;
  ledger: Ledger | null;
  quantity: string;
  rate: string;
  taxCodeId: string;
  taxCodeManual: boolean;
  taxRate: number;
}

let nextKey = 0;
const emptyLine = (defaultTaxCodeId = ''): LineDraft => ({
  key: nextKey++,
  description: '',
  ledger: null,
  quantity: '',
  rate: '',
  taxCodeId: defaultTaxCodeId,
  taxCodeManual: false,
  taxRate: 18,
});

const UNREACHABLE = 'Could not reach the LedgerWorks server. Check your connection and try again.';

const toPaise = (text: string) => (text.trim() ? rupeesToPaise(text) : Number.NaN);
const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');

function linesFrom(draft: Invoice | null, ledgers: Ledger[]): LineDraft[] {
  if (!draft) return [emptyLine()];
  return draft.lines.map((line) => ({
    key: nextKey++,
    description: line.description,
    ledger: ledgers.find((ledger) => ledger.id === line.ledgerId) ?? null,
    quantity: formatQuantity(line.quantityMilli),
    rate: (line.ratePaise / 100).toFixed(2),
    taxCodeId: line.taxCodeId ?? '',
    taxCodeManual: true,
    taxRate: line.taxRate,
  }));
}

export function InvoiceFormPage() {
  const {
    company,
    companyStateCode,
    companyGstin = '',
    customers,
    ledgers,
    projects,
    sites,
    taxCodes = [],
    taxSignoff: initialSignoff = null,
    draft,
  } = useLoaderData() as InvoiceFormData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const [signoff, setSignoff] = useState<TaxSignoffState | null>(initialSignoff);
  useEffect(() => {
    setSignoff(initialSignoff);
  }, [initialSignoff]);
  const [customer, setCustomer] = useState<Party | null>(
    customers.find((party) => party.id === draft?.partyId) ?? null,
  );
  const [invoiceDate, setInvoiceDate] = useState<Dayjs | null>(
    dayjs(draft?.invoiceDate ?? todayInIndia()),
  );
  const [dueDate, setDueDate] = useState<Dayjs | null>(draft ? dayjs(draft.dueDate) : null);
  // Once the due date is picked by hand it no longer follows the customer's terms.
  const [dueDateEdited, setDueDateEdited] = useState(Boolean(draft));
  const [customerGstin, setCustomerGstin] = useState(draft?.customerGstin ?? '');
  const [placeOfSupply, setPlaceOfSupply] = useState(draft?.placeOfSupply ?? '');
  const [projectId, setProjectId] = useState(draft?.projectId ?? '');
  const [siteId, setSiteId] = useState(draft?.siteId ?? '');
  const [narration, setNarration] = useState(draft?.narration ?? '');
  const [retentionRate, setRetentionRate] = useState(
    draft?.retentionRateBp ? String(draft.retentionRateBp / 100) : '',
  );
  const [retentionReleaseDate, setRetentionReleaseDate] = useState<Dayjs | null>(
    draft?.retentionReleaseDate ? dayjs(draft.retentionReleaseDate) : null,
  );
  const [lines, setLines] = useState<LineDraft[]>(() => linesFrom(draft, ledgers));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const invoiceDateIso = toIso(invoiceDate);
  const resolvedLines = lines.map((line) =>
    resolveFormTax(taxCodes, line.taxCodeId, invoiceDateIso, line.taxRate),
  );
  const parsed = lines.map((line, index) => ({
    quantityMilli: parseQuantity(line.quantity),
    ratePaise: toPaise(line.rate),
    taxCodeId: resolvedLines[index]!.taxCodeId,
    taxRateBp: resolvedLines[index]!.taxRateBp,
    taxRate: resolvedLines[index]!.taxRate,
  }));
  const counted = parsed.map((line) => ({
    ...line,
    quantityMilli: line.quantityMilli || 0,
    ratePaise: line.ratePaise || 0,
  }));
  const parsedRetentionRateBp = parseRetentionRate(retentionRate);
  const interState = isInterState(companyStateCode, placeOfSupply);
  const totals = invoiceTotals(
    counted,
    interState,
    Number.isSafeInteger(parsedRetentionRateBp) ? parsedRetentionRateBp : 0,
  );

  function chooseCustomer(next: Party | null) {
    setCustomer(next);
    setCustomerGstin(next?.gstin ?? '');
    if (next?.stateCode) setPlaceOfSupply(next.stateCode);
    setErrors((current) => {
      if (!current.customerGstin) return current;
      const nextErrors = { ...current };
      delete nextErrors.customerGstin;
      return nextErrors;
    });
    followTerms(next, invoiceDate);
    setLines((current) =>
      current.map((line) =>
        line.taxCodeManual
          ? line
          : {
              ...line,
              taxCodeId:
                resolveDefaultTaxCodeId({
                  ledgerTaxCodeId: line.ledger?.defaultTaxCodeId,
                  partyTaxCodeId: next?.defaultTaxCodeId,
                }) ?? '',
            },
      ),
    );
  }

  function followTerms(nextCustomer: Party | null, nextInvoiceDate: Dayjs | null) {
    if (dueDateEdited || !nextCustomer || !nextInvoiceDate?.isValid()) return;
    setDueDate(dayjs(dueDateFor(toIso(nextInvoiceDate), nextCustomer.paymentTermsDays)));
  }

  const update = (key: number, change: Partial<LineDraft>) =>
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...change } : line)),
    );

  function toInput(): InvoiceInput {
    return {
      partyId: customer?.id ?? '',
      invoiceDate: invoiceDateIso,
      dueDate: toIso(dueDate),
      projectId: projectId || null,
      siteId: siteId || null,
      customerGstin: normalizeGstin(customerGstin),
      placeOfSupply,
      narration: narration.trim(),
      retentionRateBp: parsedRetentionRateBp,
      retentionReleaseDate: toIso(retentionReleaseDate) || null,
      lines: lines.map((line, index) => ({
        description: line.description.trim(),
        ledgerId: line.ledger?.id ?? '',
        quantityMilli: parsed[index]!.quantityMilli,
        ratePaise: parsed[index]!.ratePaise,
        taxCodeId: parsed[index]!.taxCodeId,
        taxRateBp: parsed[index]!.taxRateBp,
        taxRate: parsed[index]!.taxRate,
      })),
    };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = toInput();
    const fieldErrors = validateInvoice(input);
    resolvedLines.forEach((resolved, index) => {
      if (resolved.missingForDate && resolved.helperText) {
        fieldErrors[`lines.${index}.taxCodeId`] = resolved.helperText;
      }
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors({ ...fieldErrors, form: fieldErrors.lines ?? 'Check the highlighted fields.' });
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      const saved = draft
        ? await updateInvoice(company.id, draft.id, input)
        : await createInvoice(company.id, input);
      navigate(`/c/${company.id}/invoices/${saved.id}`, {
        replace: true,
        state: { notice: draft ? 'Invoice saved.' : `Invoice ${saved.invoiceNumber} created.` },
      });
    } catch (error) {
      setErrors(
        error instanceof ApiError
          ? { ...error.fieldErrors, form: error.message }
          : { form: UNREACHABLE },
      );
      setSaving(false);
    }
  }

  const isLockedBillableCosts = Boolean(draft?.billedCosts?.length);
  const isLockedAgreedRate =
    draft?.billingMode === 'agreed_rate' || Boolean(draft?.billedWorkEntries?.length);
  const isLockedMilestone =
    draft?.billingMode === 'milestone' || Boolean(draft?.billedMilestones?.length);
  const isLockedVariation =
    draft?.billingMode === 'variation' || Boolean(draft?.billedVariations?.length);
  const isLockedLineAmounts = isLockedAgreedRate || isLockedMilestone || isLockedVariation;
  const isLockedSource = isLockedBillableCosts || isLockedLineAmounts;

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Box component="form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Stack spacing={3}>
          <Box>
            <Typography variant="overline" color="secondary" component="p">
              {company.legalName}
            </Typography>
            <Typography variant="h4" component="h1">
              {draft ? `Edit invoice ${draft.invoiceNumber}` : 'New client invoice'}
            </Typography>
          </Box>
          <TaxSignoffBanner company={company} signoff={signoff} onSignedOff={setSignoff} />
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          {isLockedBillableCosts && draft && (
            <Alert severity="info">
              {(draft.markupPaise ?? 0) > 0
                ? `Cost-plus invoice: customer, project, and pre-tax subtotal (${formatPaise(draft.subtotalPaise)}, including ${formatPaise(draft.markupPaise ?? 0)} markup) are locked to the linked billable costs.`
                : `Exact-cost invoice: customer, project, and recovered cost subtotal (${formatPaise(draft.subtotalPaise)}) are locked to the linked billable costs.`}
            </Alert>
          )}
          {isLockedAgreedRate && draft && (
            <Alert severity="info">
              {`Agreed-rate invoice: customer, project, quantities, and rates (${formatPaise(draft.subtotalPaise)} pre-tax) are locked to the linked approved work entries.`}
            </Alert>
          )}
          {isLockedMilestone && draft && (
            <Alert severity="info">
              {`Milestone invoice: customer, project, quantities, and amounts (${formatPaise(draft.subtotalPaise)} pre-tax) are locked to the linked approved milestones.`}
            </Alert>
          )}
          {isLockedVariation && draft && (
            <Alert severity="info">
              {`Variation invoice: customer, project, quantities, and amounts (${formatPaise(draft.subtotalPaise)} pre-tax) are locked to the linked approved variations.`}
            </Alert>
          )}
          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={2}>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <Autocomplete
                  options={customers}
                  value={customer}
                  disabled={isLockedSource}
                  onChange={(_, next) => chooseCustomer(next)}
                  getOptionLabel={(party) => partyLabel(party)}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flexGrow: 1, minWidth: 280 }}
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
                <TextField
                  label="Customer GSTIN"
                  value={customerGstin}
                  onChange={(event) => setCustomerGstin(event.target.value.toUpperCase())}
                  slotProps={{ htmlInput: { maxLength: 15 } }}
                  error={Boolean(errors.customerGstin)}
                  helperText={
                    errors.customerGstin ??
                    gstinStateMismatchHint(customerGstin, placeOfSupply) ??
                    '15-character GSTIN; leave blank for unregistered customers.'
                  }
                  sx={{ minWidth: 230 }}
                />
                <TextField
                  select
                  label="Place of supply"
                  value={placeOfSupply}
                  onChange={(event) => setPlaceOfSupply(event.target.value)}
                  error={Boolean(errors.placeOfSupply)}
                  helperText={
                    errors.placeOfSupply ??
                    (interState ? 'Another state: IGST is charged.' : 'Same state: CGST and SGST.')
                  }
                  sx={{ minWidth: 240 }}
                >
                  <MenuItem value="">
                    <em>Not recorded</em>
                  </MenuItem>
                  {INDIAN_STATES.map((state) => (
                    <MenuItem key={state.code} value={state.code}>
                      {state.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Stack>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Chip
                  size="small"
                  color={interState ? 'info' : 'default'}
                  variant="outlined"
                  aria-label="Supply type"
                  label={interState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'}
                />
                {(companyGstin || companyStateCode) && (
                  <Typography variant="caption" color="text.secondary">
                    Supplier (Company): {companyGstin ? `GSTIN ${companyGstin}` : 'Unregistered'}
                    {companyStateCode
                      ? ` · ${stateName(companyStateCode) ?? companyStateCode}`
                      : ''}
                  </Typography>
                )}
              </Stack>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <DatePicker
                  label="Invoice date"
                  value={invoiceDate}
                  onChange={(next) => {
                    setInvoiceDate(next);
                    followTerms(customer, next);
                  }}
                  format="DD/MM/YYYY"
                  slotProps={{
                    textField: {
                      required: true,
                      error: Boolean(errors.invoiceDate),
                      helperText: errors.invoiceDate,
                    },
                  }}
                />
                <DatePicker
                  label="Due date"
                  value={dueDate}
                  onChange={(next) => {
                    setDueDate(next);
                    setDueDateEdited(true);
                  }}
                  format="DD/MM/YYYY"
                  slotProps={{
                    textField: {
                      required: true,
                      error: Boolean(errors.dueDate),
                      helperText:
                        errors.dueDate ??
                        (!dueDateEdited && customer
                          ? customer.paymentTermsDays === null
                            ? `${customer.name} has no payment terms, so it is due on the invoice date.`
                            : `${customer.paymentTermsDays} days from the invoice date, from ${customer.name}'s payment terms.`
                          : undefined),
                    },
                  }}
                />
                <TextField
                  label="Narration"
                  value={narration}
                  onChange={(event) => setNarration(event.target.value)}
                  error={Boolean(errors.narration)}
                  helperText={errors.narration}
                  sx={{ flexGrow: 1 }}
                />
              </Stack>
              {(projects.length > 0 || sites.length > 0) && (
                <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                  {projects.length > 0 && (
                    <TextField
                      select
                      label="Project"
                      value={projectId}
                      disabled={isLockedSource}
                      onChange={(event) => setProjectId(event.target.value)}
                      sx={{ minWidth: 280 }}
                    >
                      <MenuItem value="">
                        <em>None</em>
                      </MenuItem>
                      {projects.map((project) => (
                        <MenuItem key={project.id} value={project.id}>
                          {project.code} · {project.name}
                        </MenuItem>
                      ))}
                    </TextField>
                  )}
                  {sites.length > 0 && (
                    <TextField
                      select
                      label="Site"
                      value={siteId}
                      onChange={(event) => setSiteId(event.target.value)}
                      sx={{ minWidth: 240 }}
                    >
                      <MenuItem value="">
                        <em>None</em>
                      </MenuItem>
                      {sites.map((site) => (
                        <MenuItem key={site.id} value={site.id}>
                          {site.code} · {site.name}
                        </MenuItem>
                      ))}
                    </TextField>
                  )}
                </Stack>
              )}
            </Stack>
          </Paper>

          <Paper variant="outlined">
            <Table aria-label="Invoice lines">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ width: '24%' }}>Work or item</TableCell>
                  <TableCell sx={{ width: '20%' }}>Income ledger</TableCell>
                  <TableCell align="right">Quantity</TableCell>
                  <TableCell align="right">Rate (₹)</TableCell>
                  {(taxCodes.length > 0 || lines.some((l) => Boolean(l.taxCodeId))) && (
                    <TableCell>Tax code</TableCell>
                  )}
                  <TableCell>GST</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell align="right">GST amount</TableCell>
                  <TableCell aria-label="Actions" />
                </TableRow>
              </TableHead>
              <TableBody>
                {lines.map((line, index) => {
                  const n = index + 1;
                  const error = (field: string) => errors[`lines.${index}.${field}`];
                  const amount = lineAmount(counted[index]!);
                  const resolved = resolvedLines[index]!;
                  const showTaxCodeCol =
                    taxCodes.length > 0 || lines.some((l) => Boolean(l.taxCodeId));
                  return (
                    <TableRow key={line.key}>
                      <TableCell>
                        <TextField
                          size="small"
                          fullWidth
                          label={`Description for line ${n}`}
                          value={line.description}
                          onChange={(event) =>
                            update(line.key, { description: event.target.value })
                          }
                          error={Boolean(error('description'))}
                          helperText={error('description')}
                        />
                      </TableCell>
                      <TableCell>
                        <Autocomplete
                          options={ledgers}
                          value={line.ledger}
                          onChange={(_, ledger) =>
                            update(
                              line.key,
                              line.taxCodeManual
                                ? { ledger }
                                : {
                                    ledger,
                                    taxCodeId:
                                      resolveDefaultTaxCodeId({
                                        ledgerTaxCodeId: ledger?.defaultTaxCodeId,
                                        partyTaxCodeId: customer?.defaultTaxCodeId,
                                      }) ?? '',
                                  },
                            )
                          }
                          getOptionLabel={(ledger) => ledger.name}
                          isOptionEqualToValue={(a, b) => a.id === b.id}
                          renderInput={(params) => (
                            <TextField
                              {...params}
                              size="small"
                              label={`Income ledger for line ${n}`}
                              error={Boolean(error('ledgerId'))}
                              helperText={error('ledgerId')}
                            />
                          )}
                        />
                      </TableCell>
                      <TableCell align="right">
                        <TextField
                          size="small"
                          label={`Quantity for line ${n}`}
                          value={line.quantity}
                          disabled={isLockedLineAmounts}
                          onChange={(event) => update(line.key, { quantity: event.target.value })}
                          error={Boolean(error('quantity'))}
                          helperText={error('quantity')}
                          slotProps={{
                            htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                          }}
                          sx={{ width: 110 }}
                        />
                      </TableCell>
                      <TableCell align="right">
                        <TextField
                          size="small"
                          label={`Rate for line ${n}`}
                          value={line.rate}
                          disabled={isLockedLineAmounts}
                          onChange={(event) => update(line.key, { rate: event.target.value })}
                          error={Boolean(error('rate'))}
                          helperText={error('rate')}
                          slotProps={{
                            htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                          }}
                          sx={{ width: 130 }}
                        />
                      </TableCell>
                      {showTaxCodeCol && (
                        <TableCell>
                          <TextField
                            select
                            size="small"
                            label={`Tax code for line ${n}`}
                            value={line.taxCodeId}
                            onChange={(event) =>
                              update(line.key, {
                                taxCodeId: event.target.value,
                                taxCodeManual: true,
                              })
                            }
                            error={Boolean(error('taxCodeId')) || resolved.missingForDate}
                            helperText={
                              error('taxCodeId') ??
                              (resolved.missingForDate ? resolved.helperText : undefined)
                            }
                            sx={{ minWidth: 165 }}
                          >
                            <MenuItem value="">Manual</MenuItem>
                            {taxCodes
                              .filter((tc) => tc.active || tc.id === line.taxCodeId)
                              .map((tc) => (
                                <MenuItem key={tc.id} value={tc.id}>
                                  {taxCodeLabel(tc)}
                                </MenuItem>
                              ))}
                          </TextField>
                        </TableCell>
                      )}
                      <TableCell>
                        {line.taxCodeId ? (
                          <TextField
                            size="small"
                            label={`GST for line ${n}`}
                            value={
                              resolved.taxRateBp !== null
                                ? formatTaxRateBp(resolved.taxRateBp)
                                : '—'
                            }
                            slotProps={{
                              input: { readOnly: true },
                              htmlInput: { style: { textAlign: 'right' } },
                            }}
                            error={Boolean(error('taxRate')) || resolved.missingForDate}
                            helperText={
                              error('taxRate') ??
                              (!resolved.missingForDate ? resolved.helperText : undefined)
                            }
                            sx={{ width: 135 }}
                          />
                        ) : (
                          <TextField
                            select
                            size="small"
                            label={`GST for line ${n}`}
                            value={line.taxRate}
                            onChange={(event) =>
                              update(line.key, { taxRate: Number(event.target.value) })
                            }
                            error={Boolean(error('taxRate'))}
                            helperText={error('taxRate')}
                            sx={{ width: 100 }}
                          >
                            {GST_RATES.map((rate) => (
                              <MenuItem key={rate} value={rate}>
                                {rate}%
                              </MenuItem>
                            ))}
                          </TextField>
                        )}
                      </TableCell>
                      <TableCell
                        align="right"
                        aria-label={`Amount for line ${n}`}
                        sx={{ whiteSpace: 'nowrap' }}
                      >
                        {formatPaise(amount)}
                      </TableCell>
                      <TableCell
                        align="right"
                        aria-label={`GST amount for line ${n}`}
                        sx={{ whiteSpace: 'nowrap' }}
                      >
                        {formatPaise(effectiveLineTax(amount, resolved))}
                      </TableCell>
                      <TableCell align="right">
                        <IconButton
                          aria-label={`Remove line ${n}`}
                          disabled={isLockedLineAmounts || lines.length <= 1}
                          onClick={() =>
                            setLines((current) => current.filter((l) => l.key !== line.key))
                          }
                        >
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <Box sx={{ p: 2 }}>
              <Button
                startIcon={<AddIcon />}
                disabled={saving || isOfflineReadOnly || isLockedLineAmounts}
                onClick={() =>
                  setLines((current) => [...current, emptyLine(customer?.defaultTaxCodeId ?? '')])
                }
              >
                Add line
              </Button>
            </Box>
          </Paper>

          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={2}>
              <Box>
                <Typography variant="subtitle1" component="h2">
                  Retention holdback
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Hold back a percentage of work before GST until its release date, separate from
                  current receivable.
                </Typography>
              </Box>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <TextField
                  label="Retention (%)"
                  value={retentionRate}
                  onChange={(event) => {
                    const next = event.target.value;
                    setRetentionRate(next);
                    if (!next.trim() || Number(next) === 0) setRetentionReleaseDate(null);
                  }}
                  error={Boolean(errors.retentionRateBp)}
                  helperText={
                    errors.retentionRateBp ??
                    (totals.retentionPaise > 0
                      ? `${formatPaise(totals.retentionPaise)} held back on work before GST.`
                      : 'Leave blank when no retention is held back.')
                  }
                  slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                  sx={{ maxWidth: 260 }}
                />
                {((Number.isSafeInteger(parsedRetentionRateBp) && parsedRetentionRateBp > 0) ||
                  Boolean(retentionReleaseDate) ||
                  Boolean(errors.retentionReleaseDate)) && (
                  <DatePicker
                    label="Retention release date"
                    value={retentionReleaseDate}
                    onChange={setRetentionReleaseDate}
                    format="DD/MM/YYYY"
                    slotProps={{
                      textField: {
                        required: true,
                        error: Boolean(errors.retentionReleaseDate),
                        helperText:
                          errors.retentionReleaseDate ??
                          'Date the held retention becomes due for release.',
                      },
                    }}
                  />
                )}
              </Stack>
            </Stack>
          </Paper>

          <InvoiceTotals totals={totals} interState={interState} />

          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
            <Button
              onClick={() =>
                navigate(
                  draft ? `/c/${company.id}/invoices/${draft.id}` : `/c/${company.id}/invoices`,
                )
              }
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={saving || isOfflineReadOnly}>
              {draft ? 'Save changes' : 'Save invoice'}
            </Button>
          </Stack>
        </Stack>
      </Box>
    </Container>
  );
}
