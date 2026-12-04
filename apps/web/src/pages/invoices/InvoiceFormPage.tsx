import { useEffect, useState, type ClipboardEvent, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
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
  can,
  dueDateFor,
  effectiveLineTax,
  formatPaise,
  formatQuantity,
  formatTaxRateBp,
  GST_RATES,
  gstinStateMismatchHint,
  INDIAN_STATES,
  invoiceNetReceivable,
  invoiceTotals,
  isInterState,
  lineAmount,
  normalizeGstin,
  parseQuantity,
  parseRetentionRate,
  partyLabel,
  PAYMENT_MODES,
  paymentReferenceLabel,
  projectOptionLabel,
  resolveDefaultTaxCodeId,
  rupeesToPaise,
  stateName,
  taxCodeLabel,
  todayInIndia,
  validateInvoice,
  type BankAccount,
  type CompanySummary,
  type DimensionValue,
  type Invoice,
  type InvoiceInput,
  type Ledger,
  type Party,
  type PaymentMode,
  type Project,
  type TaxCode,
  type TaxSignoffState,
} from '@ledgerworks/domain';
import { parseSpreadsheetPaste } from '@ledgerworks/ui';
import {
  ApiError,
  createInvoice,
  createReceipt,
  decideApproval,
  postInvoice,
  submitInvoice,
  updateInvoice,
} from '../../api';
import {
  findOutputGstLedger,
  findReceivableLedger,
  findRetentionReceivableLedger,
} from '../../components/defaultLedgers';
import { HelpTip } from '../../components/HelpTip';
import { PLAIN_HELP } from '../../help/plainHelp';
import { FormStepBadge } from '../../components/FormStepBadge';
import { PageBreadcrumbs } from '../../components/PageBreadcrumbs';
import { PlainMoneySummary } from '../../components/PlainMoneySummary';
import { QuickAddContactDialog, QuickAddProjectDialog } from '../../components/QuickAddDialogs';
import { StickyActionBar } from '../../components/StickyActionBar';
import {
  INVOICE_CLASSIFICATIONS,
  resolveInvoiceClassification,
  shouldShowSiteSelector,
  sitesForProject,
} from '../../components/smartClassification';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { resolveFormTax } from '../tax/taxCodeUtils';
import { TaxSignoffBanner } from '../tax/TaxSignoffBanner';
import { InvoiceTotals } from './InvoiceTotals';

export interface InvoiceFormData {
  company: CompanySummary;
  /** GST state of the company, to tell CGST and SGST from IGST. */
  companyStateCode: string;
  companyGstin?: string;
  /** Active clients, plus the draft's own client. */
  customers: Party[];
  /** Income ledgers lines are credited to. */
  ledgers: Ledger[];
  allLedgers?: Ledger[];
  projects: Project[];
  sites: DimensionValue[];
  bankAccounts?: BankAccount[];
  taxCodes?: TaxCode[];
  taxSignoff?: TaxSignoffState | null;
  draft: Invoice | null;
  copyOfInvoice?: Invoice | null;
  lastInvoice?: Invoice | null;
}

interface LineDraft {
  key: number;
  classificationId: string;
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
  classificationId: '',
  description: '',
  ledger: null,
  quantity: '',
  rate: '',
  taxCodeId: defaultTaxCodeId,
  taxCodeManual: false,
  taxRate: 18,
});

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const toPaise = (text: string) => (text.trim() ? rupeesToPaise(text) : Number.NaN);
const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');

