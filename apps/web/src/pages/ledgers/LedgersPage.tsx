import { useMemo, useState } from 'react';
import { useLoaderData, useNavigate, useRevalidator } from 'react-router';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  can,
  formatBalance,
  formatPaise,
  natureLabel,
  taxCodeLabel,
  type CompanySummary,
  type Ledger,
  type LedgerGroup,
  type LedgerNature,
  type TaxCode,
} from '@ledgerworks/domain';
import { NewLedgerDialog } from '../chart/ChartDialogs';
import { CompanyHeader } from '../company/CompanyHeader';

export interface LedgersData {
  company: CompanySummary;
  ledgers: Ledger[];
  groups: LedgerGroup[];
  taxCodes: TaxCode[];
}

const baseColumns: GridColDef<Ledger>[] = [
  { field: 'name', headerName: 'Ledger', flex: 2, minWidth: 220 },
  {
    field: 'nature',
    headerName: 'Nature',
    flex: 1,
    minWidth: 140,
    valueFormatter: (value: LedgerNature) => natureLabel(value),
  },
];

export function LedgersPage() {
  const { company, ledgers, groups, taxCodes } = useLoaderData() as LedgersData;
  const columns = useMemo<GridColDef<Ledger>[]>(() => {
    const names = new Map(groups.map((group) => [group.id, group.name]));
    const taxCodeNames = new Map(taxCodes.map((tc) => [tc.id, taxCodeLabel(tc)]));
    return [
      baseColumns[0]!,
      {
        field: 'groupId',
        headerName: 'Group',
        flex: 1.5,
        minWidth: 180,
        valueGetter: (value: string) => names.get(value) ?? '',
      },
      ...baseColumns.slice(1),
      {
        field: 'defaultTaxCodeId',
        headerName: 'Default tax code',
        flex: 1.2,
        minWidth: 170,
        valueGetter: (value: string | null | undefined) =>
          value ? (taxCodeNames.get(value) ?? '—') : '—',
      },
      {
        field: 'balancePaise',
        headerName: 'Balance',
        type: 'number',
        flex: 1,
        minWidth: 160,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatBalance(value, formatPaise),
      },
    ];
  }, [groups, taxCodes]);
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [creating, setCreating] = useState(false);

  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="All Accounts"
          subtitle="Complete list of accounts in your Chart of Accounts"
          actions={
            can(company.role, 'accounting', 'create') && (
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>
                New ledger
              </Button>
            )
          }
        />

        <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
          <DataGrid
            aria-label="Ledgers"
            rows={ledgers}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={ledgers.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/ledgers/${row.id}`)}
            localeText={{ noRowsLabel: 'No ledgers in this company yet.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>

      {creating && (
        <NewLedgerDialog
          companyId={company.id}
          groups={groups}
          taxCodes={taxCodes}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            void revalidator.revalidate();
          }}
        />
      )}
    </Container>
  );
}
