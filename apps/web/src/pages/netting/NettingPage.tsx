import { useState } from 'react';
import {
  Link as RouterLink,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
} from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import EditIcon from '@mui/icons-material/Edit';
import PostAddIcon from '@mui/icons-material/PostAdd';
import SendIcon from '@mui/icons-material/Send';
import {
  can,
  formatIsoDate,
  formatPaise,
  NETTING_STATUS_LABELS,
  type AuditEntry,
  type CompanySummary,
  type Netting,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import { ApiError, postNetting, submitNetting } from '../../api';
import { DocumentStatusChip } from '../../components/StatusChip';
import { ApprovalPanel } from '../approvals/ApprovalPanel';
import { EditRequestPanel } from '../approvals/EditRequestPanel';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface NettingData {
  company: CompanySummary;
  netting: Netting;
  history: AuditEntry[];
  userId: string;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body1" aria-label={label}>
        {value}
      </Typography>
    </Grid>
  );
}

export function NettingPage() {
  const { company, netting, history, userId } = useLoaderData() as NettingData;
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const location = useLocation();
  const [notice, setNotice] = useState<string | null>(
    (location.state as { notice?: string } | null)?.notice ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [posting, setPosting] = useState(false);

  const nettingsPath = `/c/${company.id}/netting`;
  const returned =
    netting.status === 'draft' && netting.approval?.status === 'returned'
      ? netting.approval.events.at(-1)
      : undefined;

  const payableHref =
    netting.payable.source === 'bill' && netting.payable.billId
      ? `/c/${company.id}/bills/${netting.payable.billId}`
      : `/c/${company.id}/vouchers/${netting.payable.voucherId}`;

  const receivableHref =
    netting.receivable.source === 'invoice' && netting.receivable.invoiceId
      ? `/c/${company.id}/invoices/${netting.receivable.invoiceId}`
      : `/c/${company.id}/vouchers/${netting.receivable.voucherId}`;

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      await submitNetting(company.id, netting.id);
      await revalidator.revalidate();
      setNotice('Submitted for approval.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : UNREACHABLE);
    } finally {
      setSubmitting(false);
    }
  }

  async function post() {
    setPosting(true);
    setError(null);
    try {
      const posted = await postNetting(company.id, netting.id);
      await revalidator.revalidate();
      setNotice(`Netting posted as voucher ${posted.voucher?.number ?? ''}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : UNREACHABLE);
    } finally {
      setPosting(false);
    }
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(nettingsPath)}
            sx={{ mb: 1 }}
          >
            All mutual balance adjustments
          </Button>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Box>
              <Typography variant="overline" color="secondary" component="p">
                {company.legalName}
              </Typography>
              <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="h4" component="h1">
                  Balance adjustment {netting.nettingNumber}
                </Typography>
                <DocumentStatusChip
                  ariaLabel="Netting status"
                  status={netting.status}
                  label={NETTING_STATUS_LABELS[netting.status]}
                />
              </Stack>
              <PageHelpLine />
            </Box>
            {netting.status === 'approved' && can(company.role, 'accounting', 'post') && (
              <Button
                variant="contained"
                startIcon={<PostAddIcon />}
                disabled={posting}
                onClick={() => void post()}
              >
                Post netting
              </Button>
            )}
            {(netting.status === 'draft' || netting.status === 'rejected') && (
              <Stack direction="row" spacing={1.5}>
                {can(company.role, 'accounting', 'edit') && (
                  <Button
                    variant="outlined"
                    startIcon={<EditIcon />}
                    onClick={() => navigate(`${nettingsPath}/${netting.id}/edit`)}
                  >
                    Edit netting
                  </Button>
                )}
                {can(company.role, 'accounting', 'create') && (
                  <Button
                    variant="contained"
                    startIcon={<SendIcon />}
                    disabled={submitting}
                    onClick={() => void submit()}
                  >
                    Submit for approval
                  </Button>
                )}
              </Stack>
            )}
          </Stack>
        </Box>

        {error && <Alert severity="error">{error}</Alert>}
        {returned && (
          <Alert severity="warning" aria-label="Returned for correction">
            Returned by {returned.actorName} at {returned.stepName}: “{returned.comment}”. Correct
            the netting document and submit it again.
          </Alert>
        )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 6, md: 4 }}>
              <Typography variant="body2" color="text.secondary">
                Party
              </Typography>
              <Link
                component={RouterLink}
                to={`/c/${company.id}/parties/${netting.partyId}`}
                aria-label="Party"
              >
                {netting.partyName}
              </Link>
            </Grid>
            <Detail label="Netting date" value={formatIsoDate(netting.nettingDate)} />
            <Detail label="Amount settled" value={formatPaise(netting.amountPaise)} />
            {netting.voucher && (
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <Typography variant="body2" color="text.secondary">
                  Adjustment voucher
                </Typography>
                <Link
                  component={RouterLink}
                  to={`/c/${company.id}/vouchers/${netting.voucher.id}`}
                  aria-label="Voucher"
                >
                  {netting.voucher.number}
                </Link>
              </Grid>
            )}
            {netting.narration && (
              <Grid size={12}>
                <Typography variant="body2" color="text.secondary">
                  Narration
                </Typography>
                <Typography variant="body1" aria-label="Narration">
                  {netting.narration}
                </Typography>
              </Grid>
            )}
          </Grid>
        </Paper>

        <Paper
          variant="outlined"
          component="section"
          aria-labelledby="settled-documents-title"
          sx={{ p: 3 }}
        >
          <Typography id="settled-documents-title" variant="h6" component="h2" sx={{ mb: 2 }}>
            Settled documents
          </Typography>
          <Grid container spacing={3}>
            <Grid size={{ xs: 12, md: 6 }}>
              <Paper variant="outlined" sx={{ p: 2.5, height: '100%' }}>
                <Stack spacing={1}>
                  <Typography variant="overline" color="text.secondary">
                    Payable settled
                  </Typography>
                  <Typography variant="subtitle1" component="p">
                    <Link component={RouterLink} to={payableHref} aria-label="Settled payable">
                      {netting.payable.label}
                    </Link>
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Ledger: {netting.payable.ledgerName} · Dated{' '}
                    {formatIsoDate(netting.payable.documentDate)}
                  </Typography>
                  {netting.payable.narration && (
                    <Typography variant="body2" color="text.secondary">
                      {netting.payable.narration}
                    </Typography>
                  )}
                  <Box sx={{ pt: 1 }}>
                    <Typography variant="body2" color="text.secondary">
                      Remaining payable on document
                    </Typography>
                    <Typography variant="h6" component="p" aria-label="Remaining payable">
                      {formatPaise(netting.payable.outstandingPaise)}
                    </Typography>
                  </Box>
                </Stack>
              </Paper>
            </Grid>

            <Grid size={{ xs: 12, md: 6 }}>
              <Paper variant="outlined" sx={{ p: 2.5, height: '100%' }}>
                <Stack spacing={1}>
                  <Typography variant="overline" color="text.secondary">
                    Receivable settled
                  </Typography>
                  <Typography variant="subtitle1" component="p">
                    <Link
                      component={RouterLink}
                      to={receivableHref}
                      aria-label="Settled receivable"
                    >
                      {netting.receivable.label}
                    </Link>
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Ledger: {netting.receivable.ledgerName} · Dated{' '}
                    {formatIsoDate(netting.receivable.documentDate)}
                  </Typography>
                  {netting.receivable.narration && (
                    <Typography variant="body2" color="text.secondary">
                      {netting.receivable.narration}
                    </Typography>
                  )}
                  <Box sx={{ pt: 1 }}>
                    <Typography variant="body2" color="text.secondary">
                      Remaining receivable on document
                    </Typography>
                    <Typography variant="h6" component="p" aria-label="Remaining receivable">
                      {formatPaise(netting.receivable.outstandingPaise)}
                    </Typography>
                  </Box>
                </Stack>
              </Paper>
            </Grid>
          </Grid>
        </Paper>

        {netting.approval && (
          <ApprovalPanel
            company={company}
            userId={userId}
            request={netting.approval}
            noun="netting"
            onDecided={(message) => setNotice(message)}
          />
        )}

        <EditRequestPanel
          company={company}
          documentType="netting"
          documentId={netting.id}
          documentTitle={`${netting.nettingNumber} — ${netting.partyName}`}
          documentStatus={netting.status}
          onChanged={() => void revalidator.revalidate()}
        />

        <RecordHistory entries={history} />
      </Stack>

      <Snackbar
        open={notice !== null}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}
