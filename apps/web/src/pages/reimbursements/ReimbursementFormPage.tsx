import { useMemo, useState, type FormEvent } from 'react';
import { Link as RouterLink, useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  CLAIM_STATUS_LABELS,
  defaultEmployeePayableLedger,
  formatIsoDate,
  formatPaise,
  partyLabel,
  payableClaimsTotal,
  PAYMENT_MODES,
  paymentReferenceLabel,
  todayInIndia,
  validateEmployeeReimbursement,
  type CompanySummary,
  type EmployeeReimbursementInput,
  type Ledger,
  type Party,
  type PayableClaim,
  type PaymentMode,
} from '@ledgerworks/domain';
import { ApiError, createEmployeeReimbursement } from '../../api';
import { claimStatusChipProps } from '../claims/claimStatusChip';
import { findBankOrCashLedger, findTravelExpenseLedger } from '../../components/defaultLedgers';
import { FormStepBadge } from '../../components/FormStepBadge';
import { PageHelpLine } from '../../components/PageHelpLine';
import { PlainMoneySummary } from '../../components/PlainMoneySummary';

export interface ReimbursementFormData {
  company: CompanySummary;
  employees: Party[];
  payableClaims: PayableClaim[];
  assetLedgers: Ledger[];
  liabilityLedgers: Ledger[];
  expenseLedgers: Ledger[];
  presetEmployee: Party | null;
  presetClaimId: string | null;
}

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');

function initialPaymentDateForClaims(claims: readonly PayableClaim[]): string {
  let latest = todayInIndia();
  for (const claim of claims) {
    if (claim.fromDate > latest) {
      latest = claim.fromDate;
    }
  }
  return latest;
}

