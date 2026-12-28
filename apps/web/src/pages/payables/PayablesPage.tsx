import { useMemo, useState, type FormEvent } from 'react';
import { Link as RouterLink, useLoaderData, useNavigate, useRevalidator } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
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
import PaymentsIcon from '@mui/icons-material/Payments';
import {
  DataGrid,
  useGridApiRef,
  type GridColDef,
  type GridRowSelectionModel,
} from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  can,
  describeDue,
  filterPayables,
  formatIsoDate,
  formatPaise,
  PARTY_TYPES,
  PAYABLE_STATUS_LABELS,
  partyTypeLabel,
  payablesBySupplier,
  payablesTotals,
  payableStatus,
  PAYMENT_MODES,
  paymentReferenceLabel,
  todayInIndia,
  type BankAccount,
  type CompanySummary,
  type Ledger,
  type LedgerGroup,
  type PartyType,
  type PayableBill,
  type PayableStatus,
  type PaymentMode,
  type SupplierPayables,
} from '@ledgerworks/domain';
import { ApiError, createPayment, ensureDefaultLedgers } from '../../api';
import {
  cashOrBankHelperText,
  cashOrBankOptionsForMode,
  NO_CASH_BANK_LEDGER_TEXT,
  resolveCashOrBankLedger,
} from '../../components/defaultLedgers';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { CompanyHeader } from '../company/CompanyHeader';
import { UnsyncedReportBanner } from '../reports/UnsyncedReportBanner';

export interface PayablesData {
  company: CompanySummary;
  bills: PayableBill[];
  assetLedgers?: Ledger[];
  ledgerGroups?: LedgerGroup[];
  bankAccounts?: BankAccount[];
}

const PAYABLE_PARTY_TYPES = PARTY_TYPES.filter(
  (type) => type.value !== 'customer' && type.value !== 'employee',
);
const STATUS_COLOURS: Record<PayableStatus, 'error' | 'warning' | 'default'> = {
  overdue: 'error',
  due_soon: 'warning',
  not_due: 'default',
};

const money = (value: number) => (value ? formatPaise(value) : '');
const moneyColumn = <T,>(field: string, headerName: string): GridColDef<T & { id: string }> => ({
  field,
  headerName,
  type: 'number',
  width: 150,
  valueFormatter: money,
});

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <Box sx={{ flex: 1 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h5" component="p" aria-label={label}>
        {formatPaise(value)}
      </Typography>
    </Box>
  );
}

