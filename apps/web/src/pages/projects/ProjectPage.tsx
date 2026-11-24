import { useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import PersonRemoveIcon from '@mui/icons-material/PersonRemove';
import {
  can,
  roleLabel,
  type AuditEntry,
  type CompanySummary,
  type ProjectDetail,
  type ProjectMember,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import { addProjectMember, ApiError, removeProjectMember } from '../../api';

export interface ProjectData {
  company: CompanySummary;
  project: ProjectDetail;
  /** Company members who can be added; empty when the viewer cannot manage the team. */
  people: ProjectMember[];
  history: AuditEntry[];
}

const UNREACHABLE_MESSAGE =
  'Could not reach the LedgerWorks server. Check your connection and try again.';

export function ProjectPage() {
  const { company, project, people, history } = useLoaderData() as ProjectData;
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [personId, setPersonId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canManageTeam = can(company.role, 'projects', 'admin');
  const candidates = people.filter(
    (person) => !project.members.some((member) => member.userId === person.userId),
  );

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await revalidator.revalidate();
      return true;
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : UNREACHABLE_MESSAGE);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!personId) {
      setError('Choose a person to add.');
      return;
    }
    if (await run(() => addProjectMember(company.id, project.id, personId))) setPersonId('');
  }

  return (
    <Container component="main" maxWidth="md" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate(`/c/${company.id}/projects`)}
            sx={{ mb: 1 }}
          >
            All projects
          </Button>
          <Typography
            variant="overline"
            color="secondary"
            component="p"
            aria-label="Current company"
          >
            {company.legalName}
          </Typography>
          <Typography variant="h4" component="h1">
            {project.name}
          </Typography>
          <Typography color="text.secondary">Project code {project.code}</Typography>
        </Box>

        {error && <Alert severity="error">{error}</Alert>}

        <Paper variant="outlined">
          <Typography variant="h6" component="h2" sx={{ px: 3, pt: 2.5 }}>
            Project team
          </Typography>
          {project.members.length === 0 ? (
            <Typography color="text.secondary" sx={{ px: 3, py: 2 }}>
              Nobody is assigned to this project yet.
            </Typography>
          ) : (
            <List aria-label="Project team">
              {project.members.map((member) => (
                <ListItem
                  key={member.userId}
                  sx={{ px: 3 }}
                  secondaryAction={
                    canManageTeam && (
                      <IconButton
                        edge="end"
                        aria-label={`Remove ${member.displayName} from the project`}
                        disabled={busy}
                        onClick={() =>
                          run(() => removeProjectMember(company.id, project.id, member.userId))
                        }
                      >
                        <PersonRemoveIcon />
                      </IconButton>
                    )
                  }
                >
                  <ListItemText
                    primary={member.displayName}
                    secondary={`${member.email} · ${roleLabel(member.role)}`}
                  />
                </ListItem>
              ))}
            </List>
          )}
          {canManageTeam && (
            <Stack
              component="form"
              direction={{ xs: 'column', sm: 'row' }}
              spacing={2}
              onSubmit={handleAdd}
              sx={{ px: 3, pb: 3, pt: 1, alignItems: { sm: 'flex-start' } }}
            >
              <TextField
                select
                label="Person"
                value={personId}
                onChange={(event) => setPersonId(event.target.value)}
                sx={{ minWidth: 300 }}
                helperText={
                  candidates.length === 0 ? 'Everyone with access is already on the team.' : ' '
                }
              >
                {candidates.map((person) => (
                  <MenuItem key={person.userId} value={person.userId}>
                    {person.displayName} ({roleLabel(person.role)})
                  </MenuItem>
                ))}
              </TextField>
              <Button type="submit" variant="outlined" disabled={busy} sx={{ height: 56 }}>
                Add to project
              </Button>
            </Stack>
          )}
        </Paper>
        <RecordHistory entries={history} />
      </Stack>
    </Container>
  );
}
