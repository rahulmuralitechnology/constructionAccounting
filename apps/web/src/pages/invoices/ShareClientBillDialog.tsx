import { useEffect, useId, useMemo, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Collapse from '@mui/material/Collapse';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import GlobalStyles from '@mui/material/GlobalStyles';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import EmailIcon from '@mui/icons-material/Email';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import PrintIcon from '@mui/icons-material/Print';
import SendIcon from '@mui/icons-material/Send';
import TableViewOutlinedIcon from '@mui/icons-material/TableViewOutlined';
import {
  buildClientBillSheetModel,
  buildStoredPeriodChronologicalRows,
  can,
  clientBillSheetToXlsx,
  closingBalanceKind,
  closingBalanceLabel,
  computePeriodStatementColumnTotals,
  formatCpProfitLabel,
  formatIsoDate,
  formatPaise,
  formatPeriodStatementShareText,
  formatQuantityCompact,
  paymentModeLabel,
  periodStatementToXlsx,
  type CompanySummary,
  type DocumentTemplate,
  type Invoice,
  type PaymentMode,
} from '@ledgerworks/domain';
import { ApiError, exportDocumentPdf, shareInvoiceByEmail, triggerBlobDownload } from '../../api';

export interface ShareClientBillDialogProps {
  open: boolean;
  onClose: () => void;
  company: CompanySummary;
  invoice: Invoice;
  template?: DocumentTemplate | null;
  bankDetails?: readonly string[];
  onShared?: () => void | Promise<void>;
}

function defaultEmailSubject(company: CompanySummary, invoice: Invoice): string {
  const billNo = invoice.periodBilling?.periodBillNo;
  return billNo
    ? `${company.legalName} — Account Statement Bill No. ${billNo} (${invoice.invoiceNumber})`
    : `${company.legalName} — Client Bill ${invoice.invoiceNumber}`;
}

/**
 * Unified Account Statement Share Center (WhatsApp/text copy, Excel, PDF, Print, Email)
 * displaying every chronological line, Sl. No., Qty/Unit, Debit/Credit totals,
 * cumulative project totals, and toggleable appendices.
 */
export function ShareClientBillDialog({
  open,
  onClose,
  company,
  invoice,
  template = null,
  bankDetails = [],
  onShared,
}: ShareClientBillDialogProps) {
  const titleId = useId();
  const pb = invoice.periodBilling;
  const canExport = can(company.role, 'accounting', 'export');

  const [viewMode, setViewMode] = useState<'client_bill' | 'detailed'>(() =>
    pb ? 'client_bill' : 'detailed',
  );
  const [includeDeferred, setIncludeDeferred] = useState(true);
  const [includePayments, setIncludePayments] = useState(true);
  const [includeUnbilledAttendance, setIncludeUnbilledAttendance] = useState(true);
  const [includeLabourBreakdown, setIncludeLabourBreakdown] = useState(true);

  const [emailOpen, setEmailOpen] = useState(false);
  const [emailTo, setEmailTo] = useState(invoice.customerEmail ?? '');
  const [emailSubject, setEmailSubject] = useState(() => defaultEmailSubject(company, invoice));
  const [emailNote, setEmailNote] = useState('');
  const [sendingEmail, setSendingEmail] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setViewMode(pb ? 'client_bill' : 'detailed');
    setEmailTo(invoice.customerEmail ?? '');
    setEmailSubject(defaultEmailSubject(company, invoice));
    setError(null);
  }, [open, invoice, company, pb]);

  const clientBillModel = useMemo(
    () => (pb ? buildClientBillSheetModel(invoice, company) : null),
    [pb, invoice, company],
  );
  const chronologicalRows = useMemo(
    () => (pb ? buildStoredPeriodChronologicalRows(pb, invoice, invoice.creditNotes) : []),
    [pb, invoice],
  );
  const colTotals = useMemo(
    () => (pb ? computePeriodStatementColumnTotals(pb, invoice, invoice.creditNotes) : null),
    [pb, invoice],
  );

  const isClientBillView = Boolean(pb && viewMode === 'client_bill' && clientBillModel);
  const closingAmt = colTotals?.closingBalancePaise ?? pb?.closingBalancePaise ?? 0;
  const closingKind = closingBalanceKind(closingAmt);
  const place = invoice.projectLocation || invoice.siteName || '—';

  async function handleCopySummary() {
    setError(null);
    const text = pb
      ? formatPeriodStatementShareText(invoice, company, {
          includeDeferred: isClientBillView ? false : includeDeferred,
          includePayments: isClientBillView ? false : includePayments,
          includeUnbilledAttendance: isClientBillView ? false : includeUnbilledAttendance,
        })
      : [
          company.legalName,
          `Invoice ${invoice.invoiceNumber} — ${invoice.partyName}`,
          `Date: ${formatIsoDate(invoice.invoiceDate)} · Due: ${formatIsoDate(invoice.dueDate)}`,
          `Total: ${formatPaise(invoice.totalPaise)}`,
        ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Statement summary copied for WhatsApp / message sharing.');
    } catch {
      setError('Could not access clipboard. Copy manually or export PDF/Excel instead.');
    }
  }

  function handleDownloadExcel() {
    setError(null);
    const file = isClientBillView
      ? clientBillSheetToXlsx(invoice, company)
      : periodStatementToXlsx(invoice, company);
    triggerBlobDownload(
      new Blob([file.bytes as BlobPart], { type: file.contentType }),
      file.filename,
    );
    setNotice(`Downloaded ${file.filename}.`);
  }

  async function handleDownloadPdf() {
    setExportingPdf(true);
    setError(null);
    try {
      const { blob, filename } = await exportDocumentPdf(company.id, 'invoice', invoice.id, {
        layout: isClientBillView ? 'client_bill' : 'standard',
      });
      triggerBlobDownload(blob, filename);
      setNotice(`Exported ${filename}.`);
      await onShared?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not export Account Statement PDF.');
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleSendEmail() {
    const trimmedTo = emailTo.trim();
    if (!trimmedTo) {
      setError('Enter a recipient email address.');
      return;
    }
    setSendingEmail(true);
    setError(null);
    try {
      const res = await shareInvoiceByEmail(company.id, invoice.id, {
        to: trimmedTo,
        subject: emailSubject.trim() || undefined,
        message: emailNote.trim() || undefined,
        layout: isClientBillView ? 'client_bill' : 'standard',
        includeDeferred: isClientBillView ? false : includeDeferred,
        includePayments: isClientBillView ? false : includePayments,
        includeUnbilledAttendance: isClientBillView ? false : includeUnbilledAttendance,
        includeLabourBreakdown: isClientBillView ? false : includeLabourBreakdown,
      });
      setNotice(`Emailed Account Statement PDF to ${res.to}.`);
      setEmailOpen(false);
      await onShared?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send email.');
    } finally {
      setSendingEmail(false);
    }
  }

  return (
    <>
      {open && (
        <GlobalStyles
          styles={{
            '@media print': {
              'body *': { visibility: 'hidden' },
              '#ledgerworks-share-bill-sheet, #ledgerworks-share-bill-sheet *': {
                visibility: 'visible',
              },
              '#ledgerworks-share-bill-sheet': {
                position: 'fixed',
                left: 0,
                top: 0,
                width: '100%',
              },
            },
          }}
        />
      )}

      <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth aria-labelledby={titleId}>
        <DialogTitle id={titleId} sx={{ '@media print': { display: 'none' } }}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Typography variant="h6" component="span">
              {pb?.periodBillNo
                ? `Share Client Bill — Bill No. ${pb.periodBillNo} (${invoice.invoiceNumber})`
                : `Share Client Bill — ${invoice.invoiceNumber}`}
            </Typography>
            <Chip
              size="small"
              label={invoice.status.toUpperCase()}
              color={invoice.status === 'posted' ? 'success' : 'default'}
            />
          </Stack>
        </DialogTitle>

        <DialogContent dividers>
          <Stack spacing={2.5}>
            {error && (
              <Alert
                severity="error"
                onClose={() => setError(null)}
                sx={{ '@media print': { display: 'none' } }}
              >
                {error}
              </Alert>
            )}

            {/* View Mode Toggle + Appendix visibility toggles (non-print) */}
            {pb && (
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1.5}
                sx={{
                  justifyContent: 'space-between',
                  alignItems: { sm: 'center' },
                  '@media print': { display: 'none' },
                }}
              >
                <ToggleButtonGroup
                  size="small"
                  exclusive
                  value={viewMode}
                  aria-label="Share bill layout"
                  onChange={(_e, next: 'client_bill' | 'detailed' | null) => {
                    if (next) setViewMode(next);
                  }}
                >
                  <ToggleButton value="client_bill">Client Bill (Exact Format)</ToggleButton>
                  <ToggleButton value="detailed">Detailed Ledger</ToggleButton>
                </ToggleButtonGroup>
                <Typography variant="caption" color="text.secondary">
                  {isClientBillView
                    ? 'Clean chronological running balance statement formatted to share with clients.'
                    : 'Includes running balance, cumulative totals, and internal appendices.'}
                </Typography>
              </Stack>
            )}

            {pb && !isClientBillView && (
              <Paper
                variant="outlined"
                sx={{ p: 1.5, bgcolor: 'background.default', '@media print': { display: 'none' } }}
              >
                <Typography
                  variant="caption"
                  color="text.secondary"
                  display="block"
                  sx={{ mb: 0.5 }}
                >
                  Include sections in share preview & email summary
                </Typography>
                <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }}>
                  {pb.deferredItems.length > 0 && (
                    <FormControlLabel
                      control={
                        <Checkbox
                          size="small"
                          checked={includeDeferred}
                          onChange={(e) => setIncludeDeferred(e.target.checked)}
                        />
                      }
                      label={`Not billed / moved to next month (${pb.deferredItems.length})`}
                    />
                  )}
                  {pb.payments.length > 0 && (
                    <FormControlLabel
                      control={
                        <Checkbox
                          size="small"
                          checked={includePayments}
                          onChange={(e) => setIncludePayments(e.target.checked)}
                        />
                      }
                      label={`Payments received (${pb.payments.length})`}
                    />
                  )}
                  {(pb.unbilledAttendance?.length ?? 0) > 0 && (
                    <FormControlLabel
                      control={
                        <Checkbox
                          size="small"
                          checked={includeUnbilledAttendance}
                          onChange={(e) => setIncludeUnbilledAttendance(e.target.checked)}
                        />
                      }
                      label={`Unbilled site work log (${pb.unbilledAttendance?.length ?? 0})`}
                    />
                  )}
                  {(pb.labourBreakdown?.length ?? 0) > 0 && (
                    <FormControlLabel
                      control={
                        <Checkbox
                          size="small"
                          checked={includeLabourBreakdown}
                          onChange={(e) => setIncludeLabourBreakdown(e.target.checked)}
                        />
                      }
                      label={`Labour wage breakdown (${pb.labourBreakdown?.length ?? 0})`}
                    />
                  )}
                </Stack>
              </Paper>
            )}

            {/* Expandable Email to Client Panel */}
            <Collapse in={emailOpen}>
              <Paper variant="outlined" sx={{ p: 2, '@media print': { display: 'none' } }}>
                <Stack spacing={2}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    Email Account Statement PDF to Client
                  </Typography>
                  <Grid container spacing={2}>
                    <Grid size={{ xs: 12, md: 5 }}>
                      <TextField
                        label="Recipient email"
                        type="email"
                        fullWidth
                        size="small"
                        required
                        value={emailTo}
                        onChange={(e) => setEmailTo(e.target.value)}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, md: 7 }}>
                      <TextField
                        label="Subject"
                        fullWidth
                        size="small"
                        value={emailSubject}
                        onChange={(e) => setEmailSubject(e.target.value)}
                      />
                    </Grid>
                    <Grid size={{ xs: 12 }}>
                      <TextField
                        label="Personal note (optional)"
                        fullWidth
                        size="small"
                        multiline
                        minRows={2}
                        value={emailNote}
                        onChange={(e) => setEmailNote(e.target.value)}
                        placeholder="Please find attached the monthly account statement for your review."
                      />
                    </Grid>
                  </Grid>
                  <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
                    <Button size="small" onClick={() => setEmailOpen(false)}>
                      Cancel
                    </Button>
                    <Button
                      variant="contained"
                      size="small"
                      startIcon={
                        sendingEmail ? <CircularProgress size={16} color="inherit" /> : <SendIcon />
                      }
                      disabled={sendingEmail}
                      onClick={handleSendEmail}
                    >
                      Send Email with PDF
                    </Button>
                  </Stack>
                </Stack>
              </Paper>
            </Collapse>

            {/* Printable & Shareable Account Statement Sheet */}
            {isClientBillView && clientBillModel ? (
              <Paper
                id="ledgerworks-share-bill-sheet"
                variant="outlined"
                sx={{
                  p: 3,
                  bgcolor: 'background.paper',
                  '@media print': { border: 'none', boxShadow: 'none', p: 0 },
                }}
              >
                <Stack spacing={2}>
                  <Typography
                    variant="h6"
                    align="center"
                    sx={{ fontWeight: 700, letterSpacing: '0.03em' }}
                  >
                    {clientBillModel.title}
                  </Typography>

                  <Box sx={{ borderTop: 1, borderBottom: 1, borderColor: 'divider', py: 1.5 }}>
                    <Grid container spacing={1}>
                      <Grid size={{ xs: 12, sm: 8 }}>
                        <Typography variant="body2">
                          <strong>CLIENT :</strong> {clientBillModel.clientName}
                        </Typography>
                      </Grid>
                      <Grid size={{ xs: 12, sm: 4 }} sx={{ textAlign: { sm: 'right' } }}>
                        <Typography variant="body2">
                          <strong>DATE :</strong> {clientBillModel.billDate}
                        </Typography>
                      </Grid>
                      <Grid size={{ xs: 12 }}>
                        <Typography variant="body2">
                          <strong>PLACE :</strong> {clientBillModel.place || '—'}
                        </Typography>
                      </Grid>
                      <Grid size={{ xs: 12 }}>
                        <Typography variant="body2">
                          <strong>CONSULTANT :</strong> {clientBillModel.consultant}
                        </Typography>
                      </Grid>
                      <Grid size={{ xs: 12 }}>
                        <Typography variant="body2">
                          <strong>PROJECT :</strong> {clientBillModel.projectName || '—'}
                        </Typography>
                      </Grid>
                    </Grid>
                  </Box>

                  <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: -1 }}>
                    Chronological Running Balance
                  </Typography>

                  <TableContainer component={Paper} variant="outlined">
                    <Table size="small" aria-label="Exact client account statement bill">
                      <TableHead>
                        <TableRow sx={{ bgcolor: 'action.hover' }}>
                          <TableCell sx={{ fontWeight: 700, width: 64 }}>SL NO</TableCell>
                          <TableCell sx={{ fontWeight: 700, width: 108 }}>DATE</TableCell>
                          <TableCell sx={{ fontWeight: 700 }}>PARTICULARS</TableCell>
                          <TableCell sx={{ fontWeight: 700, width: 104 }}>QTY</TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700, width: 120 }}>
                            DEBIT (+)
                          </TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700, width: 120 }}>
                            CREDIT (-)
                          </TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700, width: 140 }}>
                            RUNNING BALANCE
                          </TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {clientBillModel.rows.map((row) => (
                          <TableRow
                            key={`${row.slNo}-${row.kind}`}
                            sx={row.kind === 'opening' ? { bgcolor: 'action.hover' } : undefined}
                          >
                            <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              {row.slNo}
                            </TableCell>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>{row.date}</TableCell>
                            <TableCell
                              sx={row.kind === 'opening' ? { fontWeight: 600 } : undefined}
                            >
                              {row.particulars}
                            </TableCell>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>{row.qty || ''}</TableCell>
                            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              {row.debitPaise > 0 ? formatPaise(row.debitPaise) : ''}
                            </TableCell>
                            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              {row.creditPaise > 0 ? formatPaise(row.creditPaise) : ''}
                            </TableCell>
                            <TableCell
                              align="right"
                              sx={{
                                fontVariantNumeric: 'tabular-nums',
                                fontWeight: 600,
                                color:
                                  row.runningBalancePaise < 0 ? 'success.main' : 'text.primary',
                              }}
                            >
                              {row.runningBalancePaise < 0
                                ? `-${formatPaise(Math.abs(row.runningBalancePaise))}`
                                : formatPaise(row.runningBalancePaise)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                      <TableFooter>
                        {clientBillModel.cpRow && (
                          <TableRow>
                            <TableCell colSpan={2} />
                            <TableCell sx={{ fontWeight: 700, color: 'text.primary' }}>
                              {clientBillModel.cpRow.label}
                            </TableCell>
                            <TableCell
                              sx={{ fontVariantNumeric: 'tabular-nums', color: 'text.primary' }}
                            >
                              {formatPaise(clientBillModel.cpRow.basePaise)}
                            </TableCell>
                            <TableCell
                              align="right"
                              sx={{
                                fontWeight: 700,
                                fontVariantNumeric: 'tabular-nums',
                                color: 'text.primary',
                              }}
                            >
                              {formatPaise(clientBillModel.cpRow.profitPaise)}
                            </TableCell>
                            <TableCell />
                            <TableCell
                              align="right"
                              sx={{
                                fontWeight: 700,
                                fontVariantNumeric: 'tabular-nums',
                                color: 'text.primary',
                              }}
                            >
                              {clientBillModel.cpRunningBalancePaise < 0
                                ? `-${formatPaise(Math.abs(clientBillModel.cpRunningBalancePaise))}`
                                : formatPaise(clientBillModel.cpRunningBalancePaise)}
                            </TableCell>
                          </TableRow>
                        )}
                        {/* GST row hidden — tax features disabled */}
                        <TableRow sx={{ bgcolor: 'action.hover' }}>
                          <TableCell colSpan={2} />
                          <TableCell sx={{ fontWeight: 700, color: 'text.primary' }}>
                            TOTAL :
                          </TableCell>
                          <TableCell />
                          <TableCell
                            align="right"
                            sx={{
                              fontWeight: 700,
                              fontVariantNumeric: 'tabular-nums',
                              color: 'text.primary',
                            }}
                          >
                            {formatPaise(clientBillModel.totalDebitPaise)}
                          </TableCell>
                          <TableCell
                            align="right"
                            sx={{
                              fontWeight: 700,
                              fontVariantNumeric: 'tabular-nums',
                              color: 'text.primary',
                            }}
                          >
                            {formatPaise(clientBillModel.totalCreditPaise)}
                          </TableCell>
                          <TableCell
                            align="right"
                            sx={{
                              fontWeight: 700,
                              fontVariantNumeric: 'tabular-nums',
                              color: 'text.primary',
                            }}
                          >
                            {clientBillModel.closingBalancePaise < 0
                              ? `-${formatPaise(Math.abs(clientBillModel.closingBalancePaise))}`
                              : formatPaise(clientBillModel.closingBalancePaise)}
                          </TableCell>
                        </TableRow>
                        <TableRow sx={{ bgcolor: 'action.hover' }}>
                          <TableCell colSpan={2} />
                          <TableCell sx={{ fontWeight: 700, color: 'text.primary' }}>
                            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                              <span>CLOSING BALANCE :</span>
                              <Chip
                                size="small"
                                variant="outlined"
                                color={
                                  closingBalanceKind(clientBillModel.closingBalancePaise) ===
                                  'negative'
                                    ? 'success'
                                    : closingBalanceKind(clientBillModel.closingBalancePaise) ===
                                        'positive'
                                      ? 'primary'
                                      : 'default'
                                }
                                label={clientBillModel.closingStatusLabel}
                                sx={{ '@media print': { display: 'none' } }}
                              />
                            </Stack>
                          </TableCell>
                          <TableCell colSpan={3} />
                          <TableCell
                            align="right"
                            sx={{
                              fontWeight: 700,
                              fontVariantNumeric: 'tabular-nums',
                              color:
                                closingBalanceKind(clientBillModel.closingBalancePaise) ===
                                'negative'
                                  ? 'success.main'
                                  : closingBalanceKind(clientBillModel.closingBalancePaise) ===
                                      'positive'
                                    ? 'primary.main'
                                    : 'text.primary',
                            }}
                          >
                            {clientBillModel.closingBalancePaise < 0
                              ? `-${formatPaise(Math.abs(clientBillModel.closingBalancePaise))}`
                              : formatPaise(clientBillModel.closingBalancePaise)}
                          </TableCell>
                        </TableRow>
                      </TableFooter>
                    </Table>
                  </TableContainer>
                </Stack>
              </Paper>
            ) : (
              <Paper
                id="ledgerworks-share-bill-sheet"
                variant="outlined"
                sx={{
                  p: 3,
                  bgcolor: 'background.paper',
                  '@media print': { border: 'none', boxShadow: 'none', p: 0 },
                }}
              >
                <Stack spacing={2.5}>
                  {/* Company Letterhead & Statement Title */}
                  <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={2}
                    sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
                  >
                    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                      {template?.logoDataUrl && (
                        <Box
                          component="img"
                          src={template.logoDataUrl}
                          alt={`${company.legalName} logo`}
                          sx={{ maxHeight: 52, maxWidth: 130, objectFit: 'contain' }}
                        />
                      )}
                      <Box>
                        <Typography variant="h6" sx={{ fontWeight: 700 }}>
                          {company.legalName}
                        </Typography>
                        {/* Company GSTIN hidden — tax features disabled */}
                        {template?.headerNote && (
                          <Typography variant="body2" color="text.secondary">
                            {template.headerNote}
                          </Typography>
                        )}
                      </Box>
                    </Stack>

                    <Box sx={{ textAlign: { xs: 'left', sm: 'right' } }}>
                      <Typography variant="h6" sx={{ fontWeight: 700, letterSpacing: '0.03em' }}>
                        {pb?.periodBillNo
                          ? `ACCOUNT STATEMENT — BILL NO. ${pb.periodBillNo}`
                          : pb
                            ? 'ACCOUNT STATEMENT'
                            : 'INVOICE'}
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        Invoice Ref: {invoice.invoiceNumber}
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        Bill Date: {formatIsoDate(invoice.invoiceDate)} · Due:{' '}
                        {formatIsoDate(invoice.dueDate)}
                      </Typography>
                    </Box>
                  </Stack>

                  <Divider />

                  {/* Account Statement Metadata Header */}
                  <Grid container spacing={2}>
                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Client
                      </Typography>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {invoice.partyName}
                      </Typography>
                      {/* Customer GSTIN hidden — tax features disabled */}
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Place
                      </Typography>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {place}
                      </Typography>
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Project
                      </Typography>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {invoice.projectName ?? '—'}
                      </Typography>
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Consultant
                      </Typography>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {company.legalName}
                      </Typography>
                    </Grid>
                    {pb && (
                      <>
                        <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                          <Typography variant="caption" color="text.secondary" display="block">
                            Billing Period
                          </Typography>
                          <Typography variant="body2">
                            {formatIsoDate(pb.periodFrom)} to {formatIsoDate(pb.periodTo)}
                          </Typography>
                        </Grid>
                        <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                          <Typography variant="caption" color="text.secondary" display="block">
                            C/P (Contractor Profit)
                          </Typography>
                          <Typography variant="body2">
                            {formatCpProfitLabel(
                              pb.profitMode,
                              pb.totalProfitType,
                              pb.effectiveProfitRateBp,
                              pb.baseBilledPaise,
                            )}{' '}
                            ({formatPaise(pb.profitPaise)})
                          </Typography>
                        </Grid>
                        <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                          <Typography variant="caption" color="text.secondary" display="block">
                            Status
                          </Typography>
                          <Typography variant="body2">{invoice.status}</Typography>
                        </Grid>
                      </>
                    )}
                  </Grid>

                  {/* Main Chronological Account Statement Table */}
                  {pb ? (
                    <>
                      <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: -1.5 }}>
                        Chronological Running Balance
                      </Typography>
                      <TableContainer component={Paper} variant="outlined">
                        <Table size="small" aria-label="Account statement chronological ledger">
                          <TableHead>
                            <TableRow sx={{ bgcolor: 'action.hover' }}>
                              <TableCell sx={{ width: 64 }}>Sl. No.</TableCell>
                              <TableCell>Date</TableCell>
                              <TableCell>Particulars</TableCell>
                              <TableCell>Qty / Unit</TableCell>
                              <TableCell align="right">Debit (+)</TableCell>
                              <TableCell align="right">Credit (-)</TableCell>
                              <TableCell align="right">Running Balance</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {chronologicalRows.map((row, idx) => {
                              const isSummaryRow =
                                row.kind === 'opening' ||
                                row.kind === 'profit' ||
                                row.kind === 'tax';
                              return (
                                <TableRow
                                  key={`${row.kind}-${row.date}-${idx}`}
                                  sx={isSummaryRow ? { bgcolor: 'action.hover' } : undefined}
                                >
                                  <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                    {row.slNo !== null ? String(row.slNo) : '—'}
                                  </TableCell>
                                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                    {formatIsoDate(row.date)}
                                  </TableCell>
                                  <TableCell sx={isSummaryRow ? { fontWeight: 600 } : undefined}>
                                    {row.label}
                                  </TableCell>
                                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                    {row.quantityLabel || ''}
                                  </TableCell>
                                  <TableCell
                                    align="right"
                                    sx={{ fontVariantNumeric: 'tabular-nums' }}
                                  >
                                    {row.debitPaise > 0 ? formatPaise(row.debitPaise) : '—'}
                                  </TableCell>
                                  <TableCell
                                    align="right"
                                    sx={{ fontVariantNumeric: 'tabular-nums' }}
                                  >
                                    {row.creditPaise > 0 ? formatPaise(row.creditPaise) : '—'}
                                  </TableCell>
                                  <TableCell
                                    align="right"
                                    sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}
                                  >
                                    {row.runningBalancePaise < 0
                                      ? `-${formatPaise(Math.abs(row.runningBalancePaise))}`
                                      : formatPaise(row.runningBalancePaise)}
                                  </TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                          {colTotals && (
                            <TableFooter>
                              <TableRow sx={{ bgcolor: 'action.hover' }}>
                                <TableCell
                                  colSpan={4}
                                  sx={{ fontWeight: 700, color: 'text.primary' }}
                                >
                                  TOTAL
                                </TableCell>
                                <TableCell
                                  align="right"
                                  sx={{
                                    fontWeight: 700,
                                    color: 'text.primary',
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  {formatPaise(colTotals.totalDebitPaise)}
                                </TableCell>
                                <TableCell
                                  align="right"
                                  sx={{
                                    fontWeight: 700,
                                    color: 'text.primary',
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  {formatPaise(colTotals.totalCreditPaise)}
                                </TableCell>
                                <TableCell
                                  align="right"
                                  sx={{
                                    fontWeight: 700,
                                    color: 'text.primary',
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  {colTotals.closingBalancePaise < 0
                                    ? `-${formatPaise(Math.abs(colTotals.closingBalancePaise))}`
                                    : formatPaise(colTotals.closingBalancePaise)}
                                </TableCell>
                              </TableRow>
                            </TableFooter>
                          )}
                        </Table>
                      </TableContainer>
                    </>
                  ) : (
                    <TableContainer component={Paper} variant="outlined">
                      <Table size="small" aria-label="Invoice lines">
                        <TableHead>
                          <TableRow sx={{ bgcolor: 'action.hover' }}>
                            <TableCell>#</TableCell>
                            <TableCell>Description</TableCell>
                            <TableCell align="right">Qty</TableCell>
                            <TableCell align="right">Rate</TableCell>
                            {/* Tax column hidden — tax features disabled */}
                            <TableCell align="right">Total</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {invoice.lines.map((line) => (
                            <TableRow key={line.lineNo}>
                              <TableCell>{line.lineNo}</TableCell>
                              <TableCell>{line.description}</TableCell>
                              <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                {formatQuantityCompact(line.quantityMilli)}
                              </TableCell>
                              <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                {formatPaise(line.ratePaise)}
                              </TableCell>
                              <TableCell
                                align="right"
                                sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}
                              >
                                {formatPaise(line.amountPaise)}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  )}

                  {/* Reconciliation Summary + Cumulative Project-to-Date */}
                  {pb && (
                    <Grid container spacing={2}>
                      <Grid size={{ xs: 12, md: 6 }}>
                        <TableContainer component={Paper} variant="outlined">
                          <Table size="small" aria-label="Cumulative project to date">
                            <TableHead>
                              <TableRow sx={{ bgcolor: 'action.hover' }}>
                                <TableCell colSpan={2} sx={{ fontWeight: 700 }}>
                                  Cumulative Project-to-Date Totals
                                </TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              <TableRow>
                                <TableCell>Total Billed to Date</TableCell>
                                <TableCell
                                  align="right"
                                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {formatPaise(
                                    pb.cumulativeBilledPaise ?? pb.amountBilledTotalPaise,
                                  )}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Total Received / Credits to Date</TableCell>
                                <TableCell
                                  align="right"
                                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {formatPaise(
                                    pb.cumulativeReceivedPaise ??
                                      pb.advanceAdjustedPaise + (colTotals?.creditNotesPaise ?? 0),
                                  )}
                                </TableCell>
                              </TableRow>
                              <TableRow sx={{ bgcolor: 'action.hover' }}>
                                <TableCell sx={{ fontWeight: 700 }}>
                                  Cumulative Net Balance
                                </TableCell>
                                <TableCell
                                  align="right"
                                  sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {(pb.cumulativeNetBalancePaise ?? closingAmt) < 0
                                    ? `-${formatPaise(Math.abs(pb.cumulativeNetBalancePaise ?? closingAmt))}`
                                    : formatPaise(pb.cumulativeNetBalancePaise ?? closingAmt)}
                                </TableCell>
                              </TableRow>
                            </TableBody>
                          </Table>
                        </TableContainer>
                      </Grid>
                      <Grid size={{ xs: 12, md: 6 }}>
                        <TableContainer component={Paper} variant="outlined">
                          <Table size="small" aria-label="Bill statement reconciliation">
                            <TableBody>
                              <TableRow>
                                <TableCell>Opening Balance (Prior Period)</TableCell>
                                <TableCell
                                  align="right"
                                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {pb.openingBalancePaise < 0
                                    ? `-${formatPaise(Math.abs(pb.openingBalancePaise))}`
                                    : formatPaise(pb.openingBalancePaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Base Billed Work & Costs</TableCell>
                                <TableCell
                                  align="right"
                                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {formatPaise(pb.baseBilledPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>C/P (Contractor Profit)</TableCell>
                                <TableCell
                                  align="right"
                                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {formatPaise(pb.profitPaise)}
                                </TableCell>
                              </TableRow>
                              {/* GST row hidden — tax features disabled */}
                              <TableRow>
                                <TableCell>Amount Billed (Total)</TableCell>
                                <TableCell
                                  align="right"
                                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {formatPaise(pb.amountBilledTotalPaise)}
                                </TableCell>
                              </TableRow>
                              <TableRow>
                                <TableCell>Interim Client Payments Adjusted</TableCell>
                                <TableCell
                                  align="right"
                                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {formatPaise(pb.advanceAdjustedPaise)}
                                </TableCell>
                              </TableRow>
                              {(colTotals?.creditNotesPaise ?? 0) > 0 && (
                                <TableRow>
                                  <TableCell>Credit Notes</TableCell>
                                  <TableCell
                                    align="right"
                                    sx={{ fontVariantNumeric: 'tabular-nums' }}
                                  >
                                    {formatPaise(colTotals?.creditNotesPaise ?? 0)}
                                  </TableCell>
                                </TableRow>
                              )}
                              <TableRow sx={{ bgcolor: 'action.hover' }}>
                                <TableCell sx={{ fontWeight: 700 }}>
                                  {closingBalanceLabel(closingAmt)}
                                </TableCell>
                                <TableCell
                                  align="right"
                                  sx={{
                                    fontWeight: 700,
                                    fontVariantNumeric: 'tabular-nums',
                                    color:
                                      closingKind === 'negative'
                                        ? 'success.main'
                                        : closingKind === 'positive'
                                          ? 'primary.main'
                                          : 'text.primary',
                                  }}
                                >
                                  {closingAmt < 0
                                    ? `-${formatPaise(Math.abs(closingAmt))}`
                                    : formatPaise(closingAmt)}
                                </TableCell>
                              </TableRow>
                            </TableBody>
                          </Table>
                        </TableContainer>
                      </Grid>
                    </Grid>
                  )}

                  {/* Appendices */}
                  {pb && includeDeferred && pb.deferredItems.length > 0 && (
                    <Box>
                      <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
                        Not Billed — Moved to Next Month ({formatPaise(pb.amountNotBilledPaise)})
                      </Typography>
                      <TableContainer component={Paper} variant="outlined">
                        <Table size="small" aria-label="Not billed moved to next month">
                          <TableHead>
                            <TableRow sx={{ bgcolor: 'action.hover' }}>
                              <TableCell>Date</TableCell>
                              <TableCell>Category</TableCell>
                              <TableCell>Particulars</TableCell>
                              <TableCell>Qty / Unit</TableCell>
                              <TableCell>Next Month Note</TableCell>
                              <TableCell align="right">Amount</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {pb.deferredItems.map((item) => (
                              <TableRow key={item.id}>
                                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                  {formatIsoDate(item.entryDate)}
                                </TableCell>
                                <TableCell>{item.categoryLabel}</TableCell>
                                <TableCell>{item.description}</TableCell>
                                <TableCell>{item.quantityLabel || ''}</TableCell>
                                <TableCell>{item.deferralNote || 'Moved to next month'}</TableCell>
                                <TableCell
                                  align="right"
                                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {formatPaise(item.baseAmountPaise)}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </TableContainer>
                    </Box>
                  )}

                  {pb && includePayments && pb.payments.length > 0 && (
                    <Box>
                      <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
                        Interim Client Payments Received
                      </Typography>
                      <TableContainer component={Paper} variant="outlined">
                        <Table size="small" aria-label="Interim client payments received">
                          <TableHead>
                            <TableRow sx={{ bgcolor: 'action.hover' }}>
                              <TableCell>Date</TableCell>
                              <TableCell>Voucher / Reference</TableCell>
                              <TableCell>Mode</TableCell>
                              <TableCell align="right">Applied Amount</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {pb.payments.map((pay) => (
                              <TableRow key={pay.id}>
                                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                  {formatIsoDate(pay.receiptDate)}
                                </TableCell>
                                <TableCell>
                                  {pay.voucherNumber || pay.reference || 'Receipt'}
                                </TableCell>
                                <TableCell>{paymentModeLabel(pay.mode as PaymentMode)}</TableCell>
                                <TableCell
                                  align="right"
                                  sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}
                                >
                                  {formatPaise(pay.appliedPaise)}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </TableContainer>
                    </Box>
                  )}

                  {pb && includeUnbilledAttendance && (pb.unbilledAttendance?.length ?? 0) > 0 && (
                    <Box>
                      <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
                        Unbilled Site Work / Attendance Log (During Period)
                      </Typography>
                      <TableContainer component={Paper} variant="outlined">
                        <Table size="small" aria-label="Unbilled site work attendance log">
                          <TableHead>
                            <TableRow sx={{ bgcolor: 'action.hover' }}>
                              <TableCell>Date</TableCell>
                              <TableCell>Activity</TableCell>
                              <TableCell>Contractor</TableCell>
                              <TableCell>Qty / Unit</TableCell>
                              <TableCell align="right">Hours</TableCell>
                              <TableCell>Notes</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {(pb.unbilledAttendance ?? []).map((att) => (
                              <TableRow key={att.id}>
                                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                  {formatIsoDate(att.workDate)}
                                </TableCell>
                                <TableCell>{att.activity}</TableCell>
                                <TableCell>{att.contractorName}</TableCell>
                                <TableCell>{att.quantityLabel}</TableCell>
                                <TableCell
                                  align="right"
                                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {att.hoursCenti > 0
                                    ? formatQuantityCompact(att.hoursCenti * 10)
                                    : '—'}
                                </TableCell>
                                <TableCell>{att.notes || '—'}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </TableContainer>
                    </Box>
                  )}

                  {pb && includeLabourBreakdown && (pb.labourBreakdown?.length ?? 0) > 0 && (
                    <Box>
                      <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
                        Labour Attendance & Wage Breakdown
                      </Typography>
                      <TableContainer component={Paper} variant="outlined">
                        <Table size="small" aria-label="Labour attendance and wage breakdown">
                          <TableHead>
                            <TableRow sx={{ bgcolor: 'action.hover' }}>
                              <TableCell>Date</TableCell>
                              <TableCell>Contractor</TableCell>
                              <TableCell>Activity</TableCell>
                              <TableCell>Qty / Unit</TableCell>
                              <TableCell align="right">Amount</TableCell>
                              <TableCell>Notes</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {(pb.labourBreakdown ?? []).map((row) => (
                              <TableRow key={row.id}>
                                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                  {formatIsoDate(row.workDate)}
                                </TableCell>
                                <TableCell>{row.contractorName}</TableCell>
                                <TableCell>{row.activity}</TableCell>
                                <TableCell>{row.quantityLabel}</TableCell>
                                <TableCell
                                  align="right"
                                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {formatPaise(row.amountPaise)}
                                </TableCell>
                                <TableCell>{row.notes || '—'}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </TableContainer>
                    </Box>
                  )}

                  {/* Notes / Remarks & Bank Details */}
                  {(invoice.narration.trim() || bankDetails.length > 0) && (
                    <Grid container spacing={2}>
                      {invoice.narration.trim() && (
                        <Grid size={{ xs: 12, md: bankDetails.length > 0 ? 6 : 12 }}>
                          <Typography variant="caption" color="text.secondary" display="block">
                            Statement Notes / Remarks
                          </Typography>
                          <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
                            {invoice.narration}
                          </Typography>
                        </Grid>
                      )}
                      {bankDetails.length > 0 && (
                        <Grid size={{ xs: 12, md: invoice.narration.trim() ? 6 : 12 }}>
                          <Typography variant="caption" color="text.secondary" display="block">
                            Bank Details
                          </Typography>
                          {bankDetails.map((line) => (
                            <Typography key={line} variant="body2">
                              {line}
                            </Typography>
                          ))}
                        </Grid>
                      )}
                    </Grid>
                  )}
                </Stack>
              </Paper>
            )}
          </Stack>
        </DialogContent>

        <DialogActions sx={{ flexWrap: 'wrap', gap: 1, '@media print': { display: 'none' } }}>
          <Button startIcon={<ContentCopyIcon />} onClick={handleCopySummary}>
            Copy Summary
          </Button>
          {canExport && (
            <>
              <Button startIcon={<TableViewOutlinedIcon />} onClick={handleDownloadExcel}>
                Download Excel
              </Button>
              <Button
                startIcon={exportingPdf ? <CircularProgress size={16} /> : <PictureAsPdfIcon />}
                disabled={exportingPdf}
                onClick={handleDownloadPdf}
              >
                Download PDF
              </Button>
              <Button startIcon={<PrintIcon />} onClick={() => window.print()}>
                Print
              </Button>
              <Button
                variant={emailOpen ? 'contained' : 'outlined'}
                startIcon={<EmailIcon />}
                onClick={() => setEmailOpen((prev) => !prev)}
              >
                Email to Client
              </Button>
            </>
          )}
          <Button onClick={onClose}>Close</Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </>
  );
}
