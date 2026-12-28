import { useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import {
  LEDGER_NATURES,
  expectedStatementForNature,
  groupReportStatementLabel,
  normalizeGroupLineCode,
  validateGroupReportLineInput,
  type GroupReportLine,
  type LedgerNature,
} from '@ledgerworks/domain';
import { ApiError, createGroupReportLine } from '../../api';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function GroupReportLineDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (created: GroupReportLine) => void;
}) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [nature, setNature] = useState<LedgerNature>('expense');
  const [isIntercompany, setIsIntercompany] = useState(false);
  const [sortOrderText, setSortOrderText] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const expectedStatement = expectedStatementForNature(nature);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedSort = sortOrderText.trim();
    const parsedSort =
      trimmedSort === ''
        ? undefined
        : /^-?\d+$/.test(trimmedSort)
          ? Number(trimmedSort)
          : Number.NaN;

    const validationErrors = validateGroupReportLineInput({
      code,
      name,
      nature,
      statement: expectedStatement,
      isIntercompany,
      sortOrder: parsedSort,
    });

    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      setErrorMessage(null);
      return;
    }

    setSaving(true);
    setFieldErrors({});
    setErrorMessage(null);
    try {
      const created = await createGroupReportLine({
        code: normalizeGroupLineCode(code),
        name: name.trim(),
        nature,
        statement: expectedStatement,
        isIntercompany,
        ...(parsedSort !== undefined ? { sortOrder: parsedSort } : {}),
      });
      onCreated(created);
    } catch (error) {
      if (error instanceof ApiError) {
        setFieldErrors(error.fieldErrors);
        setErrorMessage(error.message);
      } else {
        setErrorMessage(UNREACHABLE);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onClose={saving ? undefined : onClose}
      fullWidth
      maxWidth="sm"
      aria-labelledby="add-group-line-title"
    >
      <DialogTitle id="add-group-line-title">Add group line</DialogTitle>
      <form onSubmit={handleSubmit} noValidate>
        <DialogContent>
          <Stack spacing={2.25} sx={{ pt: 1 }}>
            {errorMessage && <Alert severity="error">{errorMessage}</Alert>}

            <TextField
              label="Code"
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                setFieldErrors((prev) => ({ ...prev, code: '' }));
              }}
              onBlur={() => setCode((prev) => normalizeGroupLineCode(prev))}
              required
              fullWidth
              placeholder="GRP-EXP-SITE"
              error={Boolean(fieldErrors.code)}
              helperText={fieldErrors.code || 'Short unique code, e.g. GRP-EXP-SITE'}
            />

            <TextField
              label="Line name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setFieldErrors((prev) => ({ ...prev, name: '' }));
              }}
              required
              fullWidth
              placeholder="Site Consumables"
              error={Boolean(fieldErrors.name)}
              helperText={fieldErrors.name}
            />

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                select
                label="Nature"
                value={nature}
                onChange={(event) => {
                  setNature(event.target.value as LedgerNature);
                  setFieldErrors((prev) => ({ ...prev, nature: '', statement: '' }));
                }}
                required
                fullWidth
                error={Boolean(fieldErrors.nature)}
                helperText={fieldErrors.nature}
              >
                {LEDGER_NATURES.map((option) => (
                  <MenuItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuItem>
                ))}
              </TextField>

              <TextField
                label="Statement"
                value={groupReportStatementLabel(expectedStatement)}
                fullWidth
                slotProps={{ input: { readOnly: true } }}
                error={Boolean(fieldErrors.statement)}
                helperText={fieldErrors.statement || 'Automatically derived from nature'}
              />
            </Stack>

            <TextField
              label="Sort order"
              value={sortOrderText}
              onChange={(event) => {
                setSortOrderText(event.target.value);
                setFieldErrors((prev) => ({ ...prev, sortOrder: '' }));
              }}
              fullWidth
              placeholder="Optional"
              error={Boolean(fieldErrors.sortOrder)}
              helperText={
                fieldErrors.sortOrder || 'Leave blank to place after existing lines of this nature'
              }
            />

            <FormControlLabel
              control={
                <Checkbox
                  checked={isIntercompany}
                  onChange={(_, checked) => setIsIntercompany(checked)}
                />
              }
              label="Inter-company elimination line"
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Create group line
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
