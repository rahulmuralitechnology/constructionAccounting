import { useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  applyCategoryDefaults,
  BILLABLE_STATUS_OPTIONS,
  DOCUMENT_EXTENSIONS,
  evaluateOfficeExpensePolicy,
  expenseTotals,
  formatFileSize,
  formatPaise,
  formatTaxRateBp,
  GST_RATES,
  gstinStateMismatchHint,
  INDIAN_STATES,
  isInterState,
  isInvoiceableParty,
  isPreviewableDocument,
  normalizeBillableStatus,
  normalizeGstin,
  partyLabel,
  PROJECT_COST_CATEGORIES,
  projectOptionLabel,
  RECEIPT_ACCEPT,
  resolveDefaultTaxCodeId,
  resolveDocumentMimeType,
  resolveStoredGstSplit,
  rupeesToPaise,
  sortExpenseCategories,
  stateName,
  taxCodeLabel,
  todayInIndia,
  validateDocumentUpload,
  validateOfficeExpense,
  type BillableStatus,
  type CompanySummary,
  type DimensionValue,
  type ExpenseCategory,
  type ExpensePolicyRule,
  type Ledger,
  type OfficeExpense,
  type OfficeExpenseInput,
  type Party,
  type Project,
  type ProjectCostCategory,
  type TaxCode,
} from '@ledgerworks/domain';
import {
  ApiError,
  createOfficeExpense,
  updateOfficeExpense,
  uploadOfficeExpenseAttachment,
} from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { CameraCaptureDialog } from '../attachments/CameraCaptureDialog';
import { DocumentPreviewDialog, type PreviewDocument } from '../attachments/DocumentPreviewDialog';
import { readBase64 } from '../attachments/file-utils';
import { formatDocumentTaxLabel, resolveFormTax } from '../tax/taxCodeUtils';
import { AddExpenseCategoryDialog } from './CategoryDialog';
import { PolicyFlagsAlert } from './PolicyFlagsAlert';

export interface OfficeExpenseFormData {
  company: CompanySummary;
  companyStateCode?: string;
  companyGstin?: string;
  categories: ExpenseCategory[];
  policies: ExpensePolicyRule[];
  expenseLedgers: Ledger[];
  parties: Party[];
  departments: DimensionValue[];
  projects: Project[];
  sites: DimensionValue[];
  taxCodes?: TaxCode[];
  draft: OfficeExpense | null;
}

const UNREACHABLE = 'Could not reach the LedgerWorks server. Check your connection and try again.';

const toPaise = (text: string) => (text.trim() ? rupeesToPaise(text) : Number.NaN);
const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');

