import { useMemo, useState, type FormEvent } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useNavigate,
  useRevalidator,
  useSearchParams,
} from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import AddIcon from '@mui/icons-material/Add';
import {
  DataGrid,
  useGridApiRef,
  type GridColDef,
  type GridRowSelectionModel,
} from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  INVOICE_STATUS_LABELS,
  PAYMENT_MODES,
  can,
  formatIsoDate,
  formatPaise,
  invoiceOutstanding,
  invoiceRetentionHeld,
  paymentReferenceLabel,
  todayInIndia,
  type BankAccount,
  type CompanySummary,
  type InvoiceStatus,
  type InvoiceSummary,
  type Ledger,
  type LedgerGroup,
  type PaymentMode,
} from '@ledgerworks/domain';
import { ApiError, createReceipt, ensureDefaultLedgers, listOpenInvoices } from '../../api';
import {
  cashOrBankHelperText,
  cashOrBankOptionsForMode,
  NO_CASH_BANK_LEDGER_TEXT,
  resolveCashOrBankLedger,
} from '../../components/defaultLedgers';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { EmptyStateCard } from '../../components/EmptyStateCard';
import { DocumentStatusChip } from '../../components/StatusChip';
import { CompanyHeader } from '../company/CompanyHeader';

export interface InvoicesData {
  company: CompanySummary;
  invoices: InvoiceSummary[];
  assetLedgers?: Ledger[];
  ledgerGroups?: LedgerGroup[];
  bankAccounts?: BankAccount[];
}

const money = (value: number) => formatPaise(value);

