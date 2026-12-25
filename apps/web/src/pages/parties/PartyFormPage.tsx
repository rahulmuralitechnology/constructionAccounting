import { useState, type FormEvent, type ReactNode } from 'react';
import { Link as RouterLink, useLoaderData, useLocation, useNavigate } from 'react-router';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField, { type TextFieldProps } from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import {
  can,
  defaultOpeningBalanceType,
  describeDuplicate,
  employeeGradeLabel,
  EMPTY_PARTY,
  INDIAN_STATES,
  normalizePartyInput,
  OPENING_BALANCE_TYPES,
  PARTY_TYPES,
  permittedMethodsLabel,
  rupeesToPaise,
  sortEmployeeGrades,
  validateParty,
  validatePartyOpeningBalance,
  type AuditEntry,
  type CompanySummary,
  type EmployeeAdvanceSummary,
  type EmployeeGrade,
  type EmployeeReimbursementSummary,
  type NettingSummary,
  type OpeningBalanceType,
  type Party,
  type PartyCreateFieldErrors,
  type PartyCreateInput,
  type PartyDuplicate,
  type PartyInput,
  type PartyLedger,
  type PartyType,
  type PayableClaim,
  type StoredDocument,
  type TaxCode,
  type TdsSectionConfig,
  // taxCodeLabel,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  checkPartyDuplicates,
  createParty,
  setPartyActive,
  updateParty,
  deleteParty,
} from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
// import { mergeTdsSectionOptions } from '../tax/tdsUtils';
import { PartyDocuments } from './PartyDocuments';
import { EmployeeAdvancesSection } from './EmployeeAdvancesSection';
import { EmployeeReimbursementsSection } from './EmployeeReimbursementsSection';
import { PartyLedgerSection } from './PartyLedgerSection';
import { PartyNettingsSection } from './PartyNettingsSection';
import { FormStepBadge } from '../../components/FormStepBadge';
import { PageHelpLine } from '../../components/PageHelpLine';
import { PlainMoneySummary } from '../../components/PlainMoneySummary';

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export interface PartyData {
  company: CompanySummary;
  /** Null when creating a party. */
  party: Party | null;
  history: AuditEntry[];
  /** Null when creating a party. */
  ledger: PartyLedger | null;
  /** Payable/receivable netting documents recorded for this party. */
  nettings: NettingSummary[];
  /** Employee advances issued to this party when `party.type === 'employee'`. */
  advances: EmployeeAdvanceSummary[];
  /** Open out-of-pocket TA/DA claims payable to this employee. */
  payableClaims: PayableClaim[];
  /** Employee reimbursements paid to this party when `party.type === 'employee'`. */
  reimbursements: EmployeeReimbursementSummary[];
  /** Null when the viewer may not see party documents. */
  documents: StoredDocument[] | null;
  /** Configured employee TA/DA grades for this company. */
  grades: EmployeeGrade[];
  /** Configured tax codes for this company. */
  taxCodes: TaxCode[];
  /** Configured TDS sections for this company. */
  tdsSections?: TdsSectionConfig[];
}

type TextKey = Exclude<
  keyof PartyInput,
  | 'type'
  | 'paymentTermsDays'
  | 'creditLimitPaise'
  | 'gradeId'
  | 'defaultTaxCodeId'
  | 'defaultTdsSection'
>;

interface FormValues extends Record<TextKey, string> {
  type: PartyType;
  paymentTermsDays: string;
  creditLimit: string;
  gradeId: string;
  defaultTaxCodeId: string;
  defaultTdsSection: string;
}

function toValues(party: PartyInput): FormValues {
  return {
    ...party,
    paymentTermsDays: party.paymentTermsDays === null ? '' : String(party.paymentTermsDays),
    creditLimit: party.creditLimitPaise === null ? '' : (party.creditLimitPaise / 100).toFixed(2),
    gradeId: party.gradeId ?? '',
    defaultTaxCodeId: party.defaultTaxCodeId ?? '',
    defaultTdsSection: party.defaultTdsSection ?? '',
  };
}

