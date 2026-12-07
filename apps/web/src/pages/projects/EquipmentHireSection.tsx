import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  EQUIPMENT_DURATION_UNITS,
  EQUIPMENT_RATE_BASIS_LABELS,
  formatIsoDate,
  formatPaise,
  formatQuantity,
  parseQuantity,
  equipmentHireAmountPaise,
  rupeesToPaise,
  todayInIndia,
  type BillSummary,
  type EquipmentHire,
  type EquipmentRateBasis,
  type Party,
  type ProjectDetail,
} from '@ledgerworks/domain';
import { QuickEntryGrid, type QuickEntryColumn } from '@ledgerworks/ui';
import { ApiError, recordEquipmentHire, toggleEquipmentHireBillable } from '../../api';
import { QuickAddContactDialog } from '../../components/QuickAddDialogs';
import { WorkEntryEditDialog, type WorkEntryEdit } from './WorkEntryEditDialog';

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

type Errors = Record<string, string>;

const money = { align: 'right', headerAlign: 'right' } as const;

function isoOf(value: Dayjs | null): string {
  return value && value.isValid() ? value.format('YYYY-MM-DD') : '';
}

interface EquipmentGridRow {
  id: string;
  siteId: string;
  equipment: string;
  supplierId: string;
  rateBasis: EquipmentRateBasis;
  rate: string;
  duration: string;
  isBillable: boolean;
}

/** Quantity × rate for a grid row, or null until both are valid. */
function hireRowAmount(row: EquipmentGridRow): number | null {
  const durationMilli = parseQuantity(row.duration);
  const ratePaise = rupeesToPaise(row.rate);
  if (!Number.isFinite(durationMilli) || !Number.isFinite(ratePaise) || durationMilli <= 0) {
    return null;
  }
  return equipmentHireAmountPaise(durationMilli, ratePaise);
}

let nextEquipRowSeq = 1;
const makeEquipmentRow = (defaultSiteId = ''): EquipmentGridRow => ({
  id: `equip-row-${nextEquipRowSeq++}`,
  siteId: defaultSiteId,
  equipment: '',
  supplierId: '',
  rateBasis: 'hour',
  rate: '',
  duration: '',
  isBillable: false,
});

