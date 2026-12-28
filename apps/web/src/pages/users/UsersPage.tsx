import { useMemo, useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  COMPANY_ROLES,
  roleLabel,
  type CompanyRole,
  type CompanySummary,
  type ManagedUser,
} from '@ledgerworks/domain';
import { ApiError, inviteUser } from '../../api';
import { UserStatusChip } from './UserStatusChip';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface UsersData {
  users: ManagedUser[];
  /** Companies the viewer may grant access to. */
  companies: CompanySummary[];
}

const columns: GridColDef<ManagedUser>[] = [
  { field: 'displayName', headerName: 'Name', flex: 1, minWidth: 180 },
  { field: 'email', headerName: 'Email', flex: 1, minWidth: 220 },
  {
    field: 'access',
    headerName: 'Company access',
    flex: 2,
    minWidth: 260,
    valueGetter: (_value, row) =>
      row.isOwner
        ? 'Owner — all companies'
        : row.memberships
            .map((membership) => `${membership.companyCode} · ${roleLabel(membership.role)}`)
            .join(', ') || 'No access',
  },
  {
    field: 'status',
    headerName: 'Status',
    width: 130,
    renderCell: ({ row }) => <UserStatusChip status={row.status} />,
  },
];

export function UsersPage() {
  const { users, companies } = useLoaderData() as UsersData;
  const navigate = useNavigate();
  const [inviting, setInviting] = useState(false);
  // A fresh key per opening clears the previous attempt's fields and errors.
  const [inviteCount, setInviteCount] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return users;
    return users.filter(
      (user) =>
        user.displayName.toLowerCase().includes(query) || user.email.toLowerCase().includes(query),
    );
  }, [users, search]);

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/home')} sx={{ mb: 1 }}>
            Back to home
          </Button>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Box>
              <Typography variant="h4" component="h1">
                Users
              </Typography>
              <PageHelpLine />
              <Typography color="text.secondary">
                Invite people and choose what they can do in each company.
              </Typography>
            </Box>
            <Button
              variant="contained"
              startIcon={<PersonAddIcon />}
              onClick={() => {
                setInviteCount((count) => count + 1);
                setInviting(true);
              }}
            >
              Invite user
            </Button>
          </Stack>
        </Box>

        <Paper variant="outlined">
          <Box sx={{ p: 2 }}>
            <TextField
              label="Search users"
              type="search"
              size="small"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Name or email"
              sx={{ width: { xs: '100%', sm: 320 } }}
            />
          </Box>
          <DataGrid
            aria-label="Users"
            rows={rows}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={rows.length <= 25}
            onRowClick={({ row }) => navigate(`/users/${row.id}`)}
            localeText={{
              noRowsLabel: search
                ? 'No users match your search.'
                : 'No users yet. Invite your first colleague.',
            }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>

      <InviteDialog
        key={inviteCount}
        open={inviting}
        companies={companies}
        onClose={() => setInviting(false)}
        onInvited={(email) => {
          setInviting(false);
          setNotice(`Invitation sent to ${email}.`);
        }}
      />
      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}

function InviteDialog({
  open,
  companies,
  onClose,
  onInvited,
}: {
  open: boolean;
  companies: CompanySummary[];
  onClose: () => void;
  onInvited: (email: string) => void;
}) {
  const revalidator = useRevalidator();
  const [companyId, setCompanyId] = useState(companies.length === 1 ? companies[0]!.id : '');
  const [role, setRole] = useState<CompanyRole | ''>('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') ?? '').trim();
    const displayName = String(form.get('displayName') ?? '').trim();
    const fieldErrors: Record<string, string> = {};
    if (!displayName) fieldErrors.displayName = 'Enter the person’s name.';
    if (!email) fieldErrors.email = 'Enter a valid email address.';
    if (!companyId) fieldErrors.companyId = 'Choose a company.';
    if (!role) fieldErrors.role = 'Choose a role.';
    setErrors(fieldErrors);
    setMessage(null);
    if (Object.keys(fieldErrors).length > 0 || !role) return;

    setSubmitting(true);
    try {
      await inviteUser({ email, displayName, companyId, role });
      await revalidator.revalidate();
      setRole('');
      onInvited(email.toLowerCase());
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors(error.fieldErrors);
        setMessage(Object.keys(error.fieldErrors).length > 0 ? null : error.message);
      } else {
        setMessage(
          'Could not reach the SAAMS Accountings server. Check your connection and try again.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <Box component="form" noValidate onSubmit={handleSubmit}>
        <DialogTitle>Invite user</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography color="text.secondary">
              They will receive an email with a link to choose a password.
            </Typography>
            {message && <Alert severity="error">{message}</Alert>}
            <TextField
              label="Full name"
              name="displayName"
              required
              fullWidth
              autoFocus
              error={Boolean(errors.displayName)}
              helperText={errors.displayName}
            />
            <TextField
              label="Email"
              name="email"
              type="email"
              required
              fullWidth
              error={Boolean(errors.email)}
              helperText={errors.email}
            />
            <TextField
              select
              label="Company"
              value={companyId}
              onChange={(event) => setCompanyId(event.target.value)}
              required
              fullWidth
              error={Boolean(errors.companyId)}
              helperText={errors.companyId}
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
              required
              fullWidth
              error={Boolean(errors.role)}
              helperText={
                errors.role ?? COMPANY_ROLES.find((option) => option.value === role)?.description
              }
            >
              {COMPANY_ROLES.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={submitting}>
            {submitting ? 'Sending…' : 'Send invitation'}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
