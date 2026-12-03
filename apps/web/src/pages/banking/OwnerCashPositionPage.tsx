import { useState, type FormEvent } from 'react';
import { Link as RouterLink, useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  bankAccountTypeLabel,
  formatIsoDate,
  formatPaise,
  type BankAccountType,
  type CashPositionAccountRow,
  type CompanyCashPositionSummary,
  type ConsolidatedCashPosition,
  type ConsolidatedCompanyOption,
} from '@ledgerworks/domain';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface OwnerCashPositionData {
  report: ConsolidatedCashPosition;
}

function KpiCard({
  label,
  value,
  hint,
  highlight,
}: {
  label: string;
  value: string;
  hint: string;
  highlight?: boolean;
}) {
  return (
    <Paper variant="outlined" sx={{ p: 2.5, height: '100%' }}>
      <Stack spacing={0.5}>
        <Typography variant="body2" color="text.secondary">
          {label}
        </Typography>
        <Typography
          variant="h5"
          component="p"
          aria-label={label}
          sx={highlight ? { fontWeight: 700, color: 'primary.main' } : { fontWeight: 600 }}
        >
          {value}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {hint}
        </Typography>
      </Stack>
    </Paper>
  );
}

export function OwnerCashPositionPage() {
  const { report } = useLoaderData() as OwnerCashPositionData;
  return <OwnerCashPositionView key={report.asAtDate} report={report} />;
}

