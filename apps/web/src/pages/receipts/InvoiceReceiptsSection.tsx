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
  formatIsoDate,
  formatPaise,
  invoiceOutstanding,
  paymentModeLabel,
  type Invoice,
  type ReceiptSummary,
} from '@ledgerworks/domain';
import { AllocateReceiptDialog } from './AllocateReceiptDialog';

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

/** What has been received on a posted invoice, what remains, and the receipts that settled it. */
export function InvoiceReceiptsSection({
  companyId,
  invoice,
  unallocatedReceipts,
  canReceive,
  onAllocated,
}: {
  companyId: string;
  invoice: Invoice;
  unallocatedReceipts: ReceiptSummary[];
  canReceive: boolean;
  onAllocated: (notice: string) => Promise<void>;
}) {
  const navigate = useNavigate();
  const [allocating, setAllocating] = useState(false);
  const remaining = invoiceOutstanding(invoice);

  return (
    <Paper variant="outlined" component="section" aria-labelledby="invoice-receipts-title">
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ p: 3, justifyContent: 'space-between', alignItems: { sm: 'center' } }}
      >
        <Box>
          <Typography id="invoice-receipts-title" variant="h6" component="h2">
            Receipts
          </Typography>
          <Stack direction="row" spacing={4} sx={{ mt: 1 }}>
            {invoice.creditNotePaise > 0 && (
              <Figure label="Credit notes" value={invoice.creditNotePaise} />
            )}
            {invoice.nettedPaise > 0 && <Figure label="Netted" value={invoice.nettedPaise} />}
            <Figure label="Received" value={invoice.receivedPaise} />
            <Figure label="Remaining receivable" value={remaining} />
          </Stack>
        </Box>
        {canReceive && remaining > 0 && (
          <Stack direction="row" spacing={1.5}>
            {unallocatedReceipts.length > 0 && (
              <Button
                variant="outlined"
                startIcon={<AssignmentTurnedInIcon />}
                onClick={() => setAllocating(true)}
              >
                Allocate receipt
              </Button>
            )}
            <Button
              variant="contained"
              startIcon={<PaymentsIcon />}
              onClick={() =>
                navigate(
                  `/c/${companyId}/receipts/new?partyId=${invoice.partyId}&invoiceId=${invoice.id}`,
                )
              }
            >
              Record receipt
            </Button>
          </Stack>
        )}
      </Stack>
      {invoice.receipts.length > 0 && (
        <TableContainer>
          <Table aria-label="Invoice receipts">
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
              {invoice.receipts.map((receipt) => (
                <TableRow
                  key={receipt.receiptId}
                  hover
                  onClick={() => navigate(`/c/${companyId}/receipts/${receipt.receiptId}`)}
                  sx={{ cursor: 'pointer' }}
                >
                  <TableCell>{formatIsoDate(receipt.receiptDate)}</TableCell>
                  <TableCell>{receipt.voucherNumber}</TableCell>
                  <TableCell>{paymentModeLabel(receipt.mode)}</TableCell>
                  <TableCell>{receipt.reference}</TableCell>
                  <TableCell align="right">{formatPaise(receipt.amountPaise)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {invoice.nettings.length > 0 && (
        <TableContainer>
          <Table aria-label="Invoice nettings">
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
              {invoice.nettings.map((netting) => (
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
                  <TableCell>{netting.payableLabel}</TableCell>
                  <TableCell>{netting.voucherNumber}</TableCell>
                  <TableCell align="right">{formatPaise(netting.amountPaise)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {allocating && (
        <AllocateReceiptDialog
          companyId={companyId}
          receipts={unallocatedReceipts}
          defaultInvoiceId={invoice.id}
          onClose={() => setAllocating(false)}
          onAllocated={async (updated) => {
            setAllocating(false);
            await onAllocated(`Allocated from receipt ${updated.voucher.number}.`);
          }}
        />
      )}
    </Paper>
  );
}
