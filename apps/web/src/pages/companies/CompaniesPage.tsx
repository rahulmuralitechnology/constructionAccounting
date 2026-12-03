import { useMemo, useState } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import FormControlLabel from '@mui/material/FormControlLabel';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { MONTHS, stateName, type Company } from '@ledgerworks/domain';
import { PageHelpLine } from '../../components/PageHelpLine';

const columns: GridColDef<Company>[] = [
  { field: 'code', headerName: 'Code', width: 110 },
  { field: 'legalName', headerName: 'Legal name', flex: 2, minWidth: 220 },
  { field: 'gstin', headerName: 'GSTIN', width: 180 },
  {
    field: 'location',
    headerName: 'Location',
    flex: 1,
    minWidth: 160,
    valueGetter: (_value, row) => `${row.city}, ${stateName(row.stateCode) ?? row.stateCode}`,
  },
  {
    field: 'fyStartMonth',
    headerName: 'Financial year starts',
    width: 180,
    valueFormatter: (value: number) => MONTHS[value - 1],
  },
  {
    field: 'status',
    headerName: 'Status',
    width: 120,
    renderCell: ({ value }) => (
      <Chip
        size="small"
        label={value === 'active' ? 'Active' : 'Inactive'}
        color={value === 'active' ? 'success' : 'default'}
      />
    ),
  },
];

export function CompaniesPage() {
  const companies = useLoaderData() as Company[];
  const navigate = useNavigate();
  const [showInactive, setShowInactive] = useState(false);
  const [search, setSearch] = useState('');

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return companies.filter(
      (company) =>
        (showInactive || company.status === 'active') &&
        (!term ||
          [company.code, company.legalName, company.tradeName, company.gstin, company.city]
            .join(' ')
            .toLowerCase()
            .includes(term)),
    );
  }, [companies, showInactive, search]);

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/home')} sx={{ mb: 1 }}>
            Back to home
          </Button>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Box>
              <Typography variant="h4" component="h1">
                Companies
              </Typography>
              <PageHelpLine />
              <Typography color="text.secondary">
                Each company keeps its own books, tax registrations and financial year.
              </Typography>
            </Box>
            <Button
              variant="contained"
              startIcon={<AddIcon />}
              onClick={() => navigate('/companies/new')}
            >
              New company
            </Button>
          </Stack>
        </Box>

        <Paper variant="outlined">
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ px: 2, py: 1.5, alignItems: { sm: 'center' } }}
          >
            <TextField
              type="search"
              size="small"
              label="Search companies"
              placeholder="Code, name, GSTIN or city"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              sx={{ minWidth: { sm: 320 } }}
            />
            <FormControlLabel
              control={
                <Switch
                  checked={showInactive}
                  onChange={(event) => setShowInactive(event.target.checked)}
                />
              }
              label="Show inactive companies"
            />
          </Stack>
          <DataGrid
            aria-label="Companies"
            rows={rows}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={rows.length <= 25}
            onRowClick={({ row }) => navigate(`/companies/${row.id}`)}
            localeText={{
              noRowsLabel: search.trim()
                ? 'No companies match your search.'
                : 'No companies yet. Add your first company.',
            }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
