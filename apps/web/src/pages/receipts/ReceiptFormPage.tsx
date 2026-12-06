import { useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import { HelpTip } from '../../components/HelpTip';
import { PLAIN_HELP } from '../../help/plainHelp';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatIsoDate,
  formatPaise,
  partyLabel,
  PAYMENT_MODES,
  paymentReferenceLabel,
  receiptAllocatedTotal,
  receiptUnallocated,
  rupeesToPaise,
  todayInIndia,
  validateReceipt,
  type CompanySummary,
  type Ledger,
  type OpenInvoice,
  type Party,
  type Project,
  type PaymentMode,
  type ReceiptInput,
  validateDocumentUpload,
} from '@ledgerworks/domain';
import { ApiError, createReceipt, listOpenInvoices, uploadReceiptAttachment } from '../../api';
import { readBase64 } from '../attachments/file-utils';
import { PendingEvidenceSection } from '../attachments/PendingEvidenceSection';
import { DuplicateChequeAlert, useDuplicateChequeCheck } from '../banking/DuplicateChequeAlert';
import { findBankOrCashLedger, findReceivableLedger } from '../../components/defaultLedgers';
import { FormStepBadge } from '../../components/FormStepBadge';
import { PlainMoneySummary } from '../../components/PlainMoneySummary';

export interface ReceiptFormData {
  company: CompanySummary;
  /** Active customers receipts can be recorded from. */
  customers: Party[];
  /** Asset ledgers: cash/bank accounts and customer receivable ledgers. */
  ledgers: Ledger[];
  /** Open projects money can be received against. */
  projects?: Project[];
  /** Project pre-selected when opening from a project or client page. */
  presetProjectId?: string | null;
  /** Customer and invoice pre-selected when opening from an invoice page. */
  preset: { customer: Party; openInvoices: OpenInvoice[]; invoiceId: string | null } | null;
}

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');
const toPaise = (text: string) => (text.trim() ? rupeesToPaise(text) : 0);
const rupees = (paise: number) => (paise / 100).toFixed(2);

