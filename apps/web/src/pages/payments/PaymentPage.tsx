import { useState } from 'react';
import { Link as RouterLink, useLoaderData, useLocation, useNavigate } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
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
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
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
} from '../../api';
import { AttachmentsSection } from '../attachments/AttachmentsSection';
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
  const location = useLocation();
  const locationState = location.state as { notice?: string; warnings?: string[] } | null;
  const [notice, setNotice] = useState<string | null>(locationState?.notice ?? null);
  const warnings = locationState?.warnings ?? [];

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
          <Typography variant="overline" color="secondary" component="p">
            {company.legalName}
          </Typography>
          <Typography variant="h4" component="h1">
            Payment {payment.voucher.number}
          </Typography>
          <PageHelpLine />
        </Box>
        {warnings.length > 0 && (
          <Alert severity="warning" role="alert">
            {warnings.join(' ')}
          </Alert>
        )}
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
                <TableRow>
                  <TableCell colSpan={3} align="right">
                    Total
                  </TableCell>
                  <TableCell align="right">{formatPaise(payment.amountPaise)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </TableContainer>
        </Paper>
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
      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}
