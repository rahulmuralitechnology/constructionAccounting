import { useState } from 'react';
import { Link as RouterLink } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Divider from '@mui/material/Divider';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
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
import Typography from '@mui/material/Typography';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import PrintIcon from '@mui/icons-material/Print';
import ShareIcon from '@mui/icons-material/Share';
import TableViewOutlinedIcon from '@mui/icons-material/TableViewOutlined';
import {
  buildStoredPeriodChronologicalRows,
  can,
  clientBillSheetToXlsx,
  closingBalanceKind,
  closingBalanceLabel,
  computePeriodStatementColumnTotals,
  formatBillingMarkupRate,
  formatCpProfitLabel,
  formatIsoDate,
  formatPaise,
  formatPeriodProfitLabel,
  formatQuantityCompact,
  paymentModeLabel,
  type CompanySummary,
  type DocumentTemplate,
  type Invoice,
  type PaymentMode,
} from '@ledgerworks/domain';
import { ApiError, exportDocumentPdf, triggerBlobDownload } from '../../api';
import { ShareClientBillDialog } from './ShareClientBillDialog';

export function PeriodBillingStatementSection({
  companyId,
  company,
  invoice,
  template,
  bankDetails,
  onShared,
  onOpenShare,
}: {
  companyId: string;
  company?: CompanySummary;
  invoice: Invoice;
  template?: DocumentTemplate | null;
  bankDetails?: readonly string[];
  onShared?: () => void | Promise<void>;
  onOpenShare?: () => void;
}) {
  const [localShareOpen, setLocalShareOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);
  const pb = invoice.periodBilling;
  if (!pb) return null;

  const chronologicalRows = buildStoredPeriodChronologicalRows(pb, invoice, invoice.creditNotes);
  const colTotals = computePeriodStatementColumnTotals(pb, invoice, invoice.creditNotes);
  const canExport = !company || can(company.role, 'accounting', 'export');
  const place = invoice.projectLocation || invoice.siteName || '—';

  function handleDownloadExcel() {
    const file = clientBillSheetToXlsx(invoice, {
      code: company?.code ?? '',
      legalName: company?.legalName ?? '',
    });
    triggerBlobDownload(
      new Blob([file.bytes as BlobPart], { type: file.contentType }),
      file.filename,
    );
  }

  async function handleDownloadChronologicalPdf() {
    setExportingPdf(true);
    setPdfError(null);
    try {
      const { blob, filename } = await exportDocumentPdf(companyId, 'invoice', invoice.id, {
        layout: 'client_bill',
      });
      triggerBlobDownload(blob, filename);
      setPdfNotice(`Exported ${filename}.`);
      await onShared?.();
    } catch (err) {
      setPdfError(
        err instanceof ApiError
          ? err.message
          : 'Could not export Chronological Running Balance PDF.',
      );
    } finally {
      setExportingPdf(false);
    }
  }

  return (
    <Stack spacing={3} component="section" aria-label="Project period billing statement">
      <Paper variant="outlined" sx={{ p: 3 }}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1}
          sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, mb: 2 }}
        >
          <Box>
            <Typography variant="h6" component="h2">
              {pb.periodBillNo
                ? `Account Statement — Bill No. ${pb.periodBillNo}`
                : 'Account Statement'}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Period {formatIsoDate(pb.periodFrom)} to {formatIsoDate(pb.periodTo)} ·{' '}
              {formatCpProfitLabel(
                pb.profitMode,
                pb.totalProfitType,
                pb.effectiveProfitRateBp,
                pb.baseBilledPaise,
              )}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            {(onOpenShare || company) && (
              <Button
                variant="contained"
                size="small"
                startIcon={<ShareIcon />}
                onClick={() => {
                  if (onOpenShare) {
                    onOpenShare();
                  } else {
                    setLocalShareOpen(true);
                  }
                }}
              >
                Share Client Bill
              </Button>
            )}
            {canExport && (
              <Button
                variant="outlined"
                size="small"
                startIcon={<TableViewOutlinedIcon />}
                onClick={handleDownloadExcel}
              >
                Download Excel
              </Button>
            )}
            {invoice.projectId && (
              <Link
                component={RouterLink}
                to={`/c/${companyId}/projects/${invoice.projectId}?tab=billing`}
                variant="body2"
              >
                Open project billing
              </Link>
            )}
          </Stack>
        </Stack>

        <Grid container spacing={2} sx={{ mb: 2 }}>
          <Grid size={{ xs: 6, sm: 4, md: 2 }}>
            <Typography variant="caption" color="text.secondary" display="block">
              Bill No.
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {pb.periodBillNo ? `Bill No. ${pb.periodBillNo}` : invoice.invoiceNumber}
            </Typography>
          </Grid>
          <Grid size={{ xs: 6, sm: 4, md: 3 }}>
            <Typography variant="caption" color="text.secondary" display="block">
              Client
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {invoice.partyName}
            </Typography>
          </Grid>
          <Grid size={{ xs: 6, sm: 4, md: 2 }}>
            <Typography variant="caption" color="text.secondary" display="block">
              Place
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {place}
            </Typography>
          </Grid>
          <Grid size={{ xs: 6, sm: 4, md: 3 }}>
            <Typography variant="caption" color="text.secondary" display="block">
              Consultant
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {company?.legalName || '—'}
            </Typography>
          </Grid>
          <Grid size={{ xs: 12, sm: 8, md: 2 }}>
            <Typography variant="caption" color="text.secondary" display="block">
              Project
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {invoice.projectName || '—'}
            </Typography>
          </Grid>
        </Grid>

        <Divider sx={{ mb: 2 }} />

        <Grid container spacing={2}>
          <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
            <Typography variant="caption" color="text.secondary" component="p">
              Total this month bill
            </Typography>
            <Typography
              variant="h6"
              fontWeight={700}
              sx={{ fontVariantNumeric: 'tabular-nums' }}
              aria-label="Statement amount billed"
            >
              {formatPaise(pb.baseBilledPaise)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              + Profit {formatPaise(pb.profitPaise)} (
              {formatBillingMarkupRate(pb.effectiveProfitRateBp)})
            </Typography>
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
            <Typography variant="caption" color="text.secondary" component="p">
              Opening balance (±)
            </Typography>
            <Typography
              variant="h6"
              fontWeight={700}
              color={
                pb.openingBalancePaise < 0
                  ? 'success.main'
                  : pb.openingBalancePaise > 0
                    ? 'text.primary'
                    : 'text.secondary'
              }
              sx={{ fontVariantNumeric: 'tabular-nums' }}
              aria-label="Statement opening balance"
            >
              {formatPaise(pb.openingBalancePaise)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Carried from prior month
            </Typography>
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
            <Typography variant="caption" color="text.secondary" component="p">
              Total amount
            </Typography>
            <Typography
              variant="h6"
              fontWeight={700}
              sx={{ fontVariantNumeric: 'tabular-nums' }}
              aria-label="Statement total amount with opening balance"
            >
              {formatPaise(pb.totalAmountWithOpeningPaise)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              This month bill + Profit ± Opening
            </Typography>
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
            <Typography variant="caption" color="text.secondary" component="p">
              Less: Received amount
            </Typography>
            <Typography
              variant="h6"
              fontWeight={700}
              sx={{ fontVariantNumeric: 'tabular-nums' }}
              aria-label="Statement client payments"
            >
              {formatPaise(pb.advanceAdjustedPaise)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {pb.payments.length} interim {pb.payments.length === 1 ? 'receipt' : 'receipts'}
            </Typography>
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
            <Typography variant="caption" color="text.secondary" component="p">
              Closing / Next month opening ({closingBalanceLabel(pb.closingBalancePaise)})
            </Typography>
            <Typography
              variant="h6"
              fontWeight={700}
              color={
                closingBalanceKind(pb.closingBalancePaise) === 'negative'
                  ? 'success.main'
                  : closingBalanceKind(pb.closingBalancePaise) === 'positive'
                    ? 'primary.main'
                    : 'text.primary'
              }
              sx={{ fontVariantNumeric: 'tabular-nums' }}
              aria-label="Statement closing balance"
            >
              {formatPaise(pb.closingBalancePaise)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Total amount − Received amount
            </Typography>
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
            <Typography variant="caption" color="text.secondary" component="p">
              Amount not billed (next period)
            </Typography>
            <Typography
              variant="h6"
              fontWeight={700}
              color="warning.main"
              sx={{ fontVariantNumeric: 'tabular-nums' }}
              aria-label="Statement amount not billed"
            >
              {formatPaise(pb.amountNotBilledPaise)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {pb.deferredItems.length} {pb.deferredItems.length === 1 ? 'entry' : 'entries'} moved
              to next month
            </Typography>
          </Grid>
        </Grid>

        {(pb.cumulativeBilledPaise !== undefined || pb.cumulativeReceivedPaise !== undefined) && (
          <Box sx={{ mt: 2, pt: 1.5, borderTop: 1, borderColor: 'divider' }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2.5} sx={{ flexWrap: 'wrap' }}>
              <Typography variant="body2" color="text.secondary">
                <strong>Cumulative billed to date:</strong>{' '}
                {formatPaise(pb.cumulativeBilledPaise ?? pb.amountBilledTotalPaise)}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                <strong>Cumulative received / credits to date:</strong>{' '}
                {formatPaise(
                  pb.cumulativeReceivedPaise ??
                    pb.advanceAdjustedPaise + colTotals.creditNotesPaise,
                )}
              </Typography>
              <Typography variant="body2" color="text.primary">
                <strong>Cumulative net balance:</strong>{' '}
                {formatPaise(pb.cumulativeNetBalancePaise ?? colTotals.closingBalancePaise)}
              </Typography>
            </Stack>
          </Box>
        )}
      </Paper>

      {chronologicalRows.length > 0 && (
        <Paper variant="outlined">
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1}
            sx={{
              px: 2.5,
              py: 1.5,
              borderBottom: 1,
              borderColor: 'divider',
              justifyContent: 'space-between',
              alignItems: { sm: 'center' },
            }}
          >
            <Typography variant="subtitle1" fontWeight={600}>
              Chronological running balance
            </Typography>
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
              {canExport && (
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={exportingPdf ? <CircularProgress size={16} /> : <PictureAsPdfIcon />}
                  disabled={exportingPdf}
                  onClick={() => void handleDownloadChronologicalPdf()}
                >
                  Download PDF
                </Button>
              )}
              {(onOpenShare || company) && (
                <Button
                  variant="contained"
                  size="small"
                  startIcon={<PrintIcon />}
                  onClick={() => {
                    if (onOpenShare) {
                      onOpenShare();
                    } else {
                      setLocalShareOpen(true);
                    }
                  }}
                >
                  Print / Share
                </Button>
              )}
            </Stack>
          </Stack>
          {pdfError && (
            <Alert severity="error" onClose={() => setPdfError(null)} sx={{ mx: 2.5, mt: 1.5 }}>
              {pdfError}
            </Alert>
          )}
          <TableContainer>
            <Table size="small" aria-label="Chronological running balance">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ width: 64 }}>Sl. No.</TableCell>
                  <TableCell>Date</TableCell>
                  <TableCell>Particulars</TableCell>
                  <TableCell>Qty / Unit</TableCell>
                  <TableCell>Reference</TableCell>
                  <TableCell align="right">This month bill (+)</TableCell>
                  <TableCell align="right">Received amount (-)</TableCell>
                  <TableCell align="right">Running balance</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {chronologicalRows.map((row) => (
                  <TableRow key={row.key}>
                    <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {row.slNo !== null ? row.slNo : '—'}
                    </TableCell>
                    <TableCell>{formatIsoDate(row.date)}</TableCell>
                    <TableCell>{row.label}</TableCell>
                    <TableCell>{row.quantityLabel || ''}</TableCell>
                    <TableCell>{row.categoryOrRef}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {row.debitPaise > 0 ? formatPaise(row.debitPaise) : '—'}
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {row.creditPaise > 0 ? formatPaise(row.creditPaise) : '—'}
                    </TableCell>
                    <TableCell
                      align="right"
                      sx={{
                        fontVariantNumeric: 'tabular-nums',
                        fontWeight: 600,
                        color: row.runningBalancePaise < 0 ? 'success.main' : 'text.primary',
                      }}
                    >
                      {formatPaise(row.runningBalancePaise)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow sx={{ bgcolor: 'action.hover' }}>
                  <TableCell colSpan={5} sx={{ fontWeight: 700, color: 'text.primary' }}>
                    TOTAL
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontVariantNumeric: 'tabular-nums',
                      fontWeight: 700,
                      color: 'text.primary',
                    }}
                  >
                    {formatPaise(colTotals.totalDebitPaise)}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontVariantNumeric: 'tabular-nums',
                      fontWeight: 700,
                      color: 'text.primary',
                    }}
                  >
                    {formatPaise(colTotals.totalCreditPaise)}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontVariantNumeric: 'tabular-nums',
                      fontWeight: 700,
                      color: 'text.primary',
                    }}
                  >
                    {formatPaise(colTotals.closingBalancePaise)}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell colSpan={7} align="right">
                    Total this month bill
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{ fontVariantNumeric: 'tabular-nums', color: 'text.primary' }}
                  >
                    {formatPaise(pb.baseBilledPaise)}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell colSpan={7} align="right">
                    +{' '}
                    {formatPeriodProfitLabel(
                      pb.profitMode,
                      pb.totalProfitType,
                      pb.effectiveProfitRateBp,
                    )}
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{ fontVariantNumeric: 'tabular-nums', color: 'text.primary' }}
                  >
                    {formatPaise(pb.profitPaise)}
                  </TableCell>
                </TableRow>
                {/* + GST row hidden — tax features disabled */}
                <TableRow>
                  <TableCell colSpan={7} align="right">
                    ± Opening balance (prev closing)
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{ fontVariantNumeric: 'tabular-nums', color: 'text.primary' }}
                  >
                    {formatPaise(pb.openingBalancePaise)}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell
                    colSpan={7}
                    align="right"
                    sx={{ fontWeight: 700, color: 'text.primary' }}
                  >
                    = Total amount (Total this month bill + Profit ± Opening balance)
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontVariantNumeric: 'tabular-nums',
                      fontWeight: 700,
                      color: 'text.primary',
                    }}
                  >
                    {formatPaise(pb.totalAmountWithOpeningPaise)}
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableCell colSpan={7} align="right">
                    − Received amount
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{ fontVariantNumeric: 'tabular-nums', color: 'text.primary' }}
                  >
                    {pb.advanceAdjustedPaise > 0
                      ? `-${formatPaise(pb.advanceAdjustedPaise)}`
                      : formatPaise(0)}
                  </TableCell>
                </TableRow>
                {colTotals.creditNotesPaise > 0 && (
                  <TableRow>
                    <TableCell colSpan={7} align="right">
                      − Credit notes
                    </TableCell>
                    <TableCell
                      align="right"
                      sx={{ fontVariantNumeric: 'tabular-nums', color: 'text.primary' }}
                    >
                      {`-${formatPaise(colTotals.creditNotesPaise)}`}
                    </TableCell>
                  </TableRow>
                )}
                <TableRow>
                  <TableCell
                    colSpan={7}
                    align="right"
                    sx={{ fontWeight: 700, color: 'text.primary' }}
                  >
                    = Closing balance / Next month opening balance (
                    {closingBalanceLabel(colTotals.closingBalancePaise)})
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontVariantNumeric: 'tabular-nums',
                      fontWeight: 700,
                      color:
                        closingBalanceKind(colTotals.closingBalancePaise) === 'negative'
                          ? 'success.main'
                          : closingBalanceKind(colTotals.closingBalancePaise) === 'positive'
                            ? 'primary.main'
                            : 'text.primary',
                    }}
                  >
                    {formatPaise(colTotals.closingBalancePaise)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </TableContainer>
        </Paper>
      )}

      {pb.billedItems.length > 0 && (
        <Paper variant="outlined">
          <Box sx={{ px: 2.5, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
            <Typography variant="subtitle1" fontWeight={600}>
              Billed entries breakdown
            </Typography>
          </Box>
          <TableContainer>
            <Table size="small" aria-label="Billed period entries">
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  <TableCell>Category</TableCell>
                  <TableCell>Document</TableCell>
                  <TableCell>Description</TableCell>
                  <TableCell>Qty / Unit</TableCell>
                  <TableCell align="right">Base cost</TableCell>
                  {pb.profitMode === 'per_entry' && <TableCell align="right">Profit %</TableCell>}
                  {pb.profitMode === 'per_entry' && <TableCell align="right">Profit</TableCell>}
                  <TableCell align="right">Billed amount</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {pb.billedItems.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <span>{formatIsoDate(item.entryDate)}</span>
                        {item.carriedForward && (
                          <Chip size="small" variant="outlined" label="Carried forward" />
                        )}
                      </Stack>
                    </TableCell>
                    <TableCell>{item.categoryLabel}</TableCell>
                    <TableCell>{item.documentNumber}</TableCell>
                    <TableCell>{item.description}</TableCell>
                    <TableCell>{item.quantityLabel || ''}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatPaise(item.baseAmountPaise)}
                    </TableCell>
                    {pb.profitMode === 'per_entry' && (
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        {formatBillingMarkupRate(item.profitRateBp)}
                      </TableCell>
                    )}
                    {pb.profitMode === 'per_entry' && (
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        {formatPaise(item.profitPaise)}
                      </TableCell>
                    )}
                    <TableCell
                      align="right"
                      sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}
                    >
                      {formatPaise(item.billedAmountPaise)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={pb.profitMode === 'per_entry' ? 8 : 6} align="right">
                    Invoice subtotal
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}
                  >
                    {formatPaise(pb.amountBilledPreTaxPaise)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </TableContainer>
        </Paper>
      )}

      {pb.deferredItems.length > 0 && (
        <Paper variant="outlined">
          <Box sx={{ px: 2.5, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
            <Typography variant="subtitle1" fontWeight={600}>
              Not billed — moved to next period
            </Typography>
          </Box>
          <TableContainer>
            <Table size="small" aria-label="Not billed moved to next period">
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  <TableCell>Category</TableCell>
                  <TableCell>Document</TableCell>
                  <TableCell>Description</TableCell>
                  <TableCell>Qty / Unit</TableCell>
                  <TableCell>Note</TableCell>
                  <TableCell align="right">Amount not billed</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {pb.deferredItems.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>{formatIsoDate(item.entryDate)}</TableCell>
                    <TableCell>{item.categoryLabel}</TableCell>
                    <TableCell>{item.documentNumber}</TableCell>
                    <TableCell>{item.description}</TableCell>
                    <TableCell>{item.quantityLabel || ''}</TableCell>
                    <TableCell>{item.deferralNote || 'Moved to next period'}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatPaise(item.baseAmountPaise)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell
                    colSpan={6}
                    align="right"
                    sx={{ fontWeight: 600, color: 'text.primary' }}
                  >
                    Total amount not billed (carried forward)
                  </TableCell>
                  <TableCell
                    align="right"
                    sx={{
                      fontWeight: 600,
                      color: 'warning.main',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {formatPaise(pb.amountNotBilledPaise)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </TableContainer>
        </Paper>
      )}

      {pb.payments.length > 0 && (
        <Paper variant="outlined">
          <Box sx={{ px: 2.5, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
            <Typography variant="subtitle1" fontWeight={600}>
              Interim client payments / advances included
            </Typography>
          </Box>
          <TableContainer>
            <Table size="small" aria-label="Interim client payments included">
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  <TableCell>Receipt voucher</TableCell>
                  <TableCell>Mode</TableCell>
                  <TableCell>Reference</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right">Applied amount</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {pb.payments.map((pay) => (
                  <TableRow key={pay.id}>
                    <TableCell>{formatIsoDate(pay.receiptDate)}</TableCell>
                    <TableCell>
                      <Link component={RouterLink} to={`/c/${companyId}/receipts/${pay.receiptId}`}>
                        {pay.voucherNumber || pay.receiptId}
                      </Link>
                    </TableCell>
                    <TableCell>{paymentModeLabel(pay.mode as PaymentMode)}</TableCell>
                    <TableCell>{pay.reference || '—'}</TableCell>
                    <TableCell>
                      <Chip
                        size="small"
                        variant="outlined"
                        color={pay.allocatedAtPosting ? 'success' : 'info'}
                        label={
                          pay.allocatedAtPosting ? 'Allocated on post' : 'Will allocate on post'
                        }
                      />
                    </TableCell>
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
        </Paper>
      )}

      {(pb.unbilledAttendance?.length ?? 0) > 0 && (
        <Paper variant="outlined">
          <Box sx={{ px: 2.5, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
            <Typography variant="subtitle1" fontWeight={600}>
              Unbilled site work / attendance log (during period)
            </Typography>
          </Box>
          <TableContainer>
            <Table size="small" aria-label="Unbilled site work attendance log">
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  <TableCell>Activity</TableCell>
                  <TableCell>Contractor</TableCell>
                  <TableCell>Qty / Unit</TableCell>
                  <TableCell align="right">Total OT hrs</TableCell>
                  <TableCell>Notes</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(pb.unbilledAttendance ?? []).map((att) => (
                  <TableRow key={att.id}>
                    <TableCell>{formatIsoDate(att.workDate)}</TableCell>
                    <TableCell>{att.activity}</TableCell>
                    <TableCell>{att.contractorName}</TableCell>
                    <TableCell>{att.quantityLabel}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {att.hoursCenti > 0 ? formatQuantityCompact(att.hoursCenti * 10) : '—'}
                    </TableCell>
                    <TableCell>{att.notes || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      )}

      {(pb.labourBreakdown?.length ?? 0) > 0 && (
        <Paper variant="outlined">
          <Box sx={{ px: 2.5, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
            <Typography variant="subtitle1" fontWeight={600}>
              Labour attendance & wage breakdown
            </Typography>
          </Box>
          <TableContainer>
            <Table size="small" aria-label="Labour attendance and wage breakdown">
              <TableHead>
                <TableRow>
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
                    <TableCell>{formatIsoDate(row.workDate)}</TableCell>
                    <TableCell>{row.contractorName}</TableCell>
                    <TableCell>{row.activity}</TableCell>
                    <TableCell>{row.quantityLabel}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatPaise(row.amountPaise)}
                    </TableCell>
                    <TableCell>{row.notes || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      )}

      {company && !onOpenShare && (
        <ShareClientBillDialog
          open={localShareOpen}
          onClose={() => setLocalShareOpen(false)}
          company={company}
          invoice={invoice}
          template={template}
          bankDetails={bankDetails}
          onShared={onShared}
        />
      )}

      <Snackbar
        open={pdfNotice !== null}
        autoHideDuration={4000}
        onClose={() => setPdfNotice(null)}
        message={pdfNotice}
      />
    </Stack>
  );
}
