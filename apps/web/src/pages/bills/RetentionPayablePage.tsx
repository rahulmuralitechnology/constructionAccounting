import { useMemo } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  formatIsoDate,
  formatPaise,
  type CompanySummary,
  type PayableRetentionRow,
} from '@ledgerworks/domain';
import { CompanyHeader } from '../company/CompanyHeader';

export interface RetentionPayableData {
  company: CompanySummary;
  rows: PayableRetentionRow[];
}

type GridRow = PayableRetentionRow & { id: string; projects: string };

const moneyColumn = (
  field: keyof PayableRetentionRow,
  headerName: string,
): GridColDef<GridRow> => ({
  field,
  headerName,
  type: 'number',
  width: 150,
  valueFormatter: (value: number) => formatPaise(value),
});

const columns: GridColDef<GridRow>[] = [
  { field: 'partyName', headerName: 'Contractor', flex: 1, minWidth: 180 },
  { field: 'projects', headerName: 'Project', flex: 1, minWidth: 160 },
  { field: 'supplierInvoiceNumber', headerName: 'Bill', width: 140 },
  {
    field: 'invoiceDate',
    headerName: 'Bill date',
    width: 120,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  moneyColumn('heldPaise', 'Held'),
  moneyColumn('releasedPaise', 'Released'),
  moneyColumn('balancePaise', 'Balance'),
];

/** Retention held from subcontractors on posted bills, what has been released and what remains. */
export function RetentionPayablePage() {
  const { company, rows } = useLoaderData() as RetentionPayableData;
  const navigate = useNavigate();
  const gridRows = useMemo<GridRow[]>(
    () =>
      rows.map((row) => ({
        ...row,
        id: row.billId,
        projects: row.projectNames.join(', ') || '—',
      })),
    [rows],
  );
  const byContractor = useMemo(() => {
    const groups = new Map<
      string,
      { name: string; held: number; released: number; balance: number }
    >();
    for (const row of rows) {
      const group = groups.get(row.partyId) ?? {
        name: row.partyName,
        held: 0,
        released: 0,
        balance: 0,
      };
      group.held += row.heldPaise;
      group.released += row.releasedPaise;
      group.balance += row.balancePaise;
      groups.set(row.partyId, group);
    }
    return [...groups.entries()];
  }, [rows]);
  const totals = rows.reduce(
    (sum, row) => ({
      held: sum.held + row.heldPaise,
      released: sum.released + row.releasedPaise,
      balance: sum.balance + row.balancePaise,
    }),
    { held: 0, released: 0, balance: 0 },
  );

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Held-back (Retention)"
          subtitle="Amounts temporarily withheld until defects liability ends"
        />
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            {[
              { label: 'Total held', value: totals.held },
              { label: 'Total released', value: totals.released },
              { label: 'Balance held', value: totals.balance },
            ].map(({ label, value }) => (
              <Box key={label} sx={{ flex: 1 }}>
                <Typography variant="body2" color="text.secondary">
                  {label}
                </Typography>
                <Typography variant="h5" component="p" aria-label={label}>
                  {formatPaise(value)}
                </Typography>
              </Box>
            ))}
          </Stack>
        </Paper>

        <Paper variant="outlined">
          <TableContainer>
            <Table aria-label="Retention by contractor" size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Contractor</TableCell>
                  <TableCell align="right">Held</TableCell>
                  <TableCell align="right">Released</TableCell>
                  <TableCell align="right">Balance</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {byContractor.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4}>No retention is held on posted bills.</TableCell>
                  </TableRow>
                )}
                {byContractor.map(([partyId, group]) => (
                  <TableRow key={partyId}>
                    <TableCell>{group.name}</TableCell>
                    <TableCell align="right">{formatPaise(group.held)}</TableCell>
                    <TableCell align="right">{formatPaise(group.released)}</TableCell>
                    <TableCell align="right">{formatPaise(group.balance)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>

        <Paper variant="outlined">
          <DataGrid
            aria-label="Retention by bill"
            rows={gridRows}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={gridRows.length <= 100}
            onRowClick={(params) => navigate(`/c/${company.id}/bills/${params.row.billId}`)}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
