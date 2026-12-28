import { useEffect, useId, useState } from 'react';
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
  type CompanySummary,
  type DocumentTemplate,
  type DocumentTemplateType,
  type PrintableDocumentType,
} from '@ledgerworks/domain';
import { ApiError, exportDocumentPdf, getDocumentTemplate, triggerBlobDownload } from '../api';

export interface PrintDocumentColumn {
  header: string;
  align?: 'left' | 'right';
}

export interface PrintDocumentSummaryLine {
  label: string;
  value: string;
  bold?: boolean;
}

export interface PrintDocumentExtraSection {
  title: string;
  subtitle?: string;
  columns: readonly PrintDocumentColumn[];
  rows: readonly (readonly string[])[];
  footerNote?: string;
}

export interface PrintDocumentDialogProps {
  company: CompanySummary;
  documentType: PrintableDocumentType;
  documentId: string;
  documentTitle: string;
  documentNumber: string;
  documentDate: string;
  dueDate?: string | null;
  statusLabel?: string | null;
  partyLabel?: string | null;
  partyName?: string | null;
  partyGstin?: string | null;
  partyPan?: string | null;
  companyGstin?: string | null;
  companyPan?: string | null;
  bankDetails?: readonly string[];
  projectLabel?: string | null;
  reference?: string | null;
  narration?: string | null;
  metadata?: readonly { label: string; value: string }[];
  columns: readonly PrintDocumentColumn[];
  rows: readonly (readonly string[])[];
  tableFooterRows?: readonly (readonly string[])[];
  tableTitle?: string;
  preserveDocumentTitle?: boolean;
  summaryLines: readonly PrintDocumentSummaryLine[];
  extraSections?: readonly PrintDocumentExtraSection[];
  template?: DocumentTemplate | null;
  onExported?: () => void | Promise<void>;
}

function mappedTemplateType(documentType: PrintableDocumentType): DocumentTemplateType | null {
  if (documentType === 'invoice') return 'invoice';
  if (documentType === 'voucher') return 'voucher';
  if (documentType === 'claim') return 'expense_claim';
  return null;
}

/**
 * MUI Print Preview & Audited PDF Download button + dialog for Invoices, Bills, Vouchers, and Claims.
 * Hidden automatically when the user lacks `accounting:export` permission.
 */
