import { useId, useState } from 'react';
import { useRevalidator } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser';
import {
  can,
  formatIsoDate,
  TAX_SIGNOFF_STATUS_LABELS,
  type CompanySummary,
  type TaxSignoffState,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { TaxSignoffDialog } from './TaxSignoffDialog';

const timestampFormatter = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export interface TaxSignoffSectionProps {
  company: CompanySummary;
  signoff: TaxSignoffState | null;
  onSignedOff?: (next: TaxSignoffState) => void;
}

export function TaxSignoffSection({ company, signoff, onSignedOff }: TaxSignoffSectionProps) {
  const titleId = useId();
  const revalidator = useRevalidator();
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  if (!signoff) return null;

  const canAdmin = !isOfflineReadOnly && can(company.role, 'accounting', 'admin');
  const latest = signoff.latestSignoff;

  return (
    <>
      <Paper variant="outlined" component="section" aria-labelledby={titleId} sx={{ p: 3 }}>
        <Stack spacing={2.5}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <Typography id={titleId} variant="h6" component="h2">
                Tax configuration sign-off
              </Typography>
              <Chip
                size="small"
                label={TAX_SIGNOFF_STATUS_LABELS[signoff.status]}
                color={signoff.status === 'signed_off' ? 'success' : 'warning'}
                variant="outlined"
              />
            </Stack>
            {canAdmin && (
              <Button
                variant={signoff.status === 'signed_off' ? 'outlined' : 'contained'}
                size="small"
                startIcon={<VerifiedUserIcon />}
                onClick={() => setDialogOpen(true)}
              >
                Record CA sign-off
              </Button>
            )}
          </Stack>

          {latest ? (
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <Typography variant="caption" color="text.secondary">
                    Chartered accountant
                  </Typography>
                  <Typography variant="body2" sx={{ fontWeight: 500 }}>
                    {latest.caName}
                  </Typography>
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <Typography variant="caption" color="text.secondary">
                    Membership #
                  </Typography>
                  <Typography variant="body2">
                    {latest.caMembershipNumber || '—'}
                  </Typography>
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <Typography variant="caption" color="text.secondary">
                    Review date
                  </Typography>
                  <Typography variant="body2">{formatIsoDate(latest.reviewDate)}</Typography>
                </Grid>
                <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                  <Typography variant="caption" color="text.secondary">
                    Recorded by
                  </Typography>
                  <Typography variant="body2">
                    {latest.signedOffByName} · {timestampFormatter.format(new Date(latest.signedOffAt))}
                  </Typography>
                </Grid>
                <Grid size={12}>
                  <Typography variant="caption" color="text.secondary">
                    Notes
                  </Typography>
                  <Typography variant="body2">{latest.notes || '—'}</Typography>
                </Grid>
              </Grid>
            </Paper>
          ) : (
            <Typography variant="body2" color="text.secondary">
              No chartered accountant review has been recorded yet for this company&apos;s tax
              configuration.
            </Typography>
          )}

          {signoff.signoffs.length > 0 && (
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                Recorded CA reviews
              </Typography>
              <TableContainer component={Paper} variant="outlined">
                <Table size="small" aria-label="CA sign-off log">
                  <TableHead>
                    <TableRow>
                      <TableCell>Review date</TableCell>
                      <TableCell>Chartered accountant</TableCell>
                      <TableCell>Membership #</TableCell>
                      <TableCell>Notes</TableCell>
                      <TableCell>Recorded by</TableCell>
                      <TableCell>Recorded at</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {signoff.signoffs.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          {formatIsoDate(row.reviewDate)}
                        </TableCell>
                        <TableCell>{row.caName}</TableCell>
                        <TableCell>{row.caMembershipNumber || '—'}</TableCell>
                        <TableCell>{row.notes || '—'}</TableCell>
                        <TableCell>{row.signedOffByName}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          {timestampFormatter.format(new Date(row.signedOffAt))}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Box>
          )}

          <RecordHistory entries={signoff.history} />
        </Stack>
      </Paper>

      {dialogOpen && (
        <TaxSignoffDialog
          companyId={company.id}
          onClose={() => setDialogOpen(false)}
          onSignedOff={(next) => {
            setDialogOpen(false);
            setNotice('CA tax configuration sign-off recorded.');
            onSignedOff?.(next);
            void revalidator.revalidate();
          }}
        />
      )}

      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </>
  );
}
