import { useCallback, useEffect, useMemo, useState } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import InputAdornment from '@mui/material/InputAdornment';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  DEFAULT_CP_RATE_BP,
  formatCpRate,
  formatIsoDate,
  formatPaise,
  rupeesToPaise,
  todayInIndia,
  type ClientBill,
  type ClientBillDetail,
  type ClientBillRequest,
  type ClientStatement,
  type IsoDate,
  type Project,
} from '@ledgerworks/domain';
import {
  ApiError,
  createClientBill,
  downloadClientBillPdf,
  listClientBills,
  listProjects,
  previewClientBill,
  triggerBlobDownload,
  updateClientBill,
} from '../api';
import { useRevalidator } from 'react-router';
import { RequestEditDialog } from '../pages/approvals/RequestEditDialog';

const iso = (d: Dayjs | null) => (d?.isValid() ? d.format('YYYY-MM-DD') : '');
const balance = (paise: number) =>
  paise < 0 ? `${formatPaise(-paise)} Cr` : `${formatPaise(paise)} Dr`;
const errorText = (caught: unknown) =>
  caught instanceof ApiError ? caught.message : 'Could not reach the server.';

function StatementTable({ statement }: { statement: ClientStatement }) {
  return (
    <TableContainer sx={{ maxHeight: 360 }}>
      <Table size="small" stickyHeader aria-label="Client bill preview">
        <TableHead>
          <TableRow>
            <TableCell>Date</TableCell>
            <TableCell>Particulars</TableCell>
            <TableCell align="right">Debit</TableCell>
            <TableCell align="right">Credit</TableCell>
            <TableCell align="right">Balance</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {statement.rows.map((row, i) => (
            <TableRow key={i}>
              <TableCell>{formatIsoDate(row.date as IsoDate)}</TableCell>
              <TableCell>{row.particulars}</TableCell>
              <TableCell align="right">
                {row.debitPaise ? formatPaise(row.debitPaise) : ''}
              </TableCell>
              <TableCell align="right">
                {row.creditPaise ? formatPaise(row.creditPaise) : ''}
              </TableCell>
              <TableCell align="right">{balance(row.balancePaise)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function GenerateDialog({
  companyId,
  partyId,
  projectId: fixedProjectId,
  projects,
  defaultFrom,
  onClose,
  onSaved,
}: {
  companyId: string;
  partyId: string;
  projectId: string | null;
  projects: Project[];
  defaultFrom: string;
  onClose: () => void;
  onSaved: (bill: ClientBill) => void;
}) {
  const [from, setFrom] = useState<Dayjs | null>(dayjs(defaultFrom));
  const [to, setTo] = useState<Dayjs | null>(dayjs(defaultFrom).endOf('month'));
  const [projectId, setProjectId] = useState(fixedProjectId ?? '');
  const [detail, setDetail] = useState<ClientBillDetail>('day');
  const [cpRate, setCpRate] = useState(String(DEFAULT_CP_RATE_BP / 100));
  const [cpAmount, setCpAmount] = useState('');
  const [statement, setStatement] = useState<ClientStatement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const request = useMemo((): ClientBillRequest => {
    const rate = Number(cpRate);
    return {
      partyId,
      projectId: projectId || null,
      from: iso(from),
      to: iso(to),
      detail,
      cpRateBp: Number.isFinite(rate) ? Math.round(rate * 100) : Number.NaN,
      cpPaiseOverride: cpAmount.trim() ? rupeesToPaise(cpAmount) : null,
    };
  }, [partyId, projectId, from, to, detail, cpRate, cpAmount]);

  useEffect(() => {
    if (!request.from || !request.to) return;
    let active = true;
    const timer = setTimeout(() => {
      previewClientBill(companyId, request)
        .then((next) => {
          if (!active) return;
          setStatement(next);
          setError(null);
        })
        .catch((caught: unknown) => active && setError(errorText(caught)));
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [companyId, request]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const bill = await createClientBill(companyId, request);
      const { blob, filename } = await downloadClientBillPdf(companyId, bill);
      triggerBlobDownload(blob, filename);
      onSaved(bill);
    } catch (caught) {
      setError(errorText(caught));
      setBusy(false);
    }
  }

  return (
    <>
      <DialogTitle>Generate client bill</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
            <DatePicker
              label="From"
              value={from}
              onChange={setFrom}
              format="DD/MM/YYYY"
              slotProps={{ textField: { size: 'small' } }}
            />
            <DatePicker
              label="To"
              value={to}
              onChange={setTo}
              format="DD/MM/YYYY"
              slotProps={{ textField: { size: 'small' } }}
            />
            {fixedProjectId === null && (
              <TextField
                select
                size="small"
                label="Project"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                sx={{ minWidth: 220 }}
              >
                <MenuItem value="">All projects</MenuItem>
                {projects.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {`${p.code} · ${p.name}`}
                  </MenuItem>
                ))}
              </TextField>
            )}
          </Stack>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={1.5}
            sx={{ alignItems: { md: 'center' } }}
          >
            <ToggleButtonGroup
              exclusive
              size="small"
              value={detail}
              onChange={(_e, next: ClientBillDetail | null) => next && setDetail(next)}
              aria-label="Bill detail"
            >
              <ToggleButton value="day">One line per day</ToggleButton>
              <ToggleButton value="item">Every entry</ToggleButton>
            </ToggleButtonGroup>
            <TextField
              size="small"
              label="CP rate"
              value={cpRate}
              onChange={(e) => setCpRate(e.target.value)}
              sx={{ width: 120 }}
              slotProps={{
                htmlInput: { inputMode: 'decimal' },
                input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
              }}
            />
            <TextField
              size="small"
              label="CP amount (optional)"
              value={cpAmount}
              onChange={(e) => setCpAmount(e.target.value)}
              helperText="Type an amount to replace the % figure."
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
          </Stack>
          {error && <Alert severity="error">{error}</Alert>}
          {statement && (
            <>
              <StatementTable statement={statement} />
              <Box sx={{ alignSelf: 'flex-end', minWidth: 300 }}>
                {[
                  ['Opening balance', balance(statement.openingPaise)],
                  ['Work done this period', formatPaise(statement.workPaise)],
                  [
                    statement.cpOverridden
                      ? 'CP'
                      : `CP @ ${formatCpRate(statement.cpRateBp)} (excl. opening)`,
                    formatPaise(statement.cpPaise),
                  ],
                  ['Total debit', formatPaise(statement.totalDebitPaise)],
                  ['Received (credit)', formatPaise(statement.receivedPaise)],
                ].map(([label, value]) => (
                  <Stack key={label} direction="row" sx={{ justifyContent: 'space-between' }}>
                    <Typography variant="body2">{label}</Typography>
                    <Typography variant="body2">{value}</Typography>
                  </Stack>
                ))}
                <Stack direction="row" sx={{ justifyContent: 'space-between', mt: 0.5 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                    Closing balance
                  </Typography>
                  <Typography
                    variant="subtitle1"
                    sx={{ fontWeight: 700 }}
                    aria-label="Closing balance"
                  >
                    {balance(statement.closingPaise)}
                  </Typography>
                </Stack>
              </Box>
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="contained"
          startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <PictureAsPdfIcon />}
          disabled={busy || !statement}
          onClick={() => void save()}
        >
          Save &amp; download PDF
        </Button>
      </DialogActions>
    </>
  );
}

/**
 * Client bills for a period (project page or client page): list of saved bills with PDF
 * download, and "Generate bill" with editable CP.
 */
export function ClientBillsSection({
  companyId,
  partyId,
  projectId,
  canCreate,
  isOwner,
}: {
  companyId: string;
  /** The Owner may change billed data without asking. */
  isOwner: boolean;
  partyId: string | null;
  /** Fixed project (project page), or null to choose on the client page. */
  projectId: string | null;
  canCreate: boolean;
}) {
  const [projects, setProjects] = useState<Project[]>([]);
  useEffect(() => {
    if (projectId !== null || !partyId) return;
    let active = true;
    listProjects(companyId)
      .then((all) => active && setProjects(all.filter((p) => p.clientId === partyId)))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [companyId, partyId, projectId]);
  const [bills, setBills] = useState<ClientBill[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [requesting, setRequesting] = useState<ClientBill | null>(null);
  const revalidator = useRevalidator();

  const load = useCallback(() => {
    if (!partyId) return;
    listClientBills(companyId, projectId ? { projectId } : { partyId })
      .then(setBills)
      .catch((caught: unknown) => setError(errorText(caught)));
  }, [companyId, partyId, projectId]);
  useEffect(load, [load]);

  const lastTo = bills?.[0]?.to;
  const defaultFrom = lastTo
    ? dayjs(lastTo).add(1, 'day').format('YYYY-MM-DD')
    : dayjs(todayInIndia()).startOf('month').format('YYYY-MM-DD');

  async function update(bill: ClientBill) {
    setDownloading(bill.id);
    try {
      await updateClientBill(companyId, bill.id);
      load();
      void revalidator.revalidate();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setDownloading(null);
    }
  }

  async function download(bill: ClientBill) {
    setDownloading(bill.id);
    try {
      const { blob, filename } = await downloadClientBillPdf(companyId, bill);
      triggerBlobDownload(blob, filename);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setDownloading(null);
    }
  }

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-label="Client bills"
      sx={{ p: { xs: 2, sm: 3 } }}
    >
      <Stack spacing={2}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1}
          sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
        >
          <Box>
            <Typography variant="h6" component="h2">
              Client bills
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Work done (debit), money received (credit) and CP for a period, as a PDF.
            </Typography>
          </Box>
          {canCreate && partyId && (
            <Button
              variant="contained"
              size="small"
              startIcon={<ReceiptLongIcon />}
              onClick={() => setOpen(true)}
            >
              Generate bill
            </Button>
          )}
        </Stack>
        {!partyId && (
          <Alert severity="info">Set the project&apos;s client to generate bills.</Alert>
        )}
        {error && (
          <Alert severity="error" onClose={() => setError(null)}>
            {error}
          </Alert>
        )}
        {bills && bills.length > 0 && (
          <TableContainer>
            <Table size="small" aria-label="Saved client bills">
              <TableHead>
                <TableRow>
                  <TableCell>Bill</TableCell>
                  <TableCell>Period</TableCell>
                  {projectId === null && <TableCell>Project</TableCell>}
                  <TableCell align="right">Work</TableCell>
                  <TableCell align="right">CP</TableCell>
                  <TableCell align="right">Received</TableCell>
                  <TableCell align="right">Closing</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {bills.map((bill) => (
                  <TableRow key={bill.id}>
                    <TableCell>{bill.number}</TableCell>
                    <TableCell>
                      {`${formatIsoDate(bill.from as IsoDate)} – ${formatIsoDate(bill.to as IsoDate)}`}
                    </TableCell>
                    {projectId === null && (
                      <TableCell>{bill.projectLabel ?? 'All projects'}</TableCell>
                    )}
                    <TableCell align="right">{formatPaise(bill.workPaise)}</TableCell>
                    <TableCell align="right">{formatPaise(bill.cpPaise)}</TableCell>
                    <TableCell align="right">{formatPaise(bill.receivedPaise)}</TableCell>
                    <TableCell align="right">{balance(bill.closingPaise)}</TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      {canCreate && !isOwner && bill.editStatus === 'pending' && (
                        <Typography component="span" variant="caption" color="text.secondary">
                          Edit waiting for Owner
                        </Typography>
                      )}
                      {canCreate && !isOwner && !bill.editStatus && (
                        <Button size="small" onClick={() => setRequesting(bill)}>
                          Request edit
                        </Button>
                      )}
                      {canCreate && (isOwner || bill.editStatus === 'approved') && (
                        <Button
                          size="small"
                          disabled={downloading !== null}
                          onClick={() => void update(bill)}
                        >
                          Update bill
                        </Button>
                      )}
                      <Button
                        size="small"
                        startIcon={<PictureAsPdfIcon />}
                        disabled={downloading !== null}
                        onClick={() => void download(bill)}
                      >
                        PDF
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
        {!isOwner && bills?.some((bill) => bill.editStatus === 'approved') && (
          <Alert severity="success">
            The Owner allowed changes. Correct the entries, then press Update bill to lock them
            again.
          </Alert>
        )}
        {bills && bills.length === 0 && (
          <Typography variant="body2" color="text.secondary">
            No client bills yet.
          </Typography>
        )}
      </Stack>
      {requesting && (
        <RequestEditDialog
          open
          companyId={companyId}
          documentType="client_bill"
          documentId={requesting.id}
          documentTitle={requesting.number}
          onClose={() => setRequesting(null)}
          onSubmitted={load}
        />
      )}
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="md">
        {open && partyId && (
          <GenerateDialog
            companyId={companyId}
            partyId={partyId}
            projectId={projectId}
            projects={projects}
            defaultFrom={defaultFrom}
            onClose={() => setOpen(false)}
            onSaved={() => {
              setOpen(false);
              load();
            }}
          />
        )}
      </Dialog>
    </Paper>
  );
}
