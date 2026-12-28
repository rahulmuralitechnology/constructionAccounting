import { useEffect, useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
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
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import ShareIcon from '@mui/icons-material/Share';
import TableViewOutlinedIcon from '@mui/icons-material/TableViewOutlined';
import {
  closingBalanceKind,
  closingBalanceLabel,
  computeEffectiveProfitRateBp,
  formatBillingMarkupRate,
  formatIsoDate,
  formatPaise,
  INVOICE_STATUS_LABELS,
  projectPeriodSummaryToXlsx,
  type Ledger,
  type Party,
  type ProjectDetail,
  type ProjectPeriodPreviewResponse,
} from '@ledgerworks/domain';
import { ApiError, getProjectPeriodBillingPreview, triggerBlobDownload } from '../../api';
import { DocumentStatusChip } from '../../components/StatusChip';
import { PeriodLockStatusChip } from '../../components/PeriodBillLockBanner';
import { ProjectPeriodBillDialog } from './ProjectPeriodBillDialog';

export interface ProjectPeriodBillingSectionProps {
  companyId: string;
  companyCode?: string;
  companyLegalName?: string;
  project: ProjectDetail;
  customers: Party[];
  incomeLedgers: Ledger[];
  assetLedgers: Ledger[];
  companyStateCode: string;
  canView: boolean;
  canBill: boolean;
  canExport?: boolean;
  canRecordPayment: boolean;
  onUpdated: () => void;
}

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function ProjectPeriodBillingSection({
  companyId,
  companyCode = '',
  companyLegalName = '',
  project,
  customers,
  incomeLedgers,
  assetLedgers,
  companyStateCode,
  canView,
  canBill,
  canExport = true,
  canRecordPayment,
  onUpdated,
}: ProjectPeriodBillingSectionProps) {
  const navigate = useNavigate();
  const [preview, setPreview] = useState<ProjectPeriodPreviewResponse | null>(null);
  const [loading, setLoading] = useState(canView);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  useEffect(() => {
    if (!canView) return;
    let active = true;
    void getProjectPeriodBillingPreview(companyId, project.id)
      .then((data) => {
        if (!active) return;
        setPreview(data);
        setError(null);
        setLoading(false);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [canView, companyId, project.id]);

  if (!canView) return null;

  const readyTotalPaise = (preview?.items ?? []).reduce(
    (sum, item) => sum + item.baseAmountPaise,
    0,
  );
  const availableAdvancesPaise = (preview?.clientPayments ?? []).reduce(
    (sum, p) => sum + p.availablePaise,
    0,
  );
  const existingInvoices = preview?.existingPeriodInvoices ?? [];
  const activeInvoices = existingInvoices;
  const totalBaseBilledPaise = activeInvoices.reduce(
    (sum, inv) => sum + Math.max(0, inv.subtotalPaise - inv.markupPaise),
    0,
  );
  const totalProfitPaise = activeInvoices.reduce((sum, inv) => sum + inv.markupPaise, 0);
  const overallProfitRateBp = computeEffectiveProfitRateBp(totalBaseBilledPaise, totalProfitPaise);
  const totalGrossBilledPaise = activeInvoices.reduce((sum, inv) => sum + inv.totalPaise, 0);
  const totalReceivedPaise = activeInvoices.reduce((sum, inv) => sum + inv.advanceAdjustedPaise, 0);
  const totalNotBilledPaise = activeInvoices.reduce(
    (sum, inv) => sum + inv.amountNotBilledPaise,
    0,
  );
  const currentClosingPaise = preview?.currentClosingBalancePaise ?? 0;
  const currentClosingKind = closingBalanceKind(currentClosingPaise);

  function handleDownloadSummaryExcel() {
    const file = projectPeriodSummaryToXlsx({
      company: { code: companyCode, legalName: companyLegalName },
      projectName: project.name,
      projectLocation: preview?.projectLocation ?? project.location ?? null,
      clientName: preview?.clientName ?? project.clientName ?? null,
      invoices: existingInvoices,
      currentClosingBalancePaise: currentClosingPaise,
    });
    triggerBlobDownload(
      new Blob([file.bytes as BlobPart], { type: file.contentType }),
      file.filename,
    );
  }

  return (
    <Paper variant="outlined" component="section" aria-label="Period billing">
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{
          px: 3,
          pt: 2.5,
          pb: 2,
          justifyContent: 'space-between',
          alignItems: { sm: 'center' },
        }}
      >
        <Box>
          <Typography variant="h6" component="h2">
            Period billing &amp; client statements
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Generate a client bill for work, materials, equipment, and expenses over any period with
            editable profit %, deferred next-period entries, and interim client payments.
          </Typography>
        </Box>
        <Stack
          direction="row"
          spacing={1.5}
          useFlexGap
          sx={{ flexWrap: 'wrap', alignItems: 'center' }}
        >
          {existingInvoices.length > 0 && canExport && (
            <Button
              variant="outlined"
              startIcon={<TableViewOutlinedIcon />}
              onClick={handleDownloadSummaryExcel}
            >
              Download C/P Summary (Excel)
            </Button>
          )}
          {canBill && (
            <Button
              variant="contained"
              startIcon={<ReceiptLongOutlinedIcon />}
              disabled={!project.clientId || project.status === 'closed'}
              onClick={() => setDialogOpen(true)}
            >
              Generate period bill
            </Button>
          )}
        </Stack>
      </Stack>

      {!project.clientId && (
        <Alert severity="info" sx={{ mx: 3, mb: 2 }}>
          Link a client to this project in Edit project before generating a period bill.
        </Alert>
      )}
      {error && (
        <Alert severity="error" sx={{ mx: 3, mb: 2 }}>
          {error}
        </Alert>
      )}

      {preview && (
        <Stack
          direction="row"
          spacing={3}
          useFlexGap
          sx={{ px: 3, pb: 2, flexWrap: 'wrap', alignItems: 'center' }}
        >
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              Project closing balance: <strong>{formatPaise(currentClosingPaise)}</strong>
            </Typography>
            <Chip
              size="small"
              variant="outlined"
              color={
                currentClosingKind === 'negative'
                  ? 'success'
                  : currentClosingKind === 'positive'
                    ? 'primary'
                    : 'default'
              }
              label={closingBalanceLabel(currentClosingPaise)}
            />
          </Stack>
          <Typography variant="body2" color="text.secondary">
            Unbilled entries ready:{' '}
            <strong>
              {preview.items.length} ({formatPaise(readyTotalPaise)})
            </strong>
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Unallocated client payments:{' '}
            <strong>
              {preview.clientPayments.length} ({formatPaise(availableAdvancesPaise)})
            </strong>
          </Typography>
        </Stack>
      )}

      {existingInvoices.length > 0 && (
        <Box sx={{ px: 3, pb: 2 }}>
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Grid container spacing={2}>
              <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
                <Typography variant="caption" color="text.secondary" component="p">
                  Base Costs Billed
                </Typography>
                <Typography
                  variant="subtitle1"
                  fontWeight={700}
                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatPaise(totalBaseBilledPaise)}
                </Typography>
              </Grid>
              <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
                <Typography variant="caption" color="text.secondary" component="p">
                  Total C/P Profit ({formatBillingMarkupRate(overallProfitRateBp)})
                </Typography>
                <Typography
                  variant="subtitle1"
                  fontWeight={700}
                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatPaise(totalProfitPaise)}
                </Typography>
              </Grid>
              <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
                <Typography variant="caption" color="text.secondary" component="p">
                  Total Billed
                </Typography>
                <Typography
                  variant="subtitle1"
                  fontWeight={700}
                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatPaise(totalGrossBilledPaise)}
                </Typography>
              </Grid>
              <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
                <Typography variant="caption" color="text.secondary" component="p">
                  Total Received
                </Typography>
                <Typography
                  variant="subtitle1"
                  fontWeight={700}
                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatPaise(totalReceivedPaise)}
                </Typography>
              </Grid>
              <Grid size={{ xs: 12, sm: 8, md: 2.4 }}>
                <Typography variant="caption" color="text.secondary" component="p">
                  Current Closing Balance ({closingBalanceLabel(currentClosingPaise)})
                </Typography>
                <Typography
                  variant="subtitle1"
                  fontWeight={700}
                  color={
                    currentClosingKind === 'negative'
                      ? 'success.main'
                      : currentClosingKind === 'positive'
                        ? 'primary.main'
                        : 'text.primary'
                  }
                  sx={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {formatPaise(currentClosingPaise)}
                </Typography>
                {availableAdvancesPaise > 0 &&
                  (() => {
                    const netAfterUnallocatedPaise = currentClosingPaise - availableAdvancesPaise;
                    return (
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        component="p"
                        sx={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        After unallocated receipts:{' '}
                        {formatPaise(Math.abs(netAfterUnallocatedPaise))} (
                        {closingBalanceLabel(netAfterUnallocatedPaise)})
                      </Typography>
                    );
                  })()}
              </Grid>
            </Grid>
          </Paper>
        </Box>
      )}

      <TableContainer>
        <Table size="small" aria-label="Generated project period bills">
          <TableHead>
            <TableRow>
              <TableCell>Bill No.</TableCell>
              <TableCell>Invoice</TableCell>
              <TableCell>Billing period</TableCell>
              <TableCell>Status</TableCell>
              <TableCell align="right">Opening balance</TableCell>
              <TableCell align="right">This month bill + Profit</TableCell>
              <TableCell align="right">Total amount</TableCell>
              <TableCell align="right">Not billed (next)</TableCell>
              <TableCell align="right">Received amount</TableCell>
              <TableCell align="right">Closing balance</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {existingInvoices.length === 0 ? (
              <TableRow>
                <TableCell colSpan={11}>
                  <Typography variant="body2" color="text.secondary">
                    {loading
                      ? 'Loading period billing history...'
                      : 'No project period bills generated yet.'}
                  </Typography>
                </TableCell>
              </TableRow>
            ) : (
              existingInvoices.map((inv) => {
                const closeKind = closingBalanceKind(inv.closingBalancePaise);
                return (
                  <TableRow key={inv.id} hover>
                    <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {inv.periodBillNo ? `Bill #${inv.periodBillNo}` : '—'}
                    </TableCell>
                    <TableCell>
                      <Link
                        component={RouterLink}
                        to={`/c/${companyId}/invoices/${inv.id}`}
                        fontWeight={600}
                      >
                        {inv.invoiceNumber}
                      </Link>
                    </TableCell>
                    <TableCell>
                      {inv.billingPeriodFrom && inv.billingPeriodTo
                        ? `${formatIsoDate(inv.billingPeriodFrom)} – ${formatIsoDate(inv.billingPeriodTo)}`
                        : formatIsoDate(inv.invoiceDate)}
                    </TableCell>
                    <TableCell>
                      <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}>
                        <DocumentStatusChip
                          status={inv.status}
                          label={INVOICE_STATUS_LABELS[inv.status]}
                        />
                        <PeriodLockStatusChip status={inv.editLockStatus} />
                      </Stack>
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatPaise(inv.openingBalancePaise)}
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      <Stack spacing={0.25} sx={{ alignItems: 'flex-end' }}>
                        <span>{formatPaise(inv.totalPaise)}</span>
                        <Typography variant="caption" color="text.secondary">
                          {inv.totalProfitType === 'fixed' ? 'Round-off profit ' : 'Profit '}
                          {formatBillingMarkupRate(inv.effectiveProfitRateBp)} (
                          {formatPaise(inv.markupPaise)})
                        </Typography>
                      </Stack>
                    </TableCell>
                    <TableCell
                      align="right"
                      sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}
                    >
                      {formatPaise(inv.totalAmountWithOpeningPaise)}
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatPaise(inv.amountNotBilledPaise)}
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatPaise(inv.advanceAdjustedPaise)}
                    </TableCell>
                    <TableCell
                      align="right"
                      sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}
                    >
                      <Stack
                        direction="row"
                        spacing={1}
                        sx={{ justifyContent: 'flex-end', alignItems: 'center' }}
                      >
                        <Chip
                          size="small"
                          variant="outlined"
                          color={
                            closeKind === 'negative'
                              ? 'success'
                              : closeKind === 'positive'
                                ? 'primary'
                                : 'default'
                          }
                          label={closingBalanceLabel(inv.closingBalancePaise)}
                        />
                        <span>{formatPaise(inv.closingBalancePaise)}</span>
                      </Stack>
                    </TableCell>
                    <TableCell align="right">
                      <Button
                        component={RouterLink}
                        to={`/c/${companyId}/invoices/${inv.id}?share=1`}
                        size="small"
                        startIcon={<ShareIcon fontSize="small" />}
                      >
                        Share
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
          {existingInvoices.length > 0 && (
            <TableFooter>
              <TableRow>
                <TableCell colSpan={5} sx={{ fontWeight: 700, color: 'text.primary' }}>
                  Cumulative total ({activeInvoices.length} bills)
                </TableCell>
                <TableCell
                  align="right"
                  sx={{
                    fontVariantNumeric: 'tabular-nums',
                    fontWeight: 700,
                    color: 'text.primary',
                  }}
                >
                  <Stack spacing={0.25} sx={{ alignItems: 'flex-end' }}>
                    <span>{formatPaise(totalGrossBilledPaise)}</span>
                    <Typography variant="caption" color="text.secondary">
                      Base {formatPaise(totalBaseBilledPaise)} + Profit{' '}
                      {formatBillingMarkupRate(overallProfitRateBp)} (
                      {formatPaise(totalProfitPaise)})
                    </Typography>
                  </Stack>
                </TableCell>
                <TableCell />
                <TableCell
                  align="right"
                  sx={{
                    fontVariantNumeric: 'tabular-nums',
                    fontWeight: 700,
                    color: 'text.primary',
                  }}
                >
                  {formatPaise(totalNotBilledPaise)}
                </TableCell>
                <TableCell
                  align="right"
                  sx={{
                    fontVariantNumeric: 'tabular-nums',
                    fontWeight: 700,
                    color: 'text.primary',
                  }}
                >
                  {formatPaise(totalReceivedPaise)}
                </TableCell>
                <TableCell
                  align="right"
                  sx={{
                    fontVariantNumeric: 'tabular-nums',
                    fontWeight: 700,
                    color: 'text.primary',
                  }}
                >
                  {formatPaise(currentClosingPaise)}
                </TableCell>
                <TableCell />
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </TableContainer>

      {dialogOpen && (
        <ProjectPeriodBillDialog
          open={dialogOpen}
          companyId={companyId}
          companyStateCode={companyStateCode}
          project={project}
          customers={customers}
          incomeLedgers={incomeLedgers}
          assetLedgers={assetLedgers}
          canRecordPayment={canRecordPayment}
          onClose={() => setDialogOpen(false)}
          onCreated={(created) => {
            setDialogOpen(false);
            onUpdated();
            navigate(`/c/${companyId}/invoices/${created.id}`);
          }}
        />
      )}
    </Paper>
  );
}
