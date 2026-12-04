import { useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  CHEQUE_DIRECTIONS,
  CHEQUE_DIRECTION_LABELS,
  CHEQUE_SOURCE_LABELS,
  formatIsoDate,
  formatPaise,
  type BankAccount,
  type ChequeDirection,
  type ChequeRegisterFilter,
  type ChequeRegisterResponse,
  type ChequeRegisterRow,
  type CompanySummary,
} from '@ledgerworks/domain';
import { ApiError, listChequeRegister } from '../../api';
import { CompanyHeader } from '../company/CompanyHeader';
import { UnsyncedReportBanner } from '../reports/UnsyncedReportBanner';

export interface ChequeRegisterData {
  company: CompanySummary;
  accounts: BankAccount[];
  initialRegister: ChequeRegisterResponse;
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

function SummaryStat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  tone?: 'primary' | 'warning';
}) {
  return (
    <Box>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography
        variant="h5"
        component="p"
        aria-label={label}
        sx={
          tone === 'warning'
            ? { fontWeight: 700, color: 'warning.main' }
            : tone === 'primary'
              ? { fontWeight: 700, color: 'primary.main' }
              : undefined
        }
      >
        {value}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        {hint}
      </Typography>
    </Box>
  );
}

export function ChequeRegisterPage() {
  const data = useLoaderData() as ChequeRegisterData;
  return <ChequeRegisterView key={data.company.id} {...data} />;
}