function OwnerCashPositionView({ report }: OwnerCashPositionData) {
  const navigate = useNavigate();
  const [asAt, setAsAt] = useState<Dayjs | null>(dayjs(report.asAtDate));

  const selectedCompanies = report.availableCompanies.filter((company) =>
    report.selectedCompanyIds.includes(company.id),
  );
  const isFiltered =
    report.availableCompanies.length > 0 &&
    selectedCompanies.length !== report.availableCompanies.length;

  function buildUrl(nextAsAt: string, nextCompanyIds: readonly string[] | null) {
    const params = new URLSearchParams();
    params.set('asAt', nextAsAt);
    if (nextCompanyIds !== null) {
      params.set('companyIds', nextCompanyIds.join(','));
    }
    return `/cash-position?${params.toString()}`;
  }

  function currentAsAtIso(): string {
    return asAt?.isValid() ? asAt.format('YYYY-MM-DD') : report.asAtDate;
  }

  function handleApplyDate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!asAt?.isValid()) return;
    navigate(buildUrl(asAt.format('YYYY-MM-DD'), isFiltered ? report.selectedCompanyIds : null));
  }

  function handleCompaniesChange(_event: unknown, nextSelected: ConsolidatedCompanyOption[]) {
    const nextIds = nextSelected.map((company) => company.id);
    const allSelected =
      report.availableCompanies.length > 0 &&
      nextIds.length === report.availableCompanies.length &&
      report.availableCompanies.every((company) => nextIds.includes(company.id));
    navigate(buildUrl(currentAsAtIso(), allSelected ? null : nextIds));
  }

  function handleResetCompanies() {
    navigate(buildUrl(currentAsAtIso(), null));
  }

  const companyColumns: GridColDef<CompanyCashPositionSummary>[] = [
    { field: 'companyCode', headerName: 'Company code', width: 135 },
    {
      field: 'companyName',
      headerName: 'Company name',
      flex: 1.5,
      minWidth: 220,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={`/c/${row.companyId}/cash-position?asAt=${report.asAtDate}`}
          onClick={(event) => event.stopPropagation()}
          underline="hover"
        >
          {row.companyName}
        </Link>
      ),
    },
    {
      field: 'accountCount',
      headerName: 'Accounts',
      type: 'number',
      width: 105,
      align: 'right',
      headerAlign: 'right',
    },
    {
      field: 'bankPaise',
      headerName: 'Bank',
      type: 'number',
      width: 165,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'cashPaise',
      headerName: 'Cash',
      type: 'number',
      width: 155,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'pettyCashPaise',
      headerName: 'Petty cash',
      type: 'number',
      width: 155,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'totalPaise',
      headerName: 'Company total',
      type: 'number',
      width: 175,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
  ];

  const accountColumns: GridColDef<CashPositionAccountRow>[] = [
    {
      field: 'companyName',
      headerName: 'Company',
      flex: 1.2,
      minWidth: 200,
      valueGetter: (_value, row) => `${row.companyCode} · ${row.companyName}`,
    },
    {
      field: 'name',
      headerName: 'Account',
      flex: 1.3,
      minWidth: 190,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={`/c/${row.companyId}/banking/${row.id}`}
          onClick={(event) => event.stopPropagation()}
          underline="hover"
        >
          {row.name}
        </Link>
      ),
    },
    {
      field: 'accountType',
      headerName: 'Type',
      width: 130,
      renderCell: ({ value }) => (
        <Chip
          size="small"
          variant="outlined"
          label={bankAccountTypeLabel(value as BankAccountType)}
        />
      ),
    },
    { field: 'ledgerName', headerName: 'Ledger', flex: 1.1, minWidth: 160 },
    {
      field: 'currentBalancePaise',
      headerName: 'Balance',
      type: 'number',
      width: 175,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
  ];

  const countLabel = (count: number) => `${count} active ${count === 1 ? 'account' : 'accounts'}`;

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/home')} sx={{ mb: 1 }}>
            Back to home
          </Button>
          <Typography variant="overline" color="secondary" display="block">
            Group report
          </Typography>
          <Typography variant="h4" component="h1">
            Consolidated cash position
          </Typography>
          <PageHelpLine />
          <Typography color="text.secondary">
            Live and historical cash, petty cash, and bank balances across your active companies.
          </Typography>
        </Box>

        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Stack spacing={2}>
            <Stack
              direction={{ xs: 'column', md: 'row' }}
              spacing={2}
              sx={{ alignItems: { md: 'center' }, justifyContent: 'space-between' }}
            >
              <Box
                component="form"
                onSubmit={handleApplyDate}
                noValidate
                sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}
              >
                <DatePicker
                  label="As-at date"
                  value={asAt}
                  onChange={setAsAt}
                  format="DD/MM/YYYY"
                  slotProps={{ textField: { size: 'small', required: true } }}
                />
                <Button type="submit" variant="outlined" disabled={!asAt?.isValid()}>
                  Show cash position
                </Button>
              </Box>
              <Typography color="text.secondary" aria-label="Report date">
                As at {formatIsoDate(report.asAtDate)}, posted vouchers only
              </Typography>
            </Stack>

            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={2}
              sx={{ alignItems: { sm: 'center' } }}
            >
              <Autocomplete
                multiple
                disableCloseOnSelect
                size="small"
                options={report.availableCompanies}
                value={selectedCompanies}
                onChange={handleCompaniesChange}
                getOptionLabel={(option) => `${option.code} — ${option.legalName}`}
                isOptionEqualToValue={(option, value) => option.id === value.id}
                renderOption={(props, option, { selected }) => {
                  const { key, ...optionProps } = props;
                  return (
                    <li key={key} {...optionProps}>
                      <Checkbox checked={selected} size="small" sx={{ mr: 1 }} />
                      {option.code} — {option.legalName}
                    </li>
                  );
                }}
                renderInput={(params) => (
                  <TextField {...params} label="Companies" placeholder="Select companies" />
                )}
                sx={{ flexGrow: 1, minWidth: { sm: 340 } }}
              />
              {isFiltered && (
                <Button variant="text" onClick={handleResetCompanies}>
                  All active companies
                </Button>
              )}
            </Stack>
          </Stack>
        </Paper>

        {report.companies.length === 0 && (
          <Alert severity="info">
            {report.availableCompanies.length === 0
              ? 'No active companies exist yet.'
              : 'Select at least one company to view consolidated balances.'}
          </Alert>
        )}

        <Grid container spacing={2.5}>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Consolidated bank"
              value={formatPaise(report.totals.bankPaise)}
              hint={countLabel(report.totals.bankCount)}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Consolidated cash"
              value={formatPaise(report.totals.cashPaise)}
              hint={countLabel(report.totals.cashCount)}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Consolidated petty cash"
              value={formatPaise(report.totals.pettyCashPaise)}
              hint={countLabel(report.totals.pettyCashCount)}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Owner total cash & bank"
              value={formatPaise(report.totals.totalPaise)}
              hint={`${report.companies.length} ${report.companies.length === 1 ? 'company' : 'companies'} · ${report.totals.accountCount} accounts`}
              highlight
            />
          </Grid>
        </Grid>

        <Paper variant="outlined" component="section" aria-labelledby="by-company-title">
          <Box sx={{ px: 3, pt: 2.5, pb: 1.5 }}>
            <Typography id="by-company-title" variant="h6" component="h2">
              By company
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Select a company row to open its per-company cash position breakdown
            </Typography>
          </Box>
          <DataGrid
            aria-label="Cash position by company"
            rows={report.companies}
            getRowId={(row) => row.companyId}
            columns={companyColumns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={report.companies.length <= 25}
            onRowClick={({ row }) =>
              navigate(`/c/${row.companyId}/cash-position?asAt=${report.asAtDate}`)
            }
            localeText={{ noRowsLabel: 'No companies selected.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>

        <Paper variant="outlined" component="section" aria-labelledby="all-accounts-title">
          <Box sx={{ px: 3, pt: 2.5, pb: 1.5 }}>
            <Typography id="all-accounts-title" variant="h6" component="h2">
              All accounts across companies
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Every active bank, cash, and petty cash account included in the consolidated total
            </Typography>
          </Box>
          <DataGrid
            aria-label="All accounts across companies"
            rows={report.accounts}
            columns={accountColumns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={report.accounts.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${row.companyId}/banking/${row.id}`)}
            localeText={{ noRowsLabel: 'No active cash or bank accounts in selected companies.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
