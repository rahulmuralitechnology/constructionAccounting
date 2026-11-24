import { Fragment, useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  billTotals,
  dueDateFor,
  formatPaise,
  formatQuantity,
  GST_RATES,
  lineAmount,
  parseQuantity,
  parseTdsRate,
  partyLabel,
  rupeesToPaise,
  TDS_SECTIONS,
  todayInIndia,
  validateBill,
  type Bill,
  type BillInput,
  type CompanySummary,
  type DimensionValue,
  type Ledger,
  type Party,
  type Project,
  type TdsSection,
} from '@ledgerworks/domain';
import { ApiError, createBill, updateBill } from '../../api';
import { BillTotals } from './BillTotals';

export interface BillFormData {
  company: CompanySummary;
  /** Active parties that bills can be entered for, plus the draft's own supplier. */
  suppliers: Party[];
  ledgers: Ledger[];
  projects: Project[];
  sites: DimensionValue[];
  draft: Bill | null;
}

interface LineDraft {
  key: number;
  description: string;
  ledger: Ledger | null;
  quantity: string;
  rate: string;
  taxRate: number;
  projectId: string;
  siteId: string;
}

let nextKey = 0;
const emptyLine = (): LineDraft => ({
  key: nextKey++,
  description: '',
  ledger: null,
  quantity: '',
  rate: '',
  taxRate: 18,
  projectId: '',
  siteId: '',
});

const UNREACHABLE = 'Could not reach the LedgerWorks server. Check your connection and try again.';

const toPaise = (text: string) => (text.trim() ? rupeesToPaise(text) : Number.NaN);
const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');

function linesFrom(draft: Bill | null, ledgers: Ledger[]): LineDraft[] {
  if (!draft) return [emptyLine()];
  return draft.lines.map((line) => ({
    key: nextKey++,
    description: line.description,
    ledger: ledgers.find((ledger) => ledger.id === line.ledgerId) ?? null,
    quantity: formatQuantity(line.quantityMilli),
    rate: (line.ratePaise / 100).toFixed(2),
    taxRate: line.taxRate,
    projectId: line.projectId ?? '',
    siteId: line.siteId ?? '',
  }));
}

function termsNote(supplier: Party | null): string | undefined {
  if (!supplier) return undefined;
  if (supplier.paymentTermsDays === null) {
    return `${supplier.name} has no payment terms, so the bill is due on the invoice date.`;
  }
  return `${supplier.paymentTermsDays} days from the invoice date, from ${supplier.name}'s payment terms.`;
}

