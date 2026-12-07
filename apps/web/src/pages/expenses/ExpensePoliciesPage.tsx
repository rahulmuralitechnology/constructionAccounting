import { useCallback, useMemo, useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import CardTravelIcon from '@mui/icons-material/CardTravel';
import HistoryIcon from '@mui/icons-material/History';
import ReceiptIcon from '@mui/icons-material/Receipt';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  ACTUAL_EXPENSE_LINE_TYPES,
  can,
  employeeGradeLabel,
  EXPENSE_POLICY_SCOPE_LABELS,
  EXPENSE_POLICY_SCOPE_TYPES,
  expensePolicyGradeLabel,
  expensePolicyLimitLabel,
  expensePolicyReceiptLabel,
  expensePolicyTargetLabel,
  rupeesToPaise,
  sortEmployeeGrades,
  sortExpenseCategories,
  sortExpensePolicies,
  validateExpensePolicyInput,
  validateExpensePolicyUpdate,
  type ActualExpenseLineType,
  type AuditEntry,
  type CompanySummary,
  type EmployeeGrade,
  type ExpenseCategory,
  type ExpensePolicyInput,
  type ExpensePolicyRule,
  type ExpensePolicyScopeType,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  createExpensePolicy,
  getExpensePolicyHistory,
  updateExpensePolicy,
} from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { CompanyHeader } from '../company/CompanyHeader';

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export interface ExpensePoliciesData {
  company: CompanySummary;
  policies: ExpensePolicyRule[];
  grades: EmployeeGrade[];
  categories: ExpenseCategory[];
}