function ChequeRegisterView({ company, accounts, initialRegister }: ChequeRegisterData) {
  const navigate = useNavigate();
  const [registerState, setRegisterState] = useState<{
    base: ChequeRegisterResponse;
    value: ChequeRegisterResponse;
  } | null>(null);
  const register = registerState?.base === initialRegister ? registerState.value : initialRegister;

  const [direction, setDirection] = useState<'all' | ChequeDirection>('all');
  const [accountId, setAccountId] = useState<string>('all');
  const [fromDate, setFromDate] = useState<Dayjs | null>(parseIsoDayjs(null));
  const [toDate, setToDate] = useState<Dayjs | null>(parseIsoDayjs(null));
  const [search, setSearch] = useState('');
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);
  const hasInteracted = useRef(false);

  const parsedFrom = resolvePickerIso(fromDate);
  const parsedTo = resolvePickerIso(toDate);
  const rangeInvalid =
    parsedFrom.valid &&
    parsedTo.valid &&
    parsedFrom.iso !== null &&
    parsedTo.iso !== null &&
    parsedTo.iso < parsedFrom.iso;

  const accountChoices = useMemo(() => {
    const byLedger = new Map<string, { id: string; label: string }>();
    for (const acc of accounts) {
      byLedger.set(acc.ledgerId, { id: acc.id, label: acc.name });
    }
    for (const row of initialRegister.rows) {
      if (!byLedger.has(row.ledgerId) && row.ledgerName) {
        byLedger.set(row.ledgerId, { id: row.ledgerId, label: row.ledgerName });
      }
    }
    return [...byLedger.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [accounts, initialRegister.rows]);

  useEffect(() => {
    if (!hasInteracted.current) return;
    if (!parsedFrom.valid || !parsedTo.valid || rangeInvalid) return;

    const filter: ChequeRegisterFilter = {
      direction,
      accountId: accountId === 'all' ? null : accountId,
      fromDate: parsedFrom.iso,
      toDate: parsedTo.iso,
      search: search.trim() || null,
      duplicatesOnly,
    };

    const seq = ++requestSeq.current;
    const timer = setTimeout(() => {
      void listChequeRegister(company.id, filter)
        .then((next) => {
          if (seq !== requestSeq.current) return;
          setRegisterState({ base: initialRegister, value: next });
          setError(null);
        })
        .catch((err: unknown) => {
          if (seq !== requestSeq.current) return;
          setError(err instanceof ApiError ? err.message : 'Could not load cheque register.');
        });
    }, 100);

    return () => clearTimeout(timer);
  }, [
    accountId,
    company.id,
    direction,
    duplicatesOnly,
    initialRegister,
    parsedFrom.iso,
    parsedFrom.valid,
    parsedTo.iso,
    parsedTo.valid,
    rangeInvalid,
    search,
  ]);

  function markInteracted() {
    hasInteracted.current = true;
  }

  function clearFilters() {
    hasInteracted.current = true;
    setDirection('all');
    setAccountId('all');
    setFromDate(null);
    setToDate(null);
    setSearch('');
    setDuplicatesOnly(false);
    setError(null);
  }

  const columns: GridColDef<ChequeRegisterRow>[] = [
    {
      field: 'chequeNumber',
      headerName: 'Cheque #',
      width: 140,
    },
    {
      field: 'paymentDate',
      headerName: 'Payment / Cheque date',
      width: 175,
      valueGetter: (_value, row) => {
        const pay = formatIsoDate(row.paymentDate);
        if (row.chequeDate && row.chequeDate !== row.paymentDate) {
          return `${pay} (Chq ${formatIsoDate(row.chequeDate)})`;
        }
        return pay;
      },
    },
    {
      field: 'direction',
      headerName: 'Direction',
      width: 115,
      renderCell: ({ value }) => {
        const dir = value as ChequeDirection;
        return (
          <Chip
            size="small"
            variant="outlined"
            color={dir === 'received' ? 'success' : 'primary'}
            label={CHEQUE_DIRECTION_LABELS[dir]}
          />
        );
      },
    },
    {
      field: 'sourceType',
      headerName: 'Source',
      width: 145,
      valueGetter: (_value, row) => CHEQUE_SOURCE_LABELS[row.sourceType],
    },
    {
      field: 'accountName',
      headerName: 'Bank / Cash account',
      flex: 1.1,
      minWidth: 165,
      valueGetter: (_value, row) => row.accountName || row.ledgerName,
    },
    {
      field: 'partyName',
      headerName: 'Party',
      flex: 1.2,
      minWidth: 170,
      valueGetter: (_value, row) => row.partyName || '—',
    },
    {
      field: 'documentNumber',
      headerName: 'Doc #',
      width: 145,
      renderCell: ({ row }) => (
        <Link
          component={RouterLink}
          to={row.documentPath}
          onClick={(event) => event.stopPropagation()}
          underline="hover"
        >
          {row.documentNumber}
        </Link>
      ),
    },
    {
      field: 'bankReference',
      headerName: 'Bank ref',
      width: 140,
      valueGetter: (_value, row) => row.bankReference || '—',
    },
    {
      field: 'attachmentCount',
      headerName: 'Evidence',
      width: 100,
      valueGetter: (_value, row) =>
        row.attachmentCount > 0
          ? `${row.attachmentCount} file${row.attachmentCount === 1 ? '' : 's'}`
          : '—',
    },
    {
      field: 'amountPaise',
      headerName: 'Amount',
      type: 'number',
      width: 145,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value),
    },
    {
      field: 'isDuplicate',
      headerName: 'Duplicate',
      width: 145,
      renderCell: ({ row }) =>
        row.isDuplicate ? (
          <Chip
            size="small"
            color="warning"
            icon={<WarningAmberIcon />}
            label={`Duplicate (${row.duplicateCount})`}
          />
        ) : (
          '—'
        ),
    },
  ];

  return (
    <Container component="main" maxWidth="xl" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(`/c/${company.id}/banking`)}
            sx={{ mb: 1 }}
          >
            All cash and bank accounts
          </Button>
          <CompanyHeader
            company={company}
            title="Cheques"
            subtitle="Issued and received cheques with duplicate-number checks"
          />
        </Box>

        <UnsyncedReportBanner companyId={company.id} />

        {error && <Alert severity="error">{error}</Alert>}
        {rangeInvalid && (
          <Alert severity="error">Choose a start date on or before the end date.</Alert>
        )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={3}>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <SummaryStat
                label="Total cheques"
                value={String(register.summary.totalCount)}
                hint="Matching current filters"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <SummaryStat
                label="Issued cheques"
                value={formatPaise(register.summary.issuedPaise)}
                hint={`${register.summary.issuedCount} issued`}
                tone="primary"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <SummaryStat
                label="Received cheques"
                value={formatPaise(register.summary.receivedPaise)}
                hint={`${register.summary.receivedCount} received`}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <SummaryStat
                label="Duplicate flags"
                value={String(register.summary.duplicateCount)}
                hint={
                  register.summary.duplicateCount > 0
                    ? 'Repeated cheque # on same account'
                    : 'No duplicate cheque numbers'
                }
                tone={register.summary.duplicateCount > 0 ? 'warning' : undefined}
              />
            </Grid>
          </Grid>
        </Paper>

        <Paper
          variant="outlined"
          component="section"
          aria-label="Cheque register filters"
          sx={{ p: 2.5 }}
        >
          <Stack spacing={2}>
            <Stack
              direction={{ xs: 'column', md: 'row' }}
              spacing={2}
              sx={{ alignItems: { md: 'center' }, flexWrap: 'wrap' }}
            >
              <TextField
                select
                size="small"
                label="Direction"
                value={direction}
                onChange={(event) => {
                  markInteracted();
                  setDirection(event.target.value as 'all' | ChequeDirection);
                }}
                sx={{ minWidth: 160 }}
              >
                <MenuItem value="all">All directions</MenuItem>
                {CHEQUE_DIRECTIONS.map((dir) => (
                  <MenuItem key={dir} value={dir}>
                    {CHEQUE_DIRECTION_LABELS[dir]}
                  </MenuItem>
                ))}
              </TextField>

              <TextField
                select
                size="small"
                label="Account / Ledger"
                value={accountId}
                onChange={(event) => {
                  markInteracted();
                  setAccountId(event.target.value);
                }}
                sx={{ minWidth: { xs: 0, sm: 220 } }}
              >
                <MenuItem value="all">All accounts</MenuItem>
                {accountChoices.map((choice) => (
                  <MenuItem key={choice.id} value={choice.id}>
                    {choice.label}
                  </MenuItem>
                ))}
              </TextField>

              <DatePicker
                label="From date"
                value={fromDate}
                onChange={(next) => {
                  markInteracted();
                  setFromDate(next);
                }}
                format="DD/MM/YYYY"
                slotProps={{ textField: { size: 'small' } }}
              />

              <DatePicker
                label="To date"
                value={toDate}
                onChange={(next) => {
                  markInteracted();
                  setToDate(next);
                }}
                format="DD/MM/YYYY"
                slotProps={{ textField: { size: 'small' } }}
              />

              <TextField
                size="small"
                label="Search"
                placeholder="Cheque #, bank ref, party, doc #"
                value={search}
                onChange={(event) => {
                  markInteracted();
                  setSearch(event.target.value);
                }}
                sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 220 } }}
              />

              <FormControlLabel
                control={
                  <Switch
                    checked={duplicatesOnly}
                    onChange={(_, checked) => {
                      markInteracted();
                      setDuplicatesOnly(checked);
                    }}
                  />
                }
                label="Duplicates only"
              />

              <Button variant="outlined" onClick={clearFilters}>
                Clear
              </Button>
            </Stack>
          </Stack>
        </Paper>

        <Paper variant="outlined">
          <DataGrid
            aria-label="Cheque register"
            rows={register.rows}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={register.rows.length <= 50}
            onRowClick={({ row }) => navigate(row.documentPath)}
            localeText={{ noRowsLabel: 'No cheques recorded matching these filters.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
