import { useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  findOpenPayable,
  findOpenReceivable,
  formatIsoDate,
  formatPaise,
  maxNettablePaise,
  partyLabel,
  rupeesToPaise,
  todayInIndia,
  validateNetting,
  type CompanySummary,
  type Netting,
  type NettingInput,
  type NettingOpenItems,
  type OpenPayableItem,
  type OpenReceivableItem,
  type Party,
} from '@ledgerworks/domain';
import { ApiError, createNetting, listNettingOpenItems, updateNetting } from '../../api';
import { FormStepBadge } from '../../components/FormStepBadge';
import { PageHelpLine } from '../../components/PageHelpLine';
import { PlainMoneySummary } from '../../components/PlainMoneySummary';

export interface NettingFormData {
  company: CompanySummary;
  parties: Party[];
  presetParty: Party | null;
  initialOpenItems: NettingOpenItems;
  draft: Netting | null;
}

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');
const toPaise = (text: string) => (text.trim() ? rupeesToPaise(text) : Number.NaN);
const rupees = (paise: number) => (paise / 100).toFixed(2);

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <Box>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h6" component="p" aria-label={label}>
        {formatPaise(value)}
      </Typography>
    </Box>
  );
}

export function NettingFormPage() {
  const { company, parties, presetParty, initialOpenItems, draft } =
    useLoaderData() as NettingFormData;
  const navigate = useNavigate();

  const initialParty =
    (draft ? parties.find((party) => party.id === draft.partyId) : presetParty) ?? null;

  const [party, setParty] = useState<Party | null>(initialParty);
  const [openItems, setOpenItems] = useState<NettingOpenItems>(initialOpenItems);
  const [selectedPayable, setSelectedPayable] = useState<OpenPayableItem | null>(() =>
    draft
      ? (findOpenPayable(
          {
            billId: draft.payable.billId,
            payableVoucherId: draft.payable.source === 'voucher' ? draft.payable.voucherId : null,
            payableLedgerId: draft.payable.ledgerId,
          },
          initialOpenItems.payables,
        ) ?? null)
      : null,
  );
  const [selectedReceivable, setSelectedReceivable] = useState<OpenReceivableItem | null>(() =>
    draft
      ? (findOpenReceivable(
          {
            invoiceId: draft.receivable.invoiceId,
            receivableVoucherId:
              draft.receivable.source === 'voucher' ? draft.receivable.voucherId : null,
            receivableLedgerId: draft.receivable.ledgerId,
          },
          initialOpenItems.receivables,
        ) ?? null)
      : null,
  );
  const [nettingDate, setNettingDate] = useState<Dayjs | null>(
    dayjs(draft?.nettingDate ?? todayInIndia()),
  );
  const [amount, setAmount] = useState<string>(draft ? rupees(draft.amountPaise) : '');
  const [amountTouched, setAmountTouched] = useState<boolean>(Boolean(draft));
  const [narration, setNarration] = useState<string>(draft?.narration ?? '');
  const [loadingItems, setLoadingItems] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const listPath = `/c/${company.id}/netting`;
  const backPath = draft ? `${listPath}/${draft.id}` : listPath;

  async function chooseParty(next: Party | null) {
    setParty(next);
    setSelectedPayable(null);
    setSelectedReceivable(null);
    setOpenItems({ payables: [], receivables: [] });
    if (!amountTouched) setAmount('');
    setErrors((current) => ({ ...current, partyId: '', payable: '', receivable: '', form: '' }));
    if (!next) return;
    setLoadingItems(true);
    try {
      const items = await listNettingOpenItems(company.id, next.id);
      setOpenItems(items);
    } catch {
      setErrors({ form: UNREACHABLE });
    } finally {
      setLoadingItems(false);
    }
  }

  function choosePayable(next: OpenPayableItem | null) {
    setSelectedPayable(next);
    setErrors((current) => ({ ...current, payable: '', amountPaise: '', form: '' }));
    if (!amountTouched && next && selectedReceivable) {
      setAmount(rupees(maxNettablePaise(next, selectedReceivable)));
    }
  }

  function chooseReceivable(next: OpenReceivableItem | null) {
    setSelectedReceivable(next);
    setErrors((current) => ({ ...current, receivable: '', amountPaise: '', form: '' }));
    if (!amountTouched && selectedPayable && next) {
      setAmount(rupees(maxNettablePaise(selectedPayable, next)));
    }
  }

  const maxNettable = maxNettablePaise(selectedPayable, selectedReceivable);

  function toInput(): NettingInput {
    return {
      partyId: party?.id ?? '',
      nettingDate: toIso(nettingDate),
      amountPaise: toPaise(amount),
      narration: narration.trim(),
      billId: selectedPayable?.source === 'bill' ? selectedPayable.billId : null,
      payableVoucherId: selectedPayable?.source === 'voucher' ? selectedPayable.voucherId : null,
      payableLedgerId: selectedPayable?.ledgerId ?? null,
      invoiceId: selectedReceivable?.source === 'invoice' ? selectedReceivable.invoiceId : null,
      receivableVoucherId:
        selectedReceivable?.source === 'voucher' ? selectedReceivable.voucherId : null,
      receivableLedgerId: selectedReceivable?.ledgerId ?? null,
    };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = toInput();
    const fieldErrors = validateNetting(input, openItems.payables, openItems.receivables);
    if (Object.keys(fieldErrors).length > 0) {
      setErrors({
        ...fieldErrors,
        form:
          fieldErrors.amountPaise ??
          fieldErrors.payable ??
          fieldErrors.receivable ??
          'Check the highlighted fields.',
      });
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      const saved = draft
        ? await updateNetting(company.id, draft.id, input)
        : await createNetting(company.id, input);
      navigate(`${listPath}/${saved.id}`, {
        replace: true,
        state: {
          notice: draft
            ? 'Netting draft updated.'
            : `Netting draft ${saved.nettingNumber} created. Submit it for approval before posting.`,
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
    <Container component="main" maxWidth="md" sx={{ py: 4 }}>
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <Stack spacing={3}>
          <Box>
            <Button startIcon={<ArrowBackIcon />} onClick={() => navigate(backPath)} sx={{ mb: 1 }}>
              {draft ? `Back to ${draft.nettingNumber}` : 'All nettings'}
            </Button>
            <Typography variant="overline" color="secondary" component="p">
              {company.legalName}
            </Typography>
            <Typography variant="h4" component="h1">
              {draft ? `Edit netting ${draft.nettingNumber}` : 'New payable/receivable netting'}
            </Typography>
            <PageHelpLine />
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              Links an open payable and an open receivable for the same party. Requires approval
              before posting.
            </Typography>
          </Box>

          {errors.form && <Alert severity="error">{errors.form}</Alert>}

          <Paper
            variant="outlined"
            role="region"
            aria-label="What is netting?"
            sx={{ p: 2, borderRadius: 1.5 }}
          >
            <Typography variant="body2">
              <strong>What is netting?</strong> If the same contact is both your supplier and your
              client, cancel out what you owe them against what they owe you — no cash or bank
              money changes hands.
            </Typography>
          </Paper>

          <Paper variant="outlined" sx={{ p: 3 }}>
            <Box sx={{ mb: 2.5 }}>
              <FormStepBadge
                step={1}
                title="Choose the contact & open documents"
                subtitle="Pick one open payable and one open receivable for the same contact."
              />
            </Box>
            <Grid container spacing={2.5}>
              <Grid size={{ xs: 12, sm: 8 }}>
                <Autocomplete
                  options={parties}
                  value={party}
                  getOptionLabel={(option) => partyLabel(option)}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  onChange={(_event, next) => void chooseParty(next)}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      required
                      label="Party"
                      error={Boolean(errors.partyId)}
                      helperText={errors.partyId}
                    />
                  )}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <DatePicker
                  label="Netting date"
                  format="DD/MM/YYYY"
                  value={nettingDate}
                  onChange={(value) => {
                    setNettingDate(value);
                    setErrors((current) => ({ ...current, nettingDate: '' }));
                  }}
                  slotProps={{
                    textField: {
                      fullWidth: true,
                      required: true,
                      error: Boolean(errors.nettingDate),
                      helperText: errors.nettingDate || ' ',
                    },
                  }}
                />
              </Grid>

              <Grid size={12}>
                <Autocomplete
                  options={openItems.payables}
                  value={selectedPayable}
                  loading={loadingItems}
                  disabled={!party || loadingItems}
                  getOptionLabel={(option) =>
                    `${option.label} — ${option.ledgerName} (${formatPaise(option.outstandingPaise)} open, ${formatIsoDate(option.documentDate)})`
                  }
                  isOptionEqualToValue={(a, b) => a.key === b.key}
                  onChange={(_event, next) => choosePayable(next)}
                  noOptionsText="No open payables for this party."
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      required
                      label="Payable to settle"
                      error={Boolean(errors.payable)}
                      helperText={
                        errors.payable ||
                        (party && !loadingItems && openItems.payables.length === 0
                          ? 'This party has no open posted bills or payable vouchers.'
                          : 'Choose the posted supplier bill or payable voucher to reduce.')
                      }
                    />
                  )}
                />
              </Grid>

              <Grid size={12}>
                <Autocomplete
                  options={openItems.receivables}
                  value={selectedReceivable}
                  loading={loadingItems}
                  disabled={!party || loadingItems}
                  getOptionLabel={(option) =>
                    `${option.label} — ${option.ledgerName} (${formatPaise(option.outstandingPaise)} open, ${formatIsoDate(option.documentDate)})`
                  }
                  isOptionEqualToValue={(a, b) => a.key === b.key}
                  onChange={(_event, next) => chooseReceivable(next)}
                  noOptionsText="No open receivables for this party."
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      required
                      label="Receivable to settle"
                      error={Boolean(errors.receivable)}
                      helperText={
                        errors.receivable ||
                        (party && !loadingItems && openItems.receivables.length === 0
                          ? 'This party has no open posted invoices or receivable vouchers.'
                          : 'Choose the posted client invoice or receivable voucher to reduce.')
                      }
                    />
                  )}
                />
              </Grid>

              {(selectedPayable || selectedReceivable) && (
                <Grid size={12}>
                  <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={4}
                    sx={{
                      p: 2,
                      bgcolor: 'action.hover',
                      borderRadius: 1,
                      alignItems: { sm: 'center' },
                    }}
                  >
                    {selectedPayable && (
                      <Figure label="Open payable" value={selectedPayable.outstandingPaise} />
                    )}
                    {selectedReceivable && (
                      <Figure label="Open receivable" value={selectedReceivable.outstandingPaise} />
                    )}
                    {selectedPayable && selectedReceivable && (
                      <Figure label="Maximum nettable" value={maxNettable} />
                    )}
                  </Stack>
                </Grid>
              )}

              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  fullWidth
                  required
                  label="Amount (₹)"
                  value={amount}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    setAmountTouched(true);
                    setErrors((current) => ({ ...current, amountPaise: '' }));
                  }}
                  error={Boolean(errors.amountPaise)}
                  helperText={
                    errors.amountPaise ||
                    (maxNettable > 0
                      ? `Up to ${formatPaise(maxNettable)} can be netted between these documents.`
                      : 'Amount to settle against both documents.')
                  }
                  slotProps={{
                    htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                  }}
                />
              </Grid>

              <Grid size={12}>
                <TextField
                  fullWidth
                  multiline
                  minRows={2}
                  label="Narration"
                  value={narration}
                  onChange={(event) => {
                    setNarration(event.target.value);
                    setErrors((current) => ({ ...current, narration: '' }));
                  }}
                  error={Boolean(errors.narration)}
                  helperText={errors.narration}
                />
              </Grid>
            </Grid>
          </Paper>

          <PlainMoneySummary>
            {(() => {
              const parsedAmount = toPaise(amount);
              if (
                party &&
                selectedPayable &&
                selectedReceivable &&
                Number.isSafeInteger(parsedAmount) &&
                parsedAmount > 0
              ) {
                return `This cancels ${formatPaise(parsedAmount)} between ${selectedPayable.label} and ${selectedReceivable.label} for ${partyLabel(party)} — no bank or cash transfer happens.`;
              }
              return 'Choose a contact, one payable bill, and one receivable invoice above to see a plain-English summary.';
            })()}
          </PlainMoneySummary>

          <Stack direction="row" spacing={1.5}>
            <Button type="submit" variant="contained" disabled={saving}>
              {draft ? 'Save changes' : 'Save draft'}
            </Button>
            <Button onClick={() => navigate(backPath)} disabled={saving}>
              Cancel
            </Button>
          </Stack>
        </Stack>
      </Box>
    </Container>
  );
}
