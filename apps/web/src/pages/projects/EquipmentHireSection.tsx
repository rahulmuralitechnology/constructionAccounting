import { useMemo, useState, type FormEvent } from 'react';
import { Link as RouterLink } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Chip from '@mui/material/Chip';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import EditIcon from '@mui/icons-material/Edit';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Tooltip from '@mui/material/Tooltip';
import IconButton from '@mui/material/IconButton';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContentText from '@mui/material/DialogContentText';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Dialog from '@mui/material/Dialog';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  EQUIPMENT_DURATION_UNITS,
  EQUIPMENT_RATE_BASIS_LABELS,
  equipmentHireAmountPaise,
  equipmentReadingDurationMilli,
  formatIsoDate,
  formatPaise,
  formatQuantity,
  parseQuantity,
  rupeesToPaise,
  todayInIndia,
  type BillSummary,
  type EquipmentHire,
  type EquipmentRateBasis,
  type Party,
  type ProjectDetail,
} from '@ledgerworks/domain';
import { QuickEntryGrid, type QuickEntryColumn } from '@ledgerworks/ui';
import {
  ApiError,
  deleteProjectEquipmentHire,
  recordEquipmentHire,
  toggleEquipmentHireBillable,
  updateProjectEquipmentHire,
} from '../../api';
import { QuickAddContactDialog } from '../../components/QuickAddDialogs';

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
  startReading: string;
  endReading: string;
  rate: string;
  duration: string;
  isBillable: boolean;
}

