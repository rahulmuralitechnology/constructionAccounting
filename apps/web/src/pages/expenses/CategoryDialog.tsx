import { useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import AddIcon from '@mui/icons-material/Add';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import {
  sortExpenseCategories,
  taxCodeLabel,
  validateExpenseCategory,
  validateExpenseCategoryUpdate,
  type DimensionValue,
  type ExpenseCategory,
  type Ledger,
  type Project,
  type TaxCode,
} from '@ledgerworks/domain';
import { ApiError, createExpenseCategory, updateExpenseCategory } from '../../api';

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function AddExpenseCategoryDialog({
  companyId,
  expenseLedgers,
  departments = [],
  projects = [],
  sites = [],
  taxCodes = [],
  onClose,
  onCreated,
}: {
  companyId: string;
  expenseLedgers: Ledger[];
  departments?: DimensionValue[];
  projects?: Project[];
  sites?: DimensionValue[];
  taxCodes?: TaxCode[];
  onClose: () => void;
  onCreated: (category: ExpenseCategory) => void;
}) {
  const [name, setName] = useState('');
  const [defaultLedger, setDefaultLedger] = useState<Ledger | null>(null);
  const [defaultDepartmentId, setDefaultDepartmentId] = useState('');
  const [defaultProjectId, setDefaultProjectId] = useState('');
  const [defaultSiteId, setDefaultSiteId] = useState('');
  const [defaultTaxCodeId, setDefaultTaxCodeId] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    const input = {
      name: name.trim(),
      defaultLedgerId: defaultLedger?.id ?? null,
      defaultDepartmentId: defaultDepartmentId || null,
      defaultProjectId: defaultProjectId || null,
      defaultSiteId: defaultSiteId || null,
      defaultTaxCodeId: defaultTaxCodeId || null,
    };
    const fieldErrors = validateExpenseCategory(input);
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const created = await createExpenseCategory(companyId, input);
      onCreated(created);
    } catch (error) {
      setErrors(
        error instanceof ApiError
          ? { ...error.fieldErrors, form: error.message }
          : { form: UNREACHABLE },
      );
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={saving ? undefined : onClose}
      aria-labelledby="add-expense-category-title"
      fullWidth
      maxWidth="sm"
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle id="add-expense-category-title">Add custom category</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            <TextField
              label="Category name"
              required
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              error={Boolean(errors.name)}
              helperText={errors.name ?? 'For example: Courier & Postage, Pantry, Security'}
            />
            <Autocomplete
              options={expenseLedgers}
              value={defaultLedger}
              onChange={(_, next) => setDefaultLedger(next)}
              getOptionLabel={(ledger) => ledger.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Default expense ledger"
                  error={Boolean(errors.defaultLedgerId)}
                  helperText={
                    errors.defaultLedgerId ??
                    'Optional: pre-selects this ledger when recording a new expense in this category.'
                  }
                />
              )}
            />
            <TextField
              select
              fullWidth
              label="Default department"
              value={defaultDepartmentId}
              onChange={(event) => setDefaultDepartmentId(event.target.value)}
              error={Boolean(errors.defaultDepartmentId)}
              helperText={errors.defaultDepartmentId}
            >
              <MenuItem value="">None</MenuItem>
              {departments.map((dept) => (
                <MenuItem key={dept.id} value={dept.id}>
                  {dept.code} · {dept.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              fullWidth
              label="Default project"
              value={defaultProjectId}
              onChange={(event) => setDefaultProjectId(event.target.value)}
              error={Boolean(errors.defaultProjectId)}
              helperText={errors.defaultProjectId}
            >
              <MenuItem value="">None</MenuItem>
              {projects.map((proj) => (
                <MenuItem key={proj.id} value={proj.id}>
                  {proj.code} · {proj.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              fullWidth
              label="Default site"
              value={defaultSiteId}
              onChange={(event) => setDefaultSiteId(event.target.value)}
              error={Boolean(errors.defaultSiteId)}
              helperText={errors.defaultSiteId}
            >
              <MenuItem value="">None</MenuItem>
              {sites.map((site) => (
                <MenuItem key={site.id} value={site.id}>
                  {site.code} · {site.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              fullWidth
              label="Default tax code"
              value={defaultTaxCodeId}
              onChange={(event) => setDefaultTaxCodeId(event.target.value)}
              error={Boolean(errors.defaultTaxCodeId)}
              helperText={
                errors.defaultTaxCodeId ??
                'Optional: takes precedence over ledger and party defaults.'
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
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Create category
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

export function EditExpenseCategoryDialog({
  companyId,
  category,
  expenseLedgers,
  departments,
  projects,
  sites,
  taxCodes = [],
  onClose,
  onUpdated,
}: {
  companyId: string;
  category: ExpenseCategory;
  expenseLedgers: Ledger[];
  departments: DimensionValue[];
  projects: Project[];
  sites: DimensionValue[];
  taxCodes?: TaxCode[];
  onClose: () => void;
  onUpdated: (category: ExpenseCategory) => void;
}) {
  const [name, setName] = useState(category.name);
  const [defaultLedger, setDefaultLedger] = useState<Ledger | null>(
    () => expenseLedgers.find((ledger) => ledger.id === category.defaultLedgerId) ?? null,
  );
  const [defaultDepartmentId, setDefaultDepartmentId] = useState(() =>
    category.defaultDepartmentId &&
    departments.some((dept) => dept.id === category.defaultDepartmentId)
      ? category.defaultDepartmentId
      : '',
  );
  const [defaultProjectId, setDefaultProjectId] = useState(() =>
    category.defaultProjectId && projects.some((proj) => proj.id === category.defaultProjectId)
      ? category.defaultProjectId
      : '',
  );
  const [defaultSiteId, setDefaultSiteId] = useState(() =>
    category.defaultSiteId && sites.some((site) => site.id === category.defaultSiteId)
      ? category.defaultSiteId
      : '',
  );
  const [defaultTaxCodeId, setDefaultTaxCodeId] = useState(() =>
    category.defaultTaxCodeId ?? '',
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    const input = {
      ...(category.isSystem ? {} : { name: name.trim() }),
      defaultLedgerId: defaultLedger?.id ?? null,
      defaultDepartmentId: defaultDepartmentId || null,
      defaultProjectId: defaultProjectId || null,
      defaultSiteId: defaultSiteId || null,
      defaultTaxCodeId: defaultTaxCodeId || null,
    };
    const fieldErrors = validateExpenseCategoryUpdate(category, input);
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const updated = await updateExpenseCategory(companyId, category.id, input);
      onUpdated(updated);
    } catch (error) {
      setErrors(
        error instanceof ApiError
          ? { ...error.fieldErrors, form: error.message }
          : { form: UNREACHABLE },
      );
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={saving ? undefined : onClose}
      aria-labelledby="edit-expense-category-title"
      fullWidth
      maxWidth="sm"
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle id="edit-expense-category-title">
          Edit category mapping — {category.name}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            <DialogContentText>
              Changes to this category mapping apply to new expenses only. Existing expenses keep
              their recorded ledger and dimensions.
            </DialogContentText>
            {!category.isSystem && (
              <TextField
                label="Category name"
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                error={Boolean(errors.name)}
                helperText={errors.name}
              />
            )}
            <Autocomplete
              options={expenseLedgers}
              value={defaultLedger}
              onChange={(_, next) => setDefaultLedger(next)}
              getOptionLabel={(ledger) => ledger.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Default expense ledger"
                  error={Boolean(errors.defaultLedgerId)}
                  helperText={
                    errors.defaultLedgerId ??
                    'Auto-filled when this category is chosen on a new office expense.'
                  }
                />
              )}
            />
            <TextField
              select
              fullWidth
              label="Default department"
              value={defaultDepartmentId}
              onChange={(event) => setDefaultDepartmentId(event.target.value)}
              error={Boolean(errors.defaultDepartmentId)}
              helperText={errors.defaultDepartmentId}
            >
              <MenuItem value="">None</MenuItem>
              {departments.map((dept) => (
                <MenuItem key={dept.id} value={dept.id}>
                  {dept.code} · {dept.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              fullWidth
              label="Default project"
              value={defaultProjectId}
              onChange={(event) => setDefaultProjectId(event.target.value)}
              error={Boolean(errors.defaultProjectId)}
              helperText={errors.defaultProjectId}
            >
              <MenuItem value="">None</MenuItem>
              {projects.map((proj) => (
                <MenuItem key={proj.id} value={proj.id}>
                  {proj.code} · {proj.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              fullWidth
              label="Default site"
              value={defaultSiteId}
              onChange={(event) => setDefaultSiteId(event.target.value)}
              error={Boolean(errors.defaultSiteId)}
              helperText={errors.defaultSiteId}
            >
              <MenuItem value="">None</MenuItem>
              {sites.map((site) => (
                <MenuItem key={site.id} value={site.id}>
                  {site.code} · {site.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              fullWidth
              label="Default tax code"
              value={defaultTaxCodeId}
              onChange={(event) => setDefaultTaxCodeId(event.target.value)}
              error={Boolean(errors.defaultTaxCodeId)}
              helperText={
                errors.defaultTaxCodeId ??
                'Optional: takes precedence over ledger and party defaults.'
              }
            >
              <MenuItem value="">None</MenuItem>
              {taxCodes
                .filter((tc) => tc.active || tc.id === category.defaultTaxCodeId)
                .map((tc) => (
                  <MenuItem key={tc.id} value={tc.id}>
                    {taxCodeLabel(tc)}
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
            Save mapping
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

export function ManageExpenseCategoriesDialog({
  companyId,
  categories,
  expenseLedgers,
  departments = [],
  projects = [],
  sites = [],
  taxCodes = [],
  canCreate,
  canEdit = false,
  onClose,
  onCreated,
  onUpdated,
  onOpenPage,
}: {
  companyId: string;
  categories: ExpenseCategory[];
  expenseLedgers: Ledger[];
  departments?: DimensionValue[];
  projects?: Project[];
  sites?: DimensionValue[];
  taxCodes?: TaxCode[];
  canCreate: boolean;
  canEdit?: boolean;
  onClose: () => void;
  onCreated: (category: ExpenseCategory) => void;
  onUpdated?: (category: ExpenseCategory) => void;
  onOpenPage?: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ExpenseCategory | null>(null);
  const sorted = sortExpenseCategories(categories);

  return (
    <>
      <Dialog
        open
        onClose={onClose}
        aria-labelledby="manage-expense-categories-title"
        fullWidth
        maxWidth="lg"
      >
        <DialogTitle id="manage-expense-categories-title">Expense categories</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
              {onOpenPage && (
                <Button variant="outlined" startIcon={<OpenInNewIcon />} onClick={onOpenPage}>
                  Open category mapping
                </Button>
              )}
              {canCreate && (
                <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setAdding(true)}>
                  Add custom category
                </Button>
              )}
            </Stack>
            <TableContainer>
              <Table size="small" aria-label="Expense categories">
                <TableHead>
                  <TableRow>
                    <TableCell>Category</TableCell>
                    <TableCell>Kind</TableCell>
                    <TableCell>Default expense ledger</TableCell>
                    <TableCell>Default department</TableCell>
                    <TableCell>Default project</TableCell>
                    <TableCell>Default site</TableCell>
                    <TableCell>Default tax code</TableCell>
                    {canEdit && <TableCell align="right">Actions</TableCell>}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {sorted.map((cat) => (
                    <TableRow key={cat.id}>
                      <TableCell>{cat.name}</TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          variant={cat.isSystem ? 'outlined' : 'filled'}
                          label={cat.isSystem ? 'Built-in' : 'Custom'}
                        />
                      </TableCell>
                      <TableCell>{cat.defaultLedgerName ?? '—'}</TableCell>
                      <TableCell>{cat.defaultDepartmentName ?? '—'}</TableCell>
                      <TableCell>{cat.defaultProjectName ?? '—'}</TableCell>
                      <TableCell>{cat.defaultSiteName ?? '—'}</TableCell>
                      <TableCell>
                        {cat.defaultTaxCodeCode && cat.defaultTaxCodeName
                          ? `${cat.defaultTaxCodeCode} · ${cat.defaultTaxCodeName}`
                          : '—'}
                      </TableCell>
                      {canEdit && (
                        <TableCell align="right">
                          <Button size="small" onClick={() => setEditing(cat)}>
                            Edit mapping
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Close</Button>
        </DialogActions>
      </Dialog>

      {adding && (
        <AddExpenseCategoryDialog
          companyId={companyId}
          expenseLedgers={expenseLedgers}
          departments={departments}
          projects={projects}
          sites={sites}
          taxCodes={taxCodes}
          onClose={() => setAdding(false)}
          onCreated={(created) => {
            setAdding(false);
            onCreated(created);
          }}
        />
      )}

      {editing && (
        <EditExpenseCategoryDialog
          companyId={companyId}
          category={editing}
          expenseLedgers={expenseLedgers}
          departments={departments}
          projects={projects}
          sites={sites}
          taxCodes={taxCodes}
          onClose={() => setEditing(null)}
          onUpdated={(updated) => {
            setEditing(null);
            onUpdated?.(updated);
          }}
        />
      )}
    </>
  );
}
