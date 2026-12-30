import { useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  DIMENSIONS,
  todayInIndia,
  type CompanySummary,
  type DimensionKey,
  type DimensionValue,
  type Ledger,
  type LedgerStatement,
  type Project,
} from '@ledgerworks/domain';
import { ReportExportButtons } from '../../components/ReportExportButtons';
import { CompanyHeader } from '../company/CompanyHeader';
import { LedgerEntries } from '../ledgers/LedgerEntries';
import { UnsyncedReportBanner } from './UnsyncedReportBanner';

export interface GeneralLedgerData {
  company: CompanySummary;
  ledgers: Ledger[];
  projects: Project[];
  dimensionValues: DimensionValue[];
  ledger: Ledger | null;
  statement: LedgerStatement | null;
}

interface Option {
  id: string;
  label: string;
}

const NO_FILTER = 'none';
const toDate = (value: string | undefined) => (value ? dayjs(value) : null);
const isoOf = (value: Dayjs | null) => (value?.isValid() ? value.format('YYYY-MM-DD') : '');

export function GeneralLedgerPage() {
  const data = useLoaderData() as GeneralLedgerData;
  // A new report starts the form from what it shows.
  const key = [
    data.ledger?.id,
    data.statement?.from,
    data.statement?.to,
    data.statement?.filter?.valueId,
  ].join('|');
  return <GeneralLedgerView key={key} {...data} />;
}