const columns: GridColDef<InvoiceSummary>[] = [
  { field: 'invoiceNumber', headerName: 'Invoice no.', width: 130 },
  {
    field: 'invoiceDate',
    headerName: 'Invoice date',
    width: 130,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  { field: 'partyName', headerName: 'Client', flex: 1, minWidth: 200 },
  { field: 'projectName', headerName: 'Project', width: 180 },
  {
    field: 'dueDate',
    headerName: 'Due date',
    width: 130,
    valueFormatter: (value: string) => formatIsoDate(value),
  },
  // Tax columns hidden — tax features disabled
  // {
  //   field: 'subtotalPaise',
  //   headerName: 'Amount',
  //   width: 140,
  //   type: 'number',
  //   valueFormatter: money,
  // },
  // { field: 'taxPaise', headerName: 'GST', width: 130, type: 'number', valueFormatter: money },
  { field: 'totalPaise', headerName: 'Total', width: 150, type: 'number', valueFormatter: money },
  {
    field: 'outstandingPaise',
    headerName: 'Receivable',
    width: 150,
    type: 'number',
    valueGetter: (_, row) => (row.status === 'posted' ? invoiceOutstanding(row) : null),
    valueFormatter: (value: number | null) => (value === null ? '' : money(value)),
  },
  {
    field: 'status',
    headerName: 'Status',
    width: 120,
    renderCell: ({ value }) => (
      <DocumentStatusChip
        status={value as InvoiceStatus}
        label={INVOICE_STATUS_LABELS[value as InvoiceStatus]}
      />
    ),
  },
  // {
  //   field: 'interState',
  //   headerName: 'GST type',
  //   width: 115,
  //   valueGetter: (_value, row) => (row.interState ? 'IGST' : 'CGST/SGST'),
  // },
];

export function InvoicesPage() {
  const {
    company,
    invoices,
    assetLedgers = [],
    ledgerGroups = [],
    bankAccounts = [],
  } = useLoaderData() as InvoicesData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [searchParams, setSearchParams] = useSearchParams();
  const apiRef = useGridApiRef();

  const draftsOnly = searchParams.get('status') === 'draft';
  const draftCount = useMemo(
    () => invoices.filter((invoice) => invoice.status === 'draft').length,
    [invoices],
  );
  const visibleInvoices = useMemo(
    () => (draftsOnly ? invoices.filter((invoice) => invoice.status === 'draft') : invoices),
    [invoices, draftsOnly],
  );

  function toggleDraftsOnly() {
    const next = new URLSearchParams(searchParams);
    if (draftsOnly) next.delete('status');
    else next.set('status', 'draft');
    setSearchParams(next, { replace: true });
  }

  const today = todayInIndia();
  const canCreate = can(company.role, 'accounting', 'create') && !isOfflineReadOnly;
  const retentionDue = invoices.filter(
    (invoice) =>
      invoice.status === 'posted' &&
      invoiceRetentionHeld(invoice) > 0 &&
      Boolean(invoice.retentionReleaseDate && invoice.retentionReleaseDate <= today),
  );

  const receivableInvoices = useMemo(
    () =>
      invoices.filter((invoice) => invoice.status === 'posted' && invoiceOutstanding(invoice) > 0),
    [invoices],
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [receiveDialogOpen, setReceiveDialogOpen] = useState(false);

  const [mode, setMode] = useState<PaymentMode>('bank_transfer');
  const [receivedIntoLedgerId, setReceivedIntoLedgerId] = useState<string>(
    () =>
      cashOrBankOptionsForMode({
        mode: 'bank_transfer',
        ledgers: assetLedgers,
        ledgerGroups,
        bankAccounts,
      })[0]?.ledgerId ?? '',
  );
  const [receiptDate, setReceiptDate] = useState<Dayjs | null>(dayjs(today));
  const [reference, setReference] = useState('');
  const [narration, setNarration] = useState('');
  const [receiveError, setReceiveError] = useState<string | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [recordedReceipts, setRecordedReceipts] = useState<
    Array<{ id: string; partyName: string; amountPaise: number }>
  >([]);

  const accountOptions = useMemo(
    () =>
      cashOrBankOptionsForMode({
        mode,
        ledgers: assetLedgers,
        ledgerGroups,
        bankAccounts,
      }),
    [mode, assetLedgers, ledgerGroups, bankAccounts],
  );
  const effectiveReceivedIntoLedgerId =
    accountOptions.find((option) => option.ledgerId === receivedIntoLedgerId)?.ledgerId ??
    accountOptions[0]?.ledgerId ??
    '';

  const selectedInvoices = useMemo(() => {
    const idSet = new Set(selectedIds);
    return receivableInvoices.filter((invoice) => idSet.has(invoice.id));
  }, [receivableInvoices, selectedIds]);
  const selectedTotalPaise = selectedInvoices.reduce(
    (sum, invoice) => sum + invoiceOutstanding(invoice),
    0,
  );

  function handleSelectionChange(model: GridRowSelectionModel) {
    const eligibleIds = new Set(receivableInvoices.map((i) => i.id));
    if (model.type === 'include') {
      setSelectedIds([...model.ids].map(String).filter((id) => eligibleIds.has(id)));
      return;
    }
    setSelectedIds(receivableInvoices.map((i) => i.id).filter((id) => !model.ids.has(id)));
  }

  async function confirmReceiveSelected(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedInvoices.length === 0) return;
    const isoDate = receiptDate?.isValid() ? receiptDate.format('YYYY-MM-DD') : '';
    if (!isoDate) {
      setReceiveError('Choose a valid receipt date.');
      return;
    }
    if (mode === 'cheque' && !reference.trim()) {
      setReceiveError('Enter a cheque number before recording money received.');
      return;
    }

    setReceiving(true);
    setReceiveError(null);
    let resolvedReceivedIntoId = effectiveReceivedIntoLedgerId;
    try {
      if (!resolvedReceivedIntoId) {
        const resolved = await resolveCashOrBankLedger(assetLedgers, mode, () =>
          ensureDefaultLedgers(company.id),
        );
        resolvedReceivedIntoId = resolved.ledger?.id ?? '';
      }
    } catch {
      setReceiveError(
        'Could not reach the SAAMS Accountings server. Check your connection and try again.',
      );
      setReceiving(false);
      return;
    }
    if (!resolvedReceivedIntoId) {
      setReceiveError(
        'No cash or bank account is available yet. Add one in Banking or Chart of Accounts.',
      );
      setReceiving(false);
      return;
    }

    const byParty = new Map<string, InvoiceSummary[]>();
    for (const inv of selectedInvoices) {
      const list = byParty.get(inv.partyId) ?? [];
      list.push(inv);
      byParty.set(inv.partyId, list);
    }

    const created: Array<{ id: string; partyName: string; amountPaise: number }> = [];
    try {
      for (const [partyKey, partyInvoices] of byParty.entries()) {
        const openForParty = await listOpenInvoices(company.id, partyKey).catch(() => []);
        const receivableLedgerId = openForParty[0]?.receivableLedgerId ?? null;
        const amountPaise = partyInvoices.reduce((s, inv) => s + invoiceOutstanding(inv), 0);
        const res = await createReceipt(company.id, {
          partyId: partyKey,
          receiptDate: isoDate,
          mode,
          reference: mode === 'cheque' ? reference.trim() : '',
          bankReference: '',
          chequeDate: null,
          receivedIntoLedgerId: resolvedReceivedIntoId,
          receivableLedgerId,
          narration: narration.trim() || `Money received for ${partyInvoices.length} invoice(s)`,
          amountPaise,
          allocations: partyInvoices.map((inv) => ({
            invoiceId: inv.id,
            amountPaise: invoiceOutstanding(inv),
          })),
        });
        created.push({
          id: res.id,
          partyName: partyInvoices[0]!.partyName,
          amountPaise,
        });
      }
      setReceiveDialogOpen(false);
      setSelectedIds([]);
      apiRef.current?.setRowSelectionModel({ type: 'include', ids: new Set() });
      setRecordedReceipts(created);
      await revalidator.revalidate();
    } catch (caught) {
      setReceiveError(
        caught instanceof ApiError
          ? caught.message
          : 'Could not reach the SAAMS Accountings server. Check your connection and try again.',
      );
    } finally {
      setReceiving(false);
    }
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Client Invoices"
          subtitle="Bills raised to clients for project work and milestones"
          actions={
            can(company.role, 'accounting', 'create') && (
              <Stack direction="row" spacing={1}>
                <Button
                  variant="outlined"
                  disabled={isOfflineReadOnly}
                  onClick={() => navigate(`/c/${company.id}/billable-costs?view=ready_to_bill`)}
                >
                  Bill exact costs
                </Button>
                <Button
                  variant="contained"
                  startIcon={<AddIcon />}
                  disabled={isOfflineReadOnly}
                  onClick={() => navigate(`/c/${company.id}/invoices/new`)}
                >
                  New client invoice
                </Button>
              </Stack>
            )
          }
        />

        {recordedReceipts.length > 0 && (
          <Alert severity="success" onClose={() => setRecordedReceipts([])}>
            Recorded money received ({recordedReceipts.length}):{' '}
            {recordedReceipts.map((r, index) => (
              <span key={r.id}>
                {index > 0 && ', '}
                <Link component={RouterLink} to={`/c/${company.id}/receipts/${r.id}`}>
                  {r.partyName} ({formatPaise(r.amountPaise)})
                </Link>
              </span>
            ))}
            .
          </Alert>
        )}

        {(draftCount > 0 || draftsOnly) && (
          <Alert
            severity="warning"
            role="status"
            variant="outlined"
            action={
              <Button size="small" color="inherit" onClick={toggleDraftsOnly}>
                {draftsOnly ? 'Show all invoices' : `Show drafts only (${draftCount})`}
              </Button>
            }
          >
            {draftsOnly
              ? `Showing ${visibleInvoices.length} unposted draft invoice${visibleInvoices.length === 1 ? '' : 's'}. Drafts are excluded from receivables and reports until posted.`
              : `${draftCount} unposted draft invoice${draftCount === 1 ? '' : 's'} not yet included in receivables or reports.`}
          </Alert>
        )}

        {retentionDue.length > 0 && (
          <Alert severity="info" aria-label="Retention due for release">
            Retention is due for release on{' '}
            {retentionDue.map((invoice, index) => (
              <span key={invoice.id}>
                {index > 0 && ', '}
                <Link component={RouterLink} to={`/c/${company.id}/invoices/${invoice.id}`}>
                  {invoice.invoiceNumber}
                </Link>{' '}
                ({formatPaise(invoiceRetentionHeld(invoice))})
              </span>
            ))}
            .
          </Alert>
        )}

        <Paper variant="outlined">
          {selectedInvoices.length > 0 && canCreate && (
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              sx={{
                px: 2.5,
                py: 1.5,
                borderBottom: 1,
                borderColor: 'divider',
                justifyContent: 'space-between',
                alignItems: { sm: 'center' },
              }}
            >
              <Typography variant="body2" color="text.secondary">
                {selectedInvoices.length} invoice{selectedInvoices.length === 1 ? '' : 's'} selected
                · Total <strong>{formatPaise(selectedTotalPaise)}</strong>
              </Typography>
              <Button
                variant="contained"
                startIcon={<AccountBalanceIcon />}
                onClick={() => {
                  setReceiveError(null);
                  setReceiveDialogOpen(true);
                }}
              >
                Receive Selected
              </Button>
            </Stack>
          )}
          <DataGrid
            apiRef={apiRef}
            aria-label="Invoices"
            rows={visibleInvoices}
            columns={columns}
            autoHeight
            disableVirtualization
            checkboxSelection={canCreate}
            isRowSelectable={({ row }) => row.status === 'posted' && invoiceOutstanding(row) > 0}
            disableRowSelectionOnClick
            onRowSelectionModelChange={handleSelectionChange}
            hideFooter={visibleInvoices.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/invoices/${row.id}`)}
            slots={{
              noRowsOverlay: () => (
                <EmptyStateCard
                  title="No invoices yet."
                  description="Create invoices to bill clients for construction milestones, agreed rates, or project costs."
                  example="e.g. a client milestone RA bill or cost-plus invoice"
                  actionLabel={
                    can(company.role, 'accounting', 'create')
                      ? 'Create your first client invoice'
                      : undefined
                  }
                  actionDisabled={isOfflineReadOnly}
                  onAction={() => navigate(`/c/${company.id}/invoices/new`)}
                  helpTo={`/help?companyId=${company.id}&guide=pm-client-billing`}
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

      <Dialog
        open={receiveDialogOpen}
        onClose={() => !receiving && setReceiveDialogOpen(false)}
        fullWidth
        maxWidth="md"
        aria-labelledby="receive-selected-title"
      >
        <Box component="form" onSubmit={(event) => void confirmReceiveSelected(event)} noValidate>
          <DialogTitle id="receive-selected-title">Confirm Money Received Summary</DialogTitle>
          <DialogContent>
            <Stack spacing={2.5} sx={{ pt: 1 }}>
              {receiveError && <Alert severity="error">{receiveError}</Alert>}
              <Typography variant="body2" color="text.secondary">
                Review the selected client invoices and deposit details before recording receipt.
              </Typography>

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <DatePicker
                  label="Receipt date"
                  value={receiptDate}
                  onChange={setReceiptDate}
                  format="DD/MM/YYYY"
                />
                <TextField
                  select
                  label="Receipt mode"
                  value={mode}
                  onChange={(event) => {
                    const nextMode = event.target.value as PaymentMode;
                    setMode(nextMode);
                    const nextOptions = cashOrBankOptionsForMode({
                      mode: nextMode,
                      ledgers: assetLedgers,
                      ledgerGroups,
                      bankAccounts,
                    });
                    if (!nextOptions.some((option) => option.ledgerId === receivedIntoLedgerId)) {
                      setReceivedIntoLedgerId(nextOptions[0]?.ledgerId ?? '');
                    }
                    if (nextMode !== 'cheque') setReference('');
                  }}
                  sx={{ minWidth: { xs: 0, sm: 190 } }}
                >
                  {PAYMENT_MODES.map((opt) => (
                    <MenuItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  select
                  required
                  label="Receive into"
                  value={effectiveReceivedIntoLedgerId}
                  onChange={(event) => setReceivedIntoLedgerId(event.target.value)}
                  helperText={
                    accountOptions.length === 0
                      ? NO_CASH_BANK_LEDGER_TEXT
                      : cashOrBankHelperText(mode, 'in')
                  }
                  sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 210 } }}
                >
                  {accountOptions.map((option) => (
                    <MenuItem key={option.ledgerId} value={option.ledgerId}>
                      {option.label}
                    </MenuItem>
                  ))}
                </TextField>
                {mode === 'cheque' && (
                  <TextField
                    label={paymentReferenceLabel('cheque')}
                    value={reference}
                    onChange={(event) => setReference(event.target.value)}
                    required
                    sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 170 } }}
                  />
                )}
                <TextField
                  label="Narration"
                  value={narration}
                  onChange={(event) => setNarration(event.target.value)}
                  sx={{ flexGrow: 1 }}
                />
              </Stack>

              <TableContainer>
                <Table size="small" aria-label="Selected invoices summary">
                  <TableHead>
                    <TableRow>
                      <TableCell>Client</TableCell>
                      <TableCell>Invoice no.</TableCell>
                      <TableCell align="right">Amount received</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {selectedInvoices.map((inv) => (
                      <TableRow key={inv.id}>
                        <TableCell>{inv.partyName}</TableCell>
                        <TableCell>{inv.invoiceNumber}</TableCell>
                        <TableCell align="right">{formatPaise(invoiceOutstanding(inv))}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={2} sx={{ fontWeight: 600 }}>
                        Total received ({selectedInvoices.length} invoice
                        {selectedInvoices.length === 1 ? '' : 's'})
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600 }}>
                        {formatPaise(selectedTotalPaise)}
                      </TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </TableContainer>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button type="button" onClick={() => setReceiveDialogOpen(false)} disabled={receiving}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={receiving}>
              Confirm &amp; Record Receipt
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Container>
  );
}