export function OfficeExpenseFormPage() {
  const {
    company,
    companyStateCode = '',
    categories: initialCategories,
    policies,
    expenseLedgers,
    parties,
    departments,
    projects,
    sites,
    taxCodes = [],
    draft,
  } = useLoaderData() as OfficeExpenseFormData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();

  const [categoryOptions, setCategoryOptions] = useState<ExpenseCategory[]>(() =>
    sortExpenseCategories(initialCategories),
  );
  const [category, setCategory] = useState<ExpenseCategory | null>(
    () => categoryOptions.find((cat) => cat.id === draft?.categoryId) ?? null,
  );
  const [expenseLedger, setExpenseLedger] = useState<Ledger | null>(
    () => expenseLedgers.find((ledger) => ledger.id === draft?.expenseLedgerId) ?? null,
  );
  const [expenseDate, setExpenseDate] = useState<Dayjs | null>(
    dayjs(draft?.expenseDate ?? todayInIndia()),
  );
  const [description, setDescription] = useState(draft?.description ?? '');
  const [amount, setAmount] = useState(draft ? (draft.amountPaise / 100).toFixed(2) : '');
  const [taxCodeId, setTaxCodeId] = useState(draft?.taxCodeId ?? '');
  const [taxCodeManual, setTaxCodeManual] = useState(Boolean(draft));
  const [taxRate, setTaxRate] = useState<number>(draft?.taxRate ?? 0);
  const [party, setParty] = useState<Party | null>(
    () => parties.find((candidate) => candidate.id === draft?.partyId) ?? null,
  );
  const [vendorName, setVendorName] = useState(draft?.vendorName ?? '');
  const [vendorGstin, setVendorGstin] = useState(draft?.vendorGstin ?? '');
  const [placeOfSupply, setPlaceOfSupply] = useState(
    draft?.placeOfSupply || companyStateCode || '',
  );
  const [inputTaxEligible, setInputTaxEligible] = useState(draft?.inputTaxEligible ?? true);
  const [inputTaxIneligibleReason, setInputTaxIneligibleReason] = useState(
    draft?.inputTaxIneligibleReason ?? '',
  );
  const [reference, setReference] = useState(draft?.reference ?? '');
  const [departmentId, setDepartmentId] = useState(draft?.departmentId ?? '');
  const [projectId, setProjectId] = useState(draft?.projectId ?? '');
  const [siteId, setSiteId] = useState(draft?.siteId ?? '');
  const [costCategory, setCostCategory] = useState<ProjectCostCategory | ''>(
    draft?.costCategory ?? '',
  );
  const [billableStatus, setBillableStatus] = useState<BillableStatus>(() =>
    normalizeBillableStatus(draft?.billableStatus),
  );
  const clients = parties.filter(
    (candidate) =>
      (candidate.active && isInvoiceableParty(candidate.type)) || candidate.id === draft?.clientId,
  );
  const [client, setClient] = useState<Party | null>(
    () => clients.find((candidate) => candidate.id === draft?.clientId) ?? null,
  );
  const [narration, setNarration] = useState(draft?.narration ?? '');

  const [addingCategory, setAddingCategory] = useState(false);
  const [pendingReceipts, setPendingReceipts] = useState<File[]>([]);
  const [capturingPhoto, setCapturingPhoto] = useState(false);
  const [preview, setPreview] = useState<PreviewDocument | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const parsedAmountPaise = toPaise(amount);
  const previewAmountPaise =
    Number.isFinite(parsedAmountPaise) && parsedAmountPaise > 0 ? parsedAmountPaise : 0;
  const resolvedTax = resolveFormTax(taxCodes, taxCodeId, toIso(expenseDate), taxRate);
  const interState =
    companyStateCode && placeOfSupply ? isInterState(companyStateCode, placeOfSupply) : false;
  const totals = expenseTotals(previewAmountPaise, resolvedTax.taxRate, resolvedTax.taxRateBp, {
    interState,
    inputTaxEligible,
  });
  const gstSplit = resolveStoredGstSplit(totals.taxPaise, interState);
  const gstinStateHint = gstinStateMismatchHint(vendorGstin, placeOfSupply);
  const showTaxCode = taxCodes.length > 0 || Boolean(taxCodeId);
  const livePolicy = evaluateOfficeExpensePolicy(
    {
      categoryId: category?.id ?? '',
      categoryName: category?.name ?? null,
      amountPaise: previewAmountPaise,
    },
    policies,
    (draft?.attachmentCount ?? 0) + pendingReceipts.length,
  );

  function defaultTaxCodeFor(
    nextCategory: ExpenseCategory | null,
    nextLedger: Ledger | null,
    nextParty: Party | null,
  ) {
    return (
      resolveDefaultTaxCodeId({
        itemTaxCodeId: nextCategory?.defaultTaxCodeId,
        ledgerTaxCodeId: nextLedger?.defaultTaxCodeId,
        partyTaxCodeId: nextParty?.defaultTaxCodeId,
      }) ?? ''
    );
  }

  function handleCategoryChange(nextCategory: ExpenseCategory | null, forceApply = false) {
    if (!forceApply && (nextCategory?.id ?? null) === (category?.id ?? null)) {
      return;
    }
    const nextFields = applyCategoryDefaults(
      nextCategory,
      {
        expenseLedgerId: expenseLedger?.id ?? '',
        departmentId: departmentId || null,
        projectId: projectId || null,
        siteId: siteId || null,
      },
      category,
    );
    const nextLedger = nextFields.expenseLedgerId
      ? (expenseLedgers.find((ledger) => ledger.id === nextFields.expenseLedgerId) ?? null)
      : null;
    setCategory(nextCategory);
    setExpenseLedger(nextLedger);
    if (!taxCodeManual) {
      setTaxCodeId(defaultTaxCodeFor(nextCategory, nextLedger, party));
    }
    setDepartmentId(
      nextFields.departmentId && departments.some((dept) => dept.id === nextFields.departmentId)
        ? nextFields.departmentId
        : '',
    );
    setProjectId(
      nextFields.projectId && projects.some((proj) => proj.id === nextFields.projectId)
        ? nextFields.projectId
        : '',
    );
    setSiteId(
      nextFields.siteId && sites.some((site) => site.id === nextFields.siteId)
        ? nextFields.siteId
        : '',
    );
  }

  function toInput(): OfficeExpenseInput {
    return {
      expenseDate: toIso(expenseDate),
      categoryId: category?.id ?? '',
      expenseLedgerId: expenseLedger?.id ?? '',
      partyId: party?.id ?? null,
      vendorName: vendorName.trim(),
      vendorGstin: normalizeGstin(vendorGstin),
      placeOfSupply,
      inputTaxEligible,
      inputTaxIneligibleReason: inputTaxEligible ? '' : inputTaxIneligibleReason.trim(),
      reference: reference.trim(),
      description: description.trim(),
      narration: narration.trim(),
      amountPaise: parsedAmountPaise,
      taxCodeId: resolvedTax.taxCodeId,
      taxRateBp: resolvedTax.taxRateBp,
      taxRate: resolvedTax.taxRate,
      departmentId: departmentId || null,
      projectId: projectId || null,
      siteId: siteId || null,
      costCategory: costCategory || null,
      billableStatus,
      clientId: billableStatus === 'non_billable' ? null : (client?.id ?? null),
    };
  }

  function addPendingReceipt(file: File) {
    const fileProblems = validateDocumentUpload({
      category: 'receipt',
      fileName: file.name,
      sizeBytes: file.size,
    });
    if (fileProblems.file) {
      setErrors((current) => ({ ...current, receipt: fileProblems.file! }));
      return;
    }
    setErrors((current) => ({ ...current, receipt: '' }));
    setPendingReceipts((current) => [...current, file]);
  }

  async function viewPendingReceipt(file: File) {
    const dataBase64 = await readBase64(file);
    const contentType =
      resolveDocumentMimeType({ contentType: file.type, fileName: file.name }) ?? file.type;
    setPreview({
      fileName: file.name,
      contentType,
      dataBase64,
      sizeBytes: file.size,
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = toInput();
    const fieldErrors = validateOfficeExpense(input);
    if (resolvedTax.missingForDate && resolvedTax.helperText) {
      fieldErrors.taxCodeId = resolvedTax.helperText;
    }
    for (const file of pendingReceipts) {
      const fileProblems = validateDocumentUpload({
        category: 'receipt',
        fileName: file.name,
        sizeBytes: file.size,
      });
      if (fileProblems.file) {
        fieldErrors.receipt = fileProblems.file;
        break;
      }
    }
    if (Object.keys(fieldErrors).length > 0) {
      setErrors({ ...fieldErrors, form: 'Check the highlighted fields.' });
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const saved = draft
        ? await updateOfficeExpense(company.id, draft.id, input)
        : await createOfficeExpense(company.id, input);

      for (const file of pendingReceipts) {
        await uploadOfficeExpenseAttachment(company.id, saved.id, {
          category: 'receipt',
          fileName: file.name,
          contentType: file.type,
          dataBase64: await readBase64(file),
        });
      }

      navigate(`/c/${company.id}/expenses/${saved.id}`, {
        replace: true,
        state: { notice: draft ? 'Office expense saved.' : 'Office expense created.' },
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

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <Stack spacing={3}>
          <Box>
            <Typography variant="overline" color="secondary" component="p">
              {company.legalName}
            </Typography>
            <Typography variant="h4" component="h1">
              {draft ? `Edit office expense ${draft.expenseNumber}` : 'New office expense'}
            </Typography>
          </Box>

          {errors.form && <Alert severity="error">{errors.form}</Alert>}

          <Paper variant="outlined" sx={{ p: 3 }}>
            <Grid container spacing={2.5}>
              <Grid size={{ xs: 12, sm: 4 }}>
                <DatePicker
                  label="Expense date"
                  format="DD/MM/YYYY"
                  value={expenseDate}
                  onChange={(next) => setExpenseDate(next)}
                  slotProps={{
                    textField: {
                      fullWidth: true,
                      required: true,
                      error: Boolean(errors.expenseDate),
                      helperText: errors.expenseDate,
                    },
                  }}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 8 }}>
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1.5}
                  sx={{ alignItems: { sm: 'flex-start' } }}
                >
                  <Autocomplete
                    sx={{ flex: 1 }}
                    options={categoryOptions}
                    value={category}
                    onChange={(_, next) => handleCategoryChange(next)}
                    getOptionLabel={(option) => option.name}
                    isOptionEqualToValue={(a, b) => a.id === b.id}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Category"
                        required
                        error={Boolean(errors.categoryId)}
                        helperText={errors.categoryId}
                      />
                    )}
                  />
                  <Button
                    type="button"
                    variant="outlined"
                    startIcon={<AddIcon />}
                    disabled={isOfflineReadOnly}
                    onClick={() => setAddingCategory(true)}
                    sx={{ height: 56, whiteSpace: 'nowrap' }}
                  >
                    Add custom category
                  </Button>
                </Stack>
              </Grid>

              <Grid size={{ xs: 12, sm: 6 }}>
                <Autocomplete
                  options={expenseLedgers}
                  value={expenseLedger}
                  onChange={(_, next) => {
                    setExpenseLedger(next);
                    if (!taxCodeManual) {
                      setTaxCodeId(defaultTaxCodeFor(category, next, party));
                    }
                  }}
                  getOptionLabel={(ledger) => ledger.name}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Expense ledger"
                      required
                      error={Boolean(errors.expenseLedgerId)}
                      helperText={errors.expenseLedgerId}
                    />
                  )}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  fullWidth
                  label="Description"
                  required
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  error={Boolean(errors.description)}
                  helperText={errors.description}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: showTaxCode ? 3 : 4 }}>
                <TextField
                  fullWidth
                  label="Amount (₹)"
                  required
                  inputProps={{ inputMode: 'decimal' }}
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  error={Boolean(errors.amountPaise)}
                  helperText={errors.amountPaise}
                />
              </Grid>

              {showTaxCode && (
                <Grid size={{ xs: 12, sm: 3 }}>
                  <TextField
                    select
                    fullWidth
                    label="Tax code"
                    value={taxCodeId}
                    onChange={(event) => {
                      setTaxCodeId(event.target.value);
                      setTaxCodeManual(true);
                    }}
                    error={Boolean(errors.taxCodeId) || resolvedTax.missingForDate}
                    helperText={
                      errors.taxCodeId ??
                      (resolvedTax.missingForDate ? resolvedTax.helperText : undefined)
                    }
                  >
                    <MenuItem value="">Manual</MenuItem>
                    {taxCodes
                      .filter((tc) => tc.active || tc.id === taxCodeId)
                      .map((tc) => (
                        <MenuItem key={tc.id} value={tc.id}>
                          {taxCodeLabel(tc)}
                        </MenuItem>
                      ))}
                  </TextField>
                </Grid>
              )}

              <Grid size={{ xs: 12, sm: showTaxCode ? 3 : 4 }}>
                {taxCodeId ? (
                  <TextField
                    fullWidth
                    label="GST rate"
                    value={
                      resolvedTax.taxRateBp !== null
                        ? formatTaxRateBp(resolvedTax.taxRateBp)
                        : '—'
                    }
                    slotProps={{
                      input: { readOnly: true },
                      htmlInput: { style: { textAlign: 'right' } },
                    }}
                    error={Boolean(errors.taxRate) || resolvedTax.missingForDate}
                    helperText={
                      errors.taxRate ??
                      (!resolvedTax.missingForDate ? resolvedTax.helperText : undefined)
                    }
                  />
                ) : (
                  <TextField
                    select
                    fullWidth
                    label="GST rate"
                    value={taxRate}
                    onChange={(event) => setTaxRate(Number(event.target.value))}
                    error={Boolean(errors.taxRate)}
                    helperText={errors.taxRate}
                  >
                    {GST_RATES.map((rate) => (
                      <MenuItem key={rate} value={rate}>
                        {rate}%
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              </Grid>

              <Grid size={{ xs: 12, sm: showTaxCode ? 3 : 4 }}>
                <TextField
                  fullWidth
                  label="Reference"
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  error={Boolean(errors.reference)}
                  helperText={errors.reference ?? 'Bill, receipt or meter number'}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 6 }}>
                <Autocomplete
                  options={parties}
                  value={party}
                  onChange={(_, next) => {
                    setParty(next);
                    if (next) {
                      setVendorGstin(next.gstin ?? '');
                      if (next.stateCode) {
                        setPlaceOfSupply(next.stateCode);
                      }
                      setErrors((current) => ({
                        ...current,
                        vendorGstin: '',
                        placeOfSupply: '',
                      }));
                    }
                    if (!taxCodeManual) {
                      setTaxCodeId(defaultTaxCodeFor(category, expenseLedger, next));
                    }
                  }}
                  getOptionLabel={partyLabel}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Supplier or party"
                      error={Boolean(errors.partyId)}
                      helperText={errors.partyId ?? 'Optional: link a registered party'}
                    />
                  )}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  fullWidth
                  label="Vendor or payee"
                  value={vendorName}
                  onChange={(event) => setVendorName(event.target.value)}
                  error={Boolean(errors.vendorName)}
                  helperText={errors.vendorName ?? 'Payee name when not linked to a party'}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <TextField
                  select
                  fullWidth
                  label="Department"
                  value={departmentId}
                  onChange={(event) => setDepartmentId(event.target.value)}
                  error={Boolean(errors.departmentId)}
                  helperText={errors.departmentId}
                >
                  <MenuItem value="">None</MenuItem>
                  {departments.map((dept) => (
                    <MenuItem key={dept.id} value={dept.id}>
                      {dept.code} · {dept.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <TextField
                  select
                  fullWidth
                  label="Project"
                  required={billableStatus === 'billable'}
                  value={projectId}
                  onChange={(event) => {
                    const nextProjectId = event.target.value;
                    setProjectId(nextProjectId);
                    const currentSite = sites.find((candidate) => candidate.id === siteId);
                    if (
                      nextProjectId &&
                      currentSite?.projectId &&
                      currentSite.projectId !== nextProjectId
                    ) {
                      setSiteId('');
                    }
                    setErrors((current) => ({ ...current, projectId: '' }));
                  }}
                  error={Boolean(errors.projectId)}
                  helperText={errors.projectId}
                >
                  <MenuItem value="">None</MenuItem>
                  {projects.map((proj) => (
                    <MenuItem key={proj.id} value={proj.id}>
                      {projectOptionLabel(proj)}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <TextField
                  select
                  fullWidth
                  label="Site"
                  value={siteId}
                  onChange={(event) => setSiteId(event.target.value)}
                  error={Boolean(errors.siteId)}
                  helperText={errors.siteId}
                >
                  <MenuItem value="">None</MenuItem>
                  {sites
                    .filter(
                      (site) =>
                        !projectId ||
                        !site.projectId ||
                        site.projectId === projectId ||
                        site.id === siteId,
                    )
                    .map((site) => (
                      <MenuItem key={site.id} value={site.id}>
                        {site.code} · {site.name}
                      </MenuItem>
                    ))}
                </TextField>
              </Grid>

              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <TextField
                  select
                  fullWidth
                  label="Cost category"
                  value={costCategory}
                  onChange={(event) =>
                    setCostCategory(event.target.value as ProjectCostCategory | '')
                  }
                  error={Boolean(errors.costCategory)}
                  helperText={errors.costCategory}
                >
                  <MenuItem value="">Auto (category / ledger)</MenuItem>
                  {PROJECT_COST_CATEGORIES.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  select
                  fullWidth
                  label="Billable status"
                  value={billableStatus}
                  onChange={(event) => {
                    const nextStatus = event.target.value as BillableStatus;
                    setBillableStatus(nextStatus);
                    if (nextStatus === 'non_billable') {
                      setClient(null);
                    }
                    setErrors((current) => ({
                      ...current,
                      billableStatus: '',
                      projectId: '',
                      clientId: '',
                    }));
                  }}
                  error={Boolean(errors.billableStatus)}
                  helperText={
                    errors.billableStatus ??
                    'Mark recoverable client/project expenses as Billable or Pending review'
                  }
                >
                  {BILLABLE_STATUS_OPTIONS.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              <Grid size={{ xs: 12, sm: 6 }}>
                <Autocomplete
                  options={clients}
                  value={client}
                  onChange={(_, next) => {
                    setClient(next);
                    setErrors((current) => ({ ...current, clientId: '' }));
                  }}
                  getOptionLabel={partyLabel}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Client"
                      required={billableStatus === 'billable'}
                      error={Boolean(errors.clientId)}
                      helperText={
                        errors.clientId ??
                        (billableStatus === 'billable'
                          ? 'Required: client to bill for this expense'
                          : 'Optional: link client when recoverable')
                      }
                    />
                  )}
                />
              </Grid>

              <Grid size={{ xs: 12 }}>
                <TextField
                  fullWidth
                  multiline
                  minRows={2}
                  label="Narration"
                  value={narration}
                  onChange={(event) => setNarration(event.target.value)}
                  error={Boolean(errors.narration)}
                  helperText={errors.narration}
                />
              </Grid>
            </Grid>
          </Paper>

          <Paper
            variant="outlined"
            component="section"
            aria-label="GST details"
            sx={{ p: 3 }}
          >
            <Stack spacing={2}>
              <Typography variant="h6" component="h2">
                GST details
              </Typography>
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    fullWidth
                    label="Vendor GSTIN"
                    value={vendorGstin}
                    onChange={(event) => {
                      setVendorGstin(event.target.value.toUpperCase());
                      setErrors((current) => ({ ...current, vendorGstin: '' }));
                    }}
                    slotProps={{ htmlInput: { maxLength: 15 } }}
                    error={Boolean(errors.vendorGstin)}
                    helperText={
                      errors.vendorGstin ||
                      gstinStateHint ||
                      '15-character GSTIN if vendor is GST-registered'
                    }
                  />
                </Grid>

                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    select
                    fullWidth
                    label="Place of supply"
                    value={placeOfSupply}
                    onChange={(event) => {
                      setPlaceOfSupply(event.target.value);
                      setErrors((current) => ({ ...current, placeOfSupply: '' }));
                    }}
                    error={Boolean(errors.placeOfSupply)}
                    helperText={
                      errors.placeOfSupply ??
                      (!companyStateCode
                        ? 'Set company state in Company Profile for automatic IGST/CGST split'
                        : interState
                          ? `Inter-state from ${stateName(companyStateCode) ?? companyStateCode}: IGST applies`
                          : `Intra-state (${stateName(companyStateCode) ?? companyStateCode}): CGST + SGST apply`)
                    }
                  >
                    <MenuItem value="">Select state</MenuItem>
                    {INDIAN_STATES.map((state) => (
                      <MenuItem key={state.code} value={state.code}>
                        {state.code} — {state.name}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 12 }}>
                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={inputTaxEligible}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setInputTaxEligible(checked);
                          if (checked) setInputTaxIneligibleReason('');
                          setErrors((current) => ({
                            ...current,
                            inputTaxIneligibleReason: '',
                          }));
                        }}
                      />
                    }
                    label="Input tax (ITC) eligible"
                  />
                </Grid>

                {!inputTaxEligible && (
                  <>
                    <Grid size={{ xs: 12 }}>
                      <Alert severity="warning">
                        Input tax marked ineligible for ITC. Tax will be flagged as blocked /
                        non-creditable credit.
                      </Alert>
                    </Grid>
                    <Grid size={{ xs: 12 }}>
                      <TextField
                        fullWidth
                        label="Ineligible ITC reason"
                        value={inputTaxIneligibleReason}
                        onChange={(event) => {
                          setInputTaxIneligibleReason(event.target.value);
                          setErrors((current) => ({
                            ...current,
                            inputTaxIneligibleReason: '',
                          }));
                        }}
                        error={Boolean(errors.inputTaxIneligibleReason)}
                        helperText={
                          errors.inputTaxIneligibleReason ??
                          'Optional (e.g. Section 17(5) blocked credit, personal or exempt use)'
                        }
                      />
                    </Grid>
                  </>
                )}
              </Grid>
            </Stack>
          </Paper>

          <Paper
            variant="outlined"
            component="section"
            aria-label="Receipts and bills"
            sx={{ p: 3 }}
          >
            <Stack spacing={2}>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1.5}
                sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
              >
                <Box>
                  <Typography variant="h6" component="h2">
                    Receipts and bills
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Attach receipt photos or PDF bills now, or upload them after saving.
                  </Typography>
                </Box>
                <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }}>
                  <Button
                    component="label"
                    variant="outlined"
                    startIcon={<AttachFileIcon />}
                    disabled={saving || isOfflineReadOnly}
                  >
                    Attach receipt
                    <input
                      hidden
                      type="file"
                      aria-label="Receipt file"
                      disabled={saving || isOfflineReadOnly}
                      accept={`${RECEIPT_ACCEPT},${DOCUMENT_EXTENSIONS.map((ext) => `.${ext}`).join(',')}`}
                      onChange={(event) => {
                        const selected = event.target.files?.[0];
                        event.target.value = '';
                        if (selected) addPendingReceipt(selected);
                      }}
                    />
                  </Button>
                  <Button
                    type="button"
                    variant="outlined"
                    startIcon={<PhotoCameraIcon />}
                    disabled={saving || isOfflineReadOnly}
                    onClick={() => setCapturingPhoto(true)}
                  >
                    Capture photo
                  </Button>
                </Stack>
              </Stack>

              {errors.receipt && <Alert severity="error">{errors.receipt}</Alert>}

              {pendingReceipts.length > 0 && (
                <Stack spacing={1}>
                  {pendingReceipts.map((file, idx) => (
                    <Stack
                      key={`${file.name}-${idx}`}
                      direction="row"
                      spacing={1}
                      sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                    >
                      <Chip
                        size="small"
                        color="success"
                        variant="outlined"
                        label="Ready to attach"
                      />
                      <Typography variant="body2">{file.name}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        ({formatFileSize(file.size)})
                      </Typography>
                      {isPreviewableDocument({ fileName: file.name, contentType: file.type }) && (
                        <IconButton
                          size="small"
                          aria-label={`View ${file.name}`}
                          onClick={() => void viewPendingReceipt(file)}
                        >
                          <VisibilityIcon fontSize="small" />
                        </IconButton>
                      )}
                      <IconButton
                        size="small"
                        aria-label={`Remove ${file.name}`}
                        disabled={saving}
                        onClick={() =>
                          setPendingReceipts((current) => current.filter((_, i) => i !== idx))
                        }
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Stack>
                  ))}
                </Stack>
              )}
            </Stack>
          </Paper>

          {livePolicy.flags.length > 0 && <PolicyFlagsAlert flags={livePolicy.flags} />}

          <Paper variant="outlined" sx={{ p: 2.5, alignSelf: 'flex-end', minWidth: 300 }}>
            <Stack spacing={1}>
              {!inputTaxEligible && (
                <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Chip
                    size="small"
                    color="warning"
                    aria-label="Input tax status"
                    label="Ineligible ITC"
                  />
                </Box>
              )}
              <Stack direction="row" sx={{ justifyContent: 'space-between' }} spacing={4}>
                <Typography color="text.secondary">Base amount</Typography>
                <Typography aria-label="Base amount">{formatPaise(totals.amountPaise)}</Typography>
              </Stack>
              {interState ? (
                <Stack direction="row" sx={{ justifyContent: 'space-between' }} spacing={4}>
                  <Typography color="text.secondary">IGST</Typography>
                  <Typography aria-label="IGST">{formatPaise(gstSplit.igstPaise)}</Typography>
                </Stack>
              ) : (
                <>
                  <Stack direction="row" sx={{ justifyContent: 'space-between' }} spacing={4}>
                    <Typography color="text.secondary">CGST</Typography>
                    <Typography aria-label="CGST">{formatPaise(gstSplit.cgstPaise)}</Typography>
                  </Stack>
                  <Stack direction="row" sx={{ justifyContent: 'space-between' }} spacing={4}>
                    <Typography color="text.secondary">SGST</Typography>
                    <Typography aria-label="SGST">{formatPaise(gstSplit.sgstPaise)}</Typography>
                  </Stack>
                </>
              )}
              <Stack direction="row" sx={{ justifyContent: 'space-between' }} spacing={4}>
                <Typography color="text.secondary">
                  GST ({formatDocumentTaxLabel(resolvedTax.taxRate, resolvedTax.taxRateBp)})
                </Typography>
                <Typography aria-label="GST">{formatPaise(totals.taxPaise)}</Typography>
              </Stack>
              <Stack direction="row" sx={{ justifyContent: 'space-between' }} spacing={4}>
                <Typography sx={{ fontWeight: 600 }}>Total</Typography>
                <Typography sx={{ fontWeight: 600 }} aria-label="Expense total">
                  {formatPaise(totals.totalPaise)}
                </Typography>
              </Stack>
            </Stack>
          </Paper>

          <Stack direction="row" spacing={1.5}>
            <Button type="submit" variant="contained" disabled={saving || isOfflineReadOnly}>
              Save expense
            </Button>
            <Button
              variant="outlined"
              disabled={saving}
              onClick={() =>
                navigate(
                  draft ? `/c/${company.id}/expenses/${draft.id}` : `/c/${company.id}/expenses`,
                )
              }
            >
              Cancel
            </Button>
          </Stack>
        </Stack>
      </Box>

      {addingCategory && (
        <AddExpenseCategoryDialog
          companyId={company.id}
          expenseLedgers={expenseLedgers}
          departments={departments}
          projects={projects}
          sites={sites}
          taxCodes={taxCodes}
          onClose={() => setAddingCategory(false)}
          onCreated={(created) => {
            setCategoryOptions((prev) => sortExpenseCategories([...prev, created]));
            handleCategoryChange(created, true);
            setAddingCategory(false);
          }}
        />
      )}

      <CameraCaptureDialog
        open={capturingPhoto}
        onClose={() => setCapturingPhoto(false)}
        onCapture={(capturedFile) => addPendingReceipt(capturedFile)}
      />

      <DocumentPreviewDialog target={preview} onClose={() => setPreview(null)} />
    </Container>
  );
}
