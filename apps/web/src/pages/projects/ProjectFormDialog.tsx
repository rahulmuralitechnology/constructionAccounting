import { useState, type FormEvent } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatPaise,
  parseBillingMarkupRate,
  partyLabel,
  PROJECT_BILLING_MARKUP_TYPES,
  PROJECT_COST_CATEGORIES,
  PROJECT_STATUSES,
  projectStatusLabel,
  roleLabel,
  rupeesToPaise,
  totalProjectBudgetPaise,
  validateProject,
  type IsoDate,
  type Party,
  type ProjectBillingMarkupType,
  type ProjectCostCategory,
  type ProjectDetail,
  type ProjectInput,
  type ProjectMember,
  type ProjectStatus,
} from '@ledgerworks/domain';
import { ApiError, createProject, updateProject } from '../../api';
import { QuickAddContactDialog } from '../../components/QuickAddDialogs';

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const STATUS_CHIP_COLORS: Record<ProjectStatus, 'success' | 'warning' | 'info' | 'default'> = {
  active: 'success',
  on_hold: 'warning',
  completed: 'info',
  closed: 'default',
};

export function ProjectStatusChip({
  status,
  ariaLabel,
}: {
  status: ProjectStatus;
  ariaLabel?: string;
}) {
  return (
    <Chip
      size="small"
      aria-label={ariaLabel}
      label={projectStatusLabel(status)}
      color={STATUS_CHIP_COLORS[status] ?? 'default'}
    />
  );
}

export function formatProjectDate(date: IsoDate | null | undefined): string {
  if (!date) return '—';
  const parsed = dayjs(date);
  return parsed.isValid() ? parsed.format('DD/MM/YYYY') : date;
}

interface DraftSiteRow {
  key: number;
  code: string;
  name: string;
  location: string;
  managerUserId: string;
  status: ProjectStatus;
}

type CategoryTextState = Record<ProjectCostCategory, string>;

const emptyBudgetStrings = (): CategoryTextState => ({
  labour: '',
  subcontractor: '',
  material: '',
  equipment: '',
  travel: '',
  other: '',
});

const paiseToInputString = (amountPaise: number): string =>
  amountPaise > 0 ? (amountPaise / 100).toFixed(2).replace(/\.00$/, '') : '';

const toNullableIso = (value: Dayjs | null): IsoDate | null =>
  value && value.isValid() ? (value.format('YYYY-MM-DD') as IsoDate) : null;

const parseOptionalRupees = (text: string): number =>
  text.trim() === '' ? 0 : rupeesToPaise(text);

