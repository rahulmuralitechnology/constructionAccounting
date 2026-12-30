import { useMemo } from 'react';
import { useLoaderData, useNavigate, useRevalidator, useSearchParams } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  BILL_STATUS_LABELS,
  billOutstanding,
  can,
  formatIsoDate,
  formatPaise,
  type BillStatus,
  type BillSummary,
  type CompanySummary,
  type GeneratedRecurringBill,
  type RecurringBillReminder,
} from '@ledgerworks/domain';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { EmptyStateCard } from '../../components/EmptyStateCard';
import { SpendingChooserStrip } from '../../components/SpendingChooserStrip';
import { DocumentStatusChip } from '../../components/StatusChip';
import { CompanyHeader } from '../company/CompanyHeader';
import {
  generatedNotice,
  RecurringRemindersPanel,
} from '../recurring-bills/RecurringRemindersPanel';

export interface BillsData {
  company: CompanySummary;
  bills: BillSummary[];
  reminders: RecurringBillReminder[];
  /** Draft bills generated from recurring bills when the page was opened. */
  generated: GeneratedRecurringBill[];
}

const money = (value: number) => formatPaise(value);

const SOURCE_LABELS: Record<'labour' | 'material' | 'equipment', string> = {
  labour: 'Auto: Labour',
  material: 'Auto: Materials',
  equipment: 'Auto: Equipment',
};

export function BillsPage() {
  const { company, bills, reminders, generated } = useLoaderData() as BillsData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [searchParams, setSearchParams] = useSearchParams();
  const created = generatedNotice(generated);

  const draftsOnly = searchParams.get('status') === 'draft';
  const draftCount = useMemo(() => bills.filter((bill) => bill.status === 'draft').length, [bills]);
  const visibleBills = useMemo(
    () => (draftsOnly ? bills.filter((bill) => bill.status === 'draft') : bills),
    [bills, draftsOnly],
  );

  const columns: GridColDef<BillSummary>[] = useMemo(
    () => [
      {
        field: 'invoiceDate',
        headerName: 'Invoice date',
        width: 130,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      { field: 'supplierInvoiceNumber', headerName: 'Invoice no.', width: 150 },
      { field: 'partyName', headerName: 'Supplier', flex: 1, minWidth: 200 },
      {
        field: 'sourceKind',
        headerName: 'Source',
        width: 145,
        sortable: false,
        renderCell: ({ row }) => {
          if (!row.sourceKind) {
            return (
              <Typography variant="body2" color="text.secondary">
                Manual
              </Typography>
            );
          }
          return (
            <Chip
              size="small"
              color="info"
              variant="outlined"
              label={SOURCE_LABELS[row.sourceKind]}
              onClick={(event) => {
                event.stopPropagation();
                if (row.sourceProjectId) {
                  navigate(`/c/${company.id}/projects/${row.sourceProjectId}?tab=operations`);
                }
              }}
            />
          );
        },
      },
      {
        field: 'dueDate',
        headerName: 'Due date',
        width: 130,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      { field: 'totalPaise', headerName: 'Total', width: 150, type: 'number', valueFormatter: money },
      {
        field: 'outstandingPaise',
        headerName: 'Outstanding',
        width: 150,
        type: 'number',
        valueGetter: (_, row) => (row.status === 'posted' ? billOutstanding(row) : null),
        valueFormatter: (value: number | null) => (value === null ? '' : money(value)),
      },
      {
        field: 'status',
        headerName: 'Status',
        width: 120,
        renderCell: ({ value }) => (
          <DocumentStatusChip
            status={value as BillStatus}
            label={BILL_STATUS_LABELS[value as BillStatus]}
          />
        ),
      },
    ],
    [company.id, navigate],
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
          title="Purchase Bills"
          subtitle="Supplier and subcontractor bills to confirm, post, and pay"
          actions={
            can(company.role, 'accounting', 'create') && (
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                disabled={isOfflineReadOnly}
                onClick={() => navigate(`/c/${company.id}/bills/new`)}
              >
                New purchase bill
              </Button>
            )
          }
        />
        <SpendingChooserStrip companyId={company.id} current="bills" />
        {(draftCount > 0 || draftsOnly) && (
          <Alert
            severity="warning"
            role="status"
            variant="outlined"
            action={
              <Button size="small" color="inherit" onClick={toggleDraftsOnly}>
                {draftsOnly ? 'Show all bills' : `Show drafts only (${draftCount})`}
              </Button>
            }
          >
            {draftsOnly
              ? `Showing ${visibleBills.length} unposted draft bill${visibleBills.length === 1 ? '' : 's'}. Drafts are excluded from payables and reports until posted.`
              : `${draftCount} unposted draft bill${draftCount === 1 ? '' : 's'} not yet included in payables or reports.`}
          </Alert>
        )}
        {created && (
          <Alert severity="success" aria-label="Recurring bills generated">
            {created}
          </Alert>
        )}
        <RecurringRemindersPanel
          companyId={company.id}
          reminders={reminders}
          canCreate={!isOfflineReadOnly && can(company.role, 'accounting', 'create')}
          canEdit={!isOfflineReadOnly && can(company.role, 'accounting', 'edit')}
          onChanged={async () => {
            await revalidator.revalidate();
          }}
        />
        <Paper variant="outlined">
          <DataGrid
            aria-label="Bills"
            rows={visibleBills}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={visibleBills.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/bills/${row.id}`)}
            slots={{
              noRowsOverlay: () => (
                <EmptyStateCard
                  title="No bills yet."
                  description="Record bills you receive from material suppliers or subcontractors so you can track amounts and what is unpaid."
                  example="e.g. a cement, steel, or subcontractor bill"
                  actionLabel={
                    can(company.role, 'accounting', 'create')
                      ? 'Add your first purchase bill'
                      : undefined
                  }
                  actionDisabled={isOfflineReadOnly}
                  onAction={() => navigate(`/c/${company.id}/bills/new`)}
                  helpTo={`/help?companyId=${company.id}&guide=accountant-payables-tax`}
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
