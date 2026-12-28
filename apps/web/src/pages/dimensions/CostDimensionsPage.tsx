import { useState, type FormEvent } from 'react';
import { useLoaderData, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import {
  can,
  DIMENSION_KINDS,
  type CompanySummary,
  type DimensionKind,
  type DimensionValue,
} from '@ledgerworks/domain';
import { ApiError, createDimensionValue } from '../../api';
import {
  isTrackingTagEnabled,
  OPTIONAL_TRACKING_TAGS,
  setTrackingTagEnabled,
  type OptionalTrackingTag,
} from '../../components/trackingTags';
import { CompanyHeader } from '../company/CompanyHeader';

export interface CostDimensionsData {
  company: CompanySummary;
  values: DimensionValue[];
}

const PLURALS: Record<DimensionKind, string> = {
  site: 'Sites',
  department: 'Departments',
  cost_code: 'Cost codes',
  cost_centre: 'Cost centres',
};

export function CostDimensionsPage() {
  const { company, values } = useLoaderData() as CostDimensionsData;
  const revalidator = useRevalidator();
  const [adding, setAdding] = useState<(typeof DIMENSION_KINDS)[number] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tagFlags, setTagFlags] = useState<Record<OptionalTrackingTag, boolean>>(() => ({
    department: isTrackingTagEnabled(company.id, 'department', values),
    cost_code: isTrackingTagEnabled(company.id, 'cost_code', values),
    cost_centre: isTrackingTagEnabled(company.id, 'cost_centre', values),
  }));
  const canManage = can(company.role, 'accounting', 'admin');

  function toggleTag(kind: OptionalTrackingTag, enabled: boolean) {
    setTrackingTagEnabled(company.id, kind, enabled);
    setTagFlags((current) => ({ ...current, [kind]: enabled }));
    const label = OPTIONAL_TRACKING_TAGS.find((tag) => tag.kind === kind)?.label ?? kind;
    setNotice(`${label} ${enabled ? 'enabled' : 'hidden'} on transaction forms.`);
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Extra Tracking Tags"
          subtitle="Optional Department, Cost code, and Cost centre tags"
        />
        <Typography color="text.secondary">
          Optional tracking tags stay hidden on ordinary transaction forms unless you enable them
          below. Projects always appear cleanly without extra setup.
        </Typography>
        <Paper
          variant="outlined"
          sx={{ p: 2.5 }}
          component="section"
          aria-label="Optional tracking tags on forms"
        >
          <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
            Optional tracking tags on forms
          </Typography>
          <Grid container spacing={2}>
            {OPTIONAL_TRACKING_TAGS.map((tag) => (
              <Grid key={tag.kind} size={{ xs: 12, md: 4 }}>
                <FormControlLabel
                  control={
                    <Switch
                      checked={tagFlags[tag.kind]}
                      disabled={!canManage}
                      onChange={(event) => toggleTag(tag.kind, event.target.checked)}
                    />
                  }
                  label={`Enable ${tag.label} on forms`}
                />
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  {tag.description}
                </Typography>
              </Grid>
            ))}
          </Grid>
        </Paper>
        {notice && (
          <Alert severity="success" onClose={() => setNotice(null)}>
            {notice}
          </Alert>
        )}
        <Grid container spacing={3}>
          {DIMENSION_KINDS.map((kind) => {
            const rows = values.filter((value) => value.kind === kind.value);
            const title = PLURALS[kind.value];
            return (
              <Grid key={kind.value} size={{ xs: 12, md: 6 }}>
                <Paper variant="outlined" component="section" aria-label={title}>
                  <Stack
                    direction="row"
                    sx={{
                      px: 2,
                      pt: 2,
                      pb: 1,
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <Typography variant="h6" component="h2">
                      {title}
                    </Typography>
                    {canManage && (
                      <Button size="small" startIcon={<AddIcon />} onClick={() => setAdding(kind)}>
                        Add {kind.label.toLowerCase()}
                      </Button>
                    )}
                  </Stack>
                  {rows.length === 0 ? (
                    <Typography color="text.secondary" sx={{ px: 2, pb: 2 }}>
                      No {title.toLowerCase()} yet.
                    </Typography>
                  ) : (
                    <TableContainer>
                      <Table size="small" aria-label={title}>
                        <TableHead>
                          <TableRow>
                            <TableCell sx={{ width: 140 }}>Code</TableCell>
                            <TableCell>Name</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {rows.map((value) => (
                            <TableRow key={value.id}>
                              <TableCell>
                                <Typography variant="code">{value.code}</Typography>
                              </TableCell>
                              <TableCell>{value.name}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  )}
                </Paper>
              </Grid>
            );
          })}
        </Grid>
      </Stack>

      {adding && (
        <AddValueDialog
          companyId={company.id}
          kind={adding}
          onClose={() => setAdding(null)}
          onAdded={async (value) => {
            setAdding(null);
            if (kindValueIsOptional(adding.value)) {
              setTrackingTagEnabled(company.id, adding.value, true);
              setTagFlags((current) => ({ ...current, [adding.value]: true }));
            }
            setNotice(`${adding.label} ${value.code} added.`);
            await revalidator.revalidate();
          }}
        />
      )}
    </Container>
  );
}

function kindValueIsOptional(kind: DimensionKind): kind is OptionalTrackingTag {
  return kind === 'department' || kind === 'cost_code' || kind === 'cost_centre';
}

function AddValueDialog({
  companyId,
  kind,
  onClose,
  onAdded,
}: {
  companyId: string;
  kind: (typeof DIMENSION_KINDS)[number];
  onClose: () => void;
  onAdded: (value: DimensionValue) => Promise<void>;
}) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const title = `Add ${kind.label.toLowerCase()}`;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      await onAdded(await createDimensionValue(companyId, { kind: kind.value, code, name }));
    } catch (error) {
      setErrors(
        error instanceof ApiError
          ? { ...error.fieldErrors, form: error.message }
          : {
              form: 'Could not reach the SAAMS Accountings server. Check your connection and try again.',
            },
      );
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs" aria-labelledby="add-value-title">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle id="add-value-title">{title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            <TextField
              label="Code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              required
              autoFocus
              error={Boolean(errors.code)}
              helperText={errors.code ?? 'Up to 20 letters, digits or hyphens.'}
            />
            <TextField
              label="Name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              error={Boolean(errors.name)}
              helperText={errors.name}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {title}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