function linesFrom(draft: Invoice | null, ledgers: Ledger[]): LineDraft[] {
  if (!draft) return [emptyLine()];
  return draft.lines.map((line) => ({
    key: nextKey++,
    classificationId: '',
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
    customers: initialCustomers,
    ledgers,
    allLedgers = ledgers,
    projects: initialProjects,
    sites,
    bankAccounts = [],
    taxCodes = [],
    taxSignoff: initialSignoff = null,
    draft,
    copyOfInvoice = null,
    lastInvoice = null,
  } = useLoaderData() as InvoiceFormData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const initialSource = draft ?? copyOfInvoice;

  const [customerOptions, setCustomerOptions] = useState<Party[]>(initialCustomers);
  const [projectOptions, setProjectOptions] = useState<Project[]>(initialProjects);
  useEffect(() => setCustomerOptions(initialCustomers), [initialCustomers]);
  useEffect(() => setProjectOptions(initialProjects), [initialProjects]);

  const [signoff, setSignoff] = useState<TaxSignoffState | null>(initialSignoff);
  useEffect(() => {
    setSignoff(initialSignoff);
  }, [initialSignoff]);

  const [customer, setCustomer] = useState<Party | null>(
    initialCustomers.find((party) => party.id === initialSource?.partyId) ?? null,
  );
  const [invoiceDate, setInvoiceDate] = useState<Dayjs | null>(
    dayjs(draft?.invoiceDate ?? todayInIndia()),
  );
  const [dueDate, setDueDate] = useState<Dayjs | null>(
    initialSource ? dayjs(initialSource.dueDate) : null,
  );
  const [dueDateEdited, setDueDateEdited] = useState(Boolean(initialSource));
  const [customerGstin, setCustomerGstin] = useState(initialSource?.customerGstin ?? '');
  const [placeOfSupply, setPlaceOfSupply] = useState(initialSource?.placeOfSupply ?? '');
  const [projectId, setProjectId] = useState(initialSource?.projectId ?? '');
  const [siteId, setSiteId] = useState(initialSource?.siteId ?? '');
  const [clientOverrideOpen, setClientOverrideOpen] = useState(false);
  const [narration, setNarration] = useState(initialSource?.narration ?? '');
  const [retentionRate, setRetentionRate] = useState(
    initialSource?.retentionRateBp ? String(initialSource.retentionRateBp / 100) : '',
  );
  const [retentionReleaseDate, setRetentionReleaseDate] = useState<Dayjs | null>(
    initialSource?.retentionReleaseDate ? dayjs(initialSource.retentionReleaseDate) : null,
  );
  const [lines, setLines] = useState<LineDraft[]>(() => linesFrom(initialSource, ledgers));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [duplicatedBanner, setDuplicatedBanner] = useState(false);
  const [quickAddContactOpen, setQuickAddContactOpen] = useState(false);
  const [quickAddProjectOpen, setQuickAddProjectOpen] = useState(false);

  const activeBankAccounts = bankAccounts.filter((account) => account.active);
  const defaultReceivableLedger = findReceivableLedger(allLedgers);
  const canRecordInstantReceipt =
    !draft &&
    company.role === null &&
    activeBankAccounts.length > 0 &&
    Boolean(defaultReceivableLedger);
  const [clientAlreadyPaid, setClientAlreadyPaid] = useState(false);
  const [receivedIntoLedgerId, setReceivedIntoLedgerId] = useState(
    () => activeBankAccounts[0]?.ledgerId ?? '',
  );
  const [receiptMode, setReceiptMode] = useState<PaymentMode>('bank_transfer');
  const [receiptDate, setReceiptDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [receiptRef, setReceiptRef] = useState('');

  const [gstExpanded, setGstExpanded] = useState(
    Boolean(
      initialSource?.customerGstin ||
        (initialSource?.placeOfSupply &&
          companyStateCode &&
          initialSource.placeOfSupply !== companyStateCode),
    ),
  );
  const [retentionExpanded, setRetentionExpanded] = useState(
    Boolean(initialSource?.retentionRateBp),
  );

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

  function followTerms(nextCustomer: Party | null, nextInvoiceDate: Dayjs | null) {
    if (dueDateEdited || !nextCustomer || !nextInvoiceDate?.isValid()) return;
    setDueDate(dayjs(dueDateFor(toIso(nextInvoiceDate), nextCustomer.paymentTermsDays)));
  }

  function chooseCustomer(next: Party | null, list: readonly Party[] = customerOptions) {
    void list;
    setCustomer(next);
    setCustomerGstin(next?.gstin ?? '');
    if (next?.stateCode) setPlaceOfSupply(next.stateCode);
    if (next?.gstin || (next?.stateCode && companyStateCode && next.stateCode !== companyStateCode)) {
      setGstExpanded(true);
    }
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

  function chooseProject(nextProjectId: string, projectsSource: readonly Project[] = projectOptions) {
    setProjectId(nextProjectId);
    const nextProject = projectsSource.find((p) => p.id === nextProjectId) ?? null;
    const validSites = sitesForProject(nextProjectId, sites);
    if (!nextProjectId || validSites.length < 2 || !validSites.some((s) => s.id === siteId)) {
      setSiteId('');
    }
    if (nextProject?.clientId) {
      const matched = customerOptions.find((c) => c.id === nextProject.clientId) ?? null;
      if (matched) {
        chooseCustomer(matched);
        setClientOverrideOpen(false);
      }
    } else {
      setClientOverrideOpen(false);
    }
  }

  const update = (key: number, change: Partial<LineDraft>) =>
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...change } : line)),
    );

  function applyClassification(line: LineDraft, classId: string) {
    if (!classId) {
      update(line.key, { classificationId: '' });
      return;
    }
    const opt = INVOICE_CLASSIFICATIONS.find((c) => c.id === classId);
    if (!opt) return;
    const resolved = resolveInvoiceClassification(opt, ledgers, taxCodes);
    update(line.key, {
      classificationId: opt.id,
      ledger: resolved.ledger ?? line.ledger,
      taxCodeId: resolved.taxCodeId || line.taxCodeId,
      taxCodeManual: Boolean(resolved.taxCodeId),
    });
  }

  function duplicateLastInvoice() {
    if (!lastInvoice) return;
    const matchedClient = customerOptions.find((party) => party.id === lastInvoice.partyId) ?? null;
    setProjectId(lastInvoice.projectId ?? '');
    setSiteId(lastInvoice.siteId ?? '');
    setClientOverrideOpen(false);
    if (matchedClient) {
      chooseCustomer(matchedClient);
    }
    const today = dayjs(todayInIndia());
    setInvoiceDate(today);
    setDueDateEdited(false);
    if (matchedClient) {
      setDueDate(dayjs(dueDateFor(todayInIndia(), matchedClient.paymentTermsDays)));
    } else {
      setDueDate(today);
    }
    setNarration('');
    setLines(linesFrom(lastInvoice, ledgers));
    if (lastInvoice.retentionRateBp) {
      setRetentionRate(String(lastInvoice.retentionRateBp / 100));
      setRetentionExpanded(true);
    } else {
      setRetentionRate('');
      setRetentionReleaseDate(null);
      setRetentionExpanded(false);
    }
    setErrors({});
    setDuplicatedBanner(true);
  }

  function handleLinesPaste(event: ClipboardEvent<HTMLElement>) {
    if (isLockedLineAmounts) return;
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (!text.includes('\t') && !text.includes('\n')) return;
    const matrix = parseSpreadsheetPaste(text);
    if (matrix.length === 0) return;
    event.preventDefault();

    setLines((current) => {
      const next = [...current];
      const start = current.findIndex((l) => !l.description.trim() && !l.rate.trim());
      let cursor = start >= 0 ? start : current.length;
      const defaultLedger = current[0]?.ledger ?? ledgers[0] ?? null;
      for (const cells of matrix) {
        const [desc = '', qty = '1', rate = ''] = cells;
        const rowData: LineDraft = {
          ...(next[cursor] ?? emptyLine(customer?.defaultTaxCodeId ?? '')),
          description: desc,
          quantity: qty.replace(/[,\s]/g, '') || '1',
          rate: rate.replace(/[₹,\s]/g, ''),
          ledger: next[cursor]?.ledger ?? defaultLedger,
        };
        if (cursor < next.length) next[cursor] = rowData;
        else next.push(rowData);
        cursor += 1;
      }
      return next;
    });
  }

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

  async function save(andSubmit = false) {
    const input = toInput();
    const fieldErrors = validateInvoice(input);
    resolvedLines.forEach((resolved, index) => {
      if (resolved.missingForDate && resolved.helperText) {
        fieldErrors[`lines.${index}.taxCodeId`] = resolved.helperText;
      }
    });
    if (Object.keys(fieldErrors).length > 0) {
      if (fieldErrors.customerGstin || fieldErrors.placeOfSupply) setGstExpanded(true);
      if (fieldErrors.retentionRateBp || fieldErrors.retentionReleaseDate) {
        setRetentionExpanded(true);
      }
      setErrors({ ...fieldErrors, form: fieldErrors.lines ?? 'Check the highlighted fields.' });
      return;
    }

    const defaultOutputGstLedger = totals.taxPaise > 0 ? findOutputGstLedger(allLedgers) : null;
    const defaultRetentionLedger =
      totals.retentionPaise > 0 ? findRetentionReceivableLedger(allLedgers) : null;
    const instantReceiptDate = toIso(receiptDate) || input.invoiceDate;
    const netDueNow = invoiceNetReceivable(totals);

    if (clientAlreadyPaid) {
      if (!receivedIntoLedgerId) {
        setErrors({ form: 'Choose the bank or cash account where the money was received.' });
        return;
      }
      if (!instantReceiptDate) {
        setErrors({ form: 'Choose a valid receipt date.' });
        return;
      }
      if (receiptMode === 'cheque' && !receiptRef.trim()) {
        setErrors({ form: 'Enter a cheque number for the receipt.' });
        return;
      }
      if (
        !defaultReceivableLedger ||
        (totals.taxPaise > 0 && !defaultOutputGstLedger) ||
        (totals.retentionPaise > 0 && !defaultRetentionLedger)
      ) {
        setErrors({
          form: 'Starter receivable/tax ledgers were not found automatically; save the invoice and post it from the invoice page.',
        });
        return;
      }
    }

    setSaving(true);
    setErrors({});
    try {
      const saved = draft
        ? await updateInvoice(company.id, draft.id, input)
        : await createInvoice(company.id, input);
      if (clientAlreadyPaid && defaultReceivableLedger) {
        try {
          const submitted = await submitInvoice(company.id, saved.id);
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
          const posted = await postInvoice(company.id, saved.id, {
            receivableLedgerId: defaultReceivableLedger.id,
            taxLedgerId: totals.taxPaise > 0 ? (defaultOutputGstLedger?.id ?? null) : null,
            retentionLedgerId:
              totals.retentionPaise > 0 ? (defaultRetentionLedger?.id ?? null) : null,
          });
          if (netDueNow > 0) {
            await createReceipt(company.id, {
              partyId: saved.partyId,
              receiptDate: instantReceiptDate,
              mode: receiptMode,
              reference: receiptRef.trim(),
              bankReference: '',
              chequeDate: null,
              receivedIntoLedgerId,
              receivableLedgerId: defaultReceivableLedger.id,
              narration: narration.trim() || `Money received for invoice ${saved.invoiceNumber}`,
              amountPaise: netDueNow,
              allocations: [{ invoiceId: posted.id, amountPaise: netDueNow }],
            });
          }
          navigate(`/c/${company.id}/invoices/${saved.id}`, {
            replace: true,
            state: { notice: 'Invoice saved, confirmed, and marked paid in one step.' },
          });
          return;
        } catch (instantError) {
          navigate(`/c/${company.id}/invoices/${saved.id}`, {
            replace: true,
            state: {
              notice:
                instantError instanceof ApiError
                  ? `Invoice saved as draft, but instant receipt failed: ${instantError.message}`
                  : 'Invoice saved as draft, but instant receipt could not finish.',
            },
          });
          return;
        }
      }
      if (andSubmit) {
        await submitInvoice(company.id, saved.id);
      }
      navigate(`/c/${company.id}/invoices/${saved.id}`, {
        replace: true,
        state: {
          notice: andSubmit
            ? `Invoice ${saved.invoiceNumber} saved and submitted for approval.`
            : draft
              ? 'Invoice saved.'
              : `Invoice ${saved.invoiceNumber} created.`,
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
    void save(false);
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

  const selectedProject = projectOptions.find((p) => p.id === projectId) ?? null;
  const clientDerived = Boolean(selectedProject?.clientId && customer?.id === selectedProject.clientId);
  const showSiteField = shouldShowSiteSelector(projectId, sites, siteId);
  const availableSites = projectId ? sitesForProject(projectId, sites) : [];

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
                  { label: 'Sales', to: `/c/${company.id}/invoices` },
                  { label: 'Client Invoices', to: `/c/${company.id}/invoices` },
                  ...(draft
                    ? [{ label: `Invoice ${draft.invoiceNumber}`, to: `/c/${company.id}/invoices/${draft.id}` }]
                    : []),
                  { label: draft ? 'Edit' : copyOfInvoice ? 'Corrected copy' : 'New Client Invoice' },
                ]}
              />
              <Typography variant="overline" color="secondary" component="p">
                {company.legalName}
              </Typography>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Typography variant="h4" component="h1">
                  {draft ? `Edit invoice ${draft.invoiceNumber}` : 'New client invoice'}
                </Typography>
                <HelpTip label="About client invoices" title={PLAIN_HELP.invoicePage} />
              </Stack>
            </Box>
            {!draft && lastInvoice && !isLockedSource && (
              <Button
                type="button"
                variant="outlined"
                startIcon={<ContentCopyIcon />}
                disabled={saving || isOfflineReadOnly}
                onClick={duplicateLastInvoice}
              >
                Duplicate Last
              </Button>
            )}
          </Stack>

          <TaxSignoffBanner company={company} signoff={signoff} onSignedOff={setSignoff} />

          {copyOfInvoice && (
            <Alert severity="info">
              Corrected copy of Invoice {copyOfInvoice.invoiceNumber}. The previous confirmed entry
              was reversed in the audit trail — fix what changed below and save.
            </Alert>
          )}

          {duplicatedBanner && (
            <Alert severity="info" onClose={() => setDuplicatedBanner(false)}>
              Copied project, client, and lines from your last invoice with today&apos;s date.
            </Alert>
          )}
          {errors.form && <Alert severity="error">{errors.form}</Alert>}

          {isLockedBillableCosts && draft && (
            <Alert severity="info">
              {(draft.markupPaise ?? 0) > 0
                ? `Cost-plus invoice: client, project, and pre-tax subtotal (${formatPaise(draft.subtotalPaise)}, including ${formatPaise(draft.markupPaise ?? 0)} markup) are locked to the linked billable costs.`
                : `Exact-cost invoice: client, project, and recovered cost subtotal (${formatPaise(draft.subtotalPaise)}) are locked to the linked billable costs.`}
            </Alert>
          )}
          {isLockedAgreedRate && draft && (
            <Alert severity="info">
              {`Agreed-rate invoice: client, project, quantities, and rates (${formatPaise(draft.subtotalPaise)} pre-tax) are locked to the linked approved work entries.`}
            </Alert>
          )}
          {isLockedMilestone && draft && (
            <Alert severity="info">
              {`Milestone invoice: client, project, quantities, and amounts (${formatPaise(draft.subtotalPaise)} pre-tax) are locked to the linked approved milestones.`}
            </Alert>
          )}
          {isLockedVariation && draft && (
            <Alert severity="info">
              {`Variation invoice: client, project, quantities, and amounts (${formatPaise(draft.subtotalPaise)} pre-tax) are locked to the linked approved variations.`}
            </Alert>
          )}

          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={2}>
              <FormStepBadge
                step={1}
                title="Client & dates"
                subtitle="Pick a project (auto-fills Client) or select a client directly."
              />
              {/* Project selector first — auto-derives Client & controls Site visibility */}
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: { md: 'flex-start' } }}>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 280 }, alignItems: { sm: 'flex-start' } }}>
                  <TextField
                    select
                    label="Project"
                    value={projectId}
                    disabled={isLockedSource}
                    onChange={(event) => chooseProject(event.target.value)}
                    sx={{ flexGrow: 1, minWidth: 0 }}
                    helperText="Picking a project automatically fills its Client."
                  >
                    <MenuItem value="">
                      <em>No project (direct client invoice)</em>
                    </MenuItem>
                    {projectOptions.map((project) => (
                      <MenuItem key={project.id} value={project.id}>
                        {projectOptionLabel(project)}
                      </MenuItem>
                    ))}
                  </TextField>
                  {!isLockedSource && can(company.role, 'projects', 'create') && (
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

                {showSiteField && (
                  <TextField
                    select
                    label="Site"
                    value={siteId}
                    disabled={isLockedSource}
                    onChange={(event) => setSiteId(event.target.value)}
                    sx={{ minWidth: { xs: 0, sm: 240 } }}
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
              </Stack>

              {/* Derived Client summary or editable Client picker */}
              {clientDerived && !clientOverrideOpen && customer ? (
                <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <Chip
                    color="primary"
                    variant="outlined"
                    label={`Client: ${partyLabel(customer)} (derived from project)`}
                  />
                  {!isLockedSource && (
                    <Button
                      type="button"
                      size="small"
                      onClick={() => setClientOverrideOpen(true)}
                    >
                      Change client
                    </Button>
                  )}
                </Stack>
              ) : (
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'flex-start' } }}>
                  <Autocomplete
                    options={customerOptions}
                    value={customer}
                    disabled={isLockedSource}
                    onChange={(_, next) => chooseCustomer(next)}
                    getOptionLabel={(party) => partyLabel(party)}
                    isOptionEqualToValue={(a, b) => a.id === b.id}
                    sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 280 }, width: { xs: '100%', sm: 'auto' } }}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Client"
                        required
                        error={Boolean(errors.partyId)}
                        helperText={errors.partyId ?? PLAIN_HELP.client}
                      />
                    )}
                  />
                  {!isLockedSource && can(company.role, 'accounting', 'create') && (
                    <Button
                      type="button"
                      size="small"
                      variant="outlined"
                      startIcon={<AddIcon />}
                      disabled={saving || isOfflineReadOnly}
                      onClick={() => setQuickAddContactOpen(true)}
                      sx={{ mt: 1, whiteSpace: 'nowrap' }}
                    >
                      Quick add contact
                    </Button>
                  )}
                </Stack>
              )}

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
                      helperText: errors.invoiceDate ?? PLAIN_HELP.invoiceDate,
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
                  helperText={errors.narration ?? PLAIN_HELP.narration}
                  sx={{ flexGrow: 1 }}
                />
              </Stack>
            </Stack>
          </Paper>

          <FormStepBadge
            step={2}
            title="What you are billing"
            subtitle="Add work items, quantities, and rates."
          />

          <Paper variant="outlined" onPaste={handleLinesPaste}>
            <Box sx={{ px: 2, pt: 1.5, pb: 0.5 }}>
              <Typography variant="caption" color="text.secondary">
                Tip: Pick a Category on any row to auto-fill Income Account &amp; GST, or paste rows
                from Excel / Google Sheets (Description, Qty, Rate).
              </Typography>
            </Box>
            <TableContainer>
              <Table aria-label="Invoice lines" sx={{ minWidth: 1020 }}>
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ minWidth: 210 }}>Work or item</TableCell>
                    <TableCell sx={{ minWidth: 220 }}>Category &amp; Income account</TableCell>
                    <TableCell align="right" sx={{ minWidth: 100 }}>Quantity</TableCell>
                    <TableCell align="right" sx={{ minWidth: 116 }}>Rate (₹)</TableCell>
                    {(taxCodes.length > 0 || lines.some((l) => Boolean(l.taxCodeId))) && (
                      <TableCell sx={{ minWidth: 130 }}>Tax code</TableCell>
                    )}
                    <TableCell sx={{ minWidth: 96 }}>GST</TableCell>
                    <TableCell align="right" sx={{ minWidth: 100 }}>Amount</TableCell>
                    <TableCell align="right" sx={{ minWidth: 100 }}>GST amount</TableCell>
                    <TableCell aria-label="Actions" sx={{ width: 48 }} />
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
                      <TableCell sx={{ verticalAlign: 'top' }}>
                        <TextField
                          size="small"
                          fullWidth
                          label={`Description for line ${n}`}
                          placeholder="e.g. Foundation work — Stage 1"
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
                            label={`Category for line ${n}`}
                            value={line.classificationId}
                            onChange={(event) => applyClassification(line, event.target.value)}
                          >
                            <MenuItem value="">
                              <em>Pick category (optional)</em>
                            </MenuItem>
                            {INVOICE_CLASSIFICATIONS.map((opt) => (
                              <MenuItem key={opt.id} value={opt.id}>
                                {opt.label}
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
                        </Stack>
                      </TableCell>
                      <TableCell align="right" sx={{ verticalAlign: 'top' }}>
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
                          sx={{ width: 105 }}
                        />
                      </TableCell>
                      <TableCell align="right" sx={{ verticalAlign: 'top' }}>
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
                        {formatPaise(amount)}
                      </TableCell>
                      <TableCell
                        align="right"
                        aria-label={`GST amount for line ${n}`}
                        sx={{ whiteSpace: 'nowrap', verticalAlign: 'top', pt: 2 }}
                      >
                        {formatPaise(effectiveLineTax(amount, resolved))}
                      </TableCell>
                      <TableCell align="right" sx={{ verticalAlign: 'top' }}>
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
            </TableContainer>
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

          <FormStepBadge
            step={3}
            title="Optional GST / retention & review"
            subtitle="Most simple invoices can skip the optional panels below."
          />

          {/* Progressive Disclosure 1: GST & Place of Supply Details */}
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
                  color={interState ? 'info' : 'default'}
                  variant="outlined"
                  aria-label="Supply type"
                  label={interState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'}
                />
              </Stack>
            </AccordionSummary>
            <AccordionDetails>
              <Stack spacing={2}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <HelpTip
                    label="Client GST and Place of supply"
                    title={PLAIN_HELP.invoiceGstSection}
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
                  <TextField
                    label="Client GSTIN"
                    value={customerGstin}
                    onChange={(event) => setCustomerGstin(event.target.value.toUpperCase())}
                    slotProps={{ htmlInput: { maxLength: 15 } }}
                    error={Boolean(errors.customerGstin)}
                    helperText={
                      errors.customerGstin ??
                      gstinStateMismatchHint(customerGstin, placeOfSupply) ??
                      '15-character GSTIN; leave blank for unregistered clients.'
                    }
                    sx={{ minWidth: { xs: 0, sm: 240 } }}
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
                    sx={{ minWidth: { xs: 0, sm: 240 } }}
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
              </Stack>
            </AccordionDetails>
          </Accordion>

          {/* Progressive Disclosure 2: Held-back Retention */}
          <Accordion
            variant="outlined"
            expanded={retentionExpanded}
            onChange={(_, expanded) => setRetentionExpanded(expanded)}
          >
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                  Held-back (Retention)
                </Typography>
                {totals.retentionPaise === 0 && (
                  <Chip size="small" variant="outlined" label="Optional" />
                )}
                {totals.retentionPaise > 0 && (
                  <Chip
                    size="small"
                    color="warning"
                    variant="outlined"
                    label={formatPaise(totals.retentionPaise)}
                  />
                )}
              </Stack>
            </AccordionSummary>
            <AccordionDetails>
              <Stack spacing={2}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <HelpTip
                    label="Held-back retention"
                    title={PLAIN_HELP.invoiceRetentionSection}
                  />
                  <Typography variant="body2" color="text.secondary">
                    Hold back a percentage of work before GST until its release date, separate from
                    current receivable.
                  </Typography>
                </Stack>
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
                    Boolean(retentionReleaseDate)) && (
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
            </AccordionDetails>
          </Accordion>

          <InvoiceTotals totals={totals} interState={interState} />

          {canRecordInstantReceipt && (
            <Paper variant="outlined" sx={{ p: 2.5 }}>
              <Stack spacing={2}>
                <FormControlLabel
                  control={
                    <Switch
                      checked={clientAlreadyPaid}
                      disabled={saving || isOfflineReadOnly}
                      onChange={(event) => setClientAlreadyPaid(event.target.checked)}
                    />
                  }
                  label="Client already paid? (Record money received in 1 step)"
                />
                {clientAlreadyPaid && (
                  <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                    <TextField
                      select
                      required
                      label="Received into"
                      value={receivedIntoLedgerId}
                      onChange={(event) => setReceivedIntoLedgerId(event.target.value)}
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
                      value={receiptMode}
                      onChange={(event) => setReceiptMode(event.target.value as PaymentMode)}
                      sx={{ minWidth: 170 }}
                    >
                      {PAYMENT_MODES.map((option) => (
                        <MenuItem key={option.value} value={option.value}>
                          {option.label}
                        </MenuItem>
                      ))}
                    </TextField>
                    <DatePicker
                      label="Receipt date"
                      value={receiptDate}
                      onChange={setReceiptDate}
                      format="DD/MM/YYYY"
                    />
                    <TextField
                      label={paymentReferenceLabel(receiptMode)}
                      required={receiptMode === 'cheque'}
                      value={receiptRef}
                      onChange={(event) => setReceiptRef(event.target.value)}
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
                clientAlreadyPaid
                  ? 'Saving confirms this invoice into accounts and marks it Paid in one step.'
                  : company.role !== null
                    ? 'Save & submit sends this invoice to the Owner for approval before sending to the client.'
                    : 'Save & submit sends this invoice for confirmation into accounts.'
              }
            >
              <strong>{customer?.name || 'This client'}</strong>{' '}
              {clientAlreadyPaid ? 'paid ' : 'will owe '}
              <strong>{formatPaise(invoiceNetReceivable(totals))}</strong> due now (
              {formatPaise(totals.subtotalPaise)} base + {formatPaise(totals.taxPaise)} GST
              {totals.retentionPaise > 0
                ? `, with ${formatPaise(totals.retentionPaise)} held back as retention`
                : ''}
              ).
            </PlainMoneySummary>
          )}

          <StickyActionBar
            summary={
              <Typography variant="subtitle2" color="text.secondary">
                Total invoice: <strong>{formatPaise(totals.totalPaise)}</strong>
              </Typography>
            }
            actions={
              <>
                <Button
                  type="button"
                  onClick={() =>
                    navigate(
                      draft ? `/c/${company.id}/invoices/${draft.id}` : `/c/${company.id}/invoices`,
                    )
                  }
                  disabled={saving}
                >
                  Cancel
                </Button>
                {clientAlreadyPaid ? (
                  <Button
                    type="button"
                    variant="contained"
                    disabled={saving || isOfflineReadOnly}
                    onClick={() => void save(false)}
                  >
                    Save, confirm &amp; record receipt
                  </Button>
                ) : (
                  <>
                    <Button type="submit" variant="outlined" disabled={saving || isOfflineReadOnly}>
                      {draft ? 'Save changes' : 'Save invoice'}
                    </Button>
                    <Button
                      type="button"
                      variant="contained"
                      disabled={saving || isOfflineReadOnly}
                      onClick={() => void save(true)}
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
        defaultType="customer"
        onClose={() => setQuickAddContactOpen(false)}
        onCreated={(created) => {
          setQuickAddContactOpen(false);
          const next = [created, ...customerOptions];
          setCustomerOptions(next);
          chooseCustomer(created, next);
        }}
      />

      <QuickAddProjectDialog
        open={quickAddProjectOpen}
        companyId={company.id}
        clients={customerOptions}
        onClose={() => setQuickAddProjectOpen(false)}
        onCreated={(created) => {
          setQuickAddProjectOpen(false);
          const next = [created, ...projectOptions];
          setProjectOptions(next);
          chooseProject(created.id, next);
        }}
      />
    </Container>
  );
}
