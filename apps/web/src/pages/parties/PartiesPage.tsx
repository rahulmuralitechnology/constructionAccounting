import { useState } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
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
  PARTY_TYPES,
  partyTypeLabel,
  paymentTermsLabel,
  type CompanySummary,
  type Party,
  type PartyType,
} from '@ledgerworks/domain';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { CompanyHeader } from '../company/CompanyHeader';

export interface PartiesData {
  company: CompanySummary;
  parties: Party[];
}

type StatusFilter = 'active' | 'inactive' | 'all';

const columns: GridColDef<Party>[] = [
  { field: 'code', headerName: 'Code', width: 130 },
  { field: 'name', headerName: 'Name', flex: 1, minWidth: 200 },
  {
    field: 'type',
    headerName: 'Type',
    width: 160,
    valueFormatter: (value: PartyType) => partyTypeLabel(value),
  },
  { field: 'phone', headerName: 'Phone', width: 140 },
  { field: 'gstin', headerName: 'GSTIN', width: 170 },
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
  const [type, setType] = useState<PartyType | ''>('');
  const [status, setStatus] = useState<StatusFilter>('active');

  const shown = parties.filter(
    (party) =>
      (!type || party.type === type) &&
      (status === 'all' || party.active === (status === 'active')),
  );

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Parties"
          actions={
            can(company.role, 'accounting', 'create') && (
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                disabled={isOfflineReadOnly}
                onClick={() => navigate(`/c/${company.id}/parties/new`)}
              >
                New party
              </Button>
            )
          }
        />

        <Stack direction="row" spacing={2}>
          <TextField
            select
            label="Party type"
            value={type}
            onChange={(event) => setType(event.target.value as PartyType | '')}
            sx={{ minWidth: 220 }}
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
            sx={{ minWidth: 160 }}
          >
            <MenuItem value="active">Active</MenuItem>
            <MenuItem value="inactive">Inactive</MenuItem>
            <MenuItem value="all">All</MenuItem>
          </TextField>
        </Stack>

        <Paper variant="outlined">
          <DataGrid
            aria-label="Parties"
            rows={shown}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={shown.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/parties/${row.id}`)}
            localeText={{ noRowsLabel: 'No parties match these filters.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