export function ReimbursementFormPage() {
  const {
    company,
    employees,
    payableClaims,
    assetLedgers,
    liabilityLedgers,
    expenseLedgers,
    presetEmployee,
    presetClaimId,
  } = useLoaderData() as ReimbursementFormData;
  const navigate = useNavigate();

  const initialSelectedClaimIds = useMemo(() => {
    if (!presetEmployee) return [];
    const forEmployee = payableClaims.filter((claim) => claim.employeeId === presetEmployee.id);
    if (presetClaimId && forEmployee.some((claim) => claim.claimId === presetClaimId)) {
      return [presetClaimId];
    }
    return forEmployee.map((claim) => claim.claimId);
  }, [payableClaims, presetClaimId, presetEmployee]);

  const [employee, setEmployee] = useState<Party | null>(presetEmployee);
  const [selectedClaimIds, setSelectedClaimIds] = useState<string[]>(initialSelectedClaimIds);
  const [paymentDate, setPaymentDate] = useState<Dayjs | null>(() => {
    const selected = payableClaims.filter((claim) =>
      initialSelectedClaimIds.includes(claim.claimId),
    );
    return dayjs(initialPaymentDateForClaims(selected));
  });
  const [mode, setMode] = useState<PaymentMode>('bank_transfer');
  const [reference, setReference] = useState('');
  const [paidFromLedger, setPaidFromLedger] = useState<Ledger | null>(null);
  const [payableLedger, setPayableLedger] = useState<Ledger | null>(() =>
    defaultEmployeePayableLedger(liabilityLedgers),
  );
  const [defaultExpenseLedger, setDefaultExpenseLedger] = useState<Ledger | null>(null);
  const [narration, setNarration] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const employeeClaims = useMemo(
    () => (employee ? payableClaims.filter((claim) => claim.employeeId === employee.id) : []),
    [employee, payableClaims],
  );

  const selectedClaims = useMemo(() => {
    const selectedSet = new Set(selectedClaimIds);
    return employeeClaims.filter((claim) => selectedSet.has(claim.claimId));
  }, [employeeClaims, selectedClaimIds]);

  const selectedTotalPaise = useMemo(() => payableClaimsTotal(selectedClaims), [selectedClaims]);
  const hasApprovedSelected = selectedClaims.some((claim) => claim.status === 'approved');
  const needsDefaultExpenseLedger = selectedClaims.some(
    (claim) => claim.status === 'approved' && claim.anyLineMissingLedger,
  );
  const recommendedBank = findBankOrCashLedger(assetLedgers, mode);
  const recommendedPayable = hasApprovedSelected
    ? defaultEmployeePayableLedger(liabilityLedgers)
    : null;
  const recommendedExpense = needsDefaultExpenseLedger
    ? findTravelExpenseLedger(expenseLedgers)
    : null;
  const canApplyRecommendedAccounts = Boolean(
    (recommendedBank && !paidFromLedger) ||
      (recommendedPayable && !payableLedger) ||
      (recommendedExpense && !defaultExpenseLedger),
  );

  function applyRecommendedAccounts() {
    if (recommendedBank && !paidFromLedger) setPaidFromLedger(recommendedBank);
    if (recommendedPayable && !payableLedger) setPayableLedger(recommendedPayable);
    if (recommendedExpense && !defaultExpenseLedger) setDefaultExpenseLedger(recommendedExpense);
    setErrors((prev) => ({
      ...prev,
      paidFromLedgerId: '',
      payableLedgerId: '',
      defaultExpenseLedgerId: '',
    }));
  }

  function toggleClaim(claimId: string, checked: boolean) {
    setSelectedClaimIds((current) => {
      const next = checked
        ? current.includes(claimId)
          ? current
          : [...current, claimId]
        : current.filter((id) => id !== claimId);
      const nextSelected = employeeClaims.filter((claim) => next.includes(claim.claimId));
      const minDate = initialPaymentDateForClaims(nextSelected);
      const currentIso = toIso(paymentDate);
      if (currentIso && minDate > currentIso) {
        setPaymentDate(dayjs(minDate));
      }
      return next;
    });
    setErrors((prev) => ({ ...prev, claimIds: '' }));
  }

  function toggleAllClaims(checked: boolean) {
    const next = checked ? employeeClaims.map((claim) => claim.claimId) : [];
    setSelectedClaimIds(next);
    if (checked && employeeClaims.length > 0) {
      const minDate = initialPaymentDateForClaims(employeeClaims);
      const currentIso = toIso(paymentDate);
      if (currentIso && minDate > currentIso) {
        setPaymentDate(dayjs(minDate));
      }
    }
    setErrors((prev) => ({ ...prev, claimIds: '' }));
  }

  function toInput(): EmployeeReimbursementInput {
    return {
      employeeId: employee?.id ?? '',
      paymentDate: toIso(paymentDate),
      mode,
      reference: reference.trim(),
      paidFromLedgerId: paidFromLedger?.id ?? '',
      payableLedgerId: hasApprovedSelected ? (payableLedger?.id ?? null) : null,
      defaultExpenseLedgerId: needsDefaultExpenseLedger ? (defaultExpenseLedger?.id ?? null) : null,
      narration: narration.trim(),
      claimIds: selectedClaimIds,
    };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = toInput();
    const fieldErrors = validateEmployeeReimbursement(input, {
      openClaims: employeeClaims,
      paidFromNature: paidFromLedger?.nature,
      payableNature: hasApprovedSelected && payableLedger ? payableLedger.nature : undefined,
      defaultExpenseNature:
        needsDefaultExpenseLedger && defaultExpenseLedger ? defaultExpenseLedger.nature : undefined,
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors({
        ...fieldErrors,
        form: 'Check the highlighted fields.',
      });
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const created = await createEmployeeReimbursement(company.id, input);
      navigate(`/c/${company.id}/reimbursements/${created.id}`, {
        replace: true,
        state: {
          notice: `Reimbursement ${created.reimbursementNumber} paid as voucher ${created.voucher.number}.`,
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

  const allSelected = employeeClaims.length > 0 && selectedClaims.length === employeeClaims.length;
  const someSelected = selectedClaims.length > 0 && !allSelected;

  return (
    <Container component="main" maxWidth="md" sx={{ py: 4 }}>
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <Stack spacing={3}>
          <Box>
            <Button
              startIcon={<ArrowBackIcon />}
              onClick={() => navigate(`/c/${company.id}/reimbursements`)}
              sx={{ mb: 1 }}
            >
              All employee reimbursements
            </Button>
            <Typography variant="overline" color="secondary" component="p">
              {company.legalName}
            </Typography>
            <Typography variant="h4" component="h1">
              Pay employee reimbursement
            </Typography>
            <PageHelpLine />
          </Box>

          {errors.form && <Alert severity="error">{errors.form}</Alert>}

          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={2.5}>
              <FormStepBadge
                step={1}
                title="Payment details"
                subtitle="Pick the employee, payout date, and the bank or cash account paying them."
              />

              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <Autocomplete
                  options={employees}
                  value={employee}
                  onChange={(_, next) => {
                    setEmployee(next);
                    const claimsForNext = next
                      ? payableClaims.filter((claim) => claim.employeeId === next.id)
                      : [];
                    setSelectedClaimIds(claimsForNext.map((claim) => claim.claimId));
                    if (claimsForNext.length > 0) {
                      const minDate = initialPaymentDateForClaims(claimsForNext);
                      const currentIso = toIso(paymentDate);
                      if (currentIso && minDate > currentIso) {
                        setPaymentDate(dayjs(minDate));
                      }
                    }
                    setErrors((prev) => ({ ...prev, employeeId: '', claimIds: '' }));
                  }}
                  getOptionLabel={(option) => partyLabel(option)}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 260 } }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Employee"
                      required
                      error={Boolean(errors.employeeId)}
                      helperText={errors.employeeId}
                    />
                  )}
                />
                <DatePicker
                  label="Payment date"
                  value={paymentDate}
                  onChange={(next) => {
                    setPaymentDate(next);
                    setErrors((prev) => ({ ...prev, paymentDate: '' }));
                  }}
                  format="DD/MM/YYYY"
                  slotProps={{
                    textField: {
                      required: true,
                      error: Boolean(errors.paymentDate),
                      helperText: errors.paymentDate,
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
                    setMode(event.target.value as PaymentMode);
                    setErrors((prev) => ({ ...prev, mode: '', reference: '' }));
                  }}
                  error={Boolean(errors.mode)}
                  helperText={errors.mode}
                  sx={{ minWidth: { xs: 0, sm: 200 } }}
                >
                  {PAYMENT_MODES.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  label={paymentReferenceLabel(mode)}
                  required={mode === 'cheque'}
                  value={reference}
                  onChange={(event) => {
                    setReference(event.target.value);
                    setErrors((prev) => ({ ...prev, reference: '' }));
                  }}
                  error={Boolean(errors.reference)}
                  helperText={errors.reference}
                  sx={{ flexGrow: 1 }}
                />
              </Stack>

              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <Box sx={{ flex: 1 }}>
                  <Autocomplete
                    options={assetLedgers}
                    value={paidFromLedger}
                    onChange={(_, next) => {
                      setPaidFromLedger(next);
                      setErrors((prev) => ({
                        ...prev,
                        paidFromLedgerId: '',
                        payableLedgerId: '',
                      }));
                    }}
                    getOptionLabel={(option) => option.name}
                    isOptionEqualToValue={(a, b) => a.id === b.id}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Paid from ledger"
                        required
                        error={Boolean(errors.paidFromLedgerId)}
                        helperText={errors.paidFromLedgerId || 'Cash or bank account'}
                      />
                    )}
                  />
                  {canApplyRecommendedAccounts && (
                    <Box sx={{ mt: 0.75 }}>
                      <Button size="small" variant="outlined" onClick={applyRecommendedAccounts}>
                        Use recommended accounts
                      </Button>
                    </Box>
                  )}
                </Box>
                {hasApprovedSelected && (
                  <Autocomplete
                    options={liabilityLedgers}
                    value={payableLedger}
                    onChange={(_, next) => {
                      setPayableLedger(next);
                      setErrors((prev) => ({ ...prev, payableLedgerId: '' }));
                    }}
                    getOptionLabel={(option) => option.name}
                    isOptionEqualToValue={(a, b) => a.id === b.id}
                    sx={{ flex: 1 }}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Employee payable ledger"
                        error={Boolean(errors.payableLedgerId)}
                        helperText={
                          errors.payableLedgerId ||
                          'Liability ledger used to accrue approved claims before paying'
                        }
                      />
                    )}
                  />
                )}
              </Stack>

              {needsDefaultExpenseLedger && (
                <Autocomplete
                  options={expenseLedgers}
                  value={defaultExpenseLedger}
                  onChange={(_, next) => {
                    setDefaultExpenseLedger(next);
                    setErrors((prev) => ({ ...prev, defaultExpenseLedgerId: '' }));
                  }}
                  getOptionLabel={(option) => option.name}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Travel expense ledger"
                      required
                      error={Boolean(errors.defaultExpenseLedgerId)}
                      helperText={
                        errors.defaultExpenseLedgerId ||
                        'Used on approved claim lines without an assigned expense ledger'
                      }
                    />
                  )}
                />
              )}

              <TextField
                label="Narration"
                value={narration}
                onChange={(event) => {
                  setNarration(event.target.value);
                  setErrors((prev) => ({ ...prev, narration: '' }));
                }}
                error={Boolean(errors.narration)}
                helperText={errors.narration}
                multiline
                minRows={2}
              />
            </Stack>
          </Paper>

          <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
            <Box sx={{ p: 3, pb: 1.5 }}>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1}
                sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
              >
                <FormStepBadge
                  step={2}
                  title="Select claims to reimburse"
                  subtitle="Tick the approved expense claims included in this payout."
                />
                <Box sx={{ textAlign: { sm: 'right' } }}>
                  <Typography variant="caption" color="text.secondary">
                    Total reimbursement
                  </Typography>
                  <Typography variant="h5" component="p" aria-label="Total reimbursement amount">
                    {formatPaise(selectedTotalPaise)}
                  </Typography>
                </Box>
              </Stack>
              {errors.claimIds && (
                <Alert severity="error" sx={{ mt: 1.5 }}>
                  {errors.claimIds}
                </Alert>
              )}
            </Box>

            {!employee ? (
              <Box sx={{ p: 3, pt: 1 }}>
                <Typography color="text.secondary">
                  Choose an employee above to view their payable TA/DA claims.
                </Typography>
              </Box>
            ) : employeeClaims.length === 0 ? (
              <Box sx={{ p: 3, pt: 1 }}>
                <Typography color="text.secondary">
                  {partyLabel(employee)} has no approved or posted claims awaiting reimbursement.
                </Typography>
              </Box>
            ) : (
              <TableContainer>
                <Table aria-label="Payable claims for employee" sx={{ minWidth: 680 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell padding="checkbox">
                        <Checkbox
                          checked={allSelected}
                          indeterminate={someSelected}
                          onChange={(event) => toggleAllClaims(event.target.checked)}
                          inputProps={{ 'aria-label': 'Select all payable claims' }}
                        />
                      </TableCell>
                      <TableCell>Claim</TableCell>
                      <TableCell>Travel dates</TableCell>
                      <TableCell>Purpose</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell align="right">Claim total</TableCell>
                      <TableCell align="right">Advance applied</TableCell>
                      <TableCell align="right">Payable</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {employeeClaims.map((claim) => {
                      const checked = selectedClaimIds.includes(claim.claimId);
                      return (
                        <TableRow key={claim.claimId} hover selected={checked}>
                          <TableCell padding="checkbox">
                            <Checkbox
                              checked={checked}
                              onChange={(event) => toggleClaim(claim.claimId, event.target.checked)}
                              inputProps={{ 'aria-label': `Select ${claim.claimNumber}` }}
                            />
                          </TableCell>
                          <TableCell>
                            <Link
                              component={RouterLink}
                              to={`/c/${company.id}/claims/${claim.claimId}`}
                            >
                              {claim.claimNumber}
                            </Link>
                          </TableCell>
                          <TableCell>
                            {formatIsoDate(claim.fromDate)} – {formatIsoDate(claim.toDate)}
                          </TableCell>
                          <TableCell>{claim.purpose}</TableCell>
                          <TableCell>
                            <Chip
                              size="small"
                              {...claimStatusChipProps(claim.status)}
                              label={CLAIM_STATUS_LABELS[claim.status]}
                            />
                          </TableCell>
                          <TableCell align="right">{formatPaise(claim.totalPaise)}</TableCell>
                          <TableCell align="right">
                            {formatPaise(claim.advanceAppliedPaise)}
                          </TableCell>
                          <TableCell align="right" sx={{ fontWeight: 600 }}>
                            {formatPaise(claim.payablePaise)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    <TableRow>
                      <TableCell colSpan={7} align="right" sx={{ fontWeight: 700 }}>
                        Total reimbursement
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 700 }}>
                        {formatPaise(selectedTotalPaise)}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Paper>

          <PlainMoneySummary>
            {selectedClaims.length > 0
              ? `You are reimbursing ${formatPaise(selectedTotalPaise)} to ${employee ? partyLabel(employee) : 'the selected employee'} across ${selectedClaims.length} claim${selectedClaims.length === 1 ? '' : 's'} from ${paidFromLedger ? paidFromLedger.name : 'your chosen account'}.`
              : 'Pick an employee and tick one or more payable claims above to see a plain-English summary.'}
          </PlainMoneySummary>

          <Stack direction="row" spacing={2} sx={{ justifyContent: 'flex-end' }}>
            <Button
              variant="outlined"
              disabled={saving}
              onClick={() => navigate(`/c/${company.id}/reimbursements`)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="contained"
              disabled={saving || selectedClaims.length === 0}
            >
              Pay reimbursement
            </Button>
          </Stack>
        </Stack>
      </Box>
    </Container>
  );
}
