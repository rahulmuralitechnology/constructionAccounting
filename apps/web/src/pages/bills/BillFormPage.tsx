import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import FormControlLabel from '@mui/material/FormControlLabel';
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
  BILLABLE_STATUS_OPTIONS,
  billTotals,
  DEDUCTION_KINDS,
  dueDateFor,
  formatPaise,
  formatQuantity,
  formatTaxRateBp,
  GST_RATES,
  gstinStateMismatchHint,
  INDIAN_STATES,
  isInterState,
  lineAmount,
  materialLabel,
  normalizeGstin,
  parseQuantity,
  parseTdsRate,
  partyLabel,
  PROJECT_COST_CATEGORIES,
  projectOptionLabel,
  resolveDefaultTaxCodeId,
  rupeesToPaise,
  stateName,
  taxCodeLabel,
  todayInIndia,
  validateBill,
  type Bill,
  type BillableStatus,
  type BillDeductions,
  type BillInput,
  type DeductionKey,
  type CompanySummary,
  type DimensionValue,
  type Ledger,
  type Material,
  type Party,
  type Project,
  type ProjectCostCategory,
  type TaxCode,
  type TaxSignoffState,
  type TdsSectionConfig,
} from '@ledgerworks/domain';
import { ApiError, checkTdsThreshold, createBill, updateBill, type TdsThresholdCheckResult } from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { resolveFormTax } from '../tax/taxCodeUtils';
import { TaxSignoffBanner } from '../tax/TaxSignoffBanner';
import { formatTdsThresholdNotice, mergeTdsSectionOptions } from '../tax/tdsUtils';
import { BillTotals } from './BillTotals';

export interface BillFormData {
  company: CompanySummary;
  companyStateCode?: string;
  companyGstin?: string;
  /** Active parties that bills can be entered for, plus the draft's own supplier. */
  suppliers: Party[];
  clients?: Party[];
  ledgers: Ledger[];
  projects: Project[];
  sites: DimensionValue[];
  materials?: Material[];
  taxCodes?: TaxCode[];
  tdsSections?: TdsSectionConfig[];
  taxSignoff?: TaxSignoffState | null;
  draft: Bill | null;
}

interface LineDraft {
  key: number;
  description: string;
  ledger: Ledger | null;
  materialId: string;
  quantity: string;
  rate: string;
  taxCodeId: string;
  taxCodeManual: boolean;
  taxRate: number;
  projectId: string;
  siteId: string;
  costCategory: ProjectCostCategory | '';
  billableStatus: BillableStatus;
  clientId: string;
}

let nextKey = 0;
const emptyLine = (defaultTaxCodeId = ''): LineDraft => ({
  key: nextKey++,
  description: '',
  ledger: null,
  materialId: '',
  quantity: '',
  rate: '',
  taxCodeId: defaultTaxCodeId,
  taxCodeManual: false,
  taxRate: 18,
  projectId: '',
  siteId: '',
  costCategory: '',
  billableStatus: 'non_billable',
  clientId: '',
});

const UNREACHABLE = 'Could not reach the LedgerWorks server. Check your connection and try again.';

const toPaise = (text: string) => (text.trim() ? rupeesToPaise(text) : Number.NaN);
const deductionPaise = (text: string) => (text.trim() ? rupeesToPaise(text) : 0);
const DEDUCTION_HELP: Record<DeductionKey, string> = {
  advanceRecoveryPaise: 'Mobilisation or earlier advances recovered from this bill.',
  retentionPaise: 'Held back until the defects liability period ends.',
  recoveryPaise: 'Material issued, hire charges, power, water and similar.',
  otherDeductionPaise: 'Penalties or any other deduction.',
};
const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');

function linesFrom(draft: Bill | null, ledgers: Ledger[]): LineDraft[] {
  if (!draft) return [emptyLine()];
  return draft.lines.map((line) => ({
    key: nextKey++,
    description: line.description,
    ledger: ledgers.find((ledger) => ledger.id === line.ledgerId) ?? null,
    materialId: '',
    quantity: formatQuantity(line.quantityMilli),
    rate: (line.ratePaise / 100).toFixed(2),
    taxCodeId: line.taxCodeId ?? '',
    taxCodeManual: true,
    taxRate: line.taxRate,
    projectId: line.projectId ?? '',
    siteId: line.siteId ?? '',
    costCategory: line.costCategory ?? '',
    billableStatus: line.billableStatus ?? 'non_billable',
    clientId: line.clientId ?? '',
  }));
}

