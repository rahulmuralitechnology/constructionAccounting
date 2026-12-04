import { useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  defaultEmployeeAdvanceLedger,
  formatPaise,
  partyLabel,
  PAYMENT_MODES,
  paymentReferenceLabel,
  rupeesToPaise,
  todayInIndia,
  validateEmployeeAdvance,
  type CompanySummary,
  type DimensionValue,
  type EmployeeAdvanceInput,
  type Ledger,
  type Party,
  type PaymentMode,
  type Project,
} from '@ledgerworks/domain';
import { ApiError, createEmployeeAdvance } from '../../api';
import { findBankOrCashLedger } from '../../components/defaultLedgers';
import { FormStepBadge } from '../../components/FormStepBadge';
import { PageHelpLine } from '../../components/PageHelpLine';
import { PlainMoneySummary } from '../../components/PlainMoneySummary';

export interface EmployeeAdvanceFormData {
  company: CompanySummary;
  /** Active employee parties eligible to receive an advance. */
  employees: Party[];
  /** Asset ledgers (Cash, Bank, Employee Advances). */
  assetLedgers: Ledger[];
  departments: DimensionValue[];
  projects: Project[];
  sites: DimensionValue[];
  presetEmployee: Party | null;
}

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');
const toPaise = (text: string) => {
  if (!text.trim()) return 0;
  const parsed = rupeesToPaise(text);
  return parsed ?? Number.NaN;
};

const dimLabel = (item: { code: string; name: string }) => `${item.code} · ${item.name}`;

