import { useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useLoaderData } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip, { type ChipProps } from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DownloadIcon from '@mui/icons-material/Download';
import { DataGrid, type GridColDef, type GridValidRowModel } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  can,
  formatIsoDate,
  formatPaise,
  formatTdsRate,
  type CompanySummary,
  type FinancialYear,
  type PartyTdsSummaryRow,
  type TaxReport,
  type TaxReportGstInputDocumentType,
  type TaxReportGstInputRow,
  type TaxReportGstOutputDocumentType,
  type TaxReportGstOutputRow,
  type TaxSignoffState,
  type TdsBillRegisterRow,
  type TdsSectionSummaryRow,
} from '@ledgerworks/domain';
import { ApiError, exportTaxReport, getTaxReport } from '../../api';
import { ReportSummaryStrip } from '../../components/ReportSummaryStrip';
import { CompanyHeader } from '../company/CompanyHeader';
import { TaxSignoffBanner } from '../tax/TaxSignoffBanner';
import { TaxSignoffSection } from '../tax/TaxSignoffSection';
import { UnsyncedReportBanner } from './UnsyncedReportBanner';

export interface TaxReportsPageData {
  company: CompanySummary;
  years: FinancialYear[];
  report: TaxReport;
  taxSignoff?: TaxSignoffState | null;
  initialFilters: {
    periodId: string | null;
    from: string | null;
    to: string | null;
  };
}

export type TaxReportTabKey = 'summary' | 'gst-output' | 'gst-input' | 'tds';

const DEFAULT_FY = 'default';
const CUSTOM_PERIOD = 'custom';

const numSx = { fontVariantNumeric: 'tabular-nums' } as const;
const boldNumSx = { ...numSx, fontWeight: 700 } as const;

const OUTPUT_TYPE_LABEL: Record<TaxReportGstOutputDocumentType, string> = {
  invoice: 'Invoice',
  credit_note: 'Credit note',
};

const OUTPUT_TYPE_COLOR: Record<TaxReportGstOutputDocumentType, ChipProps['color']> = {
  invoice: 'primary',
  credit_note: 'warning',
};

const INPUT_TYPE_LABEL: Record<TaxReportGstInputDocumentType, string> = {
  bill: 'Bill',
  debit_note: 'Debit note',
  office_expense: 'Office expense',
};

const INPUT_TYPE_COLOR: Record<TaxReportGstInputDocumentType, ChipProps['color']> = {
  bill: 'primary',
  debit_note: 'warning',
  office_expense: 'info',
};

function moneyColumn<T extends GridValidRowModel>(
  field: keyof T & string,
  headerName: string,
  width = 130,
): GridColDef<T> {
  return {
    field,
    headerName,
    type: 'number',
    width,
    align: 'right',
    headerAlign: 'right',
    valueFormatter: (value: number) => formatPaise(value ?? 0),
  };
}

function parseIsoDayjs(iso: string | null): Dayjs | null {
  return iso ? dayjs(iso) : null;
}

function resolvePickerIso(value: Dayjs | null): { valid: boolean; iso: string | null } {
  if (value === null) return { valid: true, iso: null };
  if (!value.isValid() || value.year() < 1900 || value.year() > 2100) {
    return { valid: false, iso: null };
  }
  return { valid: true, iso: value.format('YYYY-MM-DD') };
}

function filterKey(filters: {
  periodId: string | null;
  from: string | null;
  to: string | null;
}): string {
  return `${filters.periodId ?? ''}|${filters.from ?? ''}|${filters.to ?? ''}`;
}

