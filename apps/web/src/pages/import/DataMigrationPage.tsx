import { useEffect, useState, type ChangeEvent } from 'react';
import { Link as RouterLink, useLoaderData } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Container from '@mui/material/Container';
import FormControl from '@mui/material/FormControl';
import Grid from '@mui/material/Grid';
import InputLabel from '@mui/material/InputLabel';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Select from '@mui/material/Select';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { styled } from '@mui/material/styles';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import DownloadIcon from '@mui/icons-material/Download';
import PublishIcon from '@mui/icons-material/Publish';
import SyncAltIcon from '@mui/icons-material/SyncAlt';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  MIGRATION_SOURCE_FORMATS,
  MIGRATION_SOURCE_FORMAT_LABELS,
  can,
  formatPaise,
  type CompanySummary,
  type FinancialYear,
  type MigrationBatchSummary,
  type MigrationPreviewResult,
  type MigrationPreviewRow,
  type MigrationReconciliationReport,
  type MigrationReconciliationRow,
  type MigrationSourceFormat,
} from '@ledgerworks/domain';
import {
  ApiError,
  commitDataMigration,
  downloadMigrationTemplate,
  exportMigrationReconciliationReport,
  getMigrationReconciliation,
  previewDataMigration,
  triggerBlobDownload,
  type DataMigrationUploadPayload,
} from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { readBase64 } from '../attachments/file-utils';
import { CompanyHeader } from '../company/CompanyHeader';

export interface DataMigrationData {
  company: CompanySummary;
  years: FinancialYear[];
  batches: MigrationBatchSummary[];
  initialReconciliation: MigrationReconciliationReport | null;
}

const HiddenFileInput = styled('input')({
  clip: 'rect(0 0 0 0)',
  clipPath: 'inset(50%)',
  height: 1,
  overflow: 'hidden',
  position: 'absolute',
  bottom: 0,
  left: 0,
  whiteSpace: 'nowrap',
  width: 1,
});

function formatSignedPaise(paise: number): string {
  if (paise === 0) return formatPaise(0);
  const abs = formatPaise(Math.abs(paise));
  return `${abs} ${paise > 0 ? 'Dr' : 'Cr'}`;
}