export function PrintDocumentDialog(props: PrintDocumentDialogProps) {
  const {
    company,
    documentType,
    documentId,
    documentTitle,
    documentNumber,
    documentDate,
    dueDate,
    statusLabel,
    partyLabel,
    partyName,
    partyGstin,
    partyPan,
    companyGstin,
    companyPan,
    bankDetails = [],
    projectLabel,
    reference,
    narration,
    metadata = [],
    columns,
    rows,
    tableFooterRows = [],
    tableTitle,
    preserveDocumentTitle = false,
    summaryLines,
    extraSections = [],
    template: initialTemplate = null,
    onExported,
  } = props;

  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [liveTemplate, setLiveTemplate] = useState<DocumentTemplate | null>(initialTemplate);

  useEffect(() => {
    setLiveTemplate(initialTemplate);
  }, [initialTemplate]);

  useEffect(() => {
    if (!open) return;
    const tplType = mappedTemplateType(documentType);
    if (!tplType) return;
    let active = true;
    void getDocumentTemplate(company.id, tplType)
      .then((fetched) => {
        if (active) setLiveTemplate(fetched);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open, company.id, documentType]);

  if (!can(company.role, 'accounting', 'export')) {
    return null;
  }

  const effectiveTemplate = liveTemplate ?? initialTemplate;
  const fields = effectiveTemplate?.fields;
  const showGstin = false;
  const showPan = false;
  const showPlaceOfSupply = fields?.showPlaceOfSupply ?? true;
  const showProject = fields?.showProject ?? true;
  const showSite = fields?.showSite ?? true;
  const showNarration = fields?.showNarration ?? true;
  const showReference = fields?.showReference ?? true;
  const showDueDate = fields?.showDueDate ?? true;
  const showBankDetails = fields?.showBankDetails ?? true;

  const displayTitle =
    !preserveDocumentTitle &&
    effectiveTemplate &&
    (documentType !== 'voucher' || effectiveTemplate.configured)
      ? effectiveTemplate.title || documentTitle
      : documentTitle;

  const filteredMetadata = metadata.filter((item) => {
    if (
      item.label === 'Place of supply' ||
      item.label === 'Supply type' ||
      item.label === 'Input tax (ITC)' ||
      item.label === 'TDS'
    ) {
      return false;
    }
    if (!showPlaceOfSupply && item.label === 'Supply type') {
      return false;
    }
    if (!showSite && item.label === 'Site') {
      return false;
    }
    return true;
  });

  const visibleProjectLabel = showProject ? projectLabel : null;

  async function handleDownloadPdf() {
    setExporting(true);
    setError(null);
    try {
      const { blob, filename } = await exportDocumentPdf(company.id, documentType, documentId);
      triggerBlobDownload(blob, filename);
      setNotice(`Exported ${filename}.`);
      await onExported?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not export document PDF.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <Button variant="outlined" startIcon={<PrintIcon />} onClick={() => setOpen(true)}>
        Print / PDF
      </Button>

      {open && (
        <GlobalStyles
          styles={{
            '@media print': {
              'body *': { visibility: 'hidden' },
              '#ledgerworks-print-sheet, #ledgerworks-print-sheet *': { visibility: 'visible' },
              '#ledgerworks-print-sheet': {
                position: 'fixed',
                left: 0,
                top: 0,
                width: '100%',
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
        maxWidth="md"
        fullWidth
        aria-labelledby={titleId}
      >
        <DialogTitle id={titleId} sx={{ '@media print': { display: 'none' } }}>
          {displayTitle} {documentNumber}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {error && <Alert severity="error">{error}</Alert>}

            <Paper
              id="ledgerworks-print-sheet"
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
                    {effectiveTemplate?.logoDataUrl ? (
                      <Box
                        component="img"
                        src={effectiveTemplate.logoDataUrl}
                        alt={effectiveTemplate.logoFileName || 'Company logo'}
                        sx={{
                          maxHeight: 56,
                          maxWidth: 180,
                          objectFit: 'contain',
                          mb: 1,
                          display: 'block',
                        }}
                      />
                    ) : effectiveTemplate?.logoFileName ? (
                      <Chip size="small" label={effectiveTemplate.logoFileName} sx={{ mb: 1 }} />
                    ) : null}
                    <Typography variant="h6" component="p">
                      {company.legalName}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Company code: {company.code}
                    </Typography>
                    {showGstin && companyGstin && (
                      <Typography variant="body2" color="text.secondary">
                        GSTIN: {companyGstin}
                      </Typography>
                    )}
                    {showPan && companyPan && (
                      <Typography variant="body2" color="text.secondary">
                        PAN: {companyPan}
                      </Typography>
                    )}
                  </Box>
                  <Box sx={{ textAlign: { sm: 'right' } }}>
                    <Typography variant="h5" component="p" color="primary.main" fontWeight={700}>
                      {displayTitle}
                    </Typography>
                    <Typography variant="subtitle1" fontWeight={600} color="secondary.main">
                      {documentNumber}
                    </Typography>
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{ justifyContent: { sm: 'flex-end' }, mt: 0.5, alignItems: 'center' }}
                    >
                      <Typography variant="body2" color="text.secondary">
                        Date: {documentDate}
                      </Typography>
                      {statusLabel && <Chip size="small" label={statusLabel} />}
                    </Stack>
                    {showDueDate && dueDate && (
                      <Typography variant="body2" color="text.secondary">
                        Due date: {dueDate}
                      </Typography>
                    )}
                    {showReference && reference && (
                      <Typography variant="body2" color="text.secondary">
                        Ref: {reference}
                      </Typography>
                    )}
                  </Box>
                </Stack>

                <Divider />

                {(partyName || visibleProjectLabel || filteredMetadata.length > 0) && (
                  <Grid container spacing={2}>
                    {partyName && (
                      <Grid size={{ xs: 12, sm: 6 }}>
                        <Typography variant="caption" color="text.secondary" display="block">
                          {partyLabel ?? 'Party'}
                        </Typography>
                        <Typography variant="subtitle2">{partyName}</Typography>
                        {showGstin && partyGstin && (
                          <Typography variant="body2" color="text.secondary">
                            GSTIN: {partyGstin}
                          </Typography>
                        )}
                        {showPan && partyPan && (
                          <Typography variant="body2" color="text.secondary">
                            PAN: {partyPan}
                          </Typography>
                        )}
                      </Grid>
                    )}
                    <Grid size={{ xs: 12, sm: partyName ? 6 : 12 }}>
                      <Stack spacing={0.5}>
                        {visibleProjectLabel && (
                          <Typography variant="body2">
                            <strong>Project:</strong> {visibleProjectLabel}
                          </Typography>
                        )}
                        {filteredMetadata.map((item) => (
                          <Typography key={item.label} variant="body2">
                            <strong>{item.label}:</strong> {item.value}
                          </Typography>
                        ))}
                      </Stack>
                    </Grid>
                  </Grid>
                )}

                {effectiveTemplate?.headerNote?.trim() && (
                  <Typography variant="body2" color="text.secondary">
                    {effectiveTemplate.headerNote}
                  </Typography>
                )}

                {tableTitle && (
                  <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: -1.5 }}>
                    {tableTitle}
                  </Typography>
                )}

                <TableContainer component={Paper} variant="outlined">
                  <Table size="small" aria-label={`${displayTitle} print lines`}>
                    <TableHead>
                      <TableRow sx={{ bgcolor: 'action.hover' }}>
                        {columns.map((col) => (
                          <TableCell key={col.header} align={col.align ?? 'left'}>
                            {col.header}
                          </TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {rows.map((cells, rIdx) => (
                        <TableRow key={rIdx}>
                          {columns.map((col, cIdx) => (
                            <TableCell
                              key={col.header}
                              align={col.align ?? 'left'}
                              sx={
                                col.align === 'right'
                                  ? { fontVariantNumeric: 'tabular-nums' }
                                  : undefined
                              }
                            >
                              {cells[cIdx] ?? ''}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                    {tableFooterRows.length > 0 && (
                      <TableFooter>
                        {tableFooterRows.map((cells, rIdx) => (
                          <TableRow key={rIdx} sx={{ bgcolor: 'action.hover' }}>
                            {columns.map((col, cIdx) => (
                              <TableCell
                                key={col.header}
                                align={col.align ?? 'left'}
                                sx={{
                                  fontWeight: 700,
                                  color: 'text.primary',
                                  ...(col.align === 'right'
                                    ? { fontVariantNumeric: 'tabular-nums' }
                                    : {}),
                                }}
                              >
                                {cells[cIdx] ?? ''}
                              </TableCell>
                            ))}
                          </TableRow>
                        ))}
                      </TableFooter>
                    )}
                  </Table>
                </TableContainer>

                {summaryLines.length > 0 && (
                  <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <TableContainer component={Paper} variant="outlined" sx={{ maxWidth: 420 }}>
                      <Table size="small" aria-label={`${displayTitle} print totals`}>
                        <TableBody>
                          {summaryLines.map((line) => (
                            <TableRow
                              key={line.label}
                              sx={line.bold ? { bgcolor: 'action.hover' } : undefined}
                            >
                              <TableCell sx={line.bold ? { fontWeight: 700 } : undefined}>
                                {line.label}
                              </TableCell>
                              <TableCell
                                align="right"
                                sx={{
                                  fontVariantNumeric: 'tabular-nums',
                                  ...(line.bold ? { fontWeight: 700 } : {}),
                                }}
                              >
                                {line.value}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Box>
                )}

                {showBankDetails && bankDetails.length > 0 && (
                  <Box>
                    <Typography variant="caption" color="text.secondary" display="block">
                      Bank details
                    </Typography>
                    {bankDetails.map((line) => (
                      <Typography key={line} variant="body2">
                        {line}
                      </Typography>
                    ))}
                  </Box>
                )}

                {showNarration && narration && (
                  <Box>
                    <Typography variant="caption" color="text.secondary" display="block">
                      Narration
                    </Typography>
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
                      {narration}
                    </Typography>
                  </Box>
                )}

                {extraSections.map((section) => (
                  <Box key={section.title}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
                      {section.title}
                    </Typography>
                    {section.subtitle && (
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        sx={{ mb: 0.5 }}
                      >
                        {section.subtitle}
                      </Typography>
                    )}
                    <TableContainer component={Paper} variant="outlined">
                      <Table size="small" aria-label={section.title}>
                        <TableHead>
                          <TableRow sx={{ bgcolor: 'action.hover' }}>
                            {section.columns.map((col) => (
                              <TableCell key={col.header} align={col.align ?? 'left'}>
                                {col.header}
                              </TableCell>
                            ))}
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {section.rows.map((cells, rIdx) => (
                            <TableRow key={rIdx}>
                              {section.columns.map((col, cIdx) => (
                                <TableCell
                                  key={col.header}
                                  align={col.align ?? 'left'}
                                  sx={
                                    col.align === 'right'
                                      ? { fontVariantNumeric: 'tabular-nums' }
                                      : undefined
                                  }
                                >
                                  {cells[cIdx] ?? ''}
                                </TableCell>
                              ))}
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                    {section.footerNote && (
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        sx={{ mt: 0.5 }}
                      >
                        {section.footerNote}
                      </Typography>
                    )}
                  </Box>
                ))}

                {effectiveTemplate?.termsAndConditions?.trim() && (
                  <Box>
                    <Typography variant="caption" color="text.secondary" display="block">
                      Terms and conditions
                    </Typography>
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
                      {effectiveTemplate.termsAndConditions}
                    </Typography>
                  </Box>
                )}

                {effectiveTemplate?.footerNote?.trim() && (
                  <>
                    <Divider />
                    <Typography variant="caption" color="text.secondary">
                      {effectiveTemplate.footerNote}
                    </Typography>
                  </>
                )}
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
