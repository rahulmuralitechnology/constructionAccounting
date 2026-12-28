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
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import FormHelperText from '@mui/material/FormHelperText';
import FormLabel from '@mui/material/FormLabel';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import CardTravelIcon from '@mui/icons-material/CardTravel';
import HistoryIcon from '@mui/icons-material/History';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  can,
  employeeGradeLabel,
  formatPaise,
  permittedMethodsLabel,
  rupeesToPaise,
  sortEmployeeGrades,
  validateEmployeeGrade,
  validateEmployeeGradeUpdate,
  type AuditEntry,
  type CompanySummary,
  type EmployeeGrade,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  createEmployeeGrade,
  getEmployeeGradeHistory,
  updateEmployeeGrade,
} from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { CompanyHeader } from '../company/CompanyHeader';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export interface TadaGradesData {
  company: CompanySummary;
  grades: EmployeeGrade[];
}

export function TadaGradesPage() {
  const { company, grades } = useLoaderData() as TadaGradesData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const revalidator = useRevalidator();

  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<EmployeeGrade | null>(null);
  const [historyState, setHistoryState] = useState<{
    grade: EmployeeGrade;
    entries: AuditEntry[];
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const canCreate = can(company.role, 'accounting', 'create');
  const canEdit = can(company.role, 'accounting', 'edit');
  const sortedGrades = useMemo(() => sortEmployeeGrades(grades), [grades]);

  const openHistory = useCallback(
    async (grade: EmployeeGrade) => {
      try {
        const entries = await getEmployeeGradeHistory(company.id, grade.id);
        setHistoryState({ grade, entries });
      } catch (error) {
        setNotice(error instanceof ApiError ? error.message : UNREACHABLE);
      }
    },
    [company.id],
  );

  const columns = useMemo<GridColDef<EmployeeGrade>[]>(() => {
    const base: GridColDef<EmployeeGrade>[] = [
      { field: 'code', headerName: 'Code', width: 105 },
      { field: 'name', headerName: 'Grade name', minWidth: 180, flex: 1.2 },
      {
        field: 'perKmRatePaise',
        headerName: 'Per-km rate',
        width: 145,
        type: 'number',
        valueFormatter: (value: number) => `${formatPaise(value)}/km`,
      },
      {
        field: 'dailyAllowancePaise',
        headerName: 'Daily allowance',
        width: 160,
        type: 'number',
        valueFormatter: (value: number) => `${formatPaise(value)}/day`,
      },
      {
        field: 'methods',
        headerName: 'Permitted methods',
        minWidth: 195,
        flex: 1,
        valueGetter: (_value, row) => permittedMethodsLabel(row),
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
              aria-label={`History for ${row.code}`}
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
    ];
    return base;
  }, [canEdit, isOfflineReadOnly, openHistory]);

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Travel Grades"
          subtitle="Daily allowance and travel limits by employee grade (TA/DA)"
          actions={
            <Stack direction="row" spacing={1.5}>
              <Button
                variant="outlined"
                startIcon={<CardTravelIcon />}
                onClick={() => navigate(`/c/${company.id}/claims`)}
              >
                Travel & Site Claims
              </Button>
              {canCreate && (
                <Button
                  variant="contained"
                  startIcon={<AddIcon />}
                  disabled={isOfflineReadOnly}
                  onClick={() => setAdding(true)}
                >
                  Add grade
                </Button>
              )}
            </Stack>
          }
        />

        <Typography color="text.secondary">
          Configure per-kilometre and daily-allowance rates by employee grade, and control whether
          each grade may claim actual travel bills, fixed daily/kilometre rates, or both. Changing
          grade rates applies to new or draft claims only; existing claims keep their recorded
          rates.
        </Typography>

        <Paper variant="outlined">
          <DataGrid
            aria-label="TA/DA grades"
            rows={sortedGrades}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={sortedGrades.length <= 25}
            localeText={{ noRowsLabel: 'No TA/DA grades configured yet.' }}
            sx={{ border: 0 }}
          />
        </Paper>
      </Stack>

      {adding && (
        <EmployeeGradeDialog
          companyId={company.id}
          grade={null}
          onClose={() => setAdding(false)}
          onSaved={async (saved) => {
            setAdding(false);
            await revalidator.revalidate();
            setNotice(`Grade "${employeeGradeLabel(saved)}" created.`);
          }}
        />
      )}

      {editing && (
        <EmployeeGradeDialog
          companyId={company.id}
          grade={editing}
          onClose={() => setEditing(null)}
          onSaved={async (saved) => {
            setEditing(null);
            await revalidator.revalidate();
            setNotice(`Grade "${employeeGradeLabel(saved)}" updated.`);
          }}
        />
      )}

      {historyState && (
        <Dialog
          open
          onClose={() => setHistoryState(null)}
          aria-labelledby="grade-history-title"
          fullWidth
          maxWidth="md"
        >
          <DialogTitle id="grade-history-title">
            History — {employeeGradeLabel(historyState.grade)}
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

function EmployeeGradeDialog({
  companyId,
  grade,
  onClose,
  onSaved,
}: {
  companyId: string;
  grade: EmployeeGrade | null;
  onClose: () => void;
  onSaved: (grade: EmployeeGrade) => Promise<void>;
}) {
  const [code, setCode] = useState(grade?.code ?? '');
  const [name, setName] = useState(grade?.name ?? '');
  const [perKmRate, setPerKmRate] = useState(grade ? (grade.perKmRatePaise / 100).toFixed(2) : '');
  const [dailyAllowance, setDailyAllowance] = useState(
    grade ? (grade.dailyAllowancePaise / 100).toFixed(2) : '',
  );
  const [allowActual, setAllowActual] = useState(grade ? grade.allowActual : true);
  const [allowRate, setAllowRate] = useState(grade ? grade.allowRate : true);
  const [active, setActive] = useState(grade ? grade.active : true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();

    const perKmRatePaise = rupeesToPaise(perKmRate);
    const dailyAllowancePaise = rupeesToPaise(dailyAllowance);

    if (grade) {
      const updateInput = {
        code,
        name,
        perKmRatePaise,
        dailyAllowancePaise,
        allowActual,
        allowRate,
        active,
      };
      const fieldErrors = validateEmployeeGradeUpdate(grade, updateInput);
      if (Object.keys(fieldErrors).length > 0) {
        setErrors(fieldErrors);
        return;
      }
      setSaving(true);
      setErrors({});
      try {
        const updated = await updateEmployeeGrade(companyId, grade.id, updateInput);
        await onSaved(updated);
      } catch (error) {
        setErrors(
          error instanceof ApiError
            ? { ...error.fieldErrors, form: error.message }
            : { form: UNREACHABLE },
        );
        setSaving(false);
      }
      return;
    }

    const createInput = {
      code,
      name,
      perKmRatePaise,
      dailyAllowancePaise,
      allowActual,
      allowRate,
    };
    const fieldErrors = validateEmployeeGrade(createInput);
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const created = await createEmployeeGrade(companyId, createInput);
      await onSaved(created);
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
      aria-labelledby="employee-grade-dialog-title"
      fullWidth
      maxWidth="sm"
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle id="employee-grade-dialog-title">
          {grade ? `Edit grade — ${employeeGradeLabel(grade)}` : 'Add TA/DA grade'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}

            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField
                  fullWidth
                  required
                  autoFocus={!grade}
                  label="Grade code"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  error={Boolean(errors.code)}
                  helperText={errors.code ?? 'e.g. S1, M2'}
                  slotProps={{ htmlInput: { maxLength: 20 } }}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 8 }}>
                <TextField
                  fullWidth
                  required
                  label="Grade name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  error={Boolean(errors.name)}
                  helperText={errors.name ?? 'e.g. Site Engineer, Project Manager'}
                />
              </Grid>
            </Grid>

            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  fullWidth
                  label="Per-km rate (₹)"
                  value={perKmRate}
                  onChange={(event) => setPerKmRate(event.target.value)}
                  error={Boolean(errors.perKmRatePaise)}
                  helperText={errors.perKmRatePaise ?? 'Rate per kilometre travelled (0 if none)'}
                  slotProps={{
                    htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                  }}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  fullWidth
                  label="Daily allowance (₹)"
                  value={dailyAllowance}
                  onChange={(event) => setDailyAllowance(event.target.value)}
                  error={Boolean(errors.dailyAllowancePaise)}
                  helperText={errors.dailyAllowancePaise ?? 'Fixed daily allowance per day'}
                  slotProps={{
                    htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                  }}
                />
              </Grid>
            </Grid>

            <FormControl component="fieldset" error={Boolean(errors.allowMethod)}>
              <FormLabel component="legend">Permitted TA/DA claim methods</FormLabel>
              <FormGroup>
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={allowActual}
                      onChange={(event) => setAllowActual(event.target.checked)}
                    />
                  }
                  label="Allow actual bills"
                />
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={allowRate}
                      onChange={(event) => setAllowRate(event.target.checked)}
                    />
                  }
                  label="Allow fixed daily / km rate"
                />
              </FormGroup>
              {errors.allowMethod && <FormHelperText>{errors.allowMethod}</FormHelperText>}
            </FormControl>

            {grade && (
              <FormControlLabel
                control={
                  <Switch checked={active} onChange={(event) => setActive(event.target.checked)} />
                }
                label="Grade is active"
              />
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {grade ? 'Save grade' : 'Create grade'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