export function BillFormPage() {
  const { company, suppliers, ledgers, projects, sites, draft } = useLoaderData() as BillFormData;
  const navigate = useNavigate();
  const [supplier, setSupplier] = useState<Party | null>(
    suppliers.find((party) => party.id === draft?.partyId) ?? null,
  );
  const [invoiceNumber, setInvoiceNumber] = useState(draft?.supplierInvoiceNumber ?? '');
  const [invoiceDate, setInvoiceDate] = useState<Dayjs | null>(
    dayjs(draft?.invoiceDate ?? todayInIndia()),
  );
  const [dueDate, setDueDate] = useState<Dayjs | null>(draft ? dayjs(draft.dueDate) : null);
  // Once the due date is typed by hand it no longer follows the supplier's terms.
  const [dueDateEdited, setDueDateEdited] = useState(Boolean(draft));
  const [narration, setNarration] = useState(draft?.narration ?? '');
  const [lines, setLines] = useState<LineDraft[]>(() => linesFrom(draft, ledgers));
  const [tdsSection, setTdsSection] = useState<TdsSection | ''>(draft?.tdsSection ?? '');
  const [tdsRate, setTdsRate] = useState(draft?.tdsSection ? String(draft.tdsRateBp / 100) : '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [duplicate, setDuplicate] = useState<string | null>(null);

  const parsed = lines.map((line) => ({
    quantityMilli: parseQuantity(line.quantity),
    ratePaise: toPaise(line.rate),
    taxRate: line.taxRate,
  }));
  const counted = parsed.map((line) => ({
    ...line,
    quantityMilli: line.quantityMilli || 0,
    ratePaise: line.ratePaise || 0,
  }));
  const tdsRateBp = tdsSection ? parseTdsRate(tdsRate) : 0;
  const totals = billTotals(counted, tdsRateBp || 0);

  function followTerms(nextSupplier: Party | null, nextInvoiceDate: Dayjs | null) {
    if (dueDateEdited || !nextSupplier || !nextInvoiceDate?.isValid()) return;
    setDueDate(dayjs(dueDateFor(toIso(nextInvoiceDate), nextSupplier.paymentTermsDays)));
  }

  const update = (key: number, change: Partial<LineDraft>) =>
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...change } : line)),
    );

  function toInput(): BillInput {
    return {
      partyId: supplier?.id ?? '',
      supplierInvoiceNumber: invoiceNumber.trim(),
      invoiceDate: toIso(invoiceDate),
      dueDate: toIso(dueDate),
      narration: narration.trim(),
      lines: lines.map((line, index) => ({
        description: line.description.trim(),
        ledgerId: line.ledger?.id ?? '',
        quantityMilli: parsed[index]!.quantityMilli,
        ratePaise: parsed[index]!.ratePaise,
        taxRate: line.taxRate,
        projectId: line.projectId || null,
        siteId: line.siteId || null,
      })),
      tdsSection: tdsSection || null,
      tdsRateBp,
    };
  }

  async function save(allowDuplicate: boolean) {
    const input = toInput();
    const fieldErrors = validateBill(input);
    if (Object.keys(fieldErrors).length > 0) {
      setErrors({ ...fieldErrors, form: fieldErrors.lines ?? 'Check the highlighted fields.' });
      return;
    }
    setSaving(true);
    setErrors({});
    setDuplicate(null);
    try {
      const saved = draft
        ? await updateBill(company.id, draft.id, input, allowDuplicate)
        : await createBill(company.id, input, allowDuplicate);
      navigate(`/c/${company.id}/bills/${saved.id}`, {
        replace: true,
        state: { notice: draft ? 'Bill saved.' : 'Bill created.' },
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'POSSIBLE_DUPLICATE') {
        setDuplicate(error.message);
      } else {
        setErrors(
          error instanceof ApiError
            ? { ...error.fieldErrors, form: error.message }
            : { form: UNREACHABLE },
        );
      }
      setSaving(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(false);
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <Stack spacing={3}>
          <Box>
            <Typography variant="overline" color="secondary" component="p">
              {company.legalName}
            </Typography>
            <Typography variant="h4" component="h1">
              {draft ? 'Edit bill' : 'New supplier bill'}
            </Typography>
          </Box>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          {duplicate && (
            <Alert
              severity="warning"
              aria-label="Possible duplicate"
              action={
                <Stack spacing={1}>
                  <Button
                    color="inherit"
                    size="small"
                    disabled={saving}
                    onClick={() => void save(true)}
                  >
                    Save anyway
                  </Button>
                  <Button color="inherit" size="small" onClick={() => setDuplicate(null)}>
                    Keep editing
                  </Button>
                </Stack>
              }
            >
              <AlertTitle>Possible duplicate</AlertTitle>
              {duplicate} Check the supplier&apos;s invoice before saving it again.
            </Alert>
          )}
          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={2}>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <Autocomplete
                  options={suppliers}
                  value={supplier}
                  onChange={(_, next) => {
                    setSupplier(next);
                    followTerms(next, invoiceDate);
                  }}
                  getOptionLabel={(party) => partyLabel(party)}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flexGrow: 1, minWidth: 280 }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Supplier"
                      required
                      error={Boolean(errors.partyId)}
                      helperText={errors.partyId}
                    />
                  )}
                />
                <TextField
                  label="Supplier invoice number"
                  required
                  value={invoiceNumber}
                  onChange={(event) => setInvoiceNumber(event.target.value)}
                  error={Boolean(errors.supplierInvoiceNumber)}
                  helperText={errors.supplierInvoiceNumber}
                  sx={{ minWidth: 220 }}
                />
              </Stack>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <DatePicker
                  label="Invoice date"
                  value={invoiceDate}
                  onChange={(next) => {
                    setInvoiceDate(next);
                    followTerms(supplier, next);
                  }}
                  format="DD/MM/YYYY"
                  slotProps={{
                    textField: {
                      required: true,
                      error: Boolean(errors.invoiceDate),
                      helperText: errors.invoiceDate,
                    },
                  }}
                />
                <DatePicker
                  label="Due date"
                  value={dueDate}
                  onChange={(next) => {
                    setDueDate(next);
                    setDueDateEdited(true);
                  }}
                  format="DD/MM/YYYY"
                  slotProps={{
                    textField: {
                      required: true,
                      error: Boolean(errors.dueDate),
                      helperText:
                        errors.dueDate ?? (dueDateEdited ? undefined : termsNote(supplier)),
                    },
                  }}
                />
                <TextField
                  label="Narration"
                  value={narration}
                  onChange={(event) => setNarration(event.target.value)}
                  error={Boolean(errors.narration)}
                  helperText={errors.narration}
                  sx={{ flexGrow: 1 }}
                />
              </Stack>
            </Stack>
          </Paper>

          <Paper variant="outlined">
            <Table aria-label="Bill lines">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ width: '28%' }}>Item</TableCell>
                  <TableCell sx={{ width: '22%' }}>Ledger</TableCell>
                  <TableCell align="right">Quantity</TableCell>
                  <TableCell align="right">Rate (₹)</TableCell>
                  <TableCell>GST</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell aria-label="Actions" />
                </TableRow>
              </TableHead>
              <TableBody>
                {lines.map((line, index) => {
                  const n = index + 1;
                  const error = (field: string) => errors[`lines.${index}.${field}`];
                  const extras = projects.length > 0 || sites.length > 0;
                  return (
                    <Fragment key={line.key}>
                      <TableRow sx={extras ? { '& > td': { borderBottom: 0 } } : undefined}>
                        <TableCell>
                          <TextField
                            size="small"
                            fullWidth
                            label={`Description for line ${n}`}
                            value={line.description}
                            onChange={(event) =>
                              update(line.key, { description: event.target.value })
                            }
                            error={Boolean(error('description'))}
                            helperText={error('description')}
                          />
                        </TableCell>
                        <TableCell>
                          <Autocomplete
                            options={ledgers}
                            value={line.ledger}
                            onChange={(_, ledger) => update(line.key, { ledger })}
                            getOptionLabel={(ledger) => ledger.name}
                            isOptionEqualToValue={(a, b) => a.id === b.id}
                            renderInput={(params) => (
                              <TextField
                                {...params}
                                size="small"
                                label={`Ledger for line ${n}`}
                                error={Boolean(error('ledgerId'))}
                                helperText={error('ledgerId')}
                              />
                            )}
                          />
                        </TableCell>
                        <TableCell align="right">
                          <TextField
                            size="small"
                            label={`Quantity for line ${n}`}
                            value={line.quantity}
                            onChange={(event) => update(line.key, { quantity: event.target.value })}
                            error={Boolean(error('quantity'))}
                            helperText={error('quantity')}
                            slotProps={{
                              htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                            }}
                            sx={{ width: 110 }}
                          />
                        </TableCell>
                        <TableCell align="right">
                          <TextField
                            size="small"
                            label={`Rate for line ${n}`}
                            value={line.rate}
                            onChange={(event) => update(line.key, { rate: event.target.value })}
                            error={Boolean(error('rate'))}
                            helperText={error('rate')}
                            slotProps={{
                              htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                            }}
                            sx={{ width: 130 }}
                          />
                        </TableCell>
                        <TableCell>
                          <TextField
                            select
                            size="small"
                            label={`GST for line ${n}`}
                            value={line.taxRate}
                            onChange={(event) =>
                              update(line.key, { taxRate: Number(event.target.value) })
                            }
                            error={Boolean(error('taxRate'))}
                            helperText={error('taxRate')}
                            sx={{ width: 100 }}
                          >
                            {GST_RATES.map((rate) => (
                              <MenuItem key={rate} value={rate}>
                                {rate}%
                              </MenuItem>
                            ))}
                          </TextField>
                        </TableCell>
                        <TableCell
                          align="right"
                          aria-label={`Amount for line ${n}`}
                          sx={{ whiteSpace: 'nowrap' }}
                        >
                          {formatPaise(lineAmount(counted[index]!))}
                        </TableCell>
                        <TableCell align="right">
                          <IconButton
                            aria-label={`Remove line ${n}`}
                            disabled={lines.length <= 1}
                            onClick={() =>
                              setLines((current) => current.filter((l) => l.key !== line.key))
                            }
                          >
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </TableCell>
                      </TableRow>
                      {extras && (
                        <TableRow>
                          <TableCell colSpan={7} sx={{ pt: 0 }}>
                            <Stack direction="row" spacing={1.5}>
                              {projects.length > 0 && (
                                <TextField
                                  select
                                  size="small"
                                  label={`Project for line ${n}`}
                                  value={line.projectId}
                                  onChange={(event) =>
                                    update(line.key, { projectId: event.target.value })
                                  }
                                  sx={{ minWidth: 240 }}
                                >
                                  <MenuItem value="">
                                    <em>None</em>
                                  </MenuItem>
                                  {projects.map((project) => (
                                    <MenuItem key={project.id} value={project.id}>
                                      {project.code} · {project.name}
                                    </MenuItem>
                                  ))}
                                </TextField>
                              )}
                              {sites.length > 0 && (
                                <TextField
                                  select
                                  size="small"
                                  label={`Site for line ${n}`}
                                  value={line.siteId}
                                  onChange={(event) =>
                                    update(line.key, { siteId: event.target.value })
                                  }
                                  sx={{ minWidth: 220 }}
                                >
                                  <MenuItem value="">
                                    <em>None</em>
                                  </MenuItem>
                                  {sites.map((site) => (
                                    <MenuItem key={site.id} value={site.id}>
                                      {site.code} · {site.name}
                                    </MenuItem>
                                  ))}
                                </TextField>
                              )}
                            </Stack>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
            <Box sx={{ p: 2 }}>
              <Button
                startIcon={<AddIcon />}
                onClick={() => setLines((current) => [...current, emptyLine()])}
              >
                Add line
              </Button>
            </Box>
          </Paper>

          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
              <TextField
                select
                label="TDS section"
                value={tdsSection}
                onChange={(event) => {
                  const next = event.target.value as TdsSection | '';
                  setTdsSection(next);
                  const section = TDS_SECTIONS.find((option) => option.value === next);
                  setTdsRate(section ? String(section.rateBp / 100) : '');
                }}
                error={Boolean(errors.tdsSection)}
                helperText={errors.tdsSection ?? 'Withheld on the amount before GST.'}
                sx={{ minWidth: 320 }}
              >
                <MenuItem value="">
                  <em>No TDS</em>
                </MenuItem>
                {TDS_SECTIONS.map((section) => (
                  <MenuItem key={section.value} value={section.value}>
                    {section.label}
                  </MenuItem>
                ))}
              </TextField>
              {tdsSection && (
                <TextField
                  label="TDS rate (%)"
                  required
                  value={tdsRate}
                  onChange={(event) => setTdsRate(event.target.value)}
                  error={Boolean(errors.tdsRateBp)}
                  helperText={errors.tdsRateBp ?? 'Change it for a lower-deduction certificate.'}
                  slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                  sx={{ maxWidth: 220 }}
                />
              )}
            </Stack>
          </Paper>

          <BillTotals totals={totals} />

          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
            <Button
              onClick={() =>
                navigate(draft ? `/c/${company.id}/bills/${draft.id}` : `/c/${company.id}/bills`)
              }
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={saving}>
              {draft ? 'Save changes' : 'Save bill'}
            </Button>
          </Stack>
        </Stack>
      </Box>
    </Container>
  );
}
