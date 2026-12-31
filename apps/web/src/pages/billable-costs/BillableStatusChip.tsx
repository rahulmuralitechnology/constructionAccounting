import { useState } from 'react';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import {
  BILLABLE_COST_SOURCE_LABELS,
  BILLABLE_STATUS_LABELS,
  BILLABLE_STATUS_OPTIONS,
  formatPaise,
  normalizeBillableStatus,
  partyLabel,
  validateBillableFields,
  type BillableCostItem,
  type BillableStatus,
  type Party,
  type Project,
} from '@ledgerworks/domain';
import { ApiError, classifyBillableCost } from '../../api';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function billableStatusChipProps(status: BillableStatus): {
  color: 'default' | 'primary' | 'warning';
  variant: 'filled' | 'outlined';
} {
  switch (status) {
    case 'billable':
      return { color: 'primary', variant: 'filled' };
    case 'pending_review':
      return { color: 'warning', variant: 'outlined' };
    case 'non_billable':
      return { color: 'default', variant: 'outlined' };
  }
}

export function BillableStatusChip({
  status,
  size = 'small',
  ariaLabel,
}: {
  status: BillableStatus | null | undefined;
  size?: 'small' | 'medium';
  ariaLabel?: string;
}) {
  const normalized = normalizeBillableStatus(status);
  return (
    <Chip
      size={size}
      aria-label={ariaLabel}
      {...billableStatusChipProps(normalized)}
      label={BILLABLE_STATUS_LABELS[normalized]}
    />
  );
}

export function ClassifyBillableDialog({
  companyId,
  item,
  clients,
  projects,
  onClose,
  onClassified,
}: {
  companyId: string;
  item: BillableCostItem;
  clients: Party[];
  projects: Project[];
  onClose: () => void;
  onClassified: (updated: BillableCostItem) => Promise<void>;
}) {
  const [billableStatus, setBillableStatus] = useState<BillableStatus>(
    item.billableStatus === 'pending_review' ? 'billable' : item.billableStatus,
  );
  const [client, setClient] = useState<Party | null>(
    () => clients.find((c) => c.id === item.clientId) ?? null,
  );
  const [project, setProject] = useState<Project | null>(
    () => projects.find((p) => p.id === item.projectId) ?? null,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function handleSave() {
    const candidate = {
      billableStatus,
      clientId: billableStatus === 'non_billable' ? null : (client?.id ?? null),
      projectId: project?.id ?? null,
    };
    const fieldErrors = validateBillableFields(candidate);
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }

    setBusy(true);
    setErrors({});
    try {
      const { item: updated } = await classifyBillableCost(
        companyId,
        item.sourceType,
        item.sourceId,
        candidate,
      );
      await onClassified(updated);
    } catch (err) {
      setErrors(
        err instanceof ApiError ? { ...err.fieldErrors, form: err.message } : { form: UNREACHABLE },
      );
      setBusy(false);
    }
  }

  const isProjectFixedSource =
    item.sourceType === 'material_issue' ||
    item.sourceType === 'equipment_hire' ||
    item.sourceType === 'supplier_payment';
  const statusOptions = isProjectFixedSource
    ? BILLABLE_STATUS_OPTIONS.filter((opt) => opt.value !== 'pending_review')
    : BILLABLE_STATUS_OPTIONS;

  return (
    <Dialog
      open
      onClose={busy ? undefined : onClose}
      aria-labelledby="classify-billable-dialog-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="classify-billable-dialog-title">Classify {item.documentNumber}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DialogContentText>
            {BILLABLE_COST_SOURCE_LABELS[item.sourceType]} · {item.description} (
            {formatPaise(item.amountPaise)}). Billable costs require both a client and a project
            link.
          </DialogContentText>

          <TextField
            select
            fullWidth
            label="Billable status"
            value={billableStatus}
            onChange={(event) => {
              setBillableStatus(event.target.value as BillableStatus);
              setErrors((curr) => ({
                ...curr,
                billableStatus: '',
                clientId: '',
                projectId: '',
              }));
            }}
            error={Boolean(errors.billableStatus)}
            helperText={errors.billableStatus}
          >
            {statusOptions.map((opt) => (
              <MenuItem key={opt.value} value={opt.value}>
                {opt.label}
              </MenuItem>
            ))}
          </TextField>

          <Autocomplete
            options={projects}
            value={project}
            disabled={isProjectFixedSource}
            onChange={(_event, next) => {
              setProject(next);
              setErrors((curr) => ({ ...curr, projectId: '' }));
            }}
            getOptionLabel={(option) => option.name}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Project"
                required={billableStatus === 'billable'}
                error={Boolean(errors.projectId)}
                helperText={
                  errors.projectId ??
                  (isProjectFixedSource ? 'Linked to this project record' : undefined)
                }
              />
            )}
          />

          {billableStatus !== 'non_billable' && (
            <Autocomplete
              options={clients}
              value={client}
              disabled={isProjectFixedSource}
              onChange={(_event, next) => {
                setClient(next);
                setErrors((curr) => ({ ...curr, clientId: '' }));
              }}
              getOptionLabel={(option) => partyLabel(option)}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Client"
                  required={billableStatus === 'billable'}
                  error={Boolean(errors.clientId)}
                  helperText={
                    errors.clientId ??
                    (isProjectFixedSource
                      ? 'Inherited from project client'
                      : billableStatus === 'billable'
                        ? 'Client from whom this cost will be recovered'
                        : 'Optional while pending review')
                  }
                />
              )}
            />
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void handleSave()} disabled={busy}>
          Save classification
        </Button>
      </DialogActions>
    </Dialog>
  );
}
