import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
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
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import RefreshIcon from '@mui/icons-material/Refresh';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  calculateProjectPeriodBilling,
  closingBalanceKind,
  closingBalanceLabel,
  dueDateFor,
  formatBillingMarkupRate,
  formatIsoDate,
  formatPaise,
  formatPeriodProfitLabel,
  formatQuantityCompact,
  // GST_RATES,
  isInterState,
  parseBillingMarkupRate,
  PAYMENT_MODES,
  paymentModeLabel,
  rupeesToPaise,
  todayInIndia,
  validateProjectPeriodBilling,
  type IsoDate,
  type Invoice,
  type Ledger,
  type Party,
  type PaymentMode,
  type ProjectDetail,
  type ProjectPeriodBillingInput,
  type ProjectPeriodPreviewResponse,
  type ProjectPeriodProfitMode,
  type ProjectPeriodTotalProfitType,
} from '@ledgerworks/domain';
import {
  ApiError,
  createProjectPeriodInvoice,
  createReceipt,
  ensureDefaultLedgers,
  getProjectPeriodBillingPreview,
} from '../../api';
import { findBankOrCashLedger, findReceivableLedger } from '../../components/defaultLedgers';

export interface ProjectPeriodBillDialogProps {
  open: boolean;
  companyId: string;
  companyStateCode: string;
  project: ProjectDetail;
  customers: Party[];
  incomeLedgers: Ledger[];
  assetLedgers: Ledger[];
  canRecordPayment: boolean;
  onClose: () => void;
  onCreated: (invoice: Invoice) => void;
}

const DEFAULT_TERMS_DAYS = 15;
const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const paiseToInput = (paise: number) =>
  paise > 0 ? (paise / 100).toFixed(2).replace(/\.00$/, '') : '';

const isoOf = (value: Dayjs | null): IsoDate | '' =>
  value?.isValid() ? (value.format('YYYY-MM-DD') as IsoDate) : '';

function defaultRange(): { from: Dayjs; to: Dayjs } {
  const today = todayInIndia();
  const [y, m] = today.split('-');
  return {
    from: dayjs(`${y}-${m}-01`),
    to: dayjs(today),
  };
}

