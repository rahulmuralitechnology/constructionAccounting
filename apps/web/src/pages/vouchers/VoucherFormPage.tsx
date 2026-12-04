import { Fragment, useEffect, useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  can,
  canRolePostOffline,
  checkOfflineVoucherRolePermission,
  describeDimensions,
  DIMENSION_KINDS,
  DIMENSIONS,
  formatPaise,
  missingDimensions,
  partyLabel,
  projectOptionLabel,
  resolveOfflineApprovalLimit,
  rupeesToPaise,
  todayInIndia,
  validateVoucher,
  VOUCHER_TYPES,
  voucherTotals,
  type ApprovalWorkflow,
  type CompanySummary,
  type DimensionKey,
  type DimensionKind,
  type DimensionValue,
  type Ledger,
  type LedgerGroup,
  type LineDimensions,
  type Party,
  type Project,
  type Voucher,
  type VoucherInput,
  type VoucherType,
} from '@ledgerworks/domain';
import { ApiError, createVoucher, postVoucher, updateVoucher } from '../../api';
import { HelpTip } from '../../components/HelpTip';
import { PLAIN_HELP } from '../../help/plainHelp';
import { PlainMoneySummary } from '../../components/PlainMoneySummary';
import { QuickAddContactDialog } from '../../components/QuickAddDialogs';
import { StickyActionBar } from '../../components/StickyActionBar';
import { shouldShowSiteSelector, sitesForProject } from '../../components/smartClassification';
import { isTrackingTagEnabled } from '../../components/trackingTags';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { VoucherTotals } from './VoucherTotals';
import { primeSavedVoucherNavigation } from './voucherHandoff';

export interface VoucherFormData {
  company: CompanySummary;
  ledgers: Ledger[];
  ledgerGroups: LedgerGroup[];
  approvalWorkflows: ApprovalWorkflow[];
  offline: boolean;
  projects: Project[];
  dimensionValues: DimensionValue[];
  parties: Party[];
  /** The draft being edited. */
  draft: Voucher | null;
  /** A reversed voucher to start a corrected copy from. */
  copyOf: Voucher | null;
}

interface LineDraft {
  key: number;
  ledger: Ledger | null;
  debit: string;
  credit: string;
  dimensions: LineDimensions;
  partyId: string;
}

let nextKey = 0;
const emptyLine = (): LineDraft => ({
  key: nextKey++,
  ledger: null,
  debit: '',
  credit: '',
  dimensions: {},
  partyId: '',
});

interface DimensionOption {
  id: string;
  label: string;
}

const rupees = (amount: number) => (amount ? (amount / 100).toFixed(2) : '');

function linesFrom(source: Voucher | null, ledgers: Ledger[]): LineDraft[] {
  if (!source) return [emptyLine(), emptyLine()];
  return source.lines.map((line) => ({
    key: nextKey++,
    ledger: ledgers.find((ledger) => ledger.id === line.ledgerId) ?? null,
    debit: rupees(line.debitPaise),
    credit: rupees(line.creditPaise),
    dimensions: { ...line.dimensions },
    partyId: line.partyId ?? '',
  }));
}

type GuidedKind = 'payment' | 'receipt' | 'transfer';