export function ReceiptFormPage() {
  const {
    company,
    customers,
    ledgers,
    preset,
    projects = [],
    presetProjectId = null,
  } = useLoaderData() as ReceiptFormData;
  const navigate = useNavigate();
  const [customer, setCustomer] = useState<Party | null>(preset?.customer ?? null);
  const [openInvoices, setOpenInvoices] = useState<OpenInvoice[]>(preset?.openInvoices ?? []);
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    const invoice = preset?.openInvoices.find(
      (candidate) => candidate.invoiceId === preset.invoiceId,
    );
    return invoice ? { [invoice.invoiceId]: rupees(invoice.outstandingPaise) } : {};
  });
  const [amount, setAmount] = useState('');
  const [amountEdited, setAmountEdited] = useState(false);
  const [receiptDate, setReceiptDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [mode, setMode] = useState<PaymentMode>('bank_transfer');
  const [reference, setReference] = useState('');
  const [chequeDate, setChequeDate] = useState<Dayjs | null>(null);
  const [bankReference, setBankReference] = useState('');
  const [receivedInto, setReceivedInto] = useState<Ledger | null>(null);
  const [receivableLedger, setReceivableLedger] = useState<Ledger | null>(() => {
    const defaultId = preset?.openInvoices[0]?.receivableLedgerId;
    return defaultId ? (ledgers.find((ledger) => ledger.id === defaultId) ?? null) : null;
  });
  const [narration, setNarration] = useState('');
  const [project, setProject] = useState<Project | null>(
    () => projects.find((candidate) => candidate.id === presetProjectId) ?? null,
  );
  const projectOptions = projects.filter(
    (candidate) => !customer || !candidate.clientId || candidate.clientId === customer.id,
  );
  const [pendingEvidence, setPendingEvidence] = useState<File[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [saving, setSaving] = useState(false);

  const duplicateCheck = useDuplicateChequeCheck({
    companyId: company.id,
    mode,
    ledgerId: receivedInto?.id ?? '',
    chequeNumber: reference,
    direction: 'received',
  });

  async function chooseCustomer(next: Party | null) {
    setCustomer(next);
    setProject((current) =>
      current && next && current.clientId && current.clientId !== next.id ? null : current,
    );
    setAmounts({});
    setOpenInvoices([]);
    if (!next) return;
    setLoadingInvoices(true);
    try {
      const loaded = await listOpenInvoices(company.id, next.id);
      setOpenInvoices(loaded);
      if (loaded[0]?.receivableLedgerId) {
        const matched = ledgers.find((ledger) => ledger.id === loaded[0]!.receivableLedgerId);
        if (matched) setReceivableLedger((current) => current ?? matched);
      }
    } catch {
      setErrors({ form: UNREACHABLE });
    } finally {
      setLoadingInvoices(false);
    }
  }

  const allocations = openInvoices.map((invoice) => ({
    invoiceId: invoice.invoiceId,
    amountPaise: toPaise(amounts[invoice.invoiceId] ?? ''),
  }));
  const allocatedPaise = receiptAllocatedTotal(allocations);
  const displayedAmount = amountEdited ? amount : allocatedPaise > 0 ? rupees(allocatedPaise) : '';
  const effectiveAmountPaise = amountEdited
    ? amount.trim()
      ? rupeesToPaise(amount)
      : Number.NaN
    : allocatedPaise;
  const unallocatedPaise = receiptUnallocated(effectiveAmountPaise, allocatedPaise);
  const needsReceivableLedger = unallocatedPaise > 0 || allocatedPaise === 0;
  const recommendedBank = findBankOrCashLedger(ledgers, mode);
  const recommendedReceivable = findReceivableLedger(ledgers);
  const canApplyRecommendedAccounts = Boolean(
    (recommendedBank && !receivedInto) || (recommendedReceivable && !receivableLedger),
  );

  function applyRecommendedAccounts() {
    if (recommendedBank && !receivedInto) setReceivedInto(recommendedBank);
    if (recommendedReceivable && !receivableLedger) setReceivableLedger(recommendedReceivable);
  }

  function toInput(): ReceiptInput {
    const chequeDateIso =
      mode === 'cheque' && chequeDate
        ? chequeDate.isValid()
          ? chequeDate.format('YYYY-MM-DD')
          : 'invalid'
        : null;
    return {
      partyId: customer?.id ?? '',
      projectId: project?.id ?? null,
      receiptDate: toIso(receiptDate),
      mode,
      reference: reference.trim(),
      bankReference: mode === 'cheque' ? bankReference.trim() : '',
      chequeDate: chequeDateIso,
      receivedIntoLedgerId: receivedInto?.id ?? '',
      receivableLedgerId: receivableLedger?.id ?? null,
      narration: narration.trim(),
      amountPaise: effectiveAmountPaise,
      allocations,
    };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = toInput();
    const fieldErrors = validateReceipt(input, openInvoices);
    for (const file of pendingEvidence) {
      const fileProblems = validateDocumentUpload({
        category: 'receipt',
        fileName: file.name,
        sizeBytes: file.size,
      });
      if (fileProblems.file) {
        fieldErrors.evidence = fileProblems.file;
        break;
      }
    }
    if (Object.keys(fieldErrors).length > 0) {
      setErrors({
        ...fieldErrors,
        form: fieldErrors.allocations ?? fieldErrors.amountPaise ?? 'Check the highlighted fields.',
      });
      return;
    }
    const okToProceed = await duplicateCheck.verifyBeforeSubmit();
    if (!okToProceed) {
      setErrors({
        form: 'Duplicate cheque number detected. Tick the confirmation box or enter a different cheque number.',
      });
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      const receipt = await createReceipt(company.id, input);
      for (const file of pendingEvidence) {
        await uploadReceiptAttachment(company.id, receipt.id, {
          category: 'receipt',
          fileName: file.name,
          contentType: file.type,
          dataBase64: await readBase64(file),
        });
      }
      navigate(`/c/${company.id}/receipts/${receipt.id}`, {
        replace: true,
        state: {
          notice: `Receipt recorded as voucher ${receipt.voucher.number}.`,
          warnings: receipt.warnings,
        },
      });
    } catch (error) {
      setErrors(
        error instanceof ApiError
          ? { ...error.fieldErrors, form: error.message }
          : { form: UNREACHABLE },
      );
      setSaving(false);
    }
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <Stack spacing={3}>
          <Box>
            <Typography variant="overline" color="secondary" component="p">
              {company.legalName}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Typography variant="h4" component="h1">
                New customer receipt
              </Typography>
              <HelpTip label="About money received" title={PLAIN_HELP.receiptPage} />
            </Stack>
          </Box>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack spacing={2.5}>
              <FormStepBadge
                step={1}
                title="Who paid you & where the money went"
                subtitle="Pick the client, receipt date, and the bank or cash account that received the money."
              />
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <Autocomplete
                  options={customers}
                  value={customer}
                  onChange={(_, next) => void chooseCustomer(next)}
                  getOptionLabel={(party) => partyLabel(party)}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 280 } }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Client"
                      required
                      error={Boolean(errors.partyId)}
                      helperText={errors.partyId ?? PLAIN_HELP.client}
                    />
                  )}
                />
                <Autocomplete
                  options={projectOptions}
                  value={project}
                  onChange={(_, next) => {
                    setProject(next);
                    if (next?.clientId && !customer) {
                      const owner = customers.find((party) => party.id === next.clientId);
                      if (owner) void chooseCustomer(owner);
                    }
                  }}
                  getOptionLabel={(option) => `${option.code} · ${option.name}`}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 240 } }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Project"
                      error={Boolean(errors.projectId)}
                      helperText={
                        errors.projectId ?? 'Which project this money is for (shown on its bill).'
                      }
                    />
                  )}
                />
                <DatePicker
                  label="Receipt date"
                  value={receiptDate}
                  onChange={setReceiptDate}
                  format="DD/MM/YYYY"
                  slotProps={{
                    textField: {
                      required: true,
                      error: Boolean(errors.receiptDate),
                      helperText: errors.receiptDate ?? PLAIN_HELP.receiptDate,
                    },
                  }}
                />
                <TextField
                  label="Amount received"
                  required
                  value={displayedAmount}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    setAmountEdited(event.target.value.trim() !== '');
                  }}
                  error={Boolean(errors.amountPaise)}
                  helperText={
                    errors.amountPaise ?? 'Follows invoice allocations unless entered directly'
                  }
                  slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                  sx={{ minWidth: { xs: 0, sm: 210 } }}
                />
              </Stack>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <TextField
                  select
                  label="Payment mode"
                  value={mode}
                  onChange={(event) => {
                    const nextMode = event.target.value as PaymentMode;
                    setMode(nextMode);
                    if (nextMode !== 'cheque') {
                      setChequeDate(null);
                      setBankReference('');
                    }
                  }}
                  error={Boolean(errors.mode)}
                  helperText={errors.mode ?? PLAIN_HELP.paymentMode}
                  sx={{ minWidth: { xs: 0, sm: 190 } }}
                >
                  {PAYMENT_MODES.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField
                  label={paymentReferenceLabel(mode)}
                  required={mode === 'cheque'}
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  error={Boolean(errors.reference)}
                  helperText={errors.reference ?? PLAIN_HELP.reference}
                  sx={{ minWidth: { xs: 0, sm: 210 } }}
                />
                <Box sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 230 } }}>
                  <Autocomplete
                    options={ledgers}
                    value={receivedInto}
                    onChange={(_, next) => setReceivedInto(next)}
                    getOptionLabel={(ledger) => ledger.name}
                    isOptionEqualToValue={(a, b) => a.id === b.id}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Receive into"
                        required
                        error={Boolean(errors.receivedIntoLedgerId)}
                        helperText={
                          errors.receivedIntoLedgerId ?? 'The cash or bank ledger received into'
                        }
                      />
                    )}
                  />
                  {canApplyRecommendedAccounts && (
                    <Box sx={{ mt: 0.75 }}>
                      <Button size="small" variant="outlined" onClick={applyRecommendedAccounts}>
                        Use recommended accounts
                      </Button>
                    </Box>
                  )}
                </Box>
              </Stack>
              {mode === 'cheque' && (
                <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                  <DatePicker
                    label="Cheque date"
                    value={chequeDate}
                    onChange={setChequeDate}
                    format="DD/MM/YYYY"
                    slotProps={{
                      textField: {
                        error: Boolean(errors.chequeDate),
                        helperText: errors.chequeDate ?? 'Optional date on the cheque leaf',
                      },
                    }}
                  />
                  <TextField
                    label="Bank reference"
                    value={bankReference}
                    onChange={(event) => setBankReference(event.target.value)}
                    error={Boolean(errors.bankReference)}
                    helperText={
                      errors.bankReference ?? 'Optional bank / deposit / clearing reference'
                    }
                    sx={{ flexGrow: 1, minWidth: { xs: 0, sm: 220 } }}
                  />
                </Stack>
              )}
              <DuplicateChequeAlert
                checkResult={duplicateCheck.checkResult}
                confirmed={duplicateCheck.confirmed}
                onConfirmChange={duplicateCheck.setConfirmed}
                error={duplicateCheck.duplicateError}
              />
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
                <Autocomplete
                  options={ledgers}
                  value={receivableLedger}
                  onChange={(_, next) => setReceivableLedger(next)}
                  getOptionLabel={(ledger) => ledger.name}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  sx={{ minWidth: { xs: 0, sm: 280 }, flexGrow: 1 }}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Receivable ledger"
                      required={needsReceivableLedger}
                      error={Boolean(errors.receivableLedgerId)}
                      helperText={
                        errors.receivableLedgerId ??
                        'Used automatically if the client paid extra or in advance (kept on account for future invoices).'
                      }
                    />
                  )}
                />
                <TextField
                  label="Narration"
                  value={narration}
                  onChange={(event) => setNarration(event.target.value)}
                  error={Boolean(errors.narration)}
                  helperText={errors.narration ?? 'Leave blank to name the invoices settled.'}
                  sx={{ flexGrow: 2 }}
                />
              </Stack>
            </Stack>
          </Paper>

          <PendingEvidenceSection
            files={pendingEvidence}
            onChange={setPendingEvidence}
            disabled={saving}
            error={errors.evidence}
          />

          <Paper variant="outlined">
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              sx={{
                px: 3,
                pt: 2.5,
                pb: 1.5,
                justifyContent: 'space-between',
                alignItems: { sm: 'center' },
              }}
            >
              <FormStepBadge
                step={2}
                title="Apply to open invoices"
                subtitle="Click Receive in full on the invoices this payment covers, or leave extra money on account."
              />
              {openInvoices.length > 0 && (
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => {
                    setAmount('');
                    setAmountEdited(false);
                    setAmounts(
                      Object.fromEntries(
                        openInvoices.map((invoice) => [
                          invoice.invoiceId,
                          rupees(invoice.outstandingPaise),
                        ]),
                      ),
                    );
                  }}
                >
                  Receive all open invoices in full
                </Button>
              )}
            </Stack>
            <TableContainer>
              <Table aria-label="Invoice allocation" sx={{ minWidth: 680 }}>
                <TableHead>
                  <TableRow>
                    <TableCell>Invoice no.</TableCell>
                    <TableCell>Invoice date</TableCell>
                    <TableCell>Due date</TableCell>
                    <TableCell align="right">Invoice total</TableCell>
                    <TableCell align="right">Outstanding</TableCell>
                    <TableCell align="right" sx={{ width: 220 }}>
                      Receive now (₹)
                    </TableCell>
                    <TableCell aria-label="Actions" />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {openInvoices.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7}>
                        <Typography color="text.secondary">
                          {!customer
                            ? 'Choose a customer to see their unpaid invoices.'
                            : loadingInvoices
                              ? 'Loading invoices…'
                              : 'This customer has no unpaid posted invoices. Any receipt will be kept unallocated on account.'}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  )}
                  {openInvoices.map((invoice, index) => {
                    const error = errors[`allocations.${index}.amountPaise`];
                    return (
                      <TableRow key={invoice.invoiceId}>
                        <TableCell>{invoice.invoiceNumber}</TableCell>
                        <TableCell>{formatIsoDate(invoice.invoiceDate)}</TableCell>
                        <TableCell>{formatIsoDate(invoice.dueDate)}</TableCell>
                        <TableCell align="right">{formatPaise(invoice.totalPaise)}</TableCell>
                        <TableCell align="right">{formatPaise(invoice.outstandingPaise)}</TableCell>
                        <TableCell align="right">
                          <TextField
                            label={`Receive against ${invoice.invoiceNumber}`}
                            size="small"
                            value={amounts[invoice.invoiceId] ?? ''}
                            onChange={(event) =>
                              setAmounts((current) => ({
                                ...current,
                                [invoice.invoiceId]: event.target.value,
                              }))
                            }
                            error={Boolean(error)}
                            helperText={error}
                            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                          />
                        </TableCell>
                        <TableCell>
                          <Button
                            size="small"
                            aria-label={`Receive ${invoice.invoiceNumber} in full`}
                            onClick={() =>
                              setAmounts((current) => ({
                                ...current,
                                [invoice.invoiceId]: rupees(invoice.outstandingPaise),
                              }))
                            }
                          >
                            Receive in full
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={5} align="right">
                      <Typography variant="body2" component="span">
                        Allocated
                      </Typography>
                    </TableCell>
                    <TableCell align="right">
                      <Typography variant="body2" component="span" aria-label="Allocated total">
                        {formatPaise(allocatedPaise)}
                      </Typography>
                    </TableCell>
                    <TableCell />
                  </TableRow>
                  <TableRow>
                    <TableCell colSpan={5} align="right">
                      <Typography variant="body2" component="span">
                        Unallocated
                      </Typography>
                    </TableCell>
                    <TableCell align="right">
                      <Typography variant="body2" component="span" aria-label="Unallocated balance">
                        {formatPaise(unallocatedPaise)}
                      </Typography>
                    </TableCell>
                    <TableCell />
                  </TableRow>
                  <TableRow>
                    <TableCell colSpan={5} align="right">
                      <Typography variant="subtitle1" component="span">
                        Receipt total
                      </Typography>
                    </TableCell>
                    <TableCell align="right">
                      <Typography variant="subtitle1" component="span" aria-label="Receipt total">
                        {formatPaise(
                          Number.isSafeInteger(effectiveAmountPaise) && effectiveAmountPaise > 0
                            ? effectiveAmountPaise
                            : 0,
                        )}
                      </Typography>
                    </TableCell>
                    <TableCell />
                  </TableRow>
                </TableFooter>
              </Table>
            </TableContainer>
          </Paper>

          <PlainMoneySummary
            hint={
              Number.isSafeInteger(effectiveAmountPaise) && effectiveAmountPaise > 0
                ? `${formatPaise(allocatedPaise)} applied to invoices · ${formatPaise(Math.max(0, unallocatedPaise))} kept unallocated on account`
                : undefined
            }
          >
            {Number.isSafeInteger(effectiveAmountPaise) && effectiveAmountPaise > 0
              ? `You received ${formatPaise(effectiveAmountPaise)} from ${customer ? partyLabel(customer) : 'the selected client'} into ${receivedInto ? receivedInto.name : 'your chosen account'}.`
              : 'Pick a client and click Receive in full (or enter Amount received) to see a plain-English summary.'}
          </PlainMoneySummary>

          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
            <Button onClick={() => navigate(`/c/${company.id}/receipts`)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={saving}>
              Record receipt
            </Button>
          </Stack>
        </Stack>
      </Box>
    </Container>
  );
}