export function DataMigrationPage() {
  const {
    company,
    years,
    batches: initialBatches,
    initialReconciliation,
  } = useLoaderData() as DataMigrationData;
  const { isOfflineReadOnly } = useOfflineRestrictions();

  const defaultYearId = years.find((y) => y.status === 'open')?.id ?? years[0]?.id ?? '';
  const [format, setFormat] = useState<MigrationSourceFormat>('tally_xml');
  const [yearId, setYearId] = useState<string>(defaultYearId);
  const [selectedFileName, setSelectedFileName] = useState('');
  const [uploadPayload, setUploadPayload] = useState<DataMigrationUploadPayload | null>(null);
  const [preview, setPreview] = useState<MigrationPreviewResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [batches, setBatches] = useState<MigrationBatchSummary[]>(initialBatches);
  const [reconciliation, setReconciliation] = useState<MigrationReconciliationReport | null>(
    initialReconciliation,
  );
  const [selectedBatchId, setSelectedBatchId] = useState<string>(initialBatches[0]?.id ?? '');
  const [loadingRec, setLoadingRec] = useState(false);

  const canImport =
    can(company.role, 'accounting', 'create') && can(company.role, 'accounting', 'post');

  useEffect(() => {
    setBatches(initialBatches);
    setReconciliation(initialReconciliation);
    setSelectedBatchId(initialBatches[0]?.id ?? '');
  }, [initialBatches, initialReconciliation]);

  function handleFormatChange(nextFormat: MigrationSourceFormat) {
    setFormat(nextFormat);
    setSelectedFileName('');
    setUploadPayload(null);
    setPreview(null);
    setErrorMessage(null);
  }

  async function handleDownloadSample(sampleFormat: MigrationSourceFormat) {
    setDownloading(true);
    setErrorMessage(null);
    try {
      const { blob, filename } = await downloadMigrationTemplate(company.id, sampleFormat);
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : 'Unable to download sample file.');
    } finally {
      setDownloading(false);
    }
  }

  async function runPreview(payload: DataMigrationUploadPayload) {
    setValidating(true);
    setErrorMessage(null);
    try {
      const result = await previewDataMigration(company.id, payload);
      setPreview(result);
    } catch (err) {
      setPreview(null);
      setErrorMessage(err instanceof ApiError ? err.message : 'Failed to validate migration file.');
    } finally {
      setValidating(false);
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setSelectedFileName(file.name);
    const inferredFormat: MigrationSourceFormat = file.name.toLowerCase().endsWith('.xml')
      ? 'tally_xml'
      : 'excel_workbook';
    if (inferredFormat !== format) setFormat(inferredFormat);
    try {
      const contentBase64 = await readBase64(file);
      const payload: DataMigrationUploadPayload = {
        format: inferredFormat,
        fileName: file.name,
        financialYearId: yearId || undefined,
        contentBase64,
      };
      setUploadPayload(payload);
      await runPreview(payload);
    } catch {
      setErrorMessage('Could not read the selected file.');
    }
  }

  async function handleCommit() {
    if (!uploadPayload) return;
    setCommitting(true);
    setErrorMessage(null);
    try {
      const res = await commitDataMigration(company.id, uploadPayload);
      setBatches((prev) => [res.batch, ...prev]);
      setSelectedBatchId(res.batch.id);
      setReconciliation(res.reconciliation);
      setPreview(null);
      setUploadPayload(null);
      setSelectedFileName('');
    } catch (err) {
      if (err instanceof ApiError) {
        const maybePreview = err.data?.preview as MigrationPreviewResult | undefined;
        if (maybePreview) setPreview(maybePreview);
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Migration commit failed. Check server connectivity and try again.');
      }
    } finally {
      setCommitting(false);
    }
  }

  async function handleSelectBatch(batchId: string) {
    setSelectedBatchId(batchId);
    setLoadingRec(true);
    setErrorMessage(null);
    try {
      const rec = await getMigrationReconciliation(company.id, batchId);
      setReconciliation(rec);
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : 'Unable to load reconciliation.');
    } finally {
      setLoadingRec(false);
    }
  }

  async function handleExportReconciliation(exportFormat: 'csv' | 'xlsx') {
    if (!reconciliation) return;
    setErrorMessage(null);
    try {
      const { blob, filename } = await exportMigrationReconciliationReport(
        company.id,
        reconciliation.batchId,
        exportFormat,
      );
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Unable to export reconciliation report.',
      );
    }
  }

  const previewColumns: GridColDef<MigrationPreviewRow>[] = [
    { field: 'section', headerName: 'Section', width: 150 },
    { field: 'reference', headerName: 'Reference', width: 180 },
    { field: 'detail', headerName: 'Details', flex: 1, minWidth: 220 },
    {
      field: 'debitPaise',
      headerName: 'Debit',
      width: 140,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => (value > 0 ? formatPaise(value) : '—'),
    },
    {
      field: 'creditPaise',
      headerName: 'Credit',
      width: 140,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => (value > 0 ? formatPaise(value) : '—'),
    },
    {
      field: 'status',
      headerName: 'Action',
      width: 130,
      renderCell: (params) => (
        <Chip
          size="small"
          label={params.value}
          color={
            params.value === 'Error'
              ? 'error'
              : params.value === 'Link existing'
                ? 'default'
                : 'primary'
          }
          variant="outlined"
        />
      ),
    },
  ];

  const reconciliationColumns: GridColDef<MigrationReconciliationRow>[] = [
    { field: 'ledgerName', headerName: 'Ledger', flex: 1, minWidth: 200 },
    { field: 'groupName', headerName: 'Group', width: 170 },
    {
      field: 'sourceOpeningPaise',
      headerName: 'Source opening',
      width: 150,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatSignedPaise(value),
    },
    {
      field: 'targetOpeningPaise',
      headerName: 'TB opening',
      width: 150,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatSignedPaise(value),
    },
    {
      field: 'sourceDebitPaise',
      headerName: 'Source debit',
      width: 140,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'targetDebitPaise',
      headerName: 'TB debit',
      width: 140,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'sourceCreditPaise',
      headerName: 'Source credit',
      width: 140,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'targetCreditPaise',
      headerName: 'TB credit',
      width: 140,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'sourceClosingPaise',
      headerName: 'Source closing',
      width: 150,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatSignedPaise(value),
    },
    {
      field: 'targetClosingPaise',
      headerName: 'TB closing',
      width: 150,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatSignedPaise(value),
    },
    {
      field: 'variancePaise',
      headerName: 'Variance',
      width: 130,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'matched',
      headerName: 'Status',
      width: 115,
      renderCell: (params) => (
        <Chip
          size="small"
          label={params.value ? 'Matched' : 'Variance'}
          color={params.value ? 'success' : 'error'}
        />
      ),
    },
  ];

  return (
    <Container maxWidth="xl" sx={{ py: 3 }}>
      <Stack spacing={3}>
        <CompanyHeader company={company} title="Data migration" />
        <Typography color="text.secondary">
          Import legacy ledgers, parties, projects, opening balances, and historical vouchers from
          Tally XML exports or multi-sheet Excel migration workbooks, then reconcile Trial Balance
          against source totals.
        </Typography>

        {!canImport && (
          <Alert severity="info">
            You have read-only access to past migration reconciliations. Only Owner and Accountant
            roles can import opening balances and historical vouchers.
          </Alert>
        )}

        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}

        {canImport && (
          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={2.5}>
              <Tabs
                value={format}
                onChange={(_, next: MigrationSourceFormat) => handleFormatChange(next)}
                aria-label="Migration source format"
                variant="scrollable"
                scrollButtons="auto"
                allowScrollButtonsMobile
              >
                {MIGRATION_SOURCE_FORMATS.map((f) => (
                  <Tab key={f} value={f} label={MIGRATION_SOURCE_FORMAT_LABELS[f]} />
                ))}
              </Tabs>

              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={2}
                alignItems={{ sm: 'center' }}
                flexWrap="wrap"
              >
                <FormControl size="small" sx={{ minWidth: { xs: 0, sm: 220 } }}>
                  <InputLabel id="migration-fy-label">Financial year</InputLabel>
                  <Select
                    labelId="migration-fy-label"
                    label="Financial year"
                    value={yearId}
                    onChange={(e) => setYearId(e.target.value)}
                  >
                    {years.map((fy) => (
                      <MenuItem key={fy.id} value={fy.id}>
                        {fy.label} ({fy.status})
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>

                <Button
                  variant="outlined"
                  startIcon={<DownloadIcon />}
                  disabled={downloading}
                  onClick={() => void handleDownloadSample('excel_workbook')}
                >
                  Download Excel sample (.xlsx)
                </Button>
                <Button
                  variant="outlined"
                  startIcon={<DownloadIcon />}
                  disabled={downloading}
                  onClick={() => void handleDownloadSample('tally_xml')}
                >
                  Download Tally XML sample (.xml)
                </Button>
                <Button
                  component="label"
                  variant="contained"
                  startIcon={
                    validating ? <CircularProgress size={16} color="inherit" /> : <UploadFileIcon />
                  }
                  disabled={validating || committing || isOfflineReadOnly}
                >
                  Upload migration file
                  <HiddenFileInput
                    aria-label="Migration upload file"
                    type="file"
                    accept=".xml,.xlsx,text/xml,application/xml,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onChange={(e) => void handleFileChange(e)}
                  />
                </Button>
                {selectedFileName && (
                  <Typography variant="body2" color="text.secondary">
                    Selected: <strong>{selectedFileName}</strong>
                  </Typography>
                )}
              </Stack>

              {preview && (
                <Stack spacing={2}>
                  {preview.valid ? (
                    <Alert severity="success" icon={<CheckCircleOutlineIcon />}>
                      Validated {preview.fileName} for {preview.financialYearLabel}.{' '}
                      {preview.summary.newLedgersCount} new ledgers,{' '}
                      {preview.summary.newPartiesCount} new parties,{' '}
                      {preview.summary.newProjectsCount} new projects,{' '}
                      {preview.summary.openingRowsCount} opening rows, and{' '}
                      {preview.summary.vouchersCount} historical vouchers are balanced and ready to
                      import.
                    </Alert>
                  ) : (
                    <Alert severity="error">
                      Found {preview.issues.length} issue{preview.issues.length === 1 ? '' : 's'} in{' '}
                      {preview.fileName}:{' '}
                      {preview.issues
                        .slice(0, 3)
                        .map((i) => `[${i.rowRef}] ${i.message}`)
                        .join(' · ')}
                    </Alert>
                  )}

                  <Grid container spacing={2}>
                    <Grid size={{ xs: 12, sm: 4 }}>
                      <Card variant="outlined">
                        <CardContent>
                          <Typography variant="overline" color="text.secondary">
                            Source opening totals
                          </Typography>
                          <Typography variant="h6">
                            Dr {formatPaise(preview.summary.openingDebitPaise)}
                          </Typography>
                          <Typography variant="body2" color="text.secondary">
                            Cr {formatPaise(preview.summary.openingCreditPaise)}
                          </Typography>
                        </CardContent>
                      </Card>
                    </Grid>
                    <Grid size={{ xs: 12, sm: 4 }}>
                      <Card variant="outlined">
                        <CardContent>
                          <Typography variant="overline" color="text.secondary">
                            Historical vouchers ({preview.summary.vouchersCount})
                          </Typography>
                          <Typography variant="h6">
                            Dr {formatPaise(preview.summary.periodDebitPaise)}
                          </Typography>
                          <Typography variant="body2" color="text.secondary">
                            Cr {formatPaise(preview.summary.periodCreditPaise)}
                          </Typography>
                        </CardContent>
                      </Card>
                    </Grid>
                    <Grid size={{ xs: 12, sm: 4 }}>
                      <Card variant="outlined">
                        <CardContent>
                          <Typography variant="overline" color="text.secondary">
                            Expected closing trial balance
                          </Typography>
                          <Typography variant="h6">
                            Dr {formatPaise(preview.summary.closingDebitPaise)}
                          </Typography>
                          <Typography variant="body2" color="text.secondary">
                            Cr {formatPaise(preview.summary.closingCreditPaise)}
                          </Typography>
                        </CardContent>
                      </Card>
                    </Grid>
                  </Grid>

                  <Box sx={{ height: 340, width: '100%' }}>
                    <DataGrid
                      rows={preview.previewRows}
                      columns={previewColumns}
                      density="compact"
                      pageSizeOptions={[10, 25, 50]}
                      initialState={{ pagination: { paginationModel: { pageSize: 10, page: 0 } } }}
                      disableRowSelectionOnClick
                    />
                  </Box>

                  <Stack direction="row" justifyContent="flex-end">
                    <Button
                      variant="contained"
                      color="primary"
                      size="large"
                      startIcon={
                        committing ? (
                          <CircularProgress size={16} color="inherit" />
                        ) : (
                          <PublishIcon />
                        )
                      }
                      disabled={!preview.valid || committing || isOfflineReadOnly}
                      onClick={() => void handleCommit()}
                    >
                      Commit migration & reconcile
                    </Button>
                  </Stack>
                </Stack>
              )}
            </Stack>
          </Paper>
        )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack spacing={2.5}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              justifyContent="space-between"
              alignItems={{ sm: 'center' }}
              spacing={2}
            >
              <Stack direction="row" spacing={1} alignItems="center">
                <SyncAltIcon color="primary" />
                <Typography variant="h5" component="h2">
                  Migration reconciliation report
                </Typography>
              </Stack>

              {batches.length > 0 && (
                <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
                  <FormControl size="small" sx={{ minWidth: { xs: 0, sm: 260 } }}>
                    <InputLabel id="migration-batch-label">Migration batch</InputLabel>
                    <Select
                      labelId="migration-batch-label"
                      label="Migration batch"
                      value={selectedBatchId}
                      onChange={(e) => void handleSelectBatch(e.target.value)}
                    >
                      {batches.map((b) => (
                        <MenuItem key={b.id} value={b.id}>
                          {b.sourceFileName} · {b.financialYearLabel} (
                          {b.reconciled ? 'Reconciled' : 'Variance'})
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  {reconciliation && (
                    <>
                      <Button
                        variant="outlined"
                        startIcon={<DownloadIcon />}
                        onClick={() => void handleExportReconciliation('xlsx')}
                      >
                        Export XLSX
                      </Button>
                      <Button
                        variant="outlined"
                        startIcon={<DownloadIcon />}
                        onClick={() => void handleExportReconciliation('csv')}
                      >
                        Export CSV
                      </Button>
                      <Button
                        component={RouterLink}
                        to={`/c/${company.id}/trial-balance?year=${reconciliation.financialYearId}`}
                        variant="outlined"
                      >
                        Open Trial Balance
                      </Button>
                    </>
                  )}
                </Stack>
              )}
            </Stack>

            {loadingRec ? (
              <Stack direction="row" spacing={1.5} alignItems="center">
                <CircularProgress size={20} />
                <Typography color="text.secondary">Loading reconciliation…</Typography>
              </Stack>
            ) : reconciliation ? (
              <Stack spacing={2}>
                <Alert severity={reconciliation.reconciled ? 'success' : 'warning'}>
                  {reconciliation.reconciled
                    ? `Reconciled: Trial balance equals source totals for ${reconciliation.sourceFileName} (0 variance across ${reconciliation.rows.length} ledgers).`
                    : `${reconciliation.mismatchedCount} ledger(s) have variance totalling ${formatPaise(reconciliation.totalVariancePaise)} against source totals.`}
                </Alert>

                <Grid container spacing={2}>
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <Card variant="outlined">
                      <CardContent>
                        <Typography variant="overline" color="text.secondary">
                          Closing debits (Source vs Trial Balance)
                        </Typography>
                        <Typography variant="h6">
                          {formatPaise(reconciliation.sourceClosingDebitPaise)} vs{' '}
                          {formatPaise(reconciliation.targetClosingDebitPaise)}
                        </Typography>
                      </CardContent>
                    </Card>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <Card variant="outlined">
                      <CardContent>
                        <Typography variant="overline" color="text.secondary">
                          Closing credits (Source vs Trial Balance)
                        </Typography>
                        <Typography variant="h6">
                          {formatPaise(reconciliation.sourceClosingCreditPaise)} vs{' '}
                          {formatPaise(reconciliation.targetClosingCreditPaise)}
                        </Typography>
                      </CardContent>
                    </Card>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <Card variant="outlined">
                      <CardContent>
                        <Typography variant="overline" color="text.secondary">
                          Total variance
                        </Typography>
                        <Typography
                          variant="h6"
                          color={reconciliation.reconciled ? 'success.main' : 'error.main'}
                        >
                          {formatPaise(reconciliation.totalVariancePaise)}
                        </Typography>
                      </CardContent>
                    </Card>
                  </Grid>
                </Grid>

                <Box sx={{ height: 420, width: '100%' }}>
                  <DataGrid
                    rows={reconciliation.rows}
                    columns={reconciliationColumns}
                    density="compact"
                    pageSizeOptions={[10, 25, 50]}
                    initialState={{ pagination: { paginationModel: { pageSize: 25, page: 0 } } }}
                    disableRowSelectionOnClick
                  />
                </Box>
              </Stack>
            ) : (
              <Alert severity="info">
                No migration batches committed yet for {company.legalName}. Upload a Tally XML
                export or Excel migration workbook above to import masters, opening balances, and
                historical vouchers.
              </Alert>
            )}
          </Stack>
        </Paper>
      </Stack>
    </Container>
  );
}
