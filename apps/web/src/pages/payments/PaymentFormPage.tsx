import { useMemo, useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import { HelpTip } from '../../components/HelpTip';
import { PLAIN_HELP } from '../../help/plainHelp';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Container from '@mui/material/Container';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatHoursCenti,
  formatIsoDate,
  formatPaise,
  partyLabel,
  PAYMENT_MODES,
  paymentGrandTotal,
  paymentReferenceLabel,
  paymentTotal,
  rupeesToPaise,
  todayInIndia,
  validatePayment,
  type BankAccount,
  type CompanySummary,
  type Ledger,
  type LedgerGroup,
  type OpenBill,
  type Party,
  type PaymentInput,
  type PaymentMode,
  type Project,
} from '@ledgerworks/domain';
import { ApiError, createPayment, ensureDefaultLedgers, listOpenBills } from '../../api';
import { DuplicateChequeAlert, useDuplicateChequeCheck } from '../banking/DuplicateChequeAlert';
import {
  cashOrBankHelperText,
  cashOrBankOptionsForMode,
  findBankOrCashLedger,
  NO_CASH_BANK_LEDGER_TEXT,
  resolveCashOrBankLedger,
} from '../../components/defaultLedgers';
import { FormStepBadge } from '../../components/FormStepBadge';
import { PlainMoneySummary } from '../../components/PlainMoneySummary';