function GeneralLedgerView({
  company,
  ledgers,
  projects,
  dimensionValues,
  ledger,
  statement,
}: GeneralLedgerData) {
  const navigate = useNavigate();
  const [chosen, setChosen] = useState<Ledger | null>(ledger);
  const [from, setFrom] = useState<Dayjs | null>(toDate(statement?.from));
  const [to, setTo] = useState<Dayjs | null>(toDate(statement?.to));
  const [dimension, setDimension] = useState<DimensionKey | typeof NO_FILTER>(
    statement?.filter?.dimension ?? NO_FILTER,
  );
  const [valueId, setValueId] = useState(statement?.filter?.valueId ?? '');
  const [error, setError] = useState<string | null>(null);

  const valueOptions: Option[] =
    dimension === NO_FILTER
      ? []
      : dimension === 'project'
        ? projects.map((project) => ({
            id: project.id,
            label: project.name,
          }))
        : dimensionValues
            .filter((value) => value.kind === dimension)
            .map((value) => ({ id: value.id, label: `${value.code} — ${value.name}` }));

  function applyRange(nextFrom: Dayjs | null, nextTo: Dayjs | null) {
    setFrom(nextFrom);
    setTo(nextTo);
    if (!chosen) return;
    const params = new URLSearchParams({ ledger: chosen.id });
    if (isoOf(nextFrom)) params.set('from', isoOf(nextFrom));
    if (isoOf(nextTo)) params.set('to', isoOf(nextTo));
    if (dimension !== NO_FILTER && valueId) {
      params.set('dimension', dimension);
      params.set('value', valueId);
    }
    navigate(`/c/${company.id}/general-ledger?${params.toString()}`);
  }

  function applyQuickRange(preset: 'month' | 'fy' | 'all') {
    const today = dayjs(todayInIndia());
    if (preset === 'month') {
      applyRange(today.startOf('month'), today);
      return;
    }
    if (preset === 'fy') {
      const fyStartYear = today.month() >= 3 ? today.year() : today.year() - 1;
      applyRange(dayjs(`${fyStartYear}-04-01`), dayjs(`${fyStartYear + 1}-03-31`));
      return;
    }
    applyRange(dayjs('2000-01-01'), today);
  }

  function show(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!chosen) {
      setError('Choose a ledger.');
      return;
    }
    const params = new URLSearchParams({ ledger: chosen.id });
    if (isoOf(from)) params.set('from', isoOf(from));
    if (isoOf(to)) params.set('to', isoOf(to));
    if (dimension !== NO_FILTER && valueId) {
      params.set('dimension', dimension);
      params.set('value', valueId);
    }
    navigate(`/c/${company.id}/general-ledger?${params.toString()}`);
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="General Ledger"
          subtitle="Full chronological transaction history for any account"
          actions={
            <ReportExportButtons
              company={company}
              report="general-ledger"
              disabled={!ledger || !statement}
              params={
                ledger && statement
                  ? {
                      ledgerId: ledger.id,
                      from: statement.from,
                      to: statement.to,
                      dimension: statement.filter?.dimension ?? null,
                      value: statement.filter?.valueId ?? null,
                    }
                  : undefined
              }
            />
          }
        />
        <UnsyncedReportBanner companyId={company.id} />
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Box component="form" onSubmit={show} noValidate aria-label="Report filters">
            <Stack spacing={2}>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <Autocomplete
                  options={ledgers}
                  value={chosen}
                  onChange={(_, value) => {
                    setChosen(value);
                    setError(null);
                  }}
                  getOptionLabel={(option) => option.name}
                  isOptionEqualToValue={(option, value) => option.id === value.id}
                  sx={{ flex: 2, minWidth: { xs: 0, sm: 240 } }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Ledger"
                      required
                      error={Boolean(error)}
                      helperText={error}
                    />
                  )}
                />
                <DatePicker label="From" value={from} onChange={setFrom} format="DD/MM/YYYY" />
                <DatePicker label="To" value={to} onChange={setTo} format="DD/MM/YYYY" />
              </Stack>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <TextField
                  select
                  label="Filter by"
                  value={dimension}
                  onChange={(event) => {
                    setDimension(event.target.value as DimensionKey | typeof NO_FILTER);
                    setValueId('');
                  }}
                  sx={{ minWidth: { xs: 0, sm: 200 } }}
                >
                  <MenuItem value={NO_FILTER}>No filter</MenuItem>
                  {DIMENSIONS.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuItem>
                  ))}
                </TextField>
                {dimension !== NO_FILTER && (
                  <TextField
                    select
                    label={DIMENSIONS.find((option) => option.value === dimension)!.label}
                    value={valueId}
                    onChange={(event) => setValueId(event.target.value)}
                    sx={{ flex: 1, minWidth: { xs: 0, sm: 240 } }}
                  >
                    {valueOptions.map((option) => (
                      <MenuItem key={option.id} value={option.id}>
                        {option.label}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
                <Box sx={{ flex: 1 }} />
                <Stack
                  direction="row"
                  spacing={0.5}
                  useFlexGap
                  sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                >
                  <Button
                    size="small"
                    variant="text"
                    type="button"
                    onClick={() => applyQuickRange('month')}
                  >
                    This month
                  </Button>
                  <Button
                    size="small"
                    variant="text"
                    type="button"
                    onClick={() => applyQuickRange('fy')}
                  >
                    This FY
                  </Button>
                  <Button
                    size="small"
                    variant="text"
                    type="button"
                    onClick={() => applyQuickRange('all')}
                  >
                    All dates
                  </Button>
                </Stack>
                <Button type="submit" variant="contained" sx={{ alignSelf: { md: 'center' } }}>
                  Show entries
                </Button>
              </Stack>
            </Stack>
          </Box>
        </Paper>

        {ledger && statement ? (
          <>
            <Typography variant="h5" component="h2">
              {ledger.name}
            </Typography>
            <LedgerEntries
              companyId={company.id}
              statement={statement}
              onShowFromDate={(earliestDate) => {
                const params = new URLSearchParams({ ledger: ledger.id, from: earliestDate });
                if (statement.to) params.set('to', statement.to);
                if (statement.filter) {
                  params.set('dimension', statement.filter.dimension);
                  params.set('value', statement.filter.valueId);
                }
                navigate(`/c/${company.id}/general-ledger?${params.toString()}`);
              }}
            />
          </>
        ) : (
          <Typography color="text.secondary">
            Choose a ledger to see its posted entries and running balance.
          </Typography>
        )}
      </Stack>
    </Container>
  );
}
