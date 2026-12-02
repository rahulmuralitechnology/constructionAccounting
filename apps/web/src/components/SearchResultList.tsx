import { memo, useMemo, useState, type KeyboardEvent, type RefObject } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Chip, { type ChipProps } from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import LinearProgress from '@mui/material/LinearProgress';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ClearIcon from '@mui/icons-material/Clear';
import SearchIcon from '@mui/icons-material/Search';
import {
  formatIsoDate,
  formatPaise,
  MIN_SEARCH_QUERY_LENGTH,
  SEARCH_ENTITY_LABELS,
  SEARCH_ENTITY_PLURAL_LABELS,
  SEARCH_ENTITY_TYPES,
  type CompanySummary,
  type GlobalSearchResult,
  type SearchEntityType,
} from '@ledgerworks/domain';

function entityChipColor(type: SearchEntityType): ChipProps['color'] {
  switch (type) {
    case 'invoice':
      return 'primary';
    case 'bill':
      return 'secondary';
    case 'party':
      return 'info';
    case 'employee':
      return 'success';
    case 'voucher':
      return 'default';
    case 'project':
      return 'warning';
    case 'site':
      return 'info';
  }
}

export interface SearchControlsProps {
  query: string;
  onQueryChange: (value: string) => void;
  onSubmitImmediate?: () => void;
  onInputKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  companyId: string;
  onCompanyIdChange: (value: string) => void;
  typeFilter: SearchEntityType | null;
  onTypeFilterChange: (value: SearchEntityType | null) => void;
  companies: readonly CompanySummary[];
  inputRef?: RefObject<HTMLInputElement | null>;
  autoFocus?: boolean;
}

/** Shared search input, company scope selector, and entity category filter chips. */
export const SearchControls = memo(function SearchControls({
  query,
  onQueryChange,
  onSubmitImmediate,
  onInputKeyDown,
  companyId,
  onCompanyIdChange,
  typeFilter,
  onTypeFilterChange,
  companies,
  inputRef,
  autoFocus = false,
}: SearchControlsProps) {
  const [companyMenuOpen, setCompanyMenuOpen] = useState(false);
  const sortedCompanies = useMemo(
    () =>
      [...companies].sort((a, b) =>
        a.legalName.localeCompare(b.legalName, 'en-IN', { sensitivity: 'base' }),
      ),
    [companies],
  );
  const visibleCompanies = useMemo(() => {
    if (companyMenuOpen || sortedCompanies.length <= 25) return sortedCompanies;
    if (!companyId) return [];
    const selected = sortedCompanies.find((company) => company.id === companyId);
    return selected ? [selected] : [];
  }, [companyId, companyMenuOpen, sortedCompanies]);

  return (
    <Stack spacing={1.5}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <TextField
          inputRef={inputRef}
          autoFocus={autoFocus}
          fullWidth
          size="small"
          label="Search records"
          placeholder="Search pages or records (invoice, bill, contact, project)..."
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            onInputKeyDown?.(event as KeyboardEvent<HTMLInputElement>);
            if (event.defaultPrevented) return;
            if (event.key === 'Enter' && onSubmitImmediate) {
              event.preventDefault();
              onSubmitImmediate();
            }
          }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon color="action" fontSize="small" />
                </InputAdornment>
              ),
              endAdornment: query ? (
                <InputAdornment position="end">
                  <IconButton
                    size="small"
                    aria-label="Clear search"
                    onClick={() => onQueryChange('')}
                    edge="end"
                  >
                    <ClearIcon fontSize="small" />
                  </IconButton>
                </InputAdornment>
              ) : undefined,
            },
          }}
        />
        <TextField
          select
          size="small"
          label="Company scope"
          value={companyId}
          onChange={(event) => onCompanyIdChange(event.target.value)}
          slotProps={{
            select: {
              onOpen: () => setCompanyMenuOpen(true),
              onClose: () => setCompanyMenuOpen(false),
            },
          }}
          sx={{ minWidth: { sm: 240 } }}
        >
          <MenuItem value="">All accessible companies</MenuItem>
          {visibleCompanies.map((company) => (
            <MenuItem key={company.id} value={company.id}>
              {company.code} · {company.legalName}
            </MenuItem>
          ))}
        </TextField>
      </Stack>

      <Stack
        direction="row"
        role="group"
        aria-label="Filter by entity type"
        sx={{ flexWrap: 'wrap', gap: 0.75 }}
      >
        <Chip
          label="All"
          size="small"
          clickable
          color={typeFilter === null ? 'primary' : 'default'}
          variant={typeFilter === null ? 'filled' : 'outlined'}
          onClick={() => onTypeFilterChange(null)}
        />
        {SEARCH_ENTITY_TYPES.map((type) => (
          <Chip
            key={type}
            label={SEARCH_ENTITY_PLURAL_LABELS[type]}
            size="small"
            clickable
            color={typeFilter === type ? 'primary' : 'default'}
            variant={typeFilter === type ? 'filled' : 'outlined'}
            onClick={() => onTypeFilterChange(typeFilter === type ? null : type)}
          />
        ))}
      </Stack>
    </Stack>
  );
});