export function EquipmentHireSection({
  companyId,
  project,
  suppliers: initialSuppliers,
  bills: _bills,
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
  void _bills;
  const activeSites = useMemo(
    () => project.sites.filter((site) => site.status !== 'closed'),
    [project.sites],
  );
  const showSite = activeSites.length >= 2;
  const defaultSiteId = activeSites.length === 1 ? activeSites[0]!.id : '';

  const [addedSuppliers, setAddedSuppliers] = useState<Party[]>([]);
  const suppliers = useMemo(() => {
    const map = new Map<string, Party>();
    for (const s of initialSuppliers) map.set(s.id, s);
    for (const s of addedSuppliers) {
      if (s.active) map.set(s.id, s);
    }
    return [...map.values()];
  }, [initialSuppliers, addedSuppliers]);

  const [quickAddSupplierOpen, setQuickAddSupplierOpen] = useState(false);
  const [startDate, setStartDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [rows, setRows] = useState<EquipmentGridRow[]>(() => [makeEquipmentRow(defaultSiteId)]);
  const [rowErrors, setRowErrors] = useState<Record<number, Errors>>({});
  const [reviewRows, setReviewRows] = useState<Record<string, boolean>>({});
  const [batchError, setBatchError] = useState<string | null>(null);
  const [savingBatch, setSavingBatch] = useState(false);

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [editing, setEditing] = useState<WorkEntryEdit | null>(null);
  const hires = project.equipmentHires ?? [];
  const open = canRecord && project.status !== 'closed';
  const totalPaise = hires.reduce((sum, h) => sum + h.amountPaise, 0);
  const unconfirmedCount = rows.filter((r) => reviewRows[r.id]).length;

  function updateRow(
    index: number,
    patch: Partial<EquipmentGridRow>,
    options?: { clearReview?: boolean },
  ) {
    const targetId = rows[index]?.id;
    setRows((curr) => curr.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    setRowErrors((curr) => {
      if (!curr[index]) return curr;
      const next = { ...curr };
      const updated = { ...next[index] };
      for (const k of Object.keys(patch)) delete updated[k];
      if (Object.keys(updated).length === 0) delete next[index];
      else next[index] = updated;
      return next;
    });
    if (options?.clearReview && targetId) {
      setReviewRows((curr) => {
        if (!curr[targetId]) return curr;
        const next = { ...curr };
        delete next[targetId];
        return next;
      });
    }
    setBatchError(null);
  }

  function confirmOneRow(rowId: string) {
    setReviewRows((curr) => {
      const next = { ...curr };
      delete next[rowId];
      return next;
    });
    setBatchError(null);
  }

  function handleCopyYesterday() {
    if (hires.length === 0) return;
    const targetIso = isoOf(startDate) || todayInIndia();
    const prior = hires.filter((h) => h.startDate < targetIso);
    const sourceDate = prior[0]?.startDate ?? hires[0]!.startDate;
    const sourceHires = hires.filter((h) => h.startDate === sourceDate);
    if (sourceHires.length === 0) return;

    const copied = sourceHires.map((h) => ({
      ...makeEquipmentRow(h.siteId || defaultSiteId),
      equipment: h.equipment,
      supplierId: h.supplierId ?? '',
      rateBasis: h.rateBasis,
      rate: (h.ratePaise / 100).toFixed(2),
      duration: formatQuantity(h.durationMilli),
      isBillable: Boolean(h.isBillable),
    }));
    const nextReview: Record<string, boolean> = {};
    for (const row of copied) nextReview[row.id] = true;
    setRows(copied);
    setReviewRows(nextReview);
    setRowErrors({});
    setBatchError(null);
    setToast(
      `Copied ${copied.length} equipment ${copied.length === 1 ? 'row' : 'rows'} from ${formatIsoDate(sourceDate)} — confirm hours/days before saving.`,
    );
  }

  async function saveHiresBatch() {
    const start = isoOf(startDate);
    if (!start) {
      setBatchError('Choose a valid hire date.');
      return;
    }
    if (unconfirmedCount > 0) {
      setBatchError(
        `Review and confirm ${unconfirmedCount} copied equipment ${unconfirmedCount === 1 ? 'row' : 'rows'} marked "Needs review" before saving.`,
      );
      return;
    }

    const nextErrs: Record<number, Errors> = {};
    const prepared: Array<{
      equipment: string;
      siteId: string;
      supplierId: string | null;
      billId: string | null;
      rateBasis: EquipmentRateBasis;
      ratePaise: number;
      durationMilli: number;
      startDate: string;
      endDate: string | null;
      reference: string;
      isBillable: boolean;
    }> = [];

    rows.forEach((row, index) => {
      const errs: Errors = {};
      const resolvedSiteId = row.siteId || defaultSiteId;
      if (showSite && !resolvedSiteId) errs.siteId = 'Choose site';
      if (!row.equipment.trim()) errs.equipment = 'Enter equipment';
      const ratePaise = rupeesToPaise(row.rate);
      if (!Number.isFinite(ratePaise) || ratePaise <= 0) errs.rate = 'Rate > 0';
      const durationMilli = parseQuantity(row.duration);
      if (!Number.isFinite(durationMilli) || durationMilli <= 0) errs.duration = 'Duration > 0';
      if (Object.keys(errs).length > 0) nextErrs[index] = errs;
      else {
        prepared.push({
          equipment: row.equipment.trim(),
          siteId: resolvedSiteId,
          supplierId: row.supplierId || null,
          billId: null,
          rateBasis: row.rateBasis,
          ratePaise,
          durationMilli,
          startDate: start,
          endDate: null,
          reference: '',
          isBillable: Boolean(row.isBillable),
        });
      }
    });

    if (Object.keys(nextErrs).length > 0) {
      setRowErrors(nextErrs);
      setBatchError('Fix the highlighted equipment rows — nothing was saved yet.');
      return;
    }

    setSavingBatch(true);
    setRowErrors({});
    setBatchError(null);
    try {
      for (const payload of prepared) {
        await recordEquipmentHire(companyId, project.id, payload);
      }
      setRows([makeEquipmentRow(defaultSiteId)]);
      setReviewRows({});
      setToast(
        `Recorded ${prepared.length} equipment hire ${prepared.length === 1 ? 'entry' : 'entries'}.`,
      );
      onRecorded();
    } catch (caught) {
      setBatchError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setSavingBatch(false);
    }
  }

  function editHire(row: EquipmentHire) {
    setEditing({
      title: 'Edit equipment hire',
      path: 'equipment-hires',
      id: row.id,
      fields: [
        { key: 'startDate', label: 'Date', value: row.startDate, type: 'date' },
        {
          key: 'siteId',
          label: 'Site',
          value: row.siteId,
          options: project.sites.map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` })),
        },
        { key: 'equipment', label: 'Equipment', value: row.equipment },
        {
          key: 'supplierId',
          label: 'Supplier',
          value: row.supplierId ?? '',
          options: [
            { value: '', label: 'None' },
            ...(row.supplierId && !suppliers.some((p) => p.id === row.supplierId)
              ? [{ value: row.supplierId, label: row.supplierName ?? 'Current supplier' }]
              : []),
            ...suppliers.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` })),
          ],
        },
        {
          key: 'rateBasis',
          label: 'Basis',
          value: row.rateBasis,
          options: Object.entries(EQUIPMENT_RATE_BASIS_LABELS).map(([value, label]) => ({
            value,
            label,
          })),
        },
        { key: 'rate', label: 'Rate', value: (row.ratePaise / 100).toFixed(2) },
        {
          key: 'duration',
          label: 'Qty (hrs / days / trips)',
          value: String(row.durationMilli / 1000),
        },
      ],
      toInput: (v) => ({
        siteId: v.siteId,
        equipment: v.equipment?.trim(),
        supplierId: v.supplierId || null,
        billId: null,
        rateBasis: v.rateBasis,
        ratePaise: rupeesToPaise(v.rate ?? ''),
        durationMilli: parseQuantity(v.duration ?? ''),
        startDate: v.startDate,
        endDate: v.startDate === row.startDate ? row.endDate : null,
        isBillable: Boolean(row.isBillable),
      }),
    });
  }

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

  const entryColumns: QuickEntryColumn<EquipmentGridRow>[] = [
    ...(showSite
      ? [
          {
            key: 'siteId',
            label: 'Site',
            minWidth: 140,
            required: true,
            renderCell: (row, rowIndex, ctx) => (
              <TextField
                select
                size="small"
                fullWidth
                value={row.siteId}
                disabled={savingBatch}
                onChange={(e) => updateRow(rowIndex, { siteId: e.target.value })}
                error={Boolean(ctx.fieldErrors.siteId)}
                helperText={ctx.fieldErrors.siteId}
                slotProps={{
                  select: { SelectDisplayProps: { 'aria-label': `Hire site row ${rowIndex + 1}` } },
                }}
              >
                {activeSites.map((s) => (
                  <MenuItem key={s.id} value={s.id}>
                    {`${s.code} · ${s.name}`}
                  </MenuItem>
                ))}
              </TextField>
            ),
          } satisfies QuickEntryColumn<EquipmentGridRow>,
        ]
      : []),
    {
      key: 'equipment',
      label: 'Equipment',
      minWidth: 170,
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          placeholder="JCB 3DX / Concrete mixer"
          value={row.equipment}
          disabled={savingBatch}
          onChange={(e) => updateRow(rowIndex, { equipment: e.target.value })}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.equipment)}
          helperText={ctx.fieldErrors.equipment}
          slotProps={{ htmlInput: { 'aria-label': `Equipment row ${rowIndex + 1}` } }}
        />
      ),
    },
    {
      key: 'supplierId',
      label: 'Supplier',
      minWidth: 150,
      renderCell: (row, rowIndex) => (
        <TextField
          select
          size="small"
          fullWidth
          value={row.supplierId}
          disabled={savingBatch}
          onChange={(e) => updateRow(rowIndex, { supplierId: e.target.value })}
          slotProps={{
            select: { SelectDisplayProps: { 'aria-label': `Hire supplier row ${rowIndex + 1}` } },
          }}
        >
          <MenuItem value="">Optional</MenuItem>
          {suppliers.map((p) => (
            <MenuItem key={p.id} value={p.id}>
              {`${p.code} · ${p.name}`}
            </MenuItem>
          ))}
        </TextField>
      ),
    },
    {
      key: 'rateBasis',
      label: 'Basis',
      width: 115,
      renderCell: (row, rowIndex) => (
        <TextField
          select
          size="small"
          fullWidth
          value={row.rateBasis}
          disabled={savingBatch}
          onChange={(e) => updateRow(rowIndex, { rateBasis: e.target.value as EquipmentRateBasis })}
          slotProps={{
            select: { SelectDisplayProps: { 'aria-label': `Basis row ${rowIndex + 1}` } },
          }}
        >
          {(Object.keys(EQUIPMENT_RATE_BASIS_LABELS) as EquipmentRateBasis[]).map((b) => (
            <MenuItem key={b} value={b}>
              {EQUIPMENT_RATE_BASIS_LABELS[b]}
            </MenuItem>
          ))}
        </TextField>
      ),
    },
    {
      key: 'rate',
      label: 'Rate (₹)',
      width: 110,
      align: 'right',
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          value={row.rate}
          disabled={savingBatch}
          onChange={(e) => updateRow(rowIndex, { rate: e.target.value })}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.rate)}
          helperText={ctx.fieldErrors.rate}
          slotProps={{
            htmlInput: { inputMode: 'decimal', 'aria-label': `Hire rate row ${rowIndex + 1}` },
          }}
        />
      ),
    },
    {
      key: 'duration',
      label: 'Qty (hrs / days / trips)',
      width: 110,
      align: 'right',
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          value={row.duration}
          disabled={savingBatch}
          onChange={(e) => updateRow(rowIndex, { duration: e.target.value }, { clearReview: true })}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.duration)}
          helperText={ctx.fieldErrors.duration}
          slotProps={{
            htmlInput: {
              inputMode: 'decimal',
              'aria-label': `Hire duration row ${rowIndex + 1}`,
            },
          }}
        />
      ),
    },
    {
      key: 'amount',
      label: 'Amount ₹',
      width: 120,
      align: 'right',
      renderCell: (row) => {
        const amount = hireRowAmount(row);
        return (
          <Typography variant="body2" sx={{ fontWeight: 600, textAlign: 'right' }}>
            {amount === null ? '—' : formatPaise(amount)}
          </Typography>
        );
      },
    },
    {
      key: 'isBillable',
      label: 'Billable',
      width: 85,
      renderCell: (row, rowIndex) => (
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <Checkbox
            size="small"
            checked={row.isBillable}
            disabled={savingBatch || !project.clientId}
            onChange={(e) => updateRow(rowIndex, { isBillable: e.target.checked })}
            slotProps={{ input: { 'aria-label': `Hire billable row ${rowIndex + 1}` } }}
          />
          {reviewRows[row.id] && (
            <Button
              type="button"
              size="small"
              color="warning"
              onClick={() => confirmOneRow(row.id)}
              aria-label={`Confirm equipment row ${rowIndex + 1}`}
            >
              Confirm
            </Button>
          )}
        </Stack>
      ),
    },
  ];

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
      valueGetter: (_v, r) =>
        `${formatPaise(r.ratePaise)}/${r.rateBasis === 'hour' ? 'hr' : r.rateBasis}`,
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
            width: 215,
            sortable: false,
            renderCell: ({ row }: { row: EquipmentHire }) => {
              if (row.billedInvoiceId) return null;
              const next = !row.isBillable;
              return (
                <>
                  {project.status !== 'closed' && (
                    <Button
                      size="small"
                      onClick={() => editHire(row)}
                      aria-label={`Edit equipment hire ${row.equipment}`}
                    >
                      Edit
                    </Button>
                  )}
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
                </>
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
          px: { xs: 2, sm: 3 },
          pt: 2.5,
          pb: 1.5,
          justifyContent: 'space-between',
          alignItems: { sm: 'center' },
        }}
      >
        <Typography variant="h6" component="h2" id="equipment-heading">
          Equipment hire
        </Typography>
        <Box>
          <Typography variant="caption" color="text.secondary" component="p">
            Equipment hire cost
          </Typography>
          <Typography aria-label="Equipment hire cost">{formatPaise(totalPaise)}</Typography>
        </Box>
      </Stack>

      {open && (
        <Box sx={{ px: { xs: 2, sm: 3 }, pb: 2.5 }}>
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Stack spacing={2}>
              <Stack
                direction={{ xs: 'column', md: 'row' }}
                spacing={1.5}
                sx={{ justifyContent: 'space-between', alignItems: { md: 'center' } }}
              >
                <DatePicker
                  label="Hire date"
                  value={startDate}
                  onChange={(next) => setStartDate(next)}
                  format="DD/MM/YYYY"
                  slotProps={{ textField: { size: 'small', required: true } }}
                />
                <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                  <Button
                    type="button"
                    size="small"
                    variant="outlined"
                    startIcon={<ContentCopyIcon />}
                    disabled={savingBatch || hires.length === 0}
                    onClick={handleCopyYesterday}
                  >
                    Copy Yesterday
                  </Button>
                  <Button
                    type="button"
                    size="small"
                    variant="outlined"
                    startIcon={<AddIcon />}
                    disabled={savingBatch}
                    onClick={() => setQuickAddSupplierOpen(true)}
                  >
                    + Quick add supplier
                  </Button>
                  {unconfirmedCount > 0 && (
                    <Button
                      type="button"
                      size="small"
                      variant="outlined"
                      color="warning"
                      startIcon={<CheckIcon />}
                      disabled={savingBatch}
                      onClick={() => {
                        setReviewRows({});
                        setBatchError(null);
                      }}
                    >
                      Confirm all
                    </Button>
                  )}
                </Stack>
              </Stack>

              {unconfirmedCount > 0 && (
                <Alert severity="warning">
                  {unconfirmedCount} copied equipment{' '}
                  {unconfirmedCount === 1 ? 'row needs' : 'rows need'} review — confirm hours/days
                  before saving.
                </Alert>
              )}

              <QuickEntryGrid
                ariaLabel="Quick equipment hire entry"
                columns={entryColumns}
                rows={rows}
                errors={rowErrors}
                reviewRows={reviewRows}
                batchError={batchError}
                disabled={savingBatch}
                addLabel="Add equipment row"
                onAddRow={() => setRows((curr) => [...curr, makeEquipmentRow(defaultSiteId)])}
                onRemoveRow={(idx) => {
                  const target = rows[idx];
                  setRows((curr) => curr.filter((_, i) => i !== idx));
                  if (target) confirmOneRow(target.id);
                  setRowErrors({});
                }}
              />

              <Stack
                direction="row"
                spacing={2}
                sx={{ justifyContent: 'flex-end', alignItems: 'center' }}
              >
                <Typography variant="subtitle1" aria-label="Hire entry total">
                  {`Total for this entry: ${formatPaise(
                    rows.reduce((sum, r) => sum + (hireRowAmount(r) ?? 0), 0),
                  )}`}
                </Typography>
                <Button
                  type="button"
                  variant="contained"
                  disabled={savingBatch}
                  onClick={() => void saveHiresBatch()}
                >
                  Save hires
                </Button>
              </Stack>
            </Stack>
          </Paper>
        </Box>
      )}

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

      {editing && (
        <WorkEntryEditDialog
          companyId={companyId}
          projectId={project.id}
          entry={editing}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            setToast(message);
            onRecorded();
          }}
        />
      )}

      <QuickAddContactDialog
        open={quickAddSupplierOpen}
        companyId={companyId}
        defaultType="supplier"
        onClose={() => setQuickAddSupplierOpen(false)}
        onCreated={(party) => {
          setQuickAddSupplierOpen(false);
          setAddedSuppliers((prev) => [...prev, party]);
          setRows((curr) => {
            const idx = curr.findIndex((r) => !r.supplierId);
            if (idx === -1) return curr;
            return curr.map((r, i) => (i === idx ? { ...r, supplierId: party.id } : r));
          });
          setToast(`Supplier ${party.name} added.`);
        }}
      />

      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={4000}
        onClose={() => setToast('')}
        message={toast}
      />
    </Paper>
  );
}
