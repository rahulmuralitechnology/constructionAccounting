import { useEffect, useMemo, useState, type FormEvent } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  INTERCOMPANY_TYPES,
  buildIntercompanyPostingPair,
  describeIntercompanyPostingSide,
  formatPaise,
  rupeesToPaise,
  todayInIndia,
  validateIntercompanyInput,
  type CompanySummary,
  type IntercompanyInput,
  type IntercompanyTransaction,
  type IntercompanyType,
  type Ledger,
} from '@ledgerworks/domain';
import {
  ApiError,
  createIntercompanyTransaction,
  listLedgers,
  updateIntercompanyTransaction,
} from '../../api';
import {
  NO_CASH_BANK_LEDGER_TEXT,
  filterCashAndBankLedgers,
  filterIntercompanyReceivableLedgers,
  isCashOrBankLedger,
} from '../../components/defaultLedgers';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const toIso = (date: Dayjs | null) => (date?.isValid() ? date.format('YYYY-MM-DD') : '');
const paiseToRupeeInput = (paise: number) => (paise / 100).toFixed(2);

export function InterCompanyDialog({
  companies,
  draft,
  onClose,
  onSaved,
}: {
  companies: CompanySummary[];
  draft: IntercompanyTransaction | null;
  onClose: () => void;
  onSaved: (saved: IntercompanyTransaction) => void;
}) {
  const [txnType, setTxnType] = useState<IntercompanyType>(draft?.txnType ?? 'shared_expense');
  const [txnDate, setTxnDate] = useState<Dayjs | null>(() =>
    dayjs(draft?.txnDate ?? todayInIndia()),
  );
  const [sourceCompanyId, setSourceCompanyId] = useState<string>(
    () => draft?.sourceCompany.id ?? companies[0]?.id ?? '',
  );
  const [targetCompanyId, setTargetCompanyId] = useState<string>(
    () =>
      draft?.targetCompany.id ??
      companies.find((company) => company.id !== (draft?.sourceCompany.id ?? companies[0]?.id))
        ?.id ??
      '',
  );

  const [totalRupees, setTotalRupees] = useState(() =>
    draft ? paiseToRupeeInput(draft.totalAmountPaise) : '',
  );
  const [allocatedRupees, setAllocatedRupees] = useState(() =>
    draft ? paiseToRupeeInput(draft.allocatedAmountPaise) : '',
  );

  const [sourceLedgers, setSourceLedgers] = useState<Ledger[]>([]);
  const [targetLedgers, setTargetLedgers] = useState<Ledger[]>([]);
  const [loadingSourceLedgers, setLoadingSourceLedgers] = useState(false);
  const [loadingTargetLedgers, setLoadingTargetLedgers] = useState(false);

  const [sourcePrimaryLedgerId, setSourcePrimaryLedgerId] = useState(
    () => draft?.sourcePrimaryLedger.id ?? '',
  );
  const [sourceSettlementLedgerId, setSourceSettlementLedgerId] = useState(
    () => draft?.sourceSettlementLedger?.id ?? '',
  );
  const [sourceIntercompanyLedgerId, setSourceIntercompanyLedgerId] = useState(
    () => draft?.sourceIntercompanyLedger.id ?? '',
  );
  const [targetPrimaryLedgerId, setTargetPrimaryLedgerId] = useState(
    () => draft?.targetPrimaryLedger.id ?? '',
  );
  const [targetIntercompanyLedgerId, setTargetIntercompanyLedgerId] = useState(
    () => draft?.targetIntercompanyLedger.id ?? '',
  );
  const [narration, setNarration] = useState(() => draft?.narration ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!sourceCompanyId) {
      setSourceLedgers([]);
      return;
    }
    let active = true;
    setLoadingSourceLedgers(true);
    void listLedgers(sourceCompanyId)
      .then((rows) => {
        if (!active) return;
        setSourceLedgers(rows);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setSourceLedgers([]);
        setErrors((current) => ({
          ...current,
          form: error instanceof ApiError ? error.message : UNREACHABLE,
        }));
      })
      .finally(() => {
        if (active) setLoadingSourceLedgers(false);
      });
    return () => {
      active = false;
    };
  }, [sourceCompanyId]);

  useEffect(() => {
    if (!targetCompanyId) {
      setTargetLedgers([]);
      return;
    }
    let active = true;
    setLoadingTargetLedgers(true);
    void listLedgers(targetCompanyId)
      .then((rows) => {
        if (!active) return;
        setTargetLedgers(rows);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setTargetLedgers([]);
        setErrors((current) => ({
          ...current,
          form: error instanceof ApiError ? error.message : UNREACHABLE,
        }));
      })
      .finally(() => {
        if (active) setLoadingTargetLedgers(false);
      });
    return () => {
      active = false;
    };
  }, [targetCompanyId]);

  const targetCompanyOptions = useMemo(
    () => companies.filter((company) => company.id !== sourceCompanyId),
    [companies, sourceCompanyId],
  );

  const sourceCompany = useMemo(
    () => companies.find((company) => company.id === sourceCompanyId) ?? null,
    [companies, sourceCompanyId],
  );
  const targetCompany = useMemo(
    () => companies.find((company) => company.id === targetCompanyId) ?? null,
    [companies, targetCompanyId],
  );

  const sourceAssetLedgers = useMemo(
    () => filterIntercompanyReceivableLedgers(sourceLedgers),
    [sourceLedgers],
  );
  const sourceSettlementOptions = useMemo(
    () =>
      txnType === 'shared_expense'
        ? sourceLedgers.filter(
            (ledger) => isCashOrBankLedger(ledger) || ledger.nature === 'liability',
          )
        : filterCashAndBankLedgers(sourceLedgers),
    [txnType, sourceLedgers],
  );
  const sourcePrimaryOptions = useMemo(
    () =>
      txnType === 'charge'
        ? sourceLedgers.filter(
            (ledger) => ledger.nature === 'income' || ledger.nature === 'expense',
          )
        : sourceLedgers.filter(
            (ledger) => ledger.nature === 'expense' || ledger.nature === 'asset',
          ),
    [txnType, sourceLedgers],
  );
  const targetPrimaryOptions = useMemo(
    () =>
      txnType === 'loan' || txnType === 'transfer'
        ? filterCashAndBankLedgers(targetLedgers)
        : targetLedgers.filter(
            (ledger) => ledger.nature === 'expense' || ledger.nature === 'asset',
          ),
    [txnType, targetLedgers],
  );
  const targetLiabilityLedgers = useMemo(
    () => targetLedgers.filter((ledger) => ledger.nature === 'liability'),
    [targetLedgers],
  );

  const totalPaise = totalRupees.trim() ? rupeesToPaise(totalRupees) : 0;
  const allocatedPaise =
    txnType === 'shared_expense'
      ? allocatedRupees.trim()
        ? rupeesToPaise(allocatedRupees)
        : 0
      : totalPaise;

  const needsSourcePrimaryForShared =
    txnType === 'shared_expense' &&
    Number.isSafeInteger(totalPaise) &&
    Number.isSafeInteger(allocatedPaise) &&
    totalPaise > allocatedPaise;

  const previewText = useMemo(() => {
    if (
      !sourceCompany ||
      !targetCompany ||
      !Number.isSafeInteger(totalPaise) ||
      !Number.isSafeInteger(allocatedPaise) ||
      totalPaise <= 0 ||
      allocatedPaise <= 0 ||
      allocatedPaise > totalPaise ||
      !sourceIntercompanyLedgerId ||
      !targetPrimaryLedgerId ||
      !targetIntercompanyLedgerId
    ) {
      return null;
    }
    if (txnType === 'charge' && !sourcePrimaryLedgerId) return null;
    if (txnType !== 'charge' && !sourceSettlementLedgerId) return null;
    if (txnType === 'shared_expense' && totalPaise > allocatedPaise && !sourcePrimaryLedgerId) {
      return null;
    }

    try {
      const pair = buildIntercompanyPostingPair({
        documentNumber: draft?.documentNumber ?? 'IC-NEW',
        txnDate: toIso(txnDate) || todayInIndia(),
        txnType,
        totalAmountPaise: totalPaise,
        allocatedAmountPaise: allocatedPaise,
        sourceCompanyCode: sourceCompany.code,
        sourceCompanyName: sourceCompany.legalName,
        targetCompanyCode: targetCompany.code,
        targetCompanyName: targetCompany.legalName,
        sourcePrimaryLedgerId: sourcePrimaryLedgerId || sourceSettlementLedgerId,
        sourceSettlementLedgerId: txnType === 'charge' ? null : sourceSettlementLedgerId,
        sourceIntercompanyLedgerId,
        targetPrimaryLedgerId,
        targetIntercompanyLedgerId,
        narration,
      });
      const sourceNames = new Map(sourceLedgers.map((l) => [l.id, l.name]));
      const targetNames = new Map(targetLedgers.map((l) => [l.id, l.name]));
      return `Company A (${sourceCompany.code}): ${describeIntercompanyPostingSide(
        pair.sourceLines,
        sourceNames,
      )} | Company B (${targetCompany.code}): ${describeIntercompanyPostingSide(
        pair.targetLines,
        targetNames,
      )}`;
    } catch {
      return null;
    }
  }, [
    sourceCompany,
    targetCompany,
    totalPaise,
    allocatedPaise,
    sourceIntercompanyLedgerId,
    targetPrimaryLedgerId,
    targetIntercompanyLedgerId,
    txnType,
    sourcePrimaryLedgerId,
    sourceSettlementLedgerId,
    draft?.documentNumber,
    txnDate,
    narration,
    sourceLedgers,
    targetLedgers,
  ]);

  function handleSourceCompanyChange(nextId: string) {
    setSourceCompanyId(nextId);
    setSourcePrimaryLedgerId('');
    setSourceSettlementLedgerId('');
    setSourceIntercompanyLedgerId('');
    if (targetCompanyId === nextId) {
      const fallback = companies.find((company) => company.id !== nextId)?.id ?? '';
      setTargetCompanyId(fallback);
      setTargetPrimaryLedgerId('');
      setTargetIntercompanyLedgerId('');
    }
    setErrors((current) => ({ ...current, sourceCompanyId: '', form: '' }));
  }

  function handleTargetCompanyChange(nextId: string) {
    setTargetCompanyId(nextId);
    setTargetPrimaryLedgerId('');
    setTargetIntercompanyLedgerId('');
    setErrors((current) => ({ ...current, targetCompanyId: '', form: '' }));
  }

  function handleTxnTypeChange(nextType: IntercompanyType) {
    setTxnType(nextType);
    setSourcePrimaryLedgerId('');
    setSourceSettlementLedgerId('');
    setTargetPrimaryLedgerId('');
    if (nextType !== 'shared_expense') {
      setAllocatedRupees(totalRupees);
    }
    setErrors({});
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedTotal = totalRupees.trim() ? rupeesToPaise(totalRupees) : 0;
    const parsedAllocated =
      txnType === 'shared_expense'
        ? allocatedRupees.trim()
          ? rupeesToPaise(allocatedRupees)
          : 0
        : parsedTotal;

    const input: IntercompanyInput = {
      txnDate: toIso(txnDate),
      txnType,
      sourceCompanyId,
      targetCompanyId,
      totalAmountPaise: Number.isSafeInteger(parsedTotal) ? parsedTotal : -1,
      allocatedAmountPaise: Number.isSafeInteger(parsedAllocated) ? parsedAllocated : -1,
      sourcePrimaryLedgerId:
        txnType === 'charge' || needsSourcePrimaryForShared ? sourcePrimaryLedgerId || null : null,
      sourceSettlementLedgerId: txnType === 'charge' ? null : sourceSettlementLedgerId || null,
      sourceIntercompanyLedgerId,
      targetPrimaryLedgerId,
      targetIntercompanyLedgerId,
      narration,
    };

    const fieldErrors = validateIntercompanyInput(input);
    if (!Number.isSafeInteger(parsedTotal)) {
      fieldErrors.totalAmountPaise = 'Enter a valid amount in rupees.';
    }
    if (txnType === 'shared_expense' && !Number.isSafeInteger(parsedAllocated)) {
      fieldErrors.allocatedAmountPaise = 'Enter a valid allocated amount in rupees.';
    }
    if (Object.keys(fieldErrors).length > 0) {
      setErrors({ ...fieldErrors, form: 'Check the highlighted fields.' });
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      const saved = draft
        ? await updateIntercompanyTransaction(draft.id, input)
        : await createIntercompanyTransaction(input);
      onSaved(saved);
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
    <Dialog
      open
      onClose={saving ? undefined : onClose}
      fullWidth
      maxWidth="md"
      aria-labelledby="intercompany-form-title"
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle id="intercompany-form-title">
          {draft ? `Edit ${draft.documentNumber}` : 'New inter-company transaction'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <DialogContentText>
              Record a shared expense, loan, fund transfer, or cross-charge between two group
              companies. Save as a draft, then post linked vouchers into both books directly.
            </DialogContentText>

            {errors.form && <Alert severity="error">{errors.form}</Alert>}

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                select
                label="Transaction type"
                value={txnType}
                onChange={(event) => handleTxnTypeChange(event.target.value as IntercompanyType)}
                required
                sx={{ flex: 1 }}
                error={Boolean(errors.txnType)}
                helperText={errors.txnType}
              >
                {INTERCOMPANY_TYPES.map((option) => (
                  <MenuItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuItem>
                ))}
              </TextField>

              <DatePicker
                label="Transaction date"
                value={txnDate}
                onChange={(next) => {
                  setTxnDate(next);
                  setErrors((current) => ({ ...current, txnDate: '', form: '' }));
                }}
                format="DD/MM/YYYY"
                slotProps={{
                  textField: {
                    required: true,
                    error: Boolean(errors.txnDate),
                    helperText: errors.txnDate,
                    sx: { flex: 1 },
                  },
                }}
              />
            </Stack>

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                select
                label="Company A (Source)"
                value={sourceCompanyId}
                onChange={(event) => handleSourceCompanyChange(event.target.value)}
                required
                sx={{ flex: 1 }}
                error={Boolean(errors.sourceCompanyId)}
                helperText={errors.sourceCompanyId || 'Paying or charging company'}
              >
                {companies.map((company) => (
                  <MenuItem key={company.id} value={company.id}>
                    {`${company.code} · ${company.legalName}`}
                  </MenuItem>
                ))}
              </TextField>

              <TextField
                select
                label="Company B (Target)"
                value={targetCompanyId}
                onChange={(event) => handleTargetCompanyChange(event.target.value)}
                required
                sx={{ flex: 1 }}
                error={Boolean(errors.targetCompanyId)}
                helperText={errors.targetCompanyId || 'Receiving or billed company'}
              >
                {targetCompanyOptions.map((company) => (
                  <MenuItem key={company.id} value={company.id}>
                    {`${company.code} · ${company.legalName}`}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label={txnType === 'shared_expense' ? 'Total amount (INR)' : 'Amount (INR)'}
                value={totalRupees}
                onChange={(event) => {
                  setTotalRupees(event.target.value);
                  setErrors((current) => ({ ...current, totalAmountPaise: '', form: '' }));
                }}
                required
                placeholder="0.00"
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                error={Boolean(errors.totalAmountPaise)}
                helperText={errors.totalAmountPaise}
                sx={{ flex: 1 }}
              />

              {txnType === 'shared_expense' && (
                <TextField
                  label="Allocated to Company B (INR)"
                  value={allocatedRupees}
                  onChange={(event) => {
                    setAllocatedRupees(event.target.value);
                    setErrors((current) => ({ ...current, allocatedAmountPaise: '', form: '' }));
                  }}
                  required
                  placeholder="0.00"
                  slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                  error={Boolean(errors.allocatedAmountPaise)}
                  helperText={
                    errors.allocatedAmountPaise ||
                    (Number.isSafeInteger(totalPaise) &&
                    Number.isSafeInteger(allocatedPaise) &&
                    totalPaise > allocatedPaise &&
                    allocatedPaise > 0
                      ? `Company A own share: ${formatPaise(totalPaise - allocatedPaise)}`
                      : 'Portion charged to Company B')
                  }
                  sx={{ flex: 1 }}
                />
              )}
            </Stack>

            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack spacing={2}>
                <Typography variant="subtitle2">
                  Company A entries {sourceCompany ? `(${sourceCompany.legalName})` : ''}
                </Typography>

                {txnType !== 'charge' && (
                  <TextField
                    select
                    label={
                      txnType === 'shared_expense'
                        ? 'Paid from / Payable ledger (Company A)'
                        : 'Paid from bank / cash ledger (Company A)'
                    }
                    value={sourceSettlementLedgerId}
                    onChange={(event) => {
                      setSourceSettlementLedgerId(event.target.value);
                      setErrors((current) => ({
                        ...current,
                        sourceSettlementLedgerId: '',
                        form: '',
                      }));
                    }}
                    required
                    fullWidth
                    disabled={loadingSourceLedgers}
                    error={Boolean(errors.sourceSettlementLedgerId)}
                    helperText={
                      errors.sourceSettlementLedgerId ||
                      (loadingSourceLedgers
                        ? 'Loading Company A ledgers...'
                        : txnType !== 'shared_expense' && sourceSettlementOptions.length === 0
                          ? `${NO_CASH_BANK_LEDGER_TEXT}.`
                          : 'Credited with the outgoing or payable amount')
                    }
                  >
                    {sourceSettlementOptions.map((ledger) => (
                      <MenuItem key={ledger.id} value={ledger.id}>
                        {ledger.name}
                      </MenuItem>
                    ))}
                  </TextField>
                )}

                {(txnType === 'charge' || needsSourcePrimaryForShared) && (
                  <TextField
                    select
                    label={
                      txnType === 'charge'
                        ? 'Income / Recovery ledger (Company A)'
                        : 'Company A own expense / asset ledger'
                    }
                    value={sourcePrimaryLedgerId}
                    onChange={(event) => {
                      setSourcePrimaryLedgerId(event.target.value);
                      setErrors((current) => ({
                        ...current,
                        sourcePrimaryLedgerId: '',
                        form: '',
                      }));
                    }}
                    required
                    fullWidth
                    disabled={loadingSourceLedgers}
                    error={Boolean(errors.sourcePrimaryLedgerId)}
                    helperText={
                      errors.sourcePrimaryLedgerId ||
                      (txnType === 'charge'
                        ? 'Credited in Company A for the cross-charge'
                        : 'Debited for Company A’s own portion of the shared bill')
                    }
                  >
                    {sourcePrimaryOptions.map((ledger) => (
                      <MenuItem key={ledger.id} value={ledger.id}>
                        {ledger.name}
                      </MenuItem>
                    ))}
                  </TextField>
                )}

                <TextField
                  select
                  label="Due from Company B ledger (Company A)"
                  value={sourceIntercompanyLedgerId}
                  onChange={(event) => {
                    setSourceIntercompanyLedgerId(event.target.value);
                    setErrors((current) => ({
                      ...current,
                      sourceIntercompanyLedgerId: '',
                      form: '',
                    }));
                  }}
                  required
                  fullWidth
                  disabled={loadingSourceLedgers}
                  error={Boolean(errors.sourceIntercompanyLedgerId)}
                  helperText={
                    errors.sourceIntercompanyLedgerId ||
                    (sourceAssetLedgers.length === 0 && !loadingSourceLedgers
                      ? 'Create an Asset ledger (e.g. Due from Company B) in Company A first.'
                      : 'Asset ledger debited with Company B’s share')
                  }
                >
                  {sourceAssetLedgers.map((ledger) => (
                    <MenuItem key={ledger.id} value={ledger.id}>
                      {ledger.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Stack>
            </Paper>

            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack spacing={2}>
                <Typography variant="subtitle2">
                  Company B entries {targetCompany ? `(${targetCompany.legalName})` : ''}
                </Typography>

                <TextField
                  select
                  label={
                    txnType === 'loan' || txnType === 'transfer'
                      ? 'Received into bank / cash ledger (Company B)'
                      : 'Expense / Asset ledger (Company B)'
                  }
                  value={targetPrimaryLedgerId}
                  onChange={(event) => {
                    setTargetPrimaryLedgerId(event.target.value);
                    setErrors((current) => ({
                      ...current,
                      targetPrimaryLedgerId: '',
                      form: '',
                    }));
                  }}
                  required
                  fullWidth
                  disabled={loadingTargetLedgers}
                  error={Boolean(errors.targetPrimaryLedgerId)}
                  helperText={
                    errors.targetPrimaryLedgerId ||
                    (loadingTargetLedgers
                      ? 'Loading Company B ledgers...'
                      : (txnType === 'loan' || txnType === 'transfer') &&
                          targetPrimaryOptions.length === 0
                        ? `${NO_CASH_BANK_LEDGER_TEXT}.`
                        : 'Debited in Company B with the allocated amount')
                  }
                >
                  {targetPrimaryOptions.map((ledger) => (
                    <MenuItem key={ledger.id} value={ledger.id}>
                      {ledger.name}
                    </MenuItem>
                  ))}
                </TextField>

                <TextField
                  select
                  label="Due to Company A ledger (Company B)"
                  value={targetIntercompanyLedgerId}
                  onChange={(event) => {
                    setTargetIntercompanyLedgerId(event.target.value);
                    setErrors((current) => ({
                      ...current,
                      targetIntercompanyLedgerId: '',
                      form: '',
                    }));
                  }}
                  required
                  fullWidth
                  disabled={loadingTargetLedgers}
                  error={Boolean(errors.targetIntercompanyLedgerId)}
                  helperText={
                    errors.targetIntercompanyLedgerId ||
                    (targetLiabilityLedgers.length === 0 && !loadingTargetLedgers
                      ? 'Create a Liability ledger (e.g. Due to Company A) in Company B first.'
                      : 'Liability ledger credited for the amount payable to Company A')
                  }
                >
                  {targetLiabilityLedgers.map((ledger) => (
                    <MenuItem key={ledger.id} value={ledger.id}>
                      {ledger.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Stack>
            </Paper>

            <TextField
              label="Narration"
              value={narration}
              onChange={(event) => {
                setNarration(event.target.value);
                setErrors((current) => ({ ...current, narration: '', form: '' }));
              }}
              fullWidth
              multiline
              minRows={2}
              error={Boolean(errors.narration)}
              helperText={errors.narration || 'Optional description shared across both vouchers'}
            />

            {previewText && (
              <Alert severity="info" aria-label="Posting preview">
                <Typography variant="subtitle2" component="p">
                  Dual-company posting preview
                </Typography>
                <Typography variant="body2">{previewText}</Typography>
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {draft ? 'Save changes' : 'Save draft'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
