import { createContext, forwardRef, useContext, useMemo, useState } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useNavigate,
  useRevalidator,
  useSearchParams,
} from 'react-router';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import {
  DataGrid,
  GridRowCheckbox,
  useGridApiRef,
  type GridColDef,
  type GridRowSelectionModel,
  type GridSlotProps,
} from '@mui/x-data-grid';
import {
  BILLABLE_COST_SOURCE_LABELS,
  BILLABLE_COST_SOURCE_TYPES,
  BILLABLE_STATUS_LABELS,
  can,
  computeCostPlusBreakdown,
  formatBillingMarkupRate,
  formatIsoDate,
  formatPaise,
  isBillableCostEligibleForBilling,
  isBillableCostSourceType,
  isBillableCostView,
  partyLabel,
  summarizeExactCostSelection,
  type BillableCostItem,
  type BillableCostsResponse,
  type BillableCostSourceType,
  type BillableCostView,
  type CompanySummary,
  type Ledger,
  type Party,
  type Project,
} from '@ledgerworks/domain';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { CompanyHeader } from '../company/CompanyHeader';
import { BillableStatusChip, ClassifyBillableDialog } from './BillableStatusChip';
import { ExactCostBillingDialog } from './ExactCostBillingDialog';

export interface BillableCostsData {
  company: CompanySummary;
  data: BillableCostsResponse;
  clients: Party[];
  projects: Project[];
  incomeLedgers: Ledger[];
  companyStateCode: string;
}

const BillableItemsContext = createContext<ReadonlyMap<string, BillableCostItem>>(new Map());

const BillableRowCheckbox = forwardRef<HTMLButtonElement, GridSlotProps['rowCheckbox']>(
  function BillableRowCheckbox({ slotProps, ...props }, ref) {
    const itemsById = useContext(BillableItemsContext);
    const item = itemsById.get(String(props.rowId));
    const label = item
      ? props.disabled
        ? `${item.documentNumber} unavailable for billing`
        : `Select ${item.documentNumber}`
      : slotProps?.htmlInput?.['aria-label'];
    return (
      <GridRowCheckbox
        ref={ref}
        {...props}
        slotProps={{
          ...slotProps,
          htmlInput: {
            ...slotProps?.htmlInput,
            ...(label ? { 'aria-label': label } : {}),
          },
        }}
      />
    );
  },
);

