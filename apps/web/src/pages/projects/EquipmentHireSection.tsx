import { useState, type FormEvent } from 'react';
import { Link as RouterLink } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ConstructionOutlinedIcon from '@mui/icons-material/ConstructionOutlined';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  EQUIPMENT_DURATION_UNITS,
  EQUIPMENT_RATE_BASIS_LABELS,
  equipmentHireAmountPaise,
  formatIsoDate,
  formatPaise,
  formatQuantity,
  hireDaysBetween,
  parseQuantity,
  rupeesToPaise,
  todayInIndia,
  type BillSummary,
  type EquipmentHire,
  type EquipmentRateBasis,
  type Party,
  type ProjectDetail,
} from '@ledgerworks/domain';
import { ApiError, recordEquipmentHire, toggleEquipmentHireBillable } from '../../api';

const UNREACHABLE_MESSAGE =
  'Could not reach the LedgerWorks server. Check your connection and try again.';

type Errors = Record<string, string>;

const money = { align: 'right', headerAlign: 'right' } as const;

function isoOf(value: Dayjs | null): string {
  return value && value.isValid() ? value.format('YYYY-MM-DD') : '';
}

function HireForm({
  companyId,
  project,
  suppliers,
  bills,
  onClose,
  onSaved,
}: {
  companyId: string;
  project: ProjectDetail;
  suppliers: Party[];
  bills: BillSummary[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const sites = project.sites.filter((site) => site.status !== 'closed');
  const [equipment, setEquipment] = useState('');
  const [siteId, setSiteId] = useState(sites.length === 1 ? sites[0]!.id : '');
  const [supplierId, setSupplierId] = useState('');
  const [billId, setBillId] = useState('');
  const [rateBasis, setRateBasis] = useState<EquipmentRateBasis>('day');
  const [rate, setRate] = useState('');
  const [duration, setDuration] = useState('');
  const [startDate, setStartDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [endDate, setEndDate] = useState<Dayjs | null>(null);
  const [reference, setReference] = useState('');
  const [isBillable, setIsBillable] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const supplierBills = bills.filter((b) => b.partyId === supplierId && b.status !== 'rejected');
  const durationMilli = parseQuantity(duration);
  const ratePaise = rupeesToPaise(rate);
  const amount =
    Number.isFinite(durationMilli) && Number.isFinite(ratePaise) && ratePaise > 0
      ? equipmentHireAmountPaise(durationMilli, ratePaise)
      : 0;

  function changeEndDate(next: Dayjs | null) {
    setEndDate(next);
    const start = isoOf(startDate);
    const end = isoOf(next);
    if (rateBasis === 'day' && start && end) {
      const days = hireDaysBetween(start, end);
      if (days) setDuration(String(days));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clientErrors: Errors = {};
    const start = isoOf(startDate);
    const end = isoOf(endDate);
    if (!equipment.trim()) clientErrors.equipment = 'Enter the equipment hired.';
    if (!siteId) clientErrors.siteId = 'Choose the site.';
    if (!start) clientErrors.startDate = 'Enter the hire start date.';
    if (!Number.isFinite(ratePaise) || ratePaise <= 0) clientErrors.ratePaise = 'Enter the rate.';
    if (!Number.isFinite(durationMilli) || durationMilli <= 0) {
      clientErrors.durationMilli = 'Enter the hire duration.';
    }
    if (Object.keys(clientErrors).length) return setErrors(clientErrors);
    setSaving(true);
    setErrors({});
    try {
      await recordEquipmentHire(companyId, project.id, {
        equipment: equipment.trim(),
        siteId,
        supplierId: supplierId || null,
        billId: billId || null,
        rateBasis,
        ratePaise,
        durationMilli,
        startDate: start,
        endDate: end || null,
        reference: reference.trim(),
        isBillable,
      });
      onSaved();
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

  const unit = EQUIPMENT_DURATION_UNITS[rateBasis];
  return (
    <Box component="form" onSubmit={handleSubmit} noValidate>
      <DialogTitle>Record equipment hire</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <TextField
            label="Equipment"
            value={equipment}
            onChange={(e) => setEquipment(e.target.value)}
            required
            fullWidth
            error={Boolean(errors.equipment)}
            helperText={errors.equipment ?? 'For example: JCB 3DX excavator'}
          />
          <TextField
            select
            label="Site"
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            required
            fullWidth
            error={Boolean(errors.siteId)}
            helperText={errors.siteId}
          >
            {sites.map((site) => (
              <MenuItem key={site.id} value={site.id}>
                {`${site.code} · ${site.name}`}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Supplier"
            value={supplierId}
            onChange={(e) => {
              setSupplierId(e.target.value);
              setBillId('');
            }}
            fullWidth
            error={Boolean(errors.supplierId)}
            helperText={errors.supplierId ?? 'Optional'}
          >
            <MenuItem value="">None</MenuItem>
            {suppliers.map((p) => (
              <MenuItem key={p.id} value={p.id}>
                {`${p.code} · ${p.name}`}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Supplier bill"
            value={billId}
            onChange={(e) => setBillId(e.target.value)}
            fullWidth
            disabled={!supplierId}
            error={Boolean(errors.billId)}
            helperText={
              errors.billId ??
              'Optional. A linked bill is the payable for this hire and is not counted again as project cost.'
            }
          >
            <MenuItem value="">None</MenuItem>
            {supplierBills.map((b) => (
              <MenuItem key={b.id} value={b.id}>
                {`${b.supplierInvoiceNumber} · ${formatIsoDate(b.invoiceDate)}`}
              </MenuItem>
            ))}
          </TextField>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <DatePicker
              label="Start date"
              value={startDate}
              onChange={(next) => setStartDate(next)}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  fullWidth: true,
                  required: true,
                  error: Boolean(errors.startDate),
                  helperText: errors.startDate,
                },
              }}
            />
            <DatePicker
              label="End date"
              value={endDate}
              onChange={changeEndDate}
              format="DD/MM/YYYY"
              slotProps={{
                textField: {
                  fullWidth: true,
                  error: Boolean(errors.endDate),
                  helperText: errors.endDate ?? 'Optional',
                },
              }}
            />
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              select
              label="Rate basis"
              value={rateBasis}
              onChange={(e) => setRateBasis(e.target.value as EquipmentRateBasis)}
              fullWidth
              error={Boolean(errors.rateBasis)}
              helperText={errors.rateBasis}
            >
              {(Object.keys(EQUIPMENT_RATE_BASIS_LABELS) as EquipmentRateBasis[]).map((b) => (
                <MenuItem key={b} value={b}>
                  {EQUIPMENT_RATE_BASIS_LABELS[b]}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Rate (₹)"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              required
              fullWidth
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              error={Boolean(errors.ratePaise)}
              helperText={errors.ratePaise}
            />
            <TextField
              label={`Duration (${unit})`}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              required
              fullWidth
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              error={Boolean(errors.durationMilli)}
              helperText={errors.durationMilli}
            />
          </Stack>
          <Typography variant="body2" color="text.secondary" aria-label="Hire amount">
            {`Amount: ${formatPaise(amount)}`}
          </Typography>
          <TextField
            label="Reference"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            fullWidth
            helperText="Optional. Hire order or log sheet number."
          />
          <Box>
            <FormControlLabel
              control={
                <Checkbox
                  checked={isBillable}
                  disabled={!project.clientId}
                  onChange={(e) => setIsBillable(e.target.checked)}
                />
              }
              label="Billable to client"
            />
            <Typography variant="caption" color="text.secondary" component="p">
              {project.clientId
                ? 'Unchecked keeps this hire non-billable and excluded from client billing.'
                : 'Link a client to this project to bill equipment hire to a client.'}
            </Typography>
            {errors.isBillable && (
              <Typography variant="caption" color="error" component="p">
                {errors.isBillable}
              </Typography>
            )}
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" variant="contained" disabled={saving}>
          Save hire
        </Button>
      </DialogActions>
    </Box>
  );
}

export function EquipmentHireSection({
  companyId,
  project,
  suppliers,
  bills,
  canRecord,
  onRecorded,
}: {
  companyId: string;
  project: ProjectDetail;
  suppliers: Party[];
  bills: BillSummary[];
  canRecord: boolean;
  onRecorded: () => void;
}) {
  const [dialog, setDialog] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const hires = project.equipmentHires ?? [];
  const open = canRecord && project.status !== 'closed';
  const totalPaise = hires.reduce((sum, h) => sum + h.amountPaise, 0);

  async function handleToggleBillable(row: EquipmentHire) {
    setTogglingId(row.id);
    try {
      const next = !row.isBillable;
      await toggleEquipmentHireBillable(companyId, project.id, row.id, next);
      setToast(`Marked equipment hire as ${next ? 'Billable' : 'Non-billable'}.`);
      onRecorded();
    } catch (caught) {
      setToast(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setTogglingId(null);
    }
  }

  const columns: GridColDef<EquipmentHire>[] = [
    {
      field: 'startDate',
      headerName: 'Start',
      width: 110,
      valueFormatter: (v: string) => formatIsoDate(v),
    },
    { field: 'siteCode', headerName: 'Site', width: 100 },
    { field: 'equipment', headerName: 'Equipment', flex: 1 },
    {
      field: 'supplierName',
      headerName: 'Supplier',
      flex: 1,
      valueGetter: (_v, r) => r.supplierName ?? '—',
    },
    {
      field: 'durationMilli',
      headerName: 'Duration',
      ...money,
      width: 120,
      valueGetter: (_v, r) =>
        `${formatQuantity(r.durationMilli)} ${EQUIPMENT_DURATION_UNITS[r.rateBasis]}`,
    },
    {
      field: 'ratePaise',
      headerName: 'Rate',
      ...money,
      width: 130,
      valueGetter: (_v, r) => `${formatPaise(r.ratePaise)}/${r.rateBasis === 'day' ? 'day' : 'hr'}`,
    },
    {
      field: 'amountPaise',
      headerName: 'Amount',
      ...money,
      width: 140,
      valueFormatter: (v: number) => formatPaise(v),
    },
    {
      field: 'billability',
      headerName: 'Billability',
      width: 165,
      sortable: false,
      renderCell: ({ row }) =>
        row.billedInvoiceId && row.billedInvoiceNumber ? (
          <Chip
            component={RouterLink}
            to={`/c/${companyId}/invoices/${row.billedInvoiceId}`}
            clickable
            onClick={(event) => event.stopPropagation()}
            size="small"
            color="info"
            variant="outlined"
            label={`Billed (${row.billedInvoiceNumber})`}
          />
        ) : (
          <Chip
            size="small"
            color={row.isBillable ? 'success' : 'default'}
            variant={row.isBillable ? 'filled' : 'outlined'}
            label={row.isBillable ? 'Billable' : 'Non-billable'}
          />
        ),
    },
    ...(canRecord
      ? [
          {
            field: 'actions',
            headerName: 'Actions',
            width: 155,
            sortable: false,
            renderCell: ({ row }: { row: EquipmentHire }) => {
              if (row.billedInvoiceId) return null;
              const next = !row.isBillable;
              return (
                <Button
                  size="small"
                  disabled={togglingId !== null || (next && !project.clientId)}
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleToggleBillable(row);
                  }}
                  aria-label={`${row.isBillable ? 'Mark non-billable' : 'Mark billable'} equipment hire ${row.equipment}`}
                >
                  {row.isBillable ? 'Mark non-billable' : 'Mark billable'}
                </Button>
              );
            },
          } satisfies GridColDef<EquipmentHire>,
        ]
      : []),
  ];

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby="equipment-heading"
      sx={{ overflow: 'hidden' }}
    >
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1}
        sx={{
          px: 3,
          pt: 2.5,
          pb: 1.5,
          justifyContent: 'space-between',
          alignItems: { sm: 'center' },
        }}
      >
        <Typography variant="h6" component="h2" id="equipment-heading">
          Equipment hire
        </Typography>
        {open && (
          <Button
            size="small"
            variant="outlined"
            startIcon={<ConstructionOutlinedIcon />}
            onClick={() => setDialog(true)}
          >
            Record hire
          </Button>
        )}
      </Stack>
      <Box sx={{ px: 3, pb: 2 }}>
        <Typography variant="caption" color="text.secondary" component="p">
          Equipment hire cost
        </Typography>
        <Typography aria-label="Equipment hire cost">{formatPaise(totalPaise)}</Typography>
      </Box>
      <DataGrid
        aria-label="Equipment hires"
        rows={hires}
        columns={columns}
        autoHeight
        disableVirtualization
        disableRowSelectionOnClick
        hideFooter={hires.length <= 50}
        localeText={{ noRowsLabel: 'No equipment hired for this project yet.' }}
        sx={{ border: 0 }}
      />
      <Dialog open={dialog} onClose={() => setDialog(false)} fullWidth maxWidth="sm">
        {dialog && (
          <HireForm
            companyId={companyId}
            project={project}
            suppliers={suppliers}
            bills={bills}
            onClose={() => setDialog(false)}
            onSaved={() => {
              setDialog(false);
              setToast('Equipment hire recorded.');
              onRecorded();
            }}
          />
        )}
      </Dialog>
      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={4000}
        onClose={() => setToast('')}
        message={toast}
      />
    </Paper>
  );
}
