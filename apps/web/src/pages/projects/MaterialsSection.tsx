import { useMemo, useState, type FormEvent } from 'react';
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
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/Edit';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  computeSiteStock,
  formatIsoDate,
  formatPaise,
  formatQuantity,
  MATERIAL_MOVEMENT_KIND_LABELS,
  materialLabel,
  parseQuantity,
  rupeesToPaise,
  sortMaterialMovements,
  // taxCodeLabel,
  todayInIndia,
  type BillSummary,
  type Material,
  type MaterialMovement,
  type Party,
  type ProjectDetail,
  type SiteStockRow,
  type TaxCode,
} from '@ledgerworks/domain';
import { QuickEntryGrid, type QuickEntryColumn } from '@ledgerworks/ui';
import {
  ApiError,
  createMaterial,
  deleteProjectMaterialMovement,
  recordMaterialIssue,
  recordMaterialReceipt,
  toggleMaterialIssueBillable,
  updateProjectMaterialMovement,
} from '../../api';

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

type Errors = Record<string, string>;

const money = { align: 'right', headerAlign: 'right' } as const;

function errorsFrom(caught: unknown): Errors {
  return caught instanceof ApiError
    ? { ...caught.fieldErrors, form: caught.message }
    : { form: UNREACHABLE_MESSAGE };
}

function isoOf(value: Dayjs | null): string {
  return value && value.isValid() ? value.format('YYYY-MM-DD') : '';
}

interface ReceiptGridRow {
  id: string;
  siteId: string;
  materialId: string;
  quantity: string;
  rate: string;
  reference: string;
  supplierId: string;
}

interface IssueGridRow {
  id: string;
  siteId: string;
  materialId: string;
  quantity: string;
  activity: string;
  isBillable: boolean;
}

let nextMatRowSeq = 1;
const makeReceiptRow = (defaultSiteId = ''): ReceiptGridRow => ({
  id: `mat-rcpt-${nextMatRowSeq++}`,
  siteId: defaultSiteId,
  materialId: '',
  quantity: '',
  rate: '',
  reference: '',
  supplierId: '',
});

const makeIssueRow = (defaultSiteId = ''): IssueGridRow => ({
  id: `mat-iss-${nextMatRowSeq++}`,
  siteId: defaultSiteId,
  materialId: '',
  quantity: '',
  activity: '',
  isBillable: false,
});

