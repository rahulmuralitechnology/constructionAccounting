import { Fragment, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link as RouterLink, useLoaderData, useNavigate } from 'react-router';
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
import Tooltip from '@mui/material/Tooltip';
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
  partyTypeLabel,
  projectOptionLabel,
  rupeesToPaise,
  todayInIndia,
  validateVoucher,
  VOUCHER_TYPES,
  voucherTotals,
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
import {
  ApiError,
  createVoucher,
  ensureDefaultLedgers,
  postVoucher,
  updateVoucher,
} from '../../api';
import { HelpTip } from '../../components/HelpTip';
import { PLAIN_HELP } from '../../help/plainHelp';
import { PlainMoneySummary } from '../../components/PlainMoneySummary';
import { QuickAddContactDialog, QuickAddLedgerDialog } from '../../components/QuickAddDialogs';
import { StickyActionBar } from '../../components/StickyActionBar';
import { shouldShowSiteSelector, sitesForProject } from '../../components/smartClassification';
import { isTrackingTagEnabled } from '../../components/trackingTags';
import {
  NO_CASH_BANK_LEDGER_TEXT,
  filterCashAndBankLedgers,
  resolveGuidedAccountSuggestions,
  type GuidedAccountOption,
} from '../../components/defaultLedgers';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { VoucherTotals } from './VoucherTotals';
import { primeSavedVoucherNavigation } from './voucherHandoff';