export function ProjectPeriodBillDialog({
  open,
  companyId,
  companyStateCode,
  project,
  customers,
  incomeLedgers,
  assetLedgers,
  canRecordPayment,
  onClose,
  onCreated,
}: ProjectPeriodBillDialogProps) {
  const client = useMemo(
    () => customers.find((c) => c.id === project.clientId) ?? null,
    [customers, project.clientId],
  );

  const initialDates = useMemo(() => defaultRange(), []);
  const [periodFrom, setPeriodFrom] = useState<Dayjs | null>(initialDates.from);
  const [periodTo, setPeriodTo] = useState<Dayjs | null>(initialDates.to);
  const [includePrior, setIncludePrior] = useState(true);

  const [preview, setPreview] = useState<ProjectPeriodPreviewResponse | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [profitMode, setProfitMode] = useState<ProjectPeriodProfitMode>('total');
  const [totalProfitType, setTotalProfitType] = useState<ProjectPeriodTotalProfitType>('percent');
  const [totalProfitText, setTotalProfitText] = useState('0');
  const [totalProfitAmountText, setTotalProfitAmountText] = useState('');
  const [bulkProfitText, setBulkProfitText] = useState('10');

  const [includedById, setIncludedById] = useState<Record<string, boolean>>({});
  const [profitTextById, setProfitTextById] = useState<Record<string, string>>({});
  const [deferNoteById, setDeferNoteById] = useState<Record<string, string>>({});

  const [selectedPayments, setSelectedPayments] = useState<Record<string, boolean>>({});
  const [paymentAmountById, setPaymentAmountById] = useState<Record<string, string>>({});

  const [incomeLedger, setIncomeLedger] = useState<Ledger | null>(
    () => incomeLedgers.find((l) => /contract|bill|work/i.test(l.name)) ?? incomeLedgers[0] ?? null,
  );
  const [invoiceDate, setInvoiceDate] = useState<Dayjs | null>(() => dayjs(todayInIndia()));
  const [dueDate, setDueDate] = useState<Dayjs | null>(() =>
    dayjs(dueDateFor(todayInIndia(), client?.paymentTermsDays ?? DEFAULT_TERMS_DAYS)),
  );
  const [dueEdited, setDueEdited] = useState(false);
  const placeOfSupply = client?.stateCode || companyStateCode || '';
  const taxRate = 0;
  const [narration, setNarration] = useState('');

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [fetchedAssets, setFetchedAssets] = useState<Ledger[] | null>(null);
  const localAssets = fetchedAssets ?? assetLedgers;
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);

  const applyPreviewData = useCallback(
    (data: ProjectPeriodPreviewResponse, autoSelectReceiptId?: string) => {
      setPreview(data);
      const defaultRateStr =
        data.defaultProfitRateBp > 0 ? String(data.defaultProfitRateBp / 100) : '0';
      setTotalProfitText((curr) =>
        curr === '0' && data.defaultProfitRateBp > 0 ? defaultRateStr : curr,
      );
      setIncludedById((prev) => {
        const next: Record<string, boolean> = {};
        for (const item of data.items) {
          next[item.id] = prev[item.id] !== undefined ? prev[item.id]! : true;
        }
        return next;
      });
      setProfitTextById((prev) => {
        const next: Record<string, string> = {};
        for (const item of data.items) {
          next[item.id] = prev[item.id] !== undefined ? prev[item.id]! : defaultRateStr;
        }
        return next;
      });
      setSelectedPayments((prev) => {
        const next: Record<string, boolean> = {};
        for (const pay of data.clientPayments) {
          if (autoSelectReceiptId && pay.receiptId === autoSelectReceiptId) {
            next[pay.receiptId] = true;
          } else {
            next[pay.receiptId] =
              prev[pay.receiptId] !== undefined ? prev[pay.receiptId]! : pay.inPeriod;
          }
        }
        return next;
      });
      setPaymentAmountById((prev) => {
        const next: Record<string, string> = {};
        for (const pay of data.clientPayments) {
          next[pay.receiptId] =
            prev[pay.receiptId] !== undefined
              ? prev[pay.receiptId]!
              : paiseToInput(pay.availablePaise);
        }
        return next;
      });
    },
    [],
  );

  const fetchPreview = useCallback(
    async (fromIso: string, toIso: string, prior: boolean, autoSelectReceiptId?: string) => {
      if (!fromIso || !toIso || toIso < fromIso) return;
      setLoadingPreview(true);
      setLoadError(null);
      try {
        const data = await getProjectPeriodBillingPreview(companyId, project.id, {
          periodFrom: fromIso,
          periodTo: toIso,
          includePrior: prior,
        });
        applyPreviewData(data, autoSelectReceiptId);
      } catch (caught) {
        setLoadError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
      } finally {
        setLoadingPreview(false);
      }
    },
    [companyId, project.id, applyPreviewData],
  );

  useEffect(() => {
    if (!open) return;
    const fromIso = initialDates.from.format('YYYY-MM-DD');
    const toIso = initialDates.to.format('YYYY-MM-DD');
    let active = true;
    void getProjectPeriodBillingPreview(companyId, project.id, {
      periodFrom: fromIso,
      periodTo: toIso,
      includePrior: true,
    })
      .then((data) => {
        if (!active) return;
        applyPreviewData(data);
        setLoadError(null);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setLoadError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
      });
    return () => {
      active = false;
    };
  }, [open, companyId, project.id, initialDates, applyPreviewData]);

  function applyPreset(preset: 'this_month' | 'last_month' | 'last_15') {
    const today = dayjs(todayInIndia());
    let nextFrom: Dayjs;
    let nextTo: Dayjs;
    if (preset === 'this_month') {
      nextFrom = today.startOf('month');
      nextTo = today;
    } else if (preset === 'last_month') {
      const prev = today.subtract(1, 'month');
      nextFrom = prev.startOf('month');
      nextTo = prev.endOf('month');
    } else {
      nextFrom = today.subtract(14, 'day');
      nextTo = today;
    }
    setPeriodFrom(nextFrom);
    setPeriodTo(nextTo);
    void fetchPreview(nextFrom.format('YYYY-MM-DD'), nextTo.format('YYYY-MM-DD'), includePrior);
  }

  function applyBulkProfit() {
    const rateBp = parseBillingMarkupRate(bulkProfitText);
    if (!Number.isSafeInteger(rateBp) || rateBp < 0) return;
    const next: Record<string, string> = {};
    for (const item of preview?.items ?? []) {
      next[item.id] = bulkProfitText.trim() || '0';
    }
    setProfitTextById(next);
  }

  const totalProfitRateBp = useMemo(() => {
    const parsed = parseBillingMarkupRate(totalProfitText);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
  }, [totalProfitText]);

  const totalProfitAmountPaise = useMemo(() => {
    if (profitMode !== 'total' || totalProfitType !== 'fixed') return 0;
    return rupeesToPaise(totalProfitAmountText);
  }, [profitMode, totalProfitType, totalProfitAmountText]);

  const billingInput = useMemo<ProjectPeriodBillingInput>(() => {
    const items = (preview?.items ?? []).map((item) => {
      const isBilled = includedById[item.id] !== false;
      const rawRate = parseBillingMarkupRate(profitTextById[item.id] ?? '0');
      const profitRateBp = Number.isSafeInteger(rawRate) && rawRate >= 0 ? rawRate : 0;
      return {
        sourceType: item.sourceType,
        sourceId: item.sourceId,
        action: isBilled ? ('bill' as const) : ('defer' as const),
        ...(profitMode === 'per_entry' && isBilled ? { profitRateBp } : {}),
        ...(!isBilled && deferNoteById[item.id]?.trim()
          ? { deferralNote: deferNoteById[item.id]!.trim() }
          : {}),
      };
    });

    const payments = (preview?.clientPayments ?? [])
      .filter((p) => selectedPayments[p.receiptId])
      .map((p) => ({
        receiptId: p.receiptId,
        appliedPaise: rupeesToPaise(paymentAmountById[p.receiptId] ?? ''),
      }))
      .filter((p) => Number.isSafeInteger(p.appliedPaise) && p.appliedPaise > 0);

    return {
      periodFrom: (isoOf(periodFrom) || todayInIndia()) as IsoDate,
      periodTo: (isoOf(periodTo) || todayInIndia()) as IsoDate,
      includePrior,
      profitMode,
      totalProfitType: profitMode === 'total' ? totalProfitType : 'percent',
      totalProfitRateBp,
      totalProfitAmountPaise,
      items,
      payments,
      incomeLedgerId: incomeLedger?.id ?? '',
      invoiceDate: (isoOf(invoiceDate) || todayInIndia()) as IsoDate,
      dueDate: (isoOf(dueDate) || todayInIndia()) as IsoDate,
      placeOfSupply,
      taxRate,
      narration: narration.trim(),
    };
  }, [
    preview,
    includedById,
    profitTextById,
    deferNoteById,
    profitMode,
    totalProfitType,
    totalProfitRateBp,
    totalProfitAmountPaise,
    selectedPayments,
    paymentAmountById,
    periodFrom,
    periodTo,
    includePrior,
    incomeLedger,
    invoiceDate,
    dueDate,
    placeOfSupply,
    taxRate,
    narration,
  ]);

  const openingBalancePaise = preview?.openingBalancePaise ?? 0;
  const interState = isInterState(companyStateCode, placeOfSupply);
  const calculation = useMemo(
    () =>
      calculateProjectPeriodBilling(
        preview?.items ?? [],
        preview?.clientPayments ?? [],
        billingInput,
        interState,
        openingBalancePaise,
      ),
    [preview, billingInput, interState, openingBalancePaise],
  );

  const calcById = useMemo(() => {
    const map = new Map<
      string,
      {
        action: 'bill' | 'defer';
        profitRateBp: number;
        profitPaise: number;
        billedAmountPaise: number;
      }
    >();
    for (const item of calculation.billedItems) {
      map.set(item.candidate.id, item);
    }
    for (const item of calculation.deferredItems) {
      map.set(item.candidate.id, item);
    }
    return map;
  }, [calculation]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;

    const validationPayload: ProjectPeriodBillingInput = {
      ...billingInput,
      incomeLedgerId: billingInput.incomeLedgerId || (incomeLedgers.length === 0 ? 'auto' : ''),
    };
    const validation = validateProjectPeriodBilling(
      preview?.items ?? [],
      preview?.clientPayments ?? [],
      validationPayload,
      { clientId: project.clientId, projectId: project.id },
      interState,
      openingBalancePaise,
    );
    if (Object.keys(validation.fieldErrors).length > 0 || !validation.invoiceInput) {
      setErrors(validation.fieldErrors);
      setSubmitError(
        Object.values(validation.fieldErrors)[0] ?? 'Check the period bill details and try again.',
      );
      return;
    }

    setErrors({});
    setSubmitError(null);
    setSaving(true);
    try {
      const created = await createProjectPeriodInvoice(companyId, project.id, billingInput);
      onCreated(created);
    } catch (caught) {
      if (caught instanceof ApiError) {
        setErrors(caught.fieldErrors);
        setSubmitError(caught.message);
      } else {
        setSubmitError(caught instanceof Error ? caught.message : UNREACHABLE_MESSAGE);
      }
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={() => !saving && onClose()}
      maxWidth="xl"
      fullWidth
      aria-labelledby="period-bill-dialog-title"
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle id="period-bill-dialog-title">
          <Stack spacing={0.25}>
            <span>Generate project period bill — {project.name}</span>
            <Typography variant="caption" color="text.secondary">
              {preview?.nextBillNo ? `Bill No. ${preview.nextBillNo}` : 'Next Bill'} · Place:{' '}
              {preview?.projectLocation || project.location || '—'}
            </Typography>
          </Stack>
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={3}>
            {loadError && <Alert severity="error">{loadError}</Alert>}
            {submitError && <Alert severity="error">{submitError}</Alert>}

            {/* 1. Period & Invoice Settings */}
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack spacing={2}>
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1.5}
                  sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
                >
                  <Typography variant="subtitle1" fontWeight={600}>
                    1. Billing period &amp; invoice details
                  </Typography>
                  <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() => applyPreset('this_month')}
                    >
                      This month
                    </Button>
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() => applyPreset('last_month')}
                    >
                      Last month
                    </Button>
                    <Button size="small" variant="outlined" onClick={() => applyPreset('last_15')}>
                      Last 15 days
                    </Button>
                    <Button
                      size="small"
                      variant="text"
                      startIcon={<RefreshIcon />}
                      disabled={loadingPreview}
                      onClick={() => {
                        const f = isoOf(periodFrom);
                        const t = isoOf(periodTo);
                        if (f && t) void fetchPreview(f, t, includePrior);
                      }}
                    >
                      Refresh
                    </Button>
                  </Stack>
                </Stack>

                <Grid container spacing={2} sx={{ alignItems: 'center' }}>
                  <Grid size={{ xs: 12, sm: 3 }}>
                    <DatePicker
                      label="Period from"
                      value={periodFrom}
                      onChange={(next) => {
                        setPeriodFrom(next);
                        const f = isoOf(next);
                        const t = isoOf(periodTo);
                        if (f && t && t >= f) void fetchPreview(f, t, includePrior);
                      }}
                      format="DD/MM/YYYY"
                      slotProps={{
                        textField: {
                          size: 'small',
                          fullWidth: true,
                          error: Boolean(errors.periodFrom),
                          helperText: errors.periodFrom,
                        },
                      }}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 3 }}>
                    <DatePicker
                      label="Period to"
                      value={periodTo}
                      onChange={(next) => {
                        setPeriodTo(next);
                        const f = isoOf(periodFrom);
                        const t = isoOf(next);
                        if (f && t && t >= f) void fetchPreview(f, t, includePrior);
                      }}
                      format="DD/MM/YYYY"
                      slotProps={{
                        textField: {
                          size: 'small',
                          fullWidth: true,
                          error: Boolean(errors.periodTo),
                          helperText: errors.periodTo,
                        },
                      }}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked={includePrior}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setIncludePrior(next);
                            const f = isoOf(periodFrom);
                            const t = isoOf(periodTo);
                            if (f && t && t >= f) void fetchPreview(f, t, next);
                          }}
                        />
                      }
                      label="Include prior unbilled entries carried forward from earlier periods"
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <Autocomplete
                      size="small"
                      options={incomeLedgers}
                      value={incomeLedger}
                      onChange={(_, val) => setIncomeLedger(val)}
                      getOptionLabel={(l) => l.name}
                      isOptionEqualToValue={(a, b) => a.id === b.id}
                      renderInput={(params) => (
                        <TextField
                          {...params}
                          label="Income ledger"
                          error={Boolean(errors.incomeLedgerId)}
                          helperText={
                            errors.incomeLedgerId ??
                            (incomeLedgers.length === 0
                              ? 'Default "Contract Billing" will be created automatically'
                              : undefined)
                          }
                        />
                      )}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 3 }}>
                    <DatePicker
                      label="Invoice date"
                      value={invoiceDate}
                      onChange={(val) => {
                        setInvoiceDate(val);
                        if (!dueEdited && val?.isValid()) {
                          const iso = val.format('YYYY-MM-DD') as IsoDate;
                          setDueDate(
                            dayjs(dueDateFor(iso, client?.paymentTermsDays ?? DEFAULT_TERMS_DAYS)),
                          );
                        }
                      }}
                      format="DD/MM/YYYY"
                      slotProps={{
                        textField: {
                          size: 'small',
                          fullWidth: true,
                          error: Boolean(errors.invoiceDate),
                          helperText: errors.invoiceDate,
                        },
                      }}
                    />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 3 }}>
                    <DatePicker
                      label="Due date"
                      value={dueDate}
                      onChange={(val) => {
                        setDueEdited(true);
                        setDueDate(val);
                      }}
                      format="DD/MM/YYYY"
                      slotProps={{
                        textField: {
                          size: 'small',
                          fullWidth: true,
                          error: Boolean(errors.dueDate),
                          helperText: errors.dueDate,
                        },
                      }}
                    />
                  </Grid>
                  {/* GST rate field hidden — tax features disabled */}
                  <Grid size={{ xs: 12 }}>
                    <TextField
                      size="small"
                      label="Narration / Bill note"
                      value={narration}
                      onChange={(e) => setNarration(e.target.value)}
                      placeholder="Optional period billing description"
                      fullWidth
                    />
                  </Grid>
                </Grid>
              </Stack>
            </Paper>

            {/* 2. Profit Configuration */}
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack
                direction={{ xs: 'column', md: 'row' }}
                spacing={2}
                sx={{ justifyContent: 'space-between', alignItems: { md: 'center' } }}
              >
                <Box>
                  <Typography variant="subtitle1" fontWeight={600}>
                    2. Profit (% or round-off — editable before generating bill)
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Calculated solely on this month&apos;s billed entries (never on the opening
                    balance). Live profit:{' '}
                    <strong>
                      {formatPaise(calculation.totalProfitPaise)} (
                      {formatBillingMarkupRate(calculation.effectiveProfitRateBp)} of{' '}
                      {formatPaise(calculation.baseBilledPaise)})
                    </strong>
                  </Typography>
                </Box>
                <Stack
                  direction="row"
                  spacing={1.5}
                  useFlexGap
                  sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                >
                  <ToggleButtonGroup
                    size="small"
                    exclusive
                    value={
                      profitMode === 'per_entry'
                        ? 'per_entry'
                        : totalProfitType === 'fixed'
                          ? 'total_fixed'
                          : 'total_percent'
                    }
                    aria-label="Profit mode"
                    onChange={(_e, next: 'total_percent' | 'total_fixed' | 'per_entry' | null) => {
                      if (!next) return;
                      if (next === 'per_entry') {
                        setProfitMode('per_entry');
                      } else if (next === 'total_fixed') {
                        if (
                          totalProfitAmountText.trim() === '' &&
                          calculation.totalProfitPaise > 0
                        ) {
                          setTotalProfitAmountText(paiseToInput(calculation.totalProfitPaise));
                        }
                        setProfitMode('total');
                        setTotalProfitType('fixed');
                      } else {
                        setProfitMode('total');
                        setTotalProfitType('percent');
                      }
                    }}
                  >
                    <ToggleButton value="total_percent">Total (%)</ToggleButton>
                    <ToggleButton value="total_fixed">Round-off (₹)</ToggleButton>
                    <ToggleButton value="per_entry">Per entry (%)</ToggleButton>
                  </ToggleButtonGroup>

                  {profitMode === 'total' && totalProfitType === 'fixed' ? (
                    <Stack
                      direction="row"
                      spacing={1}
                      useFlexGap
                      sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                    >
                      <TextField
                        size="small"
                        label="Profit amount (₹)"
                        value={totalProfitAmountText}
                        onChange={(e) => setTotalProfitAmountText(e.target.value)}
                        slotProps={{
                          htmlInput: {
                            inputMode: 'decimal',
                            style: { textAlign: 'right', width: 110 },
                          },
                        }}
                        error={Boolean(errors.totalProfitAmountPaise)}
                        helperText={errors.totalProfitAmountPaise}
                      />
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={calculation.baseBilledPaise <= 0}
                        onClick={() => {
                          const base = calculation.baseBilledPaise;
                          const roundedTotal = Math.max(
                            base,
                            Math.round((base + calculation.totalProfitPaise) / 50_000) * 50_000,
                          );
                          const nextProfit = roundedTotal - base;
                          setTotalProfitAmountText(nextProfit > 0 ? paiseToInput(nextProfit) : '0');
                        }}
                      >
                        Round to ₹500
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={calculation.baseBilledPaise <= 0}
                        onClick={() => {
                          const base = calculation.baseBilledPaise;
                          const roundedTotal = Math.max(
                            base,
                            Math.round((base + calculation.totalProfitPaise) / 100_000) * 100_000,
                          );
                          const nextProfit = roundedTotal - base;
                          setTotalProfitAmountText(nextProfit > 0 ? paiseToInput(nextProfit) : '0');
                        }}
                      >
                        Round to ₹1,000
                      </Button>
                    </Stack>
                  ) : profitMode === 'total' ? (
                    <Stack
                      direction="row"
                      spacing={1}
                      useFlexGap
                      sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                    >
                      <TextField
                        size="small"
                        label="Total profit (%)"
                        value={totalProfitText}
                        onChange={(e) => setTotalProfitText(e.target.value)}
                        slotProps={{
                          htmlInput: {
                            inputMode: 'decimal',
                            style: { textAlign: 'right', width: 90 },
                          },
                        }}
                        error={Boolean(errors.totalProfitRateBp)}
                        helperText={errors.totalProfitRateBp}
                      />
                      {['0', '5', '10', '12', '15'].map((pct) => (
                        <Chip
                          key={pct}
                          size="small"
                          label={`${pct}%`}
                          variant={totalProfitText.trim() === pct ? 'filled' : 'outlined'}
                          color={totalProfitText.trim() === pct ? 'primary' : 'default'}
                          onClick={() => setTotalProfitText(pct)}
                        />
                      ))}
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={calculation.baseBilledPaise <= 0}
                        onClick={() => {
                          const base = calculation.baseBilledPaise;
                          const roundedTotal = Math.max(
                            base,
                            Math.round((base + calculation.totalProfitPaise) / 100_000) * 100_000,
                          );
                          const nextProfit = roundedTotal - base;
                          setProfitMode('total');
                          setTotalProfitType('fixed');
                          setTotalProfitAmountText(nextProfit > 0 ? paiseToInput(nextProfit) : '0');
                        }}
                      >
                        Round off
                      </Button>
                    </Stack>
                  ) : (
                    <Stack
                      direction="row"
                      spacing={1}
                      useFlexGap
                      sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                    >
                      <TextField
                        size="small"
                        label="Apply % to all entries"
                        value={bulkProfitText}
                        onChange={(e) => setBulkProfitText(e.target.value)}
                        slotProps={{
                          htmlInput: {
                            inputMode: 'decimal',
                            style: { textAlign: 'right', width: 80 },
                          },
                        }}
                      />
                      <Button size="small" variant="outlined" onClick={applyBulkProfit}>
                        Apply all
                      </Button>
                      {['0', '5', '10'].map((pct) => (
                        <Chip
                          key={pct}
                          size="small"
                          label={`All ${pct}%`}
                          variant={bulkProfitText.trim() === pct ? 'filled' : 'outlined'}
                          color={bulkProfitText.trim() === pct ? 'primary' : 'default'}
                          onClick={() => {
                            setBulkProfitText(pct);
                            const next: Record<string, string> = {};
                            for (const item of preview?.items ?? []) {
                              next[item.id] = pct;
                            }
                            setProfitTextById(next);
                          }}
                        />
                      ))}
                    </Stack>
                  )}
                </Stack>
              </Stack>
            </Paper>

            {/* 3. Work, Materials & Project Entries */}
            <Paper variant="outlined">
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1}
                sx={{
                  px: 2,
                  py: 1.5,
                  justifyContent: 'space-between',
                  alignItems: { sm: 'center' },
                }}
              >
                <Box>
                  <Typography variant="subtitle1" fontWeight={600}>
                    3. Work, materials &amp; project entries
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Checked entries are billed now. Unchecked entries are not billed this period and
                    automatically move to the next period.
                  </Typography>
                </Box>
                <Stack direction="row" spacing={1}>
                  <Button
                    size="small"
                    variant="text"
                    onClick={() => {
                      const next: Record<string, boolean> = {};
                      for (const item of preview?.items ?? []) next[item.id] = true;
                      setIncludedById(next);
                    }}
                  >
                    Bill all
                  </Button>
                  <Button
                    size="small"
                    variant="text"
                    onClick={() => {
                      const next: Record<string, boolean> = {};
                      for (const item of preview?.items ?? []) next[item.id] = false;
                      setIncludedById(next);
                    }}
                  >
                    Move all to next
                  </Button>
                </Stack>
              </Stack>
              {errors.items && (
                <Alert severity="error" sx={{ mx: 2, mb: 1.5 }}>
                  {errors.items}
                </Alert>
              )}
              <TableContainer>
                <Table size="small" aria-label="Period bill entries">
                  <TableHead>
                    <TableRow>
                      <TableCell padding="checkbox">Bill</TableCell>
                      <TableCell>Date</TableCell>
                      <TableCell>Type &amp; document</TableCell>
                      <TableCell>Description / qty / site</TableCell>
                      <TableCell align="right">Base cost</TableCell>
                      {profitMode === 'per_entry' && <TableCell align="right">Profit %</TableCell>}
                      {profitMode === 'per_entry' && <TableCell align="right">Profit</TableCell>}
                      <TableCell align="right">Bill / Next period</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(preview?.items ?? []).length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={profitMode === 'per_entry' ? 8 : 6}>
                          <Typography variant="body2" color="text.secondary">
                            {loadingPreview
                              ? 'Loading unbilled entries...'
                              : 'No unbilled billable entries found up to the period end date.'}
                          </Typography>
                        </TableCell>
                      </TableRow>
                    ) : (
                      (preview?.items ?? []).map((item) => {
                        const isBilled = includedById[item.id] !== false;
                        const calc = calcById.get(item.id);
                        return (
                          <TableRow key={item.id}>
                            <TableCell padding="checkbox">
                              <Checkbox
                                checked={isBilled}
                                inputProps={{ 'aria-label': `Bill ${item.description}` }}
                                onChange={(e) =>
                                  setIncludedById((prev) => ({
                                    ...prev,
                                    [item.id]: e.target.checked,
                                  }))
                                }
                              />
                            </TableCell>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>
                              <Stack spacing={0.5}>
                                <span>{formatIsoDate(item.entryDate)}</span>
                                {item.carriedForward && (
                                  <Chip size="small" variant="outlined" label="Carried forward" />
                                )}
                              </Stack>
                            </TableCell>
                            <TableCell>
                              <Stack spacing={0.5}>
                                <Chip size="small" variant="outlined" label={item.categoryLabel} />
                                <Typography variant="caption" color="text.secondary">
                                  {item.documentNumber}
                                </Typography>
                              </Stack>
                            </TableCell>
                            <TableCell>
                              <Typography variant="body2">{item.description}</Typography>
                              <Typography variant="caption" color="text.secondary">
                                {item.quantityLabel} · {item.payeeOrSite}
                              </Typography>
                            </TableCell>
                            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              {formatPaise(item.baseAmountPaise)}
                            </TableCell>
                            {profitMode === 'per_entry' && (
                              <TableCell align="right">
                                {isBilled ? (
                                  <Stack
                                    direction="row"
                                    spacing={0.5}
                                    sx={{ justifyContent: 'flex-end', alignItems: 'center' }}
                                  >
                                    {['0', '5', '10'].map((pct) => (
                                      <Chip
                                        key={pct}
                                        size="small"
                                        label={`${pct}%`}
                                        variant={
                                          (profitTextById[item.id] ?? '0').trim() === pct
                                            ? 'filled'
                                            : 'outlined'
                                        }
                                        color={
                                          (profitTextById[item.id] ?? '0').trim() === pct
                                            ? 'primary'
                                            : 'default'
                                        }
                                        onClick={() =>
                                          setProfitTextById((prev) => ({
                                            ...prev,
                                            [item.id]: pct,
                                          }))
                                        }
                                      />
                                    ))}
                                    <TextField
                                      size="small"
                                      aria-label={`Profit % for ${item.description}`}
                                      value={profitTextById[item.id] ?? '0'}
                                      onChange={(e) =>
                                        setProfitTextById((prev) => ({
                                          ...prev,
                                          [item.id]: e.target.value,
                                        }))
                                      }
                                      slotProps={{
                                        htmlInput: {
                                          inputMode: 'decimal',
                                          style: { textAlign: 'right', width: 58 },
                                        },
                                      }}
                                    />
                                  </Stack>
                                ) : (
                                  '—'
                                )}
                              </TableCell>
                            )}
                            {profitMode === 'per_entry' && (
                              <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                {isBilled ? formatPaise(calc?.profitPaise ?? 0) : '—'}
                              </TableCell>
                            )}
                            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              {isBilled ? (
                                <Typography variant="body2" fontWeight={600}>
                                  {formatPaise(calc?.billedAmountPaise ?? item.baseAmountPaise)}
                                </Typography>
                              ) : (
                                <Stack spacing={0.5} sx={{ alignItems: 'flex-end' }}>
                                  <Chip
                                    size="small"
                                    color="warning"
                                    variant="outlined"
                                    label="Moved to next period"
                                  />
                                  <TextField
                                    size="small"
                                    placeholder="Reason (optional)"
                                    aria-label={`Deferral note for ${item.description}`}
                                    value={deferNoteById[item.id] ?? ''}
                                    onChange={(e) =>
                                      setDeferNoteById((prev) => ({
                                        ...prev,
                                        [item.id]: e.target.value,
                                      }))
                                    }
                                  />
                                </Stack>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </Paper>

            {/* 4. Interim Client Payments / Advances */}
            <Paper variant="outlined">
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1.5}
                sx={{
                  px: 2,
                  py: 1.5,
                  justifyContent: 'space-between',
                  alignItems: { sm: 'center' },
                }}
              >
                <Box>
                  <Typography variant="subtitle1" fontWeight={600}>
                    4. Client payments / advances received in between
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Include interim client payments so the bill shows Gross Total Bill, Less Client
                    Payments, and Net Balance Payable or Credit.
                  </Typography>
                </Box>
                {canRecordPayment && project.clientId && (
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<AddIcon />}
                    onClick={() => setPaymentDialogOpen(true)}
                  >
                    Record client payment
                  </Button>
                )}
              </Stack>
              {errors.payments && (
                <Alert severity="error" sx={{ mx: 2, mb: 1.5 }}>
                  {errors.payments}
                </Alert>
              )}
              <TableContainer>
                <Table size="small" aria-label="Available client payments">
                  <TableHead>
                    <TableRow>
                      <TableCell padding="checkbox">Include</TableCell>
                      <TableCell>Date</TableCell>
                      <TableCell>Voucher / Ref</TableCell>
                      <TableCell>Mode</TableCell>
                      <TableCell align="right">Available</TableCell>
                      <TableCell align="right">Apply amount (₹)</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(preview?.clientPayments ?? []).length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6}>
                          <Typography variant="body2" color="text.secondary">
                            No unallocated client payments found. Use &quot;Record client
                            payment&quot; if the client paid an advance during this period.
                          </Typography>
                        </TableCell>
                      </TableRow>
                    ) : (
                      (preview?.clientPayments ?? []).map((pay) => {
                        const checked = Boolean(selectedPayments[pay.receiptId]);
                        return (
                          <TableRow key={pay.receiptId}>
                            <TableCell padding="checkbox">
                              <Checkbox
                                checked={checked}
                                inputProps={{
                                  'aria-label': `Include payment ${pay.voucherNumber || pay.receiptDate}`,
                                }}
                                onChange={(e) =>
                                  setSelectedPayments((prev) => ({
                                    ...prev,
                                    [pay.receiptId]: e.target.checked,
                                  }))
                                }
                              />
                            </TableCell>
                            <TableCell>
                              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                                <span>{formatIsoDate(pay.receiptDate)}</span>
                                {pay.inPeriod && (
                                  <Chip
                                    size="small"
                                    color="info"
                                    variant="outlined"
                                    label="In period"
                                  />
                                )}
                              </Stack>
                            </TableCell>
                            <TableCell>
                              {pay.voucherNumber || '—'}
                              {pay.reference ? ` · ${pay.reference}` : ''}
                            </TableCell>
                            <TableCell>{paymentModeLabel(pay.mode as PaymentMode)}</TableCell>
                            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              {formatPaise(pay.availablePaise)}
                            </TableCell>
                            <TableCell align="right">
                              <TextField
                                size="small"
                                disabled={!checked}
                                aria-label={`Apply amount for ${pay.voucherNumber || pay.receiptDate}`}
                                value={paymentAmountById[pay.receiptId] ?? ''}
                                onChange={(e) =>
                                  setPaymentAmountById((prev) => ({
                                    ...prev,
                                    [pay.receiptId]: e.target.value,
                                  }))
                                }
                                slotProps={{
                                  htmlInput: {
                                    inputMode: 'decimal',
                                    style: { textAlign: 'right', width: 110 },
                                  },
                                }}
                              />
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </Paper>

            {/* 5. Chronological Running Statement & Monthly Summary */}
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack spacing={2}>
                <Typography variant="subtitle1" fontWeight={600}>
                  5. Period bill summary &amp; closing balance
                </Typography>
                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
                    <Typography variant="caption" color="text.secondary" component="p">
                      Total this month bill
                    </Typography>
                    <Typography
                      variant="h6"
                      fontWeight={700}
                      aria-label="Amount billed"
                      sx={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {formatPaise(calculation.baseBilledPaise)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      + Profit {formatPaise(calculation.totalProfitPaise)} (
                      {formatBillingMarkupRate(calculation.effectiveProfitRateBp)})
                    </Typography>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
                    <Typography variant="caption" color="text.secondary" component="p">
                      Opening balance (±)
                    </Typography>
                    <Typography
                      variant="h6"
                      fontWeight={700}
                      color={
                        calculation.openingBalancePaise < 0
                          ? 'success.main'
                          : calculation.openingBalancePaise > 0
                            ? 'text.primary'
                            : 'text.secondary'
                      }
                      aria-label="Opening balance"
                      sx={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {formatPaise(calculation.openingBalancePaise)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {preview?.previousInvoiceNumber
                        ? `From ${preview.previousInvoiceNumber}`
                        : 'First period bill'}
                    </Typography>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
                    <Typography variant="caption" color="text.secondary" component="p">
                      Total amount
                    </Typography>
                    <Typography
                      variant="h6"
                      fontWeight={700}
                      aria-label="Total amount with opening balance"
                      sx={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {formatPaise(calculation.totalAmountWithOpeningPaise)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      This month bill + Profit ± Opening
                    </Typography>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
                    <Typography variant="caption" color="text.secondary" component="p">
                      Less: Received amount
                    </Typography>
                    <Typography
                      variant="h6"
                      fontWeight={700}
                      aria-label="Client payments"
                      sx={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {formatPaise(calculation.clientPaymentsPaise)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {calculation.selectedPayments.length} interim{' '}
                      {calculation.selectedPayments.length === 1 ? 'receipt' : 'receipts'}
                    </Typography>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
                    <Typography variant="caption" color="text.secondary" component="p">
                      Closing / Next month opening (
                      {closingBalanceLabel(calculation.closingBalancePaise)})
                    </Typography>
                    <Typography
                      variant="h6"
                      fontWeight={700}
                      color={
                        closingBalanceKind(calculation.closingBalancePaise) === 'negative'
                          ? 'success.main'
                          : closingBalanceKind(calculation.closingBalancePaise) === 'positive'
                            ? 'primary.main'
                            : 'text.primary'
                      }
                      aria-label="Closing balance"
                      sx={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {formatPaise(calculation.closingBalancePaise)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Total amount − Received amount
                    </Typography>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
                    <Typography variant="caption" color="text.secondary" component="p">
                      Amount not billed (next period)
                    </Typography>
                    <Typography
                      variant="h6"
                      fontWeight={700}
                      color="warning.main"
                      aria-label="Amount not billed"
                      sx={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {formatPaise(calculation.amountNotBilledPaise)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {calculation.deferredItems.length}{' '}
                      {calculation.deferredItems.length === 1 ? 'entry' : 'entries'} moved to next
                      month
                    </Typography>
                  </Grid>
                </Grid>

                {calculation.chronologicalRows.length > 0 && (
                  <>
                    <Divider />
                    <TableContainer>
                      <Table size="small" aria-label="Chronological period statement">
                        <TableHead>
                          <TableRow>
                            <TableCell sx={{ width: 64 }}>Sl. No.</TableCell>
                            <TableCell>Date</TableCell>
                            <TableCell>Particulars</TableCell>
                            <TableCell>Qty / Unit</TableCell>
                            <TableCell>Reference</TableCell>
                            <TableCell align="right">This month bill (+)</TableCell>
                            <TableCell align="right">Received amount (-)</TableCell>
                            <TableCell align="right">Running balance</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {calculation.chronologicalRows.map((row) => (
                            <TableRow key={row.key}>
                              <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                {row.slNo !== null ? row.slNo : '—'}
                              </TableCell>
                              <TableCell>{formatIsoDate(row.date)}</TableCell>
                              <TableCell>{row.label}</TableCell>
                              <TableCell>{row.quantityLabel || ''}</TableCell>
                              <TableCell>{row.categoryOrRef}</TableCell>
                              <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                {row.debitPaise > 0 ? formatPaise(row.debitPaise) : '—'}
                              </TableCell>
                              <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                {row.creditPaise > 0 ? formatPaise(row.creditPaise) : '—'}
                              </TableCell>
                              <TableCell
                                align="right"
                                sx={{
                                  fontVariantNumeric: 'tabular-nums',
                                  fontWeight: 600,
                                  color:
                                    row.runningBalancePaise < 0 ? 'success.main' : 'text.primary',
                                }}
                              >
                                {formatPaise(row.runningBalancePaise)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                        <TableFooter>
                          <TableRow sx={{ bgcolor: 'action.hover' }}>
                            <TableCell colSpan={5} sx={{ fontWeight: 700, color: 'text.primary' }}>
                              TOTAL
                            </TableCell>
                            <TableCell
                              align="right"
                              sx={{
                                fontVariantNumeric: 'tabular-nums',
                                fontWeight: 700,
                                color: 'text.primary',
                              }}
                            >
                              {formatPaise(
                                Math.max(0, calculation.openingBalancePaise) +
                                  calculation.amountBilledPreTaxPaise +
                                  calculation.taxPaise,
                              )}
                            </TableCell>
                            <TableCell
                              align="right"
                              sx={{
                                fontVariantNumeric: 'tabular-nums',
                                fontWeight: 700,
                                color: 'text.primary',
                              }}
                            >
                              {formatPaise(
                                Math.max(0, -calculation.openingBalancePaise) +
                                  calculation.clientPaymentsPaise,
                              )}
                            </TableCell>
                            <TableCell
                              align="right"
                              sx={{
                                fontVariantNumeric: 'tabular-nums',
                                fontWeight: 700,
                                color: 'text.primary',
                              }}
                            >
                              {formatPaise(calculation.closingBalancePaise)}
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell colSpan={7} align="right">
                              Total this month bill
                            </TableCell>
                            <TableCell
                              align="right"
                              sx={{ fontVariantNumeric: 'tabular-nums', color: 'text.primary' }}
                            >
                              {formatPaise(calculation.baseBilledPaise)}
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell colSpan={7} align="right">
                              +{' '}
                              {formatPeriodProfitLabel(
                                profitMode,
                                calculation.totalProfitType,
                                calculation.effectiveProfitRateBp,
                              )}
                            </TableCell>
                            <TableCell
                              align="right"
                              sx={{ fontVariantNumeric: 'tabular-nums', color: 'text.primary' }}
                            >
                              {formatPaise(calculation.totalProfitPaise)}
                            </TableCell>
                          </TableRow>
                          {/* + GST row hidden — tax features disabled */}
                          <TableRow>
                            <TableCell colSpan={7} align="right">
                              ± Opening balance (prev closing)
                            </TableCell>
                            <TableCell
                              align="right"
                              sx={{ fontVariantNumeric: 'tabular-nums', color: 'text.primary' }}
                            >
                              {formatPaise(calculation.openingBalancePaise)}
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell
                              colSpan={7}
                              align="right"
                              sx={{ fontWeight: 700, color: 'text.primary' }}
                            >
                              = Total amount (Total this month bill + Profit ± Opening balance)
                            </TableCell>
                            <TableCell
                              align="right"
                              sx={{
                                fontVariantNumeric: 'tabular-nums',
                                fontWeight: 700,
                                color: 'text.primary',
                              }}
                            >
                              {formatPaise(calculation.totalAmountWithOpeningPaise)}
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell colSpan={7} align="right">
                              − Received amount
                            </TableCell>
                            <TableCell
                              align="right"
                              sx={{ fontVariantNumeric: 'tabular-nums', color: 'text.primary' }}
                            >
                              {calculation.clientPaymentsPaise > 0
                                ? `-${formatPaise(calculation.clientPaymentsPaise)}`
                                : formatPaise(0)}
                            </TableCell>
                          </TableRow>
                          <TableRow>
                            <TableCell
                              colSpan={7}
                              align="right"
                              sx={{ fontWeight: 700, color: 'text.primary' }}
                            >
                              = Closing balance / Next month opening balance (
                              {closingBalanceLabel(calculation.closingBalancePaise)})
                            </TableCell>
                            <TableCell
                              align="right"
                              sx={{
                                fontVariantNumeric: 'tabular-nums',
                                fontWeight: 700,
                                color:
                                  closingBalanceKind(calculation.closingBalancePaise) === 'negative'
                                    ? 'success.main'
                                    : closingBalanceKind(calculation.closingBalancePaise) ===
                                        'positive'
                                      ? 'primary.main'
                                      : 'text.primary',
                              }}
                            >
                              {formatPaise(calculation.closingBalancePaise)}
                            </TableCell>
                          </TableRow>
                        </TableFooter>
                      </Table>
                    </TableContainer>
                  </>
                )}
              </Stack>
            </Paper>

            {(preview?.unbilledAttendance?.length ?? 0) > 0 && (
              <Paper variant="outlined" sx={{ p: 2 }}>
                <Stack spacing={1.5}>
                  <Box>
                    <Typography variant="subtitle1" fontWeight={600}>
                      Unbilled site work / attendance log (during period)
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Informational site work attendance recorded in this period that has not yet
                      been billed through contractor labour bills.
                    </Typography>
                  </Box>
                  <TableContainer>
                    <Table size="small" aria-label="Unbilled site work attendance preview">
                      <TableHead>
                        <TableRow>
                          <TableCell>Date</TableCell>
                          <TableCell>Activity</TableCell>
                          <TableCell>Contractor</TableCell>
                          <TableCell>Qty / Unit</TableCell>
                          <TableCell align="right">Hours</TableCell>
                          <TableCell>Notes</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {(preview?.unbilledAttendance ?? []).map((att) => (
                          <TableRow key={att.id}>
                            <TableCell>{formatIsoDate(att.workDate)}</TableCell>
                            <TableCell>{att.activity}</TableCell>
                            <TableCell>{att.contractorName}</TableCell>
                            <TableCell>{att.quantityLabel}</TableCell>
                            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              {att.hoursCenti > 0
                                ? formatQuantityCompact(att.hoursCenti * 10)
                                : '—'}
                            </TableCell>
                            <TableCell>{att.notes || '—'}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </Stack>
              </Paper>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={saving || calculation.billedItems.length === 0 || !project.clientId}
          >
            {saving ? 'Generating bill...' : 'Generate period bill'}
          </Button>
        </DialogActions>
      </Box>

      {paymentDialogOpen && project.clientId && (
        <RecordClientPaymentDialog
          open={paymentDialogOpen}
          companyId={companyId}
          projectId={project.id}
          partyId={project.clientId}
          defaultDate={isoOf(periodTo) || todayInIndia()}
          assetLedgers={localAssets}
          onLedgersRefreshed={setFetchedAssets}
          onClose={() => setPaymentDialogOpen(false)}
          onRecorded={async (receiptId) => {
            setPaymentDialogOpen(false);
            const f = isoOf(periodFrom);
            const t = isoOf(periodTo);
            if (f && t) await fetchPreview(f, t, includePrior, receiptId);
          }}
        />
      )}
    </Dialog>
  );
}

function RecordClientPaymentDialog({
  open,
  companyId,
  projectId,
  partyId,
  defaultDate,
  assetLedgers,
  onLedgersRefreshed,
  onClose,
  onRecorded,
}: {
  open: boolean;
  companyId: string;
  projectId: string;
  partyId: string;
  defaultDate: IsoDate;
  assetLedgers: Ledger[];
  onLedgersRefreshed: (ledgers: Ledger[]) => void;
  onClose: () => void;
  onRecorded: (receiptId: string) => Promise<void>;
}) {
  const [receiptDate, setReceiptDate] = useState<Dayjs | null>(dayjs(defaultDate));
  const [amountText, setAmountText] = useState('');
  const [mode, setMode] = useState<PaymentMode>('bank_transfer');
  const [reference, setReference] = useState('');
  const [receivedInto, setReceivedInto] = useState<Ledger | null>(() =>
    findBankOrCashLedger(assetLedgers, 'bank_transfer'),
  );
  const [receivable, setReceivable] = useState<Ledger | null>(() =>
    findReceivableLedger(assetLedgers),
  );
  const [narration, setNarration] = useState('Interim client advance / payment');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (findBankOrCashLedger(assetLedgers, mode) && findReceivableLedger(assetLedgers)) return;
    void ensureDefaultLedgers(companyId)
      .then((all) => {
        const assets = all.filter((l) => l.nature === 'asset');
        onLedgersRefreshed(assets);
        setReceivedInto((curr) => curr ?? findBankOrCashLedger(assets, mode));
        setReceivable((curr) => curr ?? findReceivableLedger(assets));
      })
      .catch(() => undefined);
  }, [open, companyId, assetLedgers, mode, onLedgersRefreshed]);

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const dateIso = isoOf(receiptDate);
    const amountPaise = rupeesToPaise(amountText);
    if (!dateIso || !Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
      setError('Enter a valid receipt date and amount above zero.');
      return;
    }
    if (!receivedInto) {
      setError('Choose a cash or bank ledger.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await createReceipt(companyId, {
        partyId,
        projectId,
        receiptDate: dateIso,
        mode,
        reference: reference.trim(),
        receivedIntoLedgerId: receivedInto.id,
        receivableLedgerId: receivable?.id ?? null,
        narration: narration.trim(),
        amountPaise,
        allocations: [],
      });
      await onRecorded(created.id);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={() => !saving && onClose()}
      maxWidth="sm"
      fullWidth
      aria-labelledby="record-client-payment-title"
    >
      <Box component="form" onSubmit={handleSave} noValidate>
        <DialogTitle id="record-client-payment-title">Record client payment / advance</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {error && <Alert severity="error">{error}</Alert>}
            <DatePicker
              label="Receipt date"
              value={receiptDate}
              onChange={setReceiptDate}
              format="DD/MM/YYYY"
              slotProps={{ textField: { size: 'small', fullWidth: true, required: true } }}
            />
            <TextField
              size="small"
              label="Amount received (₹)"
              required
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
              fullWidth
            />
            <TextField
              select
              size="small"
              label="Payment mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as PaymentMode)}
              fullWidth
            >
              {PAYMENT_MODES.map((m) => (
                <MenuItem key={m.value} value={m.value}>
                  {m.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              label="Reference / UTR / Cheque #"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              fullWidth
            />
            <Autocomplete
              size="small"
              options={assetLedgers}
              value={receivedInto}
              onChange={(_, val) => setReceivedInto(val)}
              getOptionLabel={(l) => l.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField {...params} label="Received into (Cash / Bank)" required />
              )}
            />
            <Autocomplete
              size="small"
              options={assetLedgers}
              value={receivable}
              onChange={(_, val) => setReceivable(val)}
              getOptionLabel={(l) => l.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => <TextField {...params} label="Customer receivable ledger" />}
            />
            <TextField
              size="small"
              label="Narration"
              value={narration}
              onChange={(e) => setNarration(e.target.value)}
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {saving ? 'Recording...' : 'Save payment'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