export function EmployeeAdvanceFormPage() {
  const { company, employees, assetLedgers, departments, projects, sites, presetEmployee } =
    useLoaderData() as EmployeeAdvanceFormData;
  const navigate = useNavigate();

  const [employee, setEmployee] = useState<Party | null>(presetEmployee);
  const [advanceDate, setAdvanceDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [purpose, setPurpose] = useState('');
  const [amountText, setAmountText] = useState('');
  const [mode, setMode] = useState<PaymentMode>('cash');
  const [reference, setReference] = useState('');
  const [paidFromLedger, setPaidFromLedger] = useState<Ledger | null>(null);
  const [advanceLedger, setAdvanceLedger] = useState<Ledger | null>(() =>
    defaultEmployeeAdvanceLedger(assetLedgers),
  );
  const [department, setDepartment] = useState<DimensionValue | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [site, setSite] = useState<DimensionValue | null>(null);
  const [narration, setNarration] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const recommendedBank = findBankOrCashLedger(assetLedgers, mode);
  const parsedAmountPaise = toPaise(amountText);
  const hasValidAmount = Number.isSafeInteger(parsedAmountPaise) && parsedAmountPaise > 0;

  function applyRecommendedAccount() {
    if (recommendedBank) setPaidFromLedger(recommendedBank);
    if (!advanceLedger) {
      setAdvanceLedger(defaultEmployeeAdvanceLedger(assetLedgers));
    }
    setErrors((prev) => ({ ...prev, paidFromLedgerId: '', advanceLedgerId: '' }));
  }

  function toInput(): EmployeeAdvanceInput {
    return {
      employeeId: employee?.id ?? '',
      advanceDate: toIso(advanceDate),
      purpose: purpose.trim(),
      amountPaise: toPaise(amountText),
      mode,
      reference: reference.trim(),
      paidFromLedgerId: paidFromLedger?.id ?? '',
      advanceLedgerId: advanceLedger?.id ?? '',
      departmentId: department?.id ?? null,
      projectId: project?.id ?? null,
      siteId: site?.id ?? null,
      narration: narration.trim(),
    };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = toInput();
    const fieldErrors = validateEmployeeAdvance(input);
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
      const created = await createEmployeeAdvance(company.id, input);
      navigate(`/c/${company.id}/employee-advances/${created.id}`, {
        replace: true,
        state: {
          notice: `Advance ${created.advanceNumber} issued as voucher ${created.voucher.number}.`,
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
    <Container component="main" maxWidth="md" sx={{ py: 4 }}>
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <Stack spacing={3}>
          <Box>
            <Button
              startIcon={<ArrowBackIcon />}
              onClick={() => navigate(`/c/${company.id}/employee-advances`)}
              sx={{ mb: 1 }}
            >
              All employee advances
            </Button>
            <Typography variant="overline" color="secondary" component="p">
              {company.legalName}
            </Typography>
            <Typography variant="h4" component="h1">
              Issue employee advance
            </Typography>
            <PageHelpLine />
          </Box>

          {errors.form && <Alert severity="error">{errors.form}</Alert>}

          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={2.5}>
              <FormStepBadge
                step={1}
                title="Advance details"
                subtitle="Who is getting the advance, how much, and from which bank or cash account."
              />

              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <Autocomplete
                  options={employees}
                  value={employee}
                  onChange={(_, next) => {
                    setEmployee(next);
                    setErrors((prev) => ({ ...prev, employeeId: '' }));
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
                  label="Advance date"
                  value={advanceDate}
                  onChange={(next) => {
                    setAdvanceDate(next);
                    setErrors((prev) => ({ ...prev, advanceDate: '' }));
                  }}
                  format="DD/MM/YYYY"
                  slotProps={{
                    textField: {
                      required: true,
                      error: Boolean(errors.advanceDate),
                      helperText: errors.advanceDate,
                    },
                  }}
                />
              </Stack>

              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <TextField
                  label="Purpose"
                  required
                  value={purpose}
                  onChange={(event) => {
                    setPurpose(event.target.value);
                    setErrors((prev) => ({ ...prev, purpose: '' }));
                  }}
                  error={Boolean(errors.purpose)}
                  helperText={errors.purpose || 'Reason for issuing the advance'}
                  sx={{ flexGrow: 1 }}
                />
                <TextField
                  label="Amount (₹)"
                  required
                  value={amountText}
                  onChange={(event) => {
                    setAmountText(event.target.value);
                    setErrors((prev) => ({ ...prev, amountPaise: '' }));
                  }}
                  inputProps={{ inputMode: 'decimal', style: { textAlign: 'right' } }}
                  error={Boolean(errors.amountPaise)}
                  helperText={errors.amountPaise}
                  sx={{ width: { xs: '100%', md: 200 } }}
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
                        advanceLedgerId: '',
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
                  {recommendedBank && !paidFromLedger && (
                    <Box sx={{ mt: 0.75 }}>
                      <Button size="small" variant="outlined" onClick={applyRecommendedAccount}>
                        Use recommended account
                      </Button>
                    </Box>
                  )}
                </Box>
                <Autocomplete
                  options={assetLedgers}
                  value={advanceLedger}
                  onChange={(_, next) => {
                    setAdvanceLedger(next);
                    setErrors((prev) => ({ ...prev, advanceLedgerId: '' }));
                  }}
                  getOptionLabel={(option) => option.name}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flex: 1 }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Employee advance ledger"
                      required
                      error={Boolean(errors.advanceLedgerId)}
                      helperText={
                        errors.advanceLedgerId || 'Asset ledger tracking employee advances'
                      }
                    />
                  )}
                />
              </Stack>
            </Stack>
          </Paper>

          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={2.5}>
              <FormStepBadge
                step={2}
                title="Project, site & notes"
                optional
                subtitle="Optional tags to track which site or department this advance belongs to."
              />

              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <Autocomplete
                  options={departments}
                  value={department}
                  onChange={(_, next) => setDepartment(next)}
                  getOptionLabel={dimLabel}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flex: 1 }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Department"
                      error={Boolean(errors.departmentId)}
                      helperText={errors.departmentId}
                    />
                  )}
                />
                <Autocomplete
                  options={projects}
                  value={project}
                  onChange={(_, next) => setProject(next)}
                  getOptionLabel={dimLabel}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flex: 1 }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Project"
                      error={Boolean(errors.projectId)}
                      helperText={errors.projectId}
                    />
                  )}
                />
                <Autocomplete
                  options={sites}
                  value={site}
                  onChange={(_, next) => setSite(next)}
                  getOptionLabel={dimLabel}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flex: 1 }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Site"
                      error={Boolean(errors.siteId)}
                      helperText={errors.siteId}
                    />
                  )}
                />
              </Stack>

              <TextField
                label="Narration"
                value={narration}
                onChange={(event) => setNarration(event.target.value)}
                error={Boolean(errors.narration)}
                helperText={errors.narration}
                multiline
                minRows={2}
              />
            </Stack>
          </Paper>

          <PlainMoneySummary>
            {hasValidAmount
              ? `You are issuing a ${formatPaise(parsedAmountPaise)} advance to ${employee ? partyLabel(employee) : 'the selected employee'} from ${paidFromLedger ? paidFromLedger.name : 'your chosen account'}${purpose.trim() ? ` for "${purpose.trim()}"` : ''}.`
              : 'Pick an employee, enter the advance amount, and choose which bank or cash account pays it to see a plain-English summary.'}
          </PlainMoneySummary>

          <Stack direction="row" spacing={2} sx={{ justifyContent: 'flex-end' }}>
            <Button
              variant="outlined"
              disabled={saving}
              onClick={() => navigate(`/c/${company.id}/employee-advances`)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={saving}>
              Issue advance
            </Button>
          </Stack>
        </Stack>
      </Box>
    </Container>
  );
}
