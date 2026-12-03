import { useCallback, useEffect, useRef, useState } from 'react';
import { useLoaderData, useNavigate, useSearchParams } from 'react-router';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import {
  MIN_SEARCH_QUERY_LENGTH,
  type CompanySummary,
  type GlobalSearchResponse,
  type GlobalSearchResult,
  type SearchEntityType,
} from '@ledgerworks/domain';
import { ApiError, globalSearch } from '../../api';
import { SearchControls, SearchResultList } from '../../components/SearchResultList';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface SearchPageData {
  companies: CompanySummary[];
  initialQuery: string;
  initialCompanyId: string;
  initialType: SearchEntityType | null;
  initialResponse: GlobalSearchResponse;
}

/** Dedicated `/search` page for deep-linked or full-page global search results. */
export function SearchPage() {
  const { companies, initialQuery, initialCompanyId, initialType, initialResponse } =
    useLoaderData() as SearchPageData;
  const navigate = useNavigate();
  const [, setSearchParams] = useSearchParams();
  const requestSeqRef = useRef(0);

  const [query, setQuery] = useState(initialQuery);
  const [companyId, setCompanyId] = useState(initialCompanyId);
  const [typeFilter, setTypeFilter] = useState<SearchEntityType | null>(initialType);
  const [results, setResults] = useState<GlobalSearchResult[]>(initialResponse.results);
  const [totalCount, setTotalCount] = useState(initialResponse.totalCount);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isFirstRender = useRef(true);

  useEffect(() => {
    setQuery(initialQuery);
    setCompanyId(initialCompanyId);
    setTypeFilter(initialType);
    setResults(initialResponse.results);
    setTotalCount(initialResponse.totalCount);
    setError(null);
    isFirstRender.current = true;
  }, [initialQuery, initialCompanyId, initialType, initialResponse]);

  const executeSearch = useCallback(
    async (nextQuery: string, nextCompanyId: string, nextType: SearchEntityType | null) => {
      const trimmed = nextQuery.trim();
      const params = new URLSearchParams();
      if (trimmed) params.set('q', trimmed);
      if (nextCompanyId) params.set('companyId', nextCompanyId);
      if (nextType) params.set('type', nextType);
      setSearchParams(params, { replace: true });

      const seq = ++requestSeqRef.current;
      if (trimmed.length < MIN_SEARCH_QUERY_LENGTH) {
        setResults([]);
        setTotalCount(0);
        setLoading(false);
        setError(null);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const res = await globalSearch({
          q: trimmed,
          companyId: nextCompanyId || null,
          type: nextType,
          limit: 100,
        });
        if (seq !== requestSeqRef.current) return;
        setResults(res.results);
        setTotalCount(res.totalCount);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        setResults([]);
        setTotalCount(0);
        setError(err instanceof ApiError ? err.message : 'Could not complete search.');
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [setSearchParams],
  );

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < MIN_SEARCH_QUERY_LENGTH) {
      void executeSearch(query, companyId, typeFilter);
      return;
    }
    // Clear stale results before debouncing so old rows do not linger for the new query.
    ++requestSeqRef.current;
    setResults([]);
    setTotalCount(0);
    setLoading(true);
    setError(null);
    const timer = setTimeout(() => {
      void executeSearch(query, companyId, typeFilter);
    }, 150);
    return () => clearTimeout(timer);
  }, [query, companyId, typeFilter, executeSearch]);

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Stack spacing={0.5}>
            <Button
              startIcon={<ArrowBackIcon />}
              onClick={() => navigate('/home')}
              sx={{ alignSelf: 'flex-start', mb: 0.5 }}
            >
              Back to home
            </Button>
            <Typography variant="h4" component="h1">
              Global search
            </Typography>
            <PageHelpLine />
            <Typography variant="body2" color="text.secondary">
              Search invoices, bills, parties, vouchers, employees, projects and sites across your
              permitted companies.
            </Typography>
          </Stack>
        </Stack>

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack spacing={2.5}>
            <SearchControls
              query={query}
              onQueryChange={setQuery}
              onSubmitImmediate={() => void executeSearch(query, companyId, typeFilter)}
              companyId={companyId}
              onCompanyIdChange={setCompanyId}
              typeFilter={typeFilter}
              onTypeFilterChange={setTypeFilter}
              companies={companies}
              autoFocus
            />
            <SearchResultList
              query={query}
              results={results}
              totalCount={totalCount}
              loading={loading}
              error={error}
              onSelect={(result) => navigate(result.route)}
            />
          </Stack>
        </Paper>
      </Stack>
    </Container>
  );
}