function SummaryCard({
  label,
  value,
  caption,
  highlight = false,
}: {
  label: string;
  value: string;
  caption: string;
  highlight?: boolean;
}) {
  return (
    <Paper variant="outlined" sx={{ p: 2.5, height: '100%' }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography
        variant="h5"
        component="p"
        aria-label={label}
        sx={{
          mt: 0.5,
          fontWeight: highlight ? 700 : 600,
          color: highlight ? 'primary.main' : 'text.primary',
        }}
      >
        {value}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {caption}
      </Typography>
    </Paper>
  );
}

export function BillableCostsPage() {
  const { company, data, clients, projects, incomeLedgers, companyStateCode } =
    useLoaderData() as BillableCostsData;
  const { syncStatus, isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [searchParams, setSearchParams] = useSearchParams();

  const viewParam = searchParams.get('view');
  const activeView: BillableCostView = isBillableCostView(viewParam) ? viewParam : data.view;
  const clientFilterId = searchParams.get('clientId') ?? '';
  const projectFilterId = searchParams.get('projectId') ?? '';
  const sourceParam = searchParams.get('sourceType');
  const sourceFilter: 'all' | BillableCostSourceType = isBillableCostSourceType(sourceParam)
    ? sourceParam
    : 'all';

  const [classifyingState, setClassifyingState] = useState<{
    companyId: string;
    item: BillableCostItem;
  } | null>(null);
  const classifyingItem =
    classifyingState && classifyingState.companyId === company.id ? classifyingState.item : null;
  const [selectedState, setSelectedState] = useState<{
    companyId: string;
    keys: string[];
  }>({ companyId: company.id, keys: [] });
  const [billingDialogOpen, setBillingDialogOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const canClassify = can(company.role, 'accounting', 'edit') && !isOfflineReadOnly;
  const canBill =
    can(company.role, 'accounting', 'create') && !isOfflineReadOnly && !syncStatus?.offline;

  const selectedClient = clients.find((c) => c.id === clientFilterId) ?? null;
  const selectedProject = projects.find((p) => p.id === projectFilterId) ?? null;

  const selectedKeys = useMemo(
    () => (selectedState.companyId === company.id ? selectedState.keys : []),
    [selectedState.companyId, selectedState.keys, company.id],
  );
  const eligibleItems = useMemo(
    () => data.items.filter(isBillableCostEligibleForBilling),
    [data.items],
  );
  const selectedItems = useMemo(() => {
    const selectedSet = new Set(selectedKeys);
    return eligibleItems.filter((item) => selectedSet.has(item.id));
  }, [eligibleItems, selectedKeys]);
  const selectionSummary = summarizeExactCostSelection(selectedItems);
  const selectionProject = selectionSummary.singleProjectId
    ? (projects.find((p) => p.id === selectionSummary.singleProjectId) ?? null)
    : null;
  const hasProjectMarkup = Boolean(
    selectionProject &&
    (selectionProject.billingMarkupType === 'percent' ||
      selectionProject.billingMarkupType === 'fixed'),
  );
  const projectMarkupBreakdown =
    selectedItems.length > 0 && hasProjectMarkup && selectionProject
      ? computeCostPlusBreakdown(selectionSummary.subtotalPaise, selectionProject)
      : null;
  const itemsById = useMemo(() => new Map(data.items.map((item) => [item.id, item])), [data.items]);
  const canSelect = canBill && activeView !== 'pending_review' && activeView !== 'billed';
  const apiRef = useGridApiRef();

  function setSelectedIds(keys: string[]) {
    setSelectedState({ companyId: company.id, keys });
  }

  function clearSelection() {
    setSelectedIds([]);
    apiRef.current?.setRowSelectionModel({ type: 'include', ids: new Set() });
  }

  function handleSelectionModelChange(model: GridRowSelectionModel) {
    const eligibleIds = new Set(eligibleItems.map((item) => item.id));
    if (model.type === 'include') {
      setSelectedIds([...model.ids].map(String).filter((id) => eligibleIds.has(id)));
      return;
    }
    setSelectedIds(eligibleItems.map((item) => item.id).filter((id) => !model.ids.has(id)));
  }

  function updateFilters(patch: {
    view?: BillableCostView;
    clientId?: string | null;
    projectId?: string | null;
    sourceType?: 'all' | BillableCostSourceType;
  }) {
    const next = new URLSearchParams(searchParams);
    if (patch.view !== undefined) {
      if (patch.view === 'billable') next.delete('view');
      else next.set('view', patch.view);
    }
    if (patch.clientId !== undefined) {
      if (patch.clientId) next.set('clientId', patch.clientId);
      else next.delete('clientId');
    }
    if (patch.projectId !== undefined) {
      if (patch.projectId) next.set('projectId', patch.projectId);
      else next.delete('projectId');
    }
    if (patch.sourceType !== undefined) {
      if (patch.sourceType && patch.sourceType !== 'all') next.set('sourceType', patch.sourceType);
      else next.delete('sourceType');
    }
    clearSelection();
    setSearchParams(next, { replace: true });
  }

  function openCostRecord(item: BillableCostItem) {
    if (item.sourceType === 'expense') {
      navigate(`/c/${company.id}/expenses/${item.sourceId}`);
      return;
    }
    if (item.sourceType === 'claim') {
      navigate(`/c/${company.id}/claims/${item.sourceId}`);
      return;
    }
    if (item.sourceType === 'supplier_payment') {
      navigate(`/c/${company.id}/payments/${item.sourceId}`);
      return;
    }
    if (item.sourceType === 'bill_line' && item.billId) {
      navigate(`/c/${company.id}/bills/${item.billId}`);
      return;
    }
    if (
      (item.sourceType === 'material_issue' || item.sourceType === 'equipment_hire') &&
      item.projectId
    ) {
      navigate(`/c/${company.id}/projects/${item.projectId}`);
      return;
    }
    if (item.fundId) {
      navigate(`/c/${company.id}/petty-cash/${item.fundId}`);
    }
  }

  const columns: GridColDef<BillableCostItem>[] = useMemo(
    () => [
      { field: 'documentNumber', headerName: 'Number', width: 125 },
      {
        field: 'costDate',
        headerName: 'Date',
        width: 115,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      {
        field: 'sourceType',
        headerName: 'Source',
        width: 145,
        valueGetter: (_value, row) => BILLABLE_COST_SOURCE_LABELS[row.sourceType],
      },
      { field: 'description', headerName: 'Description', flex: 1, minWidth: 200 },
      {
        field: 'clientName',
        headerName: 'Client',
        width: 170,
        valueGetter: (_value, row) => row.clientName ?? '—',
      },
      {
        field: 'projectName',
        headerName: 'Project',
        width: 165,
        valueGetter: (_value, row) => row.projectName ?? '—',
      },
      {
        field: 'statusLabel',
        headerName: 'Status',
        width: 175,
        renderCell: ({ row }) =>
          row.billedInvoiceId && row.billedInvoiceNumber ? (
            <Chip
              component={RouterLink}
              to={`/c/${company.id}/invoices/${row.billedInvoiceId}`}
              clickable
              onClick={(event) => event.stopPropagation()}
              size="small"
              color="info"
              variant="outlined"
              label={`Billed (${row.billedInvoiceNumber})`}
            />
          ) : (
            <Chip
              size="small"
              color={row.readyToBill ? 'success' : 'default'}
              variant={row.readyToBill ? 'filled' : 'outlined'}
              label={row.statusLabel}
            />
          ),
      },
      {
        field: 'billableStatus',
        headerName: 'Billability',
        width: 140,
        renderCell: ({ row }) => <BillableStatusChip status={row.billableStatus} />,
      },
      {
        field: 'amountPaise',
        headerName: 'Recoverable amount',
        width: 165,
        type: 'number',
        valueFormatter: (value: number) => formatPaise(value),
      },
      ...(canClassify
        ? ([
            {
              field: 'actions',
              headerName: 'Actions',
              width: 120,
              sortable: false,
              filterable: false,
              renderCell: ({ row }) =>
                row.billedInvoiceId ? (
                  <Chip
                    size="small"
                    icon={<LockOutlinedIcon />}
                    variant="outlined"
                    label="Locked"
                  />
                ) : (
                  <Button
                    size="small"
                    variant="outlined"
                    aria-label={`Classify ${row.documentNumber}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      setClassifyingState({ companyId: company.id, item: row });
                    }}
                  >
                    Classify
                  </Button>
                ),
            },
          ] satisfies GridColDef<BillableCostItem>[])
        : []),
    ],
    [company.id, canClassify],
  );

  const { summary } = data;
  const gridLabel =
    activeView === 'ready_to_bill'
      ? 'Ready to bill costs'
      : activeView === 'pending_review'
        ? 'Pending review costs'
        : activeView === 'billed'
          ? 'Billed costs'
          : 'Billable cost list';

  const emptyMessage =
    activeView === 'ready_to_bill'
      ? 'No unbilled billable costs available for the selected filters.'
      : activeView === 'pending_review'
        ? 'No expenses or claims pending billability review.'
        : activeView === 'billed'
          ? 'No billed costs recorded for the selected filters.'
          : 'No billable costs recorded for the selected filters.';

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Costs to Bill Client"
          subtitle="Project costs that can be charged back to the client"
        />

        {syncStatus?.offline ? (
          <Alert severity="info">Reconnect online to bill costs into a client invoice.</Alert>
        ) : null}

        <Grid container spacing={2}>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <SummaryCard
              label="Total billable costs"
              value={formatPaise(summary.totalBillablePaise)}
              caption={`${summary.billableCount} ${summary.billableCount === 1 ? 'billable item' : 'billable items'} (non-billable excluded)`}
              highlight
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <SummaryCard
              label="Ready to bill"
              value={formatPaise(summary.readyToBillPaise)}
              caption={`${summary.readyToBillCount} ready to bill`}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <SummaryCard
              label="Pending review"
              value={formatPaise(summary.pendingReviewPaise)}
              caption={`${summary.pendingReviewCount} awaiting classification`}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <SummaryCard
              label="Billed"
              value={formatPaise(summary.billedPaise)}
              caption={`${summary.billedCount} invoiced & locked`}
            />
          </Grid>
        </Grid>

        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
          <Autocomplete
            size="small"
            options={clients}
            value={selectedClient}
            onChange={(_event, next) => updateFilters({ clientId: next?.id ?? null })}
            getOptionLabel={(option) => partyLabel(option)}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            sx={{ minWidth: { xs: 0, sm: 240 } }}
            renderInput={(params) => <TextField {...params} label="Filter by client" />}
          />

          <Autocomplete
            size="small"
            options={projects}
            value={selectedProject}
            onChange={(_event, next) => updateFilters({ projectId: next?.id ?? null })}
            getOptionLabel={(option) => option.name}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            sx={{ minWidth: { xs: 0, sm: 240 } }}
            renderInput={(params) => <TextField {...params} label="Filter by project" />}
          />

          <TextField
            select
            size="small"
            label="Filter by source"
            value={sourceFilter}
            onChange={(event) =>
              updateFilters({
                sourceType: event.target.value as 'all' | BillableCostSourceType,
              })
            }
            sx={{ minWidth: { xs: 0, sm: 200 } }}
          >
            <MenuItem value="all">All sources</MenuItem>
            {BILLABLE_COST_SOURCE_TYPES.map((source) => (
              <MenuItem key={source} value={source}>
                {BILLABLE_COST_SOURCE_LABELS[source]}
              </MenuItem>
            ))}
          </TextField>
        </Stack>

        <Paper variant="outlined">
          <Box sx={{ borderBottom: 1, borderColor: 'divider', px: 2 }}>
            <Tabs
              value={activeView}
              onChange={(_event, next: BillableCostView) => updateFilters({ view: next })}
              aria-label="Billable cost views"
              variant="scrollable"
              scrollButtons="auto"
              allowScrollButtonsMobile
            >
              <Tab value="billable" label={`Billable cost list (${summary.billableCount})`} />
              <Tab value="ready_to_bill" label={`Ready to bill (${summary.readyToBillCount})`} />
              <Tab
                value="pending_review"
                label={`Pending review (${summary.pendingReviewCount})`}
              />
              <Tab value="billed" label={`Billed (${summary.billedCount})`} />
            </Tabs>
          </Box>

          {canBill && (activeView === 'billable' || activeView === 'ready_to_bill') ? (
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              sx={{
                px: 2,
                py: 1.5,
                borderBottom: 1,
                borderColor: 'divider',
                alignItems: { sm: 'center' },
                justifyContent: 'space-between',
                bgcolor: 'background.default',
              }}
            >
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <ReceiptLongOutlinedIcon color="action" fontSize="small" />
                {selectedItems.length === 0 ? (
                  <Typography variant="body2" color="text.secondary">
                    Select billable costs to create an exact-cost or cost-plus client invoice.
                  </Typography>
                ) : projectMarkupBreakdown && projectMarkupBreakdown.markupPaise > 0 ? (
                  <>
                    <Typography variant="body2">
                      {selectedItems.length} {selectedItems.length === 1 ? 'cost' : 'costs'}{' '}
                      selected
                      {' · '}
                      Cost{' '}
                      <Typography
                        component="span"
                        variant="body2"
                        fontWeight={600}
                        aria-label="Selected recoverable cost"
                      >
                        {formatPaise(projectMarkupBreakdown.costSubtotalPaise)}
                      </Typography>
                      {' + '}
                      Markup (
                      {projectMarkupBreakdown.markupType === 'percent'
                        ? formatBillingMarkupRate(projectMarkupBreakdown.markupRateBp)
                        : 'Fixed'}
                      ){' '}
                      <Typography
                        component="span"
                        variant="body2"
                        fontWeight={600}
                        aria-label="Selected markup"
                      >
                        {formatPaise(projectMarkupBreakdown.markupPaise)}
                      </Typography>
                      {' = '}
                      Subtotal{' '}
                      <Typography
                        component="span"
                        variant="body2"
                        fontWeight={700}
                        aria-label="Selected billing total"
                      >
                        {formatPaise(projectMarkupBreakdown.preTaxSubtotalPaise)}
                      </Typography>
                    </Typography>
                    {selectionSummary.validationError ? (
                      <Typography variant="caption" color="warning.main">
                        {selectionSummary.validationError}
                      </Typography>
                    ) : null}
                  </>
                ) : (
                  <>
                    <Typography variant="body2">
                      {selectedItems.length} {selectedItems.length === 1 ? 'cost' : 'costs'}{' '}
                      selected
                      {' · '}
                      <Typography
                        component="span"
                        variant="body2"
                        fontWeight={700}
                        aria-label="Selected billing total"
                      >
                        {formatPaise(selectionSummary.subtotalPaise)}
                      </Typography>
                    </Typography>
                    {selectionSummary.validationError ? (
                      <Typography variant="caption" color="warning.main">
                        {selectionSummary.validationError}
                      </Typography>
                    ) : null}
                  </>
                )}
              </Stack>

              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                {selectedItems.length > 0 ? (
                  <Button size="small" onClick={clearSelection}>
                    Clear selection
                  </Button>
                ) : null}
                <Button
                  size="small"
                  variant="contained"
                  disabled={!selectionSummary.canBill}
                  onClick={() => setBillingDialogOpen(true)}
                >
                  {projectMarkupBreakdown && projectMarkupBreakdown.markupPaise > 0
                    ? 'Bill cost-plus'
                    : 'Bill at exact cost'}
                </Button>
              </Stack>
            </Stack>
          ) : null}

          <BillableItemsContext.Provider value={itemsById}>
            <DataGrid
              key={company.id}
              apiRef={apiRef}
              aria-label={gridLabel}
              rows={data.items}
              columns={columns}
              autoHeight
              disableVirtualization
              disableRowSelectionOnClick
              checkboxSelection={canSelect}
              isRowSelectable={(params) => isBillableCostEligibleForBilling(params.row)}
              onRowSelectionModelChange={handleSelectionModelChange}
              slots={{ rowCheckbox: BillableRowCheckbox }}
              hideFooter={data.items.length <= 25}
              onRowClick={({ row }) => openCostRecord(row)}
              localeText={{
                noRowsLabel: emptyMessage,
              }}
              sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
            />
          </BillableItemsContext.Provider>
        </Paper>
      </Stack>

      {classifyingItem && (
        <ClassifyBillableDialog
          companyId={company.id}
          item={classifyingItem}
          clients={clients}
          projects={projects}
          onClose={() => setClassifyingState(null)}
          onClassified={async (updated) => {
            setClassifyingState(null);
            await revalidator.revalidate();
            setNotice(
              `Classified ${updated.documentNumber} as ${BILLABLE_STATUS_LABELS[updated.billableStatus]}.`,
            );
          }}
        />
      )}

      <ExactCostBillingDialog
        open={billingDialogOpen}
        companyId={company.id}
        companyStateCode={companyStateCode}
        selectedItems={selectedItems}
        clients={clients}
        projects={projects}
        incomeLedgers={incomeLedgers}
        onClose={() => setBillingDialogOpen(false)}
        onCreated={async (invoice) => {
          setBillingDialogOpen(false);
          clearSelection();
          navigate(`/c/${company.id}/invoices/${invoice.id}`);
        }}
      />

      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}
