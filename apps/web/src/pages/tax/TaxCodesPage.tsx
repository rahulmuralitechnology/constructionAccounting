import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLoaderData, useRevalidator } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  can,
  formatIsoDate,
  formatTaxRateBp,
  parseTaxRatePercent,
  resolveEffectiveTaxRate,
  TAX_TYPES,
  taxCodeLabel,
  taxTypeLabel,
  todayInIndia,
  type AuditEntry,
  type CompanySummary,
  type TaxCode,
  type TaxCodeRate,
  type TaxSignoffState,
  type TaxType,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  addTaxCodeRate,
  ApiError,
  createTaxCode,
  getTaxCodeHistory,
  updateTaxCode,
} from '../../api';
import { CompanyHeader } from '../company/CompanyHeader';
import { TaxSignoffBanner } from './TaxSignoffBanner';
import { TaxSignoffSection } from './TaxSignoffSection';

export interface TaxCodesData {
  company: CompanySummary;
  taxCodes: TaxCode[];
  taxSignoff?: TaxSignoffState | null;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const toIso = (value: Dayjs | null) => (value && value.isValid() ? value.format('YYYY-MM-DD') : '');

const percentFromBpInput = (bp: number | null | undefined) =>
  bp === null || bp === undefined ? '' : String(bp / 100);

function rateStatus(
  rate: TaxCodeRate,
  effectiveId: string | null,
  today: string,
): { label: string; color: 'primary' | 'info' | 'default'; variant: 'filled' | 'outlined' } {
  if (rate.id === effectiveId) {
    return { label: 'Current', color: 'primary', variant: 'filled' };
  }
  if (rate.effectiveFrom > today) {
    return { label: 'Scheduled', color: 'info', variant: 'outlined' };
  }
  return { label: 'Historical', color: 'default', variant: 'outlined' };
}

export function TaxCodesPage() {
  const { company, taxCodes, taxSignoff: initialSignoff = null } = useLoaderData() as TaxCodesData;
  const revalidator = useRevalidator();
  const canCreate = can(company.role, 'accounting', 'create');
  const canEdit = can(company.role, 'accounting', 'edit');

  const [signoff, setSignoff] = useState<TaxSignoffState | null>(initialSignoff);
  useEffect(() => {
    setSignoff(initialSignoff);
  }, [initialSignoff]);

  const [selectedId, setSelectedId] = useState<string | null>(() => taxCodes[0]?.id ?? null);
  const [creating, setCreating] = useState(false);
  const [addingRateFor, setAddingRateFor] = useState<TaxCode | null>(null);
  const [editing, setEditing] = useState<TaxCode | null>(null);
  const [history, setHistory] = useState<AuditEntry[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);

  const selected = useMemo(
    () => taxCodes.find((tc) => tc.id === selectedId) ?? taxCodes[0] ?? null,
    [taxCodes, selectedId],
  );

  useEffect(() => {
    if (!selected) {
      setHistory([]);
      return;
    }
    let cancelled = false;
    void getTaxCodeHistory(company.id, selected.id)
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

  const today = todayInIndia();
  const activeEffectiveId = selected
    ? (resolveEffectiveTaxRate(selected.rates, today)?.id ?? null)
    : null;

  const columns = useMemo<GridColDef<TaxCode>[]>(
    () => [
      { field: 'code', headerName: 'Code', width: 150 },
      { field: 'name', headerName: 'Name', flex: 1, minWidth: 200 },
      {
        field: 'taxType',
        headerName: 'Type',
        width: 110,
        renderCell: ({ row }) => (
          <Chip size="small" label={taxTypeLabel(row.taxType)} variant="outlined" />
        ),
      },
      {
        field: 'currentRateBp',
        headerName: 'Current rate',
        width: 140,
        align: 'right',
        headerAlign: 'right',
        renderCell: ({ row }) =>
          row.currentRateBp !== null ? formatTaxRateBp(row.currentRateBp) : 'Scheduled',
      },
      {
        field: 'rates',
        headerName: 'Rates',
        width: 90,
        align: 'right',
        headerAlign: 'right',
        valueGetter: (_value, row) => row.rates.length,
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
              width: 170,
              sortable: false,
              filterable: false,
              renderCell: ({ row }: { row: TaxCode }) => (
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', height: '100%' }}>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={(event) => {
                      event.stopPropagation();
                      setSelectedId(row.id);
                      setAddingRateFor(row);
                    }}
                  >
                    Add rate
                  </Button>
                </Stack>
              ),
            } satisfies GridColDef<TaxCode>,
          ]
        : []),
    ],
    [canEdit],
  );

  async function handleToggleActive(taxCode: TaxCode) {
    setToggling(true);
    setActionError(null);
    try {
      const updated = await updateTaxCode(company.id, taxCode.id, { active: !taxCode.active });
      setNotice(`${taxCodeLabel(updated)} ${updated.active ? 'reactivated' : 'deactivated'}.`);
      await revalidator.revalidate();
    } catch (failure) {
      setActionError(failure instanceof ApiError ? failure.message : UNREACHABLE);
    } finally {
      setToggling(false);
    }
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Tax codes"
          actions={
            canCreate && (
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>
                New tax code
              </Button>
            )
          }
        />

        <TaxSignoffBanner company={company} signoff={signoff} onSignedOff={setSignoff} />

        {actionError && <Alert severity="error">{actionError}</Alert>}

        {taxCodes.length === 0 ? (
          <Paper variant="outlined" sx={{ p: 4 }}>
            <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
              <Typography variant="h6" component="h2">
                No tax codes configured yet
              </Typography>
              <Typography color="text.secondary">
                Create tax codes with effective-dated rates and assign defaults to items, ledgers,
                or parties so documents automatically apply the right rate for their date.
              </Typography>
            </Stack>
          </Paper>
        ) : (
          <>
            <Paper variant="outlined">
              <DataGrid
                aria-label="Tax codes"
                rows={taxCodes}
                columns={columns}
                disableVirtualization
                autoHeight
                hideFooter={taxCodes.length <= 25}
                disableRowSelectionOnClick
                onRowClick={(params) => setSelectedId(String(params.id))}
                sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
              />
            </Paper>

            {selected && (
              <Paper
                variant="outlined"
                component="section"
                aria-labelledby="selected-tax-code"
                sx={{ p: 3 }}
              >
                <Stack spacing={2.5}>
                  <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={1.5}
                    sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
                  >
                    <Stack spacing={0.5}>
                      <Stack
                        direction="row"
                        spacing={1}
                        sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                      >
                        <Typography id="selected-tax-code" variant="h6" component="h2">
                          {taxCodeLabel(selected)}
                        </Typography>
                        <Chip
                          size="small"
                          label={taxTypeLabel(selected.taxType)}
                          variant="outlined"
                        />
                        <Chip
                          size="small"
                          label={selected.active ? 'Active' : 'Inactive'}
                          color={selected.active ? 'success' : 'default'}
                          variant={selected.active ? 'outlined' : 'filled'}
                        />
                      </Stack>
                      {selected.description && (
                        <Typography variant="body2" color="text.secondary">
                          {selected.description}
                        </Typography>
                      )}
                    </Stack>
                    {canEdit && (
                      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                        <Button
                          variant="contained"
                          size="small"
                          startIcon={<AddIcon />}
                          onClick={() => setAddingRateFor(selected)}
                        >
                          Add effective rate
                        </Button>
                        <Button
                          variant="outlined"
                          size="small"
                          startIcon={<EditIcon />}
                          onClick={() => setEditing(selected)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="outlined"
                          size="small"
                          color={selected.active ? 'warning' : 'success'}
                          disabled={toggling}
                          onClick={() => handleToggleActive(selected)}
                        >
                          {selected.active ? 'Deactivate' : 'Reactivate'}
                        </Button>
                      </Stack>
                    )}
                  </Stack>

                  <Box>
                    <Typography variant="subtitle2" sx={{ mb: 1 }}>
                      Rate schedule
                    </Typography>
                    <TableContainer>
                      <Table size="small" aria-label={`Rate schedule for ${selected.code}`}>
                        <TableHead>
                          <TableRow>
                            <TableCell>Effective from</TableCell>
                            <TableCell align="right">Rate</TableCell>
                            <TableCell>Status</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {selected.rates.map((rate) => {
                            const badge = rateStatus(rate, activeEffectiveId, today);
                            return (
                              <TableRow key={rate.id} selected={rate.id === activeEffectiveId}>
                                <TableCell>{formatIsoDate(rate.effectiveFrom)}</TableCell>
                                <TableCell
                                  align="right"
                                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {formatTaxRateBp(rate.rateBp)}
                                </TableCell>
                                <TableCell>
                                  <Chip
                                    size="small"
                                    label={badge.label}
                                    color={badge.color}
                                    variant={badge.variant}
                                  />
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Box>

                  <RecordHistory entries={history} />
                </Stack>
              </Paper>
            )}
          </>
        )}

        <TaxSignoffSection company={company} signoff={signoff} onSignedOff={setSignoff} />
      </Stack>

      {creating && (
        <NewTaxCodeDialog
          companyId={company.id}
          onClose={() => setCreating(false)}
          onCreated={(created) => {
            setCreating(false);
            setSelectedId(created.id);
            setNotice(`Tax code ${taxCodeLabel(created)} created.`);
            void revalidator.revalidate();
          }}
        />
      )}

      {addingRateFor && (
        <AddEffectiveRateDialog
          companyId={company.id}
          taxCode={addingRateFor}
          onClose={() => setAddingRateFor(null)}
          onAdded={(updated) => {
            setAddingRateFor(null);
            setSelectedId(updated.id);
            setNotice(`New rate added for ${updated.code}.`);
            void revalidator.revalidate();
          }}
        />
      )}

      {editing && (
        <EditTaxCodeDialog
          companyId={company.id}
          taxCode={editing}
          onClose={() => setEditing(null)}
          onSaved={(updated) => {
            setEditing(null);
            setSelectedId(updated.id);
            setNotice(`Updated ${taxCodeLabel(updated)}.`);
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

function NewTaxCodeDialog({
  companyId,
  onClose,
  onCreated,
}: {
  companyId: string;
  onClose: () => void;
  onCreated: (created: TaxCode) => void;
}) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [taxType, setTaxType] = useState<TaxType>('gst');
  const [description, setDescription] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState<Dayjs | null>(() => dayjs(todayInIndia()));
  const [ratePercent, setRatePercent] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    setError(null);
    const rateBp = parseTaxRatePercent(ratePercent);
    try {
      const created = await createTaxCode(companyId, {
        code,
        name,
        taxType,
        description,
        effectiveFrom: toIso(effectiveFrom),
        rateBp,
      });
      onCreated(created);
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
        <DialogTitle>New tax code</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField
              label="Code"
              required
              fullWidth
              value={code}
              onChange={(event) => setCode(event.target.value)}
              error={Boolean(errors.code)}
              helperText={errors.code ?? 'Short uppercase code, e.g. GST-MAT or GST-18.'}
            />
            <TextField
              label="Name"
              required
              fullWidth
              value={name}
              onChange={(event) => setName(event.target.value)}
              error={Boolean(errors.name)}
              helperText={errors.name}
            />
            <TextField
              label="Tax type"
              select
              required
              fullWidth
              value={taxType}
              onChange={(event) => setTaxType(event.target.value as TaxType)}
              error={Boolean(errors.taxType)}
              helperText={errors.taxType}
            >
              {TAX_TYPES.map((t) => (
                <MenuItem key={t.value} value={t.value}>
                  {t.label}
                </MenuItem>
              ))}
            </TextField>
            <DatePicker
              label="Effective from"
              value={effectiveFrom}
              onChange={setEffectiveFrom}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  required: true,
                  fullWidth: true,
                  error: Boolean(errors.effectiveFrom),
                  helperText: errors.effectiveFrom,
                },
              }}
            />
            <TextField
              label="Rate (%)"
              required
              fullWidth
              value={ratePercent}
              onChange={(event) => setRatePercent(event.target.value)}
              placeholder="e.g. 18 or 12.5"
              error={Boolean(errors.rateBp)}
              helperText={errors.rateBp}
              slotProps={{ htmlInput: { style: { textAlign: 'right' } } }}
            />
            <TextField
              label="Description"
              fullWidth
              multiline
              minRows={2}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              error={Boolean(errors.description)}
              helperText={errors.description}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Create tax code
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function AddEffectiveRateDialog({
  companyId,
  taxCode,
  onClose,
  onAdded,
}: {
  companyId: string;
  taxCode: TaxCode;
  onClose: () => void;
  onAdded: (updated: TaxCode) => void;
}) {
  const [effectiveFrom, setEffectiveFrom] = useState<Dayjs | null>(() => dayjs(todayInIndia()));
  const [ratePercent, setRatePercent] = useState(() => percentFromBpInput(taxCode.currentRateBp));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    setError(null);
    const rateBp = parseTaxRatePercent(ratePercent);
    try {
      const updated = await addTaxCodeRate(companyId, taxCode.id, {
        effectiveFrom: toIso(effectiveFrom),
        rateBp,
      });
      onAdded(updated);
    } catch (failure) {
      if (failure instanceof ApiError) {
        setErrors(failure.fieldErrors);
        setError(failure.message);
      } else {
        setError(UNREACHABLE);
      }
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>Add effective rate · {taxCode.code}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <DatePicker
              label="Effective from"
              value={effectiveFrom}
              onChange={setEffectiveFrom}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  required: true,
                  fullWidth: true,
                  error: Boolean(errors.effectiveFrom),
                  helperText:
                    errors.effectiveFrom ??
                    'Applies only to documents dated on or after this date.',
                },
              }}
            />
            <TextField
              label="New rate (%)"
              required
              fullWidth
              value={ratePercent}
              onChange={(event) => setRatePercent(event.target.value)}
              placeholder="e.g. 18 or 12.5"
              error={Boolean(errors.rateBp)}
              helperText={errors.rateBp}
              slotProps={{ htmlInput: { style: { textAlign: 'right' } } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Save rate
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function EditTaxCodeDialog({
  companyId,
  taxCode,
  onClose,
  onSaved,
}: {
  companyId: string;
  taxCode: TaxCode;
  onClose: () => void;
  onSaved: (updated: TaxCode) => void;
}) {
  const [name, setName] = useState(taxCode.name);
  const [taxType, setTaxType] = useState<TaxType>(taxCode.taxType);
  const [description, setDescription] = useState(taxCode.description);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    setError(null);
    try {
      const updated = await updateTaxCode(companyId, taxCode.id, {
        name,
        taxType,
        description,
      });
      onSaved(updated);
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
        <DialogTitle>Edit tax code · {taxCode.code}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField label="Code" fullWidth value={taxCode.code} disabled />
            <TextField
              label="Name"
              required
              fullWidth
              value={name}
              onChange={(event) => setName(event.target.value)}
              error={Boolean(errors.name)}
              helperText={errors.name}
            />
            <TextField
              label="Tax type"
              select
              required
              fullWidth
              value={taxType}
              onChange={(event) => setTaxType(event.target.value as TaxType)}
              error={Boolean(errors.taxType)}
              helperText={errors.taxType}
            >
              {TAX_TYPES.map((t) => (
                <MenuItem key={t.value} value={t.value}>
                  {t.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Description"
              fullWidth
              multiline
              minRows={2}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              error={Boolean(errors.description)}
              helperText={errors.description}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Save changes
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
