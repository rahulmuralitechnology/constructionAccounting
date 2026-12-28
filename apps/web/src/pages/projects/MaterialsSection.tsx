import { useMemo, useState, type FormEvent } from 'react';
import { Link as RouterLink } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete, { createFilterOptions } from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/Edit';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  collectProjectMaterialCostMovements,
  formatIsoDate,
  formatPaise,
  formatQuantity,
  MATERIAL_MOVEMENT_KIND_LABELS,
  parseQuantity,
  rupeesToPaise,
  sortMaterialMovements,
  // taxCodeLabel,
  todayInIndia,
  type BankAccount,
  type BillSummary,
  type Ledger,
  type LedgerGroup,
  type Material,
  type MaterialMovement,
  type Party,
  type PettyCashFundSummary,
  type ProjectDetail,
  type TaxCode,
} from '@ledgerworks/domain';
import { QuickEntryGrid, type QuickEntryColumn } from '@ledgerworks/ui';
import {
  ApiError,
  createMaterial,
  deleteProjectMaterialMovement,
  recordMaterialReceipt,
  toggleMaterialIssueBillable,
  updateProjectMaterialMovement,
} from '../../api';
import { listCategorizedCashAndBankOptions } from '../../components/defaultLedgers';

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
  narration: string;
  quantity: string;
  amount: string;
  sourceKey: string;
  isBillable: boolean;
}

interface SourceOption {
  key: string;
  group: 'Suppliers' | 'Contractors & Payables' | 'Petty Cash' | 'Cash Accounts' | 'Bank Accounts';
  kind: 'supplier' | 'petty_cash_fund' | 'account';
  supplierId?: string;
  pettyCashFundId?: string;
  ledgerId?: string;
  label: string;
}

const SOURCE_GROUP_ORDER: Record<SourceOption['group'], number> = {
  Suppliers: 0,
  'Contractors & Payables': 1,
  'Petty Cash': 2,
  'Cash Accounts': 3,
  'Bank Accounts': 4,
};

type MaterialOption =
  | { kind: 'existing'; material: Material; label: string }
  | { kind: 'create'; inputValue: string; label: string };

const materialFilter = createFilterOptions<MaterialOption>();

