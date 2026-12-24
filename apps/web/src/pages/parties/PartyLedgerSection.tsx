import { useMemo, useState } from 'react';
import { useNavigate, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditIcon from '@mui/icons-material/Edit';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  can,
  filterAndSortPartyLedger,
  formatIsoDate,
  formatPaise,
  PARTY_LEDGER_UNASSIGNED_PROJECT,
  PARTY_SIDE_LABELS,
  partyLedgerHasUnassignedProject,
  partyLedgerProjectNames,
  partyLedgerTotals,
  voucherTypeLabel,
  type CompanySummary,
  type Party,
  type PartyAccountSide,
  type PartyLedger,
  type PartyLedgerEntry,
  type PartyLedgerSort,
  type VoucherType,
} from '@ledgerworks/domain';
import { ApiError, deleteVoucher } from '../../api';
import { UnsyncedReportBanner } from '../reports/UnsyncedReportBanner';
import { PartyLedgerPrintDialog } from './PartyLedgerPrintDialog';

type Row = PartyLedgerEntry & { id: string };

const amount = (value: number) => (value ? formatPaise(value) : '');

const columns: GridColDef<Row>[] = [
  {
    field: 'voucherDate',
    headerName: 'Date',
    width: 110,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  {
    field: 'projectName',
    headerName: 'Project name',
    flex: 1,
    minWidth: 160,
    valueFormatter: (value: string | null) => value || '—',
  },
  {
    field: 'voucherType',
    headerName: 'Type',
    width: 105,
    valueFormatter: (value: VoucherType) => voucherTypeLabel(value),
  },
  {
    field: 'workType',
    headerName: 'Type of work',
    flex: 1,
    minWidth: 150,
    valueFormatter: (value: string | null) => value || '—',
  },
  {
    field: 'workers',
    headerName: 'Number of workers',
    type: 'number',
    width: 150,
    valueFormatter: (value: number | null) => (value != null ? String(value) : '—'),
  },
  {
    field: 'side',
    headerName: 'Account',
    width: 110,
    valueFormatter: (value: PartyAccountSide) => PARTY_SIDE_LABELS[value],
  },
  { field: 'narration', headerName: 'Narration', flex: 1, minWidth: 200 },
  {
    field: 'debitPaise',
    headerName: 'Debit',
    type: 'number',
    width: 130,
    valueFormatter: amount,
  },
  {
    field: 'creditPaise',
    headerName: 'Credit',
    type: 'number',
    width: 130,
    valueFormatter: amount,
  },
];

function Balance({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <Box sx={{ flex: 1 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h5" component="p" aria-label={label}>
        {formatPaise(value)}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {hint}
      </Typography>
    </Box>
  );
}

/** Posted entries with the party; what is payable and receivable is shown side by side, never netted. */
export function PartyLedgerSection({
  company,
  party,
  ledger,
}: {
  company: CompanySummary;
  party: Party;
  ledger: PartyLedger;
}) {
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const canEdit = can(company.role, 'accounting', 'edit');
  const [projectFilter, setProjectFilter] = useState<string>('');
  const [sortBy, setSortBy] = useState<PartyLedgerSort>('date_asc');
  const [deletingEntry, setDeletingEntry] = useState<Row | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleConfirmDelete() {
    if (!deletingEntry) return;
    setDeletingBusy(true);
    setDeleteError(null);
    try {
      await deleteVoucher(company.id, deletingEntry.voucherId);
      setDeletingEntry(null);
      await revalidator.revalidate();
    } catch (err) {
      setDeleteError(
        err instanceof ApiError
          ? err.message
          : 'Could not delete this entry. Check your connection and try again.',
      );
      setDeletingBusy(false);
    }
  }

  const projectOptions = useMemo(
    () => partyLedgerProjectNames(ledger.entries),
    [ledger.entries],
  );
  const hasUnassigned = useMemo(
    () => partyLedgerHasUnassignedProject(ledger.entries),
    [ledger.entries],
  );
  const activeProjectFilter =
    projectFilter === '' ||
    (projectFilter === PARTY_LEDGER_UNASSIGNED_PROJECT && hasUnassigned) ||
    projectOptions.includes(projectFilter)
      ? projectFilter
      : '';

  const viewLedger = useMemo(
    () =>
      filterAndSortPartyLedger(ledger, {
        projectName: activeProjectFilter || null,
        sort: sortBy,
      }),
    [ledger, activeProjectFilter, sortBy],
  );
  const totals = partyLedgerTotals(viewLedger);
  const rows: Row[] = viewLedger.entries.map((entry) => ({
    ...entry,
    id: `${entry.voucherId}-${entry.lineNo}`,
  }));
  const isFilteredOrSorted = activeProjectFilter !== '' || sortBy !== 'date_asc';

  return (
    <Paper variant="outlined" component="section" aria-labelledby="party-ledger-title">
      <Box sx={{ p: 3 }}>
        <Stack spacing={2}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Typography id="party-ledger-title" variant="h6" component="h2">
              Party ledger
            </Typography>
            <PartyLedgerPrintDialog
              company={company}
              party={party}
              ledger={viewLedger}
              projectName={activeProjectFilter || null}
              sort={sortBy}
            />
          </Stack>
          <UnsyncedReportBanner companyId={company.id} />
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ alignItems: { sm: 'center' } }}
          >
            <TextField
              select
              size="small"
              label="Project"
              value={activeProjectFilter}
              onChange={(event) => setProjectFilter(event.target.value)}
              sx={{ minWidth: { xs: 0, sm: 220 } }}
            >
              <MenuItem value="">All projects</MenuItem>
              {projectOptions.map((name) => (
                <MenuItem key={name} value={name}>
                  {name}
                </MenuItem>
              ))}
              {hasUnassigned && (
                <MenuItem value={PARTY_LEDGER_UNASSIGNED_PROJECT}>No project</MenuItem>
              )}
            </TextField>
            <TextField
              select
              size="small"
              label="Sort by"
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value as PartyLedgerSort)}
              sx={{ minWidth: { xs: 0, sm: 210 } }}
            >
              <MenuItem value="date_asc">Date (oldest first)</MenuItem>
              <MenuItem value="date_desc">Date (newest first)</MenuItem>
              <MenuItem value="project_asc">Project (A–Z)</MenuItem>
              <MenuItem value="project_desc">Project (Z–A)</MenuItem>
            </TextField>
            {isFilteredOrSorted && (
              <Button
                size="small"
                onClick={() => {
                  setProjectFilter('');
                  setSortBy('date_asc');
                }}
              >
                Reset
              </Button>
            )}
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
            <Balance
              label="Total debit"
              value={totals.totalDebitPaise}
              hint={`${totals.entryCount} ${totals.entryCount === 1 ? 'entry' : 'entries'} posted`}
            />
            <Balance
              label="Total credit"
              value={totals.totalCreditPaise}
              hint={`${totals.entryCount} ${totals.entryCount === 1 ? 'entry' : 'entries'} posted`}
            />
            <Balance
              label="Payable to party"
              value={viewLedger.payablePaise}
              hint="Bills and dues not yet paid"
            />
            <Balance
              label="Receivable from party"
              value={viewLedger.receivablePaise}
              hint="Invoices, advances and recoveries due from the party"
            />
          </Stack>
        </Stack>
      </Box>
      <DataGrid
        aria-label="Party transactions"
        rows={rows}
        columns={[
          ...columns,
          ...(canEdit
            ? [
                {
                  field: 'actions',
                  headerName: 'Actions',
                  width: 96,
                  sortable: false,
                  filterable: false,
                  renderCell: ({ row }: { row: Row }) =>
                    row.voucherType === 'journal' || row.voucherType === 'adjustment' ? (
                      <Stack
                        direction="row"
                        spacing={0.5}
                        sx={{ alignItems: 'center', height: '100%' }}
                      >
                        <Tooltip title="Edit journal entry">
                          <IconButton
                            size="small"
                            aria-label={`Edit entry ${row.narration}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              navigate(`/c/${company.id}/vouchers/${row.voucherId}/edit`);
                            }}
                          >
                            <EditIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Delete journal entry">
                          <IconButton
                            size="small"
                            color="error"
                            aria-label={`Delete entry ${row.narration}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              setDeleteError(null);
                              setDeletingEntry(row);
                            }}
                          >
                            <DeleteOutlineIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Stack>
                    ) : null,
                } satisfies GridColDef<Row>,
              ]
            : []),
        ]}
        autoHeight
        disableRowSelectionOnClick
        hideFooter={rows.length <= 25}
        onRowClick={({ row }) => navigate(`/c/${company.id}/vouchers/${row.voucherId}`)}
        localeText={{
          noRowsLabel: activeProjectFilter
            ? 'No posted entries match this project filter.'
            : 'No posted entries with this party yet.',
        }}
        sx={{ border: 0, borderTop: 1, borderColor: 'divider', borderRadius: 0 }}
      />
      <Dialog
        open={Boolean(deletingEntry)}
        onClose={() => !deletingBusy && setDeletingEntry(null)}
        aria-labelledby="delete-party-ledger-entry-title"
      >
        <DialogTitle id="delete-party-ledger-entry-title">Delete journal entry?</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            {deleteError && <Alert severity="error">{deleteError}</Alert>}
            <DialogContentText>
              Delete the posted journal entry dated{' '}
              {deletingEntry ? formatIsoDate(deletingEntry.voucherDate) : ''} (
              {deletingEntry?.narration})? This removes it completely from the party ledger and
              reports. Entries created by bills, invoices, receipts, or payments must be cancelled
              from those documents.
            </DialogContentText>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeletingEntry(null)} disabled={deletingBusy}>
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            disabled={deletingBusy}
            onClick={() => void handleConfirmDelete()}
          >
            {deletingBusy ? 'Deleting…' : 'Delete entry'}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
