import { useEffect, useMemo, useState } from 'react';
import { useLoaderData, useNavigate, useSearchParams } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  can,
  formatPaise,
  isProjectScoped,
  PROJECT_STATUSES,
  type CompanySummary,
  type Party,
  type Project,
  type ProjectMember,
  type ProjectStatus,
} from '@ledgerworks/domain';
import { EmptyStateCard } from '../../components/EmptyStateCard';
import { CompanyHeader } from '../company/CompanyHeader';
import { ProjectFormDialog, ProjectStatusChip } from './ProjectFormDialog';

export interface ProjectsData {
  company: CompanySummary;
  projects: Project[];
  customers: Party[];
  people: ProjectMember[];
}

const columns: GridColDef<Project>[] = [
  { field: 'code', headerName: 'Code', width: 120 },
  { field: 'name', headerName: 'Project', flex: 1, minWidth: 200 },
  {
    field: 'clientName',
    headerName: 'Client',
    width: 180,
    valueFormatter: (value: string | null) => value || '—',
  },
  {
    field: 'location',
    headerName: 'Location',
    width: 150,
    valueFormatter: (value: string) => value || '—',
  },
  {
    field: 'managerName',
    headerName: 'Manager',
    width: 150,
    valueFormatter: (value: string | null) => value || '—',
  },
  {
    field: 'contractValuePaise',
    headerName: 'Contract value',
    width: 150,
    align: 'right',
    headerAlign: 'right',
    valueFormatter: (value: number) => (value > 0 ? formatPaise(value) : '—'),
  },
  {
    field: 'totalBudgetPaise',
    headerName: 'Total budget',
    width: 150,
    align: 'right',
    headerAlign: 'right',
    valueFormatter: (value: number) => (value > 0 ? formatPaise(value) : '—'),
  },
  {
    field: 'siteCount',
    headerName: 'Sites',
    width: 80,
    align: 'right',
    headerAlign: 'right',
  },
  {
    field: 'status',
    headerName: 'Status',
    width: 120,
    renderCell: ({ value }) => <ProjectStatusChip status={value as ProjectStatus} />,
  },
];

export function ProjectsPage() {
  const { company, projects, customers, people } = useLoaderData() as ProjectsData;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [creating, setCreating] = useState(
    () => searchParams.get('new') === '1' && can(company.role, 'projects', 'create'),
  );
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all');
  const scoped = isProjectScoped(company.role);

  useEffect(() => {
    if (searchParams.get('new') === '1' && can(company.role, 'projects', 'create')) {
      setCreating(true);
    }
  }, [company.role, searchParams]);

  function closeCreateDialog() {
    setCreating(false);
    if (searchParams.has('new')) {
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }

  const filteredProjects = useMemo(() => {
    const query = search.trim().toLowerCase();
    return projects.filter((project) => {
      if (statusFilter !== 'all' && project.status !== statusFilter) return false;
      if (!query) return true;
      return (
        project.code.toLowerCase().includes(query) ||
        project.name.toLowerCase().includes(query) ||
        (project.clientName ?? '').toLowerCase().includes(query) ||
        project.location.toLowerCase().includes(query) ||
        (project.managerName ?? '').toLowerCase().includes(query)
      );
    });
  }, [projects, search, statusFilter]);

  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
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

        {projects.length > 0 && (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              size="small"
              label="Search projects"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              sx={{ flex: 1 }}
            />
            <TextField
              select
              size="small"
              label="Status filter"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as 'all' | ProjectStatus)}
              sx={{ minWidth: { sm: 180 } }}
            >
              <MenuItem value="all">All statuses</MenuItem>
              {PROJECT_STATUSES.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        )}

        <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
          <DataGrid
            aria-label="Projects"
            rows={filteredProjects}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={filteredProjects.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/projects/${row.id}`)}
            slots={{
              noRowsOverlay: () =>
                projects.length > 0 ? (
                  <EmptyStateCard
                    title="No matching projects."
                    description="Try clearing your search or status filter."
                  />
                ) : (
                  <EmptyStateCard
                    title={
                      scoped
                        ? 'You have not been assigned to any project yet.'
                        : 'No projects in this company yet.'
                    }
                    description="Projects group your site attendance, materials, bills, budgets, and client billing in one place."
                    example="e.g. Skyline Tower Phase 1 or Highway Culvert Work"
                    actionLabel={can(company.role, 'projects', 'create') ? 'Create your first project' : undefined}
                    onAction={() => setCreating(true)}
                    helpTo={`/help?companyId=${company.id}&guide=pm-projects-costs`}
                  />
                ),
            }}
            sx={{
              border: 0,
              '--DataGrid-overlayHeight': '240px',
              '& .MuiDataGrid-row': { cursor: 'pointer' },
            }}
          />
        </Paper>
      </Stack>

      <ProjectFormDialog
        companyId={company.id}
        open={creating}
        customers={customers}
        people={people}
        onClose={closeCreateDialog}
        onSaved={(created) => {
          setCreating(false);
          navigate(`/c/${company.id}/projects/${created.id}`);
        }}
      />
    </Container>
  );
}
