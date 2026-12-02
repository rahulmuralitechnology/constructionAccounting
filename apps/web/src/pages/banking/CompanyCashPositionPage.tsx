import { useState, type FormEvent } from 'react';
import { Link as RouterLink, useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  bankAccountTypeLabel,
  formatIsoDate,
  formatPaise,
  type BankAccountType,
  type CashPositionAccountRow,
  type CompanyCashPosition,
  type CompanySummary,
} from '@ledgerworks/domain';
import { CompanyHeader } from '../company/CompanyHeader';
import { UnsyncedReportBanner } from '../reports/UnsyncedReportBanner';

export interface CompanyCashPositionData {
  company: CompanySummary;
  report: CompanyCashPosition;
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

export function CompanyCashPositionPage() {
  const { company, report } = useLoaderData() as CompanyCashPositionData;
  return (
    <CompanyCashPositionView
      key={`${company.id}|${report.asAtDate}`}
      company={company}
      report={report}
    />
  );
}

function CompanyCashPositionView({ company, report }: CompanyCashPositionData) {
  const navigate = useNavigate();
  const [asAt, setAsAt] = useState<Dayjs | null>(dayjs(report.asAtDate));

  function handleShow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!asAt?.isValid()) return;
    navigate(`/c/${company.id}/cash-position?asAt=${asAt.format('YYYY-MM-DD')}`);
  }

  const columns: GridColDef<CashPositionAccountRow>[] = [
    {
      field: 'name',
      headerName: 'Account',
      flex: 1.4,
      minWidth: 200,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={`/c/${company.id}/banking/${row.id}`}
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
    {
      field: 'bankName',
      headerName: 'Bank / Account #',
      flex: 1.4,
      minWidth: 200,
      valueGetter: (_value, row) => {
        if (row.accountType !== 'bank') return '—';
        const details = [row.bankName, row.accountNumber, row.ifsc].filter(Boolean);
        return details.join(' · ') || '—';
      },
    },
    { field: 'ledgerName', headerName: 'Linked ledger', flex: 1.1, minWidth: 160 },
    {
      field: 'lastTransactionDate',
      headerName: 'Last activity',
      width: 150,
      valueGetter: (_value, row) =>
        row.lastTransactionDate ? formatIsoDate(row.lastTransactionDate) : 'No transactions',
    },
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
        <CompanyHeader
          company={company}
          title="Cash Position"
          subtitle="Current balances across all cash and bank accounts"
          actions={
            <Button
              variant="outlined"
              startIcon={<AccountBalanceIcon />}
              onClick={() => navigate(`/c/${company.id}/banking`)}
            >
              Cash & bank accounts
            </Button>
          }
        />

        <UnsyncedReportBanner companyId={company.id} />

        <Stack
          direction={{ xs: 'column', md: 'row' }}
          spacing={2}
          sx={{ alignItems: { md: 'center' }, justifyContent: 'space-between' }}
        >
          <Box
            component="form"
            onSubmit={handleShow}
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

        <Grid container spacing={2.5}>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Bank balances"
              value={formatPaise(report.totals.bankPaise)}
              hint={countLabel(report.totals.bankCount)}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Cash in hand"
              value={formatPaise(report.totals.cashPaise)}
              hint={countLabel(report.totals.cashCount)}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Petty cash"
              value={formatPaise(report.totals.pettyCashPaise)}
              hint={countLabel(report.totals.pettyCashCount)}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3 }}>
            <KpiCard
              label="Total cash & bank"
              value={formatPaise(report.totals.totalPaise)}
              hint={countLabel(report.totals.accountCount)}
              highlight
            />
          </Grid>
        </Grid>

        <Paper variant="outlined">
          <DataGrid
            aria-label="Cash position accounts"
            rows={report.accounts}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={report.accounts.length <= 25}
            onRowClick={({ row }) => navigate(`/c/${company.id}/banking/${row.id}`)}
            localeText={{ noRowsLabel: 'No active cash or bank accounts in this company.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>

        {report.inactiveAccountCount > 0 && (
          <Typography variant="caption" color="text.secondary">
            {report.inactiveAccountCount} inactive{' '}
            {report.inactiveAccountCount === 1 ? 'account is' : 'accounts are'} excluded from cash
            position totals.
          </Typography>
        )}
      </Stack>
    </Container>
  );
}
