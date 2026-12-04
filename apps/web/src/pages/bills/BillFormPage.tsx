import { Fragment, useEffect, useMemo, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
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
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  BILLABLE_STATUS_OPTIONS,
  billTotals,
  can,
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
  PAYMENT_MODES,
  paymentReferenceLabel,
  PROJECT_COST_CATEGORIES,
  projectOptionLabel,
  resolveDefaultTaxCodeId,
  rupeesToPaise,
  stateName,
  taxCodeLabel,
  todayInIndia,
  validateBill,
  type BankAccount,
  type Bill,
  type BillableStatus,
  type BillDeductions,
  type BillInput,
  type CompanySummary,
  type DeductionKey,
  type DimensionValue,
  type Ledger,
  type Material,
  type Party,
  type PaymentMode,
  type Project,
  type ProjectCostCategory,
  type TaxCode,
  type TaxSignoffState,
  type TdsSectionConfig,
} from '@ledgerworks/domain';
import { parseSpreadsheetPaste } from '@ledgerworks/ui';
import {
  ApiError,
  checkTdsThreshold,
  createBill,
  createPayment,
  decideApproval,
  postBill,
  submitBill,
  updateBill,
  type TdsThresholdCheckResult,
} from '../../api';
import {
  findAdvanceAssetLedger,
  findInputGstLedger,
  findPayableLedger,
  findRetentionPayableLedger,
  findTdsPayableLedger,
} from '../../components/defaultLedgers';
import { HelpTip } from '../../components/HelpTip';
import { PLAIN_HELP } from '../../help/plainHelp';
import { FormStepBadge } from '../../components/FormStepBadge';
import { PageBreadcrumbs } from '../../components/PageBreadcrumbs';
import { PlainMoneySummary } from '../../components/PlainMoneySummary';
import { QuickAddContactDialog, QuickAddProjectDialog } from '../../components/QuickAddDialogs';
import { StickyActionBar } from '../../components/StickyActionBar';
import {
  PURCHASE_CLASSIFICATIONS,
  readSupplierDefaults,
  rememberSupplierDefaults,
  resolveMaterialClassification,
  resolvePurchaseClassification,
  shouldShowSiteSelector,
  sitesForProject,
} from '../../components/smartClassification';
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
  bankAccounts?: BankAccount[];
  taxCodes?: TaxCode[];
  tdsSections?: TdsSectionConfig[];
  taxSignoff?: TaxSignoffState | null;
  draft: Bill | null;
  copyOfBill?: Bill | null;
  lastBill?: Bill | null;
}

interface LineDraft {
  key: number;
  classificationId: string;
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
  overrideClient: boolean;
}

let nextKey = 0;
const emptyLine = (defaultTaxCodeId = '', defaultProjectId = ''): LineDraft => ({
  key: nextKey++,
  classificationId: '',
  description: '',
  ledger: null,
  materialId: '',
  quantity: '',
  rate: '',
  taxCodeId: defaultTaxCodeId,
  taxCodeManual: false,
  taxRate: 18,
  projectId: defaultProjectId,
  siteId: '',
  costCategory: '',
  billableStatus: 'non_billable',
  clientId: '',
  overrideClient: false,
});

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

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
    classificationId: '',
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
    overrideClient: Boolean(line.clientId && line.billableStatus !== 'non_billable'),
  }));
}

function termsNote(supplier: Party | null): string | undefined {
  if (!supplier) return undefined;
  if (supplier.paymentTermsDays === null) {
    return `${supplier.name} has no payment terms, so the bill is due on the invoice date.`;
  }
  return `${supplier.paymentTermsDays} days from the invoice date, from ${supplier.name}'s payment terms.`;
}

function inferHeaderProjectId(draft: Bill | null): string {
  if (!draft || draft.lines.length === 0) return '';
  const ids = [...new Set(draft.lines.map((l) => l.projectId).filter(Boolean))];
  return ids.length === 1 ? (ids[0] ?? '') : '';
}

