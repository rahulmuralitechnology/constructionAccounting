import { useId, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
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
import Typography from '@mui/material/Typography';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import PrintIcon from '@mui/icons-material/Print';
import {
  can,
  formatIsoDate,
  formatPaise,
  PARTY_SIDE_LABELS,
  partyLedgerProjectFilterLabel,
  partyLedgerTotals,
  partyTypeLabel,
  stateName,
  todayInIndia,
  voucherTypeLabel,
  type CompanySummary,
  type Party,
  type PartyLedger,
  type PartyLedgerSort,
} from '@ledgerworks/domain';
import { ApiError, exportReportFile, triggerBlobDownload } from '../../api';

export interface PartyLedgerPrintDialogProps {
  company: CompanySummary;
  party: Party;
  ledger: PartyLedger;
  projectName?: string | null;
  sort?: PartyLedgerSort;
}

/**
 * MUI Print Preview & Audited PDF Download button + dialog for a Party Ledger.
 * Hidden automatically when the user lacks `accounting:export` permission.
 */
export function PartyLedgerPrintDialog({
  company,
  party,
  ledger,
  projectName = null,
  sort,
}: PartyLedgerPrintDialogProps) {
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!can(company.role, 'accounting', 'export')) {
    return null;
  }

  const totals = partyLedgerTotals(ledger);
  const projectFilterLabel = partyLedgerProjectFilterLabel(projectName);
  const printedDate = formatIsoDate(todayInIndia());
  const dateRangeLabel =
    ledger.entries.length > 0
      ? `${formatIsoDate(ledger.entries[0]!.voucherDate)} to ${formatIsoDate(ledger.entries[ledger.entries.length - 1]!.voucherDate)}`
      : 'No posted entries';

  const partyState = party.stateCode ? (stateName(party.stateCode) ?? party.stateCode) : null;
  const addressParts = [
    party.address?.trim(),
    partyState
      ? `${partyState}${party.pincode?.trim() ? ` - ${party.pincode.trim()}` : ''}`
      : party.pincode?.trim(),
  ].filter(Boolean);

  async function handleDownloadPdf() {
    setExporting(true);
    setError(null);
    try {
      const { blob, filename } = await exportReportFile(company.id, {
        report: 'party-ledger',
        format: 'pdf',
        partyId: party.id,
        projectName: projectName || undefined,
        sort,
      });
      triggerBlobDownload(blob, filename);
      setNotice(`Exported ${filename}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not export party ledger PDF.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <Button
        variant="outlined"
        size="small"
        startIcon={<PrintIcon />}
        onClick={() => setOpen(true)}
      >
        Print / PDF
      </Button>

      {open && (
        <GlobalStyles
          styles={{
            '@media print': {
              '@page': { size: 'landscape', margin: '12mm' },
              'body *': { visibility: 'hidden' },
              '#ledgerworks-party-ledger-print-sheet, #ledgerworks-party-ledger-print-sheet *': {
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
              '#ledgerworks-party-ledger-print-sheet': {
                position: 'absolute',
                left: 0,
                top: 0,
                width: '100%',
                border: 0,
                padding: 0,
                boxShadow: 'none',
              },
              '#ledgerworks-party-ledger-print-sheet thead': { display: 'table-header-group' },
              '#ledgerworks-party-ledger-print-sheet tfoot': { display: 'table-row-group' },
              '#ledgerworks-party-ledger-print-sheet tr': {
                breakInside: 'avoid',
                pageBreakInside: 'avoid',
              },
            },
          }}
        />
      )}

      <Dialog
        open={open}
        onClose={() => {
          if (!exporting) setOpen(false);
        }}
        maxWidth="lg"
        fullWidth
        aria-labelledby={titleId}
      >
        <DialogTitle id={titleId} sx={{ '@media print': { display: 'none' } }}>
          Party Ledger — {party.name}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {error && <Alert severity="error">{error}</Alert>}

            <Paper
              id="ledgerworks-party-ledger-print-sheet"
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
                    <Typography variant="h5" component="p" color="primary.main" fontWeight={700}>
                      Party Ledger
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Printed: {printedDate}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {dateRangeLabel} ({totals.entryCount}{' '}
                      {totals.entryCount === 1 ? 'entry' : 'entries'})
                    </Typography>
                  </Box>
                </Stack>

                <Divider />

                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <Typography variant="caption" color="text.secondary" display="block">
                      Party
                    </Typography>
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                    >
                      <Typography variant="subtitle2">{party.name}</Typography>
                      <Chip
                        size="small"
                        label={party.active ? 'Active' : 'Inactive'}
                        color={party.active ? 'success' : 'default'}
                      />
                    </Stack>
                    <Typography variant="body2" color="text.secondary">
                      Type: {partyTypeLabel(party.type)}
                    </Typography>
                    {addressParts.length > 0 && (
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ whiteSpace: 'pre-line' }}
                      >
                        {addressParts.join(', ')}
                      </Typography>
                    )}
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6 }}>
                    <Stack spacing={0.5}>
                      {projectFilterLabel && (
                        <Typography variant="body2">
                          <strong>Project:</strong> {projectFilterLabel}
                        </Typography>
                      )}
                      {party.contactName.trim() && (
                        <Typography variant="body2">
                          <strong>Contact person:</strong> {party.contactName}
                        </Typography>
                      )}
                      {party.phone.trim() && (
                        <Typography variant="body2">
                          <strong>Phone:</strong> {party.phone}
                        </Typography>
                      )}
                      {party.email.trim() && (
                        <Typography variant="body2">
                          <strong>Email:</strong> {party.email}
                        </Typography>
                      )}
                    </Stack>
                  </Grid>
                </Grid>

                <TableContainer component={Paper} variant="outlined">
                  <Table size="small" aria-label="Party ledger print entries">
                    <TableHead>
                      <TableRow sx={{ bgcolor: 'action.hover' }}>
                        <TableCell>Date</TableCell>
                        <TableCell>Project name</TableCell>
                        <TableCell>Type</TableCell>
                        <TableCell>Type of work</TableCell>
                        <TableCell align="right">Number of workers</TableCell>
                        <TableCell>Account</TableCell>
                        <TableCell>Narration</TableCell>
                        <TableCell align="right">Debit</TableCell>
                        <TableCell align="right">Credit</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {ledger.entries.length === 0 ? (
                        <TableRow>
                          <TableCell
                            colSpan={9}
                            align="center"
                            sx={{ py: 3, color: 'text.secondary' }}
                          >
                            No posted entries with this party yet.
                          </TableCell>
                        </TableRow>
                      ) : (
                        ledger.entries.map((entry) => (
                          <TableRow key={`${entry.voucherId}-${entry.lineNo}`}>
                            <TableCell>{formatIsoDate(entry.voucherDate)}</TableCell>
                            <TableCell>{entry.projectName || '—'}</TableCell>
                            <TableCell>{voucherTypeLabel(entry.voucherType)}</TableCell>
                            <TableCell>{entry.workType || '—'}</TableCell>
                            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              {entry.workers != null ? String(entry.workers) : '—'}
                            </TableCell>
                            <TableCell>{PARTY_SIDE_LABELS[entry.side]}</TableCell>
                            <TableCell>{entry.narration || '—'}</TableCell>
                            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              {entry.debitPaise ? formatPaise(entry.debitPaise) : '—'}
                            </TableCell>
                            <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              {entry.creditPaise ? formatPaise(entry.creditPaise) : '—'}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                    <TableFooter>
                      <TableRow sx={{ bgcolor: 'action.hover' }}>
                        <TableCell colSpan={7} sx={{ fontWeight: 700, color: 'text.primary' }}>
                          Total ({totals.entryCount} {totals.entryCount === 1 ? 'entry' : 'entries'}
                          )
                        </TableCell>
                        <TableCell
                          align="right"
                          sx={{
                            fontWeight: 700,
                            color: 'text.primary',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {formatPaise(totals.totalDebitPaise)}
                        </TableCell>
                        <TableCell
                          align="right"
                          sx={{
                            fontWeight: 700,
                            color: 'text.primary',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {formatPaise(totals.totalCreditPaise)}
                        </TableCell>
                      </TableRow>
                    </TableFooter>
                  </Table>
                </TableContainer>

                <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <TableContainer component={Paper} variant="outlined" sx={{ maxWidth: 420 }}>
                    <Table size="small" aria-label="Party ledger print totals">
                      <TableBody>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 700 }}>Total debit</TableCell>
                          <TableCell
                            align="right"
                            sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                          >
                            {formatPaise(totals.totalDebitPaise)}
                          </TableCell>
                        </TableRow>
                        <TableRow>
                          <TableCell sx={{ fontWeight: 700 }}>Total credit</TableCell>
                          <TableCell
                            align="right"
                            sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                          >
                            {formatPaise(totals.totalCreditPaise)}
                          </TableCell>
                        </TableRow>
                        <TableRow sx={{ bgcolor: 'action.hover' }}>
                          <TableCell sx={{ fontWeight: 700 }}>Payable to party</TableCell>
                          <TableCell
                            align="right"
                            sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                          >
                            {formatPaise(totals.payablePaise)}
                          </TableCell>
                        </TableRow>
                        <TableRow sx={{ bgcolor: 'action.hover' }}>
                          <TableCell sx={{ fontWeight: 700 }}>Receivable from party</TableCell>
                          <TableCell
                            align="right"
                            sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                          >
                            {formatPaise(totals.receivablePaise)}
                          </TableCell>
                        </TableRow>
                      </TableBody>
                    </Table>
                  </TableContainer>
                </Box>
              </Stack>
            </Paper>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'wrap', gap: 1, '@media print': { display: 'none' } }}>
          <Button onClick={() => setOpen(false)} disabled={exporting}>
            Close
          </Button>
          <Button
            variant="outlined"
            startIcon={<PrintIcon />}
            onClick={() => window.print()}
            disabled={exporting}
          >
            Print
          </Button>
          <Button
            variant="contained"
            startIcon={
              exporting ? <CircularProgress size={16} color="inherit" /> : <PictureAsPdfIcon />
            }
            onClick={() => void handleDownloadPdf()}
            disabled={exporting}
          >
            Download PDF
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={notice !== null}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </>
  );
}