function MaterialForm({
  companyId,
  taxCodes = [],
  onClose,
  onSaved,
}: {
  companyId: string;
  taxCodes?: TaxCode[];
  onClose: () => void;
  onSaved: (material: Material) => void;
}) {
  void taxCodes;
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clientErrors: Errors = {};
    if (!code.trim()) clientErrors.code = 'Enter a material code.';
    if (!name.trim()) clientErrors.name = 'Enter the material name.';
    if (!unit.trim()) clientErrors.unit = 'Enter the unit, for example bag or MT.';
    if (Object.keys(clientErrors).length) return setErrors(clientErrors);
    setSaving(true);
    setErrors({});
    try {
      onSaved(
        await createMaterial(companyId, {
          code,
          name,
          unit,
          defaultTaxCodeId: null,
        }),
      );
    } catch (caught) {
      setErrors(errorsFrom(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Box component="form" onSubmit={handleSubmit} noValidate>
      <DialogTitle>New material</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <TextField
            label="Material code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
            fullWidth
            error={Boolean(errors.code)}
            helperText={errors.code}
          />
          <TextField
            label="Material name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            fullWidth
            error={Boolean(errors.name)}
            helperText={errors.name}
          />
          <TextField
            label="Unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            required
            fullWidth
            error={Boolean(errors.unit)}
            helperText={errors.unit ?? 'For example: bag, MT, cum, nos'}
          />
          {/* Default tax code field hidden — tax features disabled */}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" variant="contained" disabled={saving}>
          Save material
        </Button>
      </DialogActions>
    </Box>
  );
}

export function MaterialsSection({
  companyId,
  project,
  materials: initialMaterials,
  suppliers,
  bills: _bills,
  taxCodes = [],
  canRecord,
  onRecorded,
}: {
  companyId: string;
  project: ProjectDetail;
  materials: Material[];
  suppliers: Party[];
  bills: BillSummary[];
  taxCodes?: TaxCode[];
  canRecord: boolean;
  onRecorded: () => void;
}) {
  void _bills;
  const [addedMaterials, setAddedMaterials] = useState<Material[]>([]);
  const [materialDialogOpen, setMaterialDialogOpen] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [toast, setToast] = useState('');

  const activeSites = useMemo(
    () => project.sites.filter((site) => site.status !== 'closed'),
    [project.sites],
  );
  const showSite = activeSites.length >= 2;
  const defaultSiteId = activeSites.length === 1 ? activeSites[0]!.id : '';

  const materials = useMemo(() => {
    const byId = new Map(initialMaterials.map((m) => [m.id, m]));
    for (const m of addedMaterials) byId.set(m.id, m);
    return [...byId.values()].filter((m) => m.active);
  }, [initialMaterials, addedMaterials]);
  const movements = useMemo(
    () => sortMaterialMovements(project.materialMovements ?? []),
    [project.materialMovements],
  );
  const stock = useMemo(() => computeSiteStock(movements), [movements]);
  const stockedMaterials = useMemo(
    () => materials.filter((m) => stock.some((r) => r.materialId === m.id && r.quantityMilli > 0)),
    [materials, stock],
  );
  const totalStockPaise = stock.reduce((sum, r) => sum + r.valuePaise, 0);
  const issuedPaise = movements
    .filter((m) => m.kind === 'issue')
    .reduce((sum, m) => sum + m.valuePaise, 0);
  const open = project.status !== 'closed' && canRecord;

  const [entryMode, setEntryMode] = useState<'receipt' | 'issue'>('receipt');
  const [receiptDate, setReceiptDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [receiptRows, setReceiptRows] = useState<ReceiptGridRow[]>(() => [
    makeReceiptRow(defaultSiteId),
  ]);
  const [receiptErrors, setReceiptErrors] = useState<Record<number, Errors>>({});
  const [receiptBatchError, setReceiptBatchError] = useState<string | null>(null);
  const [savingReceipts, setSavingReceipts] = useState(false);

  const [issueDate, setIssueDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [issueRows, setIssueRows] = useState<IssueGridRow[]>(() => [makeIssueRow(defaultSiteId)]);
  const [issueErrors, setIssueErrors] = useState<Record<number, Errors>>({});
  const [issueBatchError, setIssueBatchError] = useState<string | null>(null);
  const [savingIssues, setSavingIssues] = useState(false);

  const [editingMovement, setEditingMovement] = useState<MaterialMovement | null>(null);
  const [editMovDate, setEditMovDate] = useState<Dayjs | null>(null);
  const [editMovQty, setEditMovQty] = useState('');
  const [editMovRate, setEditMovRate] = useState('');
  const [editMovSupplierId, setEditMovSupplierId] = useState('');
  const [editMovRef, setEditMovRef] = useState('');
  const [editMovActivity, setEditMovActivity] = useState('');
  const [editMovNotes, setEditMovNotes] = useState('');
  const [editMovError, setEditMovError] = useState<string | null>(null);
  const [savingEditMov, setSavingEditMov] = useState(false);
  const [deletingMovement, setDeletingMovement] = useState<MaterialMovement | null>(null);
  const [deletingMovBusy, setDeletingMovBusy] = useState(false);

  function openEditMovement(row: MaterialMovement) {
    setEditingMovement(row);
    setEditMovDate(dayjs(row.movementDate));
    setEditMovQty(formatQuantity(row.quantityMilli));
    setEditMovRate((row.ratePaise / 100).toFixed(2));
    setEditMovSupplierId(row.supplierId ?? '');
    setEditMovRef(row.reference);
    setEditMovActivity(row.activity);
    setEditMovNotes(row.notes);
    setEditMovError(null);
  }

  async function handleSaveEditMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingMovement) return;
    const dateIso = editMovDate && editMovDate.isValid() ? editMovDate.format('YYYY-MM-DD') : '';
    const quantityMilli = parseQuantity(editMovQty);
    const ratePaise = editingMovement.kind === 'receipt' ? rupeesToPaise(editMovRate) : undefined;
    if (
      !dateIso ||
      !Number.isSafeInteger(quantityMilli) ||
      quantityMilli <= 0 ||
      (editingMovement.kind === 'receipt' &&
        (!Number.isSafeInteger(ratePaise) || (ratePaise ?? 0) <= 0))
    ) {
      setEditMovError('Enter a valid date, positive quantity, and positive rate.');
      return;
    }
    setSavingEditMov(true);
    setEditMovError(null);
    try {
      await updateProjectMaterialMovement(companyId, project.id, editingMovement.id, {
        movementDate: dateIso,
        quantityMilli,
        ...(editingMovement.kind === 'receipt'
          ? { ratePaise, supplierId: editMovSupplierId || null, reference: editMovRef.trim() }
          : { activity: editMovActivity.trim() }),
        notes: editMovNotes.trim(),
      });
      setEditingMovement(null);
      setToast('Material movement updated.');
      onRecorded();
    } catch (caught) {
      setEditMovError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setSavingEditMov(false);
    }
  }

  async function handleConfirmDeleteMovement() {
    if (!deletingMovement) return;
    setDeletingMovBusy(true);
    try {
      await deleteProjectMaterialMovement(companyId, project.id, deletingMovement.id);
      setDeletingMovement(null);
      setToast('Material movement deleted.');
      onRecorded();
    } catch (caught) {
      setToast(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
      setDeletingMovement(null);
    } finally {
      setDeletingMovBusy(false);
    }
  }

  function updateReceiptRow(index: number, patch: Partial<ReceiptGridRow>) {
    setReceiptRows((curr) => curr.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    setReceiptErrors((curr) => {
      if (!curr[index]) return curr;
      const next = { ...curr };
      const updated = { ...next[index] };
      for (const k of Object.keys(patch)) delete updated[k];
      if (Object.keys(updated).length === 0) delete next[index];
      else next[index] = updated;
      return next;
    });
    setReceiptBatchError(null);
  }

  function updateIssueRow(index: number, patch: Partial<IssueGridRow>) {
    setIssueRows((curr) => curr.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    setIssueErrors((curr) => {
      if (!curr[index]) return curr;
      const next = { ...curr };
      const updated = { ...next[index] };
      for (const k of Object.keys(patch)) delete updated[k];
      if (Object.keys(updated).length === 0) delete next[index];
      else next[index] = updated;
      return next;
    });
    setIssueBatchError(null);
  }

  async function saveReceiptsBatch() {
    const iso = isoOf(receiptDate);
    if (!iso) {
      setReceiptBatchError('Choose a valid receipt date.');
      return;
    }
    const nextErrs: Record<number, Errors> = {};
    const prepared: Array<{
      siteId: string;
      materialId: string;
      movementDate: string;
      quantityMilli: number;
      ratePaise: number;
      supplierId: string | null;
      billId: string | null;
      reference: string;
      notes: string;
    }> = [];

    receiptRows.forEach((row, index) => {
      const errs: Errors = {};
      const resolvedSiteId = row.siteId || defaultSiteId;
      if (showSite && !resolvedSiteId) errs.siteId = 'Choose site';
      if (!row.materialId) errs.materialId = 'Choose material';
      const qtyMilli = parseQuantity(row.quantity);
      if (!Number.isFinite(qtyMilli) || qtyMilli <= 0) errs.quantity = 'Qty > 0';
      const ratePaise = rupeesToPaise(row.rate);
      if (!Number.isFinite(ratePaise) || ratePaise <= 0) errs.rate = 'Rate > 0';
      if (!row.reference.trim()) errs.reference = 'Enter GRN/Ref';
      if (Object.keys(errs).length > 0) nextErrs[index] = errs;
      else {
        prepared.push({
          siteId: resolvedSiteId,
          materialId: row.materialId,
          movementDate: iso,
          quantityMilli: qtyMilli,
          ratePaise,
          supplierId: row.supplierId || null,
          billId: null,
          reference: row.reference.trim(),
          notes: '',
        });
      }
    });

    if (Object.keys(nextErrs).length > 0) {
      setReceiptErrors(nextErrs);
      setReceiptBatchError('Fix the highlighted receipt rows — nothing was saved yet.');
      return;
    }

    setSavingReceipts(true);
    setReceiptErrors({});
    setReceiptBatchError(null);
    try {
      for (const payload of prepared) {
        await recordMaterialReceipt(companyId, project.id, payload);
      }
      setReceiptRows([makeReceiptRow(defaultSiteId)]);
      setToast(
        `Recorded ${prepared.length} material ${prepared.length === 1 ? 'receipt' : 'receipts'}.`,
      );
      onRecorded();
    } catch (caught) {
      setReceiptBatchError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setSavingReceipts(false);
    }
  }

  async function saveIssuesBatch() {
    const iso = isoOf(issueDate);
    if (!iso) {
      setIssueBatchError('Choose a valid issue date.');
      return;
    }
    const nextErrs: Record<number, Errors> = {};
    const remainingStock = new Map<string, number>();
    for (const s of stock) {
      remainingStock.set(`${s.siteId}:${s.materialId}`, s.quantityMilli);
    }

    const prepared: Array<{
      siteId: string;
      materialId: string;
      movementDate: string;
      quantityMilli: number;
      activity: string;
      isBillable: boolean;
    }> = [];

    issueRows.forEach((row, index) => {
      const errs: Errors = {};
      const resolvedSiteId =
        row.siteId ||
        defaultSiteId ||
        stock.find((s) => s.materialId === row.materialId && s.quantityMilli > 0)?.siteId ||
        '';
      if (showSite && !row.siteId) errs.siteId = 'Choose site';
      if (!row.materialId) errs.materialId = 'Choose material';
      const qtyMilli = parseQuantity(row.quantity);
      if (!Number.isFinite(qtyMilli) || qtyMilli <= 0) errs.quantity = 'Qty > 0';
      if (!row.activity.trim()) errs.activity = 'Enter activity';
      if (!errs.materialId && !errs.quantity && resolvedSiteId) {
        const key = `${resolvedSiteId}:${row.materialId}`;
        const available = remainingStock.get(key) ?? 0;
        if (qtyMilli > available) {
          errs.quantity = `Only ${formatQuantity(available)} in stock`;
        } else {
          remainingStock.set(key, available - qtyMilli);
        }
      }
      if (Object.keys(errs).length > 0) nextErrs[index] = errs;
      else {
        prepared.push({
          siteId: resolvedSiteId,
          materialId: row.materialId,
          movementDate: iso,
          quantityMilli: qtyMilli,
          activity: row.activity.trim(),
          isBillable: Boolean(row.isBillable),
        });
      }
    });

    if (Object.keys(nextErrs).length > 0) {
      setIssueErrors(nextErrs);
      setIssueBatchError('Fix the highlighted issue rows — nothing was saved yet.');
      return;
    }

    setSavingIssues(true);
    setIssueErrors({});
    setIssueBatchError(null);
    try {
      for (const payload of prepared) {
        await recordMaterialIssue(companyId, project.id, payload);
      }
      setIssueRows([makeIssueRow(defaultSiteId)]);
      setToast(
        `Issued ${prepared.length} material ${prepared.length === 1 ? 'entry' : 'entries'} to project.`,
      );
      onRecorded();
    } catch (caught) {
      setIssueBatchError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setSavingIssues(false);
    }
  }

  const receiptColumns: QuickEntryColumn<ReceiptGridRow>[] = [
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
                disabled={savingReceipts}
                onChange={(e) => updateReceiptRow(rowIndex, { siteId: e.target.value })}
                error={Boolean(ctx.fieldErrors.siteId)}
                helperText={ctx.fieldErrors.siteId}
                slotProps={{
                  select: {
                    SelectDisplayProps: { 'aria-label': `Receipt site row ${rowIndex + 1}` },
                  },
                }}
              >
                {activeSites.map((s) => (
                  <MenuItem key={s.id} value={s.id}>
                    {`${s.code} · ${s.name}`}
                  </MenuItem>
                ))}
              </TextField>
            ),
          } satisfies QuickEntryColumn<ReceiptGridRow>,
        ]
      : []),
    {
      key: 'materialId',
      label: 'Material',
      minWidth: 180,
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          select
          size="small"
          fullWidth
          value={row.materialId}
          disabled={savingReceipts}
          onChange={(e) => updateReceiptRow(rowIndex, { materialId: e.target.value })}
          error={Boolean(ctx.fieldErrors.materialId)}
          helperText={ctx.fieldErrors.materialId}
          slotProps={{
            select: { SelectDisplayProps: { 'aria-label': `Material row ${rowIndex + 1}` } },
          }}
        >
          {materials.map((m) => (
            <MenuItem key={m.id} value={m.id}>
              {`${materialLabel(m)} (${m.unit})`}
            </MenuItem>
          ))}
        </TextField>
      ),
    },
    {
      key: 'quantity',
      label: 'Qty',
      width: 105,
      align: 'right',
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          value={row.quantity}
          disabled={savingReceipts}
          onChange={(e) => updateReceiptRow(rowIndex, { quantity: e.target.value })}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.quantity)}
          helperText={ctx.fieldErrors.quantity}
          slotProps={{
            htmlInput: { inputMode: 'decimal', 'aria-label': `Receipt qty row ${rowIndex + 1}` },
          }}
        />
      ),
    },
    {
      key: 'rate',
      label: 'Rate (₹)',
      width: 115,
      align: 'right',
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          value={row.rate}
          disabled={savingReceipts}
          onChange={(e) => updateReceiptRow(rowIndex, { rate: e.target.value })}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.rate)}
          helperText={ctx.fieldErrors.rate}
          slotProps={{
            htmlInput: { inputMode: 'decimal', 'aria-label': `Receipt rate row ${rowIndex + 1}` },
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
        const qty = parseQuantity(row.quantity);
        const rate = rupeesToPaise(row.rate);
        const amt =
          Number.isFinite(qty) && qty > 0 && Number.isFinite(rate) && rate > 0
            ? Math.round((qty * rate) / 1000)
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
      key: 'reference',
      label: 'GRN / Challan #',
      minWidth: 140,
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          value={row.reference}
          disabled={savingReceipts}
          onChange={(e) => updateReceiptRow(rowIndex, { reference: e.target.value })}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.reference)}
          helperText={ctx.fieldErrors.reference}
          slotProps={{
            htmlInput: { 'aria-label': `GRN reference row ${rowIndex + 1}` },
          }}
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
          disabled={savingReceipts}
          onChange={(e) => updateReceiptRow(rowIndex, { supplierId: e.target.value })}
          slotProps={{
            select: { SelectDisplayProps: { 'aria-label': `Supplier row ${rowIndex + 1}` } },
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
  ];

  const issueColumns: QuickEntryColumn<IssueGridRow>[] = [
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
                disabled={savingIssues}
                onChange={(e) => updateIssueRow(rowIndex, { siteId: e.target.value })}
                error={Boolean(ctx.fieldErrors.siteId)}
                helperText={ctx.fieldErrors.siteId}
                slotProps={{
                  select: {
                    SelectDisplayProps: { 'aria-label': `Issue site row ${rowIndex + 1}` },
                  },
                }}
              >
                {activeSites.map((s) => (
                  <MenuItem key={s.id} value={s.id}>
                    {`${s.code} · ${s.name}`}
                  </MenuItem>
                ))}
              </TextField>
            ),
          } satisfies QuickEntryColumn<IssueGridRow>,
        ]
      : []),
    {
      key: 'materialId',
      label: 'Material',
      minWidth: 190,
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          select
          size="small"
          fullWidth
          value={row.materialId}
          disabled={savingIssues}
          onChange={(e) => updateIssueRow(rowIndex, { materialId: e.target.value })}
          error={Boolean(ctx.fieldErrors.materialId)}
          helperText={ctx.fieldErrors.materialId}
          slotProps={{
            select: { SelectDisplayProps: { 'aria-label': `Issue material row ${rowIndex + 1}` } },
          }}
        >
          {stockedMaterials.map((m) => (
            <MenuItem key={m.id} value={m.id}>
              {`${materialLabel(m)} (${m.unit})`}
            </MenuItem>
          ))}
        </TextField>
      ),
    },
    {
      key: 'quantity',
      label: 'Qty',
      width: 110,
      align: 'right',
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          value={row.quantity}
          disabled={savingIssues}
          onChange={(e) => updateIssueRow(rowIndex, { quantity: e.target.value })}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.quantity)}
          helperText={ctx.fieldErrors.quantity}
          slotProps={{
            htmlInput: { inputMode: 'decimal', 'aria-label': `Issue qty row ${rowIndex + 1}` },
          }}
        />
      ),
    },
    {
      key: 'activity',
      label: 'Activity',
      minWidth: 180,
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          placeholder="Slab casting / Brickwork"
          value={row.activity}
          disabled={savingIssues}
          onChange={(e) => updateIssueRow(rowIndex, { activity: e.target.value })}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.activity)}
          helperText={ctx.fieldErrors.activity}
          slotProps={{
            htmlInput: { 'aria-label': `Issue activity row ${rowIndex + 1}` },
          }}
        />
      ),
    },
    {
      key: 'isBillable',
      label: 'Billable',
      width: 85,
      renderCell: (row, rowIndex) => (
        <Checkbox
          size="small"
          checked={row.isBillable}
          disabled={savingIssues || !project.clientId}
          onChange={(e) => updateIssueRow(rowIndex, { isBillable: e.target.checked })}
          slotProps={{ input: { 'aria-label': `Issue billable row ${rowIndex + 1}` } }}
        />
      ),
    },
  ];

  const stockColumns: GridColDef<SiteStockRow>[] = [
    {
      field: 'site',
      headerName: 'Site',
      flex: 1,
      valueGetter: (_v, r) => `${r.siteCode} · ${r.siteName}`,
    },
    {
      field: 'material',
      headerName: 'Material',
      flex: 1.2,
      valueGetter: (_v, r) => `${r.materialCode} · ${r.materialName}`,
    },
    { field: 'unit', headerName: 'Unit', width: 80 },
    {
      field: 'receivedMilli',
      headerName: 'Received',
      ...money,
      width: 110,
      valueFormatter: (v: number) => formatQuantity(v),
    },
    {
      field: 'issuedMilli',
      headerName: 'Issued',
      ...money,
      width: 110,
      valueFormatter: (v: number) => formatQuantity(v),
    },
    {
      field: 'quantityMilli',
      headerName: 'In stock',
      ...money,
      width: 110,
      valueFormatter: (v: number) => formatQuantity(v),
    },
    {
      field: 'averageRatePaise',
      headerName: 'Avg rate',
      ...money,
      width: 120,
      valueFormatter: (v: number) => formatPaise(v),
    },
    {
      field: 'valuePaise',
      headerName: 'Stock value',
      ...money,
      width: 140,
      valueFormatter: (v: number) => formatPaise(v),
    },
  ];

  const movementColumns: GridColDef<MaterialMovement>[] = [
    {
      field: 'movementDate',
      headerName: 'Date',
      width: 110,
      valueFormatter: (v: string) => formatIsoDate(v),
    },
    {
      field: 'kind',
      headerName: 'Type',
      width: 140,
      valueFormatter: (v: MaterialMovement['kind']) => MATERIAL_MOVEMENT_KIND_LABELS[v],
    },
    { field: 'siteCode', headerName: 'Site', width: 100 },
    {
      field: 'material',
      headerName: 'Material',
      flex: 1,
      valueGetter: (_v, r) => `${r.materialCode} · ${r.materialName}`,
    },
    {
      field: 'details',
      headerName: 'Details',
      flex: 1.3,
      valueGetter: (_v, r) =>
        r.kind === 'receipt'
          ? [`GRN ${r.reference}`, r.supplierName].filter(Boolean).join(' · ')
          : r.activity,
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
      field: 'quantityMilli',
      headerName: 'Quantity',
      ...money,
      width: 120,
      valueGetter: (_v, r) => `${formatQuantity(r.quantityMilli)} ${r.unit}`,
    },
    {
      field: 'ratePaise',
      headerName: 'Rate',
      ...money,
      width: 110,
      valueFormatter: (v: number) => formatPaise(v),
    },
    {
      field: 'valuePaise',
      headerName: 'Value',
      ...money,
      width: 130,
      valueFormatter: (v: number) => formatPaise(v),
    },
    {
      field: 'billability',
      headerName: 'Billability',
      width: 165,
      sortable: false,
      renderCell: ({ row }) => {
        if (row.kind !== 'issue') {
          return (
            <Typography variant="body2" color="text.secondary">
              —
            </Typography>
          );
        }
        if (row.billedInvoiceId && row.billedInvoiceNumber) {
          return (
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
          );
        }
        return (
          <Chip
            size="small"
            color={row.isBillable ? 'success' : 'default'}
            variant={row.isBillable ? 'filled' : 'outlined'}
            label={row.isBillable ? 'Billable' : 'Non-billable'}
          />
        );
      },
    },
    ...(canRecord
      ? [
          {
            field: 'actions',
            headerName: 'Actions',
            width: 235,
            sortable: false,
            renderCell: ({ row }: { row: MaterialMovement }) => {
              if (row.billedInvoiceId) return null;
              const next = !row.isBillable;
              return (
                <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', height: '100%' }}>
                  {row.kind === 'issue' && (
                    <Button
                      size="small"
                      disabled={togglingId !== null || (next && !project.clientId)}
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleToggleBillable(row);
                      }}
                      aria-label={`${row.isBillable ? 'Mark non-billable' : 'Mark billable'} material issue ${row.materialCode} ${row.activity}`}
                    >
                      {row.isBillable ? 'Mark non-billable' : 'Mark billable'}
                    </Button>
                  )}
                  <Tooltip title={`Edit material ${row.kind}`}>
                    <IconButton
                      size="small"
                      aria-label={`Edit material ${row.kind} ${row.materialCode}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        openEditMovement(row);
                      }}
                    >
                      <EditIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title={`Delete material ${row.kind}`}>
                    <IconButton
                      size="small"
                      color="error"
                      aria-label={`Delete material ${row.kind} ${row.materialCode}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setDeletingMovement(row);
                      }}
                    >
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Stack>
              );
            },
          } satisfies GridColDef<MaterialMovement>,
        ]
      : []),
  ];

  async function handleToggleBillable(row: MaterialMovement) {
    setTogglingId(row.id);
    try {
      const next = !row.isBillable;
      await toggleMaterialIssueBillable(companyId, project.id, row.id, next);
      setToast(`Marked material issue as ${next ? 'Billable' : 'Non-billable'}.`);
      onRecorded();
    } catch (caught) {
      setToast(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby="materials-heading"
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
        <Typography variant="h6" component="h2" id="materials-heading">
          Materials
        </Typography>
        {open && (
          <Button
            size="small"
            variant="outlined"
            startIcon={<AddIcon />}
            onClick={() => setMaterialDialogOpen(true)}
          >
            + Quick add material
          </Button>
        )}
      </Stack>

      <Stack direction="row" spacing={4} sx={{ px: { xs: 2, sm: 3 }, pb: 2 }}>
        <Box>
          <Typography variant="caption" color="text.secondary" component="p">
            Site stock value
          </Typography>
          <Typography aria-label="Site stock value">{formatPaise(totalStockPaise)}</Typography>
        </Box>
        <Box>
          <Typography variant="caption" color="text.secondary" component="p">
            Issued to project
          </Typography>
          <Typography aria-label="Material issued to project">
            {formatPaise(issuedPaise)}
          </Typography>
        </Box>
      </Stack>

      {open && (
        <Box sx={{ px: { xs: 2, sm: 3 }, pb: 2.5 }}>
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Stack spacing={2}>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1.5}
                sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
              >
                <Tabs
                  value={entryMode}
                  onChange={(_e, next: 'receipt' | 'issue') => setEntryMode(next)}
                  aria-label="Material movement entry mode"
                  variant="scrollable"
                  scrollButtons="auto"
                  allowScrollButtonsMobile
                >
                  <Tab value="receipt" label="Receive stock (GRN)" />
                  <Tab value="issue" label="Issue to site" />
                </Tabs>
                {entryMode === 'receipt' ? (
                  <DatePicker
                    label="Receipt date"
                    value={receiptDate}
                    onChange={(next) => setReceiptDate(next)}
                    format="DD/MM/YYYY"
                    slotProps={{ textField: { size: 'small', required: true } }}
                  />
                ) : (
                  <DatePicker
                    label="Issue date"
                    value={issueDate}
                    onChange={(next) => setIssueDate(next)}
                    format="DD/MM/YYYY"
                    slotProps={{ textField: { size: 'small', required: true } }}
                  />
                )}
              </Stack>

              {entryMode === 'receipt' ? (
                <>
                  <QuickEntryGrid
                    ariaLabel="Quick material receipt entry"
                    columns={receiptColumns}
                    rows={receiptRows}
                    errors={receiptErrors}
                    batchError={receiptBatchError}
                    disabled={savingReceipts}
                    addLabel="Add receipt row"
                    onAddRow={() =>
                      setReceiptRows((curr) => [...curr, makeReceiptRow(defaultSiteId)])
                    }
                    onRemoveRow={(idx) => {
                      setReceiptRows((curr) => curr.filter((_, i) => i !== idx));
                      setReceiptErrors({});
                    }}
                  />
                  <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
                    <Button
                      type="button"
                      variant="contained"
                      disabled={savingReceipts}
                      onClick={() => void saveReceiptsBatch()}
                    >
                      Save receipts
                    </Button>
                  </Stack>
                </>
              ) : (
                <>
                  {stockedMaterials.length === 0 && (
                    <Alert severity="info">
                      Receive stock on the &ldquo;Receive stock (GRN)&rdquo; tab before issuing
                      materials to site work.
                    </Alert>
                  )}
                  <QuickEntryGrid
                    ariaLabel="Quick material issue entry"
                    columns={issueColumns}
                    rows={issueRows}
                    errors={issueErrors}
                    batchError={issueBatchError}
                    disabled={savingIssues || stockedMaterials.length === 0}
                    addLabel="Add issue row"
                    onAddRow={() => setIssueRows((curr) => [...curr, makeIssueRow(defaultSiteId)])}
                    onRemoveRow={(idx) => {
                      setIssueRows((curr) => curr.filter((_, i) => i !== idx));
                      setIssueErrors({});
                    }}
                  />
                  <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
                    <Button
                      type="button"
                      variant="contained"
                      disabled={savingIssues || stockedMaterials.length === 0}
                      onClick={() => void saveIssuesBatch()}
                    >
                      Save issues
                    </Button>
                  </Stack>
                </>
              )}
            </Stack>
          </Paper>
        </Box>
      )}

      <Typography variant="subtitle2" component="h3" sx={{ px: 3, pb: 1, fontWeight: 600 }}>
        Site stock
      </Typography>
      <DataGrid
        aria-label="Site stock"
        rows={stock}
        columns={stockColumns}
        autoHeight
        disableVirtualization
        disableRowSelectionOnClick
        hideFooter={stock.length <= 50}
        localeText={{ noRowsLabel: 'No material received at this project’s sites yet.' }}
        sx={{ border: 0 }}
      />
      <Typography variant="subtitle2" component="h3" sx={{ px: 3, pt: 2, pb: 1, fontWeight: 600 }}>
        Material movements
      </Typography>
      <DataGrid
        aria-label="Material movements"
        rows={movements}
        columns={movementColumns}
        autoHeight
        disableVirtualization
        disableRowSelectionOnClick
        hideFooter={movements.length <= 50}
        localeText={{ noRowsLabel: 'No material receipts or issues recorded yet.' }}
        sx={{ border: 0 }}
      />

      <Dialog
        open={materialDialogOpen}
        onClose={() => setMaterialDialogOpen(false)}
        fullWidth
        maxWidth="xs"
      >
        {materialDialogOpen && (
          <MaterialForm
            companyId={companyId}
            taxCodes={taxCodes}
            onClose={() => setMaterialDialogOpen(false)}
            onSaved={(m) => {
              setAddedMaterials((list) => [...list, m]);
              setReceiptRows((curr) => {
                const idx = curr.findIndex((r) => !r.materialId);
                if (idx === -1) return curr;
                return curr.map((r, i) => (i === idx ? { ...r, materialId: m.id } : r));
              });
              setMaterialDialogOpen(false);
              setToast(`Material ${m.name} added.`);
            }}
          />
        )}
      </Dialog>

      <Dialog
        open={Boolean(editingMovement)}
        onClose={() => !savingEditMov && setEditingMovement(null)}
        fullWidth
        maxWidth="sm"
        aria-labelledby="edit-movement-title"
      >
        <Box component="form" onSubmit={handleSaveEditMovement} noValidate>
          <DialogTitle id="edit-movement-title">
            {editingMovement?.kind === 'receipt' ? 'Edit material receipt' : 'Edit material issue'}
          </DialogTitle>
          <DialogContent>
            <Stack spacing={2} sx={{ pt: 1 }}>
              {editMovError && <Alert severity="error">{editMovError}</Alert>}
              <DatePicker
                label="Date"
                value={editMovDate}
                onChange={setEditMovDate}
                format="DD/MM/YYYY"
                slotProps={{ textField: { fullWidth: true, required: true } }}
              />
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  label="Quantity"
                  value={editMovQty}
                  onChange={(e) => setEditMovQty(e.target.value)}
                  required
                  fullWidth
                  slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
                />
                {editingMovement?.kind === 'receipt' && (
                  <TextField
                    label="Rate (₹)"
                    value={editMovRate}
                    onChange={(e) => setEditMovRate(e.target.value)}
                    required
                    fullWidth
                    slotProps={{
                      htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                    }}
                  />
                )}
              </Stack>
              {editingMovement?.kind === 'receipt' ? (
                <>
                  <TextField
                    label="GRN / Challan #"
                    value={editMovRef}
                    onChange={(e) => setEditMovRef(e.target.value)}
                    fullWidth
                  />
                  <TextField
                    select
                    label="Supplier"
                    value={editMovSupplierId}
                    onChange={(e) => setEditMovSupplierId(e.target.value)}
                    fullWidth
                  >
                    <MenuItem value="">None</MenuItem>
                    {suppliers.map((sup) => (
                      <MenuItem key={sup.id} value={sup.id}>
                        {sup.name}
                      </MenuItem>
                    ))}
                  </TextField>
                </>
              ) : (
                <TextField
                  label="Activity"
                  value={editMovActivity}
                  onChange={(e) => setEditMovActivity(e.target.value)}
                  fullWidth
                />
              )}
              <TextField
                label="Notes"
                value={editMovNotes}
                onChange={(e) => setEditMovNotes(e.target.value)}
                fullWidth
              />
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setEditingMovement(null)} disabled={savingEditMov}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={savingEditMov}>
              {savingEditMov ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>

      <Dialog
        open={Boolean(deletingMovement)}
        onClose={() => !deletingMovBusy && setDeletingMovement(null)}
        aria-labelledby="delete-movement-title"
      >
        <DialogTitle id="delete-movement-title">Delete material movement?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Delete this material {deletingMovement?.kind} for {deletingMovement?.materialName} (
            {deletingMovement ? formatPaise(deletingMovement.valuePaise) : ''})
            {deletingMovement?.billId ? ' and its linked GRN supplier bill' : ''}?
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeletingMovement(null)} disabled={deletingMovBusy}>
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            disabled={deletingMovBusy}
            onClick={() => void handleConfirmDeleteMovement()}
          >
            {deletingMovBusy ? 'Deleting…' : 'Delete'}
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
