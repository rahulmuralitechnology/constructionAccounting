import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link as RouterLink, useLoaderData, useRevalidator } from 'react-router';
import type { Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import EditIcon from '@mui/icons-material/Edit';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  can,
  formatIsoDate,
  formatPaise,
  formatTdsRate,
  parseTdsRate,
  partyLabel,
  rupeesToPaise,
  TDS_SECTIONS,
  tdsSectionConfigLabel,
  validateTdsSectionConfig,
  type AuditEntry,
  type CompanySummary,
  type Party,
  type PartyTdsSummaryReport,
  type PartyTdsSummaryRow,
  type TaxSignoffState,
  type TdsBillRegisterRow,
  type TdsSectionConfig,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  createTdsSection,
  getPartyTdsSummary,
  getTdsSectionHistory,
  seedDefaultTdsSections,
  updateTdsSection,
} from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { CompanyHeader } from '../company/CompanyHeader';
import { UnsyncedReportBanner } from '../reports/UnsyncedReportBanner';
import { TaxSignoffBanner } from './TaxSignoffBanner';
import { TaxSignoffSection } from './TaxSignoffSection';

export interface TdsPageData {
  company: CompanySummary;
  sections: TdsSectionConfig[];
  parties: Party[];
  summary: PartyTdsSummaryReport;
  taxSignoff?: TaxSignoffState | null;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';
const toIso = (value: Dayjs | null) => (value && value.isValid() ? value.format('YYYY-MM-DD') : '');
const rupeesText = (paise: number) =>
  paise === 0 ? '0' : (paise / 100).toFixed(2).replace(/\.00$/, '');

export function TdsPage() {
  const {
    company,
    sections,
    parties,
    summary: initialSummary,
    taxSignoff: initialSignoff = null,
  } = useLoaderData() as TdsPageData;
  const revalidator = useRevalidator();
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const canCreate = !isOfflineReadOnly && can(company.role, 'accounting', 'create');
  const canEdit = !isOfflineReadOnly && can(company.role, 'accounting', 'edit');

  const [signoff, setSignoff] = useState<TaxSignoffState | null>(initialSignoff);
  useEffect(() => {
    setSignoff(initialSignoff);
  }, [initialSignoff]);

  const [tab, setTab] = useState<'sections' | 'summary'>('sections');
  const [selectedId, setSelectedId] = useState<string | null>(() => sections[0]?.id ?? null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<TdsSectionConfig | null>(null);
  const [history, setHistory] = useState<AuditEntry[]>([]);
  const [seeding, setSeeding] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Summary filters & live report state
  const [summary, setSummary] = useState<PartyTdsSummaryReport>(initialSummary);
  const [fromDate, setFromDate] = useState<Dayjs | null>(null);
  const [toDate, setToDate] = useState<Dayjs | null>(null);
  const [sectionFilter, setSectionFilter] = useState('');
  const [partyFilter, setPartyFilter] = useState('');
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  useEffect(() => {
    setSummary(initialSummary);
  }, [initialSummary]);

  const selected = useMemo(
    () => sections.find((s) => s.id === selectedId) ?? sections[0] ?? null,
    [sections, selectedId],
  );

  useEffect(() => {
    if (!selected) {
      setHistory([]);
      return;
    }
    let cancelled = false;
    void getTdsSectionHistory(company.id, selected.id)
      .then((entries) => {
        if (!cancelled) setHistory(entries);
      })
      .catch(() => {
        if (!cancelled) setHistory([]);
      });
    return () => {
      cancelled = true;
    };
  }, [company.id, selected]);

  useEffect(() => {
    if (tab !== 'summary') return;
    let cancelled = false;
    setLoadingSummary(true);
    setSummaryError(null);
    void getPartyTdsSummary(company.id, {
      from: toIso(fromDate) || undefined,
      to: toIso(toDate) || undefined,
      partyId: partyFilter || undefined,
      section: sectionFilter || undefined,
    })
      .then((report) => {
        if (!cancelled) setSummary(report);
      })
      .catch((failure) => {
        if (!cancelled) {
          setSummaryError(failure instanceof ApiError ? failure.message : UNREACHABLE);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSummary(false);
      });
    return () => {
      cancelled = true;
    };
  }, [company.id, tab, fromDate, toDate, partyFilter, sectionFilter]);

  async function handleSeedDefaults() {
    setSeeding(true);
    setActionError(null);
    try {
      const result = await seedDefaultTdsSections(company.id);
      if (result.sections[0]) setSelectedId(result.sections[0].id);
      setNotice(
        result.seededCount > 0
          ? `Loaded ${result.seededCount} statutory TDS section${result.seededCount === 1 ? '' : 's'}.`
          : 'All statutory default TDS sections are already configured.',
      );
      await revalidator.revalidate();
    } catch (failure) {
      setActionError(failure instanceof ApiError ? failure.message : UNREACHABLE);
    } finally {
      setSeeding(false);
    }
  }

  const handleToggleActive = useCallback(
    async (config: TdsSectionConfig) => {
      setTogglingId(config.id);
      setActionError(null);
      try {
        const updated = await updateTdsSection(company.id, config.id, { active: !config.active });
        setNotice(`${updated.section} ${updated.active ? 'reactivated' : 'deactivated'}.`);
        await revalidator.revalidate();
      } catch (failure) {
        setActionError(failure instanceof ApiError ? failure.message : UNREACHABLE);
      } finally {
        setTogglingId(null);
      }
    },
    [company.id, revalidator],
  );

  const sectionColumns = useMemo<GridColDef<TdsSectionConfig>[]>(
    () => [
      { field: 'section', headerName: 'Section', width: 120 },
      { field: 'description', headerName: 'Description', flex: 1, minWidth: 220 },
      {
        field: 'rateBp',
        headerName: 'Rate',
        width: 110,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatTdsRate(value),
      },
      {
        field: 'singleBillThresholdPaise',
        headerName: 'Single bill threshold',
        width: 180,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => (value > 0 ? formatPaise(value) : 'None'),
      },
      {
        field: 'annualThresholdPaise',
        headerName: 'Annual FY threshold',
        width: 180,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => (value > 0 ? formatPaise(value) : 'None'),
      },
      {
        field: 'active',
        headerName: 'Status',
        width: 110,
        renderCell: ({ row }) => (
          <Chip
            size="small"
            label={row.active ? 'Active' : 'Inactive'}
            color={row.active ? 'success' : 'default'}
            variant={row.active ? 'outlined' : 'filled'}
          />
        ),
      },
      ...(canEdit
        ? [
            {
              field: 'actions',
              headerName: 'Actions',
              width: 210,
              sortable: false,
              filterable: false,
              renderCell: ({ row }: { row: TdsSectionConfig }) => (
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', height: '100%' }}>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<EditIcon />}
                    onClick={(event) => {
                      event.stopPropagation();
                      setSelectedId(row.id);
                      setEditing(row);
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    color={row.active ? 'warning' : 'success'}
                    disabled={togglingId === row.id}
                    onClick={(event) => {
                      event.stopPropagation();
                      void handleToggleActive(row);
                    }}
                  >
                    {row.active ? 'Deactivate' : 'Reactivate'}
                  </Button>
                </Stack>
              ),
            } satisfies GridColDef<TdsSectionConfig>,
          ]
        : []),
    ],
    [canEdit, handleToggleActive, togglingId],
  );

  const partySummaryColumns = useMemo<GridColDef<PartyTdsSummaryRow>[]>(
    () => [
      { field: 'partyLabel', headerName: 'Party', flex: 1.4, minWidth: 220 },
      {
        field: 'partyPan',
        headerName: 'PAN',
        width: 140,
        valueFormatter: (value: string) => value || '—',
      },
      {
        field: 'sections',
        headerName: 'Section(s)',
        width: 140,
        valueGetter: (_value, row) => row.sections.join(', '),
      },
      {
        field: 'billCount',
        headerName: 'Bills',
        width: 90,
        type: 'number',
        align: 'right',
        headerAlign: 'right',
      },
      {
        field: 'totalGrossSubtotalPaise',
        headerName: 'Gross amount',
        width: 160,
        type: 'number',
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatPaise(value),
      },
      {
        field: 'effectiveRateBp',
        headerName: 'Effective rate',
        width: 130,
        type: 'number',
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatTdsRate(value),
      },
      {
        field: 'totalTdsPaise',
        headerName: 'Total TDS deducted',
        width: 170,
        type: 'number',
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatPaise(value),
      },
      {
        field: 'totalNetPayablePaise',
        headerName: 'Net payable',
        width: 160,
        type: 'number',
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatPaise(value),
      },
    ],
    [],
  );

  const registerColumns = useMemo<GridColDef<TdsBillRegisterRow>[]>(
    () => [
      {
        field: 'invoiceDate',
        headerName: 'Invoice date',
        width: 130,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      {
        field: 'supplierInvoiceNumber',
        headerName: 'Bill #',
        width: 160,
        renderCell: ({ row }) => (
          <Link component={RouterLink} to={`/c/${company.id}/bills/${row.billId}`}>
            {row.supplierInvoiceNumber}
          </Link>
        ),
      },
      { field: 'partyLabel', headerName: 'Party', flex: 1.3, minWidth: 200 },
      { field: 'tdsSection', headerName: 'Section', width: 110 },
      {
        field: 'tdsRateBp',
        headerName: 'Rate',
        width: 100,
        type: 'number',
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatTdsRate(value),
      },
      {
        field: 'subtotalPaise',
        headerName: 'Gross amount',
        width: 160,
        type: 'number',
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatPaise(value),
      },
      {
        field: 'tdsPaise',
        headerName: 'TDS deducted',
        width: 160,
        type: 'number',
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatPaise(value),
      },
      {
        field: 'netPayablePaise',
        headerName: 'Net payable',
        width: 160,
        type: 'number',
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatPaise(value),
      },
    ],
    [company.id],
  );

  const filterSectionOptions = useMemo(() => {
    const codes = new Set<string>(TDS_SECTIONS.map((s) => s.value));
    for (const s of sections) codes.add(s.section);
    return [...codes].sort();
  }, [sections]);

  const billableParties = useMemo(
    () =>
      parties.filter((p) =>
        ['supplier', 'subcontractor', 'labour_contractor', 'other'].includes(p.type),
      ),
    [parties],
  );

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="TDS & Summaries"
          subtitle="Tax deducted at source rates, thresholds, and contact-wise totals"
          actions={
            tab === 'sections' && canCreate ? (
              <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }}>
                <Button
                  variant="outlined"
                  startIcon={<AutoFixHighIcon />}
                  disabled={seeding}
                  onClick={() => void handleSeedDefaults()}
                >
                  Load statutory defaults
                </Button>
                <Button
                  variant="contained"
                  startIcon={<AddIcon />}
                  onClick={() => setCreating(true)}
                >
                  Add TDS section
                </Button>
              </Stack>
            ) : undefined
          }
        />

        <TaxSignoffBanner company={company} signoff={signoff} onSignedOff={setSignoff} />

        <Tabs
          value={tab}
          onChange={(_, next: 'sections' | 'summary') => setTab(next)}
          aria-label="TDS views"
          variant="scrollable"
          scrollButtons="auto"
          allowScrollButtonsMobile
        >
          <Tab label="TDS sections & thresholds" value="sections" />
          <Tab label="Party-wise TDS summary" value="summary" />
        </Tabs>

        {actionError && <Alert severity="error">{actionError}</Alert>}

        {tab === 'sections' && (
          <>
            {sections.length === 0 ? (
              <Paper variant="outlined" sx={{ p: 4 }}>
                <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
                  <Typography variant="h6" component="h2">
                    No TDS sections configured yet
                  </Typography>
                  <Typography color="text.secondary">
                    Configure TDS sections with statutory deduction rates and single-bill or
                    financial-year thresholds. Supplier bills automatically trigger TDS when a
                    threshold is crossed.
                  </Typography>
                </Stack>
              </Paper>
            ) : (
              <>
                <Paper variant="outlined">
                  <DataGrid
                    aria-label="TDS sections"
                    rows={sections}
                    columns={sectionColumns}
                    disableVirtualization
                    autoHeight
                    hideFooter={sections.length <= 25}
                    disableRowSelectionOnClick
                    onRowClick={(params) => setSelectedId(String(params.id))}
                    sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
                  />
                </Paper>
                {selected && (
                  <Paper variant="outlined" sx={{ p: 3 }}>
                    <Stack spacing={2}>
                      <Typography variant="h6" component="h2">
                        {tdsSectionConfigLabel(selected)}
                      </Typography>
                      <RecordHistory entries={history} />
                    </Stack>
                  </Paper>
                )}
              </>
            )}
          </>
        )}

        {tab === 'summary' && (
          <Stack spacing={3}>
            <UnsyncedReportBanner companyId={company.id} />
            <Paper variant="outlined" sx={{ p: 2.5 }}>
              <Stack
                direction={{ xs: 'column', md: 'row' }}
                spacing={2}
                sx={{ alignItems: { md: 'center' }, flexWrap: 'wrap' }}
                useFlexGap
              >
                <DatePicker
                  label="From date"
                  value={fromDate}
                  onChange={setFromDate}
                  format="DD/MM/YYYY"
                  slotProps={{ textField: { size: 'small', sx: { minWidth: 165 } } }}
                />
                <DatePicker
                  label="To date"
                  value={toDate}
                  onChange={setToDate}
                  format="DD/MM/YYYY"
                  slotProps={{ textField: { size: 'small', sx: { minWidth: 165 } } }}
                />
                <TextField
                  select
                  size="small"
                  label="Section"
                  value={sectionFilter}
                  onChange={(event) => setSectionFilter(event.target.value)}
                  sx={{ minWidth: 150 }}
                >
                  <MenuItem value="">All sections</MenuItem>
                  {filterSectionOptions.map((code) => (
                    <MenuItem key={code} value={code}>
                      {code}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  select
                  size="small"
                  label="Party"
                  value={partyFilter}
                  onChange={(event) => setPartyFilter(event.target.value)}
                  sx={{ minWidth: { xs: 0, sm: 220 }, flexGrow: 1 }}
                >
                  <MenuItem value="">All parties</MenuItem>
                  {billableParties.map((party) => (
                    <MenuItem key={party.id} value={party.id}>
                      {partyLabel(party)}
                    </MenuItem>
                  ))}
                </TextField>
                <Button
                  size="small"
                  onClick={() => {
                    setFromDate(null);
                    setToDate(null);
                    setSectionFilter('');
                    setPartyFilter('');
                  }}
                >
                  Reset filters
                </Button>
              </Stack>
            </Paper>

            {summaryError && <Alert severity="error">{summaryError}</Alert>}

            <Grid container spacing={2} aria-label="TDS summary totals">
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <Paper variant="outlined" sx={{ p: 2.5 }}>
                  <Typography variant="body2" color="text.secondary">
                    Total bills with TDS
                  </Typography>
                  <Typography
                    variant="h5"
                    component="p"
                    aria-label="Total bills with TDS"
                    sx={{ fontWeight: 600, mt: 0.5 }}
                  >
                    {summary.totals.billCount}
                  </Typography>
                </Paper>
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <Paper variant="outlined" sx={{ p: 2.5 }}>
                  <Typography variant="body2" color="text.secondary">
                    Gross subject to TDS
                  </Typography>
                  <Typography
                    variant="h5"
                    component="p"
                    aria-label="Gross subject to TDS"
                    sx={{ fontWeight: 600, mt: 0.5 }}
                  >
                    {formatPaise(summary.totals.totalGrossSubtotalPaise)}
                  </Typography>
                </Paper>
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <Paper variant="outlined" sx={{ p: 2.5 }}>
                  <Typography variant="body2" color="text.secondary">
                    Total TDS deducted
                  </Typography>
                  <Typography
                    variant="h5"
                    component="p"
                    aria-label="Total TDS deducted"
                    sx={{ fontWeight: 600, mt: 0.5 }}
                  >
                    {formatPaise(summary.totals.totalTdsPaise)}
                  </Typography>
                </Paper>
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <Paper variant="outlined" sx={{ p: 2.5 }}>
                  <Typography variant="body2" color="text.secondary">
                    Net payable after TDS
                  </Typography>
                  <Typography
                    variant="h5"
                    component="p"
                    aria-label="Net payable after TDS"
                    sx={{ fontWeight: 600, mt: 0.5 }}
                  >
                    {formatPaise(summary.totals.totalNetPayablePaise)}
                  </Typography>
                </Paper>
              </Grid>
            </Grid>

            <Paper variant="outlined">
              <DataGrid
                aria-label="Party-wise TDS summary"
                rows={summary.partyRows}
                getRowId={(row) => row.partyId}
                columns={partySummaryColumns}
                loading={loadingSummary}
                disableVirtualization
                autoHeight
                hideFooter={summary.partyRows.length <= 25}
                disableRowSelectionOnClick
                localeText={{ noRowsLabel: 'No posted bills with TDS match these filters.' }}
                sx={{ border: 0 }}
              />
            </Paper>

            <Box>
              <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
                Deducted bills
              </Typography>
              <Paper variant="outlined">
                <DataGrid
                  aria-label="TDS deducted bills"
                  rows={summary.bills}
                  columns={registerColumns}
                  loading={loadingSummary}
                  disableVirtualization
                  autoHeight
                  hideFooter={summary.bills.length <= 25}
                  disableRowSelectionOnClick
                  localeText={{ noRowsLabel: 'No posted bills with TDS match these filters.' }}
                  sx={{ border: 0 }}
                />
              </Paper>
            </Box>
          </Stack>
        )}

        <TaxSignoffSection company={company} signoff={signoff} onSignedOff={setSignoff} />
      </Stack>

      {(creating || editing) && (
        <TdsSectionDialog
          companyId={company.id}
          existing={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={(saved, isEdit) => {
            setCreating(false);
            setEditing(null);
            setSelectedId(saved.id);
            setNotice(
              isEdit
                ? `Updated TDS section ${saved.section}.`
                : `Configured TDS section ${saved.section}.`,
            );
            void revalidator.revalidate();
          }}
        />
      )}

      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}

function TdsSectionDialog({
  companyId,
  existing,
  onClose,
  onSaved,
}: {
  companyId: string;
  existing: TdsSectionConfig | null;
  onClose: () => void;
  onSaved: (saved: TdsSectionConfig, isEdit: boolean) => void;
}) {
  const isEdit = Boolean(existing);
  const [section, setSection] = useState(existing?.section ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [ratePercent, setRatePercent] = useState(() =>
    existing ? String(existing.rateBp / 100) : '',
  );
  const [singleThreshold, setSingleThreshold] = useState(() =>
    existing ? rupeesText(existing.singleBillThresholdPaise) : '0',
  );
  const [annualThreshold, setAnnualThreshold] = useState(() =>
    existing ? rupeesText(existing.annualThresholdPaise) : '0',
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const rateBp = parseTdsRate(ratePercent);
    const singleBillThresholdPaise = singleThreshold.trim() ? rupeesToPaise(singleThreshold) : 0;
    const annualThresholdPaise = annualThreshold.trim() ? rupeesToPaise(annualThreshold) : 0;

    const input = {
      section: section.trim().toUpperCase(),
      description: description.trim(),
      rateBp,
      singleBillThresholdPaise,
      annualThresholdPaise,
    };
    const localErrors = validateTdsSectionConfig(input);
    if (Object.keys(localErrors).length > 0) {
      setErrors(localErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    setError(null);
    try {
      const saved = existing
        ? await updateTdsSection(companyId, existing.id, input)
        : await createTdsSection(companyId, input);
      onSaved(saved, isEdit);
    } catch (failure) {
      if (failure instanceof ApiError) {
        setErrors(failure.fieldErrors);
        setError(Object.keys(failure.fieldErrors).length === 0 ? failure.message : null);
      } else {
        setError(UNREACHABLE);
      }
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>
          {isEdit ? `Edit TDS section · ${existing!.section}` : 'Add TDS section'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField
              label="Section code"
              required
              fullWidth
              value={section}
              onChange={(event) => setSection(event.target.value.toUpperCase())}
              error={Boolean(errors.section)}
              helperText={errors.section ?? 'Income-tax section code, e.g. 194C, 194J, 194O.'}
            />
            <TextField
              label="Description"
              required
              fullWidth
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              error={Boolean(errors.description)}
              helperText={errors.description ?? 'e.g. Contractors and subcontractors'}
            />
            <TextField
              label="Rate (%)"
              required
              fullWidth
              value={ratePercent}
              onChange={(event) => setRatePercent(event.target.value)}
              placeholder="e.g. 2 or 0.1"
              error={Boolean(errors.rateBp)}
              helperText={errors.rateBp ?? 'Withheld on the taxable amount before GST.'}
              slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
            />
            <TextField
              label="Single bill threshold (₹)"
              required
              fullWidth
              value={singleThreshold}
              onChange={(event) => setSingleThreshold(event.target.value)}
              error={Boolean(errors.singleBillThresholdPaise)}
              helperText={
                errors.singleBillThresholdPaise ??
                'Triggers when a single bill exceeds this amount (0 to disable).'
              }
              slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
            />
            <TextField
              label="Annual FY threshold (₹)"
              required
              fullWidth
              value={annualThreshold}
              onChange={(event) => setAnnualThreshold(event.target.value)}
              error={Boolean(errors.annualThresholdPaise)}
              helperText={
                errors.annualThresholdPaise ??
                'Triggers when cumulative party bills in the financial year exceed this amount (0 to disable).'
              }
              slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {isEdit ? 'Save changes' : 'Create section'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
