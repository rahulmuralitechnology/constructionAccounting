import { useId, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import GlobalStyles from '@mui/material/GlobalStyles';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import PrintIcon from '@mui/icons-material/Print';
import {
  describeDue,
  formatIsoDate,
  formatPaise,
  partyTypeLabel,
  todayInIndia,
  type BalanceFilterMode,
  type ClientReceivableRow,
  type CompanySummary,
  type IsoDate,
  type PartyPayableRow,
  type PartyType,
  type PayableDocumentItem,
  type ReceivableInvoiceItem,
} from '@ledgerworks/domain';

interface CommonPrintProps {
  company: CompanySummary;
  asOf: IsoDate;
  fromDate: IsoDate | null;
  toDate: IsoDate | null;
  search: string;
  mode: BalanceFilterMode;
  disabled?: boolean;
}

export type ReceivablePayablePrintDialogProps =
  | (CommonPrintProps & {
      kind: 'receivable';
      clients: readonly ClientReceivableRow[];
      invoices: readonly ReceivableInvoiceItem[];
      selectedClientName?: string | null;
    })
  | (CommonPrintProps & {
      kind: 'payable';
      parties: readonly PartyPayableRow[];
      items: readonly PayableDocumentItem[];
      category: PartyType | 'all';
      selectedPartyName?: string | null;
    });

function formatPeriodLabel(fromDate: IsoDate | null, toDate: IsoDate | null): string {
  if (fromDate && toDate) {
    return `Period: ${formatIsoDate(fromDate)} to ${formatIsoDate(toDate)}`;
  }
  if (fromDate) {
    return `Period: From ${formatIsoDate(fromDate)}`;
  }
  if (toDate) {
    return `Period: Up to ${formatIsoDate(toDate)}`;
  }
  return 'Period: All dates';
}

function formatModeLabel(kind: 'receivable' | 'payable', mode: BalanceFilterMode): string {
  if (mode === 'overdue') return 'Overdue only';
  if (mode === 'all') {
    return kind === 'receivable' ? 'All clients (incl. ₹0)' : 'All parties (incl. ₹0)';
  }
  return kind === 'receivable' ? 'Clients with dues' : 'Parties with dues';
}

function SummaryMetric({
  label,
  value,
  subtext,
}: {
  label: string;
  value: string;
  subtext?: string;
}) {
  return (
    <Box
      sx={{
        p: 1.5,
        borderRadius: 1.5,
        border: 1,
        borderColor: 'divider',
        bgcolor: 'background.default',
      }}
    >
      <Typography variant="caption" color="text.secondary" display="block">
        {label}
      </Typography>
      <Typography variant="subtitle1" fontWeight={700} sx={{ fontVariantNumeric: 'tabular-nums' }}>
        {value}
      </Typography>
      {subtext && (
        <Typography variant="caption" color="text.secondary" display="block">
          {subtext}
        </Typography>
      )}
    </Box>
  );
}

/**
 * Print preview button and formatted report dialog for the filtered Receivables or Payables view.
 */
export function ReceivablePayablePrintDialog(props: ReceivablePayablePrintDialogProps) {
  const { company, asOf, fromDate, toDate, search, mode, disabled = false } = props;
  const titleId = useId();
  const [open, setOpen] = useState(false);

  const isReceivable = props.kind === 'receivable';
  const reportTitle = isReceivable ? 'Receivables Report' : 'Payables Report';
  const printedDate = formatIsoDate(todayInIndia());
  const periodLabel = formatPeriodLabel(fromDate, toDate);

  const filterChips: string[] = [`Show: ${formatModeLabel(props.kind, mode)}`];
  if (props.kind === 'payable' && props.category !== 'all') {
    filterChips.push(`Category: ${partyTypeLabel(props.category)}`);
  }
  if (search.trim()) {
    filterChips.push(`Search: "${search.trim()}"`);
  }
  if (props.kind === 'receivable' && props.selectedClientName) {
    filterChips.push(`Invoices filtered to client: ${props.selectedClientName}`);
  }
  if (props.kind === 'payable' && props.selectedPartyName) {
    filterChips.push(`Open items filtered to party: ${props.selectedPartyName}`);
  }

  return (
    <>
      <Button
        variant="outlined"
        startIcon={<PrintIcon />}
        onClick={() => setOpen(true)}
        disabled={disabled}
        sx={{ height: 56, px: 2.5, whiteSpace: 'nowrap', flexShrink: 0 }}
      >
        Print
      </Button>

      {open && (
        <GlobalStyles
          styles={{
            '@media print': {
              '@page': { size: 'landscape', margin: '12mm' },
              'body *': { visibility: 'hidden' },
              '#ledgerworks-rp-print-sheet, #ledgerworks-rp-print-sheet *': {
                visibility: 'visible',
              },
              '.MuiBackdrop-root': { display: 'none !important' },
              '.MuiDialog-root, .MuiDialog-container, .MuiDialog-paper, .MuiDialogContent-root': {
                position: 'static !important',
                overflow: 'visible !important',
                maxHeight: 'none !important',
                boxShadow: 'none !important',
                margin: '0 !important',
                width: '100% !important',
                maxWidth: '100% !important',
                padding: '0 !important',
              },
              '#ledgerworks-rp-print-sheet': {
                position: 'absolute',
                left: 0,
                top: 0,
                width: '100%',
                border: 0,
                padding: 0,
                boxShadow: 'none',
              },
              '#ledgerworks-rp-print-sheet .MuiTableContainer-root': {
                overflow: 'visible !important',
              },
              '#ledgerworks-rp-print-sheet thead': { display: 'table-header-group' },
              '#ledgerworks-rp-print-sheet tfoot': { display: 'table-row-group' },
              '#ledgerworks-rp-print-sheet tr': {
                breakInside: 'avoid',
                pageBreakInside: 'avoid',
              },
            },
          }}
        />
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        maxWidth="lg"
        fullWidth
        aria-labelledby={titleId}
      >
        <DialogTitle id={titleId} sx={{ '@media print': { display: 'none' } }}>
          {reportTitle}
        </DialogTitle>
        <DialogContent dividers>
          <Paper
            id="ledgerworks-rp-print-sheet"
            variant="outlined"
            sx={{
              p: 3,
              bgcolor: 'background.paper',
              '@media print': { border: 0, p: 0, boxShadow: 'none' },
            }}
          >
            <Stack spacing={2.5}>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={2}
                sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
              >
                <Box>
                  <Typography variant="h6" component="p">
                    {company.legalName}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Company code: {company.code}
                  </Typography>
                </Box>
                <Box sx={{ textAlign: { sm: 'right' } }}>
                  <Typography
                    variant="h5"
                    component="p"
                    color={isReceivable ? 'primary.main' : 'secondary.main'}
                    fontWeight={700}
                  >
                    {reportTitle}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Printed: {printedDate}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {periodLabel}
                  </Typography>
                </Box>
              </Stack>

              <Typography variant="body2" color="text.secondary">
                {filterChips.join(' · ')}
              </Typography>

              <Divider />

              {props.kind === 'receivable' ? (
                <ReceivableReportBody
                  asOf={asOf}
                  clients={props.clients}
                  invoices={props.invoices}
                />
              ) : (
                <PayableReportBody
                  asOf={asOf}
                  parties={props.parties}
                  items={props.items}
                />
              )}
            </Stack>
          </Paper>
        </DialogContent>
        <DialogActions sx={{ '@media print': { display: 'none' } }}>
          <Button onClick={() => setOpen(false)}>Close</Button>
          <Button variant="contained" startIcon={<PrintIcon />} onClick={() => window.print()}>
            Print
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

function ReceivableReportBody({
  asOf,
  clients,
  invoices,
}: {
  asOf: IsoDate;
  clients: readonly ClientReceivableRow[];
  invoices: readonly ReceivableInvoiceItem[];
}) {
  const totalOpenInvoices = clients.reduce((sum, row) => sum + row.openInvoiceCount, 0);
  const totalBilled = clients.reduce((sum, row) => sum + row.totalBilledPaise, 0);
  const totalReceived = clients.reduce((sum, row) => sum + row.receivedPaise, 0);
  const totalOverdue = clients.reduce((sum, row) => sum + row.overduePaise, 0);
  const totalReceivable = clients.reduce((sum, row) => sum + row.receivablePaise, 0);

  const invoiceTotalsTotal = invoices.reduce((sum, inv) => sum + inv.totalPaise, 0);
  const invoiceTotalsOutstanding = invoices.reduce((sum, inv) => sum + inv.outstandingPaise, 0);

  return (
    <>
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, sm: 4 }}>
          <SummaryMetric
            label="Clients"
            value={String(clients.length)}
            subtext={`${totalOpenInvoices} open ${totalOpenInvoices === 1 ? 'invoice' : 'invoices'}`}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <SummaryMetric
            label="Total Billed"
            value={formatPaise(totalBilled)}
            subtext={`Received: ${formatPaise(totalReceived)}`}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <SummaryMetric
            label="Total Receivable"
            value={formatPaise(totalReceivable)}
            subtext={totalOverdue > 0 ? `Overdue: ${formatPaise(totalOverdue)}` : undefined}
          />
        </Grid>
      </Grid>

      <TableContainer component={Paper} variant="outlined">
        <Table size="small" aria-label="Receivables report by client">
          <TableHead>
            <TableRow>
              <TableCell>Code</TableCell>
              <TableCell>Client</TableCell>
              <TableCell>Phone</TableCell>
              <TableCell align="right">Open invoices</TableCell>
              <TableCell align="right">Total billed</TableCell>
              <TableCell align="right">Received</TableCell>
              <TableCell align="right">Overdue</TableCell>
              <TableCell align="right">Amount to receive</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {clients.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} align="center" sx={{ py: 3, color: 'text.secondary' }}>
                  No client receivables match these filters.
                </TableCell>
              </TableRow>
            ) : (
              clients.map((row) => (
                <TableRow key={row.partyId}>
                  <TableCell>{row.partyCode || '—'}</TableCell>
                  <TableCell>{row.partyName}</TableCell>
                  <TableCell>{row.phone || '—'}</TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {row.openInvoiceCount}
                  </TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatPaise(row.totalBilledPaise)}
                  </TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {formatPaise(row.receivedPaise)}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontVariantNumeric: 'tabular-nums',
                      color: row.overduePaise > 0 ? 'error.main' : 'text.secondary',
                      fontWeight: row.overduePaise > 0 ? 600 : 400,
                    }}
                  >
                    {formatPaise(row.overduePaise)}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontVariantNumeric: 'tabular-nums',
                      fontWeight: 700,
                      color: row.receivablePaise > 0 ? 'primary.dark' : 'text.secondary',
                    }}
                  >
                    {formatPaise(row.receivablePaise)}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
          <TableFooter>
            <TableRow sx={{ bgcolor: 'action.hover' }}>
              <TableCell colSpan={3} sx={{ fontWeight: 700, color: 'text.primary' }}>
                Total ({clients.length} {clients.length === 1 ? 'client' : 'clients'})
              </TableCell>
              <TableCell
                align="right"
                sx={{ fontWeight: 700, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}
              >
                {totalOpenInvoices}
              </TableCell>
              <TableCell
                align="right"
                sx={{ fontWeight: 700, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}
              >
                {formatPaise(totalBilled)}
              </TableCell>
              <TableCell
                align="right"
                sx={{ fontWeight: 700, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}
              >
                {formatPaise(totalReceived)}
              </TableCell>
              <TableCell
                align="right"
                sx={{ fontWeight: 700, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}
              >
                {formatPaise(totalOverdue)}
              </TableCell>
              <TableCell
                align="right"
                sx={{ fontWeight: 700, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}
              >
                {formatPaise(totalReceivable)}
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </TableContainer>

      {invoices.length > 0 && (
        <Stack spacing={1}>
          <Typography variant="subtitle1" fontWeight={700}>
            Open client invoices
          </Typography>
          <TableContainer component={Paper} variant="outlined">
            <Table size="small" aria-label="Receivables report open invoices">
              <TableHead>
                <TableRow>
                  <TableCell>Client</TableCell>
                  <TableCell>Invoice no.</TableCell>
                  <TableCell>Project</TableCell>
                  <TableCell>Invoice date</TableCell>
                  <TableCell>Due date</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right">Invoice total</TableCell>
                  <TableCell align="right">Amount to receive</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {invoices.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell>{inv.partyName}</TableCell>
                    <TableCell>{inv.invoiceNumber}</TableCell>
                    <TableCell>{inv.projectName || '—'}</TableCell>
                    <TableCell>{formatIsoDate(inv.invoiceDate)}</TableCell>
                    <TableCell>{formatIsoDate(inv.dueDate)}</TableCell>
                    <TableCell>{describeDue(inv.dueDate, asOf)}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatPaise(inv.totalPaise)}
                    </TableCell>
                    <TableCell
                      align="right"
                      sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                    >
                      {formatPaise(inv.outstandingPaise)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow sx={{ bgcolor: 'action.hover' }}>
                  <TableCell colSpan={6} sx={{ fontWeight: 700, color: 'text.primary' }}>
                    Total ({invoices.length} {invoices.length === 1 ? 'invoice' : 'invoices'})
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontWeight: 700,
                      color: 'text.primary',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {formatPaise(invoiceTotalsTotal)}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontWeight: 700,
                      color: 'text.primary',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {formatPaise(invoiceTotalsOutstanding)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </TableContainer>
        </Stack>
      )}
    </>
  );
}

function PayableReportBody({
  asOf,
  parties,
  items,
}: {
  asOf: IsoDate;
  parties: readonly PartyPayableRow[];
  items: readonly PayableDocumentItem[];
}) {
  const totalOpenItems = parties.reduce((sum, row) => sum + row.openItemCount, 0);
  const totalOverdue = parties.reduce((sum, row) => sum + row.overduePaise, 0);
  const totalPayable = parties.reduce((sum, row) => sum + row.payablePaise, 0);

  const itemTotalsTotal = items.reduce((sum, item) => sum + item.totalPaise, 0);
  const itemTotalsPayable = items.reduce((sum, item) => sum + item.payablePaise, 0);

  return (
    <>
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, sm: 4 }}>
          <SummaryMetric
            label="Parties"
            value={String(parties.length)}
            subtext={`${totalOpenItems} open ${totalOpenItems === 1 ? 'item' : 'items'}`}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <SummaryMetric label="Total Overdue" value={formatPaise(totalOverdue)} />
        </Grid>
        <Grid size={{ xs: 12, sm: 4 }}>
          <SummaryMetric label="Total Payable" value={formatPaise(totalPayable)} />
        </Grid>
      </Grid>

      <TableContainer component={Paper} variant="outlined">
        <Table size="small" aria-label="Payables report by party">
          <TableHead>
            <TableRow>
              <TableCell>Code</TableCell>
              <TableCell>Name</TableCell>
              <TableCell>Category</TableCell>
              <TableCell>Phone</TableCell>
              <TableCell align="right">Open items</TableCell>
              <TableCell>Oldest due</TableCell>
              <TableCell align="right">Overdue</TableCell>
              <TableCell align="right">Amount to pay</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {parties.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} align="center" sx={{ py: 3, color: 'text.secondary' }}>
                  No payables match these filters.
                </TableCell>
              </TableRow>
            ) : (
              parties.map((row) => (
                <TableRow key={row.partyId}>
                  <TableCell>{row.partyCode || '—'}</TableCell>
                  <TableCell>{row.partyName}</TableCell>
                  <TableCell>{partyTypeLabel(row.partyType)}</TableCell>
                  <TableCell>{row.phone || '—'}</TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {row.openItemCount}
                  </TableCell>
                  <TableCell>
                    {row.oldestDueDate ? formatIsoDate(row.oldestDueDate) : '—'}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontVariantNumeric: 'tabular-nums',
                      color: row.overduePaise > 0 ? 'error.main' : 'text.secondary',
                      fontWeight: row.overduePaise > 0 ? 600 : 400,
                    }}
                  >
                    {formatPaise(row.overduePaise)}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontVariantNumeric: 'tabular-nums',
                      fontWeight: 700,
                      color: row.payablePaise > 0 ? 'secondary.dark' : 'text.secondary',
                    }}
                  >
                    {formatPaise(row.payablePaise)}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
          <TableFooter>
            <TableRow sx={{ bgcolor: 'action.hover' }}>
              <TableCell colSpan={4} sx={{ fontWeight: 700, color: 'text.primary' }}>
                Total ({parties.length} {parties.length === 1 ? 'party' : 'parties'})
              </TableCell>
              <TableCell
                align="right"
                sx={{ fontWeight: 700, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}
              >
                {totalOpenItems}
              </TableCell>
              <TableCell />
              <TableCell
                align="right"
                sx={{ fontWeight: 700, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}
              >
                {formatPaise(totalOverdue)}
              </TableCell>
              <TableCell
                align="right"
                sx={{ fontWeight: 700, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}
              >
                {formatPaise(totalPayable)}
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </TableContainer>

      {items.length > 0 && (
        <Stack spacing={1}>
          <Typography variant="subtitle1" fontWeight={700}>
            Open bills &amp; claims to pay
          </Typography>
          <TableContainer component={Paper} variant="outlined">
            <Table size="small" aria-label="Payables report open items">
              <TableHead>
                <TableRow>
                  <TableCell>Name</TableCell>
                  <TableCell>Category</TableCell>
                  <TableCell>Type</TableCell>
                  <TableCell>Reference</TableCell>
                  <TableCell>Date</TableCell>
                  <TableCell>Due date</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right">Total</TableCell>
                  <TableCell align="right">Amount to pay</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={`${item.source}-${item.id}`}>
                    <TableCell>{item.partyName}</TableCell>
                    <TableCell>{partyTypeLabel(item.partyType)}</TableCell>
                    <TableCell>{item.source === 'claim' ? 'TA/DA Claim' : 'Bill'}</TableCell>
                    <TableCell>{item.documentNumber}</TableCell>
                    <TableCell>{formatIsoDate(item.date)}</TableCell>
                    <TableCell>{item.dueDate ? formatIsoDate(item.dueDate) : '—'}</TableCell>
                    <TableCell>
                      {item.dueDate ? describeDue(item.dueDate, asOf) : 'Pending reimbursement'}
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatPaise(item.totalPaise)}
                    </TableCell>
                    <TableCell
                      align="right"
                      sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                    >
                      {formatPaise(item.payablePaise)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow sx={{ bgcolor: 'action.hover' }}>
                  <TableCell colSpan={7} sx={{ fontWeight: 700, color: 'text.primary' }}>
                    Total ({items.length} {items.length === 1 ? 'item' : 'items'})
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontWeight: 700,
                      color: 'text.primary',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {formatPaise(itemTotalsTotal)}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontWeight: 700,
                      color: 'text.primary',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {formatPaise(itemTotalsPayable)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </TableContainer>
        </Stack>
      )}
    </>
  );
}
