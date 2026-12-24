import { useEffect, useMemo, useRef, useState } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  AGEING_BUCKET_LABELS,
  describeDue,
  filterAgeingSection,
  formatIsoDate,
  formatPaise,
  partyTypeLabel,
  type AgeingBucket,
  type AgeingDocument,
  type AgeingKind,
  type AgeingReport,
  type CompanySummary,
  type PartyAgeingRow,
  type PartyType,
  type Project,
} from '@ledgerworks/domain';
import { ApiError, getAgeingReport } from '../../api';
import { ReportExportButtons } from '../../components/ReportExportButtons';
import { ReportSummaryStrip } from '../../components/ReportSummaryStrip';
import { CompanyHeader } from '../company/CompanyHeader';
import { UnsyncedReportBanner } from './UnsyncedReportBanner';

export interface AgeingPageData {
  company: CompanySummary;
  projects: Project[];
  report: AgeingReport;
  initialTab: AgeingKind;
}

const ALL_PROJECTS = 'all';

const BUCKET_COLOURS: Record<AgeingBucket, 'default' | 'warning' | 'error'> = {
  current: 'default',
  days1To30: 'warning',
  days31To60: 'warning',
  days61To90: 'error',
  daysOver90: 'error',
};

const cellMoney = (value: number) => (value ? formatPaise(value) : '');

function moneyColumn<T>(
  field: keyof T & string,
  headerName: string,
  minWidth = 115,
): GridColDef<T & { id: string }> {
  return {
    field,
    headerName,
    type: 'number',
    flex: 1,
    minWidth,
    align: 'right',
    headerAlign: 'right',
    valueFormatter: cellMoney,
  };
}

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <Box sx={{ flex: 1 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h5" component="p" aria-label={label}>
        {formatPaise(value)}
      </Typography>
    </Box>
  );
}

export function AgeingPage() {
  const data = useLoaderData() as AgeingPageData;
  return <AgeingView key={data.company.id} {...data} />;
}

