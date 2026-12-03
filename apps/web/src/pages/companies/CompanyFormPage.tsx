import { useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { useLoaderData, useLocation, useNavigate, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Grid from '@mui/material/Grid';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField, { type TextFieldProps } from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import {
  CURRENCIES,
  EMPTY_COMPANY,
  ENTITY_TYPES,
  INDIAN_STATES,
  MONTHS,
  normalizeCompanyInput,
  validateCompany,
  type AuditEntry,
  type Company,
  type CompanyField,
  type CompanyFieldErrors,
  type CompanyInput,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import { ApiError, createCompany, setCompanyActive, updateCompany } from '../../api';
import { PageHelpLine } from '../../components/PageHelpLine';

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

function toInput(company: Company): CompanyInput {
  const keys = Object.keys(EMPTY_COMPANY) as CompanyField[];
  return Object.fromEntries(keys.map((key) => [key, company[key]])) as unknown as CompanyInput;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: 3 }}>
      <Typography variant="h6" component="h2" sx={{ mb: 2 }}>
        {title}
      </Typography>
      <Grid container spacing={2}>
        {children}
      </Grid>
    </Paper>
  );
}

/** Create (no loader data) or edit (loader returns the company) a company profile. */
export function CompanyFormPage() {
  const data = useLoaderData() as CompanyData | undefined;
  // Remount when moving between companies (or from "new" to the created one) to reset the form.
  return (
    <CompanyForm key={data?.company.id ?? 'new'} existing={data?.company} history={data?.history} />
  );
}

export interface CompanyData {
  company: Company;
  history: AuditEntry[];
}

