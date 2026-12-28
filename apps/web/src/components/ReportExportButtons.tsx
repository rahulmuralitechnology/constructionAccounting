import { useState } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import DownloadIcon from '@mui/icons-material/Download';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import TableViewIcon from '@mui/icons-material/TableView';
import {
  can,
  type CompanySummary,
  type ExportableReportKind,
  type ReportExportFormat,
} from '@ledgerworks/domain';
import { ApiError, exportReportFile, triggerBlobDownload, type ExportReportParams } from '../api';

export interface ReportExportButtonsProps {
  company: CompanySummary;
  report: ExportableReportKind;
  params?: Omit<ExportReportParams, 'report' | 'format'>;
  disabled?: boolean;
}

/**
 * Shared Excel (.xlsx), CSV, and PDF export toolbar for accounting and project reports.
 * Hidden automatically when the user does not hold `accounting:export` permission.
 */
export function ReportExportButtons({
  company,
  report,
  params,
  disabled = false,
}: ReportExportButtonsProps) {
  const [exporting, setExporting] = useState<ReportExportFormat | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!can(company.role, 'accounting', 'export')) {
    return null;
  }

  async function handleExport(format: ReportExportFormat) {
    setExporting(format);
    setError(null);
    try {
      const { blob, filename } = await exportReportFile(company.id, {
        ...params,
        report,
        format,
      });
      triggerBlobDownload(blob, filename);
      setNotice(`Exported ${filename}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not export report.');
    } finally {
      setExporting(null);
    }
  }

  const busy = exporting !== null;

  return (
    <>
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <Button
          variant="outlined"
          size="small"
          startIcon={
            exporting === 'xlsx' ? (
              <CircularProgress size={16} color="inherit" />
            ) : (
              <TableViewIcon />
            )
          }
          disabled={disabled || busy}
          onClick={() => void handleExport('xlsx')}
        >
          Export Excel
        </Button>
        <Button
          variant="outlined"
          size="small"
          startIcon={
            exporting === 'csv' ? <CircularProgress size={16} color="inherit" /> : <DownloadIcon />
          }
          disabled={disabled || busy}
          onClick={() => void handleExport('csv')}
        >
          Export CSV
        </Button>
        <Button
          variant="contained"
          size="small"
          startIcon={
            exporting === 'pdf' ? (
              <CircularProgress size={16} color="inherit" />
            ) : (
              <PictureAsPdfIcon />
            )
          }
          disabled={disabled || busy}
          onClick={() => void handleExport('pdf')}
        >
          Export PDF
        </Button>
      </Stack>

      <Snackbar
        open={notice !== null}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
      <Snackbar open={error !== null} autoHideDuration={6000} onClose={() => setError(null)}>
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      </Snackbar>
    </>
  );
}
