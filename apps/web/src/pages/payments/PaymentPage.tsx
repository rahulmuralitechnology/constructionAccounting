import { useState } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
} from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContentText from '@mui/material/DialogContentText';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Dialog from '@mui/material/Dialog';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AssignmentTurnedInIcon from '@mui/icons-material/AssignmentTurnedIn';
import {
  can,
  formatIsoDate,
  formatPaise,
  paymentModeLabel,
  paymentReferenceLabel,
  type AuditEntry,
  type CompanySummary,
  type Payment,
  type StoredDocument,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  deletePaymentAttachment,
  getPaymentAttachmentContent,
  uploadPaymentAttachment,
  deletePayment,
  ApiError,
} from '../../api';
import { AttachmentsSection } from '../attachments/AttachmentsSection';
import { AdjustPaymentAdvanceDialog } from './AdjustPaymentAdvanceDialog';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface PaymentData {
  company: CompanySummary;
  payment: Payment;
  history: AuditEntry[];
  attachments: StoredDocument[];
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography component="div" aria-label={label}>
        {children}
      </Typography>
    </Grid>
  );
}

export function PaymentPage() {
  const { company, payment, history, attachments } = useLoaderData() as PaymentData;
  const navigate = useNavigate();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleConfirmDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deletePayment(company.id, payment.id);
      navigate(`/c/${company.id}/payments`, { replace: true });
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'Could not delete this entry.');
      setDeleting(false);
      setConfirmDeleteOpen(false);
    }
  }
  const revalidator = useRevalidator();
  const location = useLocation();
  const locationState = location.state as { notice?: string; warnings?: string[] } | null;
  const [notice, setNotice] = useState<string | null>(locationState?.notice ?? null);
  const warnings = locationState?.warnings ?? [];
  const [adjusting, setAdjusting] = useState(false);

  const advancePaise = payment.advancePaise ?? 0;
  const hasAdvance = advancePaise > 0;
  const billPaymentPaise = payment.billPaymentPaise ?? payment.amountPaise - advancePaise;
  const advanceRemainingPaise = payment.advanceRemainingPaise ?? advancePaise;
  const advanceAdjustments = payment.advanceAdjustments ?? [];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(`/c/${company.id}/payments`)}
            sx={{ mb: 1 }}
          >
            All payments
          </Button>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Box>
              <Typography variant="overline" color="secondary" component="p">
                {company.legalName}
              </Typography>
              <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="h4" component="h1">
                  Payment {payment.voucher.number}
                </Typography>
                {hasAdvance && (
                  <Chip
                    aria-label="Advance status"
                    variant="outlined"
                    color={advanceRemainingPaise <= 0 ? 'success' : 'default'}
                    label={advanceRemainingPaise <= 0 ? 'Advance adjusted' : 'Advance remaining'}
                  />
                )}
              </Stack>
              <PageHelpLine />
            </Box>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            {hasAdvance &&
              advanceRemainingPaise > 0 &&
              can(company.role, 'accounting', 'post') && (
                <Button
                  variant="contained"
                  startIcon={<AssignmentTurnedInIcon />}
                  onClick={() => setAdjusting(true)}
                >
                  Adjust advance
                </Button>
              )}
            {can(company.role, 'accounting', 'edit') && (
              <Button
                variant="outlined"
                color="error"
                startIcon={<DeleteOutlineIcon />}
                disabled={deleting}
                onClick={() => setConfirmDeleteOpen(true)}
              >
                Delete
              </Button>
            )}
          </Stack>
          </Stack>
        </Box>
        {warnings.length > 0 && (
          <Alert severity="warning" role="alert">
            {warnings.join(' ')}
          </Alert>
        )}
        {deleteError && <Alert severity="error">{deleteError}</Alert>}
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={2}>
            <Detail label="Supplier">{payment.partyName}</Detail>
            <Detail label="Payment date">{formatIsoDate(payment.paymentDate)}</Detail>
            <Detail label="Payment mode">{paymentModeLabel(payment.mode)}</Detail>
            {payment.reference && (
              <Detail label={paymentReferenceLabel(payment.mode)}>{payment.reference}</Detail>
            )}
            {payment.chequeDate && (
              <Detail label="Cheque date">{formatIsoDate(payment.chequeDate)}</Detail>
            )}
            {payment.bankReference && (
              <Detail label="Bank reference">{payment.bankReference}</Detail>
            )}
            <Detail label="Paid from">{payment.paidFromLedgerName}</Detail>
            <Detail label="Amount paid">{formatPaise(payment.amountPaise)}</Detail>
            {hasAdvance && <Detail label="Bill payment">{formatPaise(billPaymentPaise)}</Detail>}
            {hasAdvance && <Detail label="Additional advance">{formatPaise(advancePaise)}</Detail>}
            {hasAdvance && payment.advanceLedgerName && (
              <Detail label="Advance ledger">{payment.advanceLedgerName}</Detail>
            )}
            {hasAdvance && (
              <Detail label="Advance remaining">{formatPaise(advanceRemainingPaise)}</Detail>
            )}
            <Detail label="Voucher">
              <Link component={RouterLink} to={`/c/${company.id}/vouchers/${payment.voucher.id}`}>
                {payment.voucher.number}
              </Link>
            </Detail>
            {payment.narration && <Detail label="Narration">{payment.narration}</Detail>}
          </Grid>
        </Paper>
        <Paper variant="outlined">
          <TableContainer>
            <Table aria-label="Bills paid">
              <TableHead>
                <TableRow>
                  <TableCell>Invoice no.</TableCell>
                  <TableCell>Invoice date</TableCell>
                  <TableCell align="right">Bill total</TableCell>
                  <TableCell align="right">Paid here</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {hasAdvance && payment.allocations.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4}>
                      <Typography color="text.secondary">
                        No bills were paid directly; {formatPaise(advancePaise)} was recorded as an
                        advance for {payment.partyName}.
                      </Typography>
                    </TableCell>
                  </TableRow>
                )}
                {payment.allocations.map((allocation) => (
                  <TableRow
                    key={allocation.billId}
                    hover
                    onClick={() => navigate(`/c/${company.id}/bills/${allocation.billId}`)}
                    sx={{ cursor: 'pointer' }}
                  >
                    <TableCell>{allocation.supplierInvoiceNumber}</TableCell>
                    <TableCell>{formatIsoDate(allocation.invoiceDate)}</TableCell>
                    <TableCell align="right">{formatPaise(allocation.billTotalPaise)}</TableCell>
                    <TableCell align="right">{formatPaise(allocation.amountPaise)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                {hasAdvance ? (
                  <>
                    <TableRow>
                      <TableCell colSpan={3} align="right">
                        Total bill payment
                      </TableCell>
                      <TableCell align="right">{formatPaise(billPaymentPaise)}</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell colSpan={3} align="right">
                        Additional advance payment
                      </TableCell>
                      <TableCell align="right">{formatPaise(advancePaise)}</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell colSpan={3} align="right">
                        Grand total paid
                      </TableCell>
                      <TableCell align="right">{formatPaise(payment.amountPaise)}</TableCell>
                    </TableRow>
                  </>
                ) : (
                  <TableRow>
                    <TableCell colSpan={3} align="right">
                      Total
                    </TableCell>
                    <TableCell align="right">{formatPaise(payment.amountPaise)}</TableCell>
                  </TableRow>
                )}
              </TableFooter>
            </Table>
          </TableContainer>
        </Paper>
        {hasAdvance && (
          <Paper variant="outlined">
            <Box sx={{ px: 3, pt: 2.5, pb: 1.5 }}>
              <Typography variant="h6" component="h2">
                Advance adjustments
              </Typography>
            </Box>
            <TableContainer>
              <Table aria-label="Advance adjustments">
                <TableHead>
                  <TableRow>
                    <TableCell>Invoice no.</TableCell>
                    <TableCell>Adjustment date</TableCell>
                    <TableCell>Voucher</TableCell>
                    <TableCell align="right">Adjusted amount</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {advanceAdjustments.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4}>
                        <Typography color="text.secondary">
                          No advance adjusted yet; {formatPaise(advanceRemainingPaise)} is
                          available to adjust against future bills for {payment.partyName}.
                        </Typography>
                      </TableCell>
                    </TableRow>
                  )}
                  {advanceAdjustments.map((adjustment) => (
                    <TableRow
                      key={adjustment.id}
                      hover
                      onClick={() => navigate(`/c/${company.id}/bills/${adjustment.billId}`)}
                      sx={{ cursor: 'pointer' }}
                    >
                      <TableCell>{adjustment.supplierInvoiceNumber}</TableCell>
                      <TableCell>{formatIsoDate(adjustment.adjustmentDate)}</TableCell>
                      <TableCell>
                        <Link
                          component={RouterLink}
                          to={`/c/${company.id}/vouchers/${adjustment.voucher.id}`}
                          onClick={(event) => event.stopPropagation()}
                        >
                          {adjustment.voucher.number}
                        </Link>
                      </TableCell>
                      <TableCell align="right">{formatPaise(adjustment.amountPaise)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={3} align="right">
                      Advance remaining
                    </TableCell>
                    <TableCell align="right">{formatPaise(advanceRemainingPaise)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </TableContainer>
          </Paper>
        )}
        <AttachmentsSection
          title="Payment evidence"
          description="Cheque scans, bank advices, and payment receipts."
          tableLabel="Payment evidence"
          documents={attachments}
          canUpload={can(company.role, 'accounting', 'create')}
          canDelete={can(company.role, 'accounting', 'edit')}
          defaultCategory="receipt"
          enablePhotoCapture
          upload={(upload) => uploadPaymentAttachment(company.id, payment.id, upload)}
          fetchContent={(attachmentId) =>
            getPaymentAttachmentContent(company.id, payment.id, attachmentId)
          }
          onDelete={(attachmentId) => deletePaymentAttachment(company.id, payment.id, attachmentId)}
        />
        <RecordHistory entries={history} />
      </Stack>
      {adjusting && (
        <AdjustPaymentAdvanceDialog
          companyId={company.id}
          payments={[payment]}
          onClose={() => setAdjusting(false)}
          onAdjusted={async (updated) => {
            setAdjusting(false);
            await revalidator.revalidate();
            setNotice(
              (updated.advanceRemainingPaise ?? 0) > 0
                ? `Advance adjusted; ${formatPaise(updated.advanceRemainingPaise ?? 0)} remains.`
                : 'Advance fully adjusted.',
            );
          }}
        />
      )}
      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
      <Dialog
        open={confirmDeleteOpen}
        onClose={() => !deleting && setConfirmDeleteOpen(false)}
      >
        <DialogTitle>Delete supplier payment?</DialogTitle>
        <DialogContent>
          <DialogContentText>This permanently removes this payment, releases any bill allocations, and deletes its linked accounting voucher (if the period is open and not bank-reconciled).</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button disabled={deleting} onClick={() => setConfirmDeleteOpen(false)}>
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            disabled={deleting}
            onClick={() => void handleConfirmDelete()}
          >
            {deleting ? 'Deleting…' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
}