export function ExpensePoliciesPage() {
  const { company, policies, grades, categories } = useLoaderData() as ExpensePoliciesData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const revalidator = useRevalidator();

  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ExpensePolicyRule | null>(null);
  const [historyState, setHistoryState] = useState<{
    rule: ExpensePolicyRule;
    entries: AuditEntry[];
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const canCreate = can(company.role, 'accounting', 'create');
  const canEdit = can(company.role, 'accounting', 'edit');

  const sortedPolicies = useMemo(() => sortExpensePolicies(policies), [policies]);
  const sortedGrades = useMemo(() => sortEmployeeGrades(grades), [grades]);
  const sortedCategories = useMemo(() => sortExpenseCategories(categories), [categories]);

  const openHistory = useCallback(
    async (rule: ExpensePolicyRule) => {
      try {
        const entries = await getExpensePolicyHistory(company.id, rule.id);
        setHistoryState({ rule, entries });
      } catch (error) {
        setNotice(error instanceof ApiError ? error.message : UNREACHABLE);
      }
    },
    [company.id],
  );

  const columns = useMemo<GridColDef<ExpensePolicyRule>[]>(
    () => [
      {
        field: 'scopeType',
        headerName: 'Scope',
        width: 185,
        valueGetter: (_value, row) => EXPENSE_POLICY_SCOPE_LABELS[row.scopeType],
      },
      {
        field: 'target',
        headerName: 'Category / line type',
        minWidth: 190,
        flex: 1,
        valueGetter: (_value, row) => expensePolicyTargetLabel(row),
      },
      {
        field: 'grade',
        headerName: 'Employee grade',
        minWidth: 180,
        flex: 0.9,
        valueGetter: (_value, row) => expensePolicyGradeLabel(row),
      },
      {
        field: 'limitPaise',
        headerName: 'Spending limit',
        width: 155,
        align: 'right',
        headerAlign: 'right',
        valueGetter: (_value, row) => expensePolicyLimitLabel(row.limitPaise),
      },
      {
        field: 'receiptRule',
        headerName: 'Mandatory receipt',
        minWidth: 185,
        flex: 0.9,
        valueGetter: (_value, row) => expensePolicyReceiptLabel(row),
      },
      {
        field: 'active',
        headerName: 'Status',
        width: 110,
        renderCell: ({ row }) => (
          <Chip
            size="small"
            color={row.active ? 'success' : 'default'}
            variant={row.active ? 'outlined' : 'filled'}
            label={row.active ? 'Active' : 'Inactive'}
          />
        ),
      },
      {
        field: 'actions',
        headerName: 'Actions',
        width: canEdit ? 175 : 105,
        sortable: false,
        filterable: false,
        disableColumnMenu: true,
        align: 'right',
        headerAlign: 'right',
        renderCell: ({ row }) => (
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            {canEdit && (
              <Button
                size="small"
                disabled={isOfflineReadOnly}
                onClick={(event) => {
                  event.stopPropagation();
                  setEditing(row);
                }}
              >
                Edit
              </Button>
            )}
            <Button
              size="small"
              startIcon={<HistoryIcon fontSize="small" />}
              aria-label={`History for ${expensePolicyTargetLabel(row)}`}
              onClick={(event) => {
                event.stopPropagation();
                void openHistory(row);
              }}
            >
              History
            </Button>
          </Stack>
        ),
      },
    ],
    [canEdit, isOfflineReadOnly, openHistory],
  );

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Expense policies"
          actions={
            <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }}>
              <Button
                variant="outlined"
                startIcon={<CardTravelIcon />}
                onClick={() => navigate(`/c/${company.id}/claims`)}
              >
                TA/DA claims
              </Button>
              <Button
                variant="outlined"
                startIcon={<ReceiptIcon />}
                onClick={() => navigate(`/c/${company.id}/expenses`)}
              >
                Office expenses
              </Button>
              {canCreate && (
                <Button
                  variant="contained"
                  startIcon={<AddIcon />}
                  disabled={isOfflineReadOnly}
                  onClick={() => setAdding(true)}
                >
                  New policy rule
                </Button>
              )}
            </Stack>
          }
        />

        <Typography color="text.secondary">
          Configure spending limits by TA/DA claim line type and employee grade or by office expense
          category, and enforce mandatory receipt evidence before submission. Claims or expenses
          exceeding a spending limit can still be submitted when required receipts are attached, and
          display policy flags to approvers.
        </Typography>

        <Paper variant="outlined">
          <DataGrid
            aria-label="Expense policies"
            rows={sortedPolicies}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={sortedPolicies.length <= 25}
            localeText={{ noRowsLabel: 'No expense policy rules configured yet.' }}
            sx={{ border: 0 }}
          />
        </Paper>
      </Stack>

      {adding && (
        <ExpensePolicyDialog
          companyId={company.id}
          rule={null}
          existingRules={sortedPolicies}
          grades={sortedGrades}
          categories={sortedCategories}
          onClose={() => setAdding(false)}
          onSaved={async (saved) => {
            setAdding(false);
            await revalidator.revalidate();
            setNotice(`Policy rule for "${expensePolicyTargetLabel(saved)}" created.`);
          }}
        />
      )}

      {editing && (
        <ExpensePolicyDialog
          companyId={company.id}
          rule={editing}
          existingRules={sortedPolicies}
          grades={sortedGrades}
          categories={sortedCategories}
          onClose={() => setEditing(null)}
          onSaved={async (saved) => {
            setEditing(null);
            await revalidator.revalidate();
            setNotice(`Policy rule for "${expensePolicyTargetLabel(saved)}" updated.`);
          }}
        />
      )}

      {historyState && (
        <Dialog
          open
          onClose={() => setHistoryState(null)}
          aria-labelledby="policy-history-title"
          fullWidth
          maxWidth="md"
        >
          <DialogTitle id="policy-history-title">
            History — {expensePolicyTargetLabel(historyState.rule)}
          </DialogTitle>
          <DialogContent dividers>
            <RecordHistory entries={historyState.entries} />
          </DialogContent>
          <DialogActions>
            <Button variant="contained" onClick={() => setHistoryState(null)}>
              Close
            </Button>
          </DialogActions>
        </Dialog>
      )}

      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}

