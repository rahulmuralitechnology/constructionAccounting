import { useState, type FormEvent } from 'react';
import { useLoaderData, useRevalidator, useSearchParams } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import EditIcon from '@mui/icons-material/Edit';
import {
  can,
  formatVoucherNumber,
  validateNumberingRule,
  voucherTypeLabel,
  type CompanySummary,
  type FinancialYear,
  type NumberingRule,
} from '@ledgerworks/domain';
import { ApiError, updateNumberingRule } from '../../api';
import { CompanyHeader } from '../company/CompanyHeader';

export interface VoucherNumberingData {
  company: CompanySummary;
  years: FinancialYear[];
  year: FinancialYear | null;
  rules: NumberingRule[];
}

export function VoucherNumberingPage() {
  const { company, years, year, rules } = useLoaderData() as VoucherNumberingData;
  const [, setSearchParams] = useSearchParams();
  const revalidator = useRevalidator();
  const [editing, setEditing] = useState<NumberingRule | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const canEdit = can(company.role, 'accounting', 'admin');

  return (
    <Container component="main" maxWidth="md" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader company={company} title="Voucher numbering" />
        <Typography color="text.secondary">
          Each voucher type has its own series in every financial year, so numbering restarts each
          year. The number is given when a voucher is posted.
        </Typography>
        {year ? (
          <>
            <TextField
              select
              label="Financial year"
              value={year.id}
              onChange={(event) => setSearchParams({ year: event.target.value })}
              sx={{ maxWidth: 280 }}
            >
              {years.map((option) => (
                <MenuItem key={option.id} value={option.id}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
            <Paper variant="outlined">
              <TableContainer>
                <Table aria-label="Numbering rules">
                  <TableHead>
                    <TableRow>
                      <TableCell>Voucher type</TableCell>
                      <TableCell>Prefix</TableCell>
                      <TableCell align="right">Digits</TableCell>
                      <TableCell align="right">Next number</TableCell>
                      <TableCell>Next voucher</TableCell>
                      {canEdit && <TableCell align="right" aria-label="Actions" />}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rules.map((rule) => {
                      const label = voucherTypeLabel(rule.voucherType);
                      return (
                        <TableRow key={rule.voucherType}>
                          <TableCell component="th" scope="row">
                            {label}
                          </TableCell>
                          <TableCell>
                            <Typography variant="code">{rule.prefix}</Typography>
                          </TableCell>
                          <TableCell align="right">{rule.padding}</TableCell>
                          <TableCell align="right">{rule.nextNumber}</TableCell>
                          <TableCell>
                            <Typography variant="code">{formatVoucherNumber(rule)}</Typography>
                          </TableCell>
                          {canEdit && (
                            <TableCell align="right" sx={{ py: 0 }}>
                              <IconButton
                                aria-label={`Edit ${label} numbering`}
                                onClick={() => setEditing(rule)}
                              >
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            </Paper>
          </>
        ) : (
          <Alert severity="warning">Create a financial year before setting up numbering.</Alert>
        )}
      </Stack>

      {editing && year && (
        <EditRuleDialog
          companyId={company.id}
          year={year}
          rule={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setNotice(`${voucherTypeLabel(editing.voucherType)} numbering saved.`);
            setEditing(null);
            void revalidator.revalidate();
          }}
        />
      )}
      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}

function EditRuleDialog({
  companyId,
  year,
  rule,
  onClose,
  onSaved,
}: {
  companyId: string;
  year: FinancialYear;
  rule: NumberingRule;
  onClose: () => void;
  onSaved: () => void;
}) {
  const label = voucherTypeLabel(rule.voucherType);
  const [prefix, setPrefix] = useState(rule.prefix);
  const [padding, setPadding] = useState(String(rule.padding));
  const [nextNumber, setNextNumber] = useState(String(rule.nextNumber));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const input = { prefix: prefix.trim(), padding: Number(padding), nextNumber: Number(nextNumber) };
  const valid = Object.keys(validateNumberingRule(input)).length === 0;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fieldErrors = validateNumberingRule(input);
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      await updateNumberingRule(companyId, year.id, rule.voucherType, input);
      onSaved();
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
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>Edit {label} numbering</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            <Typography variant="body2" color="text.secondary">
              {year.label}
            </Typography>
            <TextField
              label="Prefix"
              value={prefix}
              onChange={(event) => setPrefix(event.target.value)}
              error={Boolean(errors.prefix)}
              helperText={errors.prefix}
              fullWidth
            />
            <TextField
              label="Digits"
              type="number"
              value={padding}
              onChange={(event) => setPadding(event.target.value)}
              error={Boolean(errors.padding)}
              helperText={errors.padding}
              slotProps={{ htmlInput: { min: 1, max: 8 } }}
              fullWidth
            />
            <TextField
              label="Next number"
              type="number"
              value={nextNumber}
              onChange={(event) => setNextNumber(event.target.value)}
              error={Boolean(errors.nextNumber)}
              helperText={errors.nextNumber}
              slotProps={{ htmlInput: { min: 1 } }}
              fullWidth
            />
            <Typography aria-label="Next voucher preview">
              Next voucher:{' '}
              <Typography component="span" variant="code" sx={{ fontWeight: 600 }}>
                {valid ? formatVoucherNumber(input) : '—'}
              </Typography>
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Save numbering
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
