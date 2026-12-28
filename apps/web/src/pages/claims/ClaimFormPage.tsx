import { useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Divider from '@mui/material/Divider';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import FormLabel from '@mui/material/FormLabel';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  ACTUAL_EXPENSE_LINE_TYPES,
  BILLABLE_STATUS_OPTIONS,
  can,
  CLAIM_STATUS_LABELS,
  claimTotals,
  DOCUMENT_EXTENSIONS,
  effectiveFixedRatesForClaim,
  employeeGradeLabel,
  evaluateClaimPolicy,
  fixedRateAllowanceAmounts,
  formatMilliQuantity,
  formatPaise,
  inclusiveTravelDaysMilli,
  isActualExpenseLineType,
  isLineMissingReceipt,
  isPreviewableDocument,
  missingReceiptSummaryLabel,
  normalizeBillableStatus,
  parseMilliQuantity,
  partyLabel,
  permittedClaimMethodsForGrade,
  permittedMethodsLabel,
  projectOptionLabel,
  RECEIPT_ACCEPT,
  resolveDocumentMimeType,
  rupeesToPaise,
  todayInIndia,
  validateDocumentUpload,
  validateExpenseClaim,
  type ActualExpenseLineType,
  type BillableStatus,
  type ClaimLine,
  type ClaimMethod,
  type CompanySummary,
  type DimensionValue,
  type EmployeeGrade,
  type ExpenseClaim,
  type ExpenseClaimInput,
  type ExpensePolicyRule,
  type Ledger,
  type Party,
  type Project,
} from '@ledgerworks/domain';
import {
  ApiError,
  createExpenseClaim,
  getExpenseClaimAttachmentContent,
  postExpenseClaim,
  updateExpenseClaim,
  uploadClaimLineReceipt,
} from '../../api';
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
import { PolicyFlagsAlert } from '../expenses/PolicyFlagsAlert';
import { HelpLink } from '../help/HelpLink';
import { claimStatusChipProps } from './claimStatusChip';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface ClaimFormData {
  company: CompanySummary;
  employees: Party[];
  clients: Party[];
  grades: EmployeeGrade[];
  policies: ExpensePolicyRule[];
  expenseLedgers: Ledger[];
  settlementLedgers?: Ledger[];
  departments: DimensionValue[];
  projects: Project[];
  sites: DimensionValue[];
  draft: ExpenseClaim | null;
  lastClaim?: ExpenseClaim | null;
}

