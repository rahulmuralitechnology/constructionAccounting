import { useMemo, useState, type ChangeEvent } from 'react';
import { Link as RouterLink, useLoaderData, useSearchParams } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { styled } from '@mui/material/styles';
import DownloadIcon from '@mui/icons-material/Download';
import PublishIcon from '@mui/icons-material/Publish';
import TableViewIcon from '@mui/icons-material/TableView';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  BULK_IMPORT_KINDS,
  BULK_IMPORT_KIND_LABELS,
  BULK_IMPORT_TEMPLATE_HEADERS,
  can,
  formatPaise,
  isBulkImportKind,
  type BulkImportCommitResult,
  type BulkImportKind,
  type BulkImportPreviewResult,
  type BulkImportPreviewRow,
  type CompanySummary,
} from '@ledgerworks/domain';
import {
  ApiError,
  commitBulkImport,
  downloadBulkImportTemplate,
  previewBulkImport,
  triggerBlobDownload,
  type BulkImportUploadPayload,
} from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { readBase64 } from '../attachments/file-utils';
import { CompanyHeader } from '../company/CompanyHeader';

export interface BulkImportData {
  company: CompanySummary;
}

interface PreviewGridRow extends BulkImportPreviewRow {
  errorsText: string;
}

const HiddenFileInput = styled('input')({
  clip: 'rect(0 0 0 0)',
  clipPath: 'inset(50%)',
  height: '1px',
  overflow: 'hidden',
  position: 'absolute',
  bottom: 0,
  left: 0,
  whiteSpace: 'nowrap',
  width: '1px',
});

const KIND_DESCRIPTIONS: Record<BulkImportKind, string> = {
  parties:
    'Import customers, suppliers, subcontractors, labour contractors, and employees with Indian GSTIN, PAN, state code, payment terms, and TDS defaults.',
  ledgers:
    'Import chart-of-accounts ledgers mapped to ledger groups, required cost dimensions, project cost categories, and default tax codes.',
  opening_balances:
    'Import brought-forward Trial Balance opening debits and credits for the company’s opening financial year. Total debits must equal total credits.',
  projects:
    'Import construction projects with client codes, project managers, contract values, start/end dates, statuses, and category budgets.',
};

const DESTINATION_BY_KIND: Record<BulkImportKind, { label: string; segment: string }> = {
  parties: { label: 'Parties', segment: 'parties' },
  ledgers: { label: 'Ledgers', segment: 'ledgers' },
  opening_balances: { label: 'Trial balance', segment: 'trial-balance' },
  projects: { label: 'Projects', segment: 'projects' },
};

