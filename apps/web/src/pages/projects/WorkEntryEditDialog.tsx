import { useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { ApiError, changeWorkEntry, type WorkEntryPath } from '../../api';

export interface WorkEntryField {
  key: string;
  label: string;
  value: string;
  type?: 'date';
  options?: { value: string; label: string }[];
}

export interface WorkEntryEdit {
  title: string;
  path: WorkEntryPath;
  id: string;
  /** Empty for entries that can only be deleted. */
  fields: WorkEntryField[];
  /** Turns the typed values into the request; numbers that cannot be read become NaN. */
  toInput: (values: Record<string, string>) => Record<string, unknown>;
}

/** Corrects or deletes one recorded day entry (labour, material or equipment). */
export function WorkEntryEditDialog({
  companyId,
  projectId,
  entry,
  onClose,
  onSaved,
}: {
  companyId: string;
  projectId: string;
  entry: WorkEntryEdit;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(entry.fields.map((field) => [field.key, field.value])),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const editable = entry.fields.length > 0;

  async function run(input?: object) {
    setBusy(true);
    setError(null);
    try {
      await changeWorkEntry(companyId, projectId, entry.path, entry.id, input);
      onSaved(input ? 'Entry corrected.' : 'Entry deleted.');
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? [caught.message, ...Object.values(caught.fieldErrors)].join(' ')
          : 'Could not reach the server.',
      );
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = entry.toInput(values);
    if (Object.values(input).some((value) => typeof value === 'number' && Number.isNaN(value))) {
      setError('Check the numbers.');
      return;
    }
    void run(input);
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={submit} noValidate>
        <DialogTitle>{entry.title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            {entry.fields.map((field) => (
              <TextField
                key={field.key}
                label={field.label}
                size="small"
                fullWidth
                type={field.type ?? 'text'}
                select={Boolean(field.options)}
                value={values[field.key] ?? ''}
                onChange={(event) =>
                  setValues((current) => ({ ...current, [field.key]: event.target.value }))
                }
                slotProps={field.type === 'date' ? { inputLabel: { shrink: true } } : undefined}
              >
                {field.options?.map((option) => (
                  <MenuItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuItem>
                ))}
              </TextField>
            ))}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            color="error"
            disabled={busy}
            onClick={() => {
              if (window.confirm('Delete this entry?')) void run();
            }}
            sx={{ mr: 'auto' }}
          >
            Delete entry
          </Button>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {editable && (
            <Button type="submit" variant="contained" disabled={busy}>
              Save changes
            </Button>
          )}
        </DialogActions>
      </Box>
    </Dialog>
  );
}
