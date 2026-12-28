import { useState } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
} from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ReplayIcon from '@mui/icons-material/Replay';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  buildVoucherPartyBalanceSummaryLines,
  can,
  canRolePostOffline,
  checkOfflineVoucherRolePermission,
  dimensionLabel,
  formatBalance,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  voucherPartyBalanceMovementLabel,
  voucherPartyHeader,
  voucherTotals,
  voucherTypeLabel,
  VOUCHER_STATUS_LABELS,
  type AuditEntry,
  type CompanySummary,
  type DocumentTemplate,
  type Ledger,
  type LedgerGroup,
  type Voucher,
  type VoucherLink,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import { ApiError, deleteVoucher, postVoucher, reverseVoucher } from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { CancelAndFixDialog } from '../../components/CancelAndFixDialog';
import {
  DocumentFlowStepper,
  VOUCHER_LIFECYCLE_STEPS,
  type LinkedDocLink,
} from '../../components/DocumentFlowStepper';
import { PageBreadcrumbs } from '../../components/PageBreadcrumbs';
import { DocumentStatusChip } from '../../components/StatusChip';
import { PrintDocumentDialog } from '../../components/PrintDocumentDialog';
import { VoucherTotals } from './VoucherTotals';
import { PageHelpLine } from '../../components/PageHelpLine';
import { PeriodBillLockBanner } from '../../components/PeriodBillLockBanner';

export interface VoucherData {
  company: CompanySummary;
  voucher: Voucher;
  history: AuditEntry[];
  userId: string;
  ledgers: Ledger[];
  ledgerGroups: LedgerGroup[];
  offline: boolean;
  template?: DocumentTemplate | null;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';
const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : UNREACHABLE);

export function VoucherPage() {
  const data = useLoaderData() as VoucherData;
  // Following a reversal link loads another voucher into the same route; start it fresh.
  return <VoucherView key={data.voucher.id} {...data} />;
}

