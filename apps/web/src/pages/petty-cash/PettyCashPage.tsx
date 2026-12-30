import { useMemo, useState } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  canManagePettyCashFund,
  formatIsoDate,
  formatPaise,
  isPettyCashLedger,
  partyLabel,
  pettyCashCustodianLabel,
  rupeesToPaise,
  validatePettyCashFund,
  type CompanySummary,
  type DimensionValue,
  type Ledger,
  type Party,
  type PettyCashFundInput,
  type PettyCashFundSummary,
  type Project,
} from '@ledgerworks/domain';
import { ApiError, createPettyCashFund } from '../../api';
import {
  NO_CASH_BANK_LEDGER_TEXT,
  filterCashAndBankLedgers,
} from '../../components/defaultLedgers';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { EmptyStateCard } from '../../components/EmptyStateCard';
import { SpendingChooserStrip } from '../../components/SpendingChooserStrip';
import { CompanyHeader } from '../company/CompanyHeader';

export interface PettyCashData {
  company: CompanySummary;
  funds: PettyCashFundSummary[];
  employees: Party[];
  assetLedgers: Ledger[];
  departments: DimensionValue[];
  projects: Project[];
  sites: DimensionValue[];
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

function SummaryStat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h5" component="p" aria-label={label}>
        {value}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {hint}
      </Typography>
    </Box>
  );
}