function CompanyForm({
  existing,
  history,
}: {
  existing: Company | undefined;
  history: AuditEntry[] | undefined;
}) {
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const location = useLocation();
  const [company, setCompany] = useState<Company | undefined>(existing);
  const [values, setValues] = useState<CompanyInput>(existing ? toInput(existing) : EMPTY_COMPANY);
  const [errors, setErrors] = useState<CompanyFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(
    (location.state as { created?: boolean } | null)?.created ? 'Company created.' : null,
  );
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);

  const isNew = !company;
  const inactive = company?.status === 'inactive';

  function update(field: CompanyField) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      const value = field === 'fyStartMonth' ? Number(event.target.value) : event.target.value;
      setValues((current) => ({ ...current, [field]: value }));
      setErrors((current) => ({ ...current, [field]: undefined }));
    };
  }

  function field(name: CompanyField, label: string, props: TextFieldProps = {}) {
    return (
      <TextField
        fullWidth
        {...props}
        label={label}
        name={name}
        value={values[name]}
        onChange={update(name)}
        error={Boolean(errors[name])}
        helperText={errors[name] ?? props.helperText}
      />
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = normalizeCompanyInput(values);
    const problems = validateCompany(input);
    setValues(input);
    setErrors(problems);
    if (Object.keys(problems).length > 0) {
      setFormError('Check the highlighted fields.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      if (isNew) {
        const created = await createCompany(input);
        navigate(`/companies/${created.id}`, { replace: true, state: { created: true } });
        return;
      }
      setCompany(await updateCompany(company.id, input));
      await revalidator.revalidate();
      setNotice('Company details saved.');
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors(error.fieldErrors as CompanyFieldErrors);
        setFormError(error.message);
      } else {
        setFormError(UNREACHABLE_MESSAGE);
      }
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(active: boolean) {
    if (!company) return;
    setConfirmDeactivate(false);
    setSaving(true);
    setFormError(null);
    try {
      setCompany(await setCompanyActive(company.id, active));
      await revalidator.revalidate();
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : UNREACHABLE_MESSAGE);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Container component="main" maxWidth="md" sx={{ py: 4 }}>
      <Stack component="form" spacing={3} onSubmit={handleSubmit} noValidate>
        <Box>
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate('/companies')}
            sx={{ mb: 1 }}
          >
            All companies
          </Button>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
            sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}
          >
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Typography variant="h4" component="h1">
                {isNew ? 'New company' : company.legalName}
              </Typography>
              {company && (
                <Chip
                  label={inactive ? 'Inactive' : 'Active'}
                  color={inactive ? 'default' : 'success'}
                  size="small"
                />
              )}
            </Stack>
            {company && (
              <Button
                variant="contained"
                endIcon={<OpenInNewIcon />}
                onClick={() => navigate(`/c/${company.id}/overview`)}
              >
                Open company overview
              </Button>
            )}
          </Stack>
          <PageHelpLine />
        </Box>

        {notice === 'Company created.' && company && (
          <Alert
            severity="success"
            action={
              <Button
                color="inherit"
                size="small"
                onClick={() => navigate(`/c/${company.id}/overview`)}
              >
                Open company overview
              </Button>
            }
          >
            Company created with starter Accounts, GST slabs (0%–28%), common TDS sections, expense
            categories, and current financial year ready to use.
          </Alert>
        )}

        {inactive && (
          <Alert
            severity="warning"
            action={
              <Button color="inherit" size="small" onClick={() => changeStatus(true)}>
                Reactivate
              </Button>
            }
          >
            This company is inactive. Its records are kept but no new transactions can be entered.
          </Alert>
        )}
        {formError && <Alert severity="error">{formError}</Alert>}

        <Section title="Company">
          <Grid size={{ xs: 12, sm: 4 }}>
            {field('code', 'Company code', {
              required: true,
              helperText: 'Short code used in document numbers, e.g. LWC.',
              slotProps: { htmlInput: { maxLength: 10 } },
            })}
          </Grid>
          <Grid size={{ xs: 12, sm: 8 }}>
            {field('legalName', 'Legal name', { required: true })}
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>{field('tradeName', 'Trade name')}</Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            {field('entityType', 'Type of entity', {
              select: true,
              children: ENTITY_TYPES.map((type) => (
                <MenuItem key={type.value} value={type.value}>
                  {type.label}
                </MenuItem>
              )),
            })}
          </Grid>
        </Section>

        <Section title="Registered address">
          <Grid size={12}>{field('addressLine1', 'Address line 1', { required: true })}</Grid>
          <Grid size={12}>{field('addressLine2', 'Address line 2')}</Grid>
          <Grid size={{ xs: 12, sm: 5 }}>{field('city', 'City', { required: true })}</Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            {field('stateCode', 'State', {
              required: true,
              select: true,
              children: INDIAN_STATES.map((state) => (
                <MenuItem key={state.code} value={state.code}>
                  {state.name}
                </MenuItem>
              )),
            })}
          </Grid>
          <Grid size={{ xs: 12, sm: 3 }}>
            {field('pincode', 'PIN code', {
              required: true,
              slotProps: { htmlInput: { inputMode: 'numeric', maxLength: 6 } },
            })}
          </Grid>
        </Section>

        <Section title="Tax and registration">
          <Grid size={{ xs: 12, sm: 6 }}>
            {field('pan', 'PAN', { slotProps: { htmlInput: { maxLength: 10 } } })}
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            {field('gstin', 'GSTIN', { slotProps: { htmlInput: { maxLength: 15 } } })}
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>{field('cin', 'CIN or LLPIN')}</Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            {field('tan', 'TAN', { slotProps: { htmlInput: { maxLength: 10 } } })}
          </Grid>
        </Section>

        <Section title="Contact">
          <Grid size={{ xs: 12, sm: 4 }}>{field('contactName', 'Contact person')}</Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            {field('contactEmail', 'Contact email', { type: 'email' })}
          </Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            {field('contactPhone', 'Contact phone', { type: 'tel' })}
          </Grid>
        </Section>

        <Section title="Accounting">
          {isNew && (
            <Grid size={12}>
              <Alert severity="info" variant="outlined">
                Ready-to-use Indian construction defaults are applied automatically: starter
                Accounts (Chart of Accounts), GST slabs (0%, 5%, 12%, 18%, 28%), common TDS
                sections (194C, 194J, 194I, 194H, 194Q), standard expense categories, current
                financial year, and voucher numbering.
              </Alert>
            </Grid>
          )}
          <Grid size={{ xs: 12, sm: 6 }}>
            {field('currency', 'Currency', {
              select: true,
              children: CURRENCIES.map((currency) => (
                <MenuItem key={currency.code} value={currency.code}>
                  {currency.label}
                </MenuItem>
              )),
            })}
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            {field('fyStartMonth', 'Financial year starts in', {
              select: true,
              children: MONTHS.map((month, index) => (
                <MenuItem key={month} value={index + 1}>
                  {month}
                </MenuItem>
              )),
            })}
          </Grid>
        </Section>

        <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'space-between' }}>
          <Stack direction="row" spacing={1.5}>
            <Button type="submit" variant="contained" disabled={saving}>
              {isNew ? 'Create company' : 'Save changes'}
            </Button>
            <Button onClick={() => navigate('/companies')} disabled={saving}>
              Cancel
            </Button>
          </Stack>
          {company && !inactive && (
            <Button color="error" onClick={() => setConfirmDeactivate(true)} disabled={saving}>
              Deactivate company
            </Button>
          )}
        </Stack>
      </Stack>

      {history && (
        <Box sx={{ mt: 3 }}>
          <RecordHistory entries={history} />
        </Box>
      )}

      <Dialog open={confirmDeactivate} onClose={() => setConfirmDeactivate(false)}>
        <DialogTitle>Deactivate {company?.legalName}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Its books and records are kept, but no new transactions can be entered until it is
            reactivated.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDeactivate(false)}>Cancel</Button>
          <Button color="error" variant="contained" onClick={() => changeStatus(false)}>
            Deactivate
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={notice !== null}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}
