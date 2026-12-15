import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import AssignmentTurnedInIcon from '@mui/icons-material/AssignmentTurnedIn';
import PaymentsIcon from '@mui/icons-material/Payments';
import {
  billOutstanding,
  formatIsoDate,
  formatPaise,
  paymentModeLabel,
  type Bill,
  type PaymentSummary,
} from '@ledgerworks/domain';
import { AdjustPaymentAdvanceDialog } from './AdjustPaymentAdvanceDialog';

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <Box>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h6" component="p" aria-label={label}>
        {formatPaise(value)}
      </Typography>
    </Box>
  );
}

/** What has been paid on a posted bill, what remains, and the payments that settled it. */
export function BillPaymentsSection({
  companyId,
  bill,
  unadjustedAdvances = [],
  canPay,
  onAdjusted,
}: {
  companyId: string;
  bill: Bill;
  unadjustedAdvances?: PaymentSummary[];
  canPay: boolean;
  onAdjusted?: (notice: string) => Promise<void>;
}) {
  const navigate = useNavigate();
  const [adjusting, setAdjusting] = useState(false);
  const remaining = billOutstanding(bill);
  return (
    <Paper variant="outlined" component="section" aria-labelledby="bill-payments-title">
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ p: 3, justifyContent: 'space-between', alignItems: { sm: 'center' } }}
      >
        <Box>
          <Typography id="bill-payments-title" variant="h6" component="h2">
            Payments
          </Typography>
          <Stack direction="row" spacing={4} sx={{ mt: 1 }}>
            {bill.debitNotePaise > 0 && <Figure label="Debit notes" value={bill.debitNotePaise} />}
            {bill.nettedPaise > 0 && <Figure label="Netted" value={bill.nettedPaise} />}
            <Figure label="Paid" value={bill.paidPaise} />
            <Figure label="Remaining payable" value={remaining} />
          </Stack>
        </Box>
        {canPay && remaining > 0 && (
          <Stack direction="row" spacing={1.5}>
            {unadjustedAdvances.length > 0 && (
              <Button
                variant="outlined"
                startIcon={<AssignmentTurnedInIcon />}
                onClick={() => setAdjusting(true)}
              >
                Adjust advance
              </Button>
            )}
            <Button
              variant="contained"
              startIcon={<PaymentsIcon />}
              onClick={() =>
                navigate(`/c/${companyId}/payments/new?partyId=${bill.partyId}&billId=${bill.id}`)
              }
            >
              Record payment
            </Button>
          </Stack>
        )}
      </Stack>
      {bill.payments.length > 0 && (
        <TableContainer>
          <Table aria-label="Bill payments">
            <TableHead>
              <TableRow>
                <TableCell>Date</TableCell>
                <TableCell>Voucher</TableCell>
                <TableCell>Mode</TableCell>
                <TableCell>Reference</TableCell>
                <TableCell align="right">Amount</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {bill.payments.map((payment, index) => (
                <TableRow
                  key={`${payment.paymentId}-${payment.voucherNumber ?? ''}-${index}`}
                  hover
                  onClick={() => navigate(`/c/${companyId}/payments/${payment.paymentId}`)}
                  sx={{ cursor: 'pointer' }}
                >
                  <TableCell>{formatIsoDate(payment.paymentDate)}</TableCell>
                  <TableCell>{payment.voucherNumber}</TableCell>
                  <TableCell>
                    {payment.isAdvanceAdjustment
                      ? 'Advance adjustment'
                      : paymentModeLabel(payment.mode)}
                  </TableCell>
                  <TableCell>{payment.reference}</TableCell>
                  <TableCell align="right">{formatPaise(payment.amountPaise)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {bill.nettings.length > 0 && (
        <TableContainer>
          <Table aria-label="Bill nettings">
            <TableHead>
              <TableRow>
                <TableCell>Date</TableCell>
                <TableCell>Netting</TableCell>
                <TableCell>Settled against</TableCell>
                <TableCell>Voucher</TableCell>
                <TableCell align="right">Amount</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {bill.nettings.map((netting) => (
                <TableRow
                  key={netting.nettingId}
                  hover
                  onClick={() => navigate(`/c/${companyId}/netting/${netting.nettingId}`)}
                  sx={{ cursor: 'pointer' }}
                >
                  <TableCell>{formatIsoDate(netting.nettingDate)}</TableCell>
                  <TableCell>
                    <Link
                      component={RouterLink}
                      to={`/c/${companyId}/netting/${netting.nettingId}`}
                      onClick={(event) => event.stopPropagation()}
                    >
                      {netting.nettingNumber}
                    </Link>
                  </TableCell>
                  <TableCell>{netting.receivableLabel}</TableCell>
                  <TableCell>{netting.voucherNumber}</TableCell>
                  <TableCell align="right">{formatPaise(netting.amountPaise)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {adjusting && (
        <AdjustPaymentAdvanceDialog
          companyId={companyId}
          payments={unadjustedAdvances}
          defaultBillId={bill.id}
          onClose={() => setAdjusting(false)}
          onAdjusted={async (updated) => {
            setAdjusting(false);
            if (onAdjusted) {
              await onAdjusted(`Adjusted advance from payment ${updated.voucher.number}.`);
            }
          }}
        />
      )}
    </Paper>
  );
}
