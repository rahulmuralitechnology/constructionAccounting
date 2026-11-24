import { useId } from 'react';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { AUDIT_ACTION_LABELS, type AuditEntry } from '@ledgerworks/domain';

const timestamp = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'medium',
});

const EMPTY = '—';

/** Read-only change history for one record, newest first. */
export function RecordHistory({ entries }: { entries: AuditEntry[] }) {
  const titleId = useId();
  return (
    <Paper variant="outlined" component="section" aria-labelledby={titleId}>
      <Typography id={titleId} variant="h6" component="h2" sx={{ px: { xs: 2, sm: 3 }, pt: 2.5 }}>
        History
      </Typography>
      {entries.length === 0 ? (
        <Typography color="text.secondary" sx={{ px: { xs: 2, sm: 3 }, py: 2 }}>
          No changes recorded yet.
        </Typography>
      ) : (
        <List aria-label="History" disablePadding sx={{ pb: 1 }}>
          {entries.map((entry, index) => (
            <Box component="li" key={entry.id} sx={{ listStyle: 'none' }}>
              {index > 0 && <Divider component="div" />}
              <ListItem component="div" sx={{ px: { xs: 2, sm: 3 }, py: 2, display: 'block' }}>
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1}
                  sx={{ justifyContent: 'space-between', alignItems: { sm: 'baseline' } }}
                >
                  <Typography sx={{ fontWeight: 500 }}>
                    {AUDIT_ACTION_LABELS[entry.action]} by {entry.actorName}
                  </Typography>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    component="time"
                    dateTime={entry.occurredAt}
                  >
                    {timestamp.format(new Date(entry.occurredAt))}
                  </Typography>
                </Stack>
                {entry.summary && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {entry.summary}
                  </Typography>
                )}
                {entry.changes.length > 0 && (
                  <TableContainer sx={{ mt: 1 }}>
                    <Table size="small" aria-label="Changes">
                      <TableHead>
                        <TableRow>
                          <TableCell>Field</TableCell>
                          <TableCell>Old value</TableCell>
                          <TableCell>New value</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {entry.changes.map((change) => (
                          <TableRow key={change.field}>
                            <TableCell>{change.label}</TableCell>
                            <TableCell sx={{ color: 'text.secondary' }}>
                              {change.before ?? EMPTY}
                            </TableCell>
                            <TableCell>{change.after ?? EMPTY}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                )}
              </ListItem>
            </Box>
          ))}
        </List>
      )}
    </Paper>
  );
}
