import { useState, type ChangeEvent } from 'react';
import { useLoaderData, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { styled } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import DownloadIcon from '@mui/icons-material/Download';
import UploadIcon from '@mui/icons-material/UploadFile';
import {
  can,
  formatIsoDate,
  formatPaise,
  openingMismatch,
  openingTemplateCsv,
  readOpeningCsv,
  rupeesToPaise,
  validateOpeningBalances,
  voucherTotals,
  type AuditEntry,
  type CompanySummary,
  type Ledger,
  type OpeningBalanceLineInput,
  type OpeningBalances,
  type Project,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import { ApiError, saveOpeningBalances } from '../../api';
import { CompanyHeader } from '../company/CompanyHeader';
import { VoucherTotals } from '../vouchers/VoucherTotals';

export interface OpeningBalancesData {
  company: CompanySummary;
  balances: OpeningBalances;
  ledgers: Ledger[];
  projects: Project[];
  history: AuditEntry[];
}

interface RowDraft {
  key: number;
  ledger: Ledger | null;
  projectId: string;
  debit: string;
  credit: string;
}

let nextKey = 0;
const emptyRow = (): RowDraft => ({
  key: nextKey++,
  ledger: null,
  projectId: '',
  debit: '',
  credit: '',
});
const rupees = (amount: number) => (amount ? (amount / 100).toFixed(2) : '');

const HiddenFileInput = styled('input')({
  clip: 'rect(0 0 0 0)',
  clipPath: 'inset(50%)',
  height: 1,
  overflow: 'hidden',
  position: 'absolute',
  whiteSpace: 'nowrap',
  width: 1,
});

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function OpeningBalancesPage() {
  const { company, balances, ledgers, projects, history } = useLoaderData() as OpeningBalancesData;
  const revalidator = useRevalidator();
  const editable = can(company.role, 'accounting', 'post');
  const [rows, setRows] = useState<RowDraft[]>(() =>
    balances.lines.length === 0
      ? [emptyRow(), emptyRow()]
      : balances.lines.map((line) => ({
          key: nextKey++,
          ledger: ledgers.find((ledger) => ledger.id === line.ledgerId) ?? null,
          projectId: line.projectId ?? '',
          debit: rupees(line.debitPaise),
          credit: rupees(line.creditPaise),
        })),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [importProblems, setImportProblems] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const year = balances.year;
  const amounts = rows.map((row) => ({
    debitPaise: rupeesToPaise(row.debit),
    creditPaise: rupeesToPaise(row.credit),
  }));
  // Unparseable amounts count as zero in the running totals.
  const counted = amounts.map((amount) => ({
    debitPaise: amount.debitPaise || 0,
    creditPaise: amount.creditPaise || 0,
  }));
  const balanced = voucherTotals(counted).balanced;

  const update = (key: number, change: Partial<RowDraft>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));

  function downloadTemplate() {
    const csv = openingTemplateCsv(ledgers.map((ledger) => ledger.name));
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `opening-balances-${company.code}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setNotice(null);
    const { rows: imported, error } = readOpeningCsv(await file.text());
    if (error) {
      setImportProblems([error]);
      return;
    }
    const byName = new Map(ledgers.map((ledger) => [ledger.name.toLowerCase(), ledger]));
    const projectByName = new Map(projects.map((project) => [project.name.toLowerCase(), project]));
    const byCode = new Map(projects.map((project) => [project.code.toUpperCase(), project]));
    const problems: string[] = [];
    const next = imported.map((row): RowDraft => {
      const ledger = byName.get(row.ledger.toLowerCase()) ?? null;
      const project = row.projectCode
        ? (projectByName.get(row.projectCode.toLowerCase()) ??
          byCode.get(row.projectCode.toUpperCase()))
        : undefined;
      if (!ledger) problems.push(`Row ${row.rowNo}: there is no ledger named "${row.ledger}".`);
      if (row.projectCode && !project) {
        problems.push(`Row ${row.rowNo}: there is no project named "${row.projectCode}".`);
      }
      const debit = rupeesToPaise(row.debit);
      const credit = rupeesToPaise(row.credit);
      if (Number.isNaN(debit) || Number.isNaN(credit) || debit > 0 === credit > 0) {
        problems.push(`Row ${row.rowNo}: enter either a debit or a credit amount.`);
      }
      return {
        key: nextKey++,
        ledger,
        projectId: project?.id ?? '',
        debit: row.debit,
        credit: row.credit,
      };
    });
    setImportProblems(problems);
    if (problems.length > 0) return;
    setRows(next);
    setErrors({});
    setNotice(`Imported ${next.length} rows from ${file.name}. Check them, then save.`);
  }

  async function save() {
    const lines: OpeningBalanceLineInput[] = rows.map((row, index) => ({
      ledgerId: row.ledger?.id ?? '',
      projectId: row.projectId || null,
      debitPaise: amounts[index]!.debitPaise,
      creditPaise: amounts[index]!.creditPaise,
    }));
    const fieldErrors = validateOpeningBalances(lines);
    const mismatch = openingMismatch(lines, formatPaise);
    if (Object.keys(fieldErrors).length > 0 || mismatch) {
      setErrors({ ...fieldErrors, form: mismatch ?? 'Check the highlighted rows.' });
      return;
    }
    setSaving(true);
    setErrors({});
    setNotice(null);
    try {
      await saveOpeningBalances(company.id, lines);
      setNotice('Opening balances saved.');
      await revalidator.revalidate();
    } catch (error) {
      setErrors({
        ...(error instanceof ApiError ? error.fieldErrors : {}),
        form: error instanceof ApiError ? error.message : UNREACHABLE,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Starting Balances"
          subtitle="Account and contact balances at the beginning of system usage"
          actions={
            editable && (
              <Stack direction="row" spacing={1.5}>
                <Button variant="outlined" startIcon={<DownloadIcon />} onClick={downloadTemplate}>
                  Download template
                </Button>
                <Button component="label" variant="outlined" startIcon={<UploadIcon />}>
                  Import from file
                  <HiddenFileInput
                    type="file"
                    accept=".csv,text/csv"
                    aria-label="Opening balances file"
                    onChange={(event) => void importFile(event)}
                  />
                </Button>
              </Stack>
            )
          }
        />

        {year ? (
          <Typography color="text.secondary" aria-label="Opening date">
            Balances brought forward as at {formatIsoDate(year.startDate)}, the start of{' '}
            {year.label}. Assets and expenses are usually debits; liabilities, equity and income are
            credits.
          </Typography>
        ) : (
          <Alert severity="warning">
            Create a financial year before entering opening balances.
          </Alert>
        )}

        {notice && (
          <Alert severity="success" onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        )}
        {importProblems.length > 0 && (
          <Alert
            severity="error"
            aria-label="Import problems"
            onClose={() => setImportProblems([])}
          >
            The file was not imported. Fix these rows and import it again:
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {importProblems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </Box>
          </Alert>
        )}
        {errors.form && <Alert severity="error">{errors.form}</Alert>}

        <Paper variant="outlined">
          <TableContainer>
            <Table aria-label="Opening balances" sx={{ minWidth: 680 }}>
              <TableHead>
                <TableRow>
                  <TableCell sx={{ width: '40%' }}>Ledger</TableCell>
                  <TableCell>Project</TableCell>
                  <TableCell align="right">Debit (₹)</TableCell>
                  <TableCell align="right">Credit (₹)</TableCell>
                  {editable && <TableCell aria-label="Actions" />}
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((row, index) => {
                  const n = index + 1;
                  const amountError = errors[`lines.${index}.amount`];
                  if (!editable) {
                    return (
                      <TableRow key={row.key}>
                        <TableCell>{row.ledger?.name}</TableCell>
                        <TableCell>
                          {projects.find((project) => project.id === row.projectId)?.code ?? ''}
                        </TableCell>
                        <TableCell align="right">
                          {row.debit && formatPaise(counted[index]!.debitPaise)}
                        </TableCell>
                        <TableCell align="right">
                          {row.credit && formatPaise(counted[index]!.creditPaise)}
                        </TableCell>
                      </TableRow>
                    );
                  }
                  return (
                    <TableRow key={row.key}>
                      <TableCell>
                        <Autocomplete
                          options={ledgers}
                          value={row.ledger}
                          onChange={(_, ledger) => update(row.key, { ledger })}
                          getOptionLabel={(ledger) => ledger.name}
                          isOptionEqualToValue={(a, b) => a.id === b.id}
                          renderInput={(params) => (
                            <TextField
                              {...params}
                              size="small"
                              label={`Ledger for row ${n}`}
                              error={Boolean(errors[`lines.${index}.ledgerId`])}
                              helperText={errors[`lines.${index}.ledgerId`]}
                            />
                          )}
                        />
                      </TableCell>
                      <TableCell>
                        <TextField
                          select
                          size="small"
                          label={`Project for row ${n}`}
                          value={row.projectId}
                          onChange={(event) => update(row.key, { projectId: event.target.value })}
                          sx={{ minWidth: 160 }}
                        >
                          <MenuItem value="">
                            <em>None</em>
                          </MenuItem>
                          {projects.map((project) => (
                            <MenuItem key={project.id} value={project.id}>
                              {project.name}
                            </MenuItem>
                          ))}
                        </TextField>
                      </TableCell>
                      <TableCell align="right">
                        <TextField
                          size="small"
                          label={`Debit for row ${n}`}
                          value={row.debit}
                          onChange={(event) => update(row.key, { debit: event.target.value })}
                          error={Boolean(amountError) || Number.isNaN(amounts[index]!.debitPaise)}
                          helperText={amountError}
                          slotProps={{
                            htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                          }}
                        />
                      </TableCell>
                      <TableCell align="right">
                        <TextField
                          size="small"
                          label={`Credit for row ${n}`}
                          value={row.credit}
                          onChange={(event) => update(row.key, { credit: event.target.value })}
                          error={Boolean(amountError) || Number.isNaN(amounts[index]!.creditPaise)}
                          slotProps={{
                            htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                          }}
                        />
                      </TableCell>
                      <TableCell align="right">
                        <IconButton
                          aria-label={`Remove row ${n}`}
                          disabled={rows.length <= 1}
                          onClick={() =>
                            setRows((current) => current.filter((r) => r.key !== row.key))
                          }
                        >
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
          {editable && (
            <Box sx={{ p: 2 }}>
              <Button
                startIcon={<AddIcon />}
                onClick={() => setRows((current) => [...current, emptyRow()])}
              >
                Add row
              </Button>
            </Box>
          )}
        </Paper>

        <VoucherTotals lines={counted} label="Opening totals" />

        {editable && (
          <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
            <Button
              variant="contained"
              onClick={() => void save()}
              disabled={saving || !balanced || !year}
            >
              Save opening balances
            </Button>
          </Stack>
        )}

        <RecordHistory entries={history} />
      </Stack>
    </Container>
  );
}