function toInput(values: FormValues): PartyInput {
  const { creditLimit, paymentTermsDays, gradeId, defaultTaxCodeId, defaultTdsSection, ...rest } =
    values;
  return normalizePartyInput({
    ...rest,
    paymentTermsDays: paymentTermsDays.trim() ? Number(paymentTermsDays) : null,
    creditLimitPaise: creditLimit.trim() ? rupeesToPaise(creditLimit) : null,
    gradeId: values.type === 'employee' && gradeId.trim() ? gradeId.trim() : null,
    defaultTaxCodeId: defaultTaxCodeId.trim() || null,
    defaultTdsSection: defaultTdsSection.trim() || null,
  });
}

function Section({
  step,
  title,
  subtitle,
  optional,
  children,
}: {
  step: number;
  title: string;
  subtitle?: string;
  optional?: boolean;
  children: ReactNode;
}) {
  return (
    <Paper variant="outlined" sx={{ p: 3 }}>
      <Box sx={{ mb: 2.5 }}>
        <FormStepBadge step={step} title={title} subtitle={subtitle} optional={optional} />
      </Box>
      <Grid container spacing={2}>
        {children}
      </Grid>
    </Paper>
  );
}

export function PartyFormPage() {
  const data = useLoaderData() as PartyData;
  return <PartyForm key={data.party?.id ?? 'new'} {...data} />;
}