export function PayablesPage() {
  const {
    company,
    bills,
    assetLedgers = [],
    ledgerGroups = [],
    bankAccounts = [],
  } = useLoaderData() as PayablesData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const apiRef = useGridApiRef();

  const [asOfDate, setAsOfDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [status, setStatus] = useState<PayableStatus | 'all'>('all');
  const [partyId, setPartyId] = useState<string | null>(null);
  const [partyType, setPartyType] = useState<PartyType | 'all'>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [payDialogOpen, setPayDialogOpen] = useState(false);

  const [mode, setMode] = useState<PaymentMode>('bank_transfer');
  const [paidFromLedgerId, setPaidFromLedgerId] = useState<string>(
    () =>
      cashOrBankOptionsForMode({
        mode: 'bank_transfer',
        ledgers: assetLedgers,
        ledgerGroups,
        bankAccounts,
      })[0]?.ledgerId ?? '',
  );
  const [paymentDate, setPaymentDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [reference, setReference] = useState('');
  const [narration, setNarration] = useState('');
  const [payError, setPayError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [recordedPayments, setRecordedPayments] = useState<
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
  const effectivePaidFromLedgerId =
    accountOptions.find((option) => option.ledgerId === paidFromLedgerId)?.ledgerId ??
    accountOptions[0]?.ledgerId ??
    '';

  const asOf = asOfDate?.isValid() ? asOfDate.format('YYYY-MM-DD') : todayInIndia();
  const canPay = can(company.role, 'accounting', 'create') && !isOfflineReadOnly;

  const parties = useMemo(
    () =>
      [...new Map(bills.map((bill) => [bill.partyId, bill.partyName]))]
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [bills],
  );
  const scoped = filterPayables(bills, asOf, { status: 'all', partyId, partyType });
  const shown = filterPayables(bills, asOf, { status, partyId, partyType });
  const totals = payablesTotals(scoped, asOf);
  const suppliers = payablesBySupplier(scoped, asOf).map((row) => ({ ...row, id: row.partyId }));

  const selectedBills = useMemo(() => {
    const idSet = new Set(selectedIds);
    return shown.filter((bill) => idSet.has(bill.billId));
  }, [shown, selectedIds]);
  const selectedTotalPaise = selectedBills.reduce((sum, bill) => sum + bill.outstandingPaise, 0);

  function handleSelectionChange(model: GridRowSelectionModel) {
    const validIds = new Set(shown.map((b) => b.billId));
    if (model.type === 'include') {
      setSelectedIds([...model.ids].map(String).filter((id) => validIds.has(id)));
      return;
    }
    setSelectedIds(shown.map((b) => b.billId).filter((id) => !model.ids.has(id)));
  }

  async function confirmPaySelected(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedBills.length === 0) return;
    const isoDate = paymentDate?.isValid() ? paymentDate.format('YYYY-MM-DD') : '';
    if (!isoDate) {
      setPayError('Choose a valid payment date.');
      return;
    }
    if (mode === 'cheque' && !reference.trim()) {
      setPayError('Enter a cheque number before recording payment.');
      return;
    }

    setPaying(true);
    setPayError(null);
    let resolvedPaidFromId = effectivePaidFromLedgerId;
    try {
      if (!resolvedPaidFromId) {
        const resolved = await resolveCashOrBankLedger(assetLedgers, mode, () =>
          ensureDefaultLedgers(company.id),
        );
        resolvedPaidFromId = resolved.ledger?.id ?? '';
      }
    } catch {
      setPayError(
        'Could not reach the SAAMS Accountings server. Check your connection and try again.',
      );
      setPaying(false);
      return;
    }
    if (!resolvedPaidFromId) {
      setPayError(
        'No cash or bank account is available yet. Add one in Banking or Chart of Accounts.',
      );
      setPaying(false);
      return;
    }

    const byParty = new Map<string, PayableBill[]>();
    for (const bill of selectedBills) {
      const list = byParty.get(bill.partyId) ?? [];
      list.push(bill);
      byParty.set(bill.partyId, list);
    }

    const created: Array<{ id: string; partyName: string; amountPaise: number }> = [];
    try {
      for (const [partyKey, partyBills] of byParty.entries()) {
        const res = await createPayment(company.id, {
          partyId: partyKey,
          paymentDate: isoDate,
          mode,
          reference: mode === 'cheque' ? reference.trim() : '',
          bankReference: '',
          chequeDate: null,
          paidFromLedgerId: resolvedPaidFromId,
          narration: narration.trim() || `Payment for ${partyBills.length} bill(s)`,
          allocations: partyBills.map((b) => ({
            billId: b.billId,
            amountPaise: b.outstandingPaise,
          })),
        });
        created.push({
          id: res.id,
          partyName: partyBills[0]!.partyName,
          amountPaise: partyBills.reduce((s, b) => s + b.outstandingPaise, 0),
        });
      }
      setPayDialogOpen(false);
      setSelectedIds([]);
      apiRef.current?.setRowSelectionModel({ type: 'include', ids: new Set() });
      setRecordedPayments(created);
      await revalidator.revalidate();
    } catch (caught) {
      setPayError(
        caught instanceof ApiError
          ? caught.message
          : 'Could not reach the SAAMS Accountings server. Check your connection and try again.',
      );
    } finally {
      setPaying(false);
    }
  }

  const supplierColumns: GridColDef<SupplierPayables & { id: string }>[] = [
    { field: 'partyName', headerName: 'Supplier', flex: 1, minWidth: 220 },
    {
      field: 'partyType',
      headerName: 'Type',
      width: 150,
      valueFormatter: (value: PartyType) => partyTypeLabel(value),
    },
    { field: 'bills', headerName: 'Bills', type: 'number', width: 80 },
    {
      field: 'oldestDueDate',
      headerName: 'Oldest due',
      width: 120,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    moneyColumn<SupplierPayables>('outstandingPaise', 'Outstanding'),
    moneyColumn<SupplierPayables>('dueSoonPaise', PAYABLE_STATUS_LABELS.due_soon),
    moneyColumn<SupplierPayables>('overduePaise', 'Overdue'),
  ];

  const billColumns: GridColDef<PayableBill & { id: string }>[] = [
    { field: 'partyName', headerName: 'Supplier', flex: 1, minWidth: 200 },
    { field: 'supplierInvoiceNumber', headerName: 'Invoice no.', width: 140 },
    {
      field: 'invoiceDate',
      headerName: 'Invoice date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'dueDate',
      headerName: 'Due date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 170,
      sortable: false,
      valueGetter: (_, row) => describeDue(row.dueDate, asOf),
      renderCell: ({ row, value }) => (
        <Chip
          size="small"
          variant="outlined"
          color={STATUS_COLOURS[payableStatus(row.dueDate, asOf)]}
          label={value as string}
        />
      ),
    },
    moneyColumn<PayableBill>('totalPaise', 'Bill total'),
    moneyColumn<PayableBill>('paidPaise', 'Paid'),
    moneyColumn<PayableBill>('outstandingPaise', 'Outstanding'),
  ];

  return (
    <Container component="main" maxWidth="xl" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Unpaid Bills"
          subtitle="Amounts owed to suppliers and contractors (Payables)"
        />
        <UnsyncedReportBanner companyId={company.id} />

        {recordedPayments.length > 0 && (
          <Alert severity="success" onClose={() => setRecordedPayments([])}>
            Recorded {recordedPayments.length} payment
            {recordedPayments.length === 1 ? '' : 's'}:{' '}
            {recordedPayments.map((p, index) => (
              <span key={p.id}>
                {index > 0 && ', '}
                <Link component={RouterLink} to={`/c/${company.id}/payments/${p.id}`}>
                  {p.partyName} ({formatPaise(p.amountPaise)})
                </Link>
              </span>
            ))}
            .
          </Alert>
        )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack
            component="form"
            aria-label="Payables filters"
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            onSubmit={(event) => event.preventDefault()}
          >
            <DatePicker label="As of" value={asOfDate} onChange={setAsOfDate} format="DD/MM/YYYY" />
            <TextField
              select
              label="Show"
              value={status}
              onChange={(event) => setStatus(event.target.value as PayableStatus | 'all')}
              sx={{ minWidth: { xs: 0, sm: 200 } }}
            >
              <MenuItem value="all">All outstanding</MenuItem>
              {(Object.keys(PAYABLE_STATUS_LABELS) as PayableStatus[]).map((key) => (
                <MenuItem key={key} value={key}>
                  {PAYABLE_STATUS_LABELS[key]}
                </MenuItem>
              ))}
            </TextField>
            <Autocomplete
              options={parties}
              value={parties.find((party) => party.id === partyId) ?? null}
              onChange={(_, next) => setPartyId(next?.id ?? null)}
              getOptionLabel={(party) => party.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 260 } }}
              renderInput={(params) => (
                <TextField {...params} label="Supplier" placeholder="All suppliers" />
              )}
            />
            <TextField
              select
              label="Party type"
              value={partyType}
              onChange={(event) => setPartyType(event.target.value as PartyType | 'all')}
              sx={{ minWidth: { xs: 0, sm: 190 } }}
            >
              <MenuItem value="all">All types</MenuItem>
              {PAYABLE_PARTY_TYPES.map((type) => (
                <MenuItem key={type.value} value={type.value}>
                  {type.label}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        </Paper>

        <Paper variant="outlined" component="section" aria-label="Payables summary" sx={{ p: 3 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
            <Figure label="Total outstanding" value={totals.outstandingPaise} />
            <Figure label={PAYABLE_STATUS_LABELS.due_soon} value={totals.dueSoonPaise} />
            <Figure label="Overdue" value={totals.overduePaise} />
          </Stack>
        </Paper>

        <Paper variant="outlined">
          <Typography variant="h6" component="h2" sx={{ px: 3, pt: 2.5, pb: 1 }}>
            By supplier
          </Typography>
          <DataGrid
            aria-label="Payables by supplier"
            rows={suppliers}
            columns={supplierColumns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={suppliers.length <= 25}
            onRowClick={({ row }) => setPartyId(row.partyId)}
            localeText={{ noRowsLabel: 'Nothing is payable.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>

        <Paper variant="outlined">
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
            sx={{
              px: 3,
              pt: 2.5,
              pb: 1,
              justifyContent: 'space-between',
              alignItems: { sm: 'center' },
            }}
          >
            <Typography variant="h6" component="h2">
              Outstanding bills
            </Typography>
            {selectedBills.length > 0 && canPay && (
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                <Typography variant="body2" color="text.secondary">
                  {selectedBills.length} bill{selectedBills.length === 1 ? '' : 's'} selected ·
                  Total <strong>{formatPaise(selectedTotalPaise)}</strong>
                </Typography>
                <Button
                  variant="contained"
                  startIcon={<PaymentsIcon />}
                  onClick={() => {
                    setPayError(null);
                    setPayDialogOpen(true);
                  }}
                >
                  Pay Selected
                </Button>
              </Stack>
            )}
          </Stack>
          <DataGrid
            apiRef={apiRef}
            aria-label="Outstanding bills"
            rows={shown.map((bill) => ({ ...bill, id: bill.billId }))}
            columns={billColumns}
            autoHeight
            disableVirtualization
            checkboxSelection={canPay}
            disableRowSelectionOnClick
            onRowSelectionModelChange={handleSelectionChange}
            hideFooter={shown.length <= 50}
            onRowClick={({ row }) => navigate(`/c/${company.id}/bills/${row.billId}`)}
            localeText={{ noRowsLabel: 'No bills match these filters.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>

      <Dialog
        open={payDialogOpen}
        onClose={() => !paying && setPayDialogOpen(false)}
        fullWidth
        maxWidth="md"
        aria-labelledby="pay-selected-title"
      >
        <Box component="form" onSubmit={(event) => void confirmPaySelected(event)} noValidate>
          <DialogTitle id="pay-selected-title">Confirm Payment Summary</DialogTitle>
          <DialogContent>
            <Stack spacing={2.5} sx={{ pt: 1 }}>
              {payError && <Alert severity="error">{payError}</Alert>}
              <Typography variant="body2" color="text.secondary">
                Review the selected bills and exact payment details before recording payment.
              </Typography>

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <DatePicker
                  label="Payment date"
                  value={paymentDate}
                  onChange={setPaymentDate}
                  format="DD/MM/YYYY"
                />
                <TextField
                  select
                  label="Payment mode"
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
                    if (!nextOptions.some((option) => option.ledgerId === paidFromLedgerId)) {
                      setPaidFromLedgerId(nextOptions[0]?.ledgerId ?? '');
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
                  label="Pay from"
                  value={effectivePaidFromLedgerId}
                  onChange={(event) => setPaidFromLedgerId(event.target.value)}
                  helperText={
                    accountOptions.length === 0
                      ? NO_CASH_BANK_LEDGER_TEXT
                      : cashOrBankHelperText(mode, 'out')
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
                <Table size="small" aria-label="Selected bills summary">
                  <TableHead>
                    <TableRow>
                      <TableCell>Supplier</TableCell>
                      <TableCell>Invoice no.</TableCell>
                      <TableCell align="right">Amount to pay</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {selectedBills.map((bill) => (
                      <TableRow key={bill.billId}>
                        <TableCell>{bill.partyName}</TableCell>
                        <TableCell>{bill.supplierInvoiceNumber}</TableCell>
                        <TableCell align="right">{formatPaise(bill.outstandingPaise)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={2} sx={{ fontWeight: 600 }}>
                        Total payment ({selectedBills.length} bill
                        {selectedBills.length === 1 ? '' : 's'})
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
            <Button type="button" onClick={() => setPayDialogOpen(false)} disabled={paying}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={paying}>
              Confirm &amp; Record Payment
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Container>
  );
}
