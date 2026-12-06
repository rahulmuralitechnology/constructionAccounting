import { useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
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
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import {
  COMPANY_ROLES,
  formatPaise,
  roleLabel,
  rupeesToPaise,
  type CompanyRole,
  type CompanySummary,
  type ManagedUser,
} from '@ledgerworks/domain';
import type { SessionInfo } from '@ledgerworks/core';
import {
  ApiError,
  removeMembership,
  resendInvitation,
  setMembership,
  setUserActive,
} from '../../api';
import { UserStatusChip } from './UserStatusChip';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface UserData {
  session: SessionInfo;
  user: ManagedUser;
  companies: CompanySummary[];
}

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function UserPage() {
  const { session, user, companies } = useLoaderData() as UserData;
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [companyId, setCompanyId] = useState('');
  const [role, setRole] = useState<CompanyRole | ''>('');
  const [approvalLimitRupees, setApprovalLimitRupees] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmingDeactivate, setConfirmingDeactivate] = useState(false);

  const isSelf = user.id === session.user.id;
  const canEditAccess = !user.isOwner && !isSelf;

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await revalidator.revalidate();
      setNotice(success);
      return true;
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleAddAccess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!companyId || !role) {
      setError('Choose a company and a role.');
      return;
    }
    const trimmedLimit = approvalLimitRupees.trim();
    let approvalLimitPaise: number | null = null;
    if (trimmedLimit !== '') {
      const parsedPaise = rupeesToPaise(trimmedLimit);
      if (Number.isNaN(parsedPaise) || parsedPaise < 0) {
        setError('Enter a valid non-negative approval limit in rupees.');
        return;
      }
      approvalLimitPaise = parsedPaise;
    }
    const company = companies.find((option) => option.id === companyId);
    const done = await run(
      () => setMembership(user.id, companyId, role, approvalLimitPaise),
      `${user.displayName} is now ${roleLabel(role)} for ${company?.legalName ?? 'the company'}.`,
    );
    if (done) {
      setCompanyId('');
      setRole('');
      setApprovalLimitRupees('');
    }
  }

  return (
    <Container component="main" maxWidth="md" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/users')} sx={{ mb: 1 }}>
            Back to users
          </Button>
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            <Typography variant="h4" component="h1">
              {user.displayName}
            </Typography>
            <UserStatusChip status={user.status} />
          </Stack>
          <PageHelpLine />
          <Typography color="text.secondary">{user.email}</Typography>
        </Box>

        {error && <Alert severity="error">{error}</Alert>}
        {user.status === 'invited' && (
          <Alert
            severity="info"
            action={
              <Button
                color="inherit"
                size="small"
                disabled={busy}
                onClick={() =>
                  run(() => resendInvitation(user.id), `Invitation sent again to ${user.email}.`)
                }
              >
                Resend invitation
              </Button>
            }
          >
            This person has not accepted their invitation yet.
          </Alert>
        )}
        {user.status === 'disabled' && (
          <Alert severity="warning">This user is deactivated and cannot sign in.</Alert>
        )}

        <Paper variant="outlined">
          <Typography variant="h6" component="h2" sx={{ px: 3, pt: 2.5, pb: 1 }}>
            Company access
          </Typography>
          {user.isOwner ? (
            <Typography color="text.secondary" sx={{ px: 3, pb: 3 }}>
              The owner can open and manage every company.
            </Typography>
          ) : (
            <TableContainer>
              <Table aria-label="Company access">
                <TableHead>
                  <TableRow>
                    <TableCell>Company</TableCell>
                    <TableCell>Role</TableCell>
                    <TableCell align="right">Approval limit</TableCell>
                    {canEditAccess && (
                      <TableCell align="right" sx={{ position: 'relative' }}>
                        <Box component="span" sx={visuallyHidden}>
                          Actions
                        </Box>
                      </TableCell>
                    )}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {user.memberships.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={4} sx={{ color: 'text.secondary' }}>
                        No company access yet.
                      </TableCell>
                    </TableRow>
                  )}
                  {user.memberships.map((membership) => (
                    <TableRow key={membership.companyId}>
                      <TableCell>
                        {membership.companyName} ({membership.companyCode})
                      </TableCell>
                      <TableCell>{roleLabel(membership.role)}</TableCell>
                      <TableCell align="right">
                        {typeof membership.approvalLimitPaise === 'number'
                          ? formatPaise(membership.approvalLimitPaise)
                          : 'No limit'}
                      </TableCell>
                      {canEditAccess && (
                        <TableCell align="right">
                          <IconButton
                            aria-label={`Remove access to ${membership.companyName}`}
                            disabled={busy}
                            onClick={() =>
                              run(
                                () => removeMembership(user.id, membership.companyId),
                                `Removed access to ${membership.companyName}.`,
                              )
                            }
                          >
                            <DeleteOutlineIcon />
                          </IconButton>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}

          {canEditAccess && (
            <Stack
              component="form"
              direction={{ xs: 'column', sm: 'row' }}
              spacing={2}
              onSubmit={handleAddAccess}
              sx={{ p: 3, alignItems: { sm: 'flex-start' } }}
            >
              <TextField
                select
                label="Company"
                value={companyId}
                onChange={(event) => setCompanyId(event.target.value)}
                sx={{ minWidth: { xs: 0, sm: 240 } }}
              >
                {companies.map((company) => (
                  <MenuItem key={company.id} value={company.id}>
                    {company.legalName} ({company.code})
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label="Role"
                value={role}
                onChange={(event) => setRole(event.target.value as CompanyRole)}
                sx={{ minWidth: { xs: 0, sm: 220 } }}
              >
                {COMPANY_ROLES.map((option) => (
                  <MenuItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Approval limit (₹)"
                value={approvalLimitRupees}
                onChange={(event) => setApprovalLimitRupees(event.target.value)}
                placeholder="No limit"
                slotProps={{
                  htmlInput: { inputMode: 'decimal', style: { textAlign: 'right' } },
                }}
                sx={{ width: { sm: 180 } }}
              />
              <Button type="submit" variant="outlined" disabled={busy} sx={{ height: 56 }}>
                Save access
              </Button>
            </Stack>
          )}
        </Paper>

        {session.user.isOwner && !isSelf && !user.isOwner && user.status !== 'invited' && (
          <Paper variant="outlined" sx={{ p: 3 }}>
            <Typography variant="h6" component="h2">
              Account
            </Typography>
            {user.status === 'active' ? (
              <Stack spacing={1.5} sx={{ mt: 1, alignItems: 'flex-start' }}>
                <Typography color="text.secondary">
                  Deactivating signs this user out everywhere and stops them signing in. Their
                  records stay in the books.
                </Typography>
                <Button
                  color="error"
                  variant="outlined"
                  disabled={busy}
                  onClick={() => setConfirmingDeactivate(true)}
                >
                  Deactivate user
                </Button>
              </Stack>
            ) : (
              <Stack spacing={1.5} sx={{ mt: 1, alignItems: 'flex-start' }}>
                <Typography color="text.secondary">
                  Reactivating lets this user sign in again with their existing password.
                </Typography>
                <Button
                  variant="outlined"
                  disabled={busy}
                  onClick={() => run(() => setUserActive(user.id, true), 'User reactivated.')}
                >
                  Reactivate user
                </Button>
              </Stack>
            )}
          </Paper>
        )}
      </Stack>

      <Dialog open={confirmingDeactivate} onClose={() => setConfirmingDeactivate(false)}>
        <DialogTitle>Deactivate {user.displayName}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            They will be signed out on every device and will not be able to sign in until you
            reactivate them.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmingDeactivate(false)}>Cancel</Button>
          <Button
            color="error"
            variant="contained"
            disabled={busy}
            onClick={async () => {
              setConfirmingDeactivate(false);
              await run(() => setUserActive(user.id, false), 'User deactivated.');
            }}
          >
            Deactivate
          </Button>
        </DialogActions>
      </Dialog>
      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}



// Pixel strings, not numbers: in MUI's sx a bare 1 means 100%, which made this label full-width.
const visuallyHidden = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
} as const;