function VoucherView({
  company,
  voucher,
  history,
  ledgers,
  ledgerGroups,
  offline,
  template = null,
}: VoucherData) {
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const { isOfflinePostingBlocked, isOfflineReadOnly } = useOfflineRestrictions();
  const location = useLocation();
  const initial = location.state as { postError?: string; postErrorCode?: string } | null;
  const [error, setError] = useState<string | null>(initial?.postError ?? null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<'delete' | 'reverse' | 'cancelFix' | null>(null);
  const isDraft = voucher.status === 'draft';
  const isPosted = voucher.status === 'posted';
  const balanced = voucherTotals(voucher.lines).balanced;
  const vouchersPath = `/c/${company.id}/vouchers`;
  const allowed = (action: 'create' | 'edit' | 'post') => can(company.role, 'accounting', action);
  const ledgersById = new Map(ledgers.map((ledger) => [ledger.id, ledger]));
  const offlineRoleBlocker =
    offline && isDraft
      ? checkOfflineVoucherRolePermission(
          company.role,
          voucher.type,
          voucher.lines,
          ledgersById,
          ledgerGroups,
        )
      : null;
  const canPostHere = offline
    ? isDraft && canRolePostOffline(company.role)
    : isDraft && allowed('post');
  const isOwner = company.role === null;
  const isPeriodBillLockedForActor = Boolean(
    voucher.periodBillLock && !isOwner && voucher.periodBillLock.status !== 'unlocked',
  );
  const canReverse =
    !offline &&
    !isPeriodBillLockedForActor &&
    isPosted &&
    !voucher.reversalOf &&
    !voucher.reversedBy &&
    allowed('post');
  const headingText = isPosted ? (voucher.number ?? 'Posted voucher') : 'Draft voucher';
  const statusChipColor = isPosted ? 'success' : 'default';
  const partyHeader = voucherPartyHeader(voucher);
  const partyBalances = voucher.partyBalances ?? [];
  const partyBalanceSummaryLines = buildVoucherPartyBalanceSummaryLines(
    voucher,
    formatPaise,
    (paise) => formatBalance(paise, formatPaise),
  );

  async function post() {
    setBusy(true);
    setError(null);
    try {
      await postVoucher(company.id, voucher.id);
      navigate('.', { replace: true, state: null });
      await revalidator.revalidate();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const voucherActiveStep = isDraft ? 0 : 2;
  const voucherLinkedDocs: LinkedDocLink[] = [
    ...(voucher.sourceDocument
      ? [
          {
            label: voucher.sourceDocument.label,
            to: voucher.sourceDocument.viewPath,
          },
        ]
      : []),
    ...(voucher.reversalOf
      ? [
          {
            label: `Reverses ${voucher.reversalOf.number ?? 'voucher'}`,
            to: `${vouchersPath}/${voucher.reversalOf.id}`,
          },
        ]
      : []),
    ...(voucher.reversedBy
      ? [
          {
            label: `Reversed by ${voucher.reversedBy.number ?? 'voucher'}`,
            to: `${vouchersPath}/${voucher.reversedBy.id}`,
          },
        ]
      : []),
  ];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <PageBreadcrumbs
            items={[
              { label: 'Overview', to: `/c/${company.id}` },
              { label: 'Money In / Out & Journals', to: vouchersPath },
              { label: headingText },
            ]}
          />
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(vouchersPath)}
            sx={{ mb: 1 }}
          >
            Back to Money In / Out & Journals
          </Button>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { md: 'center' } }}
          >
            <Box>
              <Typography variant="overline" color="secondary" component="p">
                {company.legalName}
              </Typography>
              <Stack
                direction="row"
                spacing={1.5}
                useFlexGap
                sx={{ alignItems: 'center', flexWrap: 'wrap' }}
              >
                <Typography variant="h4" component="h1">
                  {headingText}
                </Typography>
                <DocumentStatusChip
                  ariaLabel="Status"
                  status={voucher.status}
                  label={VOUCHER_STATUS_LABELS[voucher.status]}
                  color={statusChipColor}
                />
              </Stack>
              <PageHelpLine />
            </Box>
            <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <PrintDocumentDialog
                company={company}
                documentType="voucher"
                documentId={voucher.id}
                documentTitle={`${voucherTypeLabel(voucher.type)} Voucher`}
                documentNumber={voucher.number ?? `DRAFT-${voucher.id.slice(0, 8)}`}
                documentDate={formatIsoDate(voucher.voucherDate)}
                statusLabel={VOUCHER_STATUS_LABELS[voucher.status]}
                partyLabel={partyHeader?.label}
                partyName={partyHeader?.name}
                narration={voucher.narration}
                template={template}
                metadata={[
                  { label: 'Voucher type', value: `${voucherTypeLabel(voucher.type)} voucher` },
                  ...(voucher.reversalOf?.number
                    ? [{ label: 'Reverses', value: voucher.reversalOf.number }]
                    : []),
                  ...(voucher.reversedBy?.number
                    ? [{ label: 'Reversed by', value: voucher.reversedBy.number }]
                    : []),
                ]}
                columns={[
                  { header: '#' },
                  { header: 'Ledger' },
                  { header: 'Party' },
                  { header: 'Dimensions' },
                  { header: 'Debit', align: 'right' },
                  { header: 'Credit', align: 'right' },
                ]}
                rows={voucher.lines.map((line) => [
                  String(line.lineNo),
                  line.ledgerName,
                  line.partyName ?? '—',
                  line.tags
                    .map(
                      (tag) =>
                        `${dimensionLabel(tag.dimension)}: ${tag.dimension === 'project' ? tag.name : tag.code}`,
                    )
                    .join(', ') || '—',
                  line.debitPaise ? formatPaise(line.debitPaise) : '—',
                  line.creditPaise ? formatPaise(line.creditPaise) : '—',
                ])}
                summaryLines={(() => {
                  const vTotals = voucherTotals(voucher.lines);
                  return [
                    { label: 'Total debit', value: formatPaise(vTotals.debit), bold: true },
                    { label: 'Total credit', value: formatPaise(vTotals.credit), bold: true },
                    {
                      label: 'Balance check',
                      value: vTotals.balanced
                        ? 'Balanced'
                        : `Difference ${formatPaise(vTotals.difference)}`,
                    },
                    ...partyBalanceSummaryLines,
                  ];
                })()}
                onExported={() => void revalidator.revalidate()}
              />
              {allowed('edit') && (
                <>
                  {(!voucher.sourceDocument || voucher.sourceDocument.deletable) && (
                    <Button
                      color="error"
                      onClick={() => setDialog('delete')}
                      disabled={busy || isOfflineReadOnly}
                    >
                      {isDraft ? 'Delete draft' : 'Delete voucher'}
                    </Button>
                  )}
                  {(!voucher.sourceDocument || voucher.sourceDocument.editPath) && (
                    <Button
                      variant="outlined"
                      onClick={() =>
                        navigate(
                          voucher.sourceDocument?.editPath ?? `${vouchersPath}/${voucher.id}/edit`,
                        )
                      }
                      disabled={busy || isOfflineReadOnly}
                    >
                      {isDraft
                        ? 'Edit draft'
                        : voucher.sourceDocument
                          ? `Edit ${voucher.sourceDocument.label}`
                          : 'Edit voucher'}
                    </Button>
                  )}
                </>
              )}
              {canPostHere && (
                <Button
                  variant="contained"
                  onClick={() => void post()}
                  disabled={
                    busy || !balanced || Boolean(offlineRoleBlocker) || isOfflinePostingBlocked
                  }
                >
                  Post voucher
                </Button>
              )}
              {voucher.reversedBy && allowed('create') && (
                <Button
                  variant="outlined"
                  disabled={isOfflineReadOnly}
                  onClick={() => navigate(`${vouchersPath}/new?copyOf=${voucher.id}`)}
                >
                  Create corrected copy
                </Button>
              )}
              {canReverse && (
                <>
                  <Button variant="outlined" color="warning" onClick={() => setDialog('reverse')}>
                    Reverse voucher
                  </Button>
                  <Button
                    variant="contained"
                    color="warning"
                    startIcon={<ReplayIcon />}
                    onClick={() => setDialog('cancelFix')}
                  >
                    Cancel &amp; Fix Entry
                  </Button>
                </>
              )}
            </Stack>
          </Stack>
        </Box>

        {error && <Alert severity="error">{error}</Alert>}
        {voucher.periodBillLock && (
          <PeriodBillLockBanner
            companyId={company.id}
            isOwner={isOwner}
            linkedLock={voucher.periodBillLock}
            disabled={isOfflineReadOnly}
            onUpdated={async (msg) => {
              await revalidator.revalidate();
              setNotice(msg);
            }}
          />
        )}
        {offlineRoleBlocker && <Alert severity="warning">{offlineRoleBlocker}</Alert>}
        <DocumentFlowStepper
          steps={VOUCHER_LIFECYCLE_STEPS}
          activeStep={voucherActiveStep}
          statusSummary={
            voucher.reversedBy
              ? `Reversed by ${voucher.reversedBy.number ?? 'another voucher'}.`
              : voucher.reversalOf
                ? `Confirmed reversal of ${voucher.reversalOf.number ?? 'original voucher'}.`
                : isDraft
                  ? 'Draft voucher — review the lines and confirm (post to accounts) when ready.'
                  : 'Confirmed (Posted to accounts) and included in ledger balances.'
          }
          nextAction={
            canPostHere ? (
              <Button
                variant="contained"
                size="small"
                onClick={() => void post()}
                disabled={
                  busy || !balanced || Boolean(offlineRoleBlocker) || isOfflinePostingBlocked
                }
              >
                Confirm (Post to accounts)
              </Button>
            ) : voucher.reversedBy && allowed('create') ? (
              <Button
                variant="outlined"
                size="small"
                disabled={isOfflineReadOnly}
                onClick={() => navigate(`${vouchersPath}/new?copyOf=${voucher.id}`)}
              >
                Open corrected copy
              </Button>
            ) : undefined
          }
          linkedDocs={voucherLinkedDocs}
        />
        {isPosted && (
          <Alert severity="info" role="note" aria-label="Read only">
            Posted vouchers are read-only. To correct one, reverse it and post a corrected copy.
          </Alert>
        )}
        {voucher.reversalOf && (
          <LinkNote label="Reverses" company={company} link={voucher.reversalOf}>
            This voucher reverses
          </LinkNote>
        )}
        {voucher.reversedBy && (
          <LinkNote label="Reversed by" company={company} link={voucher.reversedBy}>
            This voucher was reversed by
          </LinkNote>
        )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 2, sm: 6 }}>
            <Detail label="Type" value={voucherTypeLabel(voucher.type)} />
            <Detail label="Date" value={formatIsoDate(voucher.voucherDate)} />
            <Detail label="Narration" value={voucher.narration || '—'} />
          </Stack>
        </Paper>

        <Paper variant="outlined">
          <TableContainer>
            <Table aria-label="Voucher lines">
              <TableHead>
                <TableRow>
                  <TableCell>Ledger</TableCell>
                  <TableCell>Party</TableCell>
                  <TableCell>Dimensions</TableCell>
                  <TableCell align="right">Debit</TableCell>
                  <TableCell align="right">Credit</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {voucher.lines.map((line) => (
                  <TableRow key={line.lineNo}>
                    <TableCell>{line.ledgerName}</TableCell>
                    <TableCell>{line.partyName ?? ''}</TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
                        {line.tags.map((tag) => (
                          <Chip
                            key={tag.dimension}
                            size="small"
                            variant="outlined"
                            label={`${dimensionLabel(tag.dimension)}: ${tag.dimension === 'project' ? tag.name : tag.code}`}
                            title={tag.name}
                          />
                        ))}
                      </Stack>
                    </TableCell>
                    <TableCell align="right">
                      {line.debitPaise ? formatPaise(line.debitPaise) : ''}
                    </TableCell>
                    <TableCell align="right">
                      {line.creditPaise ? formatPaise(line.creditPaise) : ''}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>

        <VoucherTotals lines={voucher.lines} />

        {partyBalances.length > 0 && (
          <Paper
            variant="outlined"
            sx={{ p: 2.5 }}
            component="section"
            aria-label="Party balance summary"
          >
            <Stack spacing={1.5}>
              <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700 }}>
                Party balance summary
              </Typography>
              <TableContainer>
                <Table size="small" aria-label="Party balance breakdown">
                  <TableHead>
                    <TableRow sx={{ bgcolor: 'action.hover' }}>
                      <TableCell>Party</TableCell>
                      <TableCell align="right">Old balance</TableCell>
                      <TableCell align="right">
                        {voucher.type === 'payment' ? 'Paid / movement' : 'Received / movement'}
                      </TableCell>
                      <TableCell align="right">Total new balance</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {partyBalances.map((balance) => {
                      const moveLabel = voucherPartyBalanceMovementLabel(
                        voucher.type,
                        balance,
                        Boolean(voucher.reversalOf),
                      );
                      const movementAmount = Math.abs(
                        balance.voucherDebitPaise - balance.voucherCreditPaise,
                      );
                      return (
                        <TableRow key={`${balance.partyId}:${balance.side}`}>
                          <TableCell>
                            {partyBalances.some(
                              (other) =>
                                other.partyId === balance.partyId && other.side !== balance.side,
                            )
                              ? `${balance.partyName} (${balance.side === 'receivable' ? 'Receivable' : 'Payable'})`
                              : balance.partyName}
                          </TableCell>
                          <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                            {formatBalance(balance.oldBalancePaise, formatPaise)}
                          </TableCell>
                          <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                            {moveLabel}: {formatPaise(movementAmount)}
                          </TableCell>
                          <TableCell
                            align="right"
                            sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                          >
                            {formatBalance(balance.newBalancePaise, formatPaise)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            </Stack>
          </Paper>
        )}

        <RecordHistory entries={history} />
      </Stack>

      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={() => setNotice(null)}
        message={notice}
      />

      {dialog === 'delete' && (
        <DeleteDraftDialog
          isPosted={!isDraft}
          voucherLabel={voucher.number ?? 'this voucher'}
          sourceLabel={voucher.sourceDocument?.label ?? null}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await deleteVoucher(company.id, voucher.id, {
              cascade: Boolean(voucher.sourceDocument || voucher.reversalOf),
            });
            navigate(vouchersPath, { replace: true });
          }}
        />
      )}
      {dialog === 'reverse' && (
        <ReverseDialog
          company={company}
          voucher={voucher}
          onClose={() => setDialog(null)}
          onReversed={(reversal) => navigate(`${vouchersPath}/${reversal.id}`)}
        />
      )}
      {voucher.number && (
        <CancelAndFixDialog
          open={dialog === 'cancelFix'}
          companyId={company.id}
          documentLabel={`Voucher ${voucher.number}`}
          voucherId={voucher.id}
          voucherNumber={voucher.number}
          onClose={() => setDialog(null)}
          onCompleted={(reversal, openCopy) => {
            setDialog(null);
            if (openCopy) {
              navigate(`${vouchersPath}/new?copyOf=${voucher.id}`, {
                state: {
                  notice: `Cancelled ${voucher.number} with reversal ${reversal.number}.`,
                },
              });
            } else {
              navigate(`${vouchersPath}/${reversal.id}`);
            }
          }}
        />
      )}
    </Container>
  );
}

function LinkNote({
  label,
  company,
  link,
  children,
}: {
  label: string;
  company: CompanySummary;
  link: VoucherLink;
  children: string;
}) {
  return (
    <Alert severity="warning" role="note" aria-label={label}>
      {children}{' '}
      <Link component={RouterLink} to={`/c/${company.id}/vouchers/${link.id}`}>
        {link.number ?? 'a draft voucher'}
      </Link>
      .
    </Alert>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <Box>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography aria-label={label}>{value}</Typography>
    </Box>
  );
}

function DeleteDraftDialog({
  isPosted = false,
  voucherLabel = 'this voucher',
  sourceLabel = null,
  onClose,
  onConfirm,
}: {
  isPosted?: boolean;
  voucherLabel?: string;
  sourceLabel?: string | null;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onClose={onClose} aria-labelledby="delete-draft-title">
      <DialogTitle id="delete-draft-title">
        {sourceLabel
          ? `Permanently delete ${sourceLabel}?`
          : isPosted
            ? `Delete posted voucher ${voucherLabel}?`
            : 'Delete draft voucher?'}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {error && <Alert severity="error">{error}</Alert>}
          <DialogContentText>
            {sourceLabel
              ? `This permanently removes ${sourceLabel} and its posted accounting voucher (${voucherLabel}) from ledgers and reports. Entries with settlements, in closed periods, or matched in bank reconciliation are protected. An audit log entry is kept.`
              : isPosted
                ? 'This permanently removes this posted voucher (and any paired reversal) from ledgers and reports. An audit log entry is kept.'
                : 'The draft and its lines are removed. Its history is kept.'}
          </DialogContentText>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          color="error"
          variant="contained"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
            } catch (err) {
              setError(messageOf(err));
              setBusy(false);
            }
          }}
        >
          {isPosted ? 'Delete voucher' : 'Delete draft'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function ReverseDialog({
  company,
  voucher,
  onClose,
  onReversed,
}: {
  company: CompanySummary;
  voucher: Voucher;
  onClose: () => void;
  onReversed: (reversal: Voucher) => void;
}) {
  const [date, setDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function reverse() {
    setBusy(true);
    setErrors({});
    try {
      onReversed(
        await reverseVoucher(company.id, voucher.id, {
          reversalDate: date?.isValid() ? date.format('YYYY-MM-DD') : '',
          reason: reason.trim(),
        }),
      );
    } catch (err) {
      setErrors({
        ...(err instanceof ApiError ? err.fieldErrors : {}),
        form: messageOf(err),
      });
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} aria-labelledby="reverse-title" fullWidth maxWidth="sm">
      <DialogTitle id="reverse-title">Reverse voucher {voucher.number}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            A new {voucherTypeLabel(voucher.type).toLowerCase()} voucher is posted with the debits
            and credits swapped. This voucher stays as it is.
          </DialogContentText>
          <DatePicker
            label="Reversal date"
            value={date}
            onChange={setDate}
            format="DD/MM/YYYY"
            slotProps={{
              textField: { error: Boolean(errors.reversalDate), helperText: errors.reversalDate },
            }}
          />
          <TextField
            label="Reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            error={Boolean(errors.reason)}
            helperText={errors.reason ?? 'Shown in the reversal narration.'}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" color="warning" onClick={() => void reverse()} disabled={busy}>
          Reverse voucher
        </Button>
      </DialogActions>
    </Dialog>
  );
}