function SummaryStatCard({
  label,
  valuePaise,
  hint,
}: {
  label: string;
  valuePaise: number;
  hint: string;
}) {
  return (
    <Paper variant="outlined" sx={{ p: 2.5, height: '100%' }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography
        variant="h5"
        component="p"
        aria-label={label}
        sx={{ fontWeight: 600, mt: 0.5, ...numSx }}
      >
        {formatPaise(valuePaise)}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
        {hint}
      </Typography>
    </Paper>
  );
}

export function TaxReportsPage() {
  const data = useLoaderData() as TaxReportsPageData;
  return <TaxReportsView key={data.company.id} {...data} />;
}

function TaxReportsView({
  company,
  years,
  report: initialReport,
  taxSignoff: initialSignoff = null,
  initialFilters,
}: TaxReportsPageData) {
  const canExport = can(company.role, 'accounting', 'export');
  const [signoff, setSignoff] = useState<TaxSignoffState | null>(initialSignoff);
  useEffect(() => {
    setSignoff(initialSignoff);
  }, [initialSignoff]);
  const [tab, setTab] = useState<TaxReportTabKey>('summary');
  const [overrideReport, setOverrideReport] = useState<{
    base: TaxReport;
    value: TaxReport;
  } | null>(null);
  const report = overrideReport?.base === initialReport ? overrideReport.value : initialReport;

  const [periodId, setPeriodId] = useState<string | null>(initialFilters.periodId);
  const [fromDate, setFromDate] = useState<Dayjs | null>(() => parseIsoDayjs(initialFilters.from));
  const [toDate, setToDate] = useState<Dayjs | null>(() => parseIsoDayjs(initialFilters.to));
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<'csv' | 'xlsx' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const requestSeq = useRef(0);
  const lastFetchedKey = useRef(filterKey(initialFilters));

  useEffect(() => {
    setPeriodId(initialFilters.periodId);
    setFromDate(parseIsoDayjs(initialFilters.from));
    setToDate(parseIsoDayjs(initialFilters.to));
    lastFetchedKey.current = filterKey(initialFilters);
    setError(null);
  }, [initialReport, initialFilters]);

  const periods = useMemo(
    () =>
      years
        .flatMap((year) =>
          year.periods.map((period) => ({
            ...period,
            yearLabel: year.label,
          })),
        )
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [years],
  );

  const parsedFrom = resolvePickerIso(fromDate);
  const parsedTo = resolvePickerIso(toDate);

  const rangeInvalid =
    parsedFrom.valid &&
    parsedTo.valid &&
    parsedFrom.iso !== null &&
    parsedTo.iso !== null &&
    parsedTo.iso < parsedFrom.iso;

  useEffect(() => {
    if (!parsedFrom.valid || !parsedTo.valid || rangeInvalid) return;

    const nextFilters = {
      periodId,
      from: parsedFrom.iso,
      to: parsedTo.iso,
    };
    const nextKey = filterKey(nextFilters);
    if (nextKey === lastFetchedKey.current) return;

    lastFetchedKey.current = nextKey;
    const seq = ++requestSeq.current;
    setLoading(true);
    void getTaxReport(company.id, nextFilters)
      .then((next) => {
        if (seq !== requestSeq.current) return;
        setOverrideReport({ base: initialReport, value: next });
        setError(null);
      })
      .catch((failure: unknown) => {
        if (seq !== requestSeq.current) return;
        setError(failure instanceof ApiError ? failure.message : 'Could not load tax report.');
      })
      .finally(() => {
        if (seq === requestSeq.current) setLoading(false);
      });
  }, [
    company.id,
    initialReport,
    parsedFrom.iso,
    parsedFrom.valid,
    parsedTo.iso,
    parsedTo.valid,
    periodId,
    rangeInvalid,
  ]);

  const periodSelectValue = periodId
    ? periodId
    : parsedFrom.iso || parsedTo.iso
      ? CUSTOM_PERIOD
      : DEFAULT_FY;

  const hasActiveFilter = Boolean(periodId || fromDate || toDate);

  const clearFilters = () => {
    setPeriodId(null);
    setFromDate(null);
    setToDate(null);
    setError(null);
  };

  async function handleExport(format: 'csv' | 'xlsx') {
    setExporting(format);
    setError(null);
    try {
      const { blob, filename } = await exportTaxReport(company.id, format, {
        periodId,
        from: report.fromDate,
        to: report.toDate,
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      URL.revokeObjectURL(url);
      setNotice(`Exported ${filename}.`);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'Could not export tax report.');
    } finally {
      setExporting(null);
    }
  }

  const outputColumns = useMemo<GridColDef<TaxReportGstOutputRow>[]>(
    () => [
      {
        field: 'date',
        headerName: 'Date',
        width: 115,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      {
        field: 'documentNumber',
        headerName: 'Doc #',
        width: 140,
        renderCell: ({ row }) => {
          const targetId = row.parentDocumentId ?? row.documentId;
          return (
            <Link component={RouterLink} to={`/c/${company.id}/invoices/${targetId}`}>
              {row.documentNumber}
            </Link>
          );
        },
      },
      {
        field: 'documentType',
        headerName: 'Type',
        width: 130,
        renderCell: ({ row }) => (
          <Chip
            size="small"
            variant="outlined"
            color={OUTPUT_TYPE_COLOR[row.documentType]}
            label={OUTPUT_TYPE_LABEL[row.documentType]}
          />
        ),
      },
      { field: 'partyName', headerName: 'Party', flex: 1.3, minWidth: 180 },
      {
        field: 'gstin',
        headerName: 'GSTIN',
        width: 165,
        valueFormatter: (value: string) => value || '—',
      },
      {
        field: 'placeOfSupply',
        headerName: 'Place of supply',
        width: 170,
        valueGetter: (_, row) =>
          row.placeOfSupply
            ? row.placeOfSupplyName
              ? `${row.placeOfSupply} · ${row.placeOfSupplyName}`
              : row.placeOfSupply
            : '—',
      },
      {
        field: 'supplyType',
        headerName: 'Supply type',
        width: 165,
        valueGetter: (_, row) =>
          row.interState ? 'Inter-state (IGST)' : 'Intra-state (CGST/SGST)',
      },
      moneyColumn<TaxReportGstOutputRow>('taxablePaise', 'Taxable value', 140),
      moneyColumn<TaxReportGstOutputRow>('cgstPaise', 'CGST', 120),
      moneyColumn<TaxReportGstOutputRow>('sgstPaise', 'SGST', 120),
      moneyColumn<TaxReportGstOutputRow>('igstPaise', 'IGST', 120),
      moneyColumn<TaxReportGstOutputRow>('taxPaise', 'Total tax', 130),
    ],
    [company.id],
  );

  const inputColumns = useMemo<GridColDef<TaxReportGstInputRow>[]>(
    () => [
      {
        field: 'date',
        headerName: 'Date',
        width: 115,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      {
        field: 'documentNumber',
        headerName: 'Doc #',
        width: 140,
        renderCell: ({ row }) => {
          const to =
            row.documentType === 'office_expense'
              ? `/c/${company.id}/expenses/${row.documentId}`
              : `/c/${company.id}/bills/${row.parentDocumentId ?? row.documentId}`;
          return (
            <Link component={RouterLink} to={to}>
              {row.documentNumber}
            </Link>
          );
        },
      },
      {
        field: 'documentType',
        headerName: 'Type',
        width: 140,
        renderCell: ({ row }) => (
          <Chip
            size="small"
            variant="outlined"
            color={INPUT_TYPE_COLOR[row.documentType]}
            label={INPUT_TYPE_LABEL[row.documentType]}
          />
        ),
      },
      { field: 'partyName', headerName: 'Party / Vendor', flex: 1.2, minWidth: 180 },
      {
        field: 'gstin',
        headerName: 'GSTIN',
        width: 165,
        valueFormatter: (value: string) => value || '—',
      },
      {
        field: 'placeOfSupply',
        headerName: 'Place of supply',
        width: 170,
        valueGetter: (_, row) =>
          row.placeOfSupply
            ? row.placeOfSupplyName
              ? `${row.placeOfSupply} · ${row.placeOfSupplyName}`
              : row.placeOfSupply
            : '—',
      },
      {
        field: 'inputTaxEligible',
        headerName: 'ITC',
        width: 120,
        renderCell: ({ row }) => (
          <Chip
            size="small"
            variant="outlined"
            color={row.inputTaxEligible ? 'success' : 'error'}
            label={row.inputTaxEligible ? 'Eligible' : 'Ineligible'}
          />
        ),
      },
      moneyColumn<TaxReportGstInputRow>('taxablePaise', 'Taxable value', 140),
      moneyColumn<TaxReportGstInputRow>('cgstPaise', 'CGST', 120),
      moneyColumn<TaxReportGstInputRow>('sgstPaise', 'SGST', 120),
      moneyColumn<TaxReportGstInputRow>('igstPaise', 'IGST', 120),
      moneyColumn<TaxReportGstInputRow>('taxPaise', 'Total tax', 130),
    ],
    [company.id],
  );

  const tdsSectionColumns = useMemo<GridColDef<TdsSectionSummaryRow>[]>(
    () => [
      { field: 'section', headerName: 'Section', width: 110 },
      { field: 'sectionDescription', headerName: 'Description', flex: 1.4, minWidth: 220 },
      {
        field: 'partyCount',
        headerName: 'Parties',
        type: 'number',
        width: 90,
        align: 'right',
        headerAlign: 'right',
      },
      {
        field: 'billCount',
        headerName: 'Bills',
        type: 'number',
        width: 90,
        align: 'right',
        headerAlign: 'right',
      },
      moneyColumn<TdsSectionSummaryRow>('totalGrossSubtotalPaise', 'Gross amount', 150),
      {
        field: 'effectiveRateBp',
        headerName: 'Effective rate',
        type: 'number',
        width: 130,
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatTdsRate(value ?? 0),
      },
      moneyColumn<TdsSectionSummaryRow>('totalTdsPaise', 'Total TDS deducted', 165),
      moneyColumn<TdsSectionSummaryRow>('totalNetPayablePaise', 'Net payable', 150),
    ],
    [],
  );

  const tdsPartyColumns = useMemo<GridColDef<PartyTdsSummaryRow>[]>(
    () => [
      { field: 'partyLabel', headerName: 'Party', flex: 1.4, minWidth: 200 },
      {
        field: 'partyPan',
        headerName: 'PAN',
        width: 140,
        valueFormatter: (value: string) => value || '—',
      },
      {
        field: 'sections',
        headerName: 'Section(s)',
        width: 140,
        valueGetter: (_value, row) => row.sections.join(', '),
      },
      {
        field: 'billCount',
        headerName: 'Bills',
        width: 90,
        type: 'number',
        align: 'right',
        headerAlign: 'right',
      },
      moneyColumn<PartyTdsSummaryRow>('totalGrossSubtotalPaise', 'Gross amount', 150),
      {
        field: 'effectiveRateBp',
        headerName: 'Effective rate',
        width: 130,
        type: 'number',
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatTdsRate(value ?? 0),
      },
      moneyColumn<PartyTdsSummaryRow>('totalTdsPaise', 'Total TDS deducted', 165),
      moneyColumn<PartyTdsSummaryRow>('totalNetPayablePaise', 'Net payable', 150),
    ],
    [],
  );

  const tdsBillColumns = useMemo<GridColDef<TdsBillRegisterRow>[]>(
    () => [
      {
        field: 'invoiceDate',
        headerName: 'Invoice date',
        width: 125,
        valueFormatter: (value: string) => formatIsoDate(value),
      },
      {
        field: 'supplierInvoiceNumber',
        headerName: 'Bill #',
        width: 150,
        renderCell: ({ row }) => (
          <Link component={RouterLink} to={`/c/${company.id}/bills/${row.billId}`}>
            {row.supplierInvoiceNumber}
          </Link>
        ),
      },
      { field: 'partyLabel', headerName: 'Party', flex: 1.3, minWidth: 180 },
      { field: 'tdsSection', headerName: 'Section', width: 105 },
      {
        field: 'tdsRateBp',
        headerName: 'Rate',
        width: 95,
        type: 'number',
        align: 'right',
        headerAlign: 'right',
        valueFormatter: (value: number) => formatTdsRate(value ?? 0),
      },
      moneyColumn<TdsBillRegisterRow>('subtotalPaise', 'Gross amount', 150),
      moneyColumn<TdsBillRegisterRow>('tdsPaise', 'TDS deducted', 150),
      moneyColumn<TdsBillRegisterRow>('netPayablePaise', 'Net payable', 150),
    ],
    [company.id],
  );

  const periodCaption = report.periodLabel
    ? `${report.periodLabel} (${formatIsoDate(report.fromDate)} – ${formatIsoDate(report.toDate)})`
    : `${formatIsoDate(report.fromDate)} – ${formatIsoDate(report.toDate)}`;

  return (
    <Container component="main" maxWidth="xl" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Tax Reports (GST & TDS)"
          subtitle="GST collected on sales, claimable GST (ITC) on purchases, and TDS deducted for statutory filing"
          actions={
            canExport ? (
              <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }}>
                <Button
                  variant="outlined"
                  startIcon={<DownloadIcon />}
                  disabled={Boolean(exporting) || rangeInvalid}
                  onClick={() => void handleExport('csv')}
                >
                  {exporting === 'csv' ? 'Exporting…' : 'Export CSV'}
                </Button>
                <Button
                  variant="contained"
                  startIcon={<DownloadIcon />}
                  disabled={Boolean(exporting) || rangeInvalid}
                  onClick={() => void handleExport('xlsx')}
                >
                  {exporting === 'xlsx' ? 'Exporting…' : 'Export Excel'}
                </Button>
              </Stack>
            ) : undefined
          }
        />

        <TaxSignoffBanner company={company} signoff={signoff} onSignedOff={setSignoff} />

        <UnsyncedReportBanner companyId={company.id} />

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack spacing={2}>
            <Box
              component="form"
              aria-label="Tax report filters"
              onSubmit={(event) => event.preventDefault()}
              sx={{
                display: 'grid',
                gridTemplateColumns: {
                  xs: '1fr',
                  sm: 'repeat(2, minmax(0, 1fr))',
                  md: 'repeat(4, minmax(0, 1fr))',
                },
                gap: 2,
                alignItems: 'center',
              }}
            >
              <TextField
                select
                label="Accounting period"
                value={periodSelectValue}
                onChange={(event) => {
                  const val = event.target.value;
                  if (val === DEFAULT_FY) {
                    setPeriodId(null);
                    setFromDate(null);
                    setToDate(null);
                  } else if (val === CUSTOM_PERIOD) {
                    setPeriodId(null);
                  } else {
                    const chosen = periods.find((item) => item.id === val);
                    if (chosen) {
                      setPeriodId(chosen.id);
                      setFromDate(dayjs(chosen.startDate));
                      setToDate(dayjs(chosen.endDate));
                    }
                  }
                }}
              >
                <MenuItem value={DEFAULT_FY}>Active financial year</MenuItem>
                {periodSelectValue === CUSTOM_PERIOD && (
                  <MenuItem value={CUSTOM_PERIOD}>Custom dates</MenuItem>
                )}
                {periods.map((period) => (
                  <MenuItem key={period.id} value={period.id}>
                    {period.label}
                  </MenuItem>
                ))}
              </TextField>

              <DatePicker
                label="From date"
                value={fromDate}
                onChange={(next) => {
                  setPeriodId(null);
                  setFromDate(next);
                }}
                format="DD/MM/YYYY"
                slotProps={{ textField: { fullWidth: true } }}
              />

              <DatePicker
                label="To date"
                value={toDate}
                onChange={(next) => {
                  setPeriodId(null);
                  setToDate(next);
                }}
                format="DD/MM/YYYY"
                slotProps={{ textField: { fullWidth: true } }}
              />

              <Button
                variant="outlined"
                onClick={clearFilters}
                disabled={!hasActiveFilter}
                sx={{ whiteSpace: 'nowrap', minHeight: 56 }}
              >
                Clear filters
              </Button>
            </Box>

            <Typography variant="body2" color="text.secondary" aria-label="Active report period">
              Period: {periodCaption}
              {report.company.gstin ? ` · GSTIN ${report.company.gstin}` : ''}
            </Typography>
          </Stack>
        </Paper>

        {rangeInvalid && <Alert severity="error">To date cannot be earlier than from date.</Alert>}
        {error && <Alert severity="error">{error}</Alert>}

        <ReportSummaryStrip
          headline={`In plain English: You collected ${formatPaise(report.gstOutput.totals.taxPaise)} in Output GST on sales, have ${formatPaise(report.gstInput.eligible.taxPaise)} of Claimable GST (ITC) on purchases, and owe ${formatPaise(report.netGst.netTaxPayablePaise)} in net GST plus ${formatPaise(report.tds.totals.totalTdsPaise)} in TDS deducted.`}
          cards={[
            {
              label: 'Output GST (Collected on sales)',
              value: formatPaise(report.gstOutput.totals.taxPaise),
            },
            {
              label: 'Claimable GST (Input ITC)',
              value: formatPaise(report.gstInput.eligible.taxPaise),
            },
            {
              label: 'Net GST payable',
              value: formatPaise(report.netGst.netTaxPayablePaise),
              tone: report.netGst.netTaxPayablePaise > 0 ? 'warning.main' : 'success.main',
            },
            {
              label: 'TDS deducted on bills',
              value: formatPaise(report.tds.totals.totalTdsPaise),
            },
          ]}
        />

        <Grid container spacing={2} aria-label="Tax report summary">
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <SummaryStatCard
              label="Output GST"
              valuePaise={report.gstOutput.totals.taxPaise}
              hint={`Taxable ${formatPaise(report.gstOutput.totals.taxablePaise)} · ${report.gstOutput.totals.documentCount} docs`}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <SummaryStatCard
              label="Eligible Input ITC"
              valuePaise={report.gstInput.eligible.taxPaise}
              hint={`Taxable ${formatPaise(report.gstInput.eligible.taxablePaise)} · ${report.gstInput.eligible.documentCount} docs`}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <SummaryStatCard
              label="Ineligible ITC"
              valuePaise={report.gstInput.ineligible.taxPaise}
              hint={`Blocked credit (${report.gstInput.ineligible.documentCount} docs)`}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <SummaryStatCard
              label="Net GST payable"
              valuePaise={report.netGst.netTaxPayablePaise}
              hint={`TDS deducted: ${formatPaise(report.tds.totals.totalTdsPaise)}`}
            />
          </Grid>
        </Grid>

        <Paper variant="outlined">
          <Tabs
            value={tab}
            onChange={(_, next: TaxReportTabKey) => setTab(next)}
            aria-label="Tax report sections"
            variant="scrollable"
            scrollButtons="auto"
            sx={{ px: 2, borderBottom: 1, borderColor: 'divider' }}
          >
            <Tab value="summary" label="Summary & Net GST" />
            <Tab value="gst-output" label={`GST Output (${report.gstOutput.rows.length})`} />
            <Tab value="gst-input" label={`GST Input (${report.gstInput.rows.length})`} />
            <Tab value="tds" label={`TDS Report (${report.tds.bills.length})`} />
          </Tabs>

          {tab === 'summary' && (
            <Stack spacing={3} sx={{ p: 3 }}>
              <Box>
                <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
                  Net GST position
                </Typography>
                <TableContainer component={Paper} variant="outlined">
                  <Table aria-label="Net GST summary" size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Particulars</TableCell>
                        <TableCell align="right">Docs</TableCell>
                        <TableCell align="right">Taxable value</TableCell>
                        <TableCell align="right">CGST</TableCell>
                        <TableCell align="right">SGST</TableCell>
                        <TableCell align="right">IGST</TableCell>
                        <TableCell align="right">Total GST</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      <TableRow>
                        <TableCell>Output GST (Invoices − Credit notes)</TableCell>
                        <TableCell align="right" sx={numSx}>
                          {report.gstOutput.totals.documentCount}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstOutput.totals.taxablePaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstOutput.totals.cgstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstOutput.totals.sgstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstOutput.totals.igstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstOutput.totals.taxPaise)}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell>Input GST — Eligible ITC</TableCell>
                        <TableCell align="right" sx={numSx}>
                          {report.gstInput.eligible.documentCount}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.eligible.taxablePaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.eligible.cgstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.eligible.sgstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.eligible.igstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.eligible.taxPaise)}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell>Input GST — Ineligible ITC (Blocked credit)</TableCell>
                        <TableCell align="right" sx={numSx}>
                          {report.gstInput.ineligible.documentCount}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.ineligible.taxablePaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.ineligible.cgstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.ineligible.sgstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.ineligible.igstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.ineligible.taxPaise)}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell>Total Input GST</TableCell>
                        <TableCell align="right" sx={numSx}>
                          {report.gstInput.total.documentCount}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.total.taxablePaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.total.cgstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.total.sgstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.total.igstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={numSx}>
                          {formatPaise(report.gstInput.total.taxPaise)}
                        </TableCell>
                      </TableRow>
                      <TableRow selected>
                        <TableCell sx={{ fontWeight: 700 }}>
                          Net GST payable (Output − Eligible Input)
                        </TableCell>
                        <TableCell align="right">—</TableCell>
                        <TableCell align="right">—</TableCell>
                        <TableCell align="right" sx={boldNumSx}>
                          {formatPaise(report.netGst.netCgstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={boldNumSx}>
                          {formatPaise(report.netGst.netSgstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={boldNumSx}>
                          {formatPaise(report.netGst.netIgstPaise)}
                        </TableCell>
                        <TableCell align="right" sx={boldNumSx}>
                          {formatPaise(report.netGst.netTaxPayablePaise)}
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </TableContainer>
              </Box>

              <Box>
                <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
                  TDS deduction overview
                </Typography>
                <Grid container spacing={2} aria-label="TDS overview">
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <Paper variant="outlined" sx={{ p: 2 }}>
                      <Typography variant="body2" color="text.secondary">
                        Deducted bills
                      </Typography>
                      <Typography variant="h6" component="p" sx={{ mt: 0.5, ...numSx }}>
                        {report.tds.totals.billCount}
                      </Typography>
                    </Paper>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <Paper variant="outlined" sx={{ p: 2 }}>
                      <Typography variant="body2" color="text.secondary">
                        Gross subject to TDS
                      </Typography>
                      <Typography variant="h6" component="p" sx={{ mt: 0.5, ...numSx }}>
                        {formatPaise(report.tds.totals.totalGrossSubtotalPaise)}
                      </Typography>
                    </Paper>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <Paper variant="outlined" sx={{ p: 2 }}>
                      <Typography variant="body2" color="text.secondary">
                        Total TDS deducted
                      </Typography>
                      <Typography
                        variant="h6"
                        component="p"
                        aria-label="Total TDS deducted"
                        sx={{ mt: 0.5, ...numSx }}
                      >
                        {formatPaise(report.tds.totals.totalTdsPaise)}
                      </Typography>
                    </Paper>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <Paper variant="outlined" sx={{ p: 2 }}>
                      <Typography variant="body2" color="text.secondary">
                        Net payable after TDS
                      </Typography>
                      <Typography variant="h6" component="p" sx={{ mt: 0.5, ...numSx }}>
                        {formatPaise(report.tds.totals.totalNetPayablePaise)}
                      </Typography>
                    </Paper>
                  </Grid>
                </Grid>
              </Box>
            </Stack>
          )}

          {tab === 'gst-output' && (
            <DataGrid
              aria-label="GST output register"
              rows={report.gstOutput.rows}
              columns={outputColumns}
              loading={loading}
              disableVirtualization
              autoHeight
              hideFooter={report.gstOutput.rows.length <= 25}
              disableRowSelectionOnClick
              localeText={{ noRowsLabel: 'No posted output invoices or credit notes in this period.' }}
              sx={{ border: 0 }}
            />
          )}

          {tab === 'gst-input' && (
            <DataGrid
              aria-label="GST input register"
              rows={report.gstInput.rows}
              columns={inputColumns}
              loading={loading}
              disableVirtualization
              autoHeight
              hideFooter={report.gstInput.rows.length <= 25}
              disableRowSelectionOnClick
              localeText={{
                noRowsLabel: 'No posted input bills, debit notes, or GST expenses in this period.',
              }}
              sx={{ border: 0 }}
            />
          )}

          {tab === 'tds' && (
            <Stack spacing={3} sx={{ p: 3 }}>
              <Box>
                <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
                  TDS by section
                </Typography>
                <Paper variant="outlined">
                  <DataGrid
                    aria-label="TDS section summary"
                    rows={report.tds.sectionRows}
                    getRowId={(row) => row.section}
                    columns={tdsSectionColumns}
                    loading={loading}
                    disableVirtualization
                    autoHeight
                    hideFooter={report.tds.sectionRows.length <= 25}
                    disableRowSelectionOnClick
                    localeText={{ noRowsLabel: 'No posted bills with TDS in this period.' }}
                    sx={{ border: 0 }}
                  />
                </Paper>
              </Box>

              <Box>
                <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
                  Party-wise TDS summary
                </Typography>
                <Paper variant="outlined">
                  <DataGrid
                    aria-label="Party-wise TDS summary"
                    rows={report.tds.partyRows}
                    getRowId={(row) => row.partyId}
                    columns={tdsPartyColumns}
                    loading={loading}
                    disableVirtualization
                    autoHeight
                    hideFooter={report.tds.partyRows.length <= 25}
                    disableRowSelectionOnClick
                    localeText={{ noRowsLabel: 'No posted bills with TDS in this period.' }}
                    sx={{ border: 0 }}
                  />
                </Paper>
              </Box>

              <Box>
                <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
                  TDS deducted bills
                </Typography>
                <Paper variant="outlined">
                  <DataGrid
                    aria-label="TDS deducted bills"
                    rows={report.tds.bills}
                    columns={tdsBillColumns}
                    loading={loading}
                    disableVirtualization
                    autoHeight
                    hideFooter={report.tds.bills.length <= 25}
                    disableRowSelectionOnClick
                    localeText={{ noRowsLabel: 'No posted bills with TDS in this period.' }}
                    sx={{ border: 0 }}
                  />
                </Paper>
              </Box>
            </Stack>
          )}
        </Paper>

        <TaxSignoffSection company={company} signoff={signoff} onSignedOff={setSignoff} />
      </Stack>

      <Snackbar
        open={notice !== null}
        autoHideDuration={5000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}