function resolveGuidedKind(voucherType: VoucherType, isTransfer: boolean): GuidedKind | null {
  if (isTransfer && voucherType === 'journal') return 'transfer';
  if (voucherType === 'payment' || voucherType === 'receipt') return voucherType;
  return null;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function VoucherFormPage() {
  const {
    company,
    ledgers,
    ledgerGroups,
    approvalWorkflows,
    offline,
    projects,
    dimensionValues,
    parties: initialParties,
    draft,
    copyOf,
  } = useLoaderData() as VoucherFormData;

  const [partyList, setPartyList] = useState<Party[]>(initialParties);
  useEffect(() => setPartyList(initialParties), [initialParties]);

  const sites = dimensionValues.filter((v) => v.kind === 'site' && v.active);

  const options: Record<DimensionKey, DimensionOption[]> = {
    project: projects.map((project) => ({
      id: project.id,
      label: projectOptionLabel(project),
    })),
    ...(Object.fromEntries(
      DIMENSION_KINDS.map((kind) => [
        kind.value,
        dimensionValues
          .filter((value) => value.kind === kind.value && value.active)
          .map((value) => ({ id: value.id, label: `${value.code} · ${value.name}` })),
      ]),
    ) as Record<DimensionKind, DimensionOption[]>),
  };
  const source = draft ?? copyOf;
  const usedParties = new Set(source?.lines.map((line) => line.partyId) ?? []);
  const partyOptions: DimensionOption[] = partyList
    .filter((party) => party.active || usedParties.has(party.id))
    .map((party) => ({
      id: party.id,
      label: party.active ? partyLabel(party) : `${partyLabel(party)} (inactive)`,
    }));

  const navigate = useNavigate();
  const { isOfflinePostingBlocked, isOfflineReadOnly } = useOfflineRestrictions();
  const [type, setType] = useState<VoucherType>(source?.type ?? 'journal');
  const [guidedTransfer, setGuidedTransfer] = useState(false);
  const [date, setDate] = useState<Dayjs | null>(dayjs(draft?.voucherDate ?? todayInIndia()));
  const [narration, setNarration] = useState(source?.narration ?? '');
  const [lines, setLines] = useState<LineDraft[]>(() => linesFrom(source, ledgers));
  const [manualDebitCredit, setManualDebitCredit] = useState(() =>
    Boolean(source && source.lines.length > 2),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [quickAddContactOpen, setQuickAddContactOpen] = useState(false);

  const amounts = lines.map((line) => ({
    debitPaise: rupeesToPaise(line.debit),
    creditPaise: rupeesToPaise(line.credit),
  }));
  const counted = amounts.map((amount) => ({
    debitPaise: amount.debitPaise || 0,
    creditPaise: amount.creditPaise || 0,
  }));
  const totals = voucherTotals(counted);
  const canPost = offline
    ? canRolePostOffline(company.role)
    : company.role === null && can(company.role, 'accounting', 'post');
  const ledgersById = new Map(ledgers.map((ledger) => [ledger.id, ledger]));
  const offlineRoleBlocker = offline
    ? checkOfflineVoucherRolePermission(
        company.role,
        type,
        lines.map((line, index) => ({
          ledgerId: line.ledger?.id ?? '',
          debitPaise: counted[index]!.debitPaise,
          creditPaise: counted[index]!.creditPaise,
        })),
        ledgersById,
        ledgerGroups,
      )
    : null;
  const hasSelectedLedger = lines.some((line) => line.ledger !== null);
  const showOfflineRoleWarning =
    Boolean(offlineRoleBlocker) &&
    (type === 'journal' || type === 'adjustment' || hasSelectedLedger);
  const offlineApprovalLimit = offline
    ? resolveOfflineApprovalLimit({
        role: company.role,
        memberApprovalLimitPaise: company.approvalLimitPaise ?? null,
        workflows: approvalWorkflows,
        voucherType: type,
      })
    : null;
  const exceedsOfflineLimit =
    offline &&
    !offlineRoleBlocker &&
    offlineApprovalLimit !== null &&
    totals.debit > offlineApprovalLimit.maxPostablePaise;

  const update = (key: number, change: Partial<LineDraft>) =>
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...change } : line)),
    );

  // Guided mode helpers: lines[0] = debit side, lines[1] = credit side.
  const guidedKind = resolveGuidedKind(type, guidedTransfer);
  const guidedActive = guidedKind !== null && !manualDebitCredit && lines.length <= 2;
  const guidedDebitLine =
    lines.find((l) => Number(l.debit) > 0 || (l.debit.trim() !== '' && !l.credit.trim())) ??
    lines[0] ??
    emptyLine();
  const guidedCreditLine =
    lines.find(
      (l) =>
        l !== guidedDebitLine &&
        (Number(l.credit) > 0 || (l.credit.trim() !== '' && !l.debit.trim())),
    ) ??
    lines.find((l) => l !== guidedDebitLine) ??
    emptyLine();
  const guidedAmount = guidedDebitLine.debit || guidedCreditLine.credit || '';
  const guidedPartyId =
    type === 'payment'
      ? guidedDebitLine.partyId
      : type === 'receipt'
        ? guidedCreditLine.partyId
        : '';
  const guidedProjectId =
    guidedDebitLine.dimensions.project ?? guidedCreditLine.dimensions.project ?? '';
  const guidedSiteId = guidedDebitLine.dimensions.site ?? guidedCreditLine.dimensions.site ?? '';

  function setGuidedFields({
    debitLedger = guidedDebitLine.ledger,
    creditLedger = guidedCreditLine.ledger,
    amount = guidedAmount,
    partyId = guidedPartyId,
    projectId = guidedProjectId,
    siteId = guidedSiteId,
  }: {
    debitLedger?: Ledger | null;
    creditLedger?: Ledger | null;
    amount?: string;
    partyId?: string;
    projectId?: string;
    siteId?: string;
  }) {
    const dims: LineDimensions = {
      ...(projectId ? { project: projectId } : {}),
      ...(siteId ? { site: siteId } : {}),
    };
    const nextDebit: LineDraft = {
      key: guidedDebitLine.key,
      ledger: debitLedger,
      debit: amount,
      credit: '',
      dimensions: type === 'payment' ? dims : {},
      partyId: type === 'payment' ? partyId : '',
    };
    const nextCredit: LineDraft = {
      key: guidedCreditLine.key === guidedDebitLine.key ? nextKey++ : guidedCreditLine.key,
      ledger: creditLedger,
      debit: '',
      credit: amount,
      dimensions: type === 'receipt' ? dims : {},
      partyId: type === 'receipt' ? partyId : '',
    };
    setLines([nextDebit, nextCredit]);
  }

  function toInput(): VoucherInput {
    return {
      type,
      voucherDate: date?.isValid() ? date.format('YYYY-MM-DD') : '',
      narration: narration.trim(),
      lines: lines.map((line, index) => ({
        ledgerId: line.ledger?.id ?? '',
        debitPaise: amounts[index]!.debitPaise,
        creditPaise: amounts[index]!.creditPaise,
        dimensions: line.dimensions,
        partyId: line.partyId || null,
      })),
    };
  }

  /** Errors for lines missing a dimension their ledger requires, keyed like the fields. */
  function missingTags(): Record<string, string> {
    const missing: Record<string, string> = {};
    lines.forEach((line, index) => {
      if (!line.ledger) return;
      const keys = missingDimensions(line.ledger.requiredDimensions, line.dimensions);
      for (const key of keys) {
        missing[`lines.${index}.${key}`] =
          `${line.ledger.name} requires ${describeDimensions([key])}.`;
      }
      if (keys.length > 0 && !missing.form) {
        missing.form = `Line ${index + 1} (${line.ledger.name}) needs ${describeDimensions(keys)} before the voucher can be posted.`;
      }
    });
    return missing;
  }

  async function save(post: boolean) {
    const input = toInput();
    const fieldErrors = validateVoucher(input);
    if (Object.keys(fieldErrors).length > 0) {
      setErrors({ ...fieldErrors, form: fieldErrors.lines ?? 'Check the highlighted fields.' });
      return;
    }
    const untagged = post ? missingTags() : {};
    if (Object.keys(untagged).length > 0) {
      setErrors(untagged);
      return;
    }
    setSaving(true);
    setErrors({});
    let voucherId: string | null = null;
    try {
      let saved = draft
        ? await updateVoucher(company.id, draft.id, input)
        : await createVoucher(company.id, input);
      voucherId = saved.id;
      if (post) saved = await postVoucher(company.id, saved.id);
      primeSavedVoucherNavigation({ company, voucher: saved, ledgers, ledgerGroups });
      navigate(`/c/${company.id}/vouchers/${saved.id}`, { replace: true });
    } catch (error) {
      const message = error instanceof ApiError ? error.message : UNREACHABLE;
      if (voucherId) {
        navigate(`/c/${company.id}/vouchers/${voucherId}`, {
          replace: true,
          state: {
            postError: message,
            postErrorCode: error instanceof ApiError ? error.code : null,
          },
        });
        return;
      }
      setErrors({ ...(error instanceof ApiError ? error.fieldErrors : {}), form: message });
      setSaving(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(false);
  }

  const cashBankLedgers = ledgers.filter((l) => {
    const grp = ledgerGroups.find((g) => g.id === l.groupId);
    return (
      l.nature === 'asset' &&
      (grp?.name === 'Bank Accounts' ||
        grp?.name === 'Cash-in-Hand' ||
        /bank|cash|hdfc|icici|sbi|petty/i.test(l.name))
    );
  });
  const bankCashOptions =
    cashBankLedgers.length > 0 ? cashBankLedgers : ledgers.filter((l) => l.nature === 'asset');

  function visibleDimensionsForLine(line: LineDraft): (typeof DIMENSIONS)[number][] {
    const required = line.ledger?.requiredDimensions ?? [];
    return DIMENSIONS.filter(({ value }) => {
      if (required.includes(value) || Boolean(line.dimensions[value])) return true;
      if (value === 'project') return options.project.length > 0;
      if (value === 'site') {
        return shouldShowSiteSelector(line.dimensions.project, sites, line.dimensions.site);
      }
      return isTrackingTagEnabled(company.id, value, dimensionValues, line.dimensions[value]);
    });
  }

  const guidedShowSite = shouldShowSiteSelector(guidedProjectId, sites, guidedSiteId);
  const guidedSites = guidedProjectId ? sitesForProject(guidedProjectId, sites) : [];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <Stack spacing={3}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'flex-end' } }}
          >
            <Box>
              <Typography variant="overline" color="secondary" component="p">
                {company.legalName}
              </Typography>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Typography variant="h4" component="h1">
                  {draft ? 'Edit draft voucher' : 'New voucher'}
                </Typography>
                <HelpTip label="Voucher entry" title={PLAIN_HELP.voucherPage} />
              </Stack>
            </Box>
            {guidedKind !== null && (
              <Button
                type="button"
                variant="outlined"
                size="small"
                startIcon={<SwapHorizIcon />}
                onClick={() => setManualDebitCredit((prev) => !prev)}
              >
                {guidedActive ? 'Switch to Debit / Credit view' : 'Switch to Guided view'}
              </Button>
            )}
          </Stack>

          {copyOf && (
            <Alert severity="info">
              Corrected copy of {copyOf.number}. Change what was wrong, then save or post it.
            </Alert>
          )}
          {showOfflineRoleWarning && <Alert severity="warning">{offlineRoleBlocker}</Alert>}
          {exceedsOfflineLimit && offlineApprovalLimit && (
            <Alert severity="info">
              This amount exceeds your offline approval limit of{' '}
              {formatPaise(offlineApprovalLimit.displayLimitPaise)}. Posting will queue this voucher
              for approval instead of assigning a device voucher number.
            </Alert>
          )}
          {errors.form && <Alert severity="error">{errors.form}</Alert>}

          <Paper variant="outlined" sx={{ p: 3 }}>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
              <TextField
                select
                label="Voucher type"
                helperText={PLAIN_HELP.voucherType}
                value={guidedTransfer ? 'transfer' : type}
                onChange={(event) => {
                  const raw = event.target.value;
                  if (raw === 'transfer') {
                    setGuidedTransfer(true);
                    setType('journal');
                    setManualDebitCredit(false);
                  } else {
                    setGuidedTransfer(false);
                    setType(raw as VoucherType);
                  }
                }}
                sx={{ minWidth: { xs: 0, sm: 220 } }}
              >
                {VOUCHER_TYPES.map((option) => (
                  <MenuItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuItem>
                ))}
                <MenuItem value="transfer">Transfer (Bank &lt;-&gt; Cash)</MenuItem>
              </TextField>
              <DatePicker
                label="Voucher date"
                value={date}
                onChange={setDate}
                format="DD/MM/YYYY"
                slotProps={{
                  textField: {
                    error: Boolean(errors.voucherDate),
                    helperText: errors.voucherDate ?? PLAIN_HELP.voucherDate,
                  },
                }}
              />
              <TextField
                label="Narration"
                value={narration}
                onChange={(event) => setNarration(event.target.value)}
                error={Boolean(errors.narration)}
                helperText={errors.narration ?? PLAIN_HELP.narration}
                sx={{ flexGrow: 1 }}
              />
            </Stack>
          </Paper>

          {guidedActive ? (
            <Paper
              variant="outlined"
              sx={{ p: 3 }}
              component="section"
              aria-label="Guided voucher entry"
            >
              <Stack spacing={2.5}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <Chip
                    size="small"
                    color="primary"
                    variant="outlined"
                    label={
                      type === 'payment'
                        ? 'Guided Payment (Money Out)'
                        : type === 'receipt'
                          ? 'Guided Receipt (Money In)'
                          : 'Guided Transfer (Bank <-> Cash)'
                    }
                  />
                  <Typography variant="body2" color="text.secondary">
                    Balanced Debit and Credit lines are created automatically when you save.
                  </Typography>
                </Stack>

                <Grid container spacing={2}>
                  {type === 'payment' && (
                    <>
                      <Grid size={{ xs: 12, md: 6 }}>
                        <Autocomplete
                          options={bankCashOptions}
                          value={guidedCreditLine.ledger}
                          onChange={(_, ledger) => setGuidedFields({ creditLedger: ledger })}
                          getOptionLabel={(ledger) => ledger.name}
                          isOptionEqualToValue={(a, b) => a.id === b.id}
                          renderInput={(params) => (
                            <TextField
                              {...params}
                              required
                              label="Paid from (Bank / Cash account)"
                            />
                          )}
                        />
                      </Grid>
                      <Grid size={{ xs: 12, md: 6 }}>
                        <Autocomplete
                          options={ledgers}
                          value={guidedDebitLine.ledger}
                          onChange={(_, ledger) => setGuidedFields({ debitLedger: ledger })}
                          getOptionLabel={(ledger) => ledger.name}
                          isOptionEqualToValue={(a, b) => a.id === b.id}
                          renderInput={(params) => (
                            <TextField
                              {...params}
                              required
                              label="Paid for (Expense or Contact account)"
                            />
                          )}
                        />
                      </Grid>
                    </>
                  )}

                  {type === 'receipt' && (
                    <>
                      <Grid size={{ xs: 12, md: 6 }}>
                        <Autocomplete
                          options={bankCashOptions}
                          value={guidedDebitLine.ledger}
                          onChange={(_, ledger) => setGuidedFields({ debitLedger: ledger })}
                          getOptionLabel={(ledger) => ledger.name}
                          isOptionEqualToValue={(a, b) => a.id === b.id}
                          renderInput={(params) => (
                            <TextField
                              {...params}
                              required
                              label="Received into (Bank / Cash account)"
                            />
                          )}
                        />
                      </Grid>
                      <Grid size={{ xs: 12, md: 6 }}>
                        <Autocomplete
                          options={ledgers}
                          value={guidedCreditLine.ledger}
                          onChange={(_, ledger) => setGuidedFields({ creditLedger: ledger })}
                          getOptionLabel={(ledger) => ledger.name}
                          isOptionEqualToValue={(a, b) => a.id === b.id}
                          renderInput={(params) => (
                            <TextField
                              {...params}
                              required
                              label="Received from (Client or Income account)"
                            />
                          )}
                        />
                      </Grid>
                    </>
                  )}

                  {guidedKind === 'transfer' && (
                    <>
                      <Grid size={{ xs: 12, md: 6 }}>
                        <Autocomplete
                          options={bankCashOptions}
                          value={guidedCreditLine.ledger}
                          onChange={(_, ledger) => setGuidedFields({ creditLedger: ledger })}
                          getOptionLabel={(ledger) => ledger.name}
                          isOptionEqualToValue={(a, b) => a.id === b.id}
                          renderInput={(params) => (
                            <TextField {...params} required label="Transfer from account" />
                          )}
                        />
                      </Grid>
                      <Grid size={{ xs: 12, md: 6 }}>
                        <Autocomplete
                          options={bankCashOptions}
                          value={guidedDebitLine.ledger}
                          onChange={(_, ledger) => setGuidedFields({ debitLedger: ledger })}
                          getOptionLabel={(ledger) => ledger.name}
                          isOptionEqualToValue={(a, b) => a.id === b.id}
                          renderInput={(params) => (
                            <TextField {...params} required label="Transfer to account" />
                          )}
                        />
                      </Grid>
                    </>
                  )}

                  <Grid size={{ xs: 12, sm: 4 }}>
                    <TextField
                      required
                      fullWidth
                      label="Amount (₹)"
                      value={guidedAmount}
                      onChange={(event) => setGuidedFields({ amount: event.target.value })}
                      slotProps={{
                        htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                      }}
                    />
                  </Grid>

                  {guidedKind !== 'transfer' && (
                    <Grid size={{ xs: 12, sm: 8 }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                        <TextField
                          select
                          fullWidth
                          label="Contact (optional)"
                          value={guidedPartyId}
                          onChange={(event) => setGuidedFields({ partyId: event.target.value })}
                        >
                          <MenuItem value="">
                            <em>None</em>
                          </MenuItem>
                          {partyOptions.map((option) => (
                            <MenuItem key={option.id} value={option.id}>
                              {option.label}
                            </MenuItem>
                          ))}
                        </TextField>
                        <Button
                          type="button"
                          size="small"
                          variant="outlined"
                          startIcon={<AddIcon />}
                          disabled={saving || isOfflineReadOnly}
                          onClick={() => setQuickAddContactOpen(true)}
                          sx={{ mt: 1, whiteSpace: 'nowrap' }}
                        >
                          Quick add contact
                        </Button>
                      </Stack>
                    </Grid>
                  )}

                  {guidedKind !== 'transfer' && options.project.length > 0 && (
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <TextField
                        select
                        fullWidth
                        label="Project (optional)"
                        value={guidedProjectId}
                        onChange={(event) =>
                          setGuidedFields({ projectId: event.target.value, siteId: '' })
                        }
                      >
                        <MenuItem value="">
                          <em>None</em>
                        </MenuItem>
                        {options.project.map((option) => (
                          <MenuItem key={option.id} value={option.id}>
                            {option.label}
                          </MenuItem>
                        ))}
                      </TextField>
                    </Grid>
                  )}

                  {guidedKind !== 'transfer' && guidedShowSite && (
                    <Grid size={{ xs: 12, sm: 6 }}>
                      <TextField
                        select
                        fullWidth
                        label="Site"
                        value={guidedSiteId}
                        onChange={(event) => setGuidedFields({ siteId: event.target.value })}
                      >
                        <MenuItem value="">
                          <em>None</em>
                        </MenuItem>
                        {guidedSites.map((site) => (
                          <MenuItem key={site.id} value={site.id}>
                            {site.code} · {site.name}
                          </MenuItem>
                        ))}
                      </TextField>
                    </Grid>
                  )}
                </Grid>
              </Stack>
            </Paper>
          ) : (
            <Paper variant="outlined">
              <TableContainer>
                <Table aria-label="Voucher lines" sx={{ minWidth: 640 }}>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ minWidth: 240 }}>Ledger</TableCell>
                      <TableCell align="right" sx={{ minWidth: 130 }}>Debit (₹)</TableCell>
                      <TableCell align="right" sx={{ minWidth: 130 }}>Credit (₹)</TableCell>
                      <TableCell aria-label="Actions" sx={{ width: 48 }} />
                    </TableRow>
                  </TableHead>
                <TableBody>
                  {lines.map((line, index) => {
                    const n = index + 1;
                    const amountError = errors[`lines.${index}.amount`];
                    const required = line.ledger?.requiredDimensions ?? [];
                    const shown = visibleDimensionsForLine(line);
                    const extras = shown.length > 0 || partyOptions.length > 0;
                    const partyError = errors[`lines.${index}.partyId`];
                    return (
                      <Fragment key={line.key}>
                        <TableRow sx={extras ? { '& > td': { borderBottom: 0 } } : undefined}>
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
                                  error={Boolean(errors[`lines.${index}.ledgerId`])}
                                  helperText={errors[`lines.${index}.ledgerId`]}
                                />
                              )}
                            />
                          </TableCell>
                          <TableCell align="right">
                            <TextField
                              size="small"
                              label={`Debit for line ${n}`}
                              value={line.debit}
                              onChange={(event) => update(line.key, { debit: event.target.value })}
                              error={
                                Boolean(amountError) || Number.isNaN(amounts[index]!.debitPaise)
                              }
                              helperText={amountError}
                              slotProps={{
                                htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                              }}
                            />
                          </TableCell>
                          <TableCell align="right">
                            <TextField
                              size="small"
                              label={`Credit for line ${n}`}
                              value={line.credit}
                              onChange={(event) => update(line.key, { credit: event.target.value })}
                              error={
                                Boolean(amountError) || Number.isNaN(amounts[index]!.creditPaise)
                              }
                              slotProps={{
                                htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                              }}
                            />
                          </TableCell>
                          <TableCell align="right">
                            <IconButton
                              aria-label={`Remove line ${n}`}
                              disabled={lines.length <= 2}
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
                            <TableCell colSpan={4} sx={{ pt: 0 }}>
                              <Stack
                                direction="row"
                                spacing={1.5}
                                useFlexGap
                                sx={{ flexWrap: 'wrap' }}
                              >
                                {partyOptions.length > 0 && (
                                  <TextField
                                    select
                                    size="small"
                                    label={`Party for line ${n}`}
                                    value={line.partyId}
                                    onChange={(event) =>
                                      update(line.key, { partyId: event.target.value })
                                    }
                                    error={Boolean(partyError)}
                                    helperText={partyError}
                                    sx={{ minWidth: 220 }}
                                  >
                                    <MenuItem value="">
                                      <em>None</em>
                                    </MenuItem>
                                    {partyOptions.map((option) => (
                                      <MenuItem key={option.id} value={option.id}>
                                        {option.label}
                                      </MenuItem>
                                    ))}
                                  </TextField>
                                )}
                                {shown.map(({ value: key, label }) => {
                                  const error = errors[`lines.${index}.${key}`];
                                  const lineOptions =
                                    key === 'site' && line.dimensions.project
                                      ? sitesForProject(line.dimensions.project, sites).map(
                                          (s) => ({
                                            id: s.id,
                                            label: `${s.code} · ${s.name}`,
                                          }),
                                        )
                                      : options[key];
                                  return (
                                    <TextField
                                      key={key}
                                      select
                                      size="small"
                                      label={`${label} for line ${n}`}
                                      required={required.includes(key)}
                                      value={line.dimensions[key] ?? ''}
                                      onChange={(event) =>
                                        update(line.key, {
                                          dimensions: {
                                            ...line.dimensions,
                                            [key]: event.target.value || undefined,
                                            ...(key === 'project' ? { site: undefined } : {}),
                                          },
                                        })
                                      }
                                      error={Boolean(error)}
                                      helperText={error}
                                      sx={{ minWidth: 190 }}
                                    >
                                      <MenuItem value="">
                                        <em>None</em>
                                      </MenuItem>
                                      {lineOptions.map((option) => (
                                        <MenuItem key={option.id} value={option.id}>
                                          {option.label}
                                        </MenuItem>
                                      ))}
                                    </TextField>
                                  );
                                })}
                              </Stack>
                            </TableCell>
                          </TableRow>
                        )}
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
              </TableContainer>
              <Box sx={{ p: 2 }}>
                <Button
                  startIcon={<AddIcon />}
                  disabled={saving || isOfflineReadOnly}
                  onClick={() => setLines((current) => [...current, emptyLine()])}
                >
                  Add line
                </Button>
              </Box>
            </Paper>
          )}

          <VoucherTotals lines={counted} />

          {(totals.debit > 0 || totals.credit > 0) && (
            <PlainMoneySummary hint="Save draft keeps this entry editable; Owner approval is required before posting to accounts.">
              {guidedActive ? (
                guidedKind === 'payment' ? (
                  <>
                    Paying <strong>{formatPaise(totals.debit)}</strong> from{' '}
                    <strong>{guidedCreditLine.ledger?.name ?? 'selected account'}</strong> to{' '}
                    <strong>{guidedDebitLine.ledger?.name ?? 'destination account'}</strong> —
                    balanced automatically.
                  </>
                ) : guidedKind === 'receipt' ? (
                  <>
                    Receiving <strong>{formatPaise(totals.debit)}</strong> into{' '}
                    <strong>{guidedDebitLine.ledger?.name ?? 'selected account'}</strong> from{' '}
                    <strong>{guidedCreditLine.ledger?.name ?? 'source account'}</strong> —
                    balanced automatically.
                  </>
                ) : (
                  <>
                    Transferring <strong>{formatPaise(totals.debit)}</strong> from{' '}
                    <strong>{guidedCreditLine.ledger?.name ?? 'source account'}</strong> to{' '}
                    <strong>{guidedDebitLine.ledger?.name ?? 'destination account'}</strong> —
                    balanced automatically.
                  </>
                )
              ) : totals.balanced ? (
                <>
                  Balanced accounting journal of <strong>{formatPaise(totals.debit)}</strong>{' '}
                  (debits equal credits).
                </>
              ) : (
                <>
                  Unbalanced journal: Debits {formatPaise(totals.debit)} vs Credits{' '}
                  {formatPaise(totals.credit)} — debits must equal credits before posting.
                </>
              )}
            </PlainMoneySummary>
          )}

          <StickyActionBar
            summary={
              <Typography variant="subtitle2" color="text.secondary">
                Total: <strong>{formatPaise(Math.max(totals.debit, totals.credit))}</strong>
              </Typography>
            }
            actions={
              <>
                <Button
                  type="button"
                  onClick={() =>
                    navigate(
                      draft ? `/c/${company.id}/vouchers/${draft.id}` : `/c/${company.id}/vouchers`,
                    )
                  }
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant={canPost ? 'outlined' : 'contained'}
                  disabled={saving || isOfflineReadOnly}
                >
                  Save draft
                </Button>
                {canPost && (
                  <Button
                    type="button"
                    variant="contained"
                    disabled={
                      saving ||
                      !totals.balanced ||
                      Boolean(offlineRoleBlocker) ||
                      isOfflinePostingBlocked
                    }
                    onClick={() => void save(true)}
                  >
                    Post voucher
                  </Button>
                )}
              </>
            }
          />
        </Stack>
      </Box>

      <QuickAddContactDialog
        open={quickAddContactOpen}
        companyId={company.id}
        defaultType={type === 'receipt' ? 'customer' : 'supplier'}
        onClose={() => setQuickAddContactOpen(false)}
        onCreated={(created) => {
          setQuickAddContactOpen(false);
          setPartyList((current) => [created, ...current]);
          if (guidedActive) {
            setGuidedFields({ partyId: created.id });
          }
        }}
      />
    </Container>
  );
}
