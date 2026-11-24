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
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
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
  const canManage = can(company.role, 'accounting', 'admin');

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader company={company} title="Cost dimensions" />
        <Typography color="text.secondary">
          Tag voucher lines with a project, site, department, cost code or cost centre. Projects
          come from the project register; the other lists are kept here. A ledger can require
          dimensions on every line before a voucher posts.
        </Typography>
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
            setNotice(`${adding.label} ${value.code} added.`);
            await revalidator.revalidate();
          }}
        />
      )}
    </Container>
  );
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
              form: 'Could not reach the LedgerWorks server. Check your connection and try again.',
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
