import { Fragment, useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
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
  can,
  canRolePostOffline,
  checkOfflineVoucherRolePermission,
  describeDimensions,
  DIMENSION_KINDS,
  DIMENSIONS,
  formatPaise,
  missingDimensions,
  projectOptionLabel,
  resolveOfflineApprovalLimit,
  type ApprovalWorkflow,
  type DimensionKey,
  type DimensionKind,
  type DimensionValue,
  type LedgerGroup,
  type LineDimensions,
  type Project,
  rupeesToPaise,
  todayInIndia,
  validateVoucher,
  voucherTotals,
  VOUCHER_TYPES,
  type CompanySummary,
  type Ledger,
  type Party,
  partyLabel,
  type Voucher,
  type VoucherInput,
  type VoucherType,
} from '@ledgerworks/domain';
import { ApiError, createVoucher, postVoucher, updateVoucher } from '../../api';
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

const UNREACHABLE = 'Could not reach the LedgerWorks server. Check your connection and try again.';

export function VoucherFormPage() {
  const {
    company,
    ledgers,
    ledgerGroups,
    approvalWorkflows,
    offline,
    projects,
    dimensionValues,
    parties,
    draft,
    copyOf,
  } = useLoaderData() as VoucherFormData;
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
  // Inactive parties are offered only where an existing line already uses them.
  const partyOptions: DimensionOption[] = parties
    .filter((party) => party.active || usedParties.has(party.id))
    .map((party) => ({
      id: party.id,
      label: party.active ? partyLabel(party) : `${partyLabel(party)} (inactive)`,
    }));
  const navigate = useNavigate();
  const { isOfflinePostingBlocked, isOfflineReadOnly } = useOfflineRestrictions();
  const [type, setType] = useState<VoucherType>(source?.type ?? 'journal');
  const [date, setDate] = useState<Dayjs | null>(dayjs(draft?.voucherDate ?? todayInIndia()));
  const [narration, setNarration] = useState(source?.narration ?? '');
  const [lines, setLines] = useState<LineDraft[]>(() => linesFrom(source, ledgers));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const amounts = lines.map((line) => ({
    debitPaise: rupeesToPaise(line.debit),
    creditPaise: rupeesToPaise(line.credit),
  }));
  // Unparseable amounts count as zero in the running totals.
  const counted = amounts.map((amount) => ({
    debitPaise: amount.debitPaise || 0,
    creditPaise: amount.creditPaise || 0,
  }));
  const totals = voucherTotals(counted);
  const canPost = offline
    ? canRolePostOffline(company.role)
    : can(company.role, 'accounting', 'post');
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
        // Saved as a draft but not posted: show the draft with the reason.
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

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <Stack spacing={3}>
          <Box>
            <Typography variant="overline" color="secondary" component="p">
              {company.legalName}
            </Typography>
            <Typography variant="h4" component="h1">
              {draft ? 'Edit draft voucher' : 'New voucher'}
            </Typography>
          </Box>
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
                value={type}
                onChange={(event) => setType(event.target.value as VoucherType)}
                sx={{ minWidth: 200 }}
              >
                {VOUCHER_TYPES.map((option) => (
                  <MenuItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuItem>
                ))}
              </TextField>
              <DatePicker
                label="Voucher date"
                value={date}
                onChange={setDate}
                format="DD/MM/YYYY"
                slotProps={{
                  textField: { error: Boolean(errors.voucherDate), helperText: errors.voucherDate },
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
          </Paper>

          <Paper variant="outlined">
            <Table aria-label="Voucher lines">
              <TableHead>
                <TableRow>
                  <TableCell sx={{ width: '50%' }}>Ledger</TableCell>
                  <TableCell align="right">Debit (₹)</TableCell>
                  <TableCell align="right">Credit (₹)</TableCell>
                  <TableCell aria-label="Actions" />
                </TableRow>
              </TableHead>
              <TableBody>
                {lines.map((line, index) => {
                  const n = index + 1;
                  const amountError = errors[`lines.${index}.amount`];
                  const required = line.ledger?.requiredDimensions ?? [];
                  const shown = DIMENSIONS.filter(
                    ({ value }) => options[value].length > 0 || required.includes(value),
                  );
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
                                  sx={{ minWidth: 240 }}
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
                                        },
                                      })
                                    }
                                    error={Boolean(error)}
                                    helperText={error}
                                    sx={{ minWidth: 200 }}
                                  >
                                    <MenuItem value="">
                                      <em>None</em>
                                    </MenuItem>
                                    {options[key].map((option) => (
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

          <VoucherTotals lines={counted} />

          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'flex-end' }}>
            <Button
              onClick={() =>
                navigate(
                  draft ? `/c/${company.id}/vouchers/${draft.id}` : `/c/${company.id}/vouchers`,
                )
              }
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" variant="outlined" disabled={saving || isOfflineReadOnly}>
              Save draft
            </Button>
            {canPost && (
              <Button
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
          </Stack>
        </Stack>
      </Box>
    </Container>
  );
}