function canImportKind(role: CompanySummary['role'], kind: BulkImportKind): boolean {
  return can(
    role,
    kind === 'projects' ? 'projects' : 'accounting',
    kind === 'opening_balances' ? 'post' : 'create',
  );
}

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function BulkImportPage() {
  const { company } = useLoaderData() as BulkImportData;
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialKindParam = searchParams.get('kind');
  const defaultKind: BulkImportKind = isBulkImportKind(initialKindParam)
    ? initialKindParam
    : canImportKind(company.role, 'parties')
      ? 'parties'
      : 'projects';

  const [kind, setKind] = useState<BulkImportKind>(defaultKind);
  const [downloading, setDownloading] = useState<'csv' | 'xlsx' | null>(null);
  const [selectedFileName, setSelectedFileName] = useState('');
  const [uploadPayload, setUploadPayload] = useState<BulkImportUploadPayload | null>(null);
  const [preview, setPreview] = useState<BulkImportPreviewResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [commitResult, setCommitResult] = useState<BulkImportCommitResult | null>(null);

  const canImport = canImportKind(company.role, kind);

  function resetState(nextKind: BulkImportKind) {
    setKind(nextKind);
    setSearchParams({ kind: nextKind }, { replace: true });
    setSelectedFileName('');
    setUploadPayload(null);
    setPreview(null);
    setErrorMessage(null);
    setCommitResult(null);
  }

  async function handleDownloadTemplate(format: 'csv' | 'xlsx') {
    setDownloading(format);
    setErrorMessage(null);
    try {
      const { blob, filename } = await downloadBulkImportTemplate(company.id, kind, format);
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : UNREACHABLE);
    } finally {
      setDownloading(null);
    }
  }

  async function runPreview(payload: BulkImportUploadPayload) {
    setValidating(true);
    setErrorMessage(null);
    setCommitResult(null);
    try {
      const result = await previewBulkImport(company.id, kind, payload);
      setPreview(result);
    } catch (err) {
      setPreview(null);
      setErrorMessage(err instanceof ApiError ? err.message : UNREACHABLE);
    } finally {
      setValidating(false);
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!file) return;

    setSelectedFileName(file.name);
    setCommitResult(null);
    setErrorMessage(null);

    try {
      const contentBase64 = await readBase64(file);
      const format: 'csv' | 'xlsx' | undefined = file.name.toLowerCase().endsWith('.xlsx')
        ? 'xlsx'
        : file.name.toLowerCase().endsWith('.csv')
          ? 'csv'
          : undefined;
      const payload: BulkImportUploadPayload = {
        fileName: file.name,
        ...(format ? { format } : {}),
        contentBase64,
      };
      setUploadPayload(payload);
      await runPreview(payload);
    } catch {
      setErrorMessage('The selected file could not be read.');
    }
  }

  async function handleCommit() {
    if (!uploadPayload || !preview?.valid) return;
    setCommitting(true);
    setErrorMessage(null);
    try {
      const result = await commitBulkImport(company.id, kind, uploadPayload);
      setCommitResult(result);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage(err.message);
        const maybePreview = err.data?.preview as BulkImportPreviewResult | undefined;
        if (maybePreview) setPreview(maybePreview);
      } else {
        setErrorMessage(UNREACHABLE);
      }
    } finally {
      setCommitting(false);
    }
  }

  function handleDownloadErrorReport() {
    if (!preview) return;
    const blob = new Blob([preview.downloadableErrorCsv], { type: 'text/csv;charset=utf-8' });
    triggerBlobDownload(blob, `${kind.replaceAll('_', '-')}-error-report.csv`);
  }

  const gridRows = useMemo<PreviewGridRow[]>(() => {
    if (!preview) return [];
    return preview.rows.map((row) => ({
      ...row,
      errorsText:
        row.errors.length > 0
          ? row.errors.map((err) => `${err.column}: ${err.message}`).join('; ')
          : '—',
    }));
  }, [preview]);

  const columns = useMemo<GridColDef<PreviewGridRow>[]>(() => {
    const base: GridColDef<PreviewGridRow>[] = [
      {
        field: 'rowNumber',
        headerName: 'Row #',
        width: 85,
        type: 'number',
        align: 'right',
        headerAlign: 'right',
      },
      { field: 'identifier', headerName: 'Record', minWidth: 160, flex: 1 },
      { field: 'details', headerName: 'Details', minWidth: 200, flex: 1.2 },
    ];

    if (kind === 'opening_balances') {
      base.push(
        {
          field: 'debitPaise',
          headerName: 'Debit',
          width: 145,
          type: 'number',
          align: 'right',
          headerAlign: 'right',
          valueFormatter: (value: number | null) =>
            value !== null && value > 0 ? formatPaise(value) : '—',
        },
        {
          field: 'creditPaise',
          headerName: 'Credit',
          width: 145,
          type: 'number',
          align: 'right',
          headerAlign: 'right',
          valueFormatter: (value: number | null) =>
            value !== null && value > 0 ? formatPaise(value) : '—',
        },
      );
    } else if (kind === 'parties' || kind === 'projects') {
      base.push({
        field: 'amountPaise',
        headerName: kind === 'parties' ? 'Credit limit' : 'Contract value',
        width: 155,
        type: 'number',
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number | null) =>
          value !== null && value > 0 ? formatPaise(value) : '—',
      });
    }

    base.push(
      {
        field: 'status',
        headerName: 'Status',
        width: 105,
        renderCell: ({ value }) => (
          <Chip
            size="small"
            label={value === 'valid' ? 'Valid' : 'Error'}
            color={value === 'valid' ? 'success' : 'error'}
          />
        ),
      },
      {
        field: 'errorsText',
        headerName: 'Row errors',
        minWidth: 280,
        flex: 2,
      },
    );

    return base;
  }, [kind]);

  const destination = DESTINATION_BY_KIND[kind];
  const importDisabled =
    !preview ||
    !preview.valid ||
    preview.errorCount > 0 ||
    preview.validCount === 0 ||
    validating ||
    committing ||
    !canImport ||
    isOfflineReadOnly ||
    Boolean(commitResult);

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader company={company} title="Bulk import" />

        <Paper variant="outlined">
          <Tabs
            value={kind}
            onChange={(_, nextKind: BulkImportKind) => resetState(nextKind)}
            aria-label="Import type"
            variant="scrollable"
            scrollButtons="auto"
          >
            {BULK_IMPORT_KINDS.map((option) => (
              <Tab key={option} value={option} label={BULK_IMPORT_KIND_LABELS[option]} />
            ))}
          </Tabs>
        </Paper>

        {!canImport && (
          <Alert severity="warning">
            Your role allows viewing and downloading templates, but does not allow importing{' '}
            {BULK_IMPORT_KIND_LABELS[kind].toLowerCase()} in this company.
          </Alert>
        )}

        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Stack spacing={2}>
            <Box>
              <Typography variant="h6" component="h2">
                1. Download template
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                {KIND_DESCRIPTIONS[kind]}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                Columns: {BULK_IMPORT_TEMPLATE_HEADERS[kind].join(', ')}
              </Typography>
            </Box>

            <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
              <Button
                variant="outlined"
                startIcon={
                  downloading === 'csv' ? (
                    <CircularProgress size={16} color="inherit" />
                  ) : (
                    <DownloadIcon />
                  )
                }
                disabled={downloading !== null}
                onClick={() => void handleDownloadTemplate('csv')}
              >
                Download CSV template
              </Button>
              <Button
                variant="outlined"
                startIcon={
                  downloading === 'xlsx' ? (
                    <CircularProgress size={16} color="inherit" />
                  ) : (
                    <TableViewIcon />
                  )
                }
                disabled={downloading !== null}
                onClick={() => void handleDownloadTemplate('xlsx')}
              >
                Download Excel (.xlsx) template
              </Button>
            </Stack>
          </Stack>
        </Paper>

        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Stack spacing={2}>
            <Box>
              <Typography variant="h6" component="h2">
                2. Upload &amp; validate file
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                Upload a filled CSV or Excel (.xlsx) file to validate every row before anything is
                saved. Imports are all-or-nothing: if any row has an error, nothing is imported.
              </Typography>
            </Box>

            <Stack
              direction="row"
              spacing={2}
              useFlexGap
              sx={{ alignItems: 'center', flexWrap: 'wrap' }}
            >
              <Button
                component="label"
                variant="outlined"
                startIcon={
                  validating ? <CircularProgress size={16} color="inherit" /> : <UploadFileIcon />
                }
                disabled={!canImport || isOfflineReadOnly || validating || committing}
              >
                Choose CSV or Excel (.xlsx) file
                <HiddenFileInput
                  type="file"
                  accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  aria-label="Bulk import file"
                  onChange={(event) => void handleFileChange(event)}
                />
              </Button>
              {uploadPayload && (
                <Button
                  variant="outlined"
                  disabled={!canImport || isOfflineReadOnly || validating || committing}
                  onClick={() => void runPreview(uploadPayload)}
                >
                  Validate file
                </Button>
              )}
              <Typography variant="body2" color={selectedFileName ? 'text.primary' : 'text.secondary'}>
                {selectedFileName || 'No file selected'}
              </Typography>
            </Stack>

            {errorMessage && (
              <Alert severity="error" onClose={() => setErrorMessage(null)}>
                {errorMessage}
              </Alert>
            )}
          </Stack>
        </Paper>

        {commitResult && (
          <Alert
            severity="success"
            action={
              <Button
                component={RouterLink}
                to={`/c/${company.id}/${destination.segment}`}
                size="small"
                color="inherit"
              >
                View {destination.label}
              </Button>
            }
          >
            Imported {commitResult.importedCount}{' '}
            {BULK_IMPORT_KIND_LABELS[commitResult.kind].toLowerCase()} cleanly.
          </Alert>
        )}

        {preview && (
          <Paper variant="outlined" sx={{ p: 2.5 }}>
            <Stack spacing={2}>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={2}
                sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
              >
                <Box>
                  <Typography variant="h6" component="h2">
                    3. Validation preview
                  </Typography>
                </Box>
                <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                  <Chip label={`Total rows: ${preview.totalRows}`} />
                  <Chip
                    label={`Valid: ${preview.validCount}`}
                    color={preview.validCount > 0 ? 'success' : 'default'}
                  />
                  <Chip
                    label={`Errors: ${preview.errorCount}`}
                    color={preview.errorCount > 0 ? 'error' : 'default'}
                  />
                </Stack>
              </Stack>

              {!preview.valid && (
                <Alert
                  severity="error"
                  aria-label="Validation summary"
                  action={
                    <Button
                      color="inherit"
                      size="small"
                      startIcon={<DownloadIcon />}
                      onClick={handleDownloadErrorReport}
                    >
                      Download error report CSV
                    </Button>
                  }
                >
                  Import blocked: fix all errors before importing. Zero records were imported.
                  {preview.summaryErrors.length > 0 && (
                    <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5 }}>
                      {preview.summaryErrors.map((msg) => (
                        <li key={msg}>{msg}</li>
                      ))}
                    </Box>
                  )}
                </Alert>
              )}

              {preview.valid && !commitResult && (
                <Alert severity="success">
                  All {preview.validCount} row{preview.validCount === 1 ? '' : 's'} passed
                  validation and {preview.validCount === 1 ? 'is' : 'are'} ready to import.
                </Alert>
              )}

              {preview.rows.length > 0 && (
                <Paper variant="outlined">
                  <DataGrid
                    aria-label="Validation preview"
                    rows={gridRows}
                    columns={columns}
                    getRowId={(row) => row.rowNumber}
                    getRowHeight={() => 'auto'}
                    autoHeight
                    disableVirtualization
                    disableRowSelectionOnClick
                    hideFooter={gridRows.length <= 25}
                    sx={{
                      border: 0,
                      '& .MuiDataGrid-cell': {
                        py: 1,
                        display: 'flex',
                        alignItems: 'center',
                        whiteSpace: 'normal',
                        lineHeight: 1.4,
                      },
                    }}
                  />
                </Paper>
              )}

              <Stack direction="row" spacing={2} sx={{ justifyContent: 'flex-end' }}>
                <Button
                  variant="contained"
                  startIcon={
                    committing ? <CircularProgress size={16} color="inherit" /> : <PublishIcon />
                  }
                  disabled={importDisabled}
                  onClick={() => void handleCommit()}
                >
                  {committing ? 'Importing…' : 'Import valid rows'}
                </Button>
              </Stack>
            </Stack>
          </Paper>
        )}
      </Stack>
    </Container>
  );
}