export interface SearchResultListProps {
  query: string;
  results: readonly GlobalSearchResult[];
  totalCount: number;
  loading: boolean;
  error: string | null;
  onSelect: (result: GlobalSearchResult) => void;
  maxHeight?: number | string;
}

/** Shared MUI results list with loading, empty state, and badged rows. */
export function SearchResultList({
  query,
  results,
  totalCount,
  loading,
  error,
  onSelect,
  maxHeight,
}: SearchResultListProps) {
  const trimmed = query.trim();

  return (
    <Stack spacing={1.5}>
      {loading && <LinearProgress aria-label="Searching" />}
      {error && <Alert severity="error">{error}</Alert>}

      {!error && trimmed.length < MIN_SEARCH_QUERY_LENGTH && (
        <Typography variant="body2" color="text.secondary">
          Enter at least {MIN_SEARCH_QUERY_LENGTH} characters to search across invoices, bills,
          parties, vouchers, employees, projects and sites.
        </Typography>
      )}

      {!error && !loading && trimmed.length >= MIN_SEARCH_QUERY_LENGTH && results.length === 0 && (
        <Typography variant="body2" color="text.secondary">
          No matching records found for &ldquo;{trimmed}&rdquo;.
        </Typography>
      )}

      {!error && results.length > 0 && (
        <Box>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
            Showing {results.length} of {totalCount} matching{' '}
            {totalCount === 1 ? 'record' : 'records'}
          </Typography>
          <List
            disablePadding
            aria-label="Search results"
            sx={maxHeight ? { maxHeight, overflowY: 'auto' } : undefined}
          >
            {results.map((item) => (
              <ListItemButton
                key={`${item.entityType}:${item.companyId}:${item.id}`}
                divider
                onClick={() => onSelect(item)}
                sx={{ alignItems: 'flex-start', py: 1.25 }}
              >
                <ListItemText
                  slotProps={{
                    primary: { component: 'div' },
                    secondary: { component: 'div' },
                  }}
                  primary={
                    <Stack
                      direction="row"
                      sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 0.75 }}
                    >
                      <Typography variant="subtitle2" component="span" sx={{ fontWeight: 600 }}>
                        {item.title}
                      </Typography>
                      <Chip size="small" variant="outlined" label={item.companyCode} />
                      <Chip
                        size="small"
                        color={entityChipColor(item.entityType)}
                        label={SEARCH_ENTITY_LABELS[item.entityType]}
                      />
                      {item.badgeLabel &&
                        item.badgeLabel !== SEARCH_ENTITY_LABELS[item.entityType] && (
                          <Chip size="small" variant="outlined" label={item.badgeLabel} />
                        )}
                    </Stack>
                  }
                  secondary={
                    <Stack
                      direction="row"
                      spacing={1.5}
                      sx={{
                        mt: 0.5,
                        justifyContent: 'space-between',
                        alignItems: 'baseline',
                        flexWrap: 'wrap',
                      }}
                    >
                      <Typography variant="body2" color="text.secondary" component="span">
                        {item.subtitle}
                        {item.date ? ` · ${formatIsoDate(item.date)}` : ''}
                      </Typography>
                      {item.amountPaise !== null && item.amountPaise !== undefined && (
                        <Typography
                          variant="body2"
                          color="text.primary"
                          component="span"
                          sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}
                        >
                          {formatPaise(item.amountPaise)}
                        </Typography>
                      )}
                    </Stack>
                  }
                />
              </ListItemButton>
            ))}
          </List>
        </Box>
      )}
    </Stack>
  );
}