export function ProjectFormDialog({
  companyId,
  open,
  project,
  customers,
  people,
  onClose,
  onSaved,
}: {
  companyId: string;
  open: boolean;
  project?: ProjectDetail | null;
  customers: Party[];
  people: ProjectMember[];
  onClose: () => void;
  onSaved: (saved: ProjectDetail) => void;
}) {
  const [saving, setSaving] = useState(false);

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="md">
      {open && (
        <ProjectFormContent
          key={`${project?.id ?? 'new'}-${project?.updatedAt ?? ''}`}
          companyId={companyId}
          project={project ?? null}
          customers={customers}
          people={people}
          saving={saving}
          setSaving={setSaving}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </Dialog>
  );
}

function ProjectFormContent({
  companyId,
  project,
  customers,
  people,
  saving,
  setSaving,
  onClose,
  onSaved,
}: {
  companyId: string;
  project: ProjectDetail | null;
  customers: Party[];
  people: ProjectMember[];
  saving: boolean;
  setSaving: (next: boolean) => void;
  onClose: () => void;
  onSaved: (saved: ProjectDetail) => void;
}) {
  const isEdit = Boolean(project);

  const [code, setCode] = useState(project?.code ?? '');
  const [name, setName] = useState(project?.name ?? '');
  const [status, setStatus] = useState<ProjectStatus>(project?.status ?? 'active');
  const [client, setClient] = useState<Party | null>(
    () => customers.find((party) => party.id === project?.clientId) ?? null,
  );
  const [newClients, setNewClients] = useState<Party[]>([]);
  const [quickClientOpen, setQuickClientOpen] = useState(false);
  const clientOptions = [...newClients, ...customers];
  const [location, setLocation] = useState(project?.location ?? '');
  const [managerUserId, setManagerUserId] = useState(project?.managerUserId ?? '');
  const [contractValue, setContractValue] = useState(
    project ? paiseToInputString(project.contractValuePaise) : '',
  );
  const [billingMarkupType, setBillingMarkupType] = useState<ProjectBillingMarkupType>(
    project?.billingMarkupType ?? 'none',
  );
  const [billingMarkupRate, setBillingMarkupRate] = useState(
    project?.billingMarkupRateBp ? String(project.billingMarkupRateBp / 100) : '',
  );
  const [billingMarkupFixed, setBillingMarkupFixed] = useState(
    project?.billingMarkupFixedPaise ? paiseToInputString(project.billingMarkupFixedPaise) : '',
  );
  const [startDate, setStartDate] = useState<Dayjs | null>(
    project?.startDate ? dayjs(project.startDate) : null,
  );
  const [endDate, setEndDate] = useState<Dayjs | null>(
    project?.endDate ? dayjs(project.endDate) : null,
  );
  const [notes, setNotes] = useState(project?.notes ?? '');
  const [budgetText, setBudgetText] = useState<CategoryTextState>(() =>
    project
      ? {
          labour: paiseToInputString(project.budgets.labour),
          subcontractor: paiseToInputString(project.budgets.subcontractor),
          material: paiseToInputString(project.budgets.material),
          equipment: paiseToInputString(project.budgets.equipment),
          travel: paiseToInputString(project.budgets.travel),
          other: paiseToInputString(project.budgets.other),
        }
      : emptyBudgetStrings(),
  );
  const [sites, setSites] = useState<DraftSiteRow[]>([]);
  const [nextSiteKey, setNextSiteKey] = useState(1);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const parsedBudgets: Record<ProjectCostCategory, number> = {
    labour: parseOptionalRupees(budgetText.labour),
    subcontractor: parseOptionalRupees(budgetText.subcontractor),
    material: parseOptionalRupees(budgetText.material),
    equipment: parseOptionalRupees(budgetText.equipment),
    travel: parseOptionalRupees(budgetText.travel),
    other: parseOptionalRupees(budgetText.other),
  };
  const liveTotalBudgetPaise = totalProjectBudgetPaise(parsedBudgets);

  function handleAddSiteRow() {
    setSites((prev) => [
      ...prev,
      {
        key: nextSiteKey,
        code: '',
        name: '',
        location: '',
        managerUserId: '',
        status: 'active',
      },
    ]);
    setNextSiteKey((prev) => prev + 1);
  }

  function updateSiteRow(key: number, patch: Partial<DraftSiteRow>) {
    setSites((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function removeSiteRow(key: number) {
    setSites((prev) => prev.filter((row) => row.key !== key));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invalidStart = startDate !== null && !startDate.isValid();
    const invalidEnd = endDate !== null && !endDate.isValid();
    if (invalidStart || invalidEnd) {
      setErrors({
        ...(invalidStart ? { startDate: 'Enter a valid start date.' } : {}),
        ...(invalidEnd ? { endDate: 'Enter a valid end date.' } : {}),
      });
      return;
    }

    const input: ProjectInput = {
      code,
      name,
      status,
      clientId: client?.id ?? null,
      location,
      managerUserId: managerUserId || null,
      contractValuePaise: parseOptionalRupees(contractValue),
      billingMarkupType,
      billingMarkupRateBp:
        billingMarkupType === 'percent' ? parseBillingMarkupRate(billingMarkupRate) : 0,
      billingMarkupFixedPaise:
        billingMarkupType === 'fixed' ? parseOptionalRupees(billingMarkupFixed) : 0,
      startDate: toNullableIso(startDate),
      endDate: toNullableIso(endDate),
      notes,
      budgets: parsedBudgets,
      ...(!isEdit && sites.length > 0
        ? {
            sites: sites.map((site) => ({
              code: site.code,
              name: site.name,
              location: site.location,
              managerUserId: site.managerUserId || null,
              status: site.status,
            })),
          }
        : {}),
    };

    const clientErrors = validateProject(input);
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const saved = project
        ? await updateProject(companyId, project.id, input)
        : await createProject(companyId, input);
      onSaved(saved);
    } catch (caught) {
      setErrors(
        caught instanceof ApiError
          ? { ...caught.fieldErrors, form: caught.message }
          : { form: UNREACHABLE_MESSAGE },
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Box component="form" onSubmit={handleSubmit} noValidate>
      <DialogTitle>{isEdit ? 'Edit project' : 'New project'}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={3}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}

          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 4 }}>
              <TextField
                label="Project code"
                name="code"
                required
                autoFocus={!isEdit}
                fullWidth
                value={code}
                onChange={(event) => setCode(event.target.value)}
                error={Boolean(errors.code)}
                helperText={errors.code ?? 'For example PUNE-T1'}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 5 }}>
              <TextField
                label="Project name"
                name="name"
                required
                fullWidth
                value={name}
                onChange={(event) => setName(event.target.value)}
                error={Boolean(errors.name)}
                helperText={errors.name}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 3 }}>
              <TextField
                select
                label="Status"
                fullWidth
                value={status}
                onChange={(event) => setStatus(event.target.value as ProjectStatus)}
                error={Boolean(errors.status)}
                helperText={errors.status}
              >
                {PROJECT_STATUSES.map((option) => (
                  <MenuItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuItem>
                ))}
              </TextField>
            </Grid>

            <Grid size={{ xs: 12, sm: 6 }}>
              <Autocomplete
                options={clientOptions}
                value={client}
                onChange={(_, next) => setClient(next)}
                noOptionsText={
                  <Button
                    size="small"
                    startIcon={<AddIcon />}
                    onClick={() => setQuickClientOpen(true)}
                  >
                    New client
                  </Button>
                }
                getOptionLabel={partyLabel}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Client"
                    error={Boolean(errors.clientId)}
                    helperText={errors.clientId}
                  />
                )}
              />
              <Button
                size="small"
                startIcon={<AddIcon />}
                onClick={() => setQuickClientOpen(true)}
                sx={{ mt: 0.5 }}
              >
                New client
              </Button>
              {/* Stop the quick-add form's submit bubbling (via the portal) into the project form. */}
              <Box component="span" onSubmit={(event) => event.stopPropagation()}>
                <QuickAddContactDialog
                  open={quickClientOpen}
                  companyId={companyId}
                  defaultType="customer"
                  onClose={() => setQuickClientOpen(false)}
                  onCreated={(party) => {
                    setNewClients((prev) => [party, ...prev]);
                    setClient(party);
                    setQuickClientOpen(false);
                  }}
                />
              </Box>
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField
                label="Location"
                fullWidth
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                error={Boolean(errors.location)}
                helperText={errors.location}
              />
            </Grid>

            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField
                select
                label="Project manager"
                fullWidth
                value={managerUserId}
                onChange={(event) => setManagerUserId(event.target.value)}
                error={Boolean(errors.managerUserId)}
                helperText={errors.managerUserId}
              >
                <MenuItem value="">Unassigned</MenuItem>
                {people.map((person) => (
                  <MenuItem key={person.userId} value={person.userId}>
                    {person.displayName} ({roleLabel(person.role)})
                  </MenuItem>
                ))}
              </TextField>
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField
                label="Contract value (₹)"
                fullWidth
                value={contractValue}
                onChange={(event) => setContractValue(event.target.value)}
                slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
                error={Boolean(errors.contractValuePaise)}
                helperText={errors.contractValuePaise}
              />
            </Grid>

            <Grid size={{ xs: 12, sm: 6 }}>
              <DatePicker
                label="Start date"
                value={startDate}
                onChange={setStartDate}
                format="DD/MM/YYYY"
                slotProps={{
                  field: { clearable: true },
                  textField: {
                    fullWidth: true,
                    error: Boolean(errors.startDate),
                    helperText: errors.startDate,
                  },
                }}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <DatePicker
                label="End date"
                value={endDate}
                onChange={setEndDate}
                format="DD/MM/YYYY"
                slotProps={{
                  field: { clearable: true },
                  textField: {
                    fullWidth: true,
                    error: Boolean(errors.endDate),
                    helperText: errors.endDate,
                  },
                }}
              />
            </Grid>

            <Grid size={{ xs: 12 }}>
              <TextField
                label="Notes"
                fullWidth
                multiline
                minRows={2}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                error={Boolean(errors.notes)}
                helperText={errors.notes}
              />
            </Grid>
          </Grid>

          <Divider />

          <Box aria-label="Cost-plus billing terms">
            <Stack spacing={1.5}>
              <Box>
                <Typography variant="subtitle1" component="h3">
                  Cost-plus billing terms
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Configure an optional percentage or fixed markup added before GST when billing
                  recoverable project costs.
                </Typography>
              </Box>
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    select
                    label="Billing markup"
                    fullWidth
                    value={billingMarkupType}
                    onChange={(event) => {
                      const next = event.target.value as ProjectBillingMarkupType;
                      setBillingMarkupType(next);
                      setErrors((prev) => ({
                        ...prev,
                        billingMarkupType: '',
                        billingMarkupRateBp: '',
                        billingMarkupFixedPaise: '',
                      }));
                    }}
                    error={Boolean(errors.billingMarkupType)}
                    helperText={errors.billingMarkupType}
                  >
                    {PROJECT_BILLING_MARKUP_TYPES.map((option) => (
                      <MenuItem key={option.value} value={option.value}>
                        {option.label}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>
                {billingMarkupType === 'percent' && (
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField
                      label="Markup percentage (%)"
                      required
                      fullWidth
                      value={billingMarkupRate}
                      onChange={(event) => setBillingMarkupRate(event.target.value)}
                      slotProps={{
                        htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                      }}
                      error={Boolean(errors.billingMarkupRateBp)}
                      helperText={
                        errors.billingMarkupRateBp ??
                        'Applied on pre-tax recoverable costs before GST (e.g. 10).'
                      }
                    />
                  </Grid>
                )}
                {billingMarkupType === 'fixed' && (
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <TextField
                      label="Fixed markup amount (₹)"
                      required
                      fullWidth
                      value={billingMarkupFixed}
                      onChange={(event) => setBillingMarkupFixed(event.target.value)}
                      slotProps={{
                        htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                      }}
                      error={Boolean(errors.billingMarkupFixedPaise)}
                      helperText={
                        errors.billingMarkupFixedPaise ??
                        'Added to pre-tax recoverable costs before GST.'
                      }
                    />
                  </Grid>
                )}
              </Grid>
            </Stack>
          </Box>

          <Divider />

          <Box aria-label="Budget by cost category">
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              sx={{ justifyContent: 'space-between', alignItems: { sm: 'baseline' }, mb: 2 }}
            >
              <Typography variant="subtitle1" component="h3">
                Budget by cost category
              </Typography>
              <Typography variant="body2" color="text.secondary" aria-label="Total project budget">
                Total budget: <strong>{formatPaise(liveTotalBudgetPaise)}</strong>
              </Typography>
            </Stack>

            <Grid container spacing={2}>
              {PROJECT_COST_CATEGORIES.map(({ value: category, label }) => {
                const fieldKey = `budgets.${category}`;
                return (
                  <Grid key={category} size={{ xs: 12, sm: 4 }}>
                    <TextField
                      label={`${label} budget (₹)`}
                      fullWidth
                      value={budgetText[category]}
                      onChange={(event) =>
                        setBudgetText((prev) => ({ ...prev, [category]: event.target.value }))
                      }
                      slotProps={{
                        htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                      }}
                      error={Boolean(errors[fieldKey])}
                      helperText={errors[fieldKey]}
                    />
                  </Grid>
                );
              })}
            </Grid>
          </Box>

          {!isEdit && (
            <>
              <Divider />
              <Box aria-label="Initial project sites">
                <Stack
                  direction="row"
                  spacing={2}
                  sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}
                >
                  <Box>
                    <Typography variant="subtitle1" component="h3">
                      Project sites
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Add work sites under this project now or later from the project page.
                    </Typography>
                  </Box>
                  <Button
                    type="button"
                    variant="outlined"
                    size="small"
                    startIcon={<AddIcon />}
                    onClick={handleAddSiteRow}
                  >
                    Add site
                  </Button>
                </Stack>

                {sites.length > 0 && (
                  <Stack spacing={2}>
                    {sites.map((site, index) => {
                      const codeErr = errors[`sites.${index}.code`];
                      const nameErr = errors[`sites.${index}.name`];
                      const locationErr = errors[`sites.${index}.location`];
                      const managerErr = errors[`sites.${index}.managerUserId`];
                      return (
                        <Paper
                          key={site.key}
                          variant="outlined"
                          aria-label={`Site ${index + 1}`}
                          sx={{ p: 2 }}
                        >
                          <Stack spacing={2}>
                            <Stack
                              direction="row"
                              sx={{ justifyContent: 'space-between', alignItems: 'center' }}
                            >
                              <Typography variant="subtitle2">Site {index + 1}</Typography>
                              <IconButton
                                size="small"
                                aria-label={`Remove site ${index + 1}`}
                                onClick={() => removeSiteRow(site.key)}
                              >
                                <DeleteOutlineIcon fontSize="small" />
                              </IconButton>
                            </Stack>
                            <Grid container spacing={2}>
                              <Grid size={{ xs: 12, sm: 4 }}>
                                <TextField
                                  label="Site code"
                                  required
                                  fullWidth
                                  value={site.code}
                                  onChange={(event) =>
                                    updateSiteRow(site.key, { code: event.target.value })
                                  }
                                  error={Boolean(codeErr)}
                                  helperText={codeErr}
                                />
                              </Grid>
                              <Grid size={{ xs: 12, sm: 8 }}>
                                <TextField
                                  label="Site name"
                                  required
                                  fullWidth
                                  value={site.name}
                                  onChange={(event) =>
                                    updateSiteRow(site.key, { name: event.target.value })
                                  }
                                  error={Boolean(nameErr)}
                                  helperText={nameErr}
                                />
                              </Grid>
                              <Grid size={{ xs: 12, sm: 5 }}>
                                <TextField
                                  label="Site location"
                                  fullWidth
                                  value={site.location}
                                  onChange={(event) =>
                                    updateSiteRow(site.key, { location: event.target.value })
                                  }
                                  error={Boolean(locationErr)}
                                  helperText={locationErr}
                                />
                              </Grid>
                              <Grid size={{ xs: 12, sm: 4 }}>
                                <TextField
                                  select
                                  label="Site manager"
                                  fullWidth
                                  value={site.managerUserId}
                                  onChange={(event) =>
                                    updateSiteRow(site.key, {
                                      managerUserId: event.target.value,
                                    })
                                  }
                                  error={Boolean(managerErr)}
                                  helperText={managerErr}
                                >
                                  <MenuItem value="">Unassigned</MenuItem>
                                  {people.map((person) => (
                                    <MenuItem key={person.userId} value={person.userId}>
                                      {person.displayName} ({roleLabel(person.role)})
                                    </MenuItem>
                                  ))}
                                </TextField>
                              </Grid>
                              <Grid size={{ xs: 12, sm: 3 }}>
                                <TextField
                                  select
                                  label="Site status"
                                  fullWidth
                                  value={site.status}
                                  onChange={(event) =>
                                    updateSiteRow(site.key, {
                                      status: event.target.value as ProjectStatus,
                                    })
                                  }
                                >
                                  {PROJECT_STATUSES.map((option) => (
                                    <MenuItem key={option.value} value={option.value}>
                                      {option.label}
                                    </MenuItem>
                                  ))}
                                </TextField>
                              </Grid>
                            </Grid>
                          </Stack>
                        </Paper>
                      );
                    })}
                  </Stack>
                )}
              </Box>
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" variant="contained" disabled={saving}>
          {isEdit ? 'Save changes' : 'Create project'}
        </Button>
      </DialogActions>
    </Box>
  );
}