function AgeingView({ company, projects, report: initialReport, initialTab }: AgeingPageData) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<AgeingKind>(initialTab);
  const [overrideReport, setOverrideReport] = useState<{
    base: AgeingReport;
    value: AgeingReport;
  } | null>(null);
  const report = overrideReport?.base === initialReport ? overrideReport.value : initialReport;
  const [asAtDate, setAsAtDate] = useState<Dayjs | null>(dayjs(initialReport.asAt));
  const [projectId, setProjectId] = useState<string | null>(initialReport.projectId);
  const [partyId, setPartyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const validAsAt =
    asAtDate && asAtDate.isValid() && asAtDate.year() >= 1900 && asAtDate.year() <= 2100
      ? asAtDate.format('YYYY-MM-DD')
      : null;

  useEffect(() => {
    if (!validAsAt) return;
    if (validAsAt === report.asAt && projectId === report.projectId) return;

    const seq = ++requestSeq.current;
    void getAgeingReport(company.id, { asAt: validAsAt, projectId })
      .then((next) => {
        if (seq !== requestSeq.current) return;
        setOverrideReport({ base: initialReport, value: next });
        setError(null);
      })
      .catch((err: unknown) => {
        if (seq !== requestSeq.current) return;
        setError(err instanceof ApiError ? err.message : 'Could not load ageing report.');
      });
  }, [company.id, initialReport, validAsAt, projectId, report.asAt, report.projectId]);

  const rawSection = tab === 'payables' ? report.payables : report.receivables;
  const partyOptions = useMemo(
    () =>
      rawSection.parties
        .map((row) => ({ id: row.partyId, name: row.partyName }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [rawSection.parties],
  );
  const activePartyId = partyOptions.some((option) => option.id === partyId) ? partyId : null;
  const section = useMemo(
    () => filterAgeingSection(rawSection, activePartyId),
    [rawSection, activePartyId],
  );

  const isPayables = tab === 'payables';
  const partyHeader = isPayables ? 'Supplier' : 'Client';
  const countHeader = isPayables ? 'Bills' : 'Invoices';
  const totalLabel = isPayables ? 'Total unpaid' : 'Total to collect';
  const partyGridLabel = isPayables ? 'Unpaid bills by contact' : 'Client overdue by contact';
  const docsGridLabel = isPayables ? 'Open bills' : 'Open invoices';
  const showUnallocated =
    !isPayables &&
    !report.projectId &&
    !activePartyId &&
    report.receivables.unallocatedReceiptsPaise > 0;

  const partyColumns: GridColDef<PartyAgeingRow & { id: string }>[] = [
    { field: 'partyName', headerName: partyHeader, flex: 1.5, minWidth: 190 },
    {
      field: 'partyType',
      headerName: 'Type',
      width: 130,
      valueFormatter: (value: PartyType) => partyTypeLabel(value),
    },
    {
      field: 'documentCount',
      headerName: countHeader,
      type: 'number',
      width: 85,
      align: 'right',
      headerAlign: 'right',
    },
    moneyColumn<PartyAgeingRow>('currentPaise', AGEING_BUCKET_LABELS.current),
    moneyColumn<PartyAgeingRow>('days1To30Paise', AGEING_BUCKET_LABELS.days1To30),
    moneyColumn<PartyAgeingRow>('days31To60Paise', AGEING_BUCKET_LABELS.days31To60),
    moneyColumn<PartyAgeingRow>('days61To90Paise', AGEING_BUCKET_LABELS.days61To90),
    moneyColumn<PartyAgeingRow>('daysOver90Paise', AGEING_BUCKET_LABELS.daysOver90),
    moneyColumn<PartyAgeingRow>('totalPaise', 'Total', 125),
  ];

  const documentColumns: GridColDef<AgeingDocument & { id: string }>[] = [
    { field: 'partyName', headerName: partyHeader, flex: 1.4, minWidth: 180 },
    {
      field: 'documentNumber',
      headerName: isPayables ? 'Bill no.' : 'Invoice no.',
      width: 135,
    },
    {
      field: 'projectLabel',
      headerName: 'Project',
      flex: 1,
      minWidth: 150,
      valueFormatter: (value: string | null) => value ?? '—',
    },
    {
      field: 'invoiceDate',
      headerName: 'Invoice date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'dueDate',
      headerName: 'Due date',
      width: 115,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    {
      field: 'bucket',
      headerName: 'Bucket',
      width: 130,
      renderCell: ({ row }) => (
        <Chip
          size="small"
          variant="outlined"
          color={BUCKET_COLOURS[row.bucket]}
          label={AGEING_BUCKET_LABELS[row.bucket]}
        />
      ),
    },
    {
      field: 'daysOverdue',
      headerName: 'Status',
      width: 165,
      valueGetter: (_, row) => describeDue(row.dueDate, report.asAt),
    },
    moneyColumn<AgeingDocument>('outstandingPaise', 'Outstanding', 135),
  ];

  return (
    <Container component="main" maxWidth="xl" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Overdue & Pending"
          subtitle="Who owes us and who we owe (Ageing)"
          actions={
            <ReportExportButtons
              company={company}
              report="ageing"
              params={{
                asAt: report.asAt,
                projectId: report.projectId,
                partyId: activePartyId,
              }}
            />
          }
        />
        <UnsyncedReportBanner companyId={company.id} />

        <ReportSummaryStrip
          headline={`In plain English: Clients still owe us ${formatPaise(report.receivables.totals.totalPaise)} (${formatPaise(report.receivables.overduePaise)} overdue) while we owe suppliers ${formatPaise(report.payables.totals.totalPaise)} (${formatPaise(report.payables.overduePaise)} overdue).`}
          cards={[
            {
              label: 'To collect from clients (Receivables)',
              value: formatPaise(report.receivables.totals.totalPaise),
            },
            {
              label: 'Overdue from clients',
              value: formatPaise(report.receivables.overduePaise),
              tone: report.receivables.overduePaise > 0 ? 'warning.main' : 'default',
            },
            {
              label: 'To pay suppliers (Payables)',
              value: formatPaise(report.payables.totals.totalPaise),
            },
            {
              label: 'Overdue to suppliers',
              value: formatPaise(report.payables.overduePaise),
              tone: report.payables.overduePaise > 0 ? 'warning.main' : 'default',
            },
          ]}
        />

        <Paper variant="outlined">
          <Tabs
            value={tab}
            onChange={(_, next: AgeingKind) => {
              setTab(next);
              setPartyId(null);
            }}
            aria-label="Ageing report type"
            sx={{ px: 2, borderBottom: 1, borderColor: 'divider' }}
            variant="scrollable"
            scrollButtons="auto"
            allowScrollButtonsMobile
          >
            <Tab value="payables" label="Payables ageing (AP)" />
            <Tab value="receivables" label="Receivables ageing (AR)" />
          </Tabs>

          <Stack
            component="form"
            aria-label="Ageing filters"
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            sx={{ p: 3 }}
            onSubmit={(event) => event.preventDefault()}
          >
            <DatePicker label="As at" value={asAtDate} onChange={setAsAtDate} format="DD/MM/YYYY" />
            <TextField
              select
              label="Project"
              value={projectId ?? ALL_PROJECTS}
              onChange={(event) =>
                setProjectId(event.target.value === ALL_PROJECTS ? null : event.target.value)
              }
              sx={{ minWidth: { xs: 0, sm: 230 } }}
            >
              <MenuItem value={ALL_PROJECTS}>All projects</MenuItem>
              {projects.map((project) => (
                <MenuItem key={project.id} value={project.id}>
                  {project.name}
                </MenuItem>
              ))}
            </TextField>
            <Autocomplete
              options={partyOptions}
              value={partyOptions.find((option) => option.id === activePartyId) ?? null}
              onChange={(_, next) => setPartyId(next?.id ?? null)}
              getOptionLabel={(option) => option.name}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 260 } }}
              renderInput={(params) => (
                <TextField {...params} label="Party" placeholder="All parties" />
              )}
            />
          </Stack>
        </Paper>

        {error && <Alert severity="error">{error}</Alert>}

        <Paper variant="outlined" component="section" aria-label="Ageing summary">
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={3}
            sx={{ p: 3, borderBottom: 1, borderColor: 'divider' }}
          >
            <Figure label={totalLabel} value={section.totals.totalPaise} />
            <Figure label="Current" value={section.totals.currentPaise} />
            <Figure label="Overdue" value={section.overduePaise} />
            {showUnallocated && (
              <Figure
                label="Unallocated receipts"
                value={report.receivables.unallocatedReceiptsPaise}
              />
            )}
          </Stack>
          <TableContainer>
            <Table size="small" aria-label="Ageing bucket totals">
              <TableHead>
                <TableRow>
                  <TableCell align="right">{AGEING_BUCKET_LABELS.current}</TableCell>
                  <TableCell align="right">{AGEING_BUCKET_LABELS.days1To30}</TableCell>
                  <TableCell align="right">{AGEING_BUCKET_LABELS.days31To60}</TableCell>
                  <TableCell align="right">{AGEING_BUCKET_LABELS.days61To90}</TableCell>
                  <TableCell align="right">{AGEING_BUCKET_LABELS.daysOver90}</TableCell>
                  <TableCell align="right">Total</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                <TableRow>
                  <TableCell align="right">{formatPaise(section.totals.currentPaise)}</TableCell>
                  <TableCell align="right">{formatPaise(section.totals.days1To30Paise)}</TableCell>
                  <TableCell align="right">{formatPaise(section.totals.days31To60Paise)}</TableCell>
                  <TableCell align="right">{formatPaise(section.totals.days61To90Paise)}</TableCell>
                  <TableCell align="right">{formatPaise(section.totals.daysOver90Paise)}</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700 }}>
                    {formatPaise(section.totals.totalPaise)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>

        <Paper variant="outlined">
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1}
            sx={{
              px: 3,
              pt: 2.5,
              pb: 1,
              justifyContent: 'space-between',
              alignItems: { sm: 'baseline' },
            }}
          >
            <Typography variant="h6" component="h2">
              {isPayables ? 'Payables by party' : 'Receivables by party'}
            </Typography>
            <Typography variant="body2" color="text.secondary" aria-label="Report scope">
              As at {formatIsoDate(report.asAt)} · {report.projectLabel ?? 'All projects'}
            </Typography>
          </Stack>
          <DataGrid
            aria-label={partyGridLabel}
            rows={section.parties.map((row) => ({ ...row, id: row.partyId }))}
            columns={partyColumns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={section.parties.length <= 25}
            onRowClick={({ row }) =>
              setPartyId((current) => (current === row.partyId ? null : row.partyId))
            }
            localeText={{
              noRowsLabel: isPayables
                ? 'No open bills match these filters.'
                : 'No open invoices match these filters.',
            }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>

        <Paper variant="outlined">
          <Typography variant="h6" component="h2" sx={{ px: 3, pt: 2.5, pb: 1 }}>
            {docsGridLabel}
          </Typography>
          <DataGrid
            aria-label={docsGridLabel}
            rows={section.documents}
            columns={documentColumns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={section.documents.length <= 50}
            onRowClick={({ row }) =>
              navigate(
                row.id.startsWith('opening:')
                  ? `/c/${company.id}/parties/${row.partyId}`
                  : `/c/${company.id}/${isPayables ? 'bills' : 'invoices'}/${row.id}`,
              )
            }
            localeText={{
              noRowsLabel: isPayables
                ? 'No open bills match these filters.'
                : 'No open invoices match these filters.',
            }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
