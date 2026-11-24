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
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import OutboxOutlinedIcon from '@mui/icons-material/OutboxOutlined';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  computeSiteStock,
  formatIsoDate,
  formatPaise,
  formatQuantity,
  materialLabel,
  MATERIAL_MOVEMENT_KIND_LABELS,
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
  type SiteStockRow,
  type TaxCode,
} from '@ledgerworks/domain';
import {
  ApiError,
  createMaterial,
  recordMaterialIssue,
  recordMaterialReceipt,
  toggleMaterialIssueBillable,
} from '../../api';

const UNREACHABLE_MESSAGE =
  'Could not reach the LedgerWorks server. Check your connection and try again.';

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

function SiteAndMaterialFields({
  project,
  materials,
  siteId,
  setSiteId,
  materialId,
  setMaterialId,
  errors,
}: {
  project: ProjectDetail;
  materials: Material[];
  siteId: string;
  setSiteId: (v: string) => void;
  materialId: string;
  setMaterialId: (v: string) => void;
  errors: Errors;
}) {
  const sites = project.sites.filter((site) => site.status !== 'closed');
  return (
    <>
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
        label="Material"
        value={materialId}
        onChange={(e) => setMaterialId(e.target.value)}
        required
        fullWidth
        error={Boolean(errors.materialId)}
        helperText={errors.materialId}
      >
        {materials.map((m) => (
          <MenuItem key={m.id} value={m.id}>
            {`${materialLabel(m)} (${m.unit})`}
          </MenuItem>
        ))}
      </TextField>
    </>
  );
}