function ExpensePolicyDialog({
  companyId,
  rule,
  existingRules,
  grades,
  categories,
  onClose,
  onSaved,
}: {
  companyId: string;
  rule: ExpensePolicyRule | null;
  existingRules: ExpensePolicyRule[];
  grades: EmployeeGrade[];
  categories: ExpenseCategory[];
  onClose: () => void;
  onSaved: (rule: ExpensePolicyRule) => Promise<void>;
}) {
  const [scopeType, setScopeType] = useState<ExpensePolicyScopeType>(
    rule?.scopeType ?? 'claim_line',
  );
  const [claimLineType, setClaimLineType] = useState<ActualExpenseLineType | ''>(
    rule?.scopeType === 'claim_line' && rule.claimLineType ? rule.claimLineType : '',
  );
  const [gradeId, setGradeId] = useState<string>(
    rule?.scopeType === 'claim_line' && rule.gradeId ? rule.gradeId : '',
  );
  const [categoryId, setCategoryId] = useState<string>(
    rule?.scopeType === 'expense_category' && rule.categoryId ? rule.categoryId : '',
  );
  const [limitText, setLimitText] = useState<string>(
    rule?.limitPaise != null ? (rule.limitPaise / 100).toFixed(2) : '',
  );
  const [receiptRequired, setReceiptRequired] = useState<boolean>(
    rule ? rule.receiptRequired : false,
  );
  const [receiptThresholdText, setReceiptThresholdText] = useState<string>(
    rule && rule.receiptRequired ? (rule.receiptThresholdPaise / 100).toFixed(2) : '0',
  );
  const [active, setActive] = useState<boolean>(rule ? rule.active : true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const parsedLimitPaise = limitText.trim() === '' ? null : rupeesToPaise(limitText);
    const parsedThresholdPaise = receiptRequired
      ? receiptThresholdText.trim() === ''
        ? 0
        : rupeesToPaise(receiptThresholdText)
      : 0;

    const input: ExpensePolicyInput = {
      scopeType,
      claimLineType: scopeType === 'claim_line' ? claimLineType || null : null,
      gradeId: scopeType === 'claim_line' ? gradeId || null : null,
      categoryId: scopeType === 'expense_category' ? categoryId || null : null,
      limitPaise: parsedLimitPaise === null ? null : (parsedLimitPaise ?? -1),
      receiptRequired,
      receiptThresholdPaise: parsedThresholdPaise ?? -1,
    };

    const fieldErrors = rule
      ? validateExpensePolicyUpdate(rule, { ...input, active }, existingRules)
      : validateExpensePolicyInput(input, existingRules);

    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const saved = rule
        ? await updateExpensePolicy(companyId, rule.id, { ...input, active })
        : await createExpensePolicy(companyId, input);
      await onSaved(saved);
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
      aria-labelledby="policy-dialog-title"
      fullWidth
      maxWidth="sm"
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle id="policy-dialog-title">
          {rule ? 'Edit policy rule' : 'New policy rule'}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5} sx={{ pt: 0.5 }}>
            {(errors.form || errors.target || errors.controls) && (
              <Alert severity="error">{errors.form ?? errors.target ?? errors.controls}</Alert>
            )}

            <TextField
              select
              fullWidth
              label="Policy scope"
              value={scopeType}
              disabled={saving}
              onChange={(event) => {
                setScopeType(event.target.value as ExpensePolicyScopeType);
                setErrors((current) => ({ ...current, scopeType: '', target: '' }));
              }}
              error={Boolean(errors.scopeType)}
              helperText={errors.scopeType}
            >
              {EXPENSE_POLICY_SCOPE_TYPES.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>

            {scopeType === 'claim_line' ? (
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    select
                    fullWidth
                    label="Expense line type"
                    value={claimLineType}
                    disabled={saving}
                    onChange={(event) => {
                      setClaimLineType(event.target.value as ActualExpenseLineType | '');
                      setErrors((current) => ({ ...current, claimLineType: '', target: '' }));
                    }}
                    error={Boolean(errors.claimLineType)}
                    helperText={
                      errors.claimLineType ?? 'Leave as All claim line types for a default cap'
                    }
                    slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
                  >
                    <MenuItem value="">All claim line types</MenuItem>
                    {ACTUAL_EXPENSE_LINE_TYPES.map((option) => (
                      <MenuItem key={option.value} value={option.value}>
                        {option.label}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    select
                    fullWidth
                    label="Employee grade"
                    value={gradeId}
                    disabled={saving}
                    onChange={(event) => {
                      setGradeId(event.target.value);
                      setErrors((current) => ({ ...current, gradeId: '', target: '' }));
                    }}
                    error={Boolean(errors.gradeId)}
                    helperText={
                      errors.gradeId ?? 'Specific grade rule overrides All grades for the same type'
                    }
                    slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
                  >
                    <MenuItem value="">All grades</MenuItem>
                    {grades
                      .filter((grade) => grade.active || grade.id === rule?.gradeId)
                      .map((grade) => (
                        <MenuItem key={grade.id} value={grade.id}>
                          {employeeGradeLabel(grade)}
                        </MenuItem>
                      ))}
                  </TextField>
                </Grid>
              </Grid>
            ) : (
              <TextField
                select
                fullWidth
                label="Expense category"
                value={categoryId}
                disabled={saving}
                onChange={(event) => {
                  setCategoryId(event.target.value);
                  setErrors((current) => ({ ...current, categoryId: '', target: '' }));
                }}
                error={Boolean(errors.categoryId)}
                helperText={
                  errors.categoryId ??
                  'Leave as All office expense categories for a company-wide default rule'
                }
                slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
              >
                <MenuItem value="">All office expense categories</MenuItem>
                {categories
                  .filter((category) => category.active || category.id === rule?.categoryId)
                  .map((category) => (
                    <MenuItem key={category.id} value={category.id}>
                      {category.name}
                    </MenuItem>
                  ))}
              </TextField>
            )}

            <TextField
              fullWidth
              label="Spending limit (₹)"
              value={limitText}
              disabled={saving}
              onChange={(event) => {
                setLimitText(event.target.value);
                setErrors((current) => ({ ...current, limitPaise: '', controls: '' }));
              }}
              error={Boolean(errors.limitPaise)}
              helperText={
                errors.limitPaise ??
                'Optional: exceeding this amount flags the claim or expense for approver review'
              }
              slotProps={{
                htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
              }}
            />

            <FormControlLabel
              control={
                <Checkbox
                  checked={receiptRequired}
                  disabled={saving}
                  onChange={(event) => {
                    setReceiptRequired(event.target.checked);
                    setErrors((current) => ({
                      ...current,
                      controls: '',
                      receiptThresholdPaise: '',
                    }));
                  }}
                />
              }
              label="Require receipt"
            />

            {receiptRequired && (
              <TextField
                fullWidth
                label="Receipt required from (₹)"
                value={receiptThresholdText}
                disabled={saving}
                onChange={(event) => {
                  setReceiptThresholdText(event.target.value);
                  setErrors((current) => ({ ...current, receiptThresholdPaise: '' }));
                }}
                error={Boolean(errors.receiptThresholdPaise)}
                helperText={
                  errors.receiptThresholdPaise ??
                  'Enter 0 to always require a receipt, or a threshold (e.g. 500) so receipts are mandatory at or above that amount'
                }
                slotProps={{
                  htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                }}
              />
            )}

            {rule && (
              <FormControlLabel
                control={
                  <Checkbox
                    checked={active}
                    disabled={saving}
                    onChange={(event) => setActive(event.target.checked)}
                  />
                }
                label="Rule is active"
              />
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {rule ? 'Save rule' : 'Create rule'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
