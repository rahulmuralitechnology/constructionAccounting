import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import CloseIcon from '@mui/icons-material/Close';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import type { SessionInfo } from '@ledgerworks/core';
import {
  MIN_SEARCH_QUERY_LENGTH,
  type CompanySummary,
  type GlobalSearchResult,
  type SearchEntityType,
} from '@ledgerworks/domain';
import { ApiError, globalSearch } from '../api';
import { getQuickJumpPages, type QuickJumpPage } from '../layout/navigation';
import { SearchControls, SearchResultList } from './SearchResultList';

export interface GlobalSearchDialogProps {
  open: boolean;
  companies: CompanySummary[];
  currentCompany?: CompanySummary;
  session?: SessionInfo;
  onClose: () => void;
}

/** Header-triggered command/search dialog available across all signed-in pages (Cmd+K / Ctrl+K). */
export function GlobalSearchDialog({
  open,
  companies,
  currentCompany,
  session,
  onClose,
}: GlobalSearchDialogProps) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const requestSeqRef = useRef(0);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightKeyRef = useRef<string | null>(null);

  const [query, setQuery] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [typeFilter, setTypeFilter] = useState<SearchEntityType | null>(null);
  const [results, setResults] = useState<GlobalSearchResult[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeJumpIndex, setActiveJumpIndex] = useState(-1);

  const allJumpPages = useMemo(
    () => getQuickJumpPages(session, companies, currentCompany),
    [session, companies, currentCompany],
  );

  const matchingPages = useMemo<QuickJumpPage[]>(() => {
    if (typeFilter !== null) return [];
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      return allJumpPages.slice(0, 6);
    }
    return allJumpPages
      .map((page) => {
        const labelLower = page.label.toLowerCase();
        const sectionLower = page.section.toLowerCase();
        let score = 0;
        if (labelLower === trimmed) score = 4;
        else if (labelLower.startsWith(trimmed)) score = 3;
        else if (labelLower.includes(trimmed)) score = 2;
        else if (
          sectionLower.includes(trimmed) ||
          page.keywords.some((kw) => kw.toLowerCase().includes(trimmed))
        ) {
          score = 1;
        }
        return { page, score };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map((entry) => entry.page);
  }, [allJumpPages, query, typeFilter]);

  useEffect(() => {
    setActiveJumpIndex(query.trim() && matchingPages.length > 0 ? 0 : -1);
  }, [query, matchingPages.length]);

  const runSearch = useCallback(
    async (nextQuery: string, nextCompanyId: string, nextType: SearchEntityType | null) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const trimmed = nextQuery.trim();
      if (trimmed.length < MIN_SEARCH_QUERY_LENGTH) {
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
        inFlightKeyRef.current = null;
        ++requestSeqRef.current;
        setResults([]);
        setTotalCount(0);
        setLoading(false);
        setError(null);
        return;
      }
      const requestKey = `${trimmed}\0${nextCompanyId}\0${nextType ?? ''}`;
      if (inFlightKeyRef.current === requestKey) {
        return;
      }
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      inFlightKeyRef.current = requestKey;
      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const res = await globalSearch(
          {
            q: trimmed,
            companyId: nextCompanyId || null,
            type: nextType,
            limit: 50,
          },
          { signal: controller.signal },
        );
        if (seq !== requestSeqRef.current) return;
        setResults(res.results);
        setTotalCount(res.totalCount);
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return;
        }
        if (seq !== requestSeqRef.current) return;
        setResults([]);
        setTotalCount(0);
        setError(err instanceof ApiError ? err.message : 'Could not complete search.');
      } finally {
        if (seq === requestSeqRef.current) {
          inFlightKeyRef.current = null;
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (!open) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      inFlightKeyRef.current = null;
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < MIN_SEARCH_QUERY_LENGTH) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      inFlightKeyRef.current = null;
      ++requestSeqRef.current;
      setResults([]);
      setTotalCount(0);
      setLoading(false);
      setError(null);
      return;
    }
    // Clear stale results from any previous query before debouncing so old rows cannot flash or get clicked.
    ++requestSeqRef.current;
    setResults([]);
    setTotalCount(0);
    setLoading(true);
    setError(null);
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      void runSearch(query, companyId, typeFilter);
    }, 150);
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [open, query, companyId, typeFilter, runSearch]);

  function openFullSearchPage() {
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (companyId) params.set('companyId', companyId);
    if (typeFilter) params.set('type', typeFilter);
    const qs = params.toString();
    onClose();
    navigate(qs ? `/search?${qs}` : '/search');
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (matchingPages.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveJumpIndex((prev) => (prev + 1) % matchingPages.length);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveJumpIndex((prev) => (prev <= 0 ? matchingPages.length - 1 : prev - 1));
      return;
    }
    if (event.key === 'Enter' && activeJumpIndex >= 0 && matchingPages[activeJumpIndex]) {
      event.preventDefault();
      onClose();
      navigate(matchingPages[activeJumpIndex]!.to);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="md"
      aria-labelledby="global-search-dialog-title"
    >
      <DialogTitle id="global-search-dialog-title">
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="h6" component="span">
            Global search
          </Typography>
          <IconButton aria-label="Close search" onClick={onClose} size="small">
            <CloseIcon />
          </IconButton>
        </Stack>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <SearchControls
            query={query}
            onQueryChange={setQuery}
            onSubmitImmediate={() => void runSearch(query, companyId, typeFilter)}
            onInputKeyDown={handleInputKeyDown}
            companyId={companyId}
            onCompanyIdChange={setCompanyId}
            typeFilter={typeFilter}
            onTypeFilterChange={setTypeFilter}
            companies={companies}
            inputRef={inputRef}
            autoFocus
          />
          {matchingPages.length > 0 && (
            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                Jump to page
              </Typography>
              <List disablePadding aria-label="Jump to page">
                {matchingPages.map((page, index) => (
                  <ListItemButton
                    key={page.id}
                    dense
                    divider
                    selected={index === activeJumpIndex}
                    onClick={() => {
                      onClose();
                      navigate(page.to);
                    }}
                  >
                    <ListItemText
                      primary={page.label}
                      secondary={page.section}
                    />
                    <Chip size="small" variant="outlined" label={page.section} />
                  </ListItemButton>
                ))}
              </List>
            </Box>
          )}
          <SearchResultList
            query={query}
            results={results}
            totalCount={totalCount}
            loading={loading}
            error={error}
            maxHeight={340}
            onSelect={(result) => {
              onClose();
              navigate(result.route);
            }}
          />
        </Stack>
      </DialogContent>
      <DialogActions
        sx={{
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 1,
          px: { xs: 2, sm: 3 },
        }}
      >
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: { xs: 'none', sm: 'block' } }}
        >
          Shortcut: Ctrl+K / Cmd+K · Use ↑↓ + Enter to jump
        </Typography>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', ml: 'auto' }}>
          <Button size="small" endIcon={<OpenInNewIcon />} onClick={openFullSearchPage}>
            Open full search page
          </Button>
          <Button size="small" onClick={onClose}>
            Close
          </Button>
        </Stack>
      </DialogActions>
    </Dialog>
  );
}