function PartyForm({
  company,
  party: loaded,
  history,
  ledger,
  nettings,
  advances,
  payableClaims,
  reimbursements,
  documents,
  grades,
}: PartyData) {
  const navigate = useNavigate();
  const location = useLocation();
  const initialOpeningPaise = loaded?.openingBalancePaise ?? 0;
  const [party, setParty] = useState(loaded);
  const [values, setValues] = useState<FormValues>(toValues(loaded ?? EMPTY_PARTY));
  const [openingBalance, setOpeningBalance] = useState(() => {
    if (!initialOpeningPaise) return '';
    const abs = Math.abs(initialOpeningPaise);
    return abs % 100 === 0 ? String(abs / 100) : (abs / 100).toFixed(2);
  });
  const [openingBalanceDate, setOpeningBalanceDate] = useState('');
  const [openingBalanceType, setOpeningBalanceType] = useState<OpeningBalanceType>(() =>
    initialOpeningPaise < 0
      ? 'credit'
      : initialOpeningPaise > 0
        ? 'debit'
        : defaultOpeningBalanceType((loaded ?? EMPTY_PARTY).type),
  );
  const [openingBalanceTypeTouched, setOpeningBalanceTypeTouched] = useState(false);
  const [errors, setErrors] = useState<PartyCreateFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [duplicates, setDuplicates] = useState<PartyDuplicate[]>([]);
  const [notice, setNotice] = useState<string | null>(
    (location.state as { created?: boolean } | null)?.created ? 'Party created.' : null,
  );

  const isNew = !party;
  const { isOfflinePostingBlocked, isOfflineReadOnly } = useOfflineRestrictions();
  const canEdit = can(company.role, 'accounting', isNew ? 'create' : 'edit');
  const editable = canEdit && !isOfflineReadOnly;
  const listPath = `/c/${company.id}/parties`;
  const availableGrades = sortEmployeeGrades(
    grades.filter((grade) => grade.active || grade.id === values.gradeId),
  );
  // const tdsSectionOptions = mergeTdsSectionOptions(tdsSections, values.defaultTdsSection);

  function field(name: TextKey | 'paymentTermsDays', label: string, props: TextFieldProps = {}) {
    return (
      <TextField
        fullWidth
        {...props}
        label={label}
        name={name}
        value={values[name]}
        disabled={!editable}
        onChange={(event) => {
          setValues((current) => ({ ...current, [name]: event.target.value }));
          setErrors((current) => ({ ...current, [name]: undefined }));
        }}
        error={Boolean(errors[name])}
        helperText={errors[name] ?? props.helperText}
      />
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(false);
  }

  async function save(allowDuplicate: boolean) {
    const input = toInput(values);
    const openingBalancePaise = openingBalance.trim() ? rupeesToPaise(openingBalance) : 0;
    const currentOpeningSigned = party?.openingBalancePaise ?? 0;
    const nextOpeningSigned =
      openingBalancePaise === 0
        ? 0
        : openingBalanceType === 'credit'
          ? -openingBalancePaise
          : openingBalancePaise;
    const openingChanged = isNew ? openingBalancePaise > 0 : nextOpeningSigned !== currentOpeningSigned;
    const problems: PartyCreateFieldErrors = {
      ...validateParty(input),
      ...(isNew || openingChanged
        ? validatePartyOpeningBalance({ openingBalancePaise, openingBalanceType })
        : {}),
    };
    setErrors(problems);
    setDuplicates([]);
    if (Object.keys(problems).length > 0) {
      setFormError('Check the highlighted fields.');
      return;
    }
    setSaving(true);
    setFormError(null);
    const lookup = { name: input.name, pan: input.pan, gstin: input.gstin, phone: input.phone };
    try {
      if (!allowDuplicate) {
        const found = await checkPartyDuplicates(company.id, { ...lookup, excludeId: party?.id });
        if (found.length > 0) {
          setDuplicates(found);
          return;
        }
      }
      if (isNew) {
        const payload: PartyCreateInput = {
          ...input,
          openingBalancePaise,
          openingBalanceType,
          ...(openingBalanceDate ? { openingBalanceDate } : {}),
        };
        const created = await createParty(company.id, payload, allowDuplicate);
        navigate(`${listPath}/${created.id}`, { replace: true, state: { created: true } });
        return;
      }
      const updatePayload: PartyCreateInput = openingChanged
        ? {
            ...input,
            openingBalancePaise,
            openingBalanceType,
            ...(openingBalanceDate ? { openingBalanceDate } : {}),
          }
        : input;
      const saved = await updateParty(company.id, party.id, updatePayload, allowDuplicate);
      setParty(saved);
      setValues(toValues(saved));
      if (saved.openingBalancePaise !== undefined) {
        const savedOpening = saved.openingBalancePaise;
        setOpeningBalance(() => {
          if (!savedOpening) return '';
          const abs = Math.abs(savedOpening);
          return abs % 100 === 0 ? String(abs / 100) : (abs / 100).toFixed(2);
        });
        setOpeningBalanceType(
          savedOpening < 0
            ? 'credit'
            : savedOpening > 0
              ? 'debit'
              : defaultOpeningBalanceType(saved.type),
        );
      }
      navigate('.', { replace: true });
      setNotice('Party details saved.');
    } catch (error) {
      if (error instanceof ApiError && error.code === 'POSSIBLE_DUPLICATE') {
        setDuplicates(
          await checkPartyDuplicates(company.id, { ...lookup, excludeId: party?.id }).catch(
            () => [],
          ),
        );
        setFormError(error.message);
      } else if (error instanceof ApiError) {
        setErrors(error.fieldErrors as PartyCreateFieldErrors);
        setFormError(error.message);
      } else {
        setFormError(UNREACHABLE);
      }
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(active: boolean) {
    if (!party) return;
    setConfirmDeactivate(false);
    setSaving(true);
    setFormError(null);
    try {
      setParty(await setPartyActive(company.id, party.id, active));
      navigate('.', { replace: true });
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : UNREACHABLE);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!party) return;
    setSaving(true);
    setFormError(null);
    try {
      await deleteParty(company.id, party.id);
      navigate(listPath, { replace: true });
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : UNREACHABLE);
      setSaving(false);
      setConfirmDelete(false);
    }
  }


  return (
    <Container component="main" maxWidth={party ? 'xl' : 'md'} sx={{ py: 4 }}>
      <Stack component="form" spacing={3} onSubmit={handleSubmit} noValidate>
        <Box>
          <Button startIcon={<ArrowBackIcon />} onClick={() => navigate(listPath)} sx={{ mb: 1 }}>
            All contacts
          </Button>
          <Typography variant="overline" color="secondary" component="p">
            {company.legalName}
          </Typography>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <Typography variant="h4" component="h1">
              {isNew ? 'New contact' : party.name}
            </Typography>
            {party && (
              <>
                <Chip
                  label={party.active ? 'Active' : 'Inactive'}
                  color={party.active ? 'success' : 'default'}
                  size="small"
                  aria-label="Contact status"
                />
                <Chip
                  label={party.type === 'customer' ? 'This company only' : 'All companies'}
                  variant="outlined"
                  size="small"
                  aria-label="Contact scope"
                />
              </>
            )}
          </Stack>
          <PageHelpLine />
        </Box>

        {party && !party.active && (
          <Alert
            severity="warning"
            action={
              canEdit && (
                <Button
                  color="inherit"
                  size="small"
                  disabled={saving || isOfflineReadOnly}
                  onClick={() => changeStatus(true)}
                >
                  Reactivate
                </Button>
              )
            }
          >
            This contact is inactive. Its records are kept, but it cannot be chosen on new documents.
          </Alert>
        )}
        {formError && <Alert severity="error">{formError}</Alert>}
        {duplicates.length > 0 && (
          <Alert
            severity="warning"
            aria-label="Possible duplicate"
            action={
              <Stack spacing={1}>
                <Button
                  color="inherit"
                  size="small"
                  disabled={saving || isOfflineReadOnly}
                  onClick={() => void save(true)}
                >
                  {isNew ? 'Create anyway' : 'Save anyway'}
                </Button>
                <Button color="inherit" size="small" onClick={() => setDuplicates([])}>
                  Keep editing
                </Button>
              </Stack>
            }
          >
            <AlertTitle>Possible duplicate</AlertTitle>
            This looks like a contact that already exists. Check before saving:
            <Box component="ul" sx={{ my: 1, pl: 2.5 }}>
              {duplicates.map((duplicate) => (
                <li key={duplicate.id}>
                  <Link component={RouterLink} to={`${listPath}/${duplicate.id}`}>
                    {describeDuplicate(duplicate)}
                  </Link>
                  {!duplicate.active && ' — inactive'}
                </li>
              ))}
            </Box>
          </Alert>
        )}

        {isNew && editable && (
          <PlainMoneySummary>
            Only Step 1 (Name and Type) is required to save. Everything else is optional and can be
            added anytime later.
          </PlainMoneySummary>
        )}

        <Section
          step={1}
          title="Basic details"
          subtitle="Only Name and Type are required to save this contact."
        >
          <Grid size={12}>{field('name', 'Contact name', { required: true })}</Grid>
          <Grid size={{ xs: 12, sm: isNew ? 5 : 6 }}>
            <TextField
              select
              fullWidth
              required
              label="Contact type"
              name="type"
              value={values.type}
              disabled={!editable}
              onChange={(event) => {
                const nextType = event.target.value as PartyType;
                setValues((current) => ({
                  ...current,
                  type: nextType,
                  gradeId: nextType === 'employee' ? current.gradeId : '',
                }));
                if (isNew && !openingBalanceTypeTouched) {
                  setOpeningBalanceType(defaultOpeningBalanceType(nextType));
                }
              }}
              error={Boolean(errors.type)}
              helperText={
                errors.type ??
                (values.type === 'customer'
                  ? 'Clients are accessible only in this company.'
                  : 'Accessible across all companies.')
              }
            >
              {PARTY_TYPES.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            <TextField
              fullWidth
              label="Opening balance (₹)"
              name="openingBalance"
              value={openingBalance}
              disabled={!editable || isOfflinePostingBlocked}
              placeholder="0.00"
              onChange={(event) => {
                setOpeningBalance(event.target.value);
                setErrors((current) => ({ ...current, openingBalancePaise: undefined }));
              }}
              error={Boolean(errors.openingBalancePaise)}
              helperText={
                errors.openingBalancePaise ??
                (isOfflinePostingBlocked
                  ? 'Reconnect to set or edit opening balance.'
                  : 'Optional. Defaults to ₹0.00.')
              }
              slotProps={{
                htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
              }}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 3 }}>
            <TextField
              select
              fullWidth
              label="Balance type"
              name="openingBalanceType"
              value={openingBalanceType}
              disabled={!editable || isOfflinePostingBlocked}
              onChange={(event) => {
                setOpeningBalanceType(event.target.value as OpeningBalanceType);
                setOpeningBalanceTypeTouched(true);
                setErrors((current) => ({ ...current, openingBalanceType: undefined }));
              }}
              error={Boolean(errors.openingBalanceType)}
              helperText={
                errors.openingBalanceType ??
                (openingBalanceType === 'debit'
                  ? 'Contact owes you (Dr)'
                  : 'You owe contact (Cr)')
              }
            >
              {OPENING_BALANCE_TYPES.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, sm: 4 }}>
            <TextField
              fullWidth
              type="date"
              label="Opening balance date"
              name="openingBalanceDate"
              value={openingBalanceDate}
              disabled={!editable || isOfflinePostingBlocked}
              onChange={(event) => setOpeningBalanceDate(event.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
              helperText="Optional. Defaults to financial year start."
            />
          </Grid>
          {values.type === 'employee' && (
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField
                select
                fullWidth
                label="Travel grade"
                name="gradeId"
                value={values.gradeId}
                disabled={!editable}
                onChange={(event) => {
                  setValues((current) => ({ ...current, gradeId: event.target.value }));
                  setErrors((current) => ({ ...current, gradeId: undefined }));
                }}
                error={Boolean(errors.gradeId)}
                helperText={
                  errors.gradeId ??
                  'Sets per-km rate, daily allowance, and permitted TA/DA claim methods.'
                }
              >
                <MenuItem value="">
                  <em>No grade (actual bills only)</em>
                </MenuItem>
                {availableGrades.map((grade) => (
                  <MenuItem key={grade.id} value={grade.id}>
                    {employeeGradeLabel(grade)} — {permittedMethodsLabel(grade)}
                    {!grade.active ? ' (inactive)' : ''}
                  </MenuItem>
                ))}
              </TextField>
            </Grid>
          )}
        </Section>

        <Section
          step={2}
          title="Contact & address"
          optional
          subtitle="Phone, email, and address printed on bills, invoices, and statements."
        >
          <Grid size={{ xs: 12, sm: 4 }}>{field('contactName', 'Contact person')}</Grid>
          <Grid size={{ xs: 12, sm: 4 }}>{field('phone', 'Phone', { type: 'tel' })}</Grid>
          <Grid size={{ xs: 12, sm: 4 }}>{field('email', 'Email', { type: 'email' })}</Grid>
          <Grid size={12}>{field('address', 'Address', { multiline: true, minRows: 2 })}</Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            {field('stateCode', 'State', {
              select: true,
              children: [
                <MenuItem key="" value="">
                  <em>Not set</em>
                </MenuItem>,
                ...INDIAN_STATES.map((state) => (
                  <MenuItem key={state.code} value={state.code}>
                    {state.name}
                  </MenuItem>
                )),
              ],
            })}
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            {field('pincode', 'PIN code', {
              slotProps: { htmlInput: { inputMode: 'numeric', maxLength: 6 } },
            })}
          </Grid>
        </Section>

        {/* Tax details (GST & TDS) hidden while tax is disabled */}

        <Section
          step={3}
          title="Payment terms & credit limit"
          optional
          subtitle="Auto-fills due dates on new bills and invoices."
        >
          <Grid size={{ xs: 12, sm: 6 }}>
            {field('paymentTermsDays', 'Payment terms (days)', {
              helperText: 'Leave blank if no terms are agreed; 0 means due immediately.',
              slotProps: { htmlInput: { inputMode: 'numeric' } },
            })}
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <TextField
              fullWidth
              label="Credit limit (₹)"
              name="creditLimit"
              value={values.creditLimit}
              disabled={!editable}
              onChange={(event) => {
                setValues((current) => ({ ...current, creditLimit: event.target.value }));
                setErrors((current) => ({ ...current, creditLimitPaise: undefined }));
              }}
              error={Boolean(errors.creditLimitPaise)}
              helperText={errors.creditLimitPaise ?? 'Leave blank if no credit limit is used.'}
              slotProps={{ htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } } }}
            />
          </Grid>
        </Section>

        {canEdit && (
          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'space-between' }}>
            <Stack direction="row" spacing={1.5}>
              <Button type="submit" variant="contained" disabled={saving || isOfflineReadOnly}>
                {isNew ? 'Create party' : 'Save changes'}
              </Button>
              <Button onClick={() => navigate(listPath)} disabled={saving}>
                Cancel
              </Button>
            </Stack>
            {party && (
              <Stack direction="row" spacing={1}>
                {party.active && (
                  <Button
                    color="warning"
                    onClick={() => setConfirmDeactivate(true)}
                    disabled={saving || isOfflineReadOnly}
                  >
                    Deactivate party
                  </Button>
                )}
                <Button
                  color="error"
                  variant="outlined"
                  startIcon={<DeleteOutlineIcon />}
                  onClick={() => setConfirmDelete(true)}
                  disabled={saving || isOfflineReadOnly}
                >
                  Delete party
                </Button>
              </Stack>
            )}
          </Stack>
        )}
      </Stack>

      {party && party.type === 'employee' && (
        <Box sx={{ mt: 3 }}>
          <EmployeeAdvancesSection
            companyId={company.id}
            partyId={party.id}
            partyActive={party.active}
            canIssue={!isOfflinePostingBlocked && can(company.role, 'accounting', 'post')}
            advances={advances}
          />
        </Box>
      )}
      {party && party.type === 'employee' && (
        <Box sx={{ mt: 3 }}>
          <EmployeeReimbursementsSection
            companyId={company.id}
            partyId={party.id}
            partyActive={party.active}
            canPay={!isOfflinePostingBlocked && can(company.role, 'accounting', 'post')}
            payableClaims={payableClaims}
            reimbursements={reimbursements}
          />
        </Box>
      )}
      {party && ledger && (
        <Box sx={{ mt: 3 }}>
          <PartyLedgerSection company={company} party={party} ledger={ledger} />
        </Box>
      )}
      {party && (
        <Box sx={{ mt: 3 }}>
          <PartyNettingsSection
            companyId={company.id}
            partyId={party.id}
            partyActive={party.active}
            canCreate={!isOfflineReadOnly && can(company.role, 'accounting', 'create')}
            nettings={nettings}
          />
        </Box>
      )}
      {party && documents && (
        <Box sx={{ mt: 3 }}>
          <PartyDocuments
            companyId={company.id}
            partyId={party.id}
            documents={documents}
            canUpload={can(company.role, 'documents', 'create')}
          />
        </Box>
      )}
      {party && (
        <Box sx={{ mt: 3 }}>
          <RecordHistory entries={history} />
        </Box>
      )}

      <Dialog open={confirmDeactivate} onClose={() => setConfirmDeactivate(false)}>
        <DialogTitle>Deactivate {party?.name}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Its records and history are kept, but it cannot be chosen on new documents until it is
            reactivated.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDeactivate(false)}>Cancel</Button>
          <Button color="error" variant="contained" onClick={() => changeStatus(false)}>
            Deactivate
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={confirmDelete}
        onClose={() => !saving && setConfirmDelete(false)}
        aria-labelledby="delete-party-title"
      >
        <DialogTitle id="delete-party-title">Delete {party?.name}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Permanently deletes this contact along with any standalone opening-balance or manual
            journal entries (if it has no invoices, bills, payments, receipts, or project records).
            If it has linked business documents, deactivate it instead.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDelete(false)} disabled={saving}>
            Cancel
          </Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => void handleDelete()}
            disabled={saving}
          >
            {saving ? 'Deleting…' : 'Delete party'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={notice !== null}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}
