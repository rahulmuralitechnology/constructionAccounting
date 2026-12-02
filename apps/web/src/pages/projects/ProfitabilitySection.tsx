import { useState, type FormEvent } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatIsoDate,
  formatPaise,
  rupeesToPaise,
  todayInIndia,
  validateProjectOverhead,
  type ProjectDetail,
  type ProjectOverheadAllocation,
  type ProjectOverheadInput,
  type ProjectProfitabilityReport,
} from '@ledgerworks/domain';
import { allocateProjectOverhead, ApiError } from '../../api';

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const num = { fontVariantNumeric: 'tabular-nums' } as const;
const bold = { ...num, fontWeight: 600, color: 'text.primary' } as const;

type Errors = Record<string, string>;

function isoOf(value: Dayjs | null): string {
  return value && value.isValid() ? value.format('YYYY-MM-DD') : '';
}

function formatMarginPercent(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(2)}%`;
}

function AllocateOverheadForm({
  companyId,
  projectId,
  onClose,
  onSaved,
}: {
  companyId: string;
  projectId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [allocationDate, setAllocationDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input: ProjectOverheadInput = {
      allocationDate: isoOf(allocationDate),
      description,
      amountPaise: rupeesToPaise(amount),
      notes,
    };
    const clientErrors = validateProjectOverhead(input);
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setSaving(true);
    setErrors({});
    try {
      await allocateProjectOverhead(companyId, projectId, input);
      onSaved();
    } catch (caught) {
      setErrors(
        caught instanceof ApiError
          ? { ...caught.fieldErrors, form: caught.message }
          : { form: UNREACHABLE_MESSAGE },
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Box component="form" onSubmit={handleSubmit} noValidate>
      <DialogTitle>Allocate overhead</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {errors.form && <Alert severity="error">{errors.form}</Alert>}
          <DatePicker
            label="Allocation date"
            value={allocationDate}
            onChange={(next) => setAllocationDate(next)}
            format="DD/MM/YYYY"
            slotProps={{
              textField: {
                fullWidth: true,
                required: true,
                error: Boolean(errors.allocationDate),
                helperText: errors.allocationDate,
              },
            }}
          />
          <TextField
            label="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
            fullWidth
            error={Boolean(errors.description)}
            helperText={errors.description ?? 'For example: Head office engineering supervision'}
          />
          <TextField
            label="Amount (₹)"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
            fullWidth
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            error={Boolean(errors.amountPaise)}
            helperText={errors.amountPaise}
          />
          <TextField
            label="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            fullWidth
            multiline
            minRows={2}
            error={Boolean(errors.notes)}
            helperText={errors.notes ?? 'Optional'}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" variant="contained" disabled={saving}>
          Save allocation
        </Button>
      </DialogActions>
    </Box>
  );
}

export function ProfitabilitySection({
  companyId,
  project,
  profitability,
  canAllocate,
  onAllocated,
}: {
  companyId: string;
  project: ProjectDetail;
  profitability: ProjectProfitabilityReport;
  canAllocate: boolean;
  onAllocated: () => void;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toast, setToast] = useState('');
  const allowAllocate = canAllocate && project.status !== 'closed';

  const overheadColumns: GridColDef<ProjectOverheadAllocation>[] = [
    {
      field: 'allocationDate',
      headerName: 'Date',
      width: 120,
      valueFormatter: (value: string) => formatIsoDate(value),
    },
    { field: 'description', headerName: 'Description', flex: 1.2, minWidth: 200 },
    {
      field: 'notes',
      headerName: 'Notes',
      flex: 1,
      minWidth: 160,
      valueGetter: (_value, row) => row.notes || '—',
    },
    {
      field: 'amountPaise',
      headerName: 'Amount',
      type: 'number',
      width: 150,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatPaise(value ?? 0),
    },
  ];

  const billedBasis = `${profitability.invoiceCount} posted ${
    profitability.invoiceCount === 1 ? 'invoice' : 'invoices'
  }${
    profitability.creditNoteCount > 0
      ? `, less ${profitability.creditNoteCount} credit ${
          profitability.creditNoteCount === 1 ? 'note' : 'notes'
        }`
      : ''
  }`;

  const rows: {
    label: string;
    basis: string;
    value: string;
    bold?: boolean;
    color?: 'error.main' | 'success.main';
  }[] = [
    {
      label: 'Contract value (base)',
      basis: 'Agreed base contract value',
      value: formatPaise(profitability.contractValuePaise),
    },
    {
      label: 'Approved variations',
      basis: 'Approved and billed change orders',
      value: formatPaise(profitability.approvedVariationsPaise),
    },
    {
      label: 'Effective contract value',
      basis: 'Base contract + approved variations',
      value: formatPaise(profitability.effectiveContractValuePaise),
    },
    {
      label: 'Billed revenue',
      basis: billedBasis,
      value: formatPaise(profitability.billedRevenuePaise),
    },
    {
      label: 'Unbilled contract',
      basis: 'Effective contract value − billed revenue',
      value: formatPaise(profitability.unbilledContractPaise),
    },
    {
      label: 'Direct costs',
      basis: 'Collected from posted project costs',
      value: formatPaise(profitability.directCostsPaise),
    },
    {
      label: 'Allocated overheads',
      basis: `${profitability.overheadCount} ${
        profitability.overheadCount === 1 ? 'allocation' : 'allocations'
      }`,
      value: formatPaise(profitability.allocatedOverheadsPaise),
    },
    {
      label: 'Total costs',
      basis: 'Direct costs + allocated overheads',
      value: formatPaise(profitability.totalCostsPaise),
    },
    {
      label: 'Gross margin',
      basis: 'Billed revenue − direct costs',
      value: formatPaise(profitability.grossMarginPaise),
    },
    {
      label: 'Net margin',
      basis: 'Billed revenue − total costs',
      value: formatPaise(profitability.marginPaise),
      bold: true,
      color:
        profitability.marginPaise < 0
          ? 'error.main'
          : profitability.marginPaise > 0
            ? 'success.main'
            : undefined,
    },
    {
      label: 'Margin %',
      basis: 'Net margin ÷ billed revenue',
      value: formatMarginPercent(profitability.marginPercent),
      bold: true,
      color:
        profitability.marginPaise < 0
          ? 'error.main'
          : profitability.marginPaise > 0
            ? 'success.main'
            : undefined,
    },
  ];

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby="profitability-heading"
      sx={{ overflow: 'hidden' }}
    >
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1}
        sx={{
          px: 3,
          pt: 2.5,
          pb: 1.5,
          justifyContent: 'space-between',
          alignItems: { sm: 'center' },
        }}
      >
        <Box>
          <Typography variant="h6" component="h2" id="profitability-heading">
            Project profitability
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Pre-tax billed revenue net of credit notes against direct project costs and allocated
            overheads.
          </Typography>
        </Box>
        {allowAllocate && (
          <Button
            size="small"
            variant="outlined"
            startIcon={<AddIcon />}
            onClick={() => setDialogOpen(true)}
          >
            Allocate overhead
          </Button>
        )}
      </Stack>

      <TableContainer>
        <Table size="small" aria-label="Project profitability summary">
          <TableHead>
            <TableRow>
              <TableCell>Metric</TableCell>
              <TableCell>Basis</TableCell>
              <TableCell align="right">Amount</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.label}>
                <TableCell sx={row.bold ? { fontWeight: 600, color: 'text.primary' } : undefined}>
                  {row.label}
                </TableCell>
                <TableCell sx={{ color: 'text.secondary' }}>{row.basis}</TableCell>
                <TableCell
                  align="right"
                  sx={{
                    ...(row.bold ? bold : num),
                    ...(row.color ? { color: row.color } : {}),
                  }}
                >
                  {row.value}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <Divider />
      <Box sx={{ py: 2 }}>
        <Typography variant="subtitle2" component="h3" sx={{ px: 3, pb: 1, fontWeight: 600 }}>
          Allocated overheads
        </Typography>
        <DataGrid
          aria-label="Allocated overheads"
          rows={profitability.overheads}
          columns={overheadColumns}
          autoHeight
          disableVirtualization
          disableRowSelectionOnClick
          hideFooter={profitability.overheads.length <= 50}
          localeText={{ noRowsLabel: 'No overheads allocated to this project yet.' }}
          sx={{ border: 0 }}
        />
      </Box>

      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} fullWidth maxWidth="sm">
        {dialogOpen && (
          <AllocateOverheadForm
            companyId={companyId}
            projectId={project.id}
            onClose={() => setDialogOpen(false)}
            onSaved={() => {
              setDialogOpen(false);
              setToast('Overhead allocated.');
              onAllocated();
            }}
          />
        )}
      </Dialog>
      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={4000}
        onClose={() => setToast('')}
        message={toast}
      />
    </Paper>
  );
}