export function BillFormPage() {
  const {
    company,
    companyStateCode = '',
    companyGstin = '',
    suppliers: initialSuppliers,
    clients: initialClients = [],
    ledgers,
    projects: initialProjects,
    sites,
    materials = [],
    bankAccounts = [],
    taxCodes = [],
    tdsSections = [],
    taxSignoff: initialSignoff = null,
    draft,
    copyOfBill = null,
    lastBill = null,
  } = useLoaderData() as BillFormData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const initialSource = draft ?? copyOfBill;

  const [supplierOptions, setSupplierOptions] = useState<Party[]>(initialSuppliers);
  const [clientOptions, setClientOptions] = useState<Party[]>(initialClients);
  const [projectOptions, setProjectOptions] = useState<Project[]>(initialProjects);
  useEffect(() => setSupplierOptions(initialSuppliers), [initialSuppliers]);
  useEffect(() => setClientOptions(initialClients), [initialClients]);
  useEffect(() => setProjectOptions(initialProjects), [initialProjects]);

  const [signoff, setSignoff] = useState<TaxSignoffState | null>(initialSignoff);
  useEffect(() => {
    setSignoff(initialSignoff);
  }, [initialSignoff]);

  const [supplier, setSupplier] = useState<Party | null>(
    initialSuppliers.find((party) => party.id === initialSource?.partyId) ?? null,
  );
  const [headerProjectId, setHeaderProjectId] = useState<string>(() =>
    inferHeaderProjectId(initialSource),
  );
  const [invoiceNumber, setInvoiceNumber] = useState(
    draft?.supplierInvoiceNumber ??
      (copyOfBill ? `${copyOfBill.supplierInvoiceNumber}-FIX` : ''),
  );
  const [invoiceDate, setInvoiceDate] = useState<Dayjs | null>(
    dayjs(draft?.invoiceDate ?? todayInIndia()),
  );
  const [dueDate, setDueDate] = useState<Dayjs | null>(
    initialSource ? dayjs(initialSource.dueDate) : null,
  );
  const [dueDateEdited, setDueDateEdited] = useState(Boolean(initialSource));
  const [supplierGstin, setSupplierGstin] = useState(initialSource?.supplierGstin ?? '');
  const [placeOfSupply, setPlaceOfSupply] = useState(
    initialSource?.placeOfSupply ?? companyStateCode ?? '',
  );
  const [inputTaxEligible, setInputTaxEligible] = useState(initialSource?.inputTaxEligible ?? true);
  const [inputTaxIneligibleReason, setInputTaxIneligibleReason] = useState(
    initialSource?.inputTaxIneligibleReason ?? '',
  );
  const [narration, setNarration] = useState(initialSource?.narration ?? '');
  const [lines, setLines] = useState<LineDraft[]>(() => linesFrom(initialSource, ledgers));
  const [tdsSection, setTdsSection] = useState<string>(initialSource?.tdsSection ?? '');
  const [tdsRate, setTdsRate] = useState(
    initialSource?.tdsSection ? String(initialSource.tdsRateBp / 100) : '',
  );
  const [tdsRateManual, setTdsRateManual] = useState<boolean>(() =>
    Boolean(initialSource?.tdsSection),
  );
  const tdsRateManualRef = useRef(tdsRateManual);
  tdsRateManualRef.current = tdsRateManual;
  const [thresholdInfo, setThresholdInfo] = useState<{
    key: string;
    result: TdsThresholdCheckResult;
  } | null>(null);
  const [deductionText, setDeductionText] = useState<Record<DeductionKey, string>>(() => {
    const entries = DEDUCTION_KINDS.map((kind) => {
      const value = initialSource?.deductions?.[kind.key] ?? 0;
      return [kind.key, value ? String(value / 100) : ''] as const;
    });
    return Object.fromEntries(entries) as Record<DeductionKey, string>;
  });
  const [otherDeductionNote, setOtherDeductionNote] = useState(
    initialSource?.deductions?.otherDeductionNote ?? '',
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const [duplicatedBanner, setDuplicatedBanner] = useState(false);

  const [quickAddContactOpen, setQuickAddContactOpen] = useState(false);
  const [quickAddProjectOpen, setQuickAddProjectOpen] = useState(false);

  const activeBankAccounts = useMemo(
    () => bankAccounts.filter((account) => account.active),
    [bankAccounts],
  );
  const defaultPayableLedger = useMemo(() => findPayableLedger(ledgers), [ledgers]);
  const canRecordInstantPayment =
    !draft &&
    company.role === null &&
    activeBankAccounts.length > 0 &&
    Boolean(defaultPayableLedger);
  const [alreadyPaid, setAlreadyPaid] = useState(false);
  const [paidFromLedgerId, setPaidFromLedgerId] = useState(
    () => activeBankAccounts[0]?.ledgerId ?? '',
  );
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('bank_transfer');
  const [paymentDate, setPaymentDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [paymentRef, setPaymentRef] = useState('');

  const initialHasGstDetails = Boolean(
    initialSource?.supplierGstin ||
      initialSource?.inputTaxEligible === false ||
      (initialSource?.placeOfSupply &&
        companyStateCode &&
        initialSource.placeOfSupply !== companyStateCode),
  );
  const initialHasTds = Boolean(initialSource?.tdsSection);
  const initialHasDeductions = Boolean(
    initialSource?.deductions &&
      (initialSource.deductions.advanceRecoveryPaise > 0 ||
        initialSource.deductions.retentionPaise > 0 ||
        initialSource.deductions.recoveryPaise > 0 ||
        initialSource.deductions.otherDeductionPaise > 0 ||
        initialSource.deductions.otherDeductionNote),
  );

  const [gstExpanded, setGstExpanded] = useState(initialHasGstDetails);
  const [tdsExpanded, setTdsExpanded] = useState(initialHasTds);
  const [deductionsExpanded, setDeductionsExpanded] = useState(initialHasDeductions);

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
    if (nextSection) setTdsExpanded(true);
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

  function selectSupplier(next: Party | null) {
    setSupplier(next);
    setSupplierGstin(next?.gstin ?? '');
    setPlaceOfSupply(next?.stateCode || companyStateCode || '');
    if (next?.gstin || (next?.stateCode && companyStateCode && next.stateCode !== companyStateCode)) {
      setGstExpanded(true);
    }
    setErrors((current) => {
      if (!current.supplierGstin) return current;
      const nextErrors = { ...current };
      delete nextErrors.supplierGstin;
      return nextErrors;
    });
    followTerms(next, invoiceDate);
    applyTdsSelection(next?.defaultTdsSection ?? '');

    const savedDefaults = next ? readSupplierDefaults(company.id, next.id) : null;
    const savedClass = savedDefaults?.classificationId
      ? PURCHASE_CLASSIFICATIONS.find((c) => c.id === savedDefaults.classificationId)
      : undefined;
    const savedResolved = savedClass
      ? resolvePurchaseClassification(savedClass, ledgers, taxCodes, tdsSections)
      : null;
    const savedLedger = savedDefaults?.ledgerId
      ? (ledgers.find((l) => l.id === savedDefaults.ledgerId) ?? null)
      : null;

    setLines((current) =>
      current.map((line, idx) => {
        if (idx === 0 && !line.ledger && !line.classificationId && savedResolved) {
          return {
            ...line,
            classificationId: savedClass!.id,
            ledger: savedResolved.ledger,
            costCategory: savedResolved.costCategory,
            taxCodeId: line.taxCodeManual
              ? line.taxCodeId
              : savedResolved.taxCodeId || defaultTaxForLine({ materialId: line.materialId, ledger: savedResolved.ledger }, next),
          };
        }
        if (idx === 0 && !line.ledger && savedLedger) {
          return {
            ...line,
            ledger: savedLedger,
            taxCodeId: line.taxCodeManual
              ? line.taxCodeId
              : defaultTaxForLine({ materialId: line.materialId, ledger: savedLedger }, next),
          };
        }
        return line.taxCodeManual
          ? line
          : { ...line, taxCodeId: defaultTaxForLine(line, next) };
      }),
    );
  }

  function applyHeaderProject(nextProjectId: string) {
    setHeaderProjectId(nextProjectId);
    const nextProject = projectOptions.find((p) => p.id === nextProjectId);
    setLines((current) =>
      current.map((line) => {
        const currentSite = sites.find((s) => s.id === line.siteId);
        const clearSite =
          Boolean(nextProjectId) &&
          Boolean(currentSite?.projectId) &&
          currentSite?.projectId !== nextProjectId;
        const derivedClientId =
          line.billableStatus !== 'non_billable' && nextProject?.clientId
            ? nextProject.clientId
            : line.clientId;
        return {
          ...line,
          projectId: nextProjectId,
          ...(clearSite ? { siteId: '' } : {}),
          ...(derivedClientId !== undefined ? { clientId: derivedClientId } : {}),
        };
      }),
    );
  }

  function applyClassificationToLine(line: LineDraft, value: string) {
    if (!value) {
      update(line.key, { classificationId: '' });
      return;
    }
    if (value.startsWith('mat:')) {
      const matId = value.slice(4);
      const mat = materials.find((m) => m.id === matId);
      if (!mat) return;
      const resolved = resolveMaterialClassification(mat, ledgers, taxCodes);
      update(line.key, {
        classificationId: value,
        materialId: mat.id,
        ...(!line.description.trim() ? { description: mat.name } : {}),
        ledger: resolved.ledger ?? line.ledger,
        costCategory: resolved.costCategory,
        taxCodeId: resolved.taxCodeId || line.taxCodeId,
        taxCodeManual: Boolean(resolved.taxCodeId),
      });
      return;
    }

    const opt = PURCHASE_CLASSIFICATIONS.find((c) => c.id === value);
    if (!opt) return;
    const resolved = resolvePurchaseClassification(opt, ledgers, taxCodes, tdsSections);
    update(line.key, {
      classificationId: opt.id,
      materialId: '',
      ledger: resolved.ledger ?? line.ledger,
      costCategory: resolved.costCategory,
      taxCodeId: resolved.taxCodeId || line.taxCodeId,
      taxCodeManual: Boolean(resolved.taxCodeId),
    });
    if (resolved.tdsSection && !tdsSection) {
      applyTdsSelection(resolved.tdsSection);
    }
    if (supplier) {
      rememberSupplierDefaults(company.id, supplier.id, {
        classificationId: opt.id,
        ledgerId: resolved.ledger?.id,
      });
    }
  }

  function duplicateLastBill() {
    if (!lastBill) return;
    const matchedSupplier =
      supplierOptions.find((party) => party.id === lastBill.partyId) ?? null;
    setSupplier(matchedSupplier);
    setSupplierGstin(lastBill.supplierGstin ?? matchedSupplier?.gstin ?? '');
    setPlaceOfSupply(lastBill.placeOfSupply ?? companyStateCode ?? '');
    setInputTaxEligible(lastBill.inputTaxEligible ?? true);
    setInputTaxIneligibleReason(lastBill.inputTaxIneligibleReason ?? '');
    // Safe Duplicate Last clears unique/one-off fields!
    setInvoiceNumber('');
    const today = dayjs(todayInIndia());
    setInvoiceDate(today);
    setDueDateEdited(false);
    if (matchedSupplier) {
      setDueDate(dayjs(dueDateFor(todayInIndia(), matchedSupplier.paymentTermsDays)));
    } else {
      setDueDate(today);
    }
    setNarration('');
    setDeductionText({
      advanceRecoveryPaise: '',
      retentionPaise: '',
      recoveryPaise: '',
      otherDeductionPaise: '',
    });
    setOtherDeductionNote('');
    setDeductionsExpanded(false);

    setLines(linesFrom(lastBill, ledgers));
    setHeaderProjectId(inferHeaderProjectId(lastBill));

    if (lastBill.tdsSection) {
      setTdsSection(lastBill.tdsSection);
      setTdsRate(lastBill.tdsRateBp ? String(lastBill.tdsRateBp / 100) : '');
      setTdsRateManual(true);
      setTdsExpanded(true);
    } else {
      setTdsSection('');
      setTdsRate('');
      setTdsRateManual(false);
    }
    setErrors({});
    setDuplicate(null);
    setDuplicatedBanner(true);
  }

  function handleLinesPaste(event: ClipboardEvent<HTMLElement>) {
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (!text.includes('\t') && !text.includes('\n')) return;
    const matrix = parseSpreadsheetPaste(text);
    if (matrix.length === 0) return;
    event.preventDefault();

    setLines((current) => {
      const next = [...current];
      const targetStart = current.findIndex((l) => !l.description.trim() && !l.rate.trim());
      let cursor = targetStart >= 0 ? targetStart : current.length;
      const fallbackLedger = supplier
        ? ledgers.find((l) => l.id === readSupplierDefaults(company.id, supplier.id)?.ledgerId) ??
          current[0]?.ledger ??
          null
        : current[0]?.ledger ?? null;

      for (const cells of matrix) {
        const [desc = '', qty = '1', rate = '', gstCell] = cells;
        const rateClean = rate.replace(/[₹,\s]/g, '');
        const qtyClean = qty.replace(/[,\s]/g, '') || '1';
        let nextTaxRate = 18;
        let matchedTaxCodeId = supplier?.defaultTaxCodeId ?? '';
        if (gstCell) {
          const pct = Number(gstCell.replace(/%/g, '').trim());
          if (Number.isFinite(pct) && GST_RATES.includes(pct as (typeof GST_RATES)[number])) {
            nextTaxRate = pct;
            const byRate = taxCodes.find((tc) => tc.active && tc.currentRateBp === pct * 100);
            if (byRate) matchedTaxCodeId = byRate.id;
          }
        }
        const rowData: LineDraft = {
          ...(next[cursor] ?? emptyLine(matchedTaxCodeId, headerProjectId)),
          description: desc,
          quantity: qtyClean,
          rate: rateClean,
          ledger: next[cursor]?.ledger ?? fallbackLedger,
          taxCodeId: next[cursor]?.taxCodeId || matchedTaxCodeId,
          taxRate: nextTaxRate,
          projectId: next[cursor]?.projectId || headerProjectId,
        };
        if (cursor < next.length) {
          next[cursor] = rowData;
        } else {
          next.push(rowData);
        }
        cursor += 1;
      }
      return next;
    });
  }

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

  async function save(allowDuplicate: boolean, andSubmit = false) {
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
      if (fieldErrors.supplierGstin || fieldErrors.placeOfSupply || fieldErrors.inputTaxIneligibleReason) {
        setGstExpanded(true);
      }
      if (fieldErrors.tdsSection || fieldErrors.tdsRateBp) {
        setTdsExpanded(true);
      }
      if (
        fieldErrors.deductions ||
        DEDUCTION_KINDS.some((k) => Boolean(fieldErrors[`deductions.${k.key}`])) ||
        fieldErrors['deductions.otherDeductionNote']
      ) {
        setDeductionsExpanded(true);
      }
      setErrors({ ...fieldErrors, form: fieldErrors.lines ?? 'Check the highlighted fields.' });
      return;
    }

    const defaultInputGstLedger = totals.taxPaise > 0 ? findInputGstLedger(ledgers) : null;
    const defaultTdsLedger = totals.tdsPaise > 0 ? findTdsPayableLedger(ledgers) : null;
    const defaultRetentionLedger =
      (countedDeductions?.retentionPaise ?? 0) > 0 ? findRetentionPayableLedger(ledgers) : null;
    const defaultAdvanceLedger =
      (countedDeductions?.advanceRecoveryPaise ?? 0) > 0 ? findAdvanceAssetLedger(ledgers) : null;
    const instantPaymentDate = toIso(paymentDate) || input.invoiceDate;

    if (alreadyPaid) {
      if (!paidFromLedgerId) {
        setErrors({ form: 'Choose the bank or cash account you paid from.' });
        return;
      }
      if (!instantPaymentDate) {
        setErrors({ form: 'Choose a valid payment date.' });
        return;
      }
      if (paymentMode === 'cheque' && !paymentRef.trim()) {
        setErrors({ form: 'Enter a cheque number for the payment.' });
        return;
      }
      if (
        (countedDeductions?.recoveryPaise ?? 0) > 0 ||
        (countedDeductions?.otherDeductionPaise ?? 0) > 0
      ) {
        setErrors({
          form: 'Instant 1-step payment does not support recovery/other deduction ledgers; save the bill and post it first.',
        });
        return;
      }
      if (
        !defaultPayableLedger ||
        (totals.taxPaise > 0 && !defaultInputGstLedger) ||
        (totals.tdsPaise > 0 && !defaultTdsLedger) ||
        ((countedDeductions?.retentionPaise ?? 0) > 0 && !defaultRetentionLedger) ||
        ((countedDeductions?.advanceRecoveryPaise ?? 0) > 0 && !defaultAdvanceLedger)
      ) {
        setErrors({
          form: 'Starter payable/tax ledgers were not found automatically; save the bill and post it from the bill page.',
        });
        return;
      }
    }

    setSaving(true);
    setErrors({});
    setDuplicate(null);
    try {
      const saved = draft
        ? await updateBill(company.id, draft.id, input, allowDuplicate)
        : await createBill(company.id, input, allowDuplicate);
      if (alreadyPaid && defaultPayableLedger) {
        try {
          const submitted = await submitBill(company.id, saved.id);
          if (submitted.status === 'submitted' && submitted.approval?.id) {
            let approvalReq = await decideApproval(
              company.id,
              submitted.approval.id,
              'approve',
              'Confirmed in 1 step',
            );
            while (approvalReq.status === 'pending') {
              approvalReq = await decideApproval(
                company.id,
                approvalReq.id,
                'approve',
                'Confirmed in 1 step',
              );
            }
          }
          const posted = await postBill(company.id, saved.id, {
            payableLedgerId: defaultPayableLedger.id,
            taxLedgerId: totals.taxPaise > 0 ? (defaultInputGstLedger?.id ?? null) : null,
            tdsLedgerId: totals.tdsPaise > 0 ? (defaultTdsLedger?.id ?? null) : null,
            retentionLedgerId:
              (countedDeductions?.retentionPaise ?? 0) > 0
                ? (defaultRetentionLedger?.id ?? null)
                : null,
            advanceLedgerId:
              (countedDeductions?.advanceRecoveryPaise ?? 0) > 0
                ? (defaultAdvanceLedger?.id ?? null)
                : null,
          });
          if (netPayablePaise > 0) {
            await createPayment(company.id, {
              partyId: saved.partyId,
              paymentDate: instantPaymentDate,
              mode: paymentMode,
              reference: paymentRef.trim(),
              bankReference: '',
              chequeDate: null,
              paidFromLedgerId,
              narration: narration.trim() || `Payment for bill ${saved.supplierInvoiceNumber}`,
              allocations: [{ billId: posted.id, amountPaise: netPayablePaise }],
            });
          }
          navigate(`/c/${company.id}/bills/${saved.id}`, {
            replace: true,
            state: { notice: 'Bill saved, confirmed, and marked paid in one step.' },
          });
          return;
        } catch (instantError) {
          navigate(`/c/${company.id}/bills/${saved.id}`, {
            replace: true,
            state: {
              notice:
                instantError instanceof ApiError
                  ? `Bill saved as draft, but instant payment failed: ${instantError.message}`
                  : 'Bill saved as draft, but instant payment could not finish.',
            },
          });
          return;
        }
      }
      if (andSubmit) {
        await submitBill(company.id, saved.id);
      }
      navigate(`/c/${company.id}/bills/${saved.id}`, {
        replace: true,
        state: {
          notice: andSubmit
            ? 'Purchase bill saved and submitted for approval.'
            : draft
              ? 'Bill saved.'
              : 'Bill created.',
        },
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
    void save(false, false);
  }

  const netPayablePaise = totals.totalPaise - totals.tdsPaise - (totals.deductionsPaise ?? 0);

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <Stack spacing={3}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-end' } }}
          >
            <Box>
              <PageBreadcrumbs
                items={[
                  { label: 'Overview', to: `/c/${company.id}/overview` },
                  { label: 'Purchases', to: `/c/${company.id}/bills` },
                  { label: 'Purchase Bills', to: `/c/${company.id}/bills` },
                  ...(draft
                    ? [{ label: `Bill ${draft.supplierInvoiceNumber}`, to: `/c/${company.id}/bills/${draft.id}` }]
                    : []),
                  { label: draft ? 'Edit' : copyOfBill ? 'Corrected copy' : 'New Purchase Bill' },
                ]}
              />
              <Typography variant="overline" color="secondary" component="p">
                {company.legalName}
              </Typography>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Typography variant="h4" component="h1">
                  {draft ? 'Edit bill' : 'New supplier bill'}
                </Typography>
                <HelpTip label="About supplier bills" title={PLAIN_HELP.billPage} />
              </Stack>
            </Box>
            {!draft && lastBill && (
              <Button
                type="button"
                variant="outlined"
                startIcon={<ContentCopyIcon />}
                disabled={saving || isOfflineReadOnly}
                onClick={duplicateLastBill}
              >
                Duplicate Last
              </Button>
            )}
          </Stack>

          <TaxSignoffBanner company={company} signoff={signoff} onSignedOff={setSignoff} />

          {copyOfBill && (
            <Alert severity="info">
              Corrected copy of Bill {copyOfBill.supplierInvoiceNumber}. The previous confirmed entry
              was reversed in the audit trail — fix what changed below and save.
            </Alert>
          )}

          {duplicatedBanner && (
            <Alert severity="info" onClose={() => setDuplicatedBanner(false)}>
              Copied supplier, lines, and tax/TDS defaults from your last bill. Supplier invoice
              number, dates, and one-off deductions were cleared — enter the new bill details before
              saving.
            </Alert>
          )}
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
                    onClick={() => void save(true, false)}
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
              <FormStepBadge
                step={1}
                title="Who & when"
                subtitle="Pick the supplier, bill number, and dates."
              />
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: { md: 'flex-start' } }}>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 280 }, alignItems: { sm: 'flex-start' } }}>
                  <Autocomplete
                    options={supplierOptions}
                    value={supplier}
                    onChange={(_, next) => selectSupplier(next)}
                    getOptionLabel={(party) => partyLabel(party)}
                    isOptionEqualToValue={(a, b) => a.id === b.id}
                    sx={{ flexGrow: 1, minWidth: 0 }}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Supplier"
                        required
                        error={Boolean(errors.partyId)}
                        helperText={errors.partyId ?? PLAIN_HELP.supplier}
                      />
                    )}
                  />
                  {can(company.role, 'accounting', 'create') && (
                    <Button
                      type="button"
                      size="small"
                      variant="outlined"
                      startIcon={<AddIcon />}
                      disabled={saving || isOfflineReadOnly}
                      onClick={() => setQuickAddContactOpen(true)}
                      sx={{ mt: { sm: 1 }, whiteSpace: 'nowrap', alignSelf: { xs: 'flex-start', sm: 'auto' } }}
                    >
                      Quick add contact
                    </Button>
                  )}
                </Stack>

                <TextField
                  label="Supplier invoice number"
                  required
                  placeholder="e.g. INV-2026-042"
                  value={invoiceNumber}
                  onChange={(event) => setInvoiceNumber(event.target.value)}
                  error={Boolean(errors.supplierInvoiceNumber)}
                  helperText={errors.supplierInvoiceNumber ?? 'Exact invoice/bill reference on the vendor bill.'}
                  sx={{ minWidth: { xs: 0, sm: 220 } }}
                />
              </Stack>

              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: { md: 'flex-start' } }}>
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
                      helperText: errors.invoiceDate ?? PLAIN_HELP.billDate,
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
                        errors.dueDate ?? (dueDateEdited ? PLAIN_HELP.dueDate : termsNote(supplier)),
                    },
                  }}
                />
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 260 }, alignItems: { sm: 'flex-start' } }}>
                  <TextField
                    select
                    label="Project"
                    value={headerProjectId}
                    onChange={(event) => applyHeaderProject(event.target.value)}
                    sx={{ flexGrow: 1, minWidth: 0 }}
                    helperText="Applies to lines and automatically knows its Client."
                  >
                    <MenuItem value="">
                      <em>No single project (per-line)</em>
                    </MenuItem>
                    {projectOptions.map((project) => (
                      <MenuItem key={project.id} value={project.id}>
                        {projectOptionLabel(project)}
                      </MenuItem>
                    ))}
                  </TextField>
                  {can(company.role, 'projects', 'create') && (
                    <Button
                      type="button"
                      size="small"
                      variant="outlined"
                      startIcon={<AddIcon />}
                      disabled={saving || isOfflineReadOnly}
                      onClick={() => setQuickAddProjectOpen(true)}
                      sx={{ mt: { sm: 1 }, whiteSpace: 'nowrap', alignSelf: { xs: 'flex-start', sm: 'auto' } }}
                    >
                      Quick add project
                    </Button>
                  )}
                </Stack>
              </Stack>

              <TextField
                label="Narration"
                value={narration}
                onChange={(event) => setNarration(event.target.value)}
                error={Boolean(errors.narration)}
                helperText={errors.narration ?? PLAIN_HELP.narration}
              />
            </Stack>
          </Paper>

          <FormStepBadge
            step={2}
            title="What you bought"
            subtitle="Pick a category or material — Account, GST, and TDS fill in automatically."
          />

          <Paper variant="outlined" onPaste={handleLinesPaste}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              sx={{ px: 2, pt: 1.5, pb: 0.5, justifyContent: 'space-between', alignItems: { sm: 'center' } }}
            >
              <Typography variant="caption" color="text.secondary">
                Tip: Pick a plain-English Category to auto-fill Account, Cost Category, GST &amp; TDS,
                or paste rows directly from Excel / Google Sheets (Description, Qty, Rate, GST%).
              </Typography>
            </Stack>
            <TableContainer>
              <Table aria-label="Bill lines" sx={{ minWidth: 960 }}>
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ minWidth: 210 }}>Item</TableCell>
                    <TableCell sx={{ minWidth: 220 }}>Category &amp; Account</TableCell>
                    <TableCell align="right" sx={{ minWidth: 100 }}>Quantity</TableCell>
                    <TableCell align="right" sx={{ minWidth: 116 }}>Rate (₹)</TableCell>
                    {(taxCodes.length > 0 || lines.some((l) => Boolean(l.taxCodeId))) && (
                      <TableCell sx={{ minWidth: 130 }}>Tax code</TableCell>
                    )}
                    <TableCell sx={{ minWidth: 96 }}>GST</TableCell>
                    <TableCell align="right" sx={{ minWidth: 100 }}>Amount</TableCell>
                    <TableCell aria-label="Actions" sx={{ width: 48 }} />
                  </TableRow>
                </TableHead>
              <TableBody>
                {lines.map((line, index) => {
                  const n = index + 1;
                  const error = (field: string) => errors[`lines.${index}.${field}`];
                  const resolved = resolvedLines[index]!;
                  const showTaxCodeCol =
                    taxCodes.length > 0 || lines.some((l) => Boolean(l.taxCodeId));
                  const lineProject = projectOptions.find((p) => p.id === line.projectId) ?? null;
                  const derivedClientName =
                    lineProject?.clientName ??
                    clientOptions.find((c) => c.id === lineProject?.clientId)?.name ??
                    null;
                  const showSiteField = shouldShowSiteSelector(line.projectId, sites, line.siteId);
                  const availableSites = line.projectId ? sitesForProject(line.projectId, sites) : [];
                  const extras =
                    projectOptions.length > 0 ||
                    showSiteField ||
                    Boolean(line.costCategory) ||
                    line.billableStatus !== 'non_billable';

                  return (
                    <Fragment key={line.key}>
                      <TableRow sx={extras ? { '& > td': { borderBottom: 0 } } : undefined}>
                        <TableCell sx={{ verticalAlign: 'top' }}>
                          <TextField
                            size="small"
                            fullWidth
                            label={`Description for line ${n}`}
                            placeholder="e.g. 50 bags OPC 53 cement"
                            value={line.description}
                            onChange={(event) =>
                              update(line.key, { description: event.target.value })
                            }
                            error={Boolean(error('description'))}
                            helperText={error('description')}
                          />
                        </TableCell>
                        <TableCell sx={{ verticalAlign: 'top' }}>
                          <Stack spacing={1}>
                            <TextField
                              select
                              size="small"
                              label={`Category or material for line ${n}`}
                              value={line.classificationId}
                              onChange={(event) =>
                                applyClassificationToLine(line, event.target.value)
                              }
                            >
                              <MenuItem value="">
                                <em>Pick category (auto-fills Account &amp; GST)</em>
                              </MenuItem>
                              {PURCHASE_CLASSIFICATIONS.map((opt) => (
                                <MenuItem key={opt.id} value={opt.id}>
                                  {opt.label}
                                </MenuItem>
                              ))}
                              {materials
                                .filter((m) => m.active || `mat:${m.id}` === line.classificationId)
                                .map((mat) => (
                                  <MenuItem key={mat.id} value={`mat:${mat.id}`}>
                                    Material: {materialLabel(mat)}
                                  </MenuItem>
                                ))}
                            </TextField>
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
                          </Stack>
                        </TableCell>
                        <TableCell align="right" sx={{ verticalAlign: 'top' }}>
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
                            sx={{ width: 105 }}
                          />
                        </TableCell>
                        <TableCell align="right" sx={{ verticalAlign: 'top' }}>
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
                            sx={{ width: 125 }}
                          />
                        </TableCell>
                        {showTaxCodeCol && (
                          <TableCell sx={{ verticalAlign: 'top' }}>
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
                              sx={{ minWidth: 160 }}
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
                        <TableCell sx={{ verticalAlign: 'top' }}>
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
                              sx={{ width: 120 }}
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
                              sx={{ width: 96 }}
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
                          sx={{ whiteSpace: 'nowrap', verticalAlign: 'top', pt: 2 }}
                        >
                          {formatPaise(lineAmount(counted[index]!))}
                        </TableCell>
                        <TableCell align="right" sx={{ verticalAlign: 'top' }}>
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
                            <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
                              {projectOptions.length > 0 && (
                                <TextField
                                  select
                                  size="small"
                                  label={`Project for line ${n}`}
                                  value={line.projectId}
                                  onChange={(event) => {
                                    const nextProjectId = event.target.value;
                                    const nextProject = projectOptions.find(
                                      (p) => p.id === nextProjectId,
                                    );
                                    const currentSite = sites.find((s) => s.id === line.siteId);
                                    const clearSite =
                                      Boolean(nextProjectId) &&
                                      Boolean(currentSite?.projectId) &&
                                      currentSite?.projectId !== nextProjectId;
                                    update(line.key, {
                                      projectId: nextProjectId,
                                      ...(clearSite ? { siteId: '' } : {}),
                                      ...(nextProject?.clientId && line.billableStatus !== 'non_billable'
                                        ? { clientId: nextProject.clientId, overrideClient: false }
                                        : {}),
                                    });
                                  }}
                                  sx={{ minWidth: 200 }}
                                >
                                  <MenuItem value="">
                                    <em>None</em>
                                  </MenuItem>
                                  {projectOptions.map((project) => (
                                    <MenuItem key={project.id} value={project.id}>
                                      {projectOptionLabel(project)}
                                    </MenuItem>
                                  ))}
                                </TextField>
                              )}
                              {showSiteField && (
                                <TextField
                                  select
                                  size="small"
                                  label={`Site for line ${n}`}
                                  value={line.siteId}
                                  onChange={(event) =>
                                    update(line.key, { siteId: event.target.value })
                                  }
                                  sx={{ minWidth: 180 }}
                                >
                                  <MenuItem value="">
                                    <em>None</em>
                                  </MenuItem>
                                  {availableSites.map((site) => (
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
                                sx={{ minWidth: 185 }}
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
                              {clientOptions.length > 0 && (
                                <>
                                  <TextField
                                    select
                                    size="small"
                                    label={`Billable status for line ${n}`}
                                    value={line.billableStatus}
                                    onChange={(event) => {
                                      const nextStatus = event.target.value as BillableStatus;
                                      update(line.key, {
                                        billableStatus: nextStatus,
                                        clientId:
                                          nextStatus === 'non_billable'
                                            ? ''
                                            : lineProject?.clientId || line.clientId || '',
                                        overrideClient: false,
                                      });
                                    }}
                                    error={Boolean(error('billableStatus'))}
                                    helperText={error('billableStatus')}
                                    sx={{ minWidth: 175 }}
                                  >
                                    {BILLABLE_STATUS_OPTIONS.map((option) => (
                                      <MenuItem key={option.value} value={option.value}>
                                        {option.label}
                                      </MenuItem>
                                    ))}
                                  </TextField>
                                  {line.billableStatus !== 'non_billable' &&
                                    (derivedClientName && !line.overrideClient ? (
                                      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                                        <Chip
                                          size="small"
                                          variant="outlined"
                                          color="primary"
                                          label={`Client: ${derivedClientName} (from Project)`}
                                        />
                                        <Button
                                          type="button"
                                          size="small"
                                          onClick={() => update(line.key, { overrideClient: true })}
                                        >
                                          Change
                                        </Button>
                                      </Stack>
                                    ) : (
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
                                        sx={{ minWidth: 200 }}
                                      >
                                        <MenuItem value="">
                                          <em>None</em>
                                        </MenuItem>
                                        {clientOptions.map((client) => (
                                          <MenuItem key={client.id} value={client.id}>
                                            {partyLabel(client)}
                                          </MenuItem>
                                        ))}
                                      </TextField>
                                    ))}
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
            </TableContainer>
            <Box sx={{ p: 2 }}>
              <Button
                startIcon={<AddIcon />}
                disabled={saving || isOfflineReadOnly}
                onClick={() =>
                  setLines((current) => [
                    ...current,
                    emptyLine(supplier?.defaultTaxCodeId ?? '', headerProjectId),
                  ])
                }
              >
                Add line
              </Button>
            </Box>
          </Paper>

          <FormStepBadge
            step={3}
            title="Optional extras & review"
            subtitle="Most simple bills can skip the optional panels below."
          />

          {/* Progressive Disclosure 1: GST & Place of Supply */}
          <Accordion
            variant="outlined"
            expanded={gstExpanded}
            onChange={(_, expanded) => setGstExpanded(expanded)}
          >
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                  GST &amp; Place of Supply Details
                </Typography>
                {!gstExpanded && <Chip size="small" variant="outlined" label="Optional" />}
                <Chip
                  size="small"
                  variant="outlined"
                  color={interState ? 'info' : 'default'}
                  aria-label="Supply type"
                  label={interState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'}
                />
                {!inputTaxEligible && (
                  <Chip size="small" color="warning" label="Ineligible ITC" />
                )}
              </Stack>
            </AccordionSummary>
            <AccordionDetails>
              <Stack spacing={2}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <HelpTip
                    label="Place of supply and ITC"
                    title={PLAIN_HELP.gstSection}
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
                      '15-character GSTIN if the supplier is registered.'
                    }
                    sx={{ minWidth: { xs: 0, sm: 250 } }}
                  />
                  <TextField
                    select
                    label="Place of supply"
                    value={placeOfSupply}
                    onChange={(event) => setPlaceOfSupply(event.target.value)}
                    error={Boolean(errors.placeOfSupply)}
                    helperText={
                      errors.placeOfSupply ??
                      (interState ? 'Another state: IGST applies.' : 'Same state: CGST and SGST.')
                    }
                    sx={{ minWidth: { xs: 0, sm: 250 } }}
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
                  label="Claimable GST (ITC) eligible"
                />
                {!inputTaxEligible && (
                  <Stack spacing={1.5}>
                    <Alert severity="warning" aria-label="Ineligible input tax notice">
                      Claimable GST (ITC) will be marked ineligible and will NOT offset output GST.
                    </Alert>
                    <TextField
                      label="Ineligible ITC reason"
                      required
                      value={inputTaxIneligibleReason}
                      onChange={(event) => setInputTaxIneligibleReason(event.target.value)}
                      error={Boolean(errors.inputTaxIneligibleReason)}
                      helperText={
                        errors.inputTaxIneligibleReason ??
                        'e.g. Blocked credit under Section 17(5) or exempt supply.'
                      }
                    />
                  </Stack>
                )}
              </Stack>
            </AccordionDetails>
          </Accordion>

          {/* Progressive Disclosure 2: TDS */}
          <Accordion
            variant="outlined"
            expanded={tdsExpanded}
            onChange={(_, expanded) => setTdsExpanded(expanded)}
          >
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                  TDS (Tax Deducted at Source)
                </Typography>
                {!tdsSection && <Chip size="small" variant="outlined" label="Optional" />}
                {tdsSection && (
                  <Chip
                    size="small"
                    color="primary"
                    variant="outlined"
                    label={`${tdsSection}${totals.tdsPaise > 0 ? ` · ${formatPaise(totals.tdsPaise)}` : ''}`}
                  />
                )}
              </Stack>
            </AccordionSummary>
            <AccordionDetails>
              <Stack spacing={2}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <HelpTip
                    label="TDS deduction"
                    title={PLAIN_HELP.tdsSection}
                  />
                  <Typography variant="body2" color="text.secondary">
                    Withheld on the pre-GST amount. Auto-filled when you pick a matching Category.
                  </Typography>
                </Stack>
                <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                  <TextField
                    select
                    label="TDS section"
                    value={tdsSection}
                    onChange={(event) => applyTdsSelection(event.target.value)}
                    error={Boolean(errors.tdsSection)}
                    helperText={errors.tdsSection ?? 'Withheld on the amount before GST.'}
                    sx={{ minWidth: { xs: 0, sm: 320 } }}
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
                        (totals.tdsPaise > 0
                          ? `${formatPaise(totals.tdsPaise)} deducted from what is payable.`
                          : configuredTds
                            ? 'Leave blank to use the threshold rule below, or enter an override %.'
                            : undefined)
                      }
                      slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                      sx={{ maxWidth: 260 }}
                    />
                  )}
                </Stack>
                {activeThreshold && !tdsRateManual && (
                  <Alert
                    severity={activeThreshold.triggered ? 'info' : 'warning'}
                    aria-label="TDS threshold status"
                  >
                    {formatTdsThresholdNotice(activeThreshold)}
                  </Alert>
                )}
              </Stack>
            </AccordionDetails>
          </Accordion>

          {/* Progressive Disclosure 3: Contractor Deductions & Retention */}
          <Accordion
            variant="outlined"
            expanded={deductionsExpanded}
            onChange={(_, expanded) => setDeductionsExpanded(expanded)}
          >
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                  Deductions &amp; Held-back (Retention)
                </Typography>
                {(totals.deductionsPaise ?? 0) === 0 && (
                  <Chip size="small" variant="outlined" label="Optional" />
                )}
                {(totals.deductionsPaise ?? 0) > 0 && (
                  <Chip
                    size="small"
                    color="warning"
                    variant="outlined"
                    label={formatPaise(totals.deductionsPaise ?? 0)}
                  />
                )}
              </Stack>
            </AccordionSummary>
            <AccordionDetails>
              <Stack spacing={2}>
                {errors.deductions && <Alert severity="error">{errors.deductions}</Alert>}
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <HelpTip
                    label="Held-back retention and deductions"
                    title={PLAIN_HELP.retentionSection}
                  />
                  <Typography variant="body2" color="text.secondary">
                    Withheld from what is payable to the supplier; GST is still based on the gross
                    bill.
                  </Typography>
                </Stack>
                <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                  {DEDUCTION_KINDS.map((kind) => {
                    const error = errors[`deductions.${kind.key}`];
                    return (
                      <TextField
                        key={kind.key}
                        label={`${kind.label} (₹)`}
                        value={deductionText[kind.key]}
                        onChange={(event) =>
                          setDeductionText((current) => ({
                            ...current,
                            [kind.key]: event.target.value,
                          }))
                        }
                        error={Boolean(error)}
                        helperText={error ?? DEDUCTION_HELP[kind.key]}
                        slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                        sx={{ flex: 1 }}
                      />
                    );
                  })}
                </Stack>
                {(deductionPaise(deductionText.otherDeductionPaise) > 0 || otherDeductionNote) && (
                  <TextField
                    label="Other deduction details"
                    required
                    value={otherDeductionNote}
                    onChange={(event) => setOtherDeductionNote(event.target.value)}
                    error={Boolean(errors['deductions.otherDeductionNote'])}
                    helperText={errors['deductions.otherDeductionNote']}
                    fullWidth
                  />
                )}
              </Stack>
            </AccordionDetails>
          </Accordion>

          <BillTotals
            totals={totals}
            deductions={countedDeductions}
            interState={interState}
            inputTaxEligible={inputTaxEligible}
          />

          {canRecordInstantPayment && (
            <Paper variant="outlined" sx={{ p: 2.5 }}>
              <Stack spacing={2}>
                <FormControlLabel
                  control={
                    <Switch
                      checked={alreadyPaid}
                      disabled={saving || isOfflineReadOnly}
                      onChange={(event) => setAlreadyPaid(event.target.checked)}
                    />
                  }
                  label="Already paid this bill today? (Record payment in 1 step)"
                />
                {alreadyPaid && (
                  <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                    <TextField
                      select
                      required
                      label="Paid from"
                      value={paidFromLedgerId}
                      onChange={(event) => setPaidFromLedgerId(event.target.value)}
                      sx={{ minWidth: { xs: 0, sm: 220 }, flex: 1 }}
                    >
                      {activeBankAccounts.map((account) => (
                        <MenuItem key={account.id} value={account.ledgerId}>
                          {account.name}
                        </MenuItem>
                      ))}
                    </TextField>
                    <TextField
                      select
                      label="Payment mode"
                      value={paymentMode}
                      onChange={(event) => setPaymentMode(event.target.value as PaymentMode)}
                      sx={{ minWidth: 170 }}
                    >
                      {PAYMENT_MODES.map((option) => (
                        <MenuItem key={option.value} value={option.value}>
                          {option.label}
                        </MenuItem>
                      ))}
                    </TextField>
                    <DatePicker
                      label="Payment date"
                      value={paymentDate}
                      onChange={setPaymentDate}
                      format="DD/MM/YYYY"
                    />
                    <TextField
                      label={paymentReferenceLabel(paymentMode)}
                      required={paymentMode === 'cheque'}
                      value={paymentRef}
                      onChange={(event) => setPaymentRef(event.target.value)}
                      sx={{ minWidth: { xs: 0, sm: 180 } }}
                    />
                  </Stack>
                )}
              </Stack>
            </Paper>
          )}

          {totals.totalPaise > 0 && (
            <PlainMoneySummary
              hint={
                alreadyPaid
                  ? 'Saving confirms this bill into accounts and marks it Paid in one step.'
                  : company.role !== null
                    ? 'Saving a draft lets you edit later; Save & submit sends this bill to the Owner for approval before it enters accounts.'
                    : 'Saving a draft lets you edit later; Save & submit sends this bill for confirmation into accounts.'
              }
            >
              {alreadyPaid ? 'Recording & paying ' : 'You will owe '}
              <strong>{supplier?.name || 'this supplier'}</strong>{' '}
              <strong>{formatPaise(Math.max(0, netPayablePaise))}</strong> (
              {formatPaise(totals.subtotalPaise)} base + {formatPaise(totals.taxPaise)} GST
              {totals.tdsPaise > 0 ? ` − ${formatPaise(totals.tdsPaise)} TDS` : ''}
              {(totals.deductionsPaise ?? 0) > 0
                ? ` − ${formatPaise(totals.deductionsPaise ?? 0)} deductions/held back`
                : ''}
              ).
            </PlainMoneySummary>
          )}

          <StickyActionBar
            summary={
              <Typography variant="subtitle2" color="text.secondary">
                Net payable: <strong>{formatPaise(Math.max(0, netPayablePaise))}</strong>
              </Typography>
            }
            actions={
              <>
                <Button
                  type="button"
                  onClick={() =>
                    navigate(
                      draft ? `/c/${company.id}/bills/${draft.id}` : `/c/${company.id}/bills`,
                    )
                  }
                  disabled={saving}
                >
                  Cancel
                </Button>
                {alreadyPaid ? (
                  <Button
                    type="button"
                    variant="contained"
                    disabled={saving || isOfflineReadOnly}
                    onClick={() => void save(false, false)}
                  >
                    Save, confirm &amp; record payment
                  </Button>
                ) : (
                  <>
                    <Button type="submit" variant="outlined" disabled={saving || isOfflineReadOnly}>
                      {draft ? 'Save changes' : 'Save bill'}
                    </Button>
                    <Button
                      type="button"
                      variant="contained"
                      disabled={saving || isOfflineReadOnly}
                      onClick={() => void save(false, true)}
                    >
                      Save &amp; submit
                    </Button>
                  </>
                )}
              </>
            }
          />
        </Stack>
      </Box>

      <QuickAddContactDialog
        open={quickAddContactOpen}
        companyId={company.id}
        defaultType="supplier"
        onClose={() => setQuickAddContactOpen(false)}
        onCreated={(created) => {
          setQuickAddContactOpen(false);
          setSupplierOptions((current) => [created, ...current]);
          selectSupplier(created);
        }}
      />

      <QuickAddProjectDialog
        open={quickAddProjectOpen}
        companyId={company.id}
        clients={clientOptions}
        onClose={() => setQuickAddProjectOpen(false)}
        onCreated={(created) => {
          setQuickAddProjectOpen(false);
          setProjectOptions((current) => [created, ...current]);
          applyHeaderProject(created.id);
        }}
      />
    </Container>
  );
}