export function PettyCashPage() {
  const { company, funds, employees, assetLedgers, departments, projects, sites } =
    useLoaderData() as PettyCashData;
  const { syncStatus, isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const [custodianFilter, setCustodianFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [creatingFund, setCreatingFund] = useState(false);

  const canManage = canManagePettyCashFund(company.role);

  const filteredFunds = useMemo(
    () =>
      funds.filter((fund) => {
        if (custodianFilter !== 'all' && fund.custodianId !== custodianFilter) return false;
        if (statusFilter === 'active' && !fund.active) return false;
        if (statusFilter === 'inactive' && fund.active) return false;
        return true;
      }),
    [funds, custodianFilter, statusFilter],
  );

  const summaryTotals = useMemo(() => {
    const activeFunds = filteredFunds.filter((f) => f.active);
    return {
      activeCount: activeFunds.length,
      totalAuthorizedFloatPaise: activeFunds.reduce((sum, f) => sum + f.authorizedFloatPaise, 0),
      totalExpectedCashPaise: activeFunds.reduce((sum, f) => sum + f.expectedBalancePaise, 0),
    };
  }, [filteredFunds]);

  const columns: GridColDef<PettyCashFundSummary>[] = [
    { field: 'name', headerName: 'Fund', flex: 1, minWidth: 180 },
    {
      field: 'custodian',
      headerName: 'Custodian',
      width: 190,
      valueGetter: (_value, row) => pettyCashCustodianLabel(row),
    },
    { field: 'ledgerName', headerName: 'Petty cash ledger', width: 175 },
    {
      field: 'authorizedFloatPaise',
      headerName: 'Authorized float',
      width: 150,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'expectedBalancePaise',
      headerName: 'Expected balance',
      width: 190,
      type: 'number',
      renderCell: ({ row }) =>
        row.expectedBalancePaise < 0 ? (
          <Stack
            direction="row"
            spacing={0.75}
            sx={{ alignItems: 'center', justifyContent: 'flex-end', width: '100%' }}
          >
            <Typography variant="body2" color="error.main" sx={{ fontWeight: 600 }}>
              {formatPaise(row.expectedBalancePaise)}
            </Typography>
            <Chip size="small" color="error" variant="outlined" label="Due" />
          </Stack>
        ) : (
          formatPaise(row.expectedBalancePaise)
        ),
    },
    {
      field: 'imprestTopUpNeededPaise',
      headerName: 'Top-up needed',
      width: 145,
      type: 'number',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'lastReconciledDate',
      headerName: 'Last reconciled',
      width: 140,
      valueGetter: (_value, row) =>
        row.lastReconciledDate ? formatIsoDate(row.lastReconciledDate) : 'Not reconciled',
    },
    {
      field: 'active',
      headerName: 'Status',
      width: 110,
      renderCell: ({ value }) => (
        <Chip
          size="small"
          color={value ? 'success' : 'default'}
          variant={value ? 'filled' : 'outlined'}
          label={value ? 'Active' : 'Inactive'}
        />
      ),
    },
  ];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Petty cash"
          actions={
            canManage ? (
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                disabled={Boolean(syncStatus?.offline) || isOfflineReadOnly}
                onClick={() => setCreatingFund(true)}
              >
                New petty cash fund
              </Button>
            ) : undefined
          }
        />

        <SpendingChooserStrip companyId={company.id} current="petty_cash" />

        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
            <SummaryStat
              label="Active petty cash funds"
              value={String(summaryTotals.activeCount)}
              hint={`${filteredFunds.length} fund${filteredFunds.length === 1 ? '' : 's'} shown`}
            />
            <SummaryStat
              label="Total authorized float"
              value={formatPaise(summaryTotals.totalAuthorizedFloatPaise)}
              hint="Target imprest float across active funds"
            />
            <SummaryStat
              label="Total expected cash"
              value={formatPaise(summaryTotals.totalExpectedCashPaise)}
              hint="Live book cash expected across active funds"
            />
          </Stack>
        </Paper>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            select
            size="small"
            label="Filter by custodian"
            value={custodianFilter}
            onChange={(event) => setCustodianFilter(event.target.value)}
            sx={{ minWidth: { sm: 240 } }}
          >
            <MenuItem value="all">All custodians</MenuItem>
            {employees.map((employee) => (
              <MenuItem key={employee.id} value={employee.id}>
                {partyLabel(employee)}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            select
            size="small"
            label="Filter by status"
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value as 'all' | 'active' | 'inactive')
            }
            sx={{ minWidth: { sm: 200 } }}
          >
            <MenuItem value="all">All statuses</MenuItem>
            <MenuItem value="active">Active</MenuItem>
            <MenuItem value="inactive">Inactive</MenuItem>
          </TextField>
        </Stack>

        <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
          <DataGrid
            aria-label="Petty cash funds"
            rows={filteredFunds}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={filteredFunds.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/petty-cash/${row.id}`)}
            slots={{
              noRowsOverlay: () =>
                funds.length > 0 ? (
                  <EmptyStateCard
                    title="No matching petty cash funds."
                    description="Try clearing the custodian or status filter above."
                  />
                ) : (
                  <EmptyStateCard
                    title="No petty cash funds configured yet."
                    description="Create a site or office cash box with a custodian and float limit to track small daily cash payouts."
                    example="e.g. Site A Petty Cash Box with ₹20,000 float"
                    actionLabel={canManage ? 'Create your first petty cash fund' : undefined}
                    actionDisabled={Boolean(syncStatus?.offline) || isOfflineReadOnly}
                    onAction={() => setCreatingFund(true)}
                    helpTo={`/help?companyId=${company.id}&guide=cashier-petty-cash`}
                  />
                ),
            }}
            sx={{
              border: 0,
              '--DataGrid-overlayHeight': '240px',
              '& .MuiDataGrid-row': { cursor: 'pointer' },
            }}
          />
        </Paper>
      </Stack>

      {creatingFund && (
        <NewPettyCashFundDialog
          companyId={company.id}
          existingFunds={funds}
          employees={employees.filter((e) => e.active)}
          assetLedgers={assetLedgers}
          departments={departments}
          projects={projects}
          sites={sites}
          onClose={() => setCreatingFund(false)}
          onCreated={(fundId) => {
            setCreatingFund(false);
            navigate(`/c/${company.id}/petty-cash/${fundId}`, {
              state: { notice: 'Petty cash fund created.' },
            });
          }}
        />
      )}
    </Container>
  );
}

function NewPettyCashFundDialog({
  companyId,
  existingFunds,
  employees,
  assetLedgers,
  departments,
  projects,
  sites,
  onClose,
  onCreated,
}: {
  companyId: string;
  existingFunds: PettyCashFundSummary[];
  employees: Party[];
  assetLedgers: Ledger[];
  departments: DimensionValue[];
  projects: Project[];
  sites: DimensionValue[];
  onClose: () => void;
  onCreated: (fundId: string) => void;
}) {
  const availableLedgers = useMemo(() => filterCashAndBankLedgers(assetLedgers), [assetLedgers]);
  const usedLedgerIds = useMemo(
    () => new Set(existingFunds.map((f) => f.ledgerId)),
    [existingFunds],
  );
  const defaultUnusedPettyLedger = useMemo(
    () => availableLedgers.find((l) => isPettyCashLedger(l) && !usedLedgerIds.has(l.id)) ?? null,
    [availableLedgers, usedLedgerIds],
  );

  const [name, setName] = useState('');
  const [custodian, setCustodian] = useState<Party | null>(null);
  const [ledgerMode, setLedgerMode] = useState<'create' | 'link'>(() =>
    defaultUnusedPettyLedger ? 'link' : 'create',
  );
  const [ledger, setLedger] = useState<Ledger | null>(defaultUnusedPettyLedger);
  const [floatText, setFloatText] = useState('');
  const [allowOverspend, setAllowOverspend] = useState(false);
  const [department, setDepartment] = useState<DimensionValue | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [site, setSite] = useState<DimensionValue | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function handleSave() {
    const parsedFloat = floatText.trim() ? rupeesToPaise(floatText) : 0;
    const isAutoCreate = ledgerMode === 'create';
    const input: PettyCashFundInput = {
      name: name.trim(),
      custodianId: custodian?.id ?? '',
      ledgerId: isAutoCreate ? '' : (ledger?.id ?? ''),
      createLedger: isAutoCreate,
      authorizedFloatPaise: parsedFloat,
      allowOverspend,
      departmentId: department?.id ?? null,
      projectId: project?.id ?? null,
      siteId: site?.id ?? null,
    };

    const fieldErrors = validatePettyCashFund(input, {
      custodian: custodian ?? undefined,
      ledger: isAutoCreate ? undefined : (ledger ?? undefined),
      existingNames: existingFunds.map((f) => f.name),
    });
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setBusy(true);
    setErrors({});
    try {
      const created = await createPettyCashFund(companyId, input);
      onCreated(created.id);
    } catch (err) {
      setErrors(
        err instanceof ApiError ? { ...err.fieldErrors, form: err.message } : { form: UNREACHABLE },
      );
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      aria-labelledby="new-petty-cash-fund-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="new-petty-cash-fund-title">New petty cash fund</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            Assign a petty cash asset ledger and employee or site supervisor custodian with an
            authorized imprest float. Multiple holders can share one Petty Cash control ledger.
          </DialogContentText>

          <TextField
            label="Fund name"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={Boolean(errors.name)}
            helperText={errors.name ?? 'For example, Head Office Petty Cash or Ravi — Site A'}
          />

          <Autocomplete
            options={employees}
            value={custodian}
            onChange={(_event, next) => setCustodian(next)}
            getOptionLabel={(option) => partyLabel(option)}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Custodian"
                required
                error={Boolean(errors.custodianId)}
                helperText={
                  errors.custodianId ?? 'Employee or site supervisor holding this petty cash'
                }
              />
            )}
          />

          <Stack spacing={1.5}>
            <TextField
              select
              label="Ledger mode"
              value={ledgerMode}
              onChange={(event) => {
                const nextMode = event.target.value as 'create' | 'link';
                setLedgerMode(nextMode);
                if (nextMode === 'link' && !ledger) {
                  setLedger(
                    defaultUnusedPettyLedger ??
                      availableLedgers.find((l) => isPettyCashLedger(l)) ??
                      null,
                  );
                }
                setErrors((current) => {
                  const copy = { ...current };
                  delete copy.ledgerId;
                  return copy;
                });
              }}
              fullWidth
            >
              <MenuItem value="create">Create dedicated petty cash ledger automatically</MenuItem>
              <MenuItem value="link" disabled={availableLedgers.length === 0}>
                Link existing cash or petty cash ledger
                {availableLedgers.length === 0 ? ' (none available)' : ''}
              </MenuItem>
            </TextField>

            {ledgerMode === 'create' && (
              <Typography variant="caption" color="text.secondary">
                A dedicated petty cash ledger and Cash &amp; Bank account will be created
                automatically so this fund appears in Cash Position and Transfer Funds.
              </Typography>
            )}
          </Stack>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            {ledgerMode === 'link' && (
              <Autocomplete
                options={availableLedgers}
                noOptionsText={NO_CASH_BANK_LEDGER_TEXT}
                value={ledger}
                onChange={(_event, next) => setLedger(next)}
                getOptionLabel={(option) => option.name}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                sx={{ flex: 1 }}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Petty cash ledger"
                    required
                    error={Boolean(errors.ledgerId)}
                    helperText={
                      errors.ledgerId ??
                      'Multiple holders can share one Petty Cash control ledger.'
                    }
                  />
                )}
              />
            )}
            <TextField
              label="Authorized float (₹)"
              required
              value={floatText}
              onChange={(event) => setFloatText(event.target.value)}
              error={Boolean(errors.authorizedFloatPaise)}
              helperText={errors.authorizedFloatPaise}
              sx={{ width: ledgerMode === 'link' ? { sm: 210 } : undefined, flex: ledgerMode === 'create' ? 1 : undefined }}
            />
          </Stack>

          <FormControlLabel
            control={
              <Switch
                checked={allowOverspend}
                onChange={(event) => setAllowOverspend(event.target.checked)}
              />
            }
            label="Allow overspend (track due to holder)"
          />

          {(projects.length > 0 || sites.length > 0 || departments.length > 0) && (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              {projects.length > 0 && (
                <Autocomplete
                  options={projects}
                  value={project}
                  onChange={(_event, next) => setProject(next)}
                  getOptionLabel={(option) => option.name}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flex: 1 }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Default project"
                      error={Boolean(errors.projectId)}
                      helperText={errors.projectId}
                    />
                  )}
                />
              )}
              {sites.length > 0 && (
                <Autocomplete
                  options={sites}
                  value={site}
                  onChange={(_event, next) => setSite(next)}
                  getOptionLabel={(option) => `${option.code} · ${option.name}`}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flex: 1 }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Default site"
                      error={Boolean(errors.siteId)}
                      helperText={errors.siteId}
                    />
                  )}
                />
              )}
              {departments.length > 0 && (
                <Autocomplete
                  options={departments}
                  value={department}
                  onChange={(_event, next) => setDepartment(next)}
                  getOptionLabel={(option) => `${option.code} · ${option.name}`}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flex: 1 }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Default department"
                      error={Boolean(errors.departmentId)}
                      helperText={errors.departmentId}
                    />
                  )}
                />
              )}
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void handleSave()} disabled={busy}>
          Create petty cash fund
        </Button>
      </DialogActions>
    </Dialog>
  );
}
