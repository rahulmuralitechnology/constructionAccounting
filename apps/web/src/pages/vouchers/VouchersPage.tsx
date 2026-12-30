import { useMemo } from 'react';
import { useLoaderData, useNavigate, useSearchParams } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  can,
  formatIsoDate,
  formatPaise,
  voucherTypeLabel,
  VOUCHER_STATUS_LABELS,
  type CompanySummary,
  type VoucherStatus,
  type VoucherSummary,
  type VoucherType,
} from '@ledgerworks/domain';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { EmptyStateCard } from '../../components/EmptyStateCard';
import { DocumentStatusChip } from '../../components/StatusChip';
import { CompanyHeader } from '../company/CompanyHeader';

export interface VouchersData {
  company: CompanySummary;
  vouchers: VoucherSummary[];
}

const columns: GridColDef<VoucherSummary>[] = [
  {
    field: 'voucherDate',
    headerName: 'Date',
    minWidth: 120,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  {
    field: 'number',
    headerName: 'Number',
    flex: 1,
    minWidth: 150,
    valueGetter: (value: string | null, row) =>
      value ?? (row.status === 'draft' ? 'Draft' : VOUCHER_STATUS_LABELS[row.status]),
  },
  {
    field: 'type',
    headerName: 'Type',
    minWidth: 110,
    valueFormatter: (value: VoucherType) => voucherTypeLabel(value),
  },
  { field: 'narration', headerName: 'Narration', flex: 2, minWidth: 200 },
  {
    field: 'totalPaise',
    headerName: 'Amount',
    type: 'number',
    minWidth: 150,
    align: 'right',
    headerAlign: 'right',
    valueFormatter: (value: number) => formatPaise(value),
  },
  {
    field: 'status',
    headerName: 'Status',
    minWidth: 130,
    renderCell: ({ value }) => {
      const status = value as VoucherStatus;
      return <DocumentStatusChip status={status} label={VOUCHER_STATUS_LABELS[status]} />;
    },
  },
];

export function VouchersPage() {
  const { company, vouchers } = useLoaderData() as VouchersData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const draftsOnly = searchParams.get('status') === 'draft';
  const draftCount = useMemo(
    () => vouchers.filter((voucher) => voucher.status === 'draft').length,
    [vouchers],
  );
  const visibleVouchers = useMemo(
    () => (draftsOnly ? vouchers.filter((voucher) => voucher.status === 'draft') : vouchers),
    [vouchers, draftsOnly],
  );

  function toggleDraftsOnly() {
    const next = new URLSearchParams(searchParams);
    if (draftsOnly) next.delete('status');
    else next.set('status', 'draft');
    setSearchParams(next, { replace: true });
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Money In / Out & Journals"
          subtitle="Receipts, payments, transfers, and accounting journal entries"
          actions={
            can(company.role, 'accounting', 'create') && (
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                disabled={isOfflineReadOnly}
                onClick={() => navigate(`/c/${company.id}/vouchers/new`)}
              >
                New voucher
              </Button>
            )
          }
        />
        {(draftCount > 0 || draftsOnly) && (
          <Alert
            severity="warning"
            role="status"
            variant="outlined"
            action={
              <Button size="small" color="inherit" onClick={toggleDraftsOnly}>
                {draftsOnly ? 'Show all vouchers' : `Show drafts only (${draftCount})`}
              </Button>
            }
          >
            {draftsOnly
              ? `Showing ${visibleVouchers.length} unposted draft voucher${visibleVouchers.length === 1 ? '' : 's'}. Drafts are excluded from General Ledger and Cash Position until posted.`
              : `${draftCount} unposted draft voucher${draftCount === 1 ? '' : 's'} not yet included in General Ledger or Cash Position.`}
          </Alert>
        )}
        <Paper variant="outlined">
          <DataGrid
            aria-label="Vouchers"
            rows={visibleVouchers}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={visibleVouchers.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/vouchers/${row.id}`)}
            slots={{
              noRowsOverlay: () => (
                <EmptyStateCard
                  title="No vouchers in this company yet."
                  description="Use guided Money In / Out for direct bank or cash entries, or full Journals for accounting adjustments."
                  example="e.g. a direct bank payment, receipt, transfer, or CA adjustment journal"
                  actionLabel={
                    can(company.role, 'accounting', 'create')
                      ? 'Record your first entry'
                      : undefined
                  }
                  actionDisabled={isOfflineReadOnly}
                  onAction={() => navigate(`/c/${company.id}/vouchers/new`)}
                  helpTo={`/help?companyId=${company.id}&guide=accountant-vouchers-ledgers`}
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
