import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import dayjs, { type Dayjs } from 'dayjs';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableFooter from '@mui/material/TableFooter';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import {
  formatIsoDate,
  formatPaise,
  groupWorkCredit,
  todayInIndia,
  WORK_ENTRY_KIND_LABELS,
  type IsoDate,
  type WorkCreditMode,
  type WorkStatement,
  type WorkStatementEntry,
} from '@ledgerworks/domain';
import { ApiError, creditPartyWork, getPartyWorkStatement } from '../../api';

const keyOf = (e: Pick<WorkStatementEntry, 'kind' | 'id'>) => `${e.kind}:${e.id}`;
type StatusFilter = 'pending' | 'credited' | 'all';

/**
 * Work statement for a labour contractor, supplier or equipment owner: date, site, work,
 * workers, OT and amount for every entry recorded on site, with crediting (site-wise or total)
 * as draft bills.
 */
export function PartyWorkStatementSection({
  companyId,
  partyId,
  canCredit,
}: {
  companyId: string;
  partyId: string;
  canCredit: boolean;
}) {
  const [statement, setStatement] = useState<WorkStatement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [from, setFrom] = useState<Dayjs | null>(null);
  const [to, setTo] = useState<Dayjs | null>(null);
  const [siteId, setSiteId] = useState('');
  const [status, setStatus] = useState<StatusFilter>('pending');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<WorkCreditMode>('site');
  const [billDate, setBillDate] = useState<Dayjs | null>(dayjs(todayInIndia()));
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<
    { id: string; supplierInvoiceNumber: string; amountPaise: number; siteCode: string | null }[]
  >([]);

  const load = useCallback(() => {
    getPartyWorkStatement(companyId, partyId)
      .then((next) => {
        setStatement(next);
        setLoadError(null);
      })
      .catch((caught: unknown) =>
        setLoadError(
          caught instanceof ApiError ? caught.message : 'Could not load the work statement.',
        ),
      );
  }, [companyId, partyId]);

  useEffect(load, [load]);

  const entries = useMemo(() => statement?.entries ?? [], [statement]);
  const sites = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of entries) map.set(e.siteId, `${e.projectCode} · ${e.siteCode} · ${e.siteName}`);
    return [...map.entries()];
  }, [entries]);

  const fromIso = from?.isValid() ? from.format('YYYY-MM-DD') : '';
  const toIso = to?.isValid() ? to.format('YYYY-MM-DD') : '';
  const visible = entries.filter(
    (e) =>
      (!fromIso || e.date >= fromIso) &&
      (!toIso || e.date <= toIso) &&
      (!siteId || e.siteId === siteId) &&
      (status === 'all' || (status === 'pending' ? !e.creditedBillId : Boolean(e.creditedBillId))),
  );
  const selectable = visible.filter((e) => !e.creditedBillId && e.amountPaise > 0);
  const chosen = selectable.filter((e) => selected.has(keyOf(e)));
  const groups = groupWorkCredit(chosen, mode);
  const visibleTotal = visible.reduce((s, e) => s + e.amountPaise, 0);
  const bySite = (() => {
    const map = new Map<string, { label: string; amountPaise: number }>();
    for (const e of visible) {
      const row = map.get(e.siteId) ?? {
        label: `${e.projectCode} · ${e.siteCode}`,
        amountPaise: 0,
      };
      row.amountPaise += e.amountPaise;
      map.set(e.siteId, row);
    }
    return [...map.values()];
  })();

  if (!statement && !loadError) return null;
  if (statement && entries.length === 0) return null;

  function toggle(e: WorkStatementEntry) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(keyOf(e))) next.delete(keyOf(e));
      else next.add(keyOf(e));
      return next;
    });
  }

  function toggleAll() {
    setSelected(chosen.length === selectable.length ? new Set() : new Set(selectable.map(keyOf)));
  }

  async function credit() {
    const iso = billDate?.isValid() ? billDate.format('YYYY-MM-DD') : '';
    if (!iso) {
      setError('Choose the bill date.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await creditPartyWork(companyId, partyId, {
        entries: chosen.map((e) => ({ kind: e.kind, id: e.id })),
        mode,
        invoiceDate: iso,
        reference: reference.trim(),
      });
      setCreated(result.bills);
      setSelected(new Set());
      setReference('');
      load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not reach the server.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-label="Work statement"
      sx={{ p: { xs: 2, sm: 3 } }}
    >
      <Stack spacing={2}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          sx={{ justifyContent: 'space-between' }}
          spacing={1}
        >
          <Typography variant="h6" component="h2">
            Work statement
          </Typography>
          {statement && (
            <Stack direction="row" spacing={3}>
              <Typography variant="body2">{`Total ${formatPaise(statement.totals.amountPaise)}`}</Typography>
              <Typography variant="body2">{`Credited ${formatPaise(statement.totals.creditedPaise)}`}</Typography>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {`To credit ${formatPaise(statement.totals.pendingPaise)}`}
              </Typography>
            </Stack>
          )}
        </Stack>
        {loadError && <Alert severity="error">{loadError}</Alert>}
        {created.length > 0 && (
          <Alert severity="success" onClose={() => setCreated([])}>
            {`Created ${created.length} draft ${created.length === 1 ? 'bill' : 'bills'}: `}
            {created.map((b, i) => (
              <span key={b.id}>
                {i > 0 && ', '}
                <Link component={RouterLink} to={`/c/${companyId}/bills/${b.id}`}>
                  {`${b.supplierInvoiceNumber} (${formatPaise(b.amountPaise)})`}
                </Link>
              </span>
            ))}
            . Review and post them to credit the party.
          </Alert>
        )}

        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
          <DatePicker
            label="From"
            value={from}
            onChange={setFrom}
            format="DD/MM/YYYY"
            slotProps={{ textField: { size: 'small' }, field: { clearable: true } }}
          />
          <DatePicker
            label="To"
            value={to}
            onChange={setTo}
            format="DD/MM/YYYY"
            slotProps={{ textField: { size: 'small' }, field: { clearable: true } }}
          />
          <TextField
            select
            size="small"
            label="Site"
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            sx={{ minWidth: 200 }}
          >
            <MenuItem value="">All sites</MenuItem>
            {sites.map(([id, label]) => (
              <MenuItem key={id} value={id}>
                {label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            size="small"
            label="Show"
            value={status}
            onChange={(e) => setStatus(e.target.value as StatusFilter)}
            sx={{ minWidth: 150 }}
          >
            <MenuItem value="pending">To credit</MenuItem>
            <MenuItem value="credited">Credited</MenuItem>
            <MenuItem value="all">All</MenuItem>
          </TextField>
        </Stack>

        <TableContainer>
          <Table size="small" aria-label="Work statement entries">
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox">
                  {canCredit && selectable.length > 0 && (
                    <Checkbox
                      checked={chosen.length > 0 && chosen.length === selectable.length}
                      indeterminate={chosen.length > 0 && chosen.length < selectable.length}
                      onChange={toggleAll}
                      slotProps={{ input: { 'aria-label': 'Select all work to credit' } }}
                    />
                  )}
                </TableCell>
                <TableCell>Date</TableCell>
                <TableCell>Site</TableCell>
                <TableCell>Type</TableCell>
                <TableCell>Work</TableCell>
                <TableCell>Details</TableCell>
                <TableCell align="right">Workers</TableCell>
                <TableCell align="right">OT</TableCell>
                <TableCell align="right">Amount</TableCell>
                <TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {visible.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10}>
                    <Typography variant="body2" color="text.secondary">
                      Nothing matches these filters.
                    </Typography>
                  </TableCell>
                </TableRow>
              ) : (
                visible.map((e) => {
                  const canPick = canCredit && !e.creditedBillId && e.amountPaise > 0;
                  return (
                    <TableRow key={keyOf(e)} hover>
                      <TableCell padding="checkbox">
                        {canPick && (
                          <Checkbox
                            checked={selected.has(keyOf(e))}
                            onChange={() => toggle(e)}
                            slotProps={{ input: { 'aria-label': `Select ${e.work} on ${e.date}` } }}
                          />
                        )}
                      </TableCell>
                      <TableCell>{formatIsoDate(e.date as IsoDate)}</TableCell>
                      <TableCell>{`${e.projectCode} · ${e.siteCode}`}</TableCell>
                      <TableCell>{WORK_ENTRY_KIND_LABELS[e.kind]}</TableCell>
                      <TableCell>{e.work}</TableCell>
                      <TableCell>{e.detail}</TableCell>
                      <TableCell align="right">{e.workers ?? '—'}</TableCell>
                      <TableCell align="right">
                        {e.otPaise ? formatPaise(e.otPaise) : '—'}
                      </TableCell>
                      <TableCell align="right">
                        {e.amountPaise ? formatPaise(e.amountPaise) : 'No rate'}
                      </TableCell>
                      <TableCell>
                        {e.creditedBillId ? (
                          <Chip
                            size="small"
                            label="Credited"
                            component={RouterLink}
                            to={`/c/${companyId}/bills/${e.creditedBillId}`}
                            clickable
                          />
                        ) : (
                          <Chip size="small" color="warning" variant="outlined" label="To credit" />
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
            {visible.length > 0 && (
              <TableFooter>
                {bySite.length > 1 &&
                  bySite.map((row) => (
                    <TableRow key={row.label}>
                      <TableCell colSpan={8}>{`Site total · ${row.label}`}</TableCell>
                      <TableCell align="right">{formatPaise(row.amountPaise)}</TableCell>
                      <TableCell />
                    </TableRow>
                  ))}
                <TableRow>
                  <TableCell colSpan={8} sx={{ fontWeight: 700 }}>
                    Total shown
                  </TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700 }}>
                    {formatPaise(visibleTotal)}
                  </TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            )}
          </Table>
        </TableContainer>

        {canCredit && chosen.length > 0 && (
          <Box sx={{ p: 2, borderRadius: 1, bgcolor: 'action.hover' }}>
            <Stack spacing={1.5}>
              <Typography variant="subtitle1">
                {`Credit ${chosen.length} ${chosen.length === 1 ? 'entry' : 'entries'} · ${formatPaise(
                  chosen.reduce((s, e) => s + e.amountPaise, 0),
                )}`}
              </Typography>
              <Stack
                direction={{ xs: 'column', md: 'row' }}
                spacing={1.5}
                sx={{ alignItems: { md: 'center' } }}
              >
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  value={mode}
                  onChange={(_e, next: WorkCreditMode | null) => next && setMode(next)}
                  aria-label="Credit mode"
                >
                  <ToggleButton value="site">Site-wise</ToggleButton>
                  <ToggleButton value="total">Total</ToggleButton>
                </ToggleButtonGroup>
                <DatePicker
                  label="Bill date"
                  value={billDate}
                  onChange={setBillDate}
                  format="DD/MM/YYYY"
                  slotProps={{ textField: { size: 'small' } }}
                />
                <TextField
                  size="small"
                  label="Bill number (optional)"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  helperText="Left blank, one is made from the date and site."
                />
                <Button variant="contained" disabled={saving} onClick={() => void credit()}>
                  {`Create ${groups.length} ${groups.length === 1 ? 'bill' : 'bills'}`}
                </Button>
              </Stack>
              {mode === 'site' && groups.length > 1 && (
                <Typography variant="body2" color="text.secondary">
                  {groups.map((g) => `${g.siteCode}: ${formatPaise(g.amountPaise)}`).join(' · ')}
                </Typography>
              )}
              {error && <Alert severity="error">{error}</Alert>}
            </Stack>
          </Box>
        )}
      </Stack>
    </Paper>
  );
}