export interface PaymentFormData {
  company: CompanySummary;
  /** Active parties that can be paid against bills. */
  suppliers: Party[];
  /** Asset ledgers the money can be paid from. */
  ledgers: Ledger[];
  /** Chart of accounts groups used to classify bank vs. cash ledgers. */
  ledgerGroups?: LedgerGroup[];
  /** Registered cash, petty cash, and bank accounts. */
  bankAccounts?: BankAccount[];
  /** Active projects that this payment can optionally be tagged to. */
  projects?: Project[];
  /** Supplier and bill chosen before the form opened, e.g. from a bill's page. */
  preset: { supplier: Party; openBills: OpenBill[]; billId: string | null } | null;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');
const toPaise = (text: string) => (text.trim() ? rupeesToPaise(text) : 0);
const rupees = (paise: number) => (paise / 100).toFixed(2);

export function PaymentFormPage() {
  const {
    company,
    suppliers,
    ledgers,
    ledgerGroups = [],
    bankAccounts = [],
    projects = [],
    preset,
  } = useLoaderData() as PaymentFormData;
  const navigate = useNavigate();
  const [supplier, setSupplier] = useState<Party | null>(preset?.supplier ?? null);
  const [openBills, setOpenBills] = useState<OpenBill[]>(preset?.openBills ?? []);
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    const bill = preset?.openBills.find((candidate) => candidate.billId === preset.billId);
    return bill ? { [bill.billId]: rupees(bill.outstandingPaise) } : {};
  });
  const [advanceAmount, setAdvanceAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [mode, setMode] = useState<PaymentMode>('bank_transfer');
  const [reference, setReference] = useState('');
  const [chequeDate, setChequeDate] = useState<Dayjs | null>(null);
  const [bankReference, setBankReference] = useState('');
  const [availableLedgers, setAvailableLedgers] = useState<Ledger[]>(ledgers);
  const [paidFromLedgerId, setPaidFromLedgerId] = useState<string>(
    () =>
      cashOrBankOptionsForMode({
        mode: 'bank_transfer',
        ledgers,
        ledgerGroups,
        bankAccounts,
      })[0]?.ledgerId ??
      findBankOrCashLedger(ledgers, 'bank_transfer')?.id ??
      '',
  );
  const [narration, setNarration] = useState('');
  const [selectedProject, setSelectedProject] = useState<Project | null>(null);
  const [isBillable, setIsBillable] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const activeProjects = useMemo(
    () => projects.filter((project) => project.status === 'active'),
    [projects],
  );
  const [loadingBills, setLoadingBills] = useState(false);
  const [saving, setSaving] = useState(false);

  const accountOptions = useMemo(
    () =>
      cashOrBankOptionsForMode({
        mode,
        ledgers: availableLedgers,
        ledgerGroups,
        bankAccounts,
      }),
    [mode, availableLedgers, ledgerGroups, bankAccounts],
  );
  const selectedAccount =
    accountOptions.find((option) => option.ledgerId === paidFromLedgerId) ??
    accountOptions[0] ??
    null;
  const effectivePaidFromLedgerId = selectedAccount?.ledgerId ?? '';

  const duplicateCheck = useDuplicateChequeCheck({
    companyId: company.id,
    mode,
    ledgerId: effectivePaidFromLedgerId,
    chequeNumber: reference,
    direction: 'issued',
  });

  async function chooseSupplier(next: Party | null) {
    setSupplier(next);
    setAmounts({});
    setAdvanceAmount('');
    setOpenBills([]);
    if (!next) return;
    setLoadingBills(true);
    try {
      setOpenBills(await listOpenBills(company.id, next.id));
    } catch {
      setErrors({ form: UNREACHABLE });
    } finally {
      setLoadingBills(false);
    }
  }

  function toInput(nextPaidFromLedgerId = effectivePaidFromLedgerId): PaymentInput {
    const chequeDateIso =
      mode === 'cheque' && chequeDate
        ? chequeDate.isValid()
          ? chequeDate.format('YYYY-MM-DD')
          : 'invalid'
        : null;
    return {
      partyId: supplier?.id ?? '',
      paymentDate: toIso(paymentDate),
      mode,
      reference: mode === 'cheque' ? reference.trim() : '',
      bankReference: mode === 'cheque' ? bankReference.trim() : '',
      chequeDate: chequeDateIso,
      paidFromLedgerId: nextPaidFromLedgerId,
      narration: narration.trim(),
      allocations: openBills.map((bill) => ({
        billId: bill.billId,
        amountPaise: toPaise(amounts[bill.billId] ?? ''),
      })),
      advancePaise: toPaise(advanceAmount),
      projectId: selectedProject?.id ?? null,
      isBillable: Boolean(selectedProject && isBillable),
    };
  }

  const input = toInput();
  const positiveAllocations = input.allocations.filter((allocation) => allocation.amountPaise > 0);
  const allocatedBillCount = positiveAllocations.length;
  const billPaymentTotal = paymentTotal(positiveAllocations);
  const rawAdvancePaise = input.advancePaise ?? 0;
  const validAdvancePaise =
    Number.isSafeInteger(rawAdvancePaise) && rawAdvancePaise > 0 ? rawAdvancePaise : 0;
  const grandTotal = paymentGrandTotal(positiveAllocations, validAdvancePaise);
  const totalLabours = openBills.reduce((sum, bill) => sum + (bill.totalLabours ?? 0), 0);
  const totalHoursCenti = openBills.reduce((sum, bill) => sum + (bill.totalHoursCenti ?? 0), 0);
  const totalBillPaise = openBills.reduce((sum, bill) => sum + bill.totalPaise, 0);
  const totalPaidPaise = openBills.reduce((sum, bill) => sum + (bill.paidPaise ?? 0), 0);
  const totalOutstandingPaise = openBills.reduce((sum, bill) => sum + bill.outstandingPaise, 0);
  const modeLabel = PAYMENT_MODES.find((option) => option.value === mode)?.label ?? mode;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors({});
    setSaving(true);
    let submitInput: PaymentInput;
    try {
      let resolvedPaidFromLedgerId = effectivePaidFromLedgerId;
      if (!resolvedPaidFromLedgerId) {
        const resolved = await resolveCashOrBankLedger(availableLedgers, mode, () =>
          ensureDefaultLedgers(company.id),
        );
        if (resolved.ledgers !== availableLedgers) {
          setAvailableLedgers([...resolved.ledgers]);
        }
        resolvedPaidFromLedgerId = resolved.ledger?.id ?? '';
        if (resolvedPaidFromLedgerId) setPaidFromLedgerId(resolvedPaidFromLedgerId);
      }
      submitInput = toInput(resolvedPaidFromLedgerId);
    } catch {
      setErrors({ form: UNREACHABLE });
      setSaving(false);
      return;
    }
    const fieldErrors = validatePayment(submitInput, openBills);
    if (Object.keys(fieldErrors).length > 0) {
      setErrors({
        ...fieldErrors,
        form:
          fieldErrors.allocations ??
          fieldErrors.advancePaise ??
          fieldErrors.advanceLedgerId ??
          fieldErrors.paidFromLedgerId ??
          fieldErrors.projectId ??
          'Check the highlighted fields.',
      });
      setSaving(false);
      return;
    }
    const okToProceed = await duplicateCheck.verifyBeforeSubmit();
    if (!okToProceed) {
      setErrors({
        form: 'Duplicate cheque number detected. Tick the confirmation box or enter a different cheque number.',
      });
      setSaving(false);
      return;
    }
    try {
      const payment = await createPayment(company.id, submitInput);
      navigate(`/c/${company.id}/payments/${payment.id}`, {
        replace: true,
        state: {
          notice: `Payment recorded as voucher ${payment.voucher.number}.`,
          warnings: payment.warnings,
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

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <Stack spacing={3}>
          <Box>
            <Typography variant="overline" color="secondary" component="p">
              {company.legalName}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Typography variant="h4" component="h1">
                New supplier payment
              </Typography>
              <HelpTip label="About supplier payments" title={PLAIN_HELP.paymentPage} />
            </Stack>
          </Box>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={2.5}>
              <FormStepBadge
                step={1}
                title="Who & how you paid"
                subtitle="Pick the supplier, payment date, and how you paid."
              />
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <Autocomplete
                  options={suppliers}
                  value={supplier}
                  onChange={(_, next) => void chooseSupplier(next)}
                  getOptionLabel={(party) => partyLabel(party)}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 280 } }}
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
                <DatePicker
                  label="Payment date"
                  value={paymentDate}
                  onChange={setPaymentDate}
                  format="DD/MM/YYYY"
                  slotProps={{
                    textField: {
                      required: true,
                      error: Boolean(errors.paymentDate),
                      helperText: errors.paymentDate ?? PLAIN_HELP.paymentDate,
                    },
                  }}
                />
              </Stack>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <TextField
                  select
                  label="Payment mode"
                  value={mode}
                  onChange={(event) => {
                    const nextMode = event.target.value as PaymentMode;
                    setMode(nextMode);
                    const nextOptions = cashOrBankOptionsForMode({
                      mode: nextMode,
                      ledgers: availableLedgers,
                      ledgerGroups,
                      bankAccounts,
                    });
                    if (!nextOptions.some((option) => option.ledgerId === paidFromLedgerId)) {
                      setPaidFromLedgerId(nextOptions[0]?.ledgerId ?? '');
                    }
                    if (nextMode !== 'cheque') {
                      setReference('');
                      setChequeDate(null);
                      setBankReference('');
                    }
                  }}
                  error={Boolean(errors.mode)}
                  helperText={errors.mode ?? PLAIN_HELP.paymentMode}
                  sx={{ minWidth: { xs: 0, sm: 200 } }}
                >
                  {PAYMENT_MODES.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  select
                  required
                  label="Pay from"
                  value={effectivePaidFromLedgerId}
                  onChange={(event) => setPaidFromLedgerId(event.target.value)}
                  error={Boolean(errors.paidFromLedgerId)}
                  helperText={
                    errors.paidFromLedgerId ??
                    (accountOptions.length === 0
                      ? NO_CASH_BANK_LEDGER_TEXT
                      : cashOrBankHelperText(mode, 'out'))
                  }
                  sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 240 } }}
                >
                  {accountOptions.map((option) => (
                    <MenuItem key={option.ledgerId} value={option.ledgerId}>
                      {option.label}
                    </MenuItem>
                  ))}
                </TextField>
              </Stack>
              {mode === 'cheque' && (
                <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                  <TextField
                    label={paymentReferenceLabel('cheque')}
                    required
                    value={reference}
                    onChange={(event) => setReference(event.target.value)}
                    error={Boolean(errors.reference)}
                    helperText={errors.reference ?? 'Required for cheque payments.'}
                    sx={{ minWidth: { xs: 0, sm: 220 } }}
                  />
                  <DatePicker
                    label="Cheque date"
                    value={chequeDate}
                    onChange={setChequeDate}
                    format="DD/MM/YYYY"
                    slotProps={{
                      textField: {
                        error: Boolean(errors.chequeDate),
                        helperText: errors.chequeDate ?? 'Optional date on the cheque leaf',
                      },
                    }}
                  />
                  <TextField
                    label="Bank reference"
                    value={bankReference}
                    onChange={(event) => setBankReference(event.target.value)}
                    error={Boolean(errors.bankReference)}
                    helperText={errors.bankReference ?? 'Optional bank / UTR / clearing reference'}
                    sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 220 } }}
                  />
                </Stack>
              )}
              <DuplicateChequeAlert
                checkResult={duplicateCheck.checkResult}
                confirmed={duplicateCheck.confirmed}
                onConfirmChange={duplicateCheck.setConfirmed}
                error={duplicateCheck.duplicateError}
              />
              <TextField
                label="Narration"
                value={narration}
                onChange={(event) => setNarration(event.target.value)}
                error={Boolean(errors.narration)}
                helperText={errors.narration ?? 'Leave blank to name the bills paid.'}
              />
            </Stack>
          </Paper>

          <Paper
            variant="outlined"
            component="section"
            aria-label="Project & client billing"
            sx={{ p: 3 }}
          >
            <Stack spacing={2}>
              <Box>
                <Typography variant="h6" component="h2">
                  Project &amp; client billing (optional)
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Optional — tag this payment (for example, a worker or contractor advance for a
                  site) to a project and tick Billable to include it in that project&apos;s monthly
                  bill.
                </Typography>
              </Box>
              <Stack
                direction={{ xs: 'column', md: 'row' }}
                spacing={2}
                sx={{ alignItems: { md: 'center' } }}
              >
                <Autocomplete
                  options={activeProjects}
                  value={selectedProject}
                  onChange={(_, next) => {
                    setSelectedProject(next);
                    if (!next) setIsBillable(false);
                  }}
                  getOptionLabel={(project) => project.name}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  disabled={saving}
                  sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 280 } }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Project"
                      error={Boolean(errors.projectId)}
                      helperText={
                        errors.projectId ?? 'Leave blank if this payment is not tied to a project.'
                      }
                    />
                  )}
                />
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={isBillable}
                      disabled={!selectedProject || saving}
                      onChange={(event) => setIsBillable(event.target.checked)}
                    />
                  }
                  label="Billable to client"
                  sx={{ whiteSpace: 'nowrap', mb: { md: 2.5 } }}
                />
              </Stack>
              {selectedProject && isBillable && !selectedProject.clientId && (
                <Alert severity="warning">
                  Assign a client to <strong>{selectedProject.name}</strong> so this billable
                  payment can appear in the project&apos;s monthly bill.
                </Alert>
              )}
              {selectedProject && isBillable && selectedProject.clientId && (
                <Typography variant="caption" color="text.secondary">
                  {validAdvancePaise > 0
                    ? `The advance amount (${formatPaise(validAdvancePaise)}) will appear automatically in ${selectedProject.name}'s monthly bill.`
                    : billPaymentTotal > 0
                      ? `The payment amount (${formatPaise(billPaymentTotal)}) will appear in ${selectedProject.name}'s monthly bill. Leave unticked if the paid bills are already marked billable.`
                      : `This payment will appear automatically in ${selectedProject.name}'s monthly bill.`}
                </Typography>
              )}
            </Stack>
          </Paper>

          <Paper variant="outlined">
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              sx={{
                px: 3,
                pt: 2.5,
                pb: 1.5,
                justifyContent: 'space-between',
                alignItems: { sm: 'center' },
              }}
            >
              <FormStepBadge
                step={2}
                title="Choose bills to pay"
                subtitle="Enter how much you paid against each open bill, or click Pay in full."
              />
              {openBills.length > 0 && (
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() =>
                    setAmounts(
                      Object.fromEntries(
                        openBills.map((bill) => [bill.billId, rupees(bill.outstandingPaise)]),
                      ),
                    )
                  }
                >
                  Pay all open bills in full
                </Button>
              )}
            </Stack>
            <TableContainer>
              <Table aria-label="Bill allocation" sx={{ minWidth: 880 }}>
                <TableHead>
                  <TableRow>
                    <TableCell>Project</TableCell>
                    <TableCell>Invoice date</TableCell>
                    <TableCell align="right">Labours</TableCell>
                    <TableCell align="right">Total OT hrs</TableCell>
                    <TableCell align="right">Bill total</TableCell>
                    <TableCell align="right">Total paid</TableCell>
                    <TableCell align="right">Outstanding</TableCell>
                    <TableCell align="right" sx={{ width: 200 }}>
                      Pay now (₹)
                    </TableCell>
                    <TableCell aria-label="Actions" />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {openBills.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={9}>
                        <Typography color="text.secondary">
                          {!supplier
                            ? 'Choose a supplier to see their unpaid bills.'
                            : loadingBills
                              ? 'Loading bills…'
                              : 'This supplier has no unpaid posted bills.'}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  )}
                  {openBills.map((bill, index) => {
                    const error = errors[`allocations.${index}.amountPaise`];
                    return (
                      <TableRow key={bill.billId}>
                        <TableCell>{bill.projectName || bill.supplierInvoiceNumber}</TableCell>
                        <TableCell>{formatIsoDate(bill.invoiceDate)}</TableCell>
                        <TableCell align="right">
                          {bill.totalLabours != null ? bill.totalLabours : '—'}
                        </TableCell>
                        <TableCell align="right">
                          {bill.totalHoursCenti != null
                            ? `${formatHoursCenti(bill.totalHoursCenti)} hrs`
                            : '—'}
                        </TableCell>
                        <TableCell align="right">{formatPaise(bill.totalPaise)}</TableCell>
                        <TableCell align="right">{formatPaise(bill.paidPaise ?? 0)}</TableCell>
                        <TableCell align="right">{formatPaise(bill.outstandingPaise)}</TableCell>
                        <TableCell align="right">
                          <TextField
                            label={`Pay against ${bill.supplierInvoiceNumber}`}
                            size="small"
                            value={amounts[bill.billId] ?? ''}
                            onChange={(event) =>
                              setAmounts((current) => ({
                                ...current,
                                [bill.billId]: event.target.value,
                              }))
                            }
                            error={Boolean(error)}
                            helperText={error}
                            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                          />
                        </TableCell>
                        <TableCell>
                          <Button
                            size="small"
                            aria-label={`Pay ${bill.supplierInvoiceNumber} in full`}
                            onClick={() =>
                              setAmounts((current) => ({
                                ...current,
                                [bill.billId]: rupees(bill.outstandingPaise),
                              }))
                            }
                          >
                            Pay in full
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
                <TableFooter>
                  {openBills.length > 0 ? (
                    <TableRow>
                      <TableCell colSpan={2}>
                        <Typography variant="subtitle1" component="span">
                          Totals
                        </Typography>
                      </TableCell>
                      <TableCell align="right">
                        <Typography variant="subtitle2" component="span">
                          {totalLabours > 0 ? totalLabours : '—'}
                        </Typography>
                      </TableCell>
                      <TableCell align="right">
                        <Typography variant="subtitle2" component="span">
                          {totalHoursCenti > 0 ? `${formatHoursCenti(totalHoursCenti)} hrs` : '—'}
                        </Typography>
                      </TableCell>
                      <TableCell align="right">
                        <Typography variant="subtitle2" component="span">
                          {formatPaise(totalBillPaise)}
                        </Typography>
                      </TableCell>
                      <TableCell align="right">
                        <Typography variant="subtitle2" component="span">
                          {formatPaise(totalPaidPaise)}
                        </Typography>
                      </TableCell>
                      <TableCell align="right">
                        <Typography variant="subtitle2" component="span">
                          {formatPaise(totalOutstandingPaise)}
                        </Typography>
                      </TableCell>
                      <TableCell align="right">
                        <Typography variant="subtitle1" component="span" aria-label="Payment total">
                          {formatPaise(billPaymentTotal)}
                        </Typography>
                      </TableCell>
                      <TableCell />
                    </TableRow>
                  ) : (
                    <TableRow>
                      <TableCell colSpan={7} align="right">
                        <Typography variant="subtitle1" component="span">
                          Payment total
                        </Typography>
                      </TableCell>
                      <TableCell align="right">
                        <Typography variant="subtitle1" component="span" aria-label="Payment total">
                          {formatPaise(billPaymentTotal)}
                        </Typography>
                      </TableCell>
                      <TableCell />
                    </TableRow>
                  )}
                </TableFooter>
              </Table>
            </TableContainer>
            <Divider />
            <Box sx={{ px: 3, py: 2.5 }}>
              <Stack
                direction={{ xs: 'column', md: 'row' }}
                spacing={3}
                sx={{ justifyContent: 'space-between', alignItems: { md: 'flex-start' } }}
              >
                <TextField
                  label="Additional Advance Payment Amount (₹)"
                  size="small"
                  value={advanceAmount}
                  onChange={(event) => setAdvanceAmount(event.target.value)}
                  error={Boolean(errors.advancePaise)}
                  helperText={
                    errors.advancePaise ??
                    'Optional advance recorded separately for future bill adjustment (not allocated to existing bills).'
                  }
                  slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                  sx={{ width: { xs: '100%', sm: 340 } }}
                />
                <Paper
                  variant="outlined"
                  sx={{
                    p: 2,
                    minWidth: { xs: '100%', md: 320 },
                    bgcolor: 'background.default',
                  }}
                >
                  <Stack spacing={1}>
                    <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between' }}>
                      <Typography variant="body2" color="text.secondary">
                        Total Bill Payment
                      </Typography>
                      <Typography variant="body2" aria-label="Total Bill Payment">
                        {formatPaise(billPaymentTotal)}
                      </Typography>
                    </Stack>
                    <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between' }}>
                      <Typography variant="body2" color="text.secondary">
                        Additional Advance Payment
                      </Typography>
                      <Typography variant="body2" aria-label="Additional Advance Payment">
                        {formatPaise(validAdvancePaise)}
                      </Typography>
                    </Stack>
                    <Divider />
                    <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between' }}>
                      <Typography variant="subtitle1" fontWeight={700}>
                        Grand Total Payable
                      </Typography>
                      <Typography
                        variant="subtitle1"
                        fontWeight={700}
                        aria-label="Grand Total Payable"
                      >
                        {formatPaise(grandTotal)}
                      </Typography>
                    </Stack>
                  </Stack>
                </Paper>
              </Stack>
            </Box>
          </Paper>

          <PlainMoneySummary
            hint={
              grandTotal > 0
                ? `${modeLabel}${mode === 'cheque' && reference.trim() ? ` · Ref ${reference.trim()}` : ''}`
                : undefined
            }
          >
            {grandTotal > 0
              ? billPaymentTotal > 0 && validAdvancePaise > 0
                ? `You are paying ${formatPaise(grandTotal)} to ${supplier ? partyLabel(supplier) : 'the selected supplier'} from ${selectedAccount ? selectedAccount.label : 'your cash or bank account'} (${formatPaise(billPaymentTotal)} against ${allocatedBillCount} bill${allocatedBillCount === 1 ? '' : 's'} + ${formatPaise(validAdvancePaise)} additional advance).`
                : billPaymentTotal > 0
                  ? `You are paying ${formatPaise(billPaymentTotal)} to ${supplier ? partyLabel(supplier) : 'the selected supplier'} from ${selectedAccount ? selectedAccount.label : 'your cash or bank account'} against ${allocatedBillCount} bill${allocatedBillCount === 1 ? '' : 's'}.`
                  : `You are paying ${formatPaise(validAdvancePaise)} as an additional advance to ${supplier ? partyLabel(supplier) : 'the selected supplier'} from ${selectedAccount ? selectedAccount.label : 'your cash or bank account'} (recorded separately for adjustment against future bills).`
              : 'Pick a supplier and click Pay in full (or type an amount) on any open bill above, or enter an additional advance amount, to see a plain-English summary.'}
          </PlainMoneySummary>

          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
            <Button onClick={() => navigate(`/c/${company.id}/payments`)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={saving}>
              Record payment
            </Button>
          </Stack>
        </Stack>
      </Box>
    </Container>
  );
}