interface EditableClaimLine {
  key: number;
  expenseDate: Dayjs | null;
  lineType: ActualExpenseLineType;
  description: string;
  amount: string;
  ledger: Ledger | null;
  receiptAttachmentId: string | null;
  receiptFileName: string | null;
  receiptContentType: string | null;
  pendingFile: File | null;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const toPaise = (text: string) => (text.trim() ? rupeesToPaise(text) : Number.NaN);
const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');

export function ClaimFormPage() {
  const {
    company,
    employees,
    clients,
    grades,
    policies,
    expenseLedgers,
    settlementLedgers = [],
    departments,
    projects,
    sites,
    draft,
    lastClaim = null,
  } = useLoaderData() as ClaimFormData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();

  const defaultToday = todayInIndia();
  const canPost = can(company.role, 'accounting', 'post') && settlementLedgers.length > 0;
  const [settlementLedger, setSettlementLedger] = useState<Ledger | null>(
    () =>
      settlementLedgers.find((l) => /claim|payable/i.test(l.name) && l.nature === 'liability') ??
      settlementLedgers.find((l) => l.nature === 'liability') ??
      settlementLedgers.find((l) => /cash|bank/i.test(l.name) && l.nature === 'asset') ??
      settlementLedgers[0] ??
      null,
  );

  const [employee, setEmployee] = useState<Party | null>(
    () => employees.find((candidate) => candidate.id === draft?.employeeId) ?? null,
  );
  const [method, setMethod] = useState<ClaimMethod>(() => draft?.method ?? 'actual');
  const [fromDate, setFromDate] = useState<Dayjs | null>(dayjs(draft?.fromDate ?? defaultToday));
  const [toDate, setToDate] = useState<Dayjs | null>(dayjs(draft?.toDate ?? defaultToday));
  const [origin, setOrigin] = useState(draft?.origin ?? '');
  const [destination, setDestination] = useState(draft?.destination ?? '');
  const [purpose, setPurpose] = useState(draft?.purpose ?? '');
  const [departmentId, setDepartmentId] = useState(draft?.departmentId ?? '');
  const [projectId, setProjectId] = useState(draft?.projectId ?? '');
  const [siteId, setSiteId] = useState(draft?.siteId ?? '');
  const [billableStatus, setBillableStatus] = useState<BillableStatus>(() =>
    normalizeBillableStatus(draft?.billableStatus),
  );
  const [client, setClient] = useState<Party | null>(
    () => clients.find((candidate) => candidate.id === draft?.clientId) ?? null,
  );
  const [narration, setNarration] = useState(draft?.narration ?? '');

  // Fixed-rate state
  const [distanceKmText, setDistanceKmText] = useState(() =>
    draft?.method === 'rate' && draft.distanceKmMilli !== null
      ? formatMilliQuantity(draft.distanceKmMilli)
      : '',
  );
  const [daysText, setDaysText] = useState(() => {
    if (draft?.method === 'rate' && draft.daysMilli !== null) {
      return formatMilliQuantity(draft.daysMilli);
    }
    return formatMilliQuantity(
      inclusiveTravelDaysMilli(draft?.fromDate ?? defaultToday, draft?.toDate ?? defaultToday),
    );
  });
  const [daysManuallyEdited, setDaysManuallyEdited] = useState(() =>
    Boolean(draft && draft.method === 'rate'),
  );
  const [rateExpenseLedger, setRateExpenseLedger] = useState<Ledger | null>(() => {
    if (draft?.method !== 'rate') return null;
    const ledgerId = draft.lines[0]?.ledgerId ?? null;
    return expenseLedgers.find((ledger) => ledger.id === ledgerId) ?? null;
  });

  // Actual-bills state
  const draftActualLines = (draft?.lines ?? []).filter(
    (line): line is ClaimLine & { lineType: ActualExpenseLineType } =>
      isActualExpenseLineType(line.lineType),
  );
  const [nextLineKey, setNextLineKey] = useState(() =>
    draftActualLines.length > 0 ? draftActualLines.length + 1 : 2,
  );
  const [lines, setLines] = useState<EditableClaimLine[]>(() => {
    if (draft && draft.method === 'actual' && draftActualLines.length > 0) {
      return draftActualLines.map((line, index) => ({
        key: index + 1,
        expenseDate: dayjs(line.expenseDate),
        lineType: line.lineType,
        description: line.description,
        amount: (line.amountPaise / 100).toFixed(2),
        ledger: expenseLedgers.find((l) => l.id === line.ledgerId) ?? null,
        receiptAttachmentId: line.receiptAttachmentId,
        receiptFileName: line.receiptFileName,
        receiptContentType: line.receiptContentType,
        pendingFile: null,
      }));
    }
    return [
      {
        key: 1,
        expenseDate: dayjs(defaultToday),
        lineType: 'taxi',
        description: '',
        amount: '',
        ledger: null,
        receiptAttachmentId: null,
        receiptFileName: null,
        receiptContentType: null,
        pendingFile: null,
      },
    ];
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [capturingLineIndex, setCapturingLineIndex] = useState<number | null>(null);
  const [previewBusyIndex, setPreviewBusyIndex] = useState<number | null>(null);
  const [preview, setPreview] = useState<PreviewDocument | null>(null);

  const selectedGrade = employee?.gradeId
    ? (grades.find((candidate) => candidate.id === employee.gradeId) ?? null)
    : null;
  const permitted = permittedClaimMethodsForGrade(selectedGrade);
  const isHistoricalUnchangedDraft =
    Boolean(draft) && draft!.employeeId === (employee?.id ?? '') && draft!.method === method;
  const allowActualOption =
    permitted.allowActual || (isHistoricalUnchangedDraft && method === 'actual');
  const allowRateOption = permitted.allowRate || (isHistoricalUnchangedDraft && method === 'rate');

  const effectiveRates = effectiveFixedRatesForClaim(
    selectedGrade,
    draft && employee?.id === draft.employeeId ? draft : null,
  );

  const parsedDistanceMilli = parseMilliQuantity(distanceKmText) ?? 0;
  const parsedDaysMilli = parseMilliQuantity(daysText) ?? 0;
  const safeDistanceMilli =
    Number.isFinite(parsedDistanceMilli) && parsedDistanceMilli > 0 ? parsedDistanceMilli : 0;
  const safeDaysMilli =
    Number.isFinite(parsedDaysMilli) && parsedDaysMilli > 0 ? parsedDaysMilli : 0;

  const rateCalc = fixedRateAllowanceAmounts({
    distanceKmMilli: safeDistanceMilli,
    daysMilli: safeDaysMilli,
    perKmRatePaise: effectiveRates.perKmRatePaise,
    dailyAllowancePaise: effectiveRates.dailyAllowancePaise,
  });

  const actualTotals = claimTotals(
    lines.map((line, idx) => {
      const paise = toPaise(line.amount);
      return {
        lineNo: idx + 1,
        amountPaise: Number.isFinite(paise) && paise > 0 ? paise : 0,
        receiptAttachmentId: line.receiptAttachmentId,
        hasPendingReceipt: Boolean(line.pendingFile),
      };
    }),
    'actual',
  );

  const effectiveTotalPaise = method === 'rate' ? rateCalc.totalPaise : actualTotals.totalPaise;
  const effectiveMissingReceiptCount = method === 'rate' ? 0 : actualTotals.missingReceiptCount;

  const livePolicy = evaluateClaimPolicy(
    {
      method,
      lines:
        method === 'actual'
          ? lines.map((line, idx) => {
              const paise = toPaise(line.amount);
              return {
                lineNo: idx + 1,
                lineType: line.lineType,
                amountPaise: Number.isFinite(paise) && paise > 0 ? paise : 0,
                receiptAttachmentId: line.receiptAttachmentId,
                hasPendingReceipt: Boolean(line.pendingFile),
              };
            })
          : [],
    },
    employee?.gradeId ?? null,
    policies,
  );

  function syncAutoDays(nextFromIso: string, nextToIso: string) {
    if (daysManuallyEdited) return;
    if (nextFromIso && nextToIso && nextToIso >= nextFromIso) {
      setDaysText(formatMilliQuantity(inclusiveTravelDaysMilli(nextFromIso, nextToIso)));
    }
  }

  function handleEmployeeChange(next: Party | null) {
    setEmployee(next);
    setErrors((current) => ({ ...current, employeeId: '', method: '' }));
    const nextGrade = next?.gradeId
      ? (grades.find((candidate) => candidate.id === next.gradeId) ?? null)
      : null;
    const nextPermitted = permittedClaimMethodsForGrade(nextGrade);
    if (method === 'actual' && !nextPermitted.allowActual && nextPermitted.allowRate) {
      setMethod('rate');
    } else if (method === 'rate' && !nextPermitted.allowRate && nextPermitted.allowActual) {
      setMethod('actual');
    }
  }

  function handleFromDateChange(next: Dayjs | null) {
    const prevFromIso = toIso(fromDate);
    setFromDate(next);
    if (!next?.isValid()) return;
    const nextFromIso = next.format('YYYY-MM-DD');
    const currentToIso = toIso(toDate);
    const updatedTo = !currentToIso || currentToIso < nextFromIso ? next : toDate;
    if (updatedTo !== toDate) {
      setToDate(updatedTo);
    }
    const nextToIso = toIso(updatedTo);
    syncAutoDays(nextFromIso, nextToIso);
    setLines((current) =>
      current.map((line) => {
        const lineIso = toIso(line.expenseDate);
        if (
          !lineIso ||
          lineIso === prevFromIso ||
          lineIso < nextFromIso ||
          (nextToIso && lineIso > nextToIso)
        ) {
          return { ...line, expenseDate: next };
        }
        return line;
      }),
    );
  }

  function handleToDateChange(next: Dayjs | null) {
    setToDate(next);
    const currentFromIso = toIso(fromDate);
    const nextToIso = toIso(next);
    syncAutoDays(currentFromIso, nextToIso);
  }

  function addLine() {
    const defaultDate = fromDate?.isValid() ? fromDate : dayjs(defaultToday);
    setLines((current) => [
      ...current,
      {
        key: nextLineKey,
        expenseDate: defaultDate,
        lineType: 'taxi',
        description: '',
        amount: '',
        ledger: null,
        receiptAttachmentId: null,
        receiptFileName: null,
        receiptContentType: null,
        pendingFile: null,
      },
    ]);
    setNextLineKey((k) => k + 1);
  }

  function updateLine(index: number, patch: Partial<EditableClaimLine>) {
    setLines((current) =>
      current.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  }

  function removeLine(index: number) {
    setLines((current) =>
      current.length <= 1 ? current : current.filter((_, idx) => idx !== index),
    );
  }

  async function viewLineReceipt(index: number) {
    const line = lines[index];
    if (!line) return;
    setPreviewBusyIndex(index);
    try {
      if (line.pendingFile) {
        const dataBase64 = await readBase64(line.pendingFile);
        const contentType =
          resolveDocumentMimeType({
            contentType: line.pendingFile.type,
            fileName: line.pendingFile.name,
          }) ?? line.pendingFile.type;
        setPreview({
          fileName: line.pendingFile.name,
          contentType,
          dataBase64,
          sizeBytes: line.pendingFile.size,
        });
        return;
      }
      if (draft && line.receiptAttachmentId) {
        const loaded = await getExpenseClaimAttachmentContent(
          company.id,
          draft.id,
          line.receiptAttachmentId,
        );
        setPreview({
          fileName: loaded.fileName,
          contentType: loaded.contentType,
          dataBase64: loaded.dataBase64,
        });
      }
    } catch (error) {
      setErrors((current) => ({
        ...current,
        form: error instanceof ApiError ? error.message : UNREACHABLE,
      }));
    } finally {
      setPreviewBusyIndex(null);
    }
  }

  function toInput(): ExpenseClaimInput {
    const resolvedClientId = billableStatus === 'non_billable' ? null : (client?.id ?? null);
    if (method === 'rate') {
      return {
        employeeId: employee?.id ?? '',
        method: 'rate',
        fromDate: toIso(fromDate),
        toDate: toIso(toDate),
        purpose: purpose.trim(),
        origin: origin.trim(),
        destination: destination.trim(),
        departmentId: departmentId || null,
        projectId: projectId || null,
        siteId: siteId || null,
        billableStatus,
        clientId: resolvedClientId,
        narration: narration.trim(),
        lines: [],
        distanceKmMilli: parseMilliQuantity(distanceKmText) ?? 0,
        daysMilli: parseMilliQuantity(daysText) ?? 0,
        rateExpenseLedgerId: rateExpenseLedger?.id ?? null,
      };
    }

    return {
      employeeId: employee?.id ?? '',
      method: 'actual',
      fromDate: toIso(fromDate),
      toDate: toIso(toDate),
      purpose: purpose.trim(),
      origin: origin.trim(),
      destination: destination.trim(),
      departmentId: departmentId || null,
      projectId: projectId || null,
      siteId: siteId || null,
      billableStatus,
      clientId: resolvedClientId,
      narration: narration.trim(),
      lines: lines.map((line) => ({
        expenseDate: toIso(line.expenseDate),
        lineType: line.lineType,
        description: line.description.trim(),
        amountPaise: toPaise(line.amount),
        ledgerId: line.ledger?.id ?? null,
        receiptAttachmentId: line.pendingFile ? null : line.receiptAttachmentId,
      })),
    };
  }

  async function save(andPost = false) {
    const input = toInput();
    const fieldErrors = validateExpenseClaim(input, {
      grade: selectedGrade,
      enforceGradeRules: !isHistoricalUnchangedDraft,
    });

    if (method === 'actual') {
      for (let i = 0; i < lines.length; i += 1) {
        const pending = lines[i]!.pendingFile;
        if (!pending) continue;
        const fileProblems = validateDocumentUpload({
          category: 'receipt',
          fileName: pending.name,
          sizeBytes: pending.size,
        });
        if (fileProblems.file) {
          fieldErrors[`lines.${i}.receipt`] = fileProblems.file;
        }
      }
    }
    if (andPost && !settlementLedger) {
      fieldErrors.settlementLedger = 'Choose the payable, cash, or bank account to post via.';
    }

    if (Object.keys(fieldErrors).length > 0) {
      setErrors({ ...fieldErrors, form: 'Check the highlighted fields.' });
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const saved = draft
        ? await updateExpenseClaim(company.id, draft.id, input)
        : await createExpenseClaim(company.id, input);

      if (method === 'actual') {
        for (let i = 0; i < lines.length; i += 1) {
          const pending = lines[i]!.pendingFile;
          if (!pending) continue;
          await uploadClaimLineReceipt(company.id, saved.id, i + 1, {
            category: 'receipt',
            fileName: pending.name,
            contentType: pending.type,
            dataBase64: await readBase64(pending),
          });
        }
      }
      if (andPost && settlementLedger) {
        try {
          await postExpenseClaim(company.id, saved.id, {
            paidFromLedgerId: settlementLedger.id,
            defaultExpenseLedgerId: expenseLedgers[0]?.id ?? null,
          });
          navigate(`/c/${company.id}/claims/${saved.id}`, {
            replace: true,
            state: { notice: 'Travel & Site Claim saved and posted.' },
          });
          return;
        } catch (postError) {
          navigate(`/c/${company.id}/claims/${saved.id}`, {
            replace: true,
            state: {
              notice:
                postError instanceof ApiError
                  ? `Saved as draft (could not post: ${postError.message})`
                  : 'Saved as draft (could not post right now).',
            },
          });
          return;
        }
      }
      navigate(`/c/${company.id}/claims/${saved.id}`, {
        replace: true,
        state: {
          notice: draft ? 'Travel & Site Claim saved.' : 'Travel & Site Claim created.',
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
    void save();
  }

  function copyLastTrip() {
    if (!lastClaim) return;
    const emp = employees.find((e) => e.id === lastClaim.employeeId) ?? null;
    if (emp) setEmployee(emp);
    setMethod(lastClaim.method);
    const today = dayjs(todayInIndia());
    setFromDate(today);
    setToDate(today);
    setOrigin(lastClaim.origin);
    setDestination(lastClaim.destination);
    setPurpose(lastClaim.purpose);
    setProjectId(lastClaim.projectId ?? '');
    setSiteId(lastClaim.siteId ?? '');
    setDepartmentId(lastClaim.departmentId ?? '');
    setBillableStatus(normalizeBillableStatus(lastClaim.billableStatus));
    setClient(clients.find((c) => c.id === lastClaim.clientId) ?? null);
    setNarration('');
    if (lastClaim.method === 'actual' && lastClaim.lines.length > 0) {
      let keySeq = nextLineKey;
      const actuals = lastClaim.lines
        .filter((l): l is ClaimLine & { lineType: ActualExpenseLineType } =>
          isActualExpenseLineType(l.lineType),
        )
        .map((line) => ({
          key: keySeq++,
          expenseDate: today,
          lineType: line.lineType,
          description: line.description,
          amount: '',
          ledger: expenseLedgers.find((l) => l.id === line.ledgerId) ?? null,
          receiptAttachmentId: null,
          receiptFileName: null,
          receiptContentType: null,
          pendingFile: null,
        }));
      if (actuals.length > 0) {
        setNextLineKey(keySeq);
        setLines(actuals);
      }
    }
  }

  const showDepartmentField = isTrackingTagEnabled(
    company.id,
    'department',
    departments,
    departmentId,
  );
  const showSiteField = shouldShowSiteSelector(projectId, sites, siteId);
  const availableSites = projectId ? sitesForProject(projectId, sites) : [];

  const methodAvailabilityNotice = (() => {
    if (!employee) {
      return null;
    }
    if (!selectedGrade) {
      return 'This employee has no TA/DA grade assigned — only Actual bills claims are permitted.';
    }
    if (!permitted.allowRate) {
      return `Fixed daily / km rate is not permitted for grade ${employeeGradeLabel(selectedGrade)} (${permittedMethodsLabel(selectedGrade)}).`;
    }
    if (!permitted.allowActual) {
      return `Actual bills method is not permitted for grade ${employeeGradeLabel(selectedGrade)} (${permittedMethodsLabel(selectedGrade)}).`;
    }
    return null;
  })();

  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <Stack spacing={3}>
          <Box>
            <PageBreadcrumbs
              items={[
                { label: 'Overview', to: `/c/${company.id}` },
                { label: 'Expenses', to: `/c/${company.id}/expenses?tab=claims` },
                {
                  label: draft ? `Edit ${draft.claimNumber}` : 'New Travel & Site Claim',
                },
              ]}
            />
            <Typography variant="overline" color="secondary" component="p">
              {company.legalName}
            </Typography>
            <Stack
              direction="row"
              spacing={1.5}
              useFlexGap
              sx={{ alignItems: 'center', flexWrap: 'wrap' }}
            >
              <Typography variant="h4" component="h1">
                {draft
                  ? `Edit Travel & Site Claim ${draft.claimNumber}`
                  : 'New Travel & Site Claim'}
              </Typography>
              {!draft && lastClaim && (
                <Button
                  type="button"
                  size="small"
                  variant="outlined"
                  startIcon={<ContentCopyIcon />}
                  disabled={saving || isOfflineReadOnly}
                  onClick={copyLastTrip}
                >
                  Copy last trip
                </Button>
              )}
              {draft && (
                <Chip
                  aria-label="Claim status"
                  {...claimStatusChipProps(draft.status)}
                  label={CLAIM_STATUS_LABELS[draft.status]}
                />
              )}
              <HelpLink guideId="claims-guide" label="Claims guide" companyId={company.id} />
            </Stack>
            <PageHelpLine />
          </Box>

          {errors.form && <Alert severity="error">{errors.form}</Alert>}

          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
            <Box sx={{ mb: 2.5 }}>
              <FormStepBadge
                step={1}
                title="Who travelled & claim method"
                subtitle="Pick the employee, trip dates, route, and claim method."
              />
            </Box>
            <Grid container spacing={2.5}>
              <Grid size={{ xs: 12, md: 6 }}>
                <Autocomplete
                  options={employees}
                  value={employee}
                  onChange={(_, next) => handleEmployeeChange(next)}
                  getOptionLabel={partyLabel}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Employee"
                      required
                      error={Boolean(errors.employeeId)}
                      helperText={
                        errors.employeeId ??
                        (selectedGrade
                          ? `TA/DA grade: ${employeeGradeLabel(selectedGrade)} (${permittedMethodsLabel(selectedGrade)})`
                          : undefined)
                      }
                    />
                  )}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <DatePicker
                  label="From date"
                  format="DD/MM/YYYY"
                  value={fromDate}
                  onChange={handleFromDateChange}
                  slotProps={{
                    textField: {
                      fullWidth: true,
                      required: true,
                      error: Boolean(errors.fromDate),
                      helperText: errors.fromDate,
                    },
                  }}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <DatePicker
                  label="To date"
                  format="DD/MM/YYYY"
                  value={toDate}
                  onChange={handleToDateChange}
                  slotProps={{
                    textField: {
                      fullWidth: true,
                      required: true,
                      error: Boolean(errors.toDate),
                      helperText: errors.toDate,
                    },
                  }}
                />
              </Grid>

              <Grid size={{ xs: 12 }}>
                <FormControl component="fieldset" error={Boolean(errors.method)} fullWidth>
                  <FormLabel component="legend">Claim method</FormLabel>
                  <RadioGroup
                    row
                    aria-label="Claim method"
                    value={method}
                    onChange={(event) => {
                      setMethod(event.target.value as ClaimMethod);
                      setErrors((current) => ({ ...current, method: '', allowance: '' }));
                    }}
                  >
                    <FormControlLabel
                      value="actual"
                      disabled={!allowActualOption || saving || isOfflineReadOnly}
                      control={<Radio />}
                      label="Actual bills"
                    />
                    <FormControlLabel
                      value="rate"
                      disabled={!allowRateOption || saving || isOfflineReadOnly}
                      control={<Radio />}
                      label="Fixed daily / km rate"
                    />
                  </RadioGroup>
                  {errors.method && <FormHelperText>{errors.method}</FormHelperText>}
                </FormControl>
                {methodAvailabilityNotice && (
                  <Alert severity="info" aria-label="Method availability notice" sx={{ mt: 1 }}>
                    {methodAvailabilityNotice}
                  </Alert>
                )}
              </Grid>

              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField
                  fullWidth
                  label="Origin"
                  required
                  value={origin}
                  onChange={(event) => setOrigin(event.target.value)}
                  error={Boolean(errors.origin)}
                  helperText={errors.origin}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField
                  fullWidth
                  label="Destination"
                  required
                  value={destination}
                  onChange={(event) => setDestination(event.target.value)}
                  error={Boolean(errors.destination)}
                  helperText={errors.destination}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField
                  fullWidth
                  label="Purpose"
                  required
                  placeholder="e.g. Site inspection at Kochi"
                  value={purpose}
                  onChange={(event) => setPurpose(event.target.value)}
                  error={Boolean(errors.purpose)}
                  helperText={errors.purpose}
                />
              </Grid>

              <Grid size={{ xs: 12, sm: 4 }}>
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
                <Grid size={{ xs: 12, sm: 4 }}>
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

              {showDepartmentField && (
                <Grid size={{ xs: 12, sm: 4 }}>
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
              )}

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
                    'Mark recoverable client/project travel claims as Billable or Pending review'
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
                          ? 'Required: client to bill for this travel claim'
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
                  label="Notes"
                  value={narration}
                  onChange={(event) => setNarration(event.target.value)}
                  error={Boolean(errors.narration)}
                  helperText={errors.narration}
                />
              </Grid>
            </Grid>
          </Paper>

          <FormStepBadge
            step={2}
            title="Trip expenses & review"
            subtitle="Enter allowances or actual bills with receipts, then save."
          />

          {method === 'rate' ? (
            <Paper
              variant="outlined"
              component="section"
              aria-label="Fixed-rate allowance"
              sx={{ p: { xs: 2, sm: 3 } }}
            >
              <Stack spacing={2.5}>
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1.5}
                  sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
                >
                  <Box>
                    <Typography variant="h6" component="h2">
                      Fixed daily and kilometre allowance
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Allowance is calculated from the employee’s configured grade rates and
                      recorded with the claim.
                    </Typography>
                  </Box>
                  <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                    {selectedGrade && (
                      <Chip
                        size="small"
                        color="primary"
                        variant="outlined"
                        label={employeeGradeLabel(selectedGrade)}
                      />
                    )}
                    <Chip
                      size="small"
                      variant="outlined"
                      label={`Per-km rate: ${formatPaise(effectiveRates.perKmRatePaise)}/km`}
                    />
                    <Chip
                      size="small"
                      variant="outlined"
                      label={`Daily allowance: ${formatPaise(effectiveRates.dailyAllowancePaise)}/day`}
                    />
                  </Stack>
                </Stack>

                {errors.allowance && <Alert severity="error">{errors.allowance}</Alert>}

                <Grid container spacing={2.5}>
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <TextField
                      fullWidth
                      label="Distance travelled (km)"
                      value={distanceKmText}
                      onChange={(event) => {
                        setDistanceKmText(event.target.value);
                        setErrors((current) => ({
                          ...current,
                          distanceKmMilli: '',
                          allowance: '',
                        }));
                      }}
                      error={Boolean(errors.distanceKmMilli)}
                      helperText={
                        errors.distanceKmMilli ??
                        `Multiplied by ${formatPaise(effectiveRates.perKmRatePaise)}/km`
                      }
                      slotProps={{
                        htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                      }}
                    />
                  </Grid>

                  <Grid size={{ xs: 12, sm: 4 }}>
                    <TextField
                      fullWidth
                      label="Daily allowance days"
                      value={daysText}
                      onChange={(event) => {
                        setDaysManuallyEdited(true);
                        setDaysText(event.target.value);
                        setErrors((current) => ({
                          ...current,
                          daysMilli: '',
                          allowance: '',
                        }));
                      }}
                      error={Boolean(errors.daysMilli)}
                      helperText={
                        errors.daysMilli ??
                        `Multiplied by ${formatPaise(effectiveRates.dailyAllowancePaise)}/day`
                      }
                      slotProps={{
                        htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                      }}
                    />
                  </Grid>

                  <Grid size={{ xs: 12, sm: 4 }}>
                    <Autocomplete
                      options={expenseLedgers}
                      value={rateExpenseLedger}
                      onChange={(_, next) => setRateExpenseLedger(next)}
                      getOptionLabel={(ledger) => ledger.name}
                      isOptionEqualToValue={(a, b) => a.id === b.id}
                      renderInput={(params) => (
                        <TextField
                          {...params}
                          label="Expense ledger"
                          helperText="Optional: pre-selects the travel expense ledger for posting."
                        />
                      )}
                    />
                  </Grid>
                </Grid>

                <Divider />

                <Stack spacing={1}>
                  <Stack
                    direction="row"
                    spacing={2}
                    sx={{ justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <Typography color="text.secondary">
                      Kilometre allowance ({formatMilliQuantity(safeDistanceMilli)} km ×{' '}
                      {formatPaise(effectiveRates.perKmRatePaise)}/km)
                    </Typography>
                    <Typography
                      sx={{ fontWeight: 500, flexShrink: 0 }}
                      aria-label="Kilometre allowance"
                    >
                      {formatPaise(rateCalc.kmAllowancePaise)}
                    </Typography>
                  </Stack>
                  <Stack
                    direction="row"
                    spacing={2}
                    sx={{ justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <Typography color="text.secondary">
                      Daily allowance ({formatMilliQuantity(safeDaysMilli)}{' '}
                      {safeDaysMilli === 1_000 ? 'day' : 'days'} ×{' '}
                      {formatPaise(effectiveRates.dailyAllowancePaise)}/day)
                    </Typography>
                    <Typography
                      sx={{ fontWeight: 500, flexShrink: 0 }}
                      aria-label="Daily allowance"
                    >
                      {formatPaise(rateCalc.dailyAllowanceTotalPaise)}
                    </Typography>
                  </Stack>
                </Stack>
              </Stack>
            </Paper>
          ) : (
            <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
              <Stack spacing={2.5}>
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1.5}
                  sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
                >
                  <Box>
                    <Typography variant="h6" component="h2">
                      Expense lines
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Enter actual bills for taxi, fuel, accommodation, meals, and other travel
                      expenses.
                    </Typography>
                  </Box>
                  <Button
                    type="button"
                    variant="outlined"
                    startIcon={<AddIcon />}
                    disabled={saving || isOfflineReadOnly}
                    onClick={addLine}
                  >
                    Add expense line
                  </Button>
                </Stack>

                {errors.lines && <Alert severity="error">{errors.lines}</Alert>}

                <Stack spacing={2}>
                  {lines.map((line, index) => {
                    const missing = isLineMissingReceipt(
                      {
                        receiptAttachmentId: line.receiptAttachmentId,
                        hasPendingReceipt: Boolean(line.pendingFile),
                      },
                      'actual',
                    );
                    const currentFileName = line.pendingFile?.name ?? line.receiptFileName;
                    const receiptError = errors[`lines.${index}.receipt`];

                    return (
                      <Paper
                        key={line.key}
                        variant="outlined"
                        component="section"
                        aria-label={`Expense line ${index + 1}`}
                        sx={{ p: 2 }}
                      >
                        <Stack spacing={2}>
                          <Grid container spacing={2} sx={{ alignItems: 'flex-start' }}>
                            <Grid size={{ xs: 12, sm: 6, md: 2.5 }}>
                              <DatePicker
                                label="Expense date"
                                format="DD/MM/YYYY"
                                value={line.expenseDate}
                                onChange={(next) => updateLine(index, { expenseDate: next })}
                                slotProps={{
                                  textField: {
                                    fullWidth: true,
                                    size: 'small',
                                    required: true,
                                    error: Boolean(errors[`lines.${index}.expenseDate`]),
                                    helperText: errors[`lines.${index}.expenseDate`],
                                  },
                                }}
                              />
                            </Grid>

                            <Grid size={{ xs: 12, sm: 6, md: 2.5 }}>
                              <TextField
                                select
                                fullWidth
                                size="small"
                                label="Expense type"
                                value={line.lineType}
                                onChange={(event) =>
                                  updateLine(index, {
                                    lineType: event.target.value as ActualExpenseLineType,
                                  })
                                }
                                error={Boolean(errors[`lines.${index}.lineType`])}
                                helperText={errors[`lines.${index}.lineType`]}
                              >
                                {ACTUAL_EXPENSE_LINE_TYPES.map((option) => (
                                  <MenuItem key={option.value} value={option.value}>
                                    {option.label}
                                  </MenuItem>
                                ))}
                              </TextField>
                            </Grid>

                            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                              <TextField
                                fullWidth
                                size="small"
                                label="Description"
                                required
                                value={line.description}
                                onChange={(event) =>
                                  updateLine(index, { description: event.target.value })
                                }
                                error={Boolean(errors[`lines.${index}.description`])}
                                helperText={errors[`lines.${index}.description`]}
                              />
                            </Grid>

                            <Grid size={{ xs: 12, sm: 6, md: 2 }}>
                              <TextField
                                fullWidth
                                size="small"
                                label="Amount (₹)"
                                required
                                inputProps={{ inputMode: 'decimal' }}
                                value={line.amount}
                                onChange={(event) =>
                                  updateLine(index, { amount: event.target.value })
                                }
                                error={Boolean(errors[`lines.${index}.amountPaise`])}
                                helperText={errors[`lines.${index}.amountPaise`]}
                                sx={{ '& input': { textAlign: 'right' } }}
                              />
                            </Grid>

                            <Grid size={{ xs: 10, sm: 11, md: 1.5 }}>
                              <Autocomplete
                                options={expenseLedgers}
                                value={line.ledger}
                                onChange={(_, next) => updateLine(index, { ledger: next })}
                                getOptionLabel={(ledger) => ledger.name}
                                isOptionEqualToValue={(a, b) => a.id === b.id}
                                renderInput={(params) => (
                                  <TextField
                                    {...params}
                                    size="small"
                                    label="Expense ledger"
                                    error={Boolean(errors[`lines.${index}.ledgerId`])}
                                    helperText={errors[`lines.${index}.ledgerId`]}
                                  />
                                )}
                              />
                            </Grid>

                            <Grid
                              size={{ xs: 2, sm: 1, md: 0.5 }}
                              sx={{ display: 'flex', justifyContent: 'flex-end' }}
                            >
                              <IconButton
                                aria-label={`Remove line ${index + 1}`}
                                disabled={lines.length <= 1 || saving}
                                onClick={() => removeLine(index)}
                              >
                                <DeleteOutlineIcon fontSize="small" />
                              </IconButton>
                            </Grid>
                          </Grid>

                          <Stack
                            direction="row"
                            spacing={1.5}
                            useFlexGap
                            sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                          >
                            <Button
                              component="label"
                              variant="outlined"
                              size="small"
                              startIcon={<AttachFileIcon />}
                              disabled={saving || isOfflineReadOnly}
                            >
                              {missing ? 'Attach receipt' : 'Replace receipt'}
                              <input
                                hidden
                                type="file"
                                aria-label={`Receipt file for line ${index + 1}`}
                                disabled={saving || isOfflineReadOnly}
                                accept={`${RECEIPT_ACCEPT},${DOCUMENT_EXTENSIONS.map((ext) => `.${ext}`).join(',')}`}
                                onChange={(event) => {
                                  const file = event.target.files?.[0] ?? null;
                                  event.target.value = '';
                                  if (!file) return;
                                  updateLine(index, { pendingFile: file });
                                  setErrors((current) => ({
                                    ...current,
                                    [`lines.${index}.receipt`]: '',
                                  }));
                                }}
                              />
                            </Button>

                            <Button
                              type="button"
                              variant="outlined"
                              size="small"
                              startIcon={<PhotoCameraIcon />}
                              aria-label={`Capture receipt photo for line ${index + 1}`}
                              disabled={saving || isOfflineReadOnly}
                              onClick={() => setCapturingLineIndex(index)}
                            >
                              Capture photo
                            </Button>

                            {missing ? (
                              <Chip size="small" color="warning" label="Missing receipt" />
                            ) : (
                              <>
                                <Chip
                                  size="small"
                                  color="success"
                                  variant="outlined"
                                  label="Receipt attached"
                                />
                                {currentFileName && (
                                  <Stack
                                    direction="row"
                                    spacing={0.5}
                                    sx={{ alignItems: 'center', minWidth: 0 }}
                                  >
                                    <Typography
                                      variant="body2"
                                      color="text.secondary"
                                      sx={{ overflowWrap: 'anywhere' }}
                                    >
                                      {currentFileName}
                                    </Typography>
                                    {isPreviewableDocument({
                                      fileName: currentFileName,
                                      contentType:
                                        line.pendingFile?.type ?? line.receiptContentType ?? '',
                                    }) && (
                                      <IconButton
                                        size="small"
                                        aria-label={`View ${currentFileName}`}
                                        disabled={previewBusyIndex !== null}
                                        onClick={() => void viewLineReceipt(index)}
                                      >
                                        <VisibilityIcon fontSize="small" />
                                      </IconButton>
                                    )}
                                  </Stack>
                                )}
                                <Button
                                  type="button"
                                  size="small"
                                  color="inherit"
                                  disabled={saving || isOfflineReadOnly}
                                  onClick={() =>
                                    updateLine(index, {
                                      pendingFile: null,
                                      receiptAttachmentId: null,
                                      receiptFileName: null,
                                      receiptContentType: null,
                                    })
                                  }
                                >
                                  Clear receipt
                                </Button>
                              </>
                            )}

                            {receiptError && (
                              <Typography variant="caption" color="error">
                                {receiptError}
                              </Typography>
                            )}
                          </Stack>
                        </Stack>
                      </Paper>
                    );
                  })}
                </Stack>
              </Stack>
            </Paper>
          )}

          {method === 'actual' && livePolicy.flags.length > 0 && (
            <PolicyFlagsAlert flags={livePolicy.flags} />
          )}

          {method === 'actual' && actualTotals.missingReceiptCount > 0 && (
            <Alert severity="warning" aria-label="Missing receipt warning">
              Missing receipt on {actualTotals.missingReceiptCount} expense{' '}
              {actualTotals.missingReceiptCount === 1 ? 'line' : 'lines'} (line{' '}
              {actualTotals.missingReceiptLineNos.join(', ')}). Missing receipts are flagged for
              review.
            </Alert>
          )}

          <Paper
            variant="outlined"
            sx={{ p: 2.5, alignSelf: { xs: 'stretch', sm: 'flex-end' }, minWidth: { sm: 320 } }}
          >
            <Stack spacing={1}>
              <Stack
                direction="row"
                sx={{ justifyContent: 'space-between', alignItems: 'center' }}
                spacing={4}
              >
                <Typography color="text.secondary">Receipts</Typography>
                <Chip
                  size="small"
                  color={effectiveMissingReceiptCount > 0 ? 'warning' : 'success'}
                  variant={effectiveMissingReceiptCount > 0 ? 'filled' : 'outlined'}
                  label={missingReceiptSummaryLabel(effectiveMissingReceiptCount, method)}
                />
              </Stack>
              <Stack direction="row" sx={{ justifyContent: 'space-between' }} spacing={4}>
                <Typography sx={{ fontWeight: 600 }}>Claim total</Typography>
                <Typography sx={{ fontWeight: 600 }} aria-label="Claim total">
                  {formatPaise(effectiveTotalPaise)}
                </Typography>
              </Stack>
            </Stack>
          </Paper>

          {effectiveTotalPaise > 0 && (
            <PlainMoneySummary hint="Once saved, this claim can be confirmed into accounts, adjusted against an advance, or paid as a reimbursement.">
              Claim total for <strong>{employee?.name || 'this employee'}</strong>:{' '}
              <strong>{formatPaise(effectiveTotalPaise)}</strong> (
              {method === 'rate'
                ? 'fixed daily / km allowance'
                : `${lines.length} actual expense line(s)`}
              ).
            </PlainMoneySummary>
          )}

          {canPost && (
            <Paper variant="outlined" sx={{ p: 2.5 }}>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={2}
                sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}
              >
                <Box>
                  <Typography variant="subtitle2">Post immediately (optional)</Typography>
                  <Typography variant="caption" color="text.secondary">
                    Choose the payable, cash, or bank account for &ldquo;Save &amp; post&rdquo;.
                  </Typography>
                </Box>
                <Autocomplete
                  options={settlementLedgers}
                  value={settlementLedger}
                  onChange={(_e, next) => {
                    setSettlementLedger(next);
                    setErrors((current) => ({ ...current, settlementLedger: '' }));
                  }}
                  getOptionLabel={(opt) => opt.name}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ minWidth: { sm: 280 } }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      size="small"
                      label="Book / pay via account"
                      error={Boolean(errors.settlementLedger)}
                      helperText={errors.settlementLedger}
                    />
                  )}
                />
              </Stack>
            </Paper>
          )}

          <StickyActionBar
            summary={
              <Typography variant="subtitle2" color="text.secondary">
                Claim total: <strong>{formatPaise(effectiveTotalPaise)}</strong>
              </Typography>
            }
            actions={
              <>
                <Button
                  type="button"
                  onClick={() =>
                    navigate(
                      draft ? `/c/${company.id}/claims/${draft.id}` : `/c/${company.id}/claims`,
                    )
                  }
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant={canPost ? 'outlined' : 'contained'}
                  disabled={saving || isOfflineReadOnly}
                >
                  {draft ? 'Save changes' : 'Save claim'}
                </Button>
                {canPost && (
                  <Button
                    type="button"
                    variant="contained"
                    disabled={saving || isOfflineReadOnly || !settlementLedger}
                    onClick={() => void save(true)}
                  >
                    Save &amp; post
                  </Button>
                )}
              </>
            }
          />
        </Stack>
      </Box>

      <CameraCaptureDialog
        open={capturingLineIndex !== null}
        title={
          capturingLineIndex !== null
            ? `Capture receipt photo for line ${capturingLineIndex + 1}`
            : 'Capture receipt photo'
        }
        onClose={() => setCapturingLineIndex(null)}
        onCapture={(capturedFile) => {
          if (capturingLineIndex === null) return;
          updateLine(capturingLineIndex, { pendingFile: capturedFile });
          setErrors((current) => ({
            ...current,
            [`lines.${capturingLineIndex}.receipt`]: '',
          }));
        }}
      />

      <DocumentPreviewDialog target={preview} onClose={() => setPreview(null)} />
    </Container>
  );
}
