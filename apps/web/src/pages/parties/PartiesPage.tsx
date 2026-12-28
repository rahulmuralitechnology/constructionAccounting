import { useState } from 'react';
import { useLoaderData, useNavigate, useSearchParams } from 'react-router';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  can,
  formatPaise,
  PARTY_TYPES,
  partyTypeLabel,
  paymentTermsLabel,
  type CompanySummary,
  type Party,
  type PartyType,
} from '@ledgerworks/domain';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { EmptyStateCard } from '../../components/EmptyStateCard';
import { CompanyHeader } from '../company/CompanyHeader';

export interface PartiesData {
  company: CompanySummary;
  parties: Party[];
}

type StatusFilter = 'active' | 'inactive' | 'all';
type ContactTab = 'all' | 'clients' | 'suppliers' | 'employees';

const CONTACT_TABS: Array<{ value: ContactTab; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'clients', label: 'Clients' },
  { value: 'suppliers', label: 'Suppliers & Contractors' },
  { value: 'employees', label: 'Employees' },
];

const SUPPLIER_TYPES = new Set<PartyType>([
  'supplier',
  'subcontractor',
  'labour_contractor',
  'other',
]);

function parseContactTab(raw: string | null): ContactTab {
  if (raw === 'clients' || raw === 'suppliers' || raw === 'employees') return raw;
  return 'all';
}

const columns: GridColDef<Party>[] = [
  { field: 'name', headerName: 'Name', flex: 1, minWidth: 200 },
  {
    field: 'type',
    headerName: 'Type',
    width: 160,
    valueFormatter: (value: PartyType) => partyTypeLabel(value),
  },
  {
    field: 'scope',
    headerName: 'Scope',
    width: 140,
    sortable: false,
    filterable: false,
    valueGetter: (_value, row) => (row.type === 'customer' ? 'This company' : 'All companies'),
    renderCell: ({ row }) => (
      <Chip
        size="small"
        variant="outlined"
        label={row.type === 'customer' ? 'This company' : 'All companies'}
      />
    ),
  },
  { field: 'phone', headerName: 'Phone', width: 140 },
  // { field: 'gstin', headerName: 'GSTIN', width: 170 },
  {
    field: 'paymentTermsDays',
    headerName: 'Payment terms',
    width: 140,
    valueFormatter: (value: number | null) => paymentTermsLabel(value),
  },
  {
    field: 'creditLimitPaise',
    headerName: 'Credit limit',
    width: 140,
    type: 'number',
    valueFormatter: (value: number | null) => (value === null ? '' : formatPaise(value)),
  },
  {
    field: 'active',
    headerName: 'Status',
    width: 110,
    renderCell: ({ value }) => (
      <Chip
        size="small"
        label={value ? 'Active' : 'Inactive'}
        color={value ? 'success' : 'default'}
      />
    ),
  },
];

export function PartiesPage() {
  const { company, parties } = useLoaderData() as PartiesData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseContactTab(searchParams.get('tab'));
  const [type, setType] = useState<PartyType | ''>('');
  const [status, setStatus] = useState<StatusFilter>('active');

  function handleTabChange(nextTab: ContactTab) {
    setType('');
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'all') {
      next.delete('tab');
    } else {
      next.set('tab', nextTab);
    }
    setSearchParams(next, { replace: true });
  }

  const shown = parties.filter((party) => {
    if (activeTab === 'clients' && party.type !== 'customer') return false;
    if (activeTab === 'suppliers' && !SUPPLIER_TYPES.has(party.type)) return false;
    if (activeTab === 'employees' && party.type !== 'employee') return false;
    if (type && party.type !== type) return false;
    return status === 'all' || party.active === (status === 'active');
  });

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Contacts"
          subtitle="Clients are accessible only in this company; all other contacts are shared across all companies."
          actions={
            can(company.role, 'accounting', 'create') && (
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                disabled={isOfflineReadOnly}
                onClick={() => navigate(`/c/${company.id}/parties/new`)}
              >
                New contact
              </Button>
            )
          }
        />

        <Tabs
          value={activeTab}
          onChange={(_event, value: ContactTab) => handleTabChange(value)}
          aria-label="Contact categories"
          variant="scrollable"
          scrollButtons="auto"
          sx={{ borderBottom: 1, borderColor: 'divider' }}
        >
          {CONTACT_TABS.map((tab) => (
            <Tab key={tab.value} label={tab.label} value={tab.value} />
          ))}
        </Tabs>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            select
            label="Contact type"
            value={type}
            onChange={(event) => setType(event.target.value as PartyType | '')}
            sx={{ minWidth: { xs: 0, sm: 220 } }}
          >
            <MenuItem value="">All types</MenuItem>
            {PARTY_TYPES.map((option) => (
              <MenuItem key={option.value} value={option.value}>
                {option.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Status"
            value={status}
            onChange={(event) => setStatus(event.target.value as StatusFilter)}
            sx={{ minWidth: { xs: 0, sm: 160 } }}
          >
            <MenuItem value="active">Active</MenuItem>
            <MenuItem value="inactive">Inactive</MenuItem>
            <MenuItem value="all">All</MenuItem>
          </TextField>
        </Stack>

        <Paper variant="outlined">
          <DataGrid
            aria-label="Contacts"
            rows={shown}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={shown.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/parties/${row.id}`)}
            slots={{
              noRowsOverlay: () =>
                parties.length > 0 ? (
                  <EmptyStateCard
                    title="No contacts match these filters."
                    description="Try switching tabs or changing the type/status filter above."
                  />
                ) : (
                  <EmptyStateCard
                    title="No contacts yet."
                    description="Save your clients, suppliers, contractors, and employees once so you can pick them on any bill, invoice, or claim."
                    example="e.g. your cement supplier, labour contractor, client, or site engineer"
                    actionLabel={
                      can(company.role, 'accounting', 'create')
                        ? 'Add your first contact'
                        : undefined
                    }
                    actionDisabled={isOfflineReadOnly}
                    onAction={() => navigate(`/c/${company.id}/parties/new`)}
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
    </Container>
  );
}
