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
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatIsoDate,
  formatPaise,
  formatQuantity,
  materialLabel,
  parseQuantity,
  receiptValuePaise,
  rupeesToPaise,
  sortMaterialMovements,
  taxCodeLabel,
  todayInIndia,
  type BillSummary,
  type Material,
  type MaterialMovement,
  type Party,
  type ProjectDetail,
  type TaxCode,
} from '@ledgerworks/domain';
import { QuickEntryGrid, type QuickEntryColumn } from '@ledgerworks/ui';
import { QuickAddContactDialog } from '../../components/QuickAddDialogs';
import {
  ApiError,
  createMaterial,
  recordMaterialReceipt,
  toggleMaterialIssueBillable,
} from '../../api';
import { WorkEntryEditDialog, type WorkEntryEdit } from './WorkEntryEditDialog';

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
  isBillable: boolean;
}

/** Quantity × rate for a receipt row, or null until both are valid. */
function receiptRowAmount(row: ReceiptGridRow): number | null {
  const qtyMilli = parseQuantity(row.quantity);
  const ratePaise = rupeesToPaise(row.rate);
  if (!Number.isFinite(qtyMilli) || !Number.isFinite(ratePaise) || qtyMilli <= 0) return null;
  return receiptValuePaise(qtyMilli, ratePaise);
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
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('');
  const [defaultTaxCodeId, setDefaultTaxCodeId] = useState('');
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
          defaultTaxCodeId: defaultTaxCodeId || null,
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
          {taxCodes.length > 0 && (
            <TextField
              select
              fullWidth
              label="Default tax code"
              value={defaultTaxCodeId}
              onChange={(e) => setDefaultTaxCodeId(e.target.value)}
              error={Boolean(errors.defaultTaxCodeId)}
              helperText={
                errors.defaultTaxCodeId ??
                'Optional default tax code when purchasing this material.'
              }
            >
              <MenuItem value="">None</MenuItem>
              {taxCodes
                .filter((tc) => tc.active)
                .map((tc) => (
                  <MenuItem key={tc.id} value={tc.id}>
                    {taxCodeLabel(tc)}
                  </MenuItem>
                ))}
            </TextField>
          )}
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
  suppliers: initialSuppliers,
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
  const [addedSuppliers, setAddedSuppliers] = useState<Party[]>([]);
  const [supplierDialogOpen, setSupplierDialogOpen] = useState(false);
  const suppliers = useMemo(
    () => [
      ...addedSuppliers,
      ...initialSuppliers.filter((p) => !addedSuppliers.some((a) => a.id === p.id)),
    ],
    [initialSuppliers, addedSuppliers],
  );
  const [addedMaterials, setAddedMaterials] = useState<Material[]>([]);
  const [materialDialogOpen, setMaterialDialogOpen] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [editing, setEditing] = useState<WorkEntryEdit | null>(null);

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
  // No stock is kept: each receipt carries a paired issue, which holds its billing state. Older
  // issues recorded on their own are still listed.
  const { rows, issueByReceipt } = useMemo(
    () => ({
      rows: movements.filter((m) => !m.receiptId),
      issueByReceipt: new Map(movements.flatMap((m) => (m.receiptId ? [[m.receiptId, m]] : []))),
    }),
    [movements],
  );
  const issueOf = (row: MaterialMovement) =>
    row.kind === 'issue' ? row : issueByReceipt.get(row.id);
  const totalPaise = movements
    .filter((m) => m.kind === 'issue')
    .reduce((sum, m) => sum + m.valuePaise, 0);
  const open = project.status !== 'closed' && canRecord;

  const [receiptDate, setReceiptDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [receiptRows, setReceiptRows] = useState<ReceiptGridRow[]>(() => [
    makeReceiptRow(defaultSiteId),
  ]);
  const [receiptErrors, setReceiptErrors] = useState<Record<number, Errors>>({});
  const [receiptBatchError, setReceiptBatchError] = useState<string | null>(null);
  const [savingReceipts, setSavingReceipts] = useState(false);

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
      isBillable: boolean;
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
          isBillable: row.isBillable,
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

  function editMovement(row: MaterialMovement) {
    const receipt = row.kind === 'receipt';
    const choices = materials.some((m) => m.id === row.materialId)
      ? materials
      : [...materials, { id: row.materialId, code: row.materialCode, name: row.materialName }];
    setEditing({
      title: receipt ? 'Edit material received' : 'Delete used at site entry',
      path: 'materials/movements',
      id: row.id,
      fields: receipt
        ? [
            { key: 'movementDate', label: 'Date', value: row.movementDate, type: 'date' },
            {
              key: 'siteId',
              label: 'Site',
              value: row.siteId,
              options: project.sites.map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` })),
            },
            {
              key: 'materialId',
              label: 'Material',
              value: row.materialId,
              options: choices.map((m) => ({ value: m.id, label: `${m.code} · ${m.name}` })),
            },
            {
              key: 'quantity',
              label: 'Quantity',
              value: String(row.quantityMilli / 1000),
            },
            { key: 'rate', label: 'Rate', value: (row.ratePaise / 100).toFixed(2) },
            { key: 'reference', label: 'GRN / Challan #', value: row.reference },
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
          ]
        : [],
      toInput: (v) => ({
        siteId: v.siteId,
        materialId: v.materialId,
        movementDate: v.movementDate,
        quantityMilli: parseQuantity(v.quantity ?? ''),
        ratePaise: rupeesToPaise(v.rate ?? ''),
        supplierId: v.supplierId || null,
        billId: null,
        reference: v.reference?.trim(),
      }),
    });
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
              {`${p.code} · ${p.name}`}
            </MenuItem>
          ))}
        </TextField>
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
          disabled={savingReceipts || !project.clientId}
          onChange={(e) => updateReceiptRow(rowIndex, { isBillable: e.target.checked })}
          slotProps={{ input: { 'aria-label': `Material billable row ${rowIndex + 1}` } }}
        />
      ),
    },
    {
      key: 'amount',
      label: 'Amount ₹',
      width: 120,
      align: 'right',
      renderCell: (row) => {
        const amount = receiptRowAmount(row);
        return (
          <Typography variant="body2" sx={{ fontWeight: 600, textAlign: 'right' }}>
            {amount === null ? '—' : formatPaise(amount)}
          </Typography>
        );
      },
    },
  ];
  const receiptEntryTotal = receiptRows.reduce((sum, r) => sum + (receiptRowAmount(r) ?? 0), 0);

  const movementColumns: GridColDef<MaterialMovement>[] = [
    {
      field: 'movementDate',
      headerName: 'Date',
      width: 110,
      valueFormatter: (v: string) => formatIsoDate(v),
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
          : `Used at site · ${r.activity}`,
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
        const issue = issueOf(row);
        if (!issue) {
          return (
            <Typography variant="body2" color="text.secondary">
              —
            </Typography>
          );
        }
        if (issue.billedInvoiceId && issue.billedInvoiceNumber) {
          return (
            <Chip
              component={RouterLink}
              to={`/c/${companyId}/invoices/${issue.billedInvoiceId}`}
              clickable
              onClick={(event) => event.stopPropagation()}
              size="small"
              color="info"
              variant="outlined"
              label={`Billed (${issue.billedInvoiceNumber})`}
            />
          );
        }
        return (
          <Chip
            size="small"
            color={issue.isBillable ? 'success' : 'default'}
            variant={issue.isBillable ? 'filled' : 'outlined'}
            label={issue.isBillable ? 'Billable' : 'Non-billable'}
          />
        );
      },
    },
    ...(canRecord
      ? [
          {
            field: 'actions',
            headerName: 'Actions',
            width: 215,
            sortable: false,
            renderCell: ({ row }: { row: MaterialMovement }) => {
              const issue = issueOf(row);
              if (issue?.billedInvoiceId) return null;
              const next = !issue?.isBillable;
              return (
                <>
                  {project.status !== 'closed' && (
                    <Button
                      size="small"
                      onClick={() => editMovement(row)}
                      aria-label={`Edit material ${row.materialName} ${row.reference}`}
                    >
                      Edit
                    </Button>
                  )}
                  {issue && (
                    <Button
                      size="small"
                      disabled={togglingId !== null || (next && !project.clientId)}
                      onClick={(event) => {
                        event.stopPropagation();
                        void handleToggleBillable(issue);
                      }}
                      aria-label={`${next ? 'Mark billable' : 'Mark non-billable'} material ${row.materialCode} ${row.reference || row.activity}`}
                    >
                      {next ? 'Mark billable' : 'Mark non-billable'}
                    </Button>
                  )}
                </>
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
      setToast(`Marked material as ${next ? 'Billable' : 'Non-billable'}.`);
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
            Total material cost
          </Typography>
          <Typography aria-label="Total material cost">{formatPaise(totalPaise)}</Typography>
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
                <Typography variant="subtitle1" component="h3">
                  Materials received
                </Typography>
                <DatePicker
                  label="Receipt date"
                  value={receiptDate}
                  onChange={(next) => setReceiptDate(next)}
                  format="DD/MM/YYYY"
                  slotProps={{ textField: { size: 'small', required: true } }}
                />
              </Stack>

              <QuickEntryGrid
                ariaLabel="Quick material receipt entry"
                columns={receiptColumns}
                rows={receiptRows}
                errors={receiptErrors}
                batchError={receiptBatchError}
                disabled={savingReceipts}
                addLabel="Add receipt row"
                onAddRow={() => setReceiptRows((curr) => [...curr, makeReceiptRow(defaultSiteId)])}
                onRemoveRow={(idx) => {
                  setReceiptRows((curr) => curr.filter((_, i) => i !== idx));
                  setReceiptErrors({});
                }}
              />
              <Stack
                direction="row"
                spacing={2}
                sx={{ justifyContent: 'flex-end', alignItems: 'center' }}
              >
                <Button
                  type="button"
                  size="small"
                  startIcon={<AddIcon />}
                  disabled={savingReceipts}
                  onClick={() => setSupplierDialogOpen(true)}
                >
                  New supplier
                </Button>
                <Typography variant="subtitle1" aria-label="Receipt entry total">
                  {`Total for this entry: ${formatPaise(receiptEntryTotal)}`}
                </Typography>
                <Button
                  type="button"
                  variant="contained"
                  disabled={savingReceipts}
                  onClick={() => void saveReceiptsBatch()}
                >
                  Save receipts
                </Button>
              </Stack>
            </Stack>
          </Paper>
        </Box>
      )}

      <Typography variant="subtitle2" component="h3" sx={{ px: 3, pt: 2, pb: 1, fontWeight: 600 }}>
        Material entries
      </Typography>
      <DataGrid
        aria-label="Material entries"
        rows={rows}
        columns={movementColumns}
        autoHeight
        disableVirtualization
        disableRowSelectionOnClick
        hideFooter={rows.length <= 50}
        localeText={{ noRowsLabel: 'No materials recorded yet.' }}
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
        open={supplierDialogOpen}
        companyId={companyId}
        defaultType="supplier"
        onClose={() => setSupplierDialogOpen(false)}
        onCreated={(party) => {
          setSupplierDialogOpen(false);
          setAddedSuppliers((prev) => [party, ...prev]);
          setReceiptRows((curr) => {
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