function ReceiptForm({
  companyId,
  project,
  materials,
  suppliers,
  bills,
  onClose,
  onSaved,
}: {
  companyId: string;
  project: ProjectDetail;
  materials: Material[];
  suppliers: Party[];
  bills: BillSummary[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const sites = project.sites.filter((site) => site.status !== 'closed');
  const [date, setDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [siteId, setSiteId] = useState(sites.length === 1 ? sites[0]!.id : '');
  const [materialId, setMaterialId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [rate, setRate] = useState('');
  const [reference, setReference] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [billId, setBillId] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const supplierBills = bills.filter((b) => b.partyId === supplierId && b.status !== 'rejected');
  const quantityMilli = parseQuantity(quantity);
  const ratePaise = rupeesToPaise(rate);
  const value =
    Number.isFinite(quantityMilli) && Number.isFinite(ratePaise) && ratePaise > 0
      ? receiptValuePaise(quantityMilli, ratePaise)
      : 0;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clientErrors: Errors = {};
    const iso = isoOf(date);
    if (!iso) clientErrors.movementDate = 'Enter the receipt date.';
    if (!siteId) clientErrors.siteId = 'Choose the site.';
    if (!materialId) clientErrors.materialId = 'Choose the material.';
    if (!Number.isFinite(quantityMilli) || quantityMilli <= 0) {
      clientErrors.quantityMilli = 'Enter the quantity received.';
    }
    if (!Number.isFinite(ratePaise) || ratePaise <= 0) {
      clientErrors.ratePaise = 'Enter the rate per unit.';
    }
    if (!reference.trim()) clientErrors.reference = 'Enter the GRN or challan number.';
    if (Object.keys(clientErrors).length) return setErrors(clientErrors);
    setSaving(true);
    setErrors({});
    try {
      await recordMaterialReceipt(companyId, project.id, {
        movementDate: iso,
        siteId,
        materialId,
        quantityMilli,
        ratePaise,
        reference: reference.trim(),
        supplierId: supplierId || null,
        billId: billId || null,
      });
      onSaved();
    } catch (caught) {
      setErrors(errorsFrom(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Box component="form" onSubmit={handleSubmit} noValidate>
      <DialogTitle>Record goods receipt</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DatePicker
            label="Receipt date"
            value={date}
            onChange={(next) => setDate(next)}
            format="DD/MM/YYYY"
            slotProps={{
              textField: {
                fullWidth: true,
                required: true,
                error: Boolean(errors.movementDate),
                helperText: errors.movementDate,
              },
            }}
          />
          <SiteAndMaterialFields
            {...{ project, materials, siteId, setSiteId, materialId, setMaterialId, errors }}
          />
          <TextField
            label="GRN / challan number"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            required
            fullWidth
            error={Boolean(errors.reference)}
            helperText={errors.reference}
          />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Quantity received"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              required
              fullWidth
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              error={Boolean(errors.quantityMilli)}
              helperText={errors.quantityMilli}
            />
            <TextField
              label="Rate per unit (₹)"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              required
              fullWidth
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              error={Boolean(errors.ratePaise)}
              helperText={errors.ratePaise}
            />
          </Stack>
          <Typography variant="body2" color="text.secondary" aria-label="Receipt value">
            {`Receipt value: ${formatPaise(value)}`}
          </Typography>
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
              'Optional. A linked bill funds site stock and is not counted again as project cost.'
            }
          >
            <MenuItem value="">None</MenuItem>
            {supplierBills.map((b) => (
              <MenuItem key={b.id} value={b.id}>
                {`${b.supplierInvoiceNumber} · ${formatIsoDate(b.invoiceDate)}`}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" variant="contained" disabled={saving}>
          Save receipt
        </Button>
      </DialogActions>
    </Box>
  );
}

function IssueForm({
  companyId,
  project,
  materials,
  stock,
  onClose,
  onSaved,
}: {
  companyId: string;
  project: ProjectDetail;
  materials: Material[];
  stock: SiteStockRow[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const sites = project.sites.filter((site) => site.status !== 'closed');
  const [date, setDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [siteId, setSiteId] = useState(sites.length === 1 ? sites[0]!.id : '');
  const [materialId, setMaterialId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [activity, setActivity] = useState('');
  const [isBillable, setIsBillable] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const position = stock.find((r) => r.siteId === siteId && r.materialId === materialId);
  const stocked = materials.filter((m) =>
    stock.some((r) => r.materialId === m.id && r.quantityMilli > 0),
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clientErrors: Errors = {};
    const iso = isoOf(date);
    const quantityMilli = parseQuantity(quantity);
    if (!iso) clientErrors.movementDate = 'Enter the issue date.';
    if (!siteId) clientErrors.siteId = 'Choose the site.';
    if (!materialId) clientErrors.materialId = 'Choose the material.';
    if (!activity.trim()) clientErrors.activity = 'Enter the activity.';
    if (!Number.isFinite(quantityMilli) || quantityMilli <= 0) {
      clientErrors.quantityMilli = 'Enter the quantity issued.';
    }
    if (Object.keys(clientErrors).length) return setErrors(clientErrors);
    setSaving(true);
    setErrors({});
    try {
      await recordMaterialIssue(companyId, project.id, {
        movementDate: iso,
        siteId,
        materialId,
        quantityMilli,
        activity: activity.trim(),
        isBillable,
      });
      onSaved();
    } catch (caught) {
      setErrors(errorsFrom(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Box component="form" onSubmit={handleSubmit} noValidate>
      <DialogTitle>Issue material to project</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DatePicker
            label="Issue date"
            value={date}
            onChange={(next) => setDate(next)}
            format="DD/MM/YYYY"
            slotProps={{
              textField: {
                fullWidth: true,
                required: true,
                error: Boolean(errors.movementDate),
                helperText: errors.movementDate,
              },
            }}
          />
          <SiteAndMaterialFields
            {...{
              project,
              materials: stocked,
              siteId,
              setSiteId,
              materialId,
              setMaterialId,
              errors,
            }}
          />
          <TextField
            label="Quantity issued"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            required
            fullWidth
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            error={Boolean(errors.quantityMilli)}
            helperText={
              errors.quantityMilli ??
              (position
                ? `In stock: ${formatQuantity(position.quantityMilli)} ${position.unit} at ${formatPaise(position.averageRatePaise)} average`
                : undefined)
            }
          />
          <TextField
            label="Activity"
            value={activity}
            onChange={(e) => setActivity(e.target.value)}
            required
            fullWidth
            error={Boolean(errors.activity)}
            helperText={errors.activity ?? 'For example: Slab casting, Brickwork'}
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
                ? 'Unchecked keeps this issue non-billable and excluded from client billing.'
                : 'Link a client to this project to bill material issues to a client.'}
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
          Save issue
        </Button>
      </DialogActions>
    </Box>
  );
}

type DialogKind = 'material' | 'receipt' | 'issue' | null;

export function MaterialsSection({
  companyId,
  project,
  materials: initialMaterials,
  suppliers,
  bills,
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
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [addedMaterials, setAddedMaterials] = useState<Material[]>([]);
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
  const totalStockPaise = stock.reduce((sum, r) => sum + r.valuePaise, 0);
  const issuedPaise = movements
    .filter((m) => m.kind === 'issue')
    .reduce((sum, m) => sum + m.valuePaise, 0);
  const open = project.status !== 'closed' && canRecord;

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
            width: 155,
            sortable: false,
            renderCell: ({ row }: { row: MaterialMovement }) => {
              if (row.kind !== 'issue' || row.billedInvoiceId) return null;
              const next = !row.isBillable;
              return (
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

  function saved(message: string) {
    setDialog(null);
    setToast(message);
    onRecorded();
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
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
            <Button size="small" startIcon={<AddIcon />} onClick={() => setDialog('material')}>
              New material
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={<LocalShippingOutlinedIcon />}
              onClick={() => setDialog('receipt')}
            >
              Record receipt
            </Button>
            <Button
              size="small"
              variant="outlined"
              startIcon={<OutboxOutlinedIcon />}
              disabled={!stock.some((r) => r.quantityMilli > 0)}
              onClick={() => setDialog('issue')}
            >
              Issue material
            </Button>
          </Stack>
        )}
      </Stack>
      <Stack direction="row" spacing={4} sx={{ px: 3, pb: 2 }}>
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

      <Dialog open={dialog === 'material'} onClose={() => setDialog(null)} fullWidth maxWidth="xs">
        {dialog === 'material' && (
          <MaterialForm
            companyId={companyId}
            taxCodes={taxCodes}
            onClose={() => setDialog(null)}
            onSaved={(m) => {
              setAddedMaterials((list) => [...list, m]);
              setDialog(null);
              setToast('Material added.');
            }}
          />
        )}
      </Dialog>
      <Dialog open={dialog === 'receipt'} onClose={() => setDialog(null)} fullWidth maxWidth="sm">
        {dialog === 'receipt' && (
          <ReceiptForm
            companyId={companyId}
            project={project}
            materials={materials}
            suppliers={suppliers}
            bills={bills}
            onClose={() => setDialog(null)}
            onSaved={() => saved('Goods receipt recorded.')}
          />
        )}
      </Dialog>
      <Dialog open={dialog === 'issue'} onClose={() => setDialog(null)} fullWidth maxWidth="sm">
        {dialog === 'issue' && (
          <IssueForm
            companyId={companyId}
            project={project}
            materials={materials}
            stock={stock}
            onClose={() => setDialog(null)}
            onSaved={() => saved('Material issued to project.')}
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