let nextEquipRowSeq = 1;
const makeEquipmentRow = (defaultSiteId = ''): EquipmentGridRow => ({
  id: `equip-row-${nextEquipRowSeq++}`,
  siteId: defaultSiteId,
  equipment: '',
  supplierId: '',
  rateBasis: 'hour',
  startReading: '',
  endReading: '',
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
  const [editingHire, setEditingHire] = useState<EquipmentHire | null>(null);
  const [editStartDate, setEditStartDate] = useState<Dayjs | null>(null);
  const [editEndDate, setEditEndDate] = useState<Dayjs | null>(null);
  const [editSiteId, setEditSiteId] = useState('');
  const [editEquipment, setEditEquipment] = useState('');
  const [editSupplierId, setEditSupplierId] = useState('');
  const [editRateBasis, setEditRateBasis] = useState('day');
  const [editStartReading, setEditStartReading] = useState('');
  const [editEndReading, setEditEndReading] = useState('');
  const [editRate, setEditRate] = useState('');
  const [editDuration, setEditDuration] = useState('');
  const [editReference, setEditReference] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editBillable, setEditBillable] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingHire, setDeletingHire] = useState<EquipmentHire | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  function openEditHire(row: EquipmentHire) {
    setEditingHire(row);
    setEditStartDate(dayjs(row.startDate));
    setEditEndDate(row.endDate ? dayjs(row.endDate) : null);
    setEditSiteId(row.siteId);
    setEditEquipment(row.equipment);
    setEditSupplierId(row.supplierId ?? '');
    setEditRateBasis(row.rateBasis);
    setEditStartReading(row.startReadingMilli != null ? formatQuantity(row.startReadingMilli) : '');
    setEditEndReading(row.endReadingMilli != null ? formatQuantity(row.endReadingMilli) : '');
    setEditRate(String(row.ratePaise / 100));
    setEditDuration(String(row.durationMilli / 1000));
    setEditReference(row.reference);
    setEditNotes(row.notes);
    setEditBillable(Boolean(row.isBillable));
    setEditError(null);
  }

  async function handleSaveEditHire(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingHire) return;
    const startIso =
      editStartDate && editStartDate.isValid() ? editStartDate.format('YYYY-MM-DD') : '';
    const endIso = editEndDate && editEndDate.isValid() ? editEndDate.format('YYYY-MM-DD') : null;
    const hasStart = editStartReading.trim() !== '';
    const hasEnd = editEndReading.trim() !== '';
    const startReadingMilli = hasStart ? parseQuantity(editStartReading) : null;
    const endReadingMilli = hasEnd ? parseQuantity(editEndReading) : null;
    if (hasStart || hasEnd) {
      if (
        !hasStart ||
        !hasEnd ||
        startReadingMilli === null ||
        endReadingMilli === null ||
        !Number.isSafeInteger(startReadingMilli) ||
        !Number.isSafeInteger(endReadingMilli) ||
        startReadingMilli < 0 ||
        endReadingMilli <= startReadingMilli
      ) {
        setEditError(
          'Enter valid start and end readings (end reading must be greater than start reading).',
        );
        return;
      }
    }
    const derivedDuration = equipmentReadingDurationMilli(startReadingMilli, endReadingMilli);
    const ratePaise = rupeesToPaise(editRate);
    const durationMilli = derivedDuration !== null ? derivedDuration : parseQuantity(editDuration);
    if (
      !startIso ||
      !editEquipment.trim() ||
      !Number.isSafeInteger(ratePaise) ||
      ratePaise <= 0 ||
      !Number.isSafeInteger(durationMilli) ||
      durationMilli <= 0
    ) {
      setEditError(
        'Enter a valid start date, equipment name, positive rate, and positive duration.',
      );
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      await updateProjectEquipmentHire(companyId, project.id, editingHire.id, {
        siteId: editSiteId || defaultSiteId,
        equipment: editEquipment.trim(),
        supplierId: editSupplierId || null,
        billId: editingHire.billId,
        startDate: startIso,
        endDate: endIso,
        rateBasis: editRateBasis,
        ratePaise,
        durationMilli,
        startReadingMilli,
        endReadingMilli,
        reference: editReference.trim(),
        notes: editNotes.trim(),
        isBillable: editBillable,
      });
      setEditingHire(null);
      setToast('Equipment hire updated.');
      onRecorded();
    } catch (caught) {
      setEditError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDeleteHire() {
    if (!deletingHire) return;
    setDeletingBusy(true);
    try {
      await deleteProjectEquipmentHire(companyId, project.id, deletingHire.id);
      setDeletingHire(null);
      setToast('Equipment hire deleted.');
      onRecorded();
    } catch (caught) {
      setToast(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
      setDeletingHire(null);
    } finally {
      setDeletingBusy(false);
    }
  }
  const [toast, setToast] = useState('');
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

    const copied = sourceHires.map((h) => {
      const carryStart = h.endReadingMilli != null ? formatQuantity(h.endReadingMilli) : '';
      return {
        ...makeEquipmentRow(h.siteId || defaultSiteId),
        equipment: h.equipment,
        supplierId: h.supplierId ?? '',
        rateBasis: h.rateBasis,
        startReading: carryStart,
        endReading: '',
        rate: (h.ratePaise / 100).toFixed(2),
        duration: carryStart ? '' : formatQuantity(h.durationMilli),
        isBillable: Boolean(h.isBillable),
      };
    });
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
      startReadingMilli: number | null;
      endReadingMilli: number | null;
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
      const hasStart = row.startReading.trim() !== '';
      const hasEnd = row.endReading.trim() !== '';
      const startReadingMilli = hasStart ? parseQuantity(row.startReading) : null;
      const endReadingMilli = hasEnd ? parseQuantity(row.endReading) : null;
      if (hasStart || hasEnd) {
        if (
          !hasStart ||
          startReadingMilli === null ||
          !Number.isFinite(startReadingMilli) ||
          startReadingMilli < 0
        ) {
          errs.startReading = 'Valid start';
        }
        if (
          !hasEnd ||
          endReadingMilli === null ||
          !Number.isFinite(endReadingMilli) ||
          endReadingMilli < 0
        ) {
          errs.endReading = 'Valid end';
        } else if (startReadingMilli !== null && endReadingMilli <= startReadingMilli) {
          errs.endReading = 'End > Start';
        }
      }
      const ratePaise = rupeesToPaise(row.rate);
      if (!Number.isFinite(ratePaise) || ratePaise <= 0) errs.rate = 'Rate > 0';
      const derivedDuration = equipmentReadingDurationMilli(startReadingMilli, endReadingMilli);
      const durationMilli =
        derivedDuration !== null ? derivedDuration : parseQuantity(row.duration);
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
          startReadingMilli,
          endReadingMilli,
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
              {p.name}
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
      key: 'startReading',
      label: 'Start reading',
      width: 115,
      align: 'right',
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          placeholder="0"
          value={row.startReading}
          disabled={savingBatch}
          onChange={(e) => {
            const nextStart = e.target.value;
            const sVal = nextStart.trim() ? parseQuantity(nextStart) : null;
            const eVal = row.endReading.trim() ? parseQuantity(row.endReading) : null;
            const derived = equipmentReadingDurationMilli(sVal, eVal);
            updateRow(
              rowIndex,
              {
                startReading: nextStart,
                ...(derived !== null ? { duration: formatQuantity(derived) } : {}),
              },
              { clearReview: true },
            );
          }}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.startReading)}
          helperText={ctx.fieldErrors.startReading}
          slotProps={{
            htmlInput: {
              inputMode: 'decimal',
              'aria-label': `Start reading row ${rowIndex + 1}`,
            },
          }}
        />
      ),
    },
    {
      key: 'endReading',
      label: 'End reading',
      width: 115,
      align: 'right',
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          placeholder="0"
          value={row.endReading}
          disabled={savingBatch}
          onChange={(e) => {
            const nextEnd = e.target.value;
            const sVal = row.startReading.trim() ? parseQuantity(row.startReading) : null;
            const eVal = nextEnd.trim() ? parseQuantity(nextEnd) : null;
            const derived = equipmentReadingDurationMilli(sVal, eVal);
            updateRow(
              rowIndex,
              {
                endReading: nextEnd,
                ...(derived !== null ? { duration: formatQuantity(derived) } : {}),
              },
              { clearReview: true },
            );
          }}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.endReading)}
          helperText={ctx.fieldErrors.endReading}
          slotProps={{
            htmlInput: {
              inputMode: 'decimal',
              'aria-label': `End reading row ${rowIndex + 1}`,
            },
          }}
        />
      ),
    },
    {
      key: 'duration',
      label: 'Hrs / Days',
      width: 105,
      align: 'right',
      required: true,
      renderCell: (row, rowIndex, ctx) => {
        const sVal = row.startReading.trim() ? parseQuantity(row.startReading) : null;
        const eVal = row.endReading.trim() ? parseQuantity(row.endReading) : null;
        const autoCalc = equipmentReadingDurationMilli(sVal, eVal) !== null;
        return (
          <TextField
            size="small"
            fullWidth
            value={row.duration}
            disabled={savingBatch}
            onChange={(e) =>
              updateRow(rowIndex, { duration: e.target.value }, { clearReview: true })
            }
            onKeyDown={ctx.onKeyDown}
            error={Boolean(ctx.fieldErrors.duration)}
            helperText={ctx.fieldErrors.duration ?? (autoCalc ? 'Auto' : undefined)}
            slotProps={{
              htmlInput: {
                inputMode: 'decimal',
                readOnly: autoCalc,
                'aria-label': `Hire duration row ${rowIndex + 1}`,
              },
            }}
          />
        );
      },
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
      key: 'amount',
      label: 'Amount',
      width: 120,
      align: 'right',
      renderCell: (row) => {
        const ratePaise = rupeesToPaise(row.rate);
        const sVal = row.startReading.trim() ? parseQuantity(row.startReading) : null;
        const eVal = row.endReading.trim() ? parseQuantity(row.endReading) : null;
        const derived = equipmentReadingDurationMilli(sVal, eVal);
        const durationMilli = derived !== null ? derived : parseQuantity(row.duration);
        const amt =
          Number.isFinite(ratePaise) &&
          ratePaise > 0 &&
          Number.isFinite(durationMilli) &&
          durationMilli > 0
            ? equipmentHireAmountPaise(durationMilli, ratePaise)
            : 0;
        return (
          <Typography
            variant="body2"
            sx={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', pr: 1 }}
            color={amt > 0 ? 'text.primary' : 'text.secondary'}
          >
            {amt > 0 ? formatPaise(amt) : '—'}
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
      field: 'billNumber',
      headerName: 'Supplier bill',
      width: 140,
      sortable: false,
      renderCell: ({ row }) =>
        row.billId && row.billNumber ? (
          <Chip
            component={RouterLink}
            to={`/c/${companyId}/bills/${row.billId}`}
            clickable
            onClick={(event) => event.stopPropagation()}
            size="small"
            variant="outlined"
            label={row.billNumber}
          />
        ) : (
          '—'
        ),
    },
    {
      field: 'reading',
      headerName: 'Reading',
      width: 140,
      sortable: false,
      valueGetter: (_v, r) =>
        r.startReadingMilli != null && r.endReadingMilli != null
          ? `${formatQuantity(r.startReadingMilli)} → ${formatQuantity(r.endReadingMilli)}`
          : '—',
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
            width: 235,
            sortable: false,
            renderCell: ({ row }: { row: EquipmentHire }) => {
              if (row.billedInvoiceId) return null;
              const next = !row.isBillable;
              return (
                <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', height: '100%' }}>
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
                  <Tooltip title="Edit equipment hire">
                    <IconButton
                      size="small"
                      aria-label={`Edit equipment hire ${row.equipment}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        openEditHire(row);
                      }}
                    >
                      <EditIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Delete equipment hire">
                    <IconButton
                      size="small"
                      color="error"
                      aria-label={`Delete equipment hire ${row.equipment}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setDeletingHire(row);
                      }}
                    >
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Stack>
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

              <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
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

      <Dialog
        open={Boolean(editingHire)}
        onClose={() => !savingEdit && setEditingHire(null)}
        fullWidth
        maxWidth="sm"
        aria-labelledby="edit-hire-title"
      >
        <Box component="form" onSubmit={handleSaveEditHire} noValidate>
          <DialogTitle id="edit-hire-title">Edit equipment hire</DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 1 }}>
              {editError && <Alert severity="error">{editError}</Alert>}
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <DatePicker
                  label="Start date"
                  value={editStartDate}
                  onChange={setEditStartDate}
                  slotProps={{ textField: { fullWidth: true, required: true } }}
                />
                <DatePicker
                  label="End date"
                  value={editEndDate}
                  onChange={setEditEndDate}
                  slotProps={{ textField: { fullWidth: true } }}
                />
              </Stack>
              {showSite && (
                <TextField
                  select
                  label="Site"
                  value={editSiteId}
                  onChange={(event) => setEditSiteId(event.target.value)}
                  fullWidth
                >
                  {activeSites.map((site) => (
                    <MenuItem key={site.id} value={site.id}>
                      {site.code} · {site.name}
                    </MenuItem>
                  ))}
                </TextField>
              )}
              <TextField
                label="Equipment"
                value={editEquipment}
                onChange={(event) => setEditEquipment(event.target.value)}
                required
                fullWidth
              />
              <TextField
                select
                label="Supplier"
                value={editSupplierId}
                onChange={(event) => setEditSupplierId(event.target.value)}
                fullWidth
              >
                <MenuItem value="">None</MenuItem>
                {suppliers.map((sup) => (
                  <MenuItem key={sup.id} value={sup.id}>
                    {sup.name}
                  </MenuItem>
                ))}
              </TextField>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  label="Start reading"
                  value={editStartReading}
                  onChange={(event) => {
                    const nextStart = event.target.value;
                    setEditStartReading(nextStart);
                    const sVal = nextStart.trim() ? parseQuantity(nextStart) : null;
                    const eVal = editEndReading.trim() ? parseQuantity(editEndReading) : null;
                    const derived = equipmentReadingDurationMilli(sVal, eVal);
                    if (derived !== null) setEditDuration(formatQuantity(derived));
                  }}
                  fullWidth
                  slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
                />
                <TextField
                  label="End reading"
                  value={editEndReading}
                  onChange={(event) => {
                    const nextEnd = event.target.value;
                    setEditEndReading(nextEnd);
                    const sVal = editStartReading.trim() ? parseQuantity(editStartReading) : null;
                    const eVal = nextEnd.trim() ? parseQuantity(nextEnd) : null;
                    const derived = equipmentReadingDurationMilli(sVal, eVal);
                    if (derived !== null) setEditDuration(formatQuantity(derived));
                  }}
                  fullWidth
                  slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
                />
              </Stack>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  select
                  label="Rate basis"
                  value={editRateBasis}
                  onChange={(event) => setEditRateBasis(event.target.value)}
                  fullWidth
                >
                  {Object.entries(EQUIPMENT_RATE_BASIS_LABELS).map(([value, label]) => (
                    <MenuItem key={value} value={value}>
                      {label}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  label="Rate (₹)"
                  value={editRate}
                  onChange={(event) => setEditRate(event.target.value)}
                  required
                  fullWidth
                  slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
                />
                <TextField
                  label="Duration"
                  value={editDuration}
                  onChange={(event) => setEditDuration(event.target.value)}
                  required
                  fullWidth
                  slotProps={{
                    htmlInput: {
                      inputMode: 'decimal',
                      readOnly:
                        equipmentReadingDurationMilli(
                          editStartReading.trim() ? parseQuantity(editStartReading) : null,
                          editEndReading.trim() ? parseQuantity(editEndReading) : null,
                        ) !== null,
                      style: { textAlign: 'right' },
                    },
                  }}
                />
              </Stack>
              <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'right' }}>
                Calculated amount:{' '}
                <Typography component="span" sx={{ fontWeight: 600, color: 'text.primary' }}>
                  {(() => {
                    const rPaise = rupeesToPaise(editRate);
                    const dMilli = parseQuantity(editDuration);
                    return Number.isFinite(rPaise) &&
                      rPaise > 0 &&
                      Number.isFinite(dMilli) &&
                      dMilli > 0
                      ? formatPaise(equipmentHireAmountPaise(dMilli, rPaise))
                      : '—';
                  })()}
                </Typography>
              </Typography>
              <TextField
                label="Reference"
                value={editReference}
                onChange={(event) => setEditReference(event.target.value)}
                fullWidth
              />
              <TextField
                label="Notes"
                value={editNotes}
                onChange={(event) => setEditNotes(event.target.value)}
                fullWidth
              />
              {project.clientId && (
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={editBillable}
                      onChange={(event) => setEditBillable(event.target.checked)}
                    />
                  }
                  label="Billable to client"
                />
              )}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setEditingHire(null)} disabled={savingEdit}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={savingEdit}>
              {savingEdit ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      <Dialog
        open={Boolean(deletingHire)}
        onClose={() => !deletingBusy && setDeletingHire(null)}
        aria-labelledby="delete-hire-title"
      >
        <DialogTitle id="delete-hire-title">Delete equipment hire?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Delete the equipment hire entry for {deletingHire?.equipment} (
            {deletingHire ? formatPaise(deletingHire.amountPaise) : ''})?
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeletingHire(null)} disabled={deletingBusy}>
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => void handleConfirmDeleteHire()}
            disabled={deletingBusy}
          >
            {deletingBusy ? 'Deleting…' : 'Delete'}
          </Button>
        </DialogActions>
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
