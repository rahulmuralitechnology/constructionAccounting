import { Link as RouterLink, useLoaderData, useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import {
  formatIsoDate,
  formatPaise,
  type AuditEntry,
  type CompanySummary,
  type RetentionReleaseDetail,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface RetentionReleaseData {
  company: CompanySummary;
  release: RetentionReleaseDetail;
  history: AuditEntry[];
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography component="div" aria-label={label}>
        {children}
      </Typography>
    </Grid>
  );
}

/** Standalone retention release document moving held retention into customer receivable. */
export function RetentionReleasePage() {
  const { company, release, history } = useLoaderData() as RetentionReleaseData;
  const navigate = useNavigate();

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(`/c/${company.id}/invoices/${release.invoiceId}`)}
            sx={{ mb: 1 }}
          >
            Invoice {release.invoiceNumber}
          </Button>
          <Box>
            <Typography variant="overline" color="secondary" component="p">
              {company.legalName}
            </Typography>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Typography variant="h4" component="h1">
                Retention release {release.releaseNumber}
              </Typography>
              <Chip
                aria-label="Release document status"
                variant="outlined"
                color="success"
                label="Posted"
              />
            </Stack>
            <PageHelpLine />
          </Box>
        </Box>

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Grid container spacing={2}>
            <Detail label="Invoice">
              <Link component={RouterLink} to={`/c/${company.id}/invoices/${release.invoiceId}`}>
                {release.invoiceNumber}
              </Link>
            </Detail>
            <Detail label="Client">{release.partyName}</Detail>
            {release.projectName && <Detail label="Project">{release.projectName}</Detail>}
            <Detail label="Release date">{formatIsoDate(release.releaseDate)}</Detail>
            <Detail label="Amount released">{formatPaise(release.amountPaise)}</Detail>
            <Detail label="Moved to receivable">{release.receivableLedgerName}</Detail>
            <Detail label="Released from">{release.retentionLedgerName}</Detail>
            <Detail label="Voucher">
              <Link component={RouterLink} to={`/c/${company.id}/vouchers/${release.voucher.id}`}>
                {release.voucher.number}
              </Link>
            </Detail>
            {release.notes && <Detail label="Notes">{release.notes}</Detail>}
          </Grid>
        </Paper>

        <RecordHistory entries={history} />
      </Stack>
    </Container>
  );
}
