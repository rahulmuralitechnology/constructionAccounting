import { useMemo, useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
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
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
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
import { QuickEntryGrid, type QuickEntryColumn } from '@ledgerworks/ui';
import {
  ApiError,
  createOfficeExpense,
  submitOfficeExpense,
  updateOfficeExpense,
  uploadOfficeExpenseAttachment,
} from '../../api';
import { HelpTip } from '../../components/HelpTip';
import { PLAIN_HELP } from '../../help/plainHelp';
import { FormStepBadge } from '../../components/FormStepBadge';
import { PageBreadcrumbs } from '../../components/PageBreadcrumbs';
import { PlainMoneySummary } from '../../components/PlainMoneySummary';
import { StickyActionBar } from '../../components/StickyActionBar';
import { shouldShowSiteSelector, sitesForProject } from '../../components/smartClassification';
import { isTrackingTagEnabled } from '../../components/trackingTags';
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
  copyOfExpense?: OfficeExpense | null;
}

interface BatchExpenseRow {
  id: string;
  expenseDate: string;
  categoryId: string;
  description: string;
  amount: string;
  taxRate: number;
  projectId: string;
}

let nextBatchId = 1;
const makeBatchRow = (defaultCategoryId = ''): BatchExpenseRow => ({
  id: `exp-row-${nextBatchId++}`,
  expenseDate: todayInIndia(),
  categoryId: defaultCategoryId,
  description: '',
  amount: '',
  taxRate: 0,
  projectId: '',
});

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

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
    copyOfExpense = null,
  } = useLoaderData() as OfficeExpenseFormData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const source = draft ?? copyOfExpense;

  const [entryMode, setEntryMode] = useState<'single' | 'batch'>('single');

  const [categoryOptions, setCategoryOptions] = useState<ExpenseCategory[]>(() =>
    sortExpenseCategories(initialCategories),
  );
  const [category, setCategory] = useState<ExpenseCategory | null>(
    () => categoryOptions.find((cat) => cat.id === source?.categoryId) ?? null,
  );
  const [expenseLedger, setExpenseLedger] = useState<Ledger | null>(
    () => expenseLedgers.find((ledger) => ledger.id === source?.expenseLedgerId) ?? null,
  );
  const [expenseDate, setExpenseDate] = useState<Dayjs | null>(
    dayjs(draft?.expenseDate ?? todayInIndia()),
  );
  const [description, setDescription] = useState(source?.description ?? '');
  const [amount, setAmount] = useState(source ? (source.amountPaise / 100).toFixed(2) : '');
  const [taxCodeId, setTaxCodeId] = useState(source?.taxCodeId ?? '');
  const [taxCodeManual, setTaxCodeManual] = useState(Boolean(source));
  const [taxRate, setTaxRate] = useState<number>(source?.taxRate ?? 0);
  const [party, setParty] = useState<Party | null>(
    () => parties.find((candidate) => candidate.id === source?.partyId) ?? null,
  );
  const [vendorName, setVendorName] = useState(source?.vendorName ?? '');
  const [vendorGstin, setVendorGstin] = useState(source?.vendorGstin ?? '');
  const [placeOfSupply, setPlaceOfSupply] = useState(
    source?.placeOfSupply || companyStateCode || '',
  );
  const [inputTaxEligible, setInputTaxEligible] = useState(source?.inputTaxEligible ?? true);
  const [inputTaxIneligibleReason, setInputTaxIneligibleReason] = useState(
    source?.inputTaxIneligibleReason ?? '',
  );
  const [reference, setReference] = useState(draft?.reference ?? '');
  const [departmentId, setDepartmentId] = useState(source?.departmentId ?? '');
  const [projectId, setProjectId] = useState(source?.projectId ?? '');
  const [siteId, setSiteId] = useState(source?.siteId ?? '');
  const [costCategory, setCostCategory] = useState<ProjectCostCategory | ''>(
    source?.costCategory ?? '',
  );
  const [billableStatus, setBillableStatus] = useState<BillableStatus>(() =>
    normalizeBillableStatus(source?.billableStatus),
  );
  const clients = parties.filter(
    (candidate) =>
      (candidate.active && isInvoiceableParty(candidate.type)) || candidate.id === source?.clientId,
  );
  const [client, setClient] = useState<Party | null>(
    () => clients.find((candidate) => candidate.id === source?.clientId) ?? null,
  );
  const [narration, setNarration] = useState(source?.narration ?? '');

  const [addingCategory, setAddingCategory] = useState(false);
  const [pendingReceipts, setPendingReceipts] = useState<File[]>([]);
  const [capturingPhoto, setCapturingPhoto] = useState(false);
  const [preview, setPreview] = useState<PreviewDocument | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const [gstExpanded, setGstExpanded] = useState(
    Boolean(
      source?.vendorGstin ||
        source?.inputTaxEligible === false ||
        (source?.placeOfSupply && companyStateCode && source.placeOfSupply !== companyStateCode),
    ),
  );
  const [billableExpanded, setBillableExpanded] = useState(
    Boolean(source && source.billableStatus !== 'non_billable'),
  );

  // Batch QuickEntryGrid state
  const defaultBatchCategory = categoryOptions[0]?.id ?? '';
  const [batchRows, setBatchRows] = useState<BatchExpenseRow[]>(() => [
    makeBatchRow(defaultBatchCategory),
    makeBatchRow(defaultBatchCategory),
  ]);
  const [batchErrors, setBatchErrors] = useState<Record<number, Record<string, string>>>({});
  const [batchErrorBanner, setBatchErrorBanner] = useState<string | null>(null);
  const [batchSaving, setBatchSaving] = useState(false);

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

  const showDepartmentField = isTrackingTagEnabled(
    company.id,
    'department',
    departments,
    departmentId,
  );
  const showSiteField = shouldShowSiteSelector(projectId, sites, siteId);
  const availableSites = projectId ? sitesForProject(projectId, sites) : [];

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

  async function saveSingle(andSubmit = false) {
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
      if (fieldErrors.vendorGstin || fieldErrors.placeOfSupply || fieldErrors.inputTaxIneligibleReason) {
        setGstExpanded(true);
      }
      if (fieldErrors.billableStatus || fieldErrors.clientId) {
        setBillableExpanded(true);
      }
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
      if (andSubmit) {
        await submitOfficeExpense(company.id, saved.id);
      }

      navigate(`/c/${company.id}/expenses/${saved.id}`, {
        replace: true,
        state: {
          notice: andSubmit
            ? 'Office expense saved and submitted.'
            : draft
              ? 'Office expense saved.'
              : 'Office expense created.',
        },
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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void saveSingle(false);
  }

  function buildBatchInput(row: BatchExpenseRow): OfficeExpenseInput {
    const cat = categoryOptions.find((c) => c.id === row.categoryId) ?? null;
    const ledger =
      (cat?.defaultLedgerId
        ? expenseLedgers.find((l) => l.id === cat.defaultLedgerId)
        : undefined) ??
      expenseLedgers[0] ??
      null;
    const matchedTaxCode = taxCodes.find(
      (tc) => tc.active && tc.currentRateBp === row.taxRate * 100,
    );
    return {
      expenseDate: row.expenseDate,
      categoryId: cat?.id ?? '',
      expenseLedgerId: ledger?.id ?? '',
      partyId: null,
      vendorName: '',
      vendorGstin: '',
      placeOfSupply: companyStateCode || '',
      inputTaxEligible: true,
      inputTaxIneligibleReason: '',
      reference: '',
      description: row.description.trim(),
      narration: '',
      amountPaise: toPaise(row.amount),
      taxCodeId: matchedTaxCode?.id ?? null,
      taxRateBp: matchedTaxCode?.currentRateBp ?? row.taxRate * 100,
      taxRate: row.taxRate,
      departmentId: null,
      projectId: row.projectId || null,
      siteId: null,
      costCategory: null,
      billableStatus: 'non_billable',
      clientId: null,
    };
  }

  async function saveBatchRows() {
    const activeEntries = batchRows
      .map((row, index) => ({ row, index }))
      .filter(
        ({ row }) =>
          row.description.trim() !== '' || row.amount.trim() !== '' || batchRows.length === 1,
      );

    if (activeEntries.length === 0) {
      setBatchErrorBanner('Enter at least one expense row before saving.');
      return;
    }

    // Atomic pre-validation across ALL rows: block saving if ANY row fails so nothing is half-saved.
    const nextRowErrors: Record<number, Record<string, string>> = {};
    const validInputs: OfficeExpenseInput[] = [];
    for (const { row, index } of activeEntries) {
      const input = buildBatchInput(row);
      const fieldErrors = validateOfficeExpense(input);
      if (Object.keys(fieldErrors).length > 0) {
        nextRowErrors[index] = {
          ...(fieldErrors.expenseDate ? { expenseDate: fieldErrors.expenseDate } : {}),
          ...(fieldErrors.categoryId ? { categoryId: fieldErrors.categoryId } : {}),
          ...(fieldErrors.description ? { description: fieldErrors.description } : {}),
          ...(fieldErrors.amountPaise ? { amount: fieldErrors.amountPaise } : {}),
          ...(fieldErrors.expenseLedgerId && !fieldErrors.categoryId
            ? { categoryId: fieldErrors.expenseLedgerId }
            : {}),
        };
      } else {
        validInputs.push(input);
      }
    }

    if (Object.keys(nextRowErrors).length > 0) {
      setBatchErrors(nextRowErrors);
      setBatchErrorBanner(
        'Fix the highlighted rows before saving — nothing has been saved yet.',
      );
      return;
    }

    setBatchErrors({});
    setBatchErrorBanner(null);
    setBatchSaving(true);
    try {
      for (const input of validInputs) {
        await createOfficeExpense(company.id, input);
      }
      navigate(`/c/${company.id}/expenses`, {
        replace: true,
        state: {
          notice: `Saved ${validInputs.length} expense${validInputs.length === 1 ? '' : 's'}.`,
        },
      });
    } catch (error) {
      setBatchErrorBanner(error instanceof ApiError ? error.message : UNREACHABLE);
      setBatchSaving(false);
    }
  }

  function handleBatchPaste(matrix: string[][], startRowIndex: number) {
    setBatchRows((current) => {
      const next = [...current];
      matrix.forEach((cells, offset) => {
        const targetIndex = startRowIndex + offset;
        let dateCell = todayInIndia();
        let catId = defaultBatchCategory;
        let descCell = '';
        let amountCell = '';
        if (cells.length === 2) {
          [descCell = '', amountCell = ''] = cells;
        } else if (cells.length === 3) {
          const [catName = '', desc = '', amt = ''] = cells;
          const matchedCat = categoryOptions.find(
            (c) => c.name.toLowerCase() === catName.trim().toLowerCase(),
          );
          catId = matchedCat?.id ?? defaultBatchCategory;
          descCell = desc;
          amountCell = amt;
        } else if (cells.length >= 4) {
          const [dt = '', catName = '', desc = '', amt = ''] = cells;
          if (/^\d{4}-\d{2}-\d{2}$/.test(dt.trim())) dateCell = dt.trim();
          const matchedCat = categoryOptions.find(
            (c) => c.name.toLowerCase() === catName.trim().toLowerCase(),
          );
          catId = matchedCat?.id ?? defaultBatchCategory;
          descCell = desc;
          amountCell = amt;
        }

        const updated: BatchExpenseRow = {
          ...(next[targetIndex] ?? makeBatchRow(catId)),
          expenseDate: dateCell,
          categoryId: catId,
          description: descCell,
          amount: amountCell.replace(/[₹,\s]/g, ''),
        };
        if (targetIndex < next.length) next[targetIndex] = updated;
        else next.push(updated);
      });
      return next;
    });
    setBatchErrors({});
    setBatchErrorBanner(null);
  }

  const batchColumns = useMemo<QuickEntryColumn<BatchExpenseRow>[]>(
    () => [
      {
        key: 'expenseDate',
        label: 'Date',
        required: true,
        width: 145,
        renderCell: (row, rowIndex, ctx) => (
          <TextField
            type="date"
            size="small"
            fullWidth
            value={row.expenseDate}
            onChange={(event) => {
              const val = event.target.value;
              setBatchRows((cur) => cur.map((r, i) => (i === rowIndex ? { ...r, expenseDate: val } : r)));
            }}
            onKeyDown={ctx.onKeyDown}
            error={Boolean(ctx.fieldErrors.expenseDate)}
            helperText={ctx.fieldErrors.expenseDate}
            slotProps={{ htmlInput: { 'aria-label': `Date for row ${rowIndex + 1}` } }}
          />
        ),
      },
      {
        key: 'categoryId',
        label: 'Category',
        required: true,
        minWidth: 170,
        renderCell: (row, rowIndex, ctx) => (
          <TextField
            select
            size="small"
            fullWidth
            value={row.categoryId}
            onChange={(event) => {
              const val = event.target.value;
              setBatchRows((cur) => cur.map((r, i) => (i === rowIndex ? { ...r, categoryId: val } : r)));
            }}
            onKeyDown={ctx.onKeyDown}
            error={Boolean(ctx.fieldErrors.categoryId)}
            helperText={ctx.fieldErrors.categoryId}
            slotProps={{
              select: { inputProps: { 'aria-label': `Category for row ${rowIndex + 1}` } },
            }}
          >
            {categoryOptions.map((cat) => (
              <MenuItem key={cat.id} value={cat.id}>
                {cat.name}
              </MenuItem>
            ))}
          </TextField>
        ),
      },
      {
        key: 'description',
        label: 'Description',
        required: true,
        minWidth: 200,
        renderCell: (row, rowIndex, ctx) => (
          <TextField
            size="small"
            fullWidth
            placeholder="e.g. Site tea & snacks"
            value={row.description}
            onChange={(event) => {
              const val = event.target.value;
              setBatchRows((cur) => cur.map((r, i) => (i === rowIndex ? { ...r, description: val } : r)));
            }}
            onKeyDown={ctx.onKeyDown}
            error={Boolean(ctx.fieldErrors.description)}
            helperText={ctx.fieldErrors.description}
            slotProps={{ htmlInput: { 'aria-label': `Description for row ${rowIndex + 1}` } }}
          />
        ),
      },
      {
        key: 'amount',
        label: 'Amount (₹)',
        required: true,
        align: 'right',
        width: 135,
        renderCell: (row, rowIndex, ctx) => (
          <TextField
            size="small"
            fullWidth
            value={row.amount}
            onChange={(event) => {
              const val = event.target.value;
              setBatchRows((cur) => cur.map((r, i) => (i === rowIndex ? { ...r, amount: val } : r)));
            }}
            onKeyDown={ctx.onKeyDown}
            error={Boolean(ctx.fieldErrors.amount)}
            helperText={ctx.fieldErrors.amount}
            slotProps={{
              htmlInput: {
                'aria-label': `Amount for row ${rowIndex + 1}`,
                inputMode: 'decimal',
                style: { textAlign: 'right' },
              },
            }}
          />
        ),
      },
      {
        key: 'taxRate',
        label: 'GST %',
        width: 100,
        renderCell: (row, rowIndex, ctx) => (
          <TextField
            select
            size="small"
            fullWidth
            value={row.taxRate}
            onChange={(event) => {
              const val = Number(event.target.value);
              setBatchRows((cur) => cur.map((r, i) => (i === rowIndex ? { ...r, taxRate: val } : r)));
            }}
            onKeyDown={ctx.onKeyDown}
            slotProps={{
              select: { inputProps: { 'aria-label': `GST for row ${rowIndex + 1}` } },
            }}
          >
            {GST_RATES.map((rate) => (
              <MenuItem key={rate} value={rate}>
                {rate}%
              </MenuItem>
            ))}
          </TextField>
        ),
      },
      ...(projects.length > 0
        ? [
            {
              key: 'projectId',
              label: 'Project',
              minWidth: 165,
              renderCell: (row: BatchExpenseRow, rowIndex: number, ctx: { onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void }) => (
                <TextField
                  select
                  size="small"
                  fullWidth
                  value={row.projectId}
                  onChange={(event) => {
                    const val = event.target.value;
                    setBatchRows((cur) => cur.map((r, i) => (i === rowIndex ? { ...r, projectId: val } : r)));
                  }}
                  onKeyDown={ctx.onKeyDown}
                  slotProps={{
                    select: { inputProps: { 'aria-label': `Project for row ${rowIndex + 1}` } },
                  }}
                >
                  <MenuItem value="">
                    <em>None</em>
                  </MenuItem>
                  {projects.map((p) => (
                    <MenuItem key={p.id} value={p.id}>
                      {p.code} · {p.name}
                    </MenuItem>
                  ))}
                </TextField>
              ),
            },
          ]
        : []),
    ],
    [categoryOptions, projects],
  );

  const batchTotalPaise = batchRows.reduce((sum, row) => {
    const base = toPaise(row.amount);
    if (!Number.isFinite(base) || base <= 0) return sum;
    return sum + base + Math.round((base * row.taxRate) / 100);
  }, 0);

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <PageBreadcrumbs
            items={[
              { label: 'Overview', to: `/c/${company.id}` },
              { label: 'Expenses', to: `/c/${company.id}/expenses` },
              { label: 'Office Expenses', to: `/c/${company.id}/expenses?tab=office` },
              {
                label: draft
                  ? `Edit ${draft.expenseNumber}`
                  : copyOfExpense
                    ? `Corrected copy of ${copyOfExpense.expenseNumber}`
                    : 'New office expense',
              },
            ]}
          />
          <Typography variant="overline" color="secondary" component="p">
            {company.legalName}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Typography variant="h4" component="h1">
              {draft ? `Edit office expense ${draft.expenseNumber}` : 'New office expense'}
            </Typography>
            <HelpTip label="About office expenses" title={PLAIN_HELP.expensePage} />
          </Stack>
        </Box>

        {copyOfExpense && !draft && (
          <Alert severity="info">
            Corrected copy of office expense {copyOfExpense.expenseNumber}. Fix the incorrect
            details below and save or submit the updated entry.
          </Alert>
        )}

        {!draft && (
          <Tabs
            value={entryMode}
            onChange={(_, next: 'single' | 'batch') => setEntryMode(next)}
            aria-label="Expense entry mode"
            sx={{ borderBottom: 1, borderColor: 'divider' }}
            variant="scrollable"
            scrollButtons="auto"
            allowScrollButtonsMobile
          >
            <Tab label="Single expense" value="single" />
            <Tab label="Quick multi-row sheet" value="batch" />
          </Tabs>
        )}

        {entryMode === 'batch' && !draft ? (
          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={2}>
              <Box>
                <Typography variant="h6" component="h2">
                  Quick multi-row office expenses &amp; petty cash
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Enter multiple daily expenses quickly, press Enter on the last row to add another,
                  or paste directly from Excel / Google Sheets (Description + Amount, or Category +
                  Description + Amount).
                </Typography>
              </Box>
              <QuickEntryGrid
                ariaLabel="Quick expense sheet"
                columns={batchColumns}
                rows={batchRows}
                errors={batchErrors}
                batchError={batchErrorBanner}
                disabled={batchSaving || isOfflineReadOnly}
                addLabel="Add expense row"
                pasteHint="Supports Ctrl+V paste from Excel or Google Sheets."
                onPasteMatrix={handleBatchPaste}
                onAddRow={() => setBatchRows((cur) => [...cur, makeBatchRow(defaultBatchCategory)])}
                onRemoveRow={(idx) =>
                  setBatchRows((cur) => cur.filter((_, i) => i !== idx))
                }
                footer={
                  <Typography variant="subtitle2">
                    Batch total: <strong>{formatPaise(batchTotalPaise)}</strong>
                  </Typography>
                }
              />
              {totals.totalPaise > 0 && (
                <PlainMoneySummary hint="Save expense keeps a draft; Save & submit sends it for approval.">
                  Recording{' '}
                  <strong>{formatPaise(totals.totalPaise)}</strong>{' '}
                  {category ? `under ${category.name} ` : ''}({formatPaise(totals.amountPaise)} base
                  {totals.taxPaise > 0 ? ` + ${formatPaise(totals.taxPaise)} GST` : ''})
                  {vendorName.trim() || party?.name
                    ? ` paid to ${vendorName.trim() || party?.name}`
                    : ''}
                  .
                </PlainMoneySummary>
              )}

              <StickyActionBar
                summary={
                  <Typography variant="subtitle2" color="text.secondary">
                    {batchRows.length} row{batchRows.length === 1 ? '' : 's'} · Total{' '}
                    <strong>{formatPaise(batchTotalPaise)}</strong>
                  </Typography>
                }
                actions={
                  <>
                    <Button
                      type="button"
                      disabled={batchSaving}
                      onClick={() => navigate(`/c/${company.id}/expenses`)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      variant="contained"
                      disabled={batchSaving || isOfflineReadOnly}
                      onClick={() => void saveBatchRows()}
                    >
                      Save all rows
                    </Button>
                  </>
                }
              />
            </Stack>
          </Paper>
        ) : (
          <Box component="form" onSubmit={handleSubmit} noValidate>
            <Stack spacing={3}>
              {errors.form && <Alert severity="error">{errors.form}</Alert>}

              <Paper variant="outlined" sx={{ p: 3 }}>
                <Box sx={{ mb: 2.5 }}>
                  <FormStepBadge
                    step={1}
                    title="Category, date & amount"
                    subtitle="Pick a category to auto-fill the right account and GST."
                  />
                </Box>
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
                          helperText: errors.expenseDate ?? PLAIN_HELP.expenseDate,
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
                            helperText={errors.categoryId ?? PLAIN_HELP.expenseCategory}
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
                          helperText={errors.expenseLedgerId ?? PLAIN_HELP.expenseLedger}
                        />
                      )}
                    />
                  </Grid>

                  <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField
                      fullWidth
                      label="Description"
                      required
                      placeholder="e.g. Diesel for site generator"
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
                          if (next.gstin || (next.stateCode && next.stateCode !== companyStateCode)) {
                            setGstExpanded(true);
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
                          helperText={errors.partyId ?? 'Optional: link a registered contact'}
                        />
                      )}
                    />
                  </Grid>

                  <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField
                      fullWidth
                      label="Vendor or payee"
                      placeholder="e.g. City Fuel Station"
                      value={vendorName}
                      onChange={(event) => setVendorName(event.target.value)}
                      error={Boolean(errors.vendorName)}
                      helperText={errors.vendorName ?? 'Payee name when not linked to a contact'}
                    />
                  </Grid>

                  {showDepartmentField && (
                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                      <TextField
                        select
                        fullWidth
                        label="Department"
                        value={departmentId}
                        onChange={(event) => setDepartmentId(event.target.value)}
                        error={Boolean(errors.departmentId)}
                        helperText={errors.departmentId ?? PLAIN_HELP.department}
                      >
                        <MenuItem value="">None</MenuItem>
                        {departments.map((dept) => (
                          <MenuItem key={dept.id} value={dept.id}>
                            {dept.code} · {dept.name}
                          </MenuItem>
                        ))}
                      </TextField>
                    </Grid>
                  )}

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
                        const nextProject = projects.find((p) => p.id === nextProjectId);
                        if (billableStatus !== 'non_billable' && nextProject?.clientId) {
                          const matchedClient =
                            clients.find((c) => c.id === nextProject.clientId) ?? null;
                          if (matchedClient) setClient(matchedClient);
                        }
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

                  {showSiteField && (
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
                        {availableSites.map((site) => (
                          <MenuItem key={site.id} value={site.id}>
                            {site.code} · {site.name}
                          </MenuItem>
                        ))}
                      </TextField>
                    </Grid>
                  )}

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
                      helperText={errors.costCategory ?? PLAIN_HELP.costCategory}
                    >
                      <MenuItem value="">Auto (category / ledger)</MenuItem>
                      {PROJECT_COST_CATEGORIES.map((option) => (
                        <MenuItem key={option.value} value={option.value}>
                          {option.label}
                        </MenuItem>
                      ))}
                    </TextField>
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
                      helperText={errors.narration ?? PLAIN_HELP.narration}
                    />
                  </Grid>
                </Grid>
              </Paper>

              {/* Progressive Disclosure: Client Billable Recovery */}
              <Accordion
                variant="outlined"
                expanded={billableExpanded}
                onChange={(_, expanded) => setBillableExpanded(expanded)}
              >
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                    <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                      Billable to Client (Costs to Bill Client)
                    </Typography>
                    {billableStatus !== 'non_billable' && (
                      <Chip
                        size="small"
                        color="primary"
                        variant="outlined"
                        label={
                          BILLABLE_STATUS_OPTIONS.find((o) => o.value === billableStatus)?.label ??
                          billableStatus
                        }
                      />
                    )}
                  </Stack>
                </AccordionSummary>
                <AccordionDetails>
                  <Grid container spacing={2}>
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
                          } else if (!client && projectId) {
                            const proj = projects.find((p) => p.id === projectId);
                            if (proj?.clientId) {
                              const matched = clients.find((c) => c.id === proj.clientId) ?? null;
                              if (matched) setClient(matched);
                            }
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
                                ? 'Auto-filled from Project when linked'
                                : 'Optional: link client when recoverable')
                            }
                          />
                        )}
                      />
                    </Grid>
                  </Grid>
                </AccordionDetails>
              </Accordion>

              {/* Progressive Disclosure: GST Details */}
              <Accordion
                variant="outlined"
                expanded={gstExpanded}
                onChange={(_, expanded) => setGstExpanded(expanded)}
              >
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                    <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                      GST details
                    </Typography>
                    <HelpTip
                      label="Expense GST and ITC"
                      title={PLAIN_HELP.expenseGstSection}
                    />
                  </Stack>
                </AccordionSummary>
                <AccordionDetails>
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
                        label="Claimable GST (ITC) eligible"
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
                </AccordionDetails>
              </Accordion>

              <FormStepBadge
                step={2}
                title="Receipts & review"
                subtitle="Attach a photo or PDF receipt if available, then save or submit."
              />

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

              <Paper variant="outlined" sx={{ p: 2.5, alignSelf: { xs: 'stretch', sm: 'flex-end' }, width: { xs: '100%', sm: 'auto' }, minWidth: { xs: 0, sm: 300 } }}>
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

              {totals.totalPaise > 0 && (
                <PlainMoneySummary hint="Save expense keeps a draft; Save & submit sends it for approval.">
                  Recording{' '}
                  <strong>{formatPaise(totals.totalPaise)}</strong>{' '}
                  {category ? `under ${category.name} ` : ''}({formatPaise(totals.amountPaise)} base
                  {totals.taxPaise > 0 ? ` + ${formatPaise(totals.taxPaise)} GST` : ''})
                  {vendorName.trim() || party?.name
                    ? ` paid to ${vendorName.trim() || party?.name}`
                    : ''}
                  .
                </PlainMoneySummary>
              )}

              <StickyActionBar
                summary={
                  <Typography variant="subtitle2" color="text.secondary">
                    Total: <strong>{formatPaise(totals.totalPaise)}</strong>
                  </Typography>
                }
                actions={
                  <>
                    <Button
                      type="button"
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
                    <Button type="submit" variant="outlined" disabled={saving || isOfflineReadOnly}>
                      Save expense
                    </Button>
                    <Button
                      type="button"
                      variant="contained"
                      disabled={saving || isOfflineReadOnly}
                      onClick={() => void saveSingle(true)}
                    >
                      Save &amp; submit
                    </Button>
                  </>
                }
              />
            </Stack>
          </Box>
        )}
      </Stack>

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