export interface VoucherFormData {
  company: CompanySummary;
  ledgers: Ledger[];
  ledgerGroups: LedgerGroup[];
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
const EMPTY_FALLBACK_LINE: LineDraft = {
  key: -1,
  ledger: null,
  debit: '',
  credit: '',
  dimensions: {},
  partyId: '',
};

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

type QuickAddLedgerTarget =
  | { kind: 'line'; lineKey: number }
  | { kind: 'guidedDebit' }
  | { kind: 'guidedCredit' }
  | { kind: 'any' };

type GuidedContactOption =
  | { kind: 'party'; party: Party; label: string }
  | { kind: 'create'; inputValue: string; label: string };

type GuidedCounterpartyOption =
  | ({ kind: 'ledger' } & GuidedAccountOption)
  | { kind: 'create'; inputValue: string; label: string; group: string };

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
    ledgers: initialLedgers,
    ledgerGroups,
    offline,
    projects,
    dimensionValues,
    parties: initialParties,
    draft,
    copyOf,
  } = useLoaderData() as VoucherFormData;

  const [addedLedgers, setAddedLedgers] = useState<Ledger[]>([]);
  const ledgerList = useMemo(
    () =>
      addedLedgers.length === 0
        ? initialLedgers
        : [
            ...initialLedgers.filter((item) => !addedLedgers.some((added) => added.id === item.id)),
            ...addedLedgers,
          ].sort((a, b) => a.name.localeCompare(b.name)),
    [initialLedgers, addedLedgers],
  );

  const [addedParties, setAddedParties] = useState<Party[]>([]);
  const partyList = useMemo(
    () =>
      addedParties.length === 0
        ? initialParties
        : [
            ...addedParties,
            ...initialParties.filter((item) => !addedParties.some((added) => added.id === item.id)),
          ],
    [initialParties, addedParties],
  );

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
  const usedParties = useMemo(
    () => new Set(source?.lines.map((line) => line.partyId) ?? []),
    [source],
  );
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
  const [lines, setLines] = useState<LineDraft[]>(() => linesFrom(source, initialLedgers));
  const [manualDebitCredit, setManualDebitCredit] = useState(() =>
    Boolean(source && source.lines.length > 2),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [quickAddContact, setQuickAddContact] = useState<{
    open: boolean;
    initialName?: string;
  }>({ open: false });
  const [quickAddLedger, setQuickAddLedger] = useState<{
    target: QuickAddLedgerTarget;
    initialName?: string;
    initialGroupId?: string;
  } | null>(null);
  const [lineSearchText, setLineSearchText] = useState<Record<number, string>>({});
  const guidedCounterpartySearchRef = useRef('');
  const [userEditedCounterpartyLedger, setUserEditedCounterpartyLedger] = useState(() =>
    Boolean(source),
  );

  const canQuickAddLedger = can(company.role, 'accounting', 'create') && ledgerGroups.length > 0;
  const quickAddLedgerDisabled = saving || offline || isOfflineReadOnly;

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
    : can(company.role, 'accounting', 'post');
  const ledgersById = new Map(ledgerList.map((ledger) => [ledger.id, ledger]));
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
    EMPTY_FALLBACK_LINE;
  const guidedCreditLine =
    lines.find(
      (l) =>
        l !== guidedDebitLine &&
        (Number(l.credit) > 0 || (l.credit.trim() !== '' && !l.debit.trim())),
    ) ??
    lines.find((l) => l !== guidedDebitLine) ??
    EMPTY_FALLBACK_LINE;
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

  const activeGuidedParties = useMemo(
    () => partyList.filter((party) => party.active || usedParties.has(party.id)),
    [partyList, usedParties],
  );
  const selectedGuidedParty = partyList.find((party) => party.id === guidedPartyId) ?? null;
  const guidedContactOptions = useMemo<GuidedContactOption[]>(
    () =>
      activeGuidedParties.map((party) => ({
        kind: 'party',
        party,
        label: party.active ? partyLabel(party) : `${partyLabel(party)} (inactive)`,
      })),
    [activeGuidedParties],
  );
  const selectedGuidedContactOption: GuidedContactOption | null = selectedGuidedParty
    ? (guidedContactOptions.find(
        (opt) => opt.kind === 'party' && opt.party.id === selectedGuidedParty.id,
      ) ?? {
        kind: 'party',
        party: selectedGuidedParty,
        label: partyLabel(selectedGuidedParty),
      })
    : null;

  const guidedSuggestions = useMemo(() => {
    if (guidedKind !== 'payment' && guidedKind !== 'receipt') return null;
    const debitLine =
      lines.find((l) => Number(l.debit) > 0 || (l.debit.trim() !== '' && !l.credit.trim())) ??
      lines[0];
    const creditLine =
      lines.find(
        (l) =>
          l !== debitLine && (Number(l.credit) > 0 || (l.credit.trim() !== '' && !l.debit.trim())),
      ) ?? lines.find((l) => l !== debitLine);
    const partyId =
      type === 'payment'
        ? (debitLine?.partyId ?? '')
        : type === 'receipt'
          ? (creditLine?.partyId ?? '')
          : '';
    const party = partyList.find((p) => p.id === partyId) ?? null;
    return resolveGuidedAccountSuggestions({
      voucherType: guidedKind,
      party,
      ledgers: ledgerList,
      ledgerGroups,
    });
  }, [guidedKind, type, lines, partyList, ledgerList, ledgerGroups]);

  const guidedCounterpartyOptions = useMemo<GuidedCounterpartyOption[]>(
    () =>
      guidedSuggestions ? guidedSuggestions.options.map((opt) => ({ kind: 'ledger', ...opt })) : [],
    [guidedSuggestions],
  );
  const defaultGuidedGroupId = guidedSuggestions
    ? ledgerGroups.find(
        (g) => g.name.toLowerCase() === guidedSuggestions.defaultLedgerGroupName.toLowerCase(),
      )?.id
    : undefined;

  const explicitCounterpartyLedger =
    guidedKind === 'payment'
      ? guidedDebitLine.ledger
      : guidedKind === 'receipt'
        ? guidedCreditLine.ledger
        : null;
  const effectiveCounterpartyLedger =
    explicitCounterpartyLedger ?? guidedSuggestions?.defaultLedger ?? null;
  const selectedCounterpartyOption: GuidedCounterpartyOption | null = explicitCounterpartyLedger
    ? (guidedCounterpartyOptions.find(
        (opt) => opt.kind === 'ledger' && opt.ledger.id === explicitCounterpartyLedger.id,
      ) ?? {
        kind: 'ledger',
        ledger: explicitCounterpartyLedger,
        group: 'All accounts',
        badge: '',
      })
    : null;

  function clearFieldErrors(...keys: string[]) {
    setErrors((prev) => {
      if (!keys.some((k) => k in prev)) return prev;
      const next = { ...prev };
      for (const k of keys) delete next[k];
      return next;
    });
  }

  function handleGuidedPartyChange(party: Party | null) {
    clearFieldErrors('guidedPartyId', 'guidedCounterpartyLedger', 'form');
    if (guidedKind !== 'payment' && guidedKind !== 'receipt') {
      setGuidedFields({ partyId: party?.id ?? '' });
      return;
    }
    if (!party) {
      if (!userEditedCounterpartyLedger) {
        if (guidedKind === 'payment') {
          setGuidedFields({ partyId: '', debitLedger: null });
        } else {
          setGuidedFields({ partyId: '', creditLedger: null });
        }
      } else {
        setGuidedFields({ partyId: '' });
      }
      return;
    }

    const nextSuggestions = resolveGuidedAccountSuggestions({
      voucherType: guidedKind,
      party,
      ledgers: ledgerList,
      ledgerGroups,
    });
    const shouldAutoFill = !userEditedCounterpartyLedger || explicitCounterpartyLedger === null;
    if (shouldAutoFill) {
      setUserEditedCounterpartyLedger(false);
      if (guidedKind === 'payment') {
        setGuidedFields({ partyId: party.id, debitLedger: nextSuggestions.defaultLedger });
      } else {
        setGuidedFields({ partyId: party.id, creditLedger: nextSuggestions.defaultLedger });
      }
    } else {
      setGuidedFields({ partyId: party.id });
    }
  }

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
    const debitKey = guidedDebitLine.key >= 0 ? guidedDebitLine.key : nextKey++;
    const nextDebit: LineDraft = {
      key: debitKey,
      ledger: debitLedger,
      debit: amount,
      credit: '',
      dimensions: type === 'payment' ? dims : {},
      partyId: type === 'payment' ? partyId : '',
    };
    const nextCredit: LineDraft = {
      key:
        guidedCreditLine.key >= 0 && guidedCreditLine.key !== debitKey
          ? guidedCreditLine.key
          : nextKey++,
      ledger: creditLedger,
      debit: '',
      credit: amount,
      dimensions: type === 'receipt' ? dims : {},
      partyId: type === 'receipt' ? partyId : '',
    };
    setLines([nextDebit, nextCredit]);
  }

  function toInput(sourceLines: readonly LineDraft[] = lines): VoucherInput {
    return {
      type,
      voucherDate: date?.isValid() ? date.format('YYYY-MM-DD') : '',
      narration: narration.trim(),
      lines: sourceLines.map((line) => ({
        ledgerId: line.ledger?.id ?? '',
        debitPaise: rupeesToPaise(line.debit),
        creditPaise: rupeesToPaise(line.credit),
        dimensions: line.dimensions,
        partyId: line.partyId || null,
      })),
    };
  }

  /** Errors for lines missing a dimension their ledger requires, keyed like the fields. */
  function missingTags(sourceLines: readonly LineDraft[] = lines): Record<string, string> {
    const missing: Record<string, string> = {};
    sourceLines.forEach((line, index) => {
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
    let activeLedgers = ledgerList;
    let resolvedLines = lines;

    if (guidedActive && (guidedKind === 'payment' || guidedKind === 'receipt')) {
      const guidedErrors: Record<string, string> = {};
      if (!guidedPartyId) {
        guidedErrors.guidedPartyId = 'Choose a contact.';
      }
      const bankLedger =
        guidedKind === 'payment' ? guidedCreditLine.ledger : guidedDebitLine.ledger;
      if (!bankLedger) {
        guidedErrors.guidedBankLedger =
          guidedKind === 'payment'
            ? 'Choose the Bank or Cash account paid from.'
            : 'Choose the Bank or Cash account received into.';
      }
      if (Object.keys(guidedErrors).length > 0) {
        setErrors({
          ...guidedErrors,
          form: guidedErrors.guidedPartyId
            ? 'Choose a contact before saving.'
            : 'Check the highlighted fields.',
        });
        return;
      }

      let resolvedCounterparty =
        explicitCounterpartyLedger ?? guidedSuggestions?.defaultLedger ?? null;
      if (!resolvedCounterparty && !offline && !isOfflineReadOnly) {
        setSaving(true);
        setErrors({});
        try {
          const ensured = await ensureDefaultLedgers(company.id);
          setAddedLedgers((current) => {
            const seen = new Set(ensured.map((l) => l.id));
            return [...current.filter((item) => !seen.has(item.id)), ...ensured];
          });
          activeLedgers = [
            ...initialLedgers.filter((item) => !ensured.some((l) => l.id === item.id)),
            ...addedLedgers.filter((item) => !ensured.some((l) => l.id === item.id)),
            ...ensured,
          ].sort((a, b) => a.name.localeCompare(b.name));
          resolvedCounterparty = resolveGuidedAccountSuggestions({
            voucherType: guidedKind,
            party: selectedGuidedParty,
            ledgers: activeLedgers,
            ledgerGroups,
          }).defaultLedger;
        } catch {
          // Handled below if resolvedCounterparty remains null.
        }
      }

      if (!resolvedCounterparty) {
        setSaving(false);
        setErrors({
          guidedCounterpartyLedger: 'Choose or create an account.',
          form: 'No default account found for this contact — choose or create one.',
        });
        return;
      }

      resolvedLines = [
        guidedKind === 'payment'
          ? { ...guidedDebitLine, ledger: resolvedCounterparty }
          : guidedDebitLine,
        guidedKind === 'receipt'
          ? { ...guidedCreditLine, ledger: resolvedCounterparty }
          : guidedCreditLine,
      ];
    }

    const input = toInput(resolvedLines);
    const fieldErrors = validateVoucher(input);
    if (Object.keys(fieldErrors).length > 0) {
      const guidedAmountError: Record<string, string> =
        guidedActive && (fieldErrors['lines.0.amount'] || fieldErrors['lines.1.amount'])
          ? { guidedAmount: 'Enter a valid amount.' }
          : {};
      setSaving(false);
      setErrors({
        ...fieldErrors,
        ...guidedAmountError,
        form: fieldErrors.lines ?? 'Check the highlighted fields.',
      });
      return;
    }
    const untagged = post ? missingTags(resolvedLines) : {};
    if (Object.keys(untagged).length > 0) {
      setSaving(false);
      setErrors(untagged);
      return;
    }
    setSaving(true);
    setErrors({});
    let voucherId: string | null = null;
    try {
      const isPostedEdit = draft?.status === 'posted';
      let saved = draft
        ? await updateVoucher(company.id, draft.id, input)
        : await createVoucher(company.id, input);
      voucherId = saved.id;
      if (post && !isPostedEdit) saved = await postVoucher(company.id, saved.id);
      primeSavedVoucherNavigation({
        company,
        voucher: saved,
        ledgers: activeLedgers,
        ledgerGroups,
      });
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

  const bankCashOptions = filterCashAndBankLedgers(ledgerList, ledgerGroups);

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
                  {draft
                    ? draft.status === 'posted'
                      ? `Edit posted voucher ${draft.number ?? ''}`.trim()
                      : 'Edit draft voucher'
                    : 'New voucher'}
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
                  setUserEditedCounterpartyLedger(false);
                  guidedCounterpartySearchRef.current = '';
                  setErrors({});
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

          {!draft && (guidedTransfer || type === 'payment' || type === 'receipt') && (
            <Alert
              severity="info"
              role="status"
              variant="outlined"
              aria-label="Voucher workflow tip"
              action={
                <Button
                  component={RouterLink}
                  size="small"
                  color="inherit"
                  to={
                    guidedTransfer
                      ? `/c/${company.id}/cash-position`
                      : type === 'payment'
                        ? `/c/${company.id}/payments/new`
                        : `/c/${company.id}/receipts/new`
                  }
                >
                  {guidedTransfer
                    ? 'Open Cash Position'
                    : type === 'payment'
                      ? 'Go to Payments Made'
                      : 'Go to Money Received'}
                </Button>
              }
            >
              {guidedTransfer
                ? 'Moving funds between Cash, Petty Cash, and Bank accounts? You can also use Cash Position → Transfer funds for a quicker guided transfer.'
                : type === 'payment'
                  ? 'Paying a supplier or contractor bill? Use Payments Made instead so the bill is automatically marked paid.'
                  : 'Receiving money against a client invoice? Use Money Received instead so the invoice is automatically cleared.'}
            </Alert>
          )}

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
                  {(guidedKind === 'payment' || guidedKind === 'receipt') &&
                    (() => {
                      const isPayment = guidedKind === 'payment';
                      const bankLedger = isPayment
                        ? guidedCreditLine.ledger
                        : guidedDebitLine.ledger;
                      const counterpartyLabel = isPayment
                        ? 'Paid for (Expense or Contact account, optional)'
                        : 'Received from (Client or Income account, optional)';
                      const isAutoSuggested =
                        Boolean(selectedGuidedParty) &&
                        Boolean(explicitCounterpartyLedger) &&
                        explicitCounterpartyLedger?.id === guidedSuggestions?.defaultLedger?.id &&
                        !userEditedCounterpartyLedger;
                      const counterpartyHelperText = errors.guidedCounterpartyLedger
                        ? errors.guidedCounterpartyLedger
                        : selectedGuidedParty && isAutoSuggested
                          ? `Auto-selected ${guidedSuggestions?.defaultReason ?? 'account'} for ${partyTypeLabel(selectedGuidedParty.type)} — optional to change, clear, or create new.`
                          : selectedGuidedParty &&
                              !explicitCounterpartyLedger &&
                              guidedSuggestions?.defaultLedger
                            ? `Optional — will automatically post to ${guidedSuggestions.defaultLedger.name} (${guidedSuggestions.defaultReason ?? 'default'}) when saved.`
                            : selectedGuidedParty && explicitCounterpartyLedger
                              ? `Using ${explicitCounterpartyLedger.name} for ${partyTypeLabel(selectedGuidedParty.type)} (optional — clear to use default).`
                              : 'Optional — select a contact first to see recommended accounts, or pick/create any account.';

                      return (
                        <>
                          <Grid size={{ xs: 12, md: 6 }}>
                            <Autocomplete
                              options={bankCashOptions}
                              noOptionsText={NO_CASH_BANK_LEDGER_TEXT}
                              value={bankLedger}
                              onChange={(_, ledger) => {
                                clearFieldErrors('guidedBankLedger', 'form');
                                setGuidedFields(
                                  isPayment ? { creditLedger: ledger } : { debitLedger: ledger },
                                );
                              }}
                              getOptionLabel={(ledger) => ledger.name}
                              isOptionEqualToValue={(a, b) => a.id === b.id}
                              renderInput={(params) => (
                                <TextField
                                  {...params}
                                  required
                                  label={
                                    isPayment
                                      ? 'Paid from (Bank / Cash account)'
                                      : 'Received into (Bank / Cash account)'
                                  }
                                  error={Boolean(errors.guidedBankLedger)}
                                  helperText={errors.guidedBankLedger}
                                />
                              )}
                            />
                          </Grid>

                          <Grid size={{ xs: 12, md: 6 }}>
                            <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                              <Autocomplete<GuidedContactOption, false, false, false>
                                options={guidedContactOptions}
                                value={selectedGuidedContactOption}
                                onChange={(_, option) => {
                                  if (!option) {
                                    handleGuidedPartyChange(null);
                                    return;
                                  }
                                  if (option.kind === 'create') {
                                    setQuickAddContact({
                                      open: true,
                                      initialName: option.inputValue,
                                    });
                                    return;
                                  }
                                  handleGuidedPartyChange(option.party);
                                }}
                                filterOptions={(opts, params) => {
                                  const query = params.inputValue.trim().toLowerCase();
                                  const filtered = opts.filter((opt) => {
                                    if (opt.kind === 'create') return false;
                                    if (!query) return true;
                                    return (
                                      opt.label.toLowerCase().includes(query) ||
                                      partyTypeLabel(opt.party.type).toLowerCase().includes(query)
                                    );
                                  });
                                  if (!saving && !isOfflineReadOnly) {
                                    const trimmed = params.inputValue.trim();
                                    filtered.push({
                                      kind: 'create',
                                      inputValue: trimmed,
                                      label: trimmed
                                        ? `+ Create contact "${trimmed}"`
                                        : '+ Create new contact',
                                    });
                                  }
                                  return filtered;
                                }}
                                getOptionKey={(opt) =>
                                  opt.kind === 'create' ? '__create_contact__' : opt.party.id
                                }
                                getOptionLabel={(opt) => opt.label}
                                isOptionEqualToValue={(a, b) =>
                                  a.kind === b.kind &&
                                  (a.kind === 'party' && b.kind === 'party'
                                    ? a.party.id === b.party.id
                                    : true)
                                }
                                renderOption={(props, option) => {
                                  const { key, ...rest } = props;
                                  if (option.kind === 'create') {
                                    return (
                                      <Box
                                        component="li"
                                        key={key}
                                        {...rest}
                                        sx={{ color: 'primary.main', fontWeight: 500 }}
                                      >
                                        <Stack
                                          direction="row"
                                          spacing={1}
                                          sx={{ alignItems: 'center' }}
                                        >
                                          <AddIcon fontSize="small" />
                                          <span>{option.label}</span>
                                        </Stack>
                                      </Box>
                                    );
                                  }
                                  return (
                                    <Box component="li" key={key} {...rest}>
                                      <Stack
                                        direction="row"
                                        spacing={1}
                                        sx={{
                                          width: '100%',
                                          justifyContent: 'space-between',
                                          alignItems: 'center',
                                        }}
                                      >
                                        <span>{option.label}</span>
                                        <Chip
                                          size="small"
                                          variant="outlined"
                                          label={partyTypeLabel(option.party.type)}
                                        />
                                      </Stack>
                                    </Box>
                                  );
                                }}
                                sx={{ flex: 1 }}
                                renderInput={(params) => (
                                  <TextField
                                    {...params}
                                    required
                                    label="Contact"
                                    placeholder="Search contact or type to create"
                                    error={Boolean(errors.guidedPartyId)}
                                    helperText={
                                      errors.guidedPartyId ??
                                      (selectedGuidedParty
                                        ? `Type: ${partyTypeLabel(selectedGuidedParty.type)}`
                                        : 'Required — select an existing contact or create a new one.')
                                    }
                                  />
                                )}
                              />
                              <Button
                                type="button"
                                size="small"
                                variant="outlined"
                                startIcon={<AddIcon />}
                                disabled={saving || isOfflineReadOnly}
                                onClick={() => setQuickAddContact({ open: true })}
                                sx={{ mt: 1, whiteSpace: 'nowrap' }}
                              >
                                Quick add contact
                              </Button>
                            </Stack>
                          </Grid>

                          <Grid size={{ xs: 12, sm: 4 }}>
                            <TextField
                              required
                              fullWidth
                              label="Amount (₹)"
                              value={guidedAmount}
                              onChange={(event) => {
                                clearFieldErrors(
                                  'guidedAmount',
                                  'lines.0.amount',
                                  'lines.1.amount',
                                  'form',
                                );
                                setGuidedFields({ amount: event.target.value });
                              }}
                              error={Boolean(errors.guidedAmount)}
                              helperText={errors.guidedAmount}
                              slotProps={{
                                htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                              }}
                            />
                          </Grid>

                          <Grid size={{ xs: 12, sm: 8 }}>
                            <Stack direction="row" spacing={0.5} sx={{ alignItems: 'flex-start' }}>
                              <Autocomplete<GuidedCounterpartyOption, false, false, false>
                                options={guidedCounterpartyOptions}
                                value={selectedCounterpartyOption}
                                onInputChange={(_, value, reason) => {
                                  if (reason === 'input' || reason === 'clear') {
                                    guidedCounterpartySearchRef.current = value;
                                  }
                                }}
                                onChange={(_, option) => {
                                  clearFieldErrors('guidedCounterpartyLedger', 'form');
                                  if (option?.kind === 'create') {
                                    guidedCounterpartySearchRef.current = '';
                                    setQuickAddLedger({
                                      target: { kind: isPayment ? 'guidedDebit' : 'guidedCredit' },
                                      initialName: option.inputValue,
                                      initialGroupId: defaultGuidedGroupId,
                                    });
                                    return;
                                  }
                                  setUserEditedCounterpartyLedger(true);
                                  const nextLedger = option ? option.ledger : null;
                                  setGuidedFields(
                                    isPayment
                                      ? { debitLedger: nextLedger }
                                      : { creditLedger: nextLedger },
                                  );
                                }}
                                filterOptions={(opts, params) => {
                                  const query = params.inputValue.trim().toLowerCase();
                                  const filtered = opts.filter((opt) => {
                                    if (opt.kind === 'create') return false;
                                    if (!query) return true;
                                    return (
                                      opt.ledger.name.toLowerCase().includes(query) ||
                                      opt.badge.toLowerCase().includes(query) ||
                                      opt.group.toLowerCase().includes(query)
                                    );
                                  });
                                  if (canQuickAddLedger && !quickAddLedgerDisabled) {
                                    const trimmed = params.inputValue.trim();
                                    filtered.push({
                                      kind: 'create',
                                      inputValue: trimmed,
                                      label: trimmed
                                        ? `+ Create account "${trimmed}"`
                                        : '+ Create new account',
                                      group: 'Create new',
                                    });
                                  }
                                  return filtered;
                                }}
                                groupBy={(opt) => opt.group}
                                getOptionKey={(opt) =>
                                  opt.kind === 'create' ? '__create_ledger__' : opt.ledger.id
                                }
                                getOptionLabel={(opt) =>
                                  opt.kind === 'create' ? opt.label : opt.ledger.name
                                }
                                isOptionEqualToValue={(a, b) =>
                                  a.kind === b.kind &&
                                  (a.kind === 'ledger' && b.kind === 'ledger'
                                    ? a.ledger.id === b.ledger.id
                                    : true)
                                }
                                renderOption={(props, option) => {
                                  const { key, ...rest } = props;
                                  if (option.kind === 'create') {
                                    return (
                                      <Box
                                        component="li"
                                        key={key}
                                        {...rest}
                                        sx={{ color: 'primary.main', fontWeight: 500 }}
                                      >
                                        <Stack
                                          direction="row"
                                          spacing={1}
                                          sx={{ alignItems: 'center' }}
                                        >
                                          <AddIcon fontSize="small" />
                                          <span>{option.label}</span>
                                        </Stack>
                                      </Box>
                                    );
                                  }
                                  return (
                                    <Box component="li" key={key} {...rest}>
                                      <Stack
                                        direction="row"
                                        spacing={1}
                                        sx={{
                                          width: '100%',
                                          justifyContent: 'space-between',
                                          alignItems: 'center',
                                        }}
                                      >
                                        <span>{option.ledger.name}</span>
                                        {option.badge && (
                                          <Chip
                                            size="small"
                                            variant="outlined"
                                            color={
                                              option.badge === 'Payable' ||
                                              option.badge === 'Receivable'
                                                ? 'primary'
                                                : 'default'
                                            }
                                            label={option.badge}
                                          />
                                        )}
                                      </Stack>
                                    </Box>
                                  );
                                }}
                                sx={{ flex: 1 }}
                                renderInput={(params) => (
                                  <TextField
                                    {...params}
                                    label={counterpartyLabel}
                                    placeholder={
                                      guidedSuggestions?.defaultLedger
                                        ? `Optional — defaults to ${guidedSuggestions.defaultLedger.name}`
                                        : 'Optional — select or create account'
                                    }
                                    error={Boolean(errors.guidedCounterpartyLedger)}
                                    helperText={counterpartyHelperText}
                                  />
                                )}
                              />
                              {canQuickAddLedger && (
                                <Tooltip title="Quick add ledger">
                                  <span>
                                    <IconButton
                                      size="small"
                                      type="button"
                                      aria-label="Quick add ledger"
                                      disabled={quickAddLedgerDisabled}
                                      onClick={() =>
                                        setQuickAddLedger({
                                          target: {
                                            kind: isPayment ? 'guidedDebit' : 'guidedCredit',
                                          },
                                          initialName:
                                            guidedCounterpartySearchRef.current.trim() || undefined,
                                          initialGroupId: defaultGuidedGroupId,
                                        })
                                      }
                                      sx={{ mt: 1 }}
                                    >
                                      <AddIcon fontSize="small" />
                                    </IconButton>
                                  </span>
                                </Tooltip>
                              )}
                            </Stack>
                          </Grid>
                        </>
                      );
                    })()}

                  {guidedKind === 'transfer' && (
                    <>
                      <Grid size={{ xs: 12, md: 6 }}>
                        <Autocomplete
                          options={bankCashOptions}
                          noOptionsText={NO_CASH_BANK_LEDGER_TEXT}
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
                          noOptionsText={NO_CASH_BANK_LEDGER_TEXT}
                          value={guidedDebitLine.ledger}
                          onChange={(_, ledger) => setGuidedFields({ debitLedger: ledger })}
                          getOptionLabel={(ledger) => ledger.name}
                          isOptionEqualToValue={(a, b) => a.id === b.id}
                          renderInput={(params) => (
                            <TextField {...params} required label="Transfer to account" />
                          )}
                        />
                      </Grid>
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
                    </>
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
                      <TableCell align="right" sx={{ minWidth: 130 }}>
                        Debit (₹)
                      </TableCell>
                      <TableCell align="right" sx={{ minWidth: 130 }}>
                        Credit (₹)
                      </TableCell>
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
                              <Stack
                                direction="row"
                                spacing={0.5}
                                sx={{ alignItems: 'flex-start' }}
                              >
                                <Autocomplete
                                  options={ledgerList}
                                  value={line.ledger}
                                  onChange={(_, ledger) => update(line.key, { ledger })}
                                  onInputChange={(_, value, reason) => {
                                    if (reason === 'input' || reason === 'clear') {
                                      setLineSearchText((prev) => ({
                                        ...prev,
                                        [line.key]: value,
                                      }));
                                    }
                                  }}
                                  getOptionLabel={(ledger) => ledger.name}
                                  isOptionEqualToValue={(a, b) => a.id === b.id}
                                  noOptionsText={
                                    canQuickAddLedger && !quickAddLedgerDisabled ? (
                                      <Button
                                        type="button"
                                        size="small"
                                        startIcon={<AddIcon />}
                                        onMouseDown={(event) => event.preventDefault()}
                                        onClick={() =>
                                          setQuickAddLedger({
                                            target: { kind: 'line', lineKey: line.key },
                                            initialName: (lineSearchText[line.key] ?? '').trim(),
                                          })
                                        }
                                      >
                                        {(lineSearchText[line.key] ?? '').trim()
                                          ? `Quick add "${(lineSearchText[line.key] ?? '').trim()}"`
                                          : 'Quick add ledger'}
                                      </Button>
                                    ) : (
                                      'No options'
                                    )
                                  }
                                  sx={{ flex: 1, minWidth: 200 }}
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
                                {canQuickAddLedger && (
                                  <Tooltip title="Quick add ledger">
                                    <span>
                                      <IconButton
                                        size="small"
                                        type="button"
                                        aria-label={`Quick add ledger for line ${n}`}
                                        disabled={quickAddLedgerDisabled}
                                        onClick={() =>
                                          setQuickAddLedger({
                                            target: { kind: 'line', lineKey: line.key },
                                            initialName: (lineSearchText[line.key] ?? '').trim(),
                                          })
                                        }
                                        sx={{ mt: 0.5 }}
                                      >
                                        <AddIcon fontSize="small" />
                                      </IconButton>
                                    </span>
                                  </Tooltip>
                                )}
                              </Stack>
                            </TableCell>
                            <TableCell align="right">
                              <TextField
                                size="small"
                                label={`Debit for line ${n}`}
                                value={line.debit}
                                onChange={(event) =>
                                  update(line.key, { debit: event.target.value })
                                }
                                error={
                                  Boolean(amountError) || Number.isNaN(amounts[index]!.debitPaise)
                                }
                                helperText={amountError}
                                slotProps={{
                                  htmlInput: {
                                    inputMode: 'decimal',
                                    style: { textAlign: 'right' },
                                  },
                                }}
                              />
                            </TableCell>
                            <TableCell align="right">
                              <TextField
                                size="small"
                                label={`Credit for line ${n}`}
                                value={line.credit}
                                onChange={(event) =>
                                  update(line.key, { credit: event.target.value })
                                }
                                error={
                                  Boolean(amountError) || Number.isNaN(amounts[index]!.creditPaise)
                                }
                                slotProps={{
                                  htmlInput: {
                                    inputMode: 'decimal',
                                    style: { textAlign: 'right' },
                                  },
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
              <Stack direction="row" spacing={1.5} useFlexGap sx={{ p: 2, flexWrap: 'wrap' }}>
                <Button
                  startIcon={<AddIcon />}
                  disabled={saving || isOfflineReadOnly}
                  onClick={() => setLines((current) => [...current, emptyLine()])}
                >
                  Add line
                </Button>
                {canQuickAddLedger && (
                  <Button
                    type="button"
                    startIcon={<AddIcon />}
                    disabled={quickAddLedgerDisabled}
                    onClick={() => setQuickAddLedger({ target: { kind: 'any' } })}
                  >
                    Quick add ledger
                  </Button>
                )}
              </Stack>
            </Paper>
          )}

          <VoucherTotals lines={counted} />

          {(totals.debit > 0 || totals.credit > 0) && (
            <PlainMoneySummary hint="Save draft keeps this entry editable; Post voucher records it directly in accounts.">
              {guidedActive ? (
                guidedKind === 'payment' ? (
                  <>
                    Paying <strong>{formatPaise(totals.debit)}</strong> from{' '}
                    <strong>{guidedCreditLine.ledger?.name ?? 'selected account'}</strong> to{' '}
                    <strong>{effectiveCounterpartyLedger?.name ?? 'destination account'}</strong>
                    {selectedGuidedParty ? (
                      <>
                        {' '}
                        for <strong>{partyLabel(selectedGuidedParty)}</strong>
                      </>
                    ) : null}{' '}
                    — balanced automatically.
                  </>
                ) : guidedKind === 'receipt' ? (
                  <>
                    Receiving <strong>{formatPaise(totals.debit)}</strong> into{' '}
                    <strong>{guidedDebitLine.ledger?.name ?? 'selected account'}</strong> from{' '}
                    <strong>{effectiveCounterpartyLedger?.name ?? 'source account'}</strong>
                    {selectedGuidedParty ? (
                      <>
                        {' '}
                        for <strong>{partyLabel(selectedGuidedParty)}</strong>
                      </>
                    ) : null}{' '}
                    — balanced automatically.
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
                {draft?.status === 'posted' ? (
                  <Button
                    type="submit"
                    variant="contained"
                    disabled={saving || !totals.balanced || isOfflineReadOnly}
                  >
                    Save changes
                  </Button>
                ) : (
                  <>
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
                )}
              </>
            }
          />
        </Stack>
      </Box>

      <QuickAddContactDialog
        open={quickAddContact.open}
        companyId={company.id}
        defaultType={type === 'receipt' ? 'customer' : 'supplier'}
        initialName={quickAddContact.initialName}
        onClose={() => setQuickAddContact({ open: false })}
        onCreated={(created) => {
          setQuickAddContact({ open: false });
          setAddedParties((current) => [
            created,
            ...current.filter((item) => item.id !== created.id),
          ]);
          if (guidedActive && (guidedKind === 'payment' || guidedKind === 'receipt')) {
            handleGuidedPartyChange(created);
          }
        }}
      />

      <QuickAddLedgerDialog
        open={Boolean(quickAddLedger)}
        companyId={company.id}
        groups={ledgerGroups}
        initialName={quickAddLedger?.initialName}
        initialGroupId={quickAddLedger?.initialGroupId}
        onClose={() => setQuickAddLedger(null)}
        onCreated={(created) => {
          setAddedLedgers((current) => [
            ...current.filter((item) => item.id !== created.id),
            created,
          ]);
          const target = quickAddLedger?.target;
          if (target?.kind === 'line') {
            update(target.lineKey, { ledger: created });
            setLineSearchText((prev) => {
              const next = { ...prev };
              delete next[target.lineKey];
              return next;
            });
          } else if (target?.kind === 'guidedDebit') {
            setUserEditedCounterpartyLedger(true);
            guidedCounterpartySearchRef.current = '';
            clearFieldErrors('guidedCounterpartyLedger', 'form');
            setGuidedFields({ debitLedger: created });
          } else if (target?.kind === 'guidedCredit') {
            setUserEditedCounterpartyLedger(true);
            guidedCounterpartySearchRef.current = '';
            clearFieldErrors('guidedCounterpartyLedger', 'form');
            setGuidedFields({ creditLedger: created });
          } else if (target?.kind === 'any') {
            const firstEmpty = lines.find((line) => line.ledger === null);
            if (firstEmpty) {
              update(firstEmpty.key, { ledger: created });
            }
          }
          setQuickAddLedger(null);
        }}
      />
    </Container>
  );
}