function termsNote(supplier: Party | null): string | undefined {
  if (!supplier) return undefined;
  if (supplier.paymentTermsDays === null) {
    return `${supplier.name} has no payment terms, so the bill is due on the invoice date.`;
  }
  return `${supplier.paymentTermsDays} days from the invoice date, from ${supplier.name}'s payment terms.`;
}

export function BillFormPage() {
  const {
    company,
    companyStateCode = '',
    companyGstin = '',
    suppliers,
    clients = [],
    ledgers,
    projects,
    sites,
    materials = [],
    taxCodes = [],
    tdsSections = [],
    taxSignoff: initialSignoff = null,
    draft,
  } = useLoaderData() as BillFormData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const [signoff, setSignoff] = useState<TaxSignoffState | null>(initialSignoff);
  useEffect(() => {
    setSignoff(initialSignoff);
  }, [initialSignoff]);
  const [supplier, setSupplier] = useState<Party | null>(
    suppliers.find((party) => party.id === draft?.partyId) ?? null,
  );
  const [invoiceNumber, setInvoiceNumber] = useState(draft?.supplierInvoiceNumber ?? '');
  const [invoiceDate, setInvoiceDate] = useState<Dayjs | null>(
    dayjs(draft?.invoiceDate ?? todayInIndia()),
  );
  const [dueDate, setDueDate] = useState<Dayjs | null>(draft ? dayjs(draft.dueDate) : null);
  // Once the due date is typed by hand it no longer follows the supplier's terms.
  const [dueDateEdited, setDueDateEdited] = useState(Boolean(draft));
  const [supplierGstin, setSupplierGstin] = useState(draft?.supplierGstin ?? '');
  const [placeOfSupply, setPlaceOfSupply] = useState(
    draft?.placeOfSupply ?? companyStateCode ?? '',
  );
  const [inputTaxEligible, setInputTaxEligible] = useState(draft?.inputTaxEligible ?? true);
  const [inputTaxIneligibleReason, setInputTaxIneligibleReason] = useState(
    draft?.inputTaxIneligibleReason ?? '',
  );
  const [narration, setNarration] = useState(draft?.narration ?? '');
  const [lines, setLines] = useState<LineDraft[]>(() => linesFrom(draft, ledgers));
  const [tdsSection, setTdsSection] = useState<string>(draft?.tdsSection ?? '');
  const [tdsRate, setTdsRate] = useState(draft?.tdsSection ? String(draft.tdsRateBp / 100) : '');
  const [tdsRateManual, setTdsRateManual] = useState<boolean>(() => Boolean(draft?.tdsSection));
  const tdsRateManualRef = useRef(tdsRateManual);
  tdsRateManualRef.current = tdsRateManual;
  const [thresholdInfo, setThresholdInfo] = useState<{
    key: string;
    result: TdsThresholdCheckResult;
  } | null>(null);
  const [deductionText, setDeductionText] = useState<Record<DeductionKey, string>>(() => {
    const entries = DEDUCTION_KINDS.map((kind) => {
      const value = draft?.deductions?.[kind.key] ?? 0;
      return [kind.key, value ? String(value / 100) : ''] as const;
    });
    return Object.fromEntries(entries) as Record<DeductionKey, string>;
  });
  const [otherDeductionNote, setOtherDeductionNote] = useState(
    draft?.deductions?.otherDeductionNote ?? '',
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [duplicate, setDuplicate] = useState<string | null>(null);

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
  const tdsOptions = useMemo(
    () => mergeTdsSectionOptions(tdsSections, draft?.tdsSection),
    [tdsSections, draft?.tdsSection],
  );
  const selectedTdsOption = useMemo(
    () => tdsOptions.find((option) => option.value === tdsSection) ?? null,
    [tdsOptions, tdsSection],
  );
  const configuredTds = selectedTdsOption?.configured ?? null;

  const tdsRateBp = tdsSection && tdsRate.trim() ? parseTdsRate(tdsRate) : 0;
  const deductions: BillDeductions = {
    advanceRecoveryPaise: deductionPaise(deductionText.advanceRecoveryPaise),
    retentionPaise: deductionPaise(deductionText.retentionPaise),
    recoveryPaise: deductionPaise(deductionText.recoveryPaise),
    otherDeductionPaise: deductionPaise(deductionText.otherDeductionPaise),
    otherDeductionNote: otherDeductionNote.trim(),
  };
  const countedDeductions = Object.fromEntries(
    Object.entries(deductions).map(([key, value]) => [
      key,
      typeof value === 'number' && Number.isNaN(value) ? 0 : value,
    ]),
  ) as unknown as BillDeductions;
  const interState = isInterState(companyStateCode, placeOfSupply);
  const totals = billTotals(counted, Number.isNaN(tdsRateBp) ? 0 : tdsRateBp, countedDeductions, {
    interState,
    inputTaxEligible,
  });

  const subtotalPaise = totals.subtotalPaise;
  const thresholdKey =
    configuredTds && invoiceDateIso
      ? `${supplier?.id ?? ''}|${configuredTds.section}|${invoiceDateIso}|${subtotalPaise}`
      : '';

  useEffect(() => {
    if (!configuredTds || !invoiceDateIso) {
      setThresholdInfo(null);
      return;
    }
    let cancelled = false;
    const key = `${supplier?.id ?? ''}|${configuredTds.section}|${invoiceDateIso}|${subtotalPaise}`;
    void checkTdsThreshold(company.id, {
      partyId: supplier?.id || undefined,
      section: configuredTds.section,
      billDate: invoiceDateIso,
      subtotalPaise,
      excludeBillId: draft?.id,
    })
      .then((result) => {
        if (cancelled) return;
        setThresholdInfo({ key, result });
        if (!tdsRateManualRef.current) {
          setTdsRate(result.triggered ? String(result.suggestedRateBp / 100) : '');
        }
      })
      .catch(() => {
        if (!cancelled) setThresholdInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [company.id, supplier?.id, configuredTds, invoiceDateIso, subtotalPaise, draft?.id]);

  const activeThreshold =
    thresholdInfo && thresholdInfo.key === thresholdKey ? thresholdInfo.result : null;

  function applyTdsSelection(nextSection: string) {
    setTdsSection(nextSection);
    setTdsRateManual(false);
    tdsRateManualRef.current = false;
    if (!nextSection) {
      setTdsRate('');
      setThresholdInfo(null);
      return;
    }
    const option = tdsOptions.find((opt) => opt.value === nextSection);
    if (option && !option.configured) {
      setTdsRate(String(option.rateBp / 100));
      setThresholdInfo(null);
    } else {
      setTdsRate('');
    }
  }

  function followTerms(nextSupplier: Party | null, nextInvoiceDate: Dayjs | null) {
    if (dueDateEdited || !nextSupplier || !nextInvoiceDate?.isValid()) return;
    setDueDate(dayjs(dueDateFor(toIso(nextInvoiceDate), nextSupplier.paymentTermsDays)));
  }

  function defaultTaxForLine(
    line: Pick<LineDraft, 'materialId' | 'ledger'>,
    nextSupplier: Party | null = supplier,
  ) {
    const material = line.materialId
      ? (materials.find((m) => m.id === line.materialId) ?? null)
      : null;
    return (
      resolveDefaultTaxCodeId({
        itemTaxCodeId: material?.defaultTaxCodeId,
        ledgerTaxCodeId: line.ledger?.defaultTaxCodeId,
        partyTaxCodeId: nextSupplier?.defaultTaxCodeId,
      }) ?? ''
    );
  }

  const update = (key: number, change: Partial<LineDraft>) =>
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...change } : line)),
    );

  function toInput(latestThreshold: TdsThresholdCheckResult | null = activeThreshold): BillInput {
    let resolvedTdsSection: string | null = tdsSection || null;
    let resolvedTdsRateBp = tdsSection ? parseTdsRate(tdsRate) : 0;

    if (configuredTds && !tdsRateManual) {
      if (latestThreshold?.triggered) {
        resolvedTdsSection = configuredTds.section;
        resolvedTdsRateBp = latestThreshold.suggestedRateBp;
      } else {
        resolvedTdsSection = null;
        resolvedTdsRateBp = 0;
      }
    } else if (configuredTds && tdsRateManual && !tdsRate.trim()) {
      resolvedTdsSection = null;
      resolvedTdsRateBp = 0;
    }

    return {
      partyId: supplier?.id ?? '',
      supplierInvoiceNumber: invoiceNumber.trim(),
      invoiceDate: invoiceDateIso,
      dueDate: toIso(dueDate),
      narration: narration.trim(),
      lines: lines.map((line, index) => ({
        description: line.description.trim(),
        ledgerId: line.ledger?.id ?? '',
        quantityMilli: parsed[index]!.quantityMilli,
        ratePaise: parsed[index]!.ratePaise,
        taxCodeId: parsed[index]!.taxCodeId,
        taxRateBp: parsed[index]!.taxRateBp,
        taxRate: parsed[index]!.taxRate,
        projectId: line.projectId || null,
        siteId: line.siteId || null,
        costCategory: line.costCategory || null,
        billableStatus: line.billableStatus,
        clientId: line.billableStatus === 'non_billable' ? null : line.clientId || null,
      })),
      tdsSection: resolvedTdsSection,
      tdsRateBp: resolvedTdsRateBp,
      deductions,
      supplierGstin: normalizeGstin(supplierGstin),
      placeOfSupply,
      inputTaxEligible,
      inputTaxIneligibleReason: inputTaxEligible ? '' : inputTaxIneligibleReason.trim(),
    };
  }

  async function save(allowDuplicate: boolean) {
    let latestThreshold = activeThreshold;
    if (configuredTds && invoiceDateIso && !tdsRateManual && !latestThreshold) {
      latestThreshold = await checkTdsThreshold(company.id, {
        partyId: supplier?.id || undefined,
        section: configuredTds.section,
        billDate: invoiceDateIso,
        subtotalPaise,
        excludeBillId: draft?.id,
      }).catch(() => null);
      if (latestThreshold) {
        setThresholdInfo({ key: thresholdKey, result: latestThreshold });
        setTdsRate(latestThreshold.triggered ? String(latestThreshold.suggestedRateBp / 100) : '');
      }
    }

    const input = toInput(latestThreshold);
    const fieldErrors = validateBill(input, {
      allowedTdsSections: tdsOptions.map((option) => option.value),
    });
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
    setDuplicate(null);
    try {
      const saved = draft
        ? await updateBill(company.id, draft.id, input, allowDuplicate)
        : await createBill(company.id, input, allowDuplicate);
      navigate(`/c/${company.id}/bills/${saved.id}`, {
        replace: true,
        state: { notice: draft ? 'Bill saved.' : 'Bill created.' },
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'POSSIBLE_DUPLICATE') {
        setDuplicate(error.message);
      } else {
        setErrors(
          error instanceof ApiError
            ? { ...error.fieldErrors, form: error.message }
            : { form: UNREACHABLE },
        );
      }
      setSaving(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(false);
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <Stack spacing={3}>
          <Box>
            <Typography variant="overline" color="secondary" component="p">
              {company.legalName}
            </Typography>
            <Typography variant="h4" component="h1">
              {draft ? 'Edit bill' : 'New supplier bill'}
            </Typography>
          </Box>
          <TaxSignoffBanner company={company} signoff={signoff} onSignedOff={setSignoff} />
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          {duplicate && (
            <Alert
              severity="warning"
              aria-label="Possible duplicate"
              action={
                <Stack spacing={1}>
                  <Button
                    color="inherit"
                    size="small"
                    disabled={saving || isOfflineReadOnly}
                    onClick={() => void save(true)}
                  >
                    Save anyway
                  </Button>
                  <Button color="inherit" size="small" onClick={() => setDuplicate(null)}>
                    Keep editing
                  </Button>
                </Stack>
              }
            >
              <AlertTitle>Possible duplicate</AlertTitle>
              {duplicate} Check the supplier&apos;s invoice before saving it again.
            </Alert>
          )}
          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={2}>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <Autocomplete
                  options={suppliers}
                  value={supplier}
                  onChange={(_, next) => {
                    setSupplier(next);
                    setSupplierGstin(next?.gstin ?? '');
                    setPlaceOfSupply(next?.stateCode || companyStateCode || '');
                    setErrors((current) => {
                      if (!current.supplierGstin) return current;
                      const nextErrors = { ...current };
                      delete nextErrors.supplierGstin;
                      return nextErrors;
                    });
                    followTerms(next, invoiceDate);
                    applyTdsSelection(next?.defaultTdsSection ?? '');
                    setLines((current) =>
                      current.map((line) =>
                        line.taxCodeManual
                          ? line
                          : { ...line, taxCodeId: defaultTaxForLine(line, next) },
                      ),
                    );
                  }}
                  getOptionLabel={(party) => partyLabel(party)}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flexGrow: 1, minWidth: 280 }}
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
                <TextField
                  label="Supplier invoice number"
                  required
                  value={invoiceNumber}
                  onChange={(event) => setInvoiceNumber(event.target.value)}
                  error={Boolean(errors.supplierInvoiceNumber)}
                  helperText={errors.supplierInvoiceNumber}
                  sx={{ minWidth: 220 }}
                />
              </Stack>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <DatePicker
                  label="Invoice date"
                  value={invoiceDate}
                  onChange={(next) => {
                    setInvoiceDate(next);
                    followTerms(supplier, next);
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
                        errors.dueDate ?? (dueDateEdited ? undefined : termsNote(supplier)),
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
            </Stack>
          </Paper>

          <Paper variant="outlined">
            <Table aria-label="Bill lines">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ width: '24%' }}>Item</TableCell>
                  <TableCell sx={{ width: '20%' }}>Ledger</TableCell>
                  <TableCell align="right">Quantity</TableCell>
                  <TableCell align="right">Rate (₹)</TableCell>
                  {(taxCodes.length > 0 || lines.some((l) => Boolean(l.taxCodeId))) && (
                    <TableCell>Tax code</TableCell>
                  )}
                  <TableCell>GST</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell aria-label="Actions" />
                </TableRow>
              </TableHead>
              <TableBody>
                {lines.map((line, index) => {
                  const n = index + 1;
                  const error = (field: string) => errors[`lines.${index}.${field}`];
                  const resolved = resolvedLines[index]!;
                  const showTaxCodeCol =
                    taxCodes.length > 0 || lines.some((l) => Boolean(l.taxCodeId));
                  const extras =
                    projects.length > 0 ||
                    sites.length > 0 ||
                    materials.length > 0 ||
                    Boolean(line.costCategory) ||
                    line.billableStatus !== 'non_billable';
                  return (
                    <Fragment key={line.key}>
                      <TableRow sx={extras ? { '& > td': { borderBottom: 0 } } : undefined}>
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
                                      taxCodeId: defaultTaxForLine({
                                        materialId: line.materialId,
                                        ledger,
                                      }),
                                    },
                              )
                            }
                            getOptionLabel={(ledger) => ledger.name}
                            isOptionEqualToValue={(a, b) => a.id === b.id}
                            renderInput={(params) => (
                              <TextField
                                {...params}
                                size="small"
                                label={`Ledger for line ${n}`}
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
                          {formatPaise(lineAmount(counted[index]!))}
                        </TableCell>
                        <TableCell align="right">
                          <IconButton
                            aria-label={`Remove line ${n}`}
                            disabled={lines.length <= 1}
                            onClick={() =>
                              setLines((current) => current.filter((l) => l.key !== line.key))
                            }
                          >
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </TableCell>
                      </TableRow>
                      {extras && (
                        <TableRow>
                          <TableCell colSpan={showTaxCodeCol ? 8 : 7} sx={{ pt: 0 }}>
                            <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
                              {materials.length > 0 && (
                                <TextField
                                  select
                                  size="small"
                                  label={`Material for line ${n}`}
                                  value={line.materialId}
                                  onChange={(event) => {
                                    const nextMatId = event.target.value;
                                    const nextMat = materials.find((m) => m.id === nextMatId);
                                    update(line.key, {
                                      materialId: nextMatId,
                                      ...(!line.description.trim() && nextMat
                                        ? { description: nextMat.name }
                                        : {}),
                                      ...(!line.taxCodeManual
                                        ? {
                                            taxCodeId: defaultTaxForLine({
                                              materialId: nextMatId,
                                              ledger: line.ledger,
                                            }),
                                          }
                                        : {}),
                                    });
                                  }}
                                  sx={{ minWidth: 210 }}
                                >
                                  <MenuItem value="">
                                    <em>None</em>
                                  </MenuItem>
                                  {materials
                                    .filter((m) => m.active || m.id === line.materialId)
                                    .map((mat) => (
                                      <MenuItem key={mat.id} value={mat.id}>
                                        {materialLabel(mat)}
                                      </MenuItem>
                                    ))}
                                </TextField>
                              )}
                              {projects.length > 0 && (
                                <TextField
                                  select
                                  size="small"
                                  label={`Project for line ${n}`}
                                  value={line.projectId}
                                  onChange={(event) => {
                                    const nextProjectId = event.target.value;
                                    const nextProject = projects.find((p) => p.id === nextProjectId);
                                    const currentSite = sites.find((s) => s.id === line.siteId);
                                    const clearSite =
                                      Boolean(nextProjectId) &&
                                      Boolean(currentSite?.projectId) &&
                                      currentSite?.projectId !== nextProjectId;
                                    update(line.key, {
                                      projectId: nextProjectId,
                                      ...(clearSite ? { siteId: '' } : {}),
                                      ...(!line.clientId && nextProject?.clientId
                                        ? { clientId: nextProject.clientId }
                                        : {}),
                                    });
                                  }}
                                  sx={{ minWidth: 240 }}
                                >
                                  <MenuItem value="">
                                    <em>None</em>
                                  </MenuItem>
                                  {projects.map((project) => (
                                    <MenuItem key={project.id} value={project.id}>
                                      {projectOptionLabel(project)}
                                    </MenuItem>
                                  ))}
                                </TextField>
                              )}
                              {sites.length > 0 && (
                                <TextField
                                  select
                                  size="small"
                                  label={`Site for line ${n}`}
                                  value={line.siteId}
                                  onChange={(event) =>
                                    update(line.key, { siteId: event.target.value })
                                  }
                                  sx={{ minWidth: 220 }}
                                >
                                  <MenuItem value="">
                                    <em>None</em>
                                  </MenuItem>
                                  {sites
                                    .filter(
                                      (site) =>
                                        !line.projectId ||
                                        !site.projectId ||
                                        site.projectId === line.projectId ||
                                        site.id === line.siteId,
                                    )
                                    .map((site) => (
                                      <MenuItem key={site.id} value={site.id}>
                                        {site.code} · {site.name}
                                      </MenuItem>
                                    ))}
                                </TextField>
                              )}
                              <TextField
                                select
                                size="small"
                                label={`Cost category for line ${n}`}
                                value={line.costCategory}
                                onChange={(event) =>
                                  update(line.key, {
                                    costCategory: event.target.value as ProjectCostCategory | '',
                                  })
                                }
                                error={Boolean(error('costCategory'))}
                                helperText={error('costCategory')}
                                sx={{ minWidth: 210 }}
                              >
                                <MenuItem value="">
                                  <em>Auto (party / ledger)</em>
                                </MenuItem>
                                {PROJECT_COST_CATEGORIES.map((option) => (
                                  <MenuItem key={option.value} value={option.value}>
                                    {option.label}
                                  </MenuItem>
                                ))}
                              </TextField>
                              {clients.length > 0 && (
                                <>
                                  <TextField
                                    select
                                    size="small"
                                    label={`Billable status for line ${n}`}
                                    value={line.billableStatus}
                                    onChange={(event) => {
                                      const nextStatus = event.target.value as BillableStatus;
                                      const currentProject = projects.find(
                                        (p) => p.id === line.projectId,
                                      );
                                      update(line.key, {
                                        billableStatus: nextStatus,
                                        clientId:
                                          nextStatus === 'non_billable'
                                            ? ''
                                            : line.clientId || currentProject?.clientId || '',
                                      });
                                    }}
                                    error={Boolean(error('billableStatus'))}
                                    helperText={error('billableStatus')}
                                    sx={{ minWidth: 180 }}
                                  >
                                    {BILLABLE_STATUS_OPTIONS.map((option) => (
                                      <MenuItem key={option.value} value={option.value}>
                                        {option.label}
                                      </MenuItem>
                                    ))}
                                  </TextField>
                                  {line.billableStatus !== 'non_billable' && (
                                    <TextField
                                      select
                                      size="small"
                                      label={`Client for line ${n}`}
                                      value={line.clientId}
                                      onChange={(event) =>
                                        update(line.key, { clientId: event.target.value })
                                      }
                                      error={Boolean(error('clientId'))}
                                      helperText={error('clientId')}
                                      sx={{ minWidth: 210 }}
                                    >
                                      <MenuItem value="">
                                        <em>None</em>
                                      </MenuItem>
                                      {clients.map((client) => (
                                        <MenuItem key={client.id} value={client.id}>
                                          {partyLabel(client)}
                                        </MenuItem>
                                      ))}
                                    </TextField>
                                  )}
                                </>
                              )}
                            </Stack>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
            <Box sx={{ p: 2 }}>
              <Button
                startIcon={<AddIcon />}
                disabled={saving || isOfflineReadOnly}
                onClick={() =>
                  setLines((current) => [...current, emptyLine(supplier?.defaultTaxCodeId ?? '')])
                }
              >
                Add line
              </Button>
            </Box>
          </Paper>

          <Paper variant="outlined" sx={{ p: 3 }} component="section" aria-label="GST details">
            <Stack spacing={2}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="h6" component="h2">
                  GST details
                </Typography>
                <Chip
                  size="small"
                  variant="outlined"
                  color={interState ? 'info' : 'default'}
                  aria-label="Supply type"
                  label={interState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'}
                />
                {(companyGstin || companyStateCode) && (
                  <Typography variant="caption" color="text.secondary">
                    Recipient (Company): {companyGstin ? `GSTIN ${companyGstin}` : 'Unregistered'}
                    {companyStateCode
                      ? ` · ${stateName(companyStateCode) ?? companyStateCode}`
                      : ''}
                  </Typography>
                )}
              </Stack>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <TextField
                  label="Supplier GSTIN"
                  value={supplierGstin}
                  onChange={(event) => setSupplierGstin(event.target.value.toUpperCase())}
                  slotProps={{ htmlInput: { maxLength: 15 } }}
                  error={Boolean(errors.supplierGstin)}
                  helperText={
                    errors.supplierGstin ??
                    gstinStateMismatchHint(supplierGstin, placeOfSupply) ??
                    '15-character GSTIN; leave blank for unregistered suppliers.'
                  }
                  sx={{ minWidth: 260 }}
                />
                <TextField
                  select
                  label="Place of supply"
                  value={placeOfSupply}
                  onChange={(event) => setPlaceOfSupply(event.target.value)}
                  error={Boolean(errors.placeOfSupply)}
                  helperText={
                    errors.placeOfSupply ??
                    (interState ? 'Another state: IGST applies.' : 'Same state: CGST and SGST apply.')
                  }
                  sx={{ minWidth: 260 }}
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
              <FormControlLabel
                control={
                  <Checkbox
                    checked={inputTaxEligible}
                    onChange={(event) => setInputTaxEligible(event.target.checked)}
                  />
                }
                label="Input tax (ITC) eligible"
              />
              {!inputTaxEligible && (
                <Stack spacing={2}>
                  <Alert severity="warning" aria-label="Ineligible input tax notice">
                    Input tax marked ineligible for ITC. This GST will be flagged as ineligible
                    input tax.
                  </Alert>
                  <TextField
                    label="Ineligible ITC reason"
                    value={inputTaxIneligibleReason}
                    onChange={(event) => setInputTaxIneligibleReason(event.target.value)}
                    placeholder="e.g. Section 17(5) blocked credit"
                    error={Boolean(errors.inputTaxIneligibleReason)}
                    helperText={
                      errors.inputTaxIneligibleReason ??
                      'Reason input tax credit cannot be claimed (e.g. Section 17(5) blocked credit).'
                    }
                    fullWidth
                  />
                </Stack>
              )}
            </Stack>
          </Paper>

          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={2}>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <TextField
                  select
                  label="TDS section"
                  value={tdsSection}
                  onChange={(event) => applyTdsSelection(event.target.value)}
                  error={Boolean(errors.tdsSection)}
                  helperText={errors.tdsSection ?? 'Withheld on the amount before GST.'}
                  sx={{ minWidth: 320 }}
                >
                  <MenuItem value="">
                    <em>No TDS</em>
                  </MenuItem>
                  {tdsOptions.map((section) => (
                    <MenuItem key={section.value} value={section.value}>
                      {section.label}
                    </MenuItem>
                  ))}
                </TextField>
                {tdsSection && (
                  <TextField
                    label="TDS rate (%)"
                    required={!configuredTds || Boolean(activeThreshold?.triggered)}
                    value={tdsRate}
                    onChange={(event) => {
                      const nextRate = event.target.value;
                      setTdsRate(nextRate);
                      const isManual = configuredTds ? nextRate.trim() !== '' : true;
                      setTdsRateManual(isManual);
                      tdsRateManualRef.current = isManual;
                    }}
                    error={Boolean(errors.tdsRateBp)}
                    helperText={
                      errors.tdsRateBp ??
                      (configuredTds && activeThreshold && !activeThreshold.triggered
                        ? 'Below threshold — leave blank for no TDS, or enter a rate to override.'
                        : 'Change it for a lower-deduction certificate.')
                    }
                    slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                    sx={{ maxWidth: 260 }}
                  />
                )}
              </Stack>
              {configuredTds && activeThreshold && (
                <Alert
                  severity={activeThreshold.triggered ? 'warning' : 'info'}
                  aria-label="TDS threshold status"
                >
                  {formatTdsThresholdNotice(activeThreshold)}
                </Alert>
              )}
            </Stack>
          </Paper>

          <Paper variant="outlined" sx={{ p: 3 }} component="section" aria-label="Deductions">
            <Typography variant="h6" component="h2" gutterBottom>
              Deductions
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Amounts withheld from a subcontractor or labour contractor. The contractor is credited
              only with the net payable.
            </Typography>
            {errors.deductions && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {errors.deductions}
              </Alert>
            )}
            <Stack
              direction={{ xs: 'column', md: 'row' }}
              spacing={2}
              useFlexGap
              sx={{ flexWrap: 'wrap' }}
            >
              {DEDUCTION_KINDS.map((kind) => (
                <TextField
                  key={kind.key}
                  label={`${kind.label} (₹)`}
                  value={deductionText[kind.key]}
                  onChange={(event) =>
                    setDeductionText((current) => ({ ...current, [kind.key]: event.target.value }))
                  }
                  error={Boolean(errors[`deductions.${kind.key}`])}
                  helperText={errors[`deductions.${kind.key}`] ?? DEDUCTION_HELP[kind.key]}
                  slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
                  sx={{ flex: 1, minWidth: 200 }}
                />
              ))}
            </Stack>
            {deductions.otherDeductionPaise !== 0 && (
              <TextField
                label="Other deduction details"
                value={otherDeductionNote}
                onChange={(event) => setOtherDeductionNote(event.target.value)}
                error={Boolean(errors['deductions.otherDeductionNote'])}
                helperText={
                  errors['deductions.otherDeductionNote'] ?? 'What the other deduction is for.'
                }
                fullWidth
                sx={{ mt: 2 }}
              />
            )}
          </Paper>

          <BillTotals
            totals={totals}
            deductions={countedDeductions}
            interState={interState}
            inputTaxEligible={inputTaxEligible}
          />

          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
            <Button
              onClick={() =>
                navigate(draft ? `/c/${company.id}/bills/${draft.id}` : `/c/${company.id}/bills`)
              }
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={saving || isOfflineReadOnly}>
              {draft ? 'Save changes' : 'Save bill'}
            </Button>
          </Stack>
        </Stack>
      </Box>
    </Container>
  );
}
