import { useState, type FormEvent, type ReactNode } from 'react';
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
import { taxCodeLabel, type LedgerGroup, type TaxCode } from '@ledgerworks/domain';
import { ApiError, createLedger, createLedgerGroup } from '../../api';
import { GroupSelect } from './GroupSelect';

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const toErrors = (error: unknown): Record<string, string> =>
  error instanceof ApiError ? { ...error.fieldErrors, form: error.message } : { form: UNREACHABLE };

/** Shared form dialog: a name field plus a group picker. */
function NameAndGroupDialog({
  title,
  nameLabel,
  groupLabel,
  submitLabel,
  groups,
  initialGroupId,
  groupField,
  extraFields,
  onSubmit,
  onClose,
}: {
  title: string;
  nameLabel: string;
  groupLabel: string;
  submitLabel: string;
  groups: LedgerGroup[];
  initialGroupId: string;
  groupField: 'groupId' | 'parentId';
  extraFields?: ReactNode;
  onSubmit: (name: string, groupId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [groupId, setGroupId] = useState(initialGroupId);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      await onSubmit(name, groupId);
    } catch (error) {
      setErrors(toErrors(error));
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            <TextField
              label={nameLabel}
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              autoFocus
              fullWidth
              error={Boolean(errors.name)}
              helperText={errors.name}
            />
            <GroupSelect
              label={groupLabel}
              groups={groups}
              value={groupId}
              onChange={setGroupId}
              error={errors[groupField]}
            />
            {extraFields}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {submitLabel}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

/** New ledgers go under the chosen group, or the Assets group when none is chosen. */
export function NewLedgerDialog({
  companyId,
  groups,
  taxCodes = [],
  initialGroupId,
  onClose,
  onCreated,
}: {
  companyId: string;
  groups: LedgerGroup[];
  taxCodes?: TaxCode[];
  initialGroupId?: string;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [defaultTaxCodeId, setDefaultTaxCodeId] = useState('');
  const activeTaxCodes = taxCodes.filter((tc) => tc.active);
  const assets = groups.find((group) => group.isPrimary && group.nature === 'asset');
  return (
    <NameAndGroupDialog
      title="New ledger"
      nameLabel="Ledger name"
      groupLabel="Group"
      submitLabel="Create ledger"
      groups={groups}
      initialGroupId={initialGroupId ?? assets?.id ?? ''}
      groupField="groupId"
      extraFields={
        taxCodes.length > 0 ? (
          <TextField
            select
            fullWidth
            label="Default tax code"
            value={defaultTaxCodeId}
            onChange={(event) => setDefaultTaxCodeId(event.target.value)}
          >
            <MenuItem value="">None</MenuItem>
            {activeTaxCodes.map((tc) => (
              <MenuItem key={tc.id} value={tc.id}>
                {taxCodeLabel(tc)}
              </MenuItem>
            ))}
          </TextField>
        ) : undefined
      }
      onClose={onClose}
      onSubmit={async (name, groupId) => {
        await createLedger(companyId, {
          name,
          groupId,
          defaultTaxCodeId: defaultTaxCodeId || null,
        });
        onCreated();
      }}
    />
  );
}

export function NewGroupDialog({
  companyId,
  groups,
  onClose,
  onCreated,
}: {
  companyId: string;
  groups: LedgerGroup[];
  onClose: () => void;
  onCreated: () => void;
}) {
  return (
    <NameAndGroupDialog
      title="New group"
      nameLabel="Group name"
      groupLabel="Under"
      submitLabel="Create group"
      groups={groups}
      initialGroupId=""
      groupField="parentId"
      onClose={onClose}
      onSubmit={async (name, parentId) => {
        await createLedgerGroup(companyId, { name, parentId });
        onCreated();
      }}
    />
  );
}
