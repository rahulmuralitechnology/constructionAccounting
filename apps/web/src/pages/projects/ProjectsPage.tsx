import { useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { can, isProjectScoped, type CompanySummary, type Project } from '@ledgerworks/domain';
import { ApiError, createProject } from '../../api';
import { CompanyHeader } from '../company/CompanyHeader';

export interface ProjectsData {
  company: CompanySummary;
  projects: Project[];
}

const columns: GridColDef<Project>[] = [
  { field: 'code', headerName: 'Code', width: 140 },
  { field: 'name', headerName: 'Project', flex: 1, minWidth: 220 },
  {
    field: 'status',
    headerName: 'Status',
    width: 120,
    renderCell: ({ value }) => (
      <Chip
        size="small"
        label={value === 'active' ? 'Active' : 'Closed'}
        color={value === 'active' ? 'success' : 'default'}
      />
    ),
  },
];

export function ProjectsPage() {
  const { company, projects } = useLoaderData() as ProjectsData;
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [creating, setCreating] = useState(false);
  const scoped = isProjectScoped(company.role);

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Projects"
          actions={
            can(company.role, 'projects', 'create') && (
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>
                New project
              </Button>
            )
          }
        />
        {scoped && <Alert severity="info">You see only the projects you are assigned to.</Alert>}

        <Paper variant="outlined">
          <DataGrid
            aria-label="Projects"
            rows={projects}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={projects.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/projects/${row.id}`)}
            localeText={{
              noRowsLabel: scoped
                ? 'You have not been assigned to any project yet.'
                : 'No projects in this company yet.',
            }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>

      <NewProjectDialog
        companyId={company.id}
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={() => {
          setCreating(false);
          void revalidator.revalidate();
        }}
      />
    </Container>
  );
}

function NewProjectDialog({
  companyId,
  open,
  onClose,
  onCreated,
}: {
  companyId: string;
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setErrors({});
    try {
      await createProject(companyId, {
        code: String(form.get('code') ?? ''),
        name: String(form.get('name') ?? ''),
      });
      onCreated();
    } catch (error) {
      setErrors(
        error instanceof ApiError
          ? { ...error.fieldErrors, form: error.message }
          : {
              form: 'Could not reach the LedgerWorks server. Check your connection and try again.',
            },
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="xs"
      slotProps={{ transition: { onExited: () => setErrors({}) } }}
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>New project</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            <TextField
              label="Project code"
              name="code"
              required
              autoFocus
              fullWidth
              error={Boolean(errors.code)}
              helperText={errors.code ?? 'For example PUNE-T1'}
            />
            <TextField
              label="Project name"
              name="name"
              required
              fullWidth
              error={Boolean(errors.name)}
              helperText={errors.name}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Create project
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
