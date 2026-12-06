import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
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
import AddIcon from '@mui/icons-material/Add';
import {
  formatIsoDate,
  formatPaise,
  paymentModeLabel,
  type ProjectDetail,
  type ReceiptSummary,
} from '@ledgerworks/domain';
import { ApiError, listReceipts } from '../../api';

/** Money received from the client against this project, with a quick "Add received amount". */
export function ProjectReceiptsSection({
  companyId,
  project,
  canReceive,
}: {
  companyId: string;
  project: ProjectDetail;
  canReceive: boolean;
}) {
  const [receipts, setReceipts] = useState<ReceiptSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    listReceipts(companyId, { projectId: project.id })
      .then((rows) => active && setReceipts(rows))
      .catch(
        (caught: unknown) =>
          active &&
          setError(caught instanceof ApiError ? caught.message : 'Could not load receipts.'),
      );
    return () => {
      active = false;
    };
  }, [companyId, project.id]);

  const total = (receipts ?? []).reduce((sum, r) => sum + r.amountPaise, 0);
  const params = new URLSearchParams({ projectId: project.id });
  if (project.clientId) params.set('partyId', project.clientId);

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-label="Received from client"
      sx={{ p: { xs: 2, sm: 3 } }}
    >
      <Stack spacing={2}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1}
          sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
        >
          <Typography variant="h6" component="h2">
            Received from client
          </Typography>
          {canReceive && project.status !== 'closed' && (
            <Button
              variant="contained"
              size="small"
              startIcon={<AddIcon />}
              component={RouterLink}
              to={`/c/${companyId}/receipts/new?${params.toString()}`}
            >
              Add received amount
            </Button>
          )}
        </Stack>
        {!project.clientId && (
          <Alert severity="info">
            Set the project&apos;s client to record money received for it.
          </Alert>
        )}
        {error && <Alert severity="error">{error}</Alert>}
        {receipts && receipts.length > 0 && (
          <TableContainer>
            <Table size="small" aria-label="Project receipts">
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  <TableCell>Mode</TableCell>
                  <TableCell>Reference</TableCell>
                  <TableCell>Voucher</TableCell>
                  <TableCell align="right">Amount</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {receipts.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{formatIsoDate(r.receiptDate)}</TableCell>
                    <TableCell>{paymentModeLabel(r.mode)}</TableCell>
                    <TableCell>{r.reference || '—'}</TableCell>
                    <TableCell>
                      <Link component={RouterLink} to={`/c/${companyId}/receipts/${r.id}`}>
                        {r.voucher.number ?? 'View'}
                      </Link>
                    </TableCell>
                    <TableCell align="right">{formatPaise(r.amountPaise)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={4} sx={{ fontWeight: 700 }}>
                    Total received
                  </TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700 }}>
                    {formatPaise(total)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </TableContainer>
        )}
        {receipts && receipts.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            No money recorded against this project yet.
          </Typography>
        )}
      </Stack>
    </Paper>
  );
}