function buildMaterialCode(name: string, existing: readonly Material[]): string {
  const existingCodes = new Set(existing.map((m) => m.code.toUpperCase()));
  const base =
    name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 14) || 'MAT';
  if (!existingCodes.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base.slice(0, 19 - String(i).length)}-${i}`;
    if (!existingCodes.has(candidate)) return candidate;
  }
  return `MAT-${Date.now().toString().slice(-8)}`;
}

let nextMatRowSeq = 1;
const makeReceiptRow = (defaultSiteId = '', defaultBillable = false): ReceiptGridRow => ({
  id: `mat-rcpt-${nextMatRowSeq++}`,
  siteId: defaultSiteId,
  materialId: '',
  narration: '',
  quantity: '',
  amount: '',
  sourceKey: '',
  isBillable: defaultBillable,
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
  assetLedgers = [],
  ledgerGroups = [],
  bankAccounts = [],
  pettyCashFunds = [],
  bills: _bills,
  taxCodes = [],
  canRecord,
  onRecorded,
}: {
  companyId: string;
  project: ProjectDetail;
  materials: Material[];
  suppliers: Party[];
  assetLedgers?: Ledger[];
  ledgerGroups?: LedgerGroup[];
  bankAccounts?: BankAccount[];
  pettyCashFunds?: PettyCashFundSummary[];
  bills: BillSummary[];
  taxCodes?: TaxCode[];
  canRecord: boolean;
  onRecorded: () => void;
}) {
  void _bills;
  const [addedMaterials, setAddedMaterials] = useState<Material[]>([]);
  const [creatingMaterialRowIdx, setCreatingMaterialRowIdx] = useState<number | null>(null);
  const [materialDialogOpen, setMaterialDialogOpen] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [toast, setToast] = useState('');

  const activeSites = useMemo(
    () => project.sites.filter((site) => site.status !== 'closed'),
    [project.sites],
  );
  const activeSiteIds = useMemo(() => new Set(activeSites.map((s) => s.id)), [activeSites]);
  const showSite = activeSites.length >= 2;
  const defaultSiteId = activeSites.length === 1 ? activeSites[0]!.id : '';
  const defaultBillable = Boolean(project.clientId);

  const materials = useMemo(() => {
    const byId = new Map(initialMaterials.map((m) => [m.id, m]));
    for (const m of addedMaterials) byId.set(m.id, m);
    return [...byId.values()].filter((m) => m.active);
  }, [initialMaterials, addedMaterials]);

  const materialOptions = useMemo<MaterialOption[]>(
    () =>
      materials.map((m) => ({
        kind: 'existing' as const,
        material: m,
        label: m.name,
      })),
    [materials],
  );

  const sourceOptions = useMemo<SourceOption[]>(() => {
    const supplierOpts: SourceOption[] = [];
    const contractorOpts: SourceOption[] = [];
    for (const p of suppliers) {
      if (!p.active) continue;
      const option: SourceOption = {
        key: `sup:${p.id}`,
        group: p.type === 'supplier' ? 'Suppliers' : 'Contractors & Payables',
        kind: 'supplier',
        supplierId: p.id,
        label: p.name,
      };
      if (p.type === 'supplier') supplierOpts.push(option);
      else contractorOpts.push(option);
    }
    supplierOpts.sort((a, b) => a.label.localeCompare(b.label));
    contractorOpts.sort((a, b) => a.label.localeCompare(b.label));

    const pettyOpts: SourceOption[] = [];
    const cashOpts: SourceOption[] = [];
    const bankOpts: SourceOption[] = [];
    const pettyLedgerIds = new Set<string>();
    for (const fund of pettyCashFunds) {
      if (!fund.active) continue;
      pettyLedgerIds.add(fund.ledgerId);
      pettyOpts.push({
        key: `pcf:${fund.id}`,
        group: 'Petty Cash',
        kind: 'petty_cash_fund',
        pettyCashFundId: fund.id,
        ledgerId: fund.ledgerId,
        label: fund.custodianName ? `${fund.name} (${fund.custodianName})` : fund.name,
      });
    }

    const addedLedgerIds = new Set<string>(pettyLedgerIds);
    for (const opt of listCategorizedCashAndBankOptions({
      ledgers: assetLedgers,
      ledgerGroups,
      bankAccounts,
    })) {
      if (addedLedgerIds.has(opt.ledgerId)) continue;
      addedLedgerIds.add(opt.ledgerId);
      if (opt.category === 'petty_cash') {
        pettyOpts.push({
          key: `led:${opt.ledgerId}`,
          group: 'Petty Cash',
          kind: 'account',
          ledgerId: opt.ledgerId,
          label: opt.label,
        });
      } else if (opt.category === 'cash') {
        cashOpts.push({
          key: `led:${opt.ledgerId}`,
          group: 'Cash Accounts',
          kind: 'account',
          ledgerId: opt.ledgerId,
          label: opt.label,
        });
      } else {
        bankOpts.push({
          key: `led:${opt.ledgerId}`,
          group: 'Bank Accounts',
          kind: 'account',
          ledgerId: opt.ledgerId,
          label: opt.label,
        });
      }
    }

    return [...supplierOpts, ...contractorOpts, ...pettyOpts, ...cashOpts, ...bankOpts];
  }, [suppliers, pettyCashFunds, bankAccounts, assetLedgers, ledgerGroups]);

  const sourceByKey = useMemo(() => new Map(sourceOptions.map((o) => [o.key, o])), [sourceOptions]);

  const movements = useMemo(
    () => sortMaterialMovements(project.materialMovements ?? []),
    [project.materialMovements],
  );
  const hasLegacyIssues = useMemo(() => movements.some((m) => m.kind === 'issue'), [movements]);
  const totalMaterialsPaise = useMemo(
    () =>
      collectProjectMaterialCostMovements(movements, project.id).reduce(
        (sum, m) => sum + m.valuePaise,
        0,
      ),
    [movements, project.id],
  );
  const billableMaterialsPaise = useMemo(
    () =>
      movements
        .filter((m) => m.isBillable || Boolean(m.billedInvoiceId))
        .reduce((sum, m) => sum + m.valuePaise, 0),
    [movements],
  );
  const open = project.status !== 'closed' && canRecord;

  const [receiptDate, setReceiptDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [receiptRows, setReceiptRows] = useState<ReceiptGridRow[]>(() => [
    makeReceiptRow(defaultSiteId, defaultBillable),
  ]);
  const [receiptErrors, setReceiptErrors] = useState<Record<number, Errors>>({});
  const [receiptBatchError, setReceiptBatchError] = useState<string | null>(null);
  const [savingReceipts, setSavingReceipts] = useState(false);

  const [editingMovement, setEditingMovement] = useState<MaterialMovement | null>(null);
  const [editMovDate, setEditMovDate] = useState<Dayjs | null>(null);
  const [editMovQty, setEditMovQty] = useState('');
  const [editMovAmount, setEditMovAmount] = useState('');
  const [editMovSourceKey, setEditMovSourceKey] = useState('');
  const [editMovRef, setEditMovRef] = useState('');
  const [editMovActivity, setEditMovActivity] = useState('');
  const [editMovNotes, setEditMovNotes] = useState('');
  const [editMovBillable, setEditMovBillable] = useState(false);
  const [editMovError, setEditMovError] = useState<string | null>(null);
  const [savingEditMov, setSavingEditMov] = useState(false);
  const [deletingMovement, setDeletingMovement] = useState<MaterialMovement | null>(null);
  const [deletingMovBusy, setDeletingMovBusy] = useState(false);

  const editSourceOptions = useMemo<SourceOption[]>(() => {
    if (!editingMovement) return sourceOptions;
    const keys = new Set(sourceOptions.map((o) => o.key));
    const extras: SourceOption[] = [];

    if (editingMovement.supplierId && !keys.has(`sup:${editingMovement.supplierId}`)) {
      const sup = suppliers.find((p) => p.id === editingMovement.supplierId);
      extras.push({
        key: `sup:${editingMovement.supplierId}`,
        group: sup?.type && sup.type !== 'supplier' ? 'Contractors & Payables' : 'Suppliers',
        kind: 'supplier',
        supplierId: editingMovement.supplierId,
        label: `${sup?.name ?? editingMovement.supplierName ?? 'Payable party'} (inactive)`,
      });
    }
    if (editingMovement.pettyCashFundId && !keys.has(`pcf:${editingMovement.pettyCashFundId}`)) {
      const fund = pettyCashFunds.find((f) => f.id === editingMovement.pettyCashFundId);
      const baseLabel = fund
        ? fund.custodianName
          ? `${fund.name} (${fund.custodianName})`
          : fund.name
        : (editingMovement.pettyCashFundName ?? 'Petty cash fund');
      extras.push({
        key: `pcf:${editingMovement.pettyCashFundId}`,
        group: 'Petty Cash',
        kind: 'petty_cash_fund',
        pettyCashFundId: editingMovement.pettyCashFundId,
        ledgerId: fund?.ledgerId ?? editingMovement.paidFromLedgerId ?? undefined,
        label: `${baseLabel} (inactive)`,
      });
    }
    if (
      !editingMovement.pettyCashFundId &&
      editingMovement.paidFromLedgerId &&
      !keys.has(`led:${editingMovement.paidFromLedgerId}`)
    ) {
      const acc = bankAccounts.find((a) => a.ledgerId === editingMovement.paidFromLedgerId);
      const ledger = assetLedgers.find((l) => l.id === editingMovement.paidFromLedgerId);
      const group: SourceOption['group'] =
        acc?.accountType === 'petty_cash'
          ? 'Petty Cash'
          : acc?.accountType === 'cash'
            ? 'Cash Accounts'
            : 'Bank Accounts';
      extras.push({
        key: `led:${editingMovement.paidFromLedgerId}`,
        group,
        kind: 'account',
        ledgerId: editingMovement.paidFromLedgerId,
        label: `${acc?.name ?? ledger?.name ?? editingMovement.paidFromLedgerName ?? 'Account'} (inactive)`,
      });
    }

    if (extras.length === 0) return sourceOptions;
    return [...sourceOptions, ...extras].sort(
      (a, b) => SOURCE_GROUP_ORDER[a.group] - SOURCE_GROUP_ORDER[b.group],
    );
  }, [editingMovement, sourceOptions, suppliers, pettyCashFunds, bankAccounts, assetLedgers]);

  const editSourceByKey = useMemo(
    () => new Map(editSourceOptions.map((o) => [o.key, o])),
    [editSourceOptions],
  );

  function sourceKeyOfMovement(row: MaterialMovement): string {
    if (row.supplierId) return `sup:${row.supplierId}`;
    if (row.pettyCashFundId) return `pcf:${row.pettyCashFundId}`;
    if (row.paidFromLedgerId) return `led:${row.paidFromLedgerId}`;
    return '';
  }

  function resolveSourcePayload(
    sourceKey: string,
    lookup: Map<string, SourceOption> = sourceByKey,
  ) {
    const selected = lookup.get(sourceKey);
    if (!selected) {
      return { supplierId: null, paidFromLedgerId: null, pettyCashFundId: null };
    }
    if (selected.kind === 'supplier') {
      return {
        supplierId: selected.supplierId ?? null,
        paidFromLedgerId: null,
        pettyCashFundId: null,
      };
    }
    if (selected.kind === 'petty_cash_fund') {
      return {
        supplierId: null,
        paidFromLedgerId: selected.ledgerId ?? null,
        pettyCashFundId: selected.pettyCashFundId ?? null,
      };
    }
    return {
      supplierId: null,
      paidFromLedgerId: selected.ledgerId ?? null,
      pettyCashFundId: null,
    };
  }

  function openEditMovement(row: MaterialMovement) {
    setEditingMovement(row);
    setEditMovDate(dayjs(row.movementDate));
    setEditMovQty(row.quantityMilli > 0 ? formatQuantity(row.quantityMilli) : '');
    setEditMovAmount((row.valuePaise / 100).toFixed(2));
    setEditMovSourceKey(sourceKeyOfMovement(row));
    setEditMovRef(row.reference);
    setEditMovActivity(row.activity);
    setEditMovNotes(row.notes);
    setEditMovBillable(Boolean(row.isBillable));
    setEditMovError(null);
  }

  async function handleSaveEditMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingMovement) return;
    const dateIso = editMovDate && editMovDate.isValid() ? editMovDate.format('YYYY-MM-DD') : '';
    const hasQty = editMovQty.trim() !== '';
    const quantityMilli = hasQty ? parseQuantity(editMovQty) : 0;
    const valuePaise =
      editingMovement.kind === 'receipt' ? rupeesToPaise(editMovAmount) : undefined;
    if (!dateIso) {
      setEditMovError('Enter a valid date.');
      return;
    }
    if (
      editingMovement.kind === 'issue' &&
      (!Number.isSafeInteger(quantityMilli) || quantityMilli <= 0)
    ) {
      setEditMovError('Enter a positive quantity.');
      return;
    }
    if (
      editingMovement.kind === 'receipt' &&
      ((hasQty && (!Number.isSafeInteger(quantityMilli) || quantityMilli < 0)) ||
        !Number.isSafeInteger(valuePaise) ||
        (valuePaise ?? 0) <= 0)
    ) {
      setEditMovError('Enter a positive amount (and a valid quantity if provided).');
      return;
    }
    setSavingEditMov(true);
    setEditMovError(null);
    try {
      const sourcePayload =
        editingMovement.kind === 'receipt'
          ? resolveSourcePayload(editMovSourceKey, editSourceByKey)
          : null;
      await updateProjectMaterialMovement(companyId, project.id, editingMovement.id, {
        movementDate: dateIso,
        quantityMilli,
        ...(editingMovement.kind === 'receipt'
          ? {
              valuePaise,
              supplierId: sourcePayload!.supplierId,
              paidFromLedgerId: sourcePayload!.paidFromLedgerId,
              pettyCashFundId: sourcePayload!.pettyCashFundId,
              reference: editMovRef.trim(),
            }
          : { activity: editMovActivity.trim() }),
        notes: editMovNotes.trim(),
        isBillable: project.clientId ? editMovBillable : false,
      });
      setEditingMovement(null);
      setToast('Material entry updated.');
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

  async function quickCreateMaterialForRow(rowIndex: number, rawName: string) {
    const trimmed = rawName.trim();
    if (!trimmed) return;
    setCreatingMaterialRowIdx(rowIndex);
    setReceiptBatchError(null);
    try {
      const code = buildMaterialCode(trimmed, materials);
      const created = await createMaterial(companyId, {
        code,
        name: trimmed,
        unit: 'nos',
        defaultTaxCodeId: null,
      });
      setAddedMaterials((list) => [...list, created]);
      updateReceiptRow(rowIndex, { materialId: created.id });
      setToast(`Material "${created.name}" added.`);
    } catch (caught) {
      setReceiptBatchError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setCreatingMaterialRowIdx(null);
    }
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
      valuePaise: number;
      supplierId: string | null;
      paidFromLedgerId: string | null;
      pettyCashFundId: string | null;
      billId: null;
      reference: string;
      notes: string;
      isBillable: boolean;
    }> = [];

    receiptRows.forEach((row, index) => {
      const errs: Errors = {};
      const validRowSiteId = activeSiteIds.has(row.siteId) ? row.siteId : '';
      const resolvedSiteId = validRowSiteId || defaultSiteId;
      if (showSite && !resolvedSiteId) errs.siteId = 'Choose site';
      if (!row.materialId) errs.materialId = 'Choose material';
      const hasQty = row.quantity.trim() !== '';
      const qtyMilli = hasQty ? parseQuantity(row.quantity) : 0;
      if (hasQty && (!Number.isSafeInteger(qtyMilli) || qtyMilli <= 0)) {
        errs.quantity = 'Qty > 0';
      }
      const valuePaise = rupeesToPaise(row.amount);
      if (!Number.isSafeInteger(valuePaise) || valuePaise <= 0) {
        errs.amount = 'Amount > 0';
      }
      if (Object.keys(errs).length > 0) nextErrs[index] = errs;
      else {
        const sourcePayload = resolveSourcePayload(row.sourceKey);
        prepared.push({
          siteId: resolvedSiteId,
          materialId: row.materialId,
          movementDate: iso,
          quantityMilli: qtyMilli,
          valuePaise,
          ...sourcePayload,
          billId: null,
          reference: '',
          notes: row.narration.trim(),
          isBillable: Boolean(project.clientId && row.isBillable),
        });
      }
    });

    if (Object.keys(nextErrs).length > 0) {
      setReceiptErrors(nextErrs);
      setReceiptBatchError('Fix the highlighted rows — nothing was saved yet.');
      return;
    }

    setSavingReceipts(true);
    setReceiptErrors({});
    setReceiptBatchError(null);
    try {
      for (const payload of prepared) {
        await recordMaterialReceipt(companyId, project.id, payload);
      }
      setReceiptRows([makeReceiptRow(defaultSiteId, defaultBillable)]);
      setToast(`Saved ${prepared.length} material ${prepared.length === 1 ? 'entry' : 'entries'}.`);
      onRecorded();
    } catch (caught) {
      setReceiptBatchError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
    } finally {
      setSavingReceipts(false);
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
                value={activeSiteIds.has(row.siteId) ? row.siteId : ''}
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
      minWidth: 200,
      required: true,
      renderCell: (row, rowIndex, ctx) => {
        const selected =
          materialOptions.find(
            (opt) => opt.kind === 'existing' && opt.material.id === row.materialId,
          ) ?? null;
        return (
          <Autocomplete<MaterialOption, false, false, true>
            size="small"
            fullWidth
            freeSolo
            selectOnFocus
            clearOnBlur
            handleHomeEndKeys
            options={materialOptions}
            value={selected}
            disabled={savingReceipts || creatingMaterialRowIdx === rowIndex}
            filterOptions={(options, params) => {
              const filtered = materialFilter(options, params);
              const trimmed = params.inputValue.trim();
              const exists = options.some(
                (opt) =>
                  opt.kind === 'existing' &&
                  opt.material.name.toLowerCase() === trimmed.toLowerCase(),
              );
              if (trimmed !== '' && !exists) {
                filtered.push({
                  kind: 'create',
                  inputValue: trimmed,
                  label: `+ Add "${trimmed}"`,
                });
              }
              return filtered;
            }}
            getOptionLabel={(option) => {
              if (typeof option === 'string') return option;
              if (option.kind === 'create') return option.inputValue;
              return option.material.name;
            }}
            isOptionEqualToValue={(a, b) =>
              a.kind === 'existing' && b.kind === 'existing' && a.material.id === b.material.id
            }
            onChange={(_event, newValue) => {
              if (newValue === null) {
                updateReceiptRow(rowIndex, { materialId: '' });
              } else if (typeof newValue === 'string') {
                void quickCreateMaterialForRow(rowIndex, newValue);
              } else if (newValue.kind === 'create') {
                void quickCreateMaterialForRow(rowIndex, newValue.inputValue);
              } else {
                updateReceiptRow(rowIndex, { materialId: newValue.material.id });
              }
            }}
            renderOption={(props, option) => (
              <li
                {...props}
                key={option.kind === 'create' ? `create:${option.inputValue}` : option.material.id}
              >
                {option.label}
              </li>
            )}
            renderInput={(params) => (
              <TextField
                {...params}
                placeholder="Type or select material"
                error={Boolean(ctx.fieldErrors.materialId)}
                helperText={ctx.fieldErrors.materialId}
                slotProps={{
                  htmlInput: {
                    ...params.inputProps,
                    'aria-label': `Material row ${rowIndex + 1}`,
                  },
                }}
              />
            )}
          />
        );
      },
    },
    {
      key: 'narration',
      label: 'Narration',
      minWidth: 160,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          placeholder="Optional note / purpose"
          value={row.narration}
          disabled={savingReceipts}
          onChange={(e) => updateReceiptRow(rowIndex, { narration: e.target.value })}
          onKeyDown={ctx.onKeyDown}
          slotProps={{
            htmlInput: { 'aria-label': `Receipt narration row ${rowIndex + 1}` },
          }}
        />
      ),
    },
    {
      key: 'quantity',
      label: 'Qty',
      width: 95,
      align: 'right',
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          placeholder="Optional"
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
      key: 'amount',
      label: 'Amount (₹)',
      width: 125,
      align: 'right',
      required: true,
      renderCell: (row, rowIndex, ctx) => (
        <TextField
          size="small"
          fullWidth
          value={row.amount}
          disabled={savingReceipts}
          onChange={(e) => updateReceiptRow(rowIndex, { amount: e.target.value })}
          onKeyDown={ctx.onKeyDown}
          error={Boolean(ctx.fieldErrors.amount)}
          helperText={ctx.fieldErrors.amount}
          slotProps={{
            htmlInput: { inputMode: 'decimal', 'aria-label': `Receipt amount row ${rowIndex + 1}` },
          }}
        />
      ),
    },
    {
      key: 'sourceKey',
      label: 'Payable / Paid from',
      minWidth: 230,
      renderCell: (row, rowIndex) => {
        const selected = sourceByKey.get(row.sourceKey) ?? null;
        return (
          <Autocomplete<SourceOption>
            size="small"
            fullWidth
            options={sourceOptions}
            groupBy={(opt) => opt.group}
            value={selected}
            disabled={savingReceipts}
            getOptionLabel={(opt) => opt.label}
            isOptionEqualToValue={(a, b) => a.key === b.key}
            onChange={(_e, next) => updateReceiptRow(rowIndex, { sourceKey: next?.key ?? '' })}
            renderInput={(params) => (
              <TextField
                {...params}
                placeholder="Optional: supplier, contractor, cash or bank"
                slotProps={{
                  htmlInput: {
                    ...params.inputProps,
                    'aria-label': `Payable or paid from row ${rowIndex + 1}`,
                  },
                }}
              />
            )}
          />
        );
      },
    },
    {
      key: 'isBillable',
      label: 'Billable',
      width: 80,
      renderCell: (row, rowIndex) => (
        <Checkbox
          size="small"
          checked={row.isBillable}
          disabled={savingReceipts || !project.clientId}
          onChange={(e) => updateReceiptRow(rowIndex, { isBillable: e.target.checked })}
          slotProps={{ input: { 'aria-label': `Receipt billable row ${rowIndex + 1}` } }}
        />
      ),
    },
  ];

  const movementColumns: GridColDef<MaterialMovement>[] = [
    {
      field: 'movementDate',
      headerName: 'Date',
      width: 110,
      valueFormatter: (v: string) => formatIsoDate(v),
    },
    ...(hasLegacyIssues
      ? [
          {
            field: 'kind',
            headerName: 'Type',
            width: 140,
            valueFormatter: (v: MaterialMovement['kind']) => MATERIAL_MOVEMENT_KIND_LABELS[v],
          } satisfies GridColDef<MaterialMovement>,
        ]
      : []),
    ...(project.sites.length >= 2
      ? [
          {
            field: 'siteCode',
            headerName: 'Site',
            width: 100,
          } satisfies GridColDef<MaterialMovement>,
        ]
      : []),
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
          ? [
              r.notes,
              r.reference ? `GRN ${r.reference}` : '',
              r.supplierName || r.pettyCashFundName || r.paidFromLedgerName || '',
            ]
              .filter(Boolean)
              .join(' · ')
          : r.activity,
    },
    {
      field: 'billNumber',
      headerName: 'Bill / Voucher',
      width: 150,
      sortable: false,
      renderCell: ({ row }) => {
        if (row.billId && row.billNumber) {
          return (
            <Chip
              component={RouterLink}
              to={`/c/${companyId}/bills/${row.billId}`}
              clickable
              onClick={(event) => event.stopPropagation()}
              size="small"
              variant="outlined"
              label={row.billNumber}
            />
          );
        }
        if (row.voucherId && row.voucherNumber) {
          return (
            <Chip
              component={RouterLink}
              to={`/c/${companyId}/vouchers/${row.voucherId}`}
              clickable
              onClick={(event) => event.stopPropagation()}
              size="small"
              variant="outlined"
              label={row.voucherNumber}
            />
          );
        }
        return '—';
      },
    },
    {
      field: 'quantityMilli',
      headerName: 'Quantity',
      ...money,
      width: 120,
      valueGetter: (_v, r) =>
        r.quantityMilli > 0 ? `${formatQuantity(r.quantityMilli)} ${r.unit}` : '—',
    },
    {
      field: 'valuePaise',
      headerName: 'Amount',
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
                  <Button
                    size="small"
                    disabled={togglingId !== null || (next && !project.clientId)}
                    onClick={(event) => {
                      event.stopPropagation();
                      void handleToggleBillable(row);
                    }}
                    aria-label={`${row.isBillable ? 'Mark non-billable' : 'Mark billable'} material ${row.kind} ${row.materialCode} ${row.activity || row.notes}`}
                  >
                    {row.isBillable ? 'Mark non-billable' : 'Mark billable'}
                  </Button>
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
      setToast(`Marked material entry as ${next ? 'Billable' : 'Non-billable'}.`);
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
            Total materials
          </Typography>
          <Typography aria-label="Total materials">{formatPaise(totalMaterialsPaise)}</Typography>
        </Box>
        {(project.clientId || billableMaterialsPaise > 0) && (
          <Box>
            <Typography variant="caption" color="text.secondary" component="p">
              Billable materials
            </Typography>
            <Typography aria-label="Billable materials">
              {formatPaise(billableMaterialsPaise)}
            </Typography>
          </Box>
        )}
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
                <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>
                  Record material purchase
                </Typography>
                <DatePicker
                  label="Purchase date"
                  value={receiptDate}
                  onChange={(next) => setReceiptDate(next)}
                  format="DD/MM/YYYY"
                  slotProps={{ textField: { size: 'small', required: true } }}
                />
              </Stack>

              <QuickEntryGrid
                ariaLabel="Quick material entry"
                columns={receiptColumns}
                rows={receiptRows}
                errors={receiptErrors}
                batchError={receiptBatchError}
                disabled={savingReceipts}
                addLabel="Add material row"
                onAddRow={() =>
                  setReceiptRows((curr) => [
                    ...curr,
                    makeReceiptRow(defaultSiteId, defaultBillable),
                  ])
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
                  Save materials
                </Button>
              </Stack>
            </Stack>
          </Paper>
        </Box>
      )}

      <Typography variant="subtitle2" component="h3" sx={{ px: 3, pt: 1, pb: 1, fontWeight: 600 }}>
        Material entries
      </Typography>
      <DataGrid
        aria-label="Material entries"
        rows={movements}
        columns={movementColumns}
        autoHeight
        disableVirtualization
        disableRowSelectionOnClick
        hideFooter={movements.length <= 50}
        localeText={{ noRowsLabel: 'No material purchases recorded for this project yet.' }}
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
            {editingMovement?.kind === 'receipt' ? 'Edit material entry' : 'Edit material issue'}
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
                  label={editingMovement?.kind === 'receipt' ? 'Quantity (optional)' : 'Quantity'}
                  value={editMovQty}
                  onChange={(e) => setEditMovQty(e.target.value)}
                  required={editingMovement?.kind !== 'receipt'}
                  fullWidth
                  slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
                />
                {editingMovement?.kind === 'receipt' && (
                  <TextField
                    label="Amount (₹)"
                    value={editMovAmount}
                    onChange={(e) => setEditMovAmount(e.target.value)}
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
                    label="Narration"
                    value={editMovNotes}
                    onChange={(e) => setEditMovNotes(e.target.value)}
                    fullWidth
                  />
                  <Autocomplete<SourceOption>
                    options={editSourceOptions}
                    groupBy={(opt) => opt.group}
                    value={editSourceByKey.get(editMovSourceKey) ?? null}
                    getOptionLabel={(opt) => opt.label}
                    isOptionEqualToValue={(a, b) => a.key === b.key}
                    onChange={(_e, next) => setEditMovSourceKey(next?.key ?? '')}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Payable / Paid from (optional)"
                        placeholder="Optional: supplier, contractor, cash or bank"
                        fullWidth
                      />
                    )}
                  />
                  <TextField
                    label="GRN / Challan # (optional)"
                    value={editMovRef}
                    onChange={(e) => setEditMovRef(e.target.value)}
                    fullWidth
                  />
                </>
              ) : (
                <>
                  <TextField
                    label="Activity"
                    value={editMovActivity}
                    onChange={(e) => setEditMovActivity(e.target.value)}
                    fullWidth
                  />
                  <TextField
                    label="Notes"
                    value={editMovNotes}
                    onChange={(e) => setEditMovNotes(e.target.value)}
                    fullWidth
                  />
                </>
              )}
              {project.clientId && (
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={editMovBillable}
                      onChange={(e) => setEditMovBillable(e.target.checked)}
                    />
                  }
                  label="Billable to client"
                />
              )}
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
            {deletingMovement?.billId
              ? ' and its linked GRN supplier bill'
              : deletingMovement?.pettyCashEntryId
                ? ' and its linked petty cash entry & payment voucher'
                : deletingMovement?.voucherId
                  ? ' and its linked payment voucher'
                  : ''}
            ?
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
