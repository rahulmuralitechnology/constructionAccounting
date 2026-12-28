import { useEffect, useMemo, useRef, useState } from 'react';
import { useLoaderData, useNavigate } from 'react-router';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import FormControlLabel from '@mui/material/FormControlLabel';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AssessmentIcon from '@mui/icons-material/Assessment';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import SaveIcon from '@mui/icons-material/Save';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  LEDGER_NATURES,
  formatBalance,
  formatPaise,
  natureLabel,
  type CompanyLedgerMappingRow,
  type ConsolidationCheckResponse,
  type GroupAccountMappingsResponse,
  type GroupCompanySummary,
  type GroupReportLine,
  type LedgerMappingUpdateInput,
  type LedgerNature,
  type UnmappedGroupLedger,
} from '@ledgerworks/domain';
import { ApiError, checkGroupConsolidation, saveGroupAccountMappings } from '../../api';
import { GroupReportLineDialog } from './GroupReportLineDialog';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface GroupAccountMappingPageData {
  data: GroupAccountMappingsResponse;
}

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

interface BlockedConsolidationState {
  message: string;
  unmappedLedgers: UnmappedGroupLedger[];
}

export function GroupAccountMappingPage() {
  const loaderData = useLoaderData() as GroupAccountMappingPageData;
  const navigate = useNavigate();

  const [data, setData] = useState<GroupAccountMappingsResponse>(loaderData.data);
  const [draftEdits, setDraftEdits] = useState<Record<string, string | null>>({});
  const [natureFilter, setNatureFilter] = useState<string>('');
  const [unmappedOnly, setUnmappedOnly] = useState(false);
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);

  const [addLineOpen, setAddLineOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [blockedState, setBlockedState] = useState<BlockedConsolidationState | null>(null);
  const [readyState, setReadyState] = useState<ConsolidationCheckResponse | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const gridContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setData(loaderData.data);
    setDraftEdits({});
    setBlockedState(null);
    setReadyState(null);
    setErrorMessage(null);
  }, [loaderData.data]);

  const selectedCompanies = useMemo(
    () => data.companies.filter((company) => data.selectedCompanyIds.includes(company.id)),
    [data.companies, data.selectedCompanyIds],
  );
  const isCompanyFiltered =
    data.companies.length > 0 && selectedCompanies.length !== data.companies.length;

  const lineById = useMemo(
    () => new Map(data.groupLines.map((line) => [line.id, line])),
    [data.groupLines],
  );

  const activeLinesByNature = useMemo(() => {
    const grouped = new Map<LedgerNature, GroupReportLine[]>();
    for (const option of LEDGER_NATURES) {
      grouped.set(option.value, []);
    }
    for (const line of data.groupLines) {
      if (!line.active) continue;
      grouped.get(line.nature)?.push(line);
    }
    return grouped;
  }, [data.groupLines]);

  const serverRowByKey = useMemo(() => {
    const map = new Map<string, CompanyLedgerMappingRow>();
    for (const row of data.companyLedgers) {
      map.set(`${row.companyId}:${row.ledgerId}`, row);
    }
    return map;
  }, [data.companyLedgers]);

  const dirtyCount = Object.keys(draftEdits).length;

  const filteredRows = useMemo(() => {
    return data.companyLedgers.filter((row) => {
      if (natureFilter && row.nature !== natureFilter) return false;
      if (unmappedOnly) {
        const key = `${row.companyId}:${row.ledgerId}`;
        const hasPendingEdit = Object.prototype.hasOwnProperty.call(draftEdits, key);
        if (row.groupLineId !== null && !hasPendingEdit) return false;
      }
      return true;
    });
  }, [data.companyLedgers, draftEdits, natureFilter, unmappedOnly]);

  function effectiveLineIdFor(row: CompanyLedgerMappingRow): string | null {
    const key = `${row.companyId}:${row.ledgerId}`;
    if (Object.prototype.hasOwnProperty.call(draftEdits, key)) {
      return draftEdits[key] ?? null;
    }
    return row.groupLineId;
  }

  function handleCompaniesChange(_event: unknown, nextSelected: GroupCompanySummary[]) {
    const nextIds = nextSelected.map((company) => company.id);
    const params = new URLSearchParams();
    const allActive =
      data.companies.length > 0 &&
      nextIds.length === data.companies.length &&
      data.companies.every((company) => nextIds.includes(company.id));
    if (!allActive) {
      params.set('companyIds', nextIds.join(','));
    }
    const qs = params.toString();
    navigate(qs ? `/group/account-mapping?${qs}` : '/group/account-mapping');
  }

  function handleRowMappingChange(row: CompanyLedgerMappingRow, nextGroupLineId: string | null) {
    const key = `${row.companyId}:${row.ledgerId}`;
    setDraftEdits((prev) => {
      if (nextGroupLineId === row.groupLineId) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: nextGroupLineId };
    });
    setHighlightedKey(null);
  }

  async function handleSaveMappings() {
    const updates: LedgerMappingUpdateInput[] = [];
    for (const [key, groupLineId] of Object.entries(draftEdits)) {
      const row = serverRowByKey.get(key);
      if (!row) continue;
      updates.push({
        companyId: row.companyId,
        ledgerId: row.ledgerId,
        groupLineId,
      });
    }

    setSaving(true);
    setErrorMessage(null);
    try {
      const updated = await saveGroupAccountMappings({
        updates,
        selectedCompanyIds: data.selectedCompanyIds,
      });
      setData(updated);
      setDraftEdits({});
      setBlockedState(null);
      setReadyState(null);
      setNotice('Group account mappings saved.');
    } catch (error) {
      setErrorMessage(error instanceof ApiError ? error.message : UNREACHABLE);
    } finally {
      setSaving(false);
    }
  }

  async function handleRunConsolidationPreview() {
    setChecking(true);
    setErrorMessage(null);
    setBlockedState(null);
    setReadyState(null);
    try {
      const result = await checkGroupConsolidation({ companyIds: data.selectedCompanyIds });
      setReadyState(result);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'UNMAPPED_LEDGERS') {
        const rawUnmapped = error.data?.unmappedLedgers;
        const unmappedLedgers = Array.isArray(rawUnmapped)
          ? (rawUnmapped as UnmappedGroupLedger[])
          : data.readiness.unmappedLedgers;
        setBlockedState({
          message: error.message,
          unmappedLedgers,
        });
      } else {
        setErrorMessage(error instanceof ApiError ? error.message : UNREACHABLE);
      }
    } finally {
      setChecking(false);
    }
  }

  function focusUnmappedLedger(item: UnmappedGroupLedger) {
    setNatureFilter('');
    setUnmappedOnly(true);
    setHighlightedKey(`${item.companyId}:${item.ledgerId}`);
    gridContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const columns: GridColDef<CompanyLedgerMappingRow>[] = [
    {
      field: 'companyName',
      headerName: 'Company',
      flex: 1.1,
      minWidth: 185,
      valueGetter: (_value, row) => `${row.companyCode} · ${row.companyName}`,
    },
    {
      field: 'ledgerName',
      headerName: 'Ledger',
      flex: 1.3,
      minWidth: 220,
      renderCell: ({ row }) => {
        const effectiveLineId = effectiveLineIdFor(row);
        return (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', width: '100%' }}>
            <Typography variant="body2" noWrap sx={{ flexShrink: 1 }}>
              {row.ledgerName}
            </Typography>
            {effectiveLineId === null && (
              <Chip size="small" color="warning" variant="outlined" label="Unmapped" />
            )}
          </Stack>
        );
      },
    },
    {
      field: 'groupName',
      headerName: 'Ledger group',
      flex: 1,
      minWidth: 160,
    },
    {
      field: 'nature',
      headerName: 'Nature',
      width: 120,
      renderCell: ({ value }) => (
        <Chip size="small" variant="outlined" label={natureLabel(value as LedgerNature)} />
      ),
    },
    {
      field: 'balancePaise',
      headerName: 'Current balance',
      type: 'number',
      width: 165,
      align: 'right',
      headerAlign: 'right',
      valueFormatter: (value: number) => formatBalance(value, formatPaise),
    },
    {
      field: 'groupLineId',
      headerName: 'Group report line',
      flex: 1.7,
      minWidth: 300,
      sortable: false,
      filterable: false,
      renderCell: ({ row }) => {
        const effectiveLineId = effectiveLineIdFor(row);
        const options = activeLinesByNature.get(row.nature) ?? [];
        return (
          <Box
            sx={{ width: '100%' }}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key !== 'Tab') event.stopPropagation();
            }}
          >
            <TextField
              select
              size="small"
              fullWidth
              label="Group report line"
              value={effectiveLineId ?? ''}
              onChange={(event) => handleRowMappingChange(row, event.target.value || null)}
              slotProps={{
                inputLabel: { shrink: true },
                select: {
                  displayEmpty: true,
                  renderValue: (selected) => {
                    if (!selected) return 'Unmapped';
                    const found = lineById.get(String(selected));
                    return found ? `${found.code} · ${found.name}` : 'Unmapped';
                  },
                },
              }}
            >
              <MenuItem value="">
                <em>Unmapped</em>
              </MenuItem>
              {options.map((line) => (
                <MenuItem key={line.id} value={line.id}>
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      width: '100%',
                    }}
                  >
                    <span>{`${line.code} · ${line.name}`}</span>
                    {line.isIntercompany && (
                      <Chip size="small" label="Inter-company" color="info" variant="outlined" />
                    )}
                  </Stack>
                </MenuItem>
              ))}
            </TextField>
          </Box>
        );
      },
    },
  ];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/home')} sx={{ mb: 1 }}>
            Back to home
          </Button>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { md: 'center' } }}
          >
            <Box>
              <Typography variant="overline" color="secondary" display="block">
                Group
              </Typography>
              <Typography variant="h4" component="h1">
                Group account mapping
              </Typography>
              <PageHelpLine />
              <Typography color="text.secondary">
                Map each company ledger to shared group report lines before running consolidated
                statements.
              </Typography>
            </Box>

            <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
              <Button
                variant="outlined"
                startIcon={<AddIcon />}
                onClick={() => setAddLineOpen(true)}
                disabled={saving || checking}
              >
                Add group line
              </Button>
              <Button
                variant="contained"
                startIcon={<SaveIcon />}
                onClick={() => void handleSaveMappings()}
                disabled={saving || checking}
              >
                Save mappings
              </Button>
              <Button
                variant="outlined"
                color="secondary"
                startIcon={<PlayArrowIcon />}
                onClick={() => void handleRunConsolidationPreview()}
                disabled={checking || saving || data.selectedCompanyIds.length === 0}
              >
                Run consolidation preview
              </Button>
              <Button
                variant="outlined"
                startIcon={<AssessmentIcon />}
                onClick={() => {
                  const params = new URLSearchParams();
                  if (data.selectedCompanyIds.length > 0 && isCompanyFiltered) {
                    params.set('companyIds', data.selectedCompanyIds.join(','));
                  }
                  const qs = params.toString();
                  navigate(qs ? `/group/consolidation?${qs}` : '/group/consolidation');
                }}
                disabled={checking || saving || data.selectedCompanyIds.length === 0}
              >
                Consolidated reports
              </Button>
            </Stack>
          </Stack>
        </Box>

        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}

        {data.readiness.unmappedCount > 0 ? (
          <Alert severity="warning" aria-label="Unmapped ledger warning">
            {`${data.readiness.unmappedCount} of ${data.readiness.totalLedgers} ${
              data.readiness.totalLedgers === 1 ? 'ledger' : 'ledgers'
            } across selected companies ${
              data.readiness.unmappedCount === 1 ? 'is' : 'are'
            } unmapped. Map every ledger before running consolidation.`}
          </Alert>
        ) : (
          data.selectedCompanyIds.length > 0 && (
            <Alert severity="info" aria-label="Mapping status">
              {data.readiness.totalLedgers === 0
                ? 'Selected companies have no ledgers yet.'
                : `All ${data.readiness.totalLedgers} ledgers across selected companies are mapped.`}
            </Alert>
          )
        )}

        {dirtyCount > 0 && (
          <Alert severity="info" aria-label="Unsaved changes">
            {`${dirtyCount} unsaved mapping ${dirtyCount === 1 ? 'change' : 'changes'} — click Save mappings to persist.`}
          </Alert>
        )}

        {blockedState && (
          <Alert severity="error" aria-label="Consolidation blocked">
            <AlertTitle>Consolidation is blocked until all unmapped ledgers are mapped</AlertTitle>
            <Typography variant="body2" sx={{ mb: 1 }}>
              {blockedState.message}
            </Typography>
            <List dense aria-label="Unmapped ledgers" sx={{ py: 0 }}>
              {blockedState.unmappedLedgers.map((item) => (
                <ListItem
                  key={`${item.companyId}:${item.ledgerId}`}
                  disableGutters
                  secondaryAction={
                    <Button size="small" onClick={() => focusUnmappedLedger(item)}>
                      Show in table
                    </Button>
                  }
                >
                  <ListItemText
                    primary={`${item.companyCode} · ${item.companyName} · ${item.ledgerName}`}
                    secondary={`${natureLabel(item.nature)}${item.groupName ? ` · ${item.groupName}` : ''}`}
                  />
                </ListItem>
              ))}
            </List>
          </Alert>
        )}

        {readyState && (
          <Alert severity="success" aria-label="Consolidation ready">
            {`Consolidation ready — all ${readyState.readiness.totalLedgers} ledgers across selected companies are mapped.`}
          </Alert>
        )}

        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            sx={{ alignItems: { md: 'center' } }}
          >
            <Autocomplete
              multiple
              disableCloseOnSelect
              limitTags={3}
              size="small"
              options={data.companies}
              value={selectedCompanies}
              onChange={handleCompaniesChange}
              getOptionLabel={(option) => `${option.code} · ${option.legalName}`}
              isOptionEqualToValue={(option, value) => option.id === value.id}
              renderOption={(props, option, { selected }) => {
                const { key, ...optionProps } = props;
                return (
                  <li key={key} {...optionProps}>
                    <Checkbox checked={selected} size="small" sx={{ mr: 1 }} />
                    {`${option.code} · ${option.legalName}`}
                  </li>
                );
              }}
              renderInput={(params) => (
                <TextField {...params} label="Companies" placeholder="Select companies" />
              )}
              sx={{ flexGrow: 1, minWidth: { md: 320 } }}
            />
            {isCompanyFiltered && (
              <Button variant="text" onClick={() => navigate('/group/account-mapping')}>
                All active companies
              </Button>
            )}

            <TextField
              select
              size="small"
              label="Nature"
              value={natureFilter}
              onChange={(event) => setNatureFilter(event.target.value)}
              sx={{ minWidth: 170 }}
            >
              <MenuItem value="">All natures</MenuItem>
              {LEDGER_NATURES.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>

            <FormControlLabel
              control={
                <Switch
                  checked={unmappedOnly}
                  onChange={(_, checked) => setUnmappedOnly(checked)}
                />
              }
              label="Unmapped only"
            />

            <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
              {`${data.readiness.mappedCount} / ${data.readiness.totalLedgers} mapped`}
            </Typography>
          </Stack>
        </Paper>

        <Paper variant="outlined" ref={gridContainerRef}>
          <DataGrid
            aria-label="Company ledger mappings"
            rows={filteredRows}
            columns={columns}
            autoHeight
            rowHeight={78}
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={filteredRows.length <= 25}
            initialState={{ pagination: { paginationModel: { pageSize: 100 } } }}
            pageSizeOptions={[25, 50, 100]}
            getRowClassName={({ row }) =>
              highlightedKey === `${row.companyId}:${row.ledgerId}` ? 'highlighted-unmapped' : ''
            }
            localeText={{
              noRowsLabel:
                data.selectedCompanyIds.length === 0
                  ? 'Select at least one company to map ledgers.'
                  : unmappedOnly
                    ? 'No unmapped ledgers match the active filters.'
                    : 'No ledgers match the active filters.',
            }}
            sx={{
              border: 0,
              '& .MuiDataGrid-cell': {
                display: 'flex',
                alignItems: 'center',
                pt: 1.5,
                pb: 0.75,
              },
              '& .highlighted-unmapped': {
                bgcolor: 'action.selected',
              },
            }}
          />
        </Paper>
      </Stack>

      {addLineOpen && (
        <GroupReportLineDialog
          onClose={() => setAddLineOpen(false)}
          onCreated={(created) => {
            setAddLineOpen(false);
            setData((prev) => ({
              ...prev,
              groupLines: [...prev.groupLines, created].sort(
                (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
              ),
            }));
            setNotice(`Created group report line ${created.code} · ${created.name}.`);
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
