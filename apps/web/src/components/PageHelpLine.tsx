import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { pageHelpFor } from '../help/pageHelp';

type PlacedSetter = (updater: (count: number) => number) => void;

const PageHelpPlacedContext = createContext<PlacedSetter | null>(null);

/**
 * Wraps the page area. Pages that show <PageHelpLine /> under their title tell the provider,
 * so the layout only falls back to showing the line at the top when a page does not.
 */
export function PageHelpProvider({
  children,
}: {
  children: (pageHasOwnLine: boolean) => ReactNode;
}) {
  const [placed, setPlaced] = useState(0);
  return (
    <PageHelpPlacedContext.Provider value={setPlaced}>
      {children(placed > 0)}
    </PageHelpPlacedContext.Provider>
  );
}

function HelpText({ text, sx }: { text: string; sx?: object }) {
  return (
    <Box
      role="note"
      aria-label="About this page"
      sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', color: 'text.secondary', ...sx }}
    >
      <InfoOutlinedIcon sx={{ fontSize: 18, mt: '2px' }} />
      <Typography variant="body2">{text}</Typography>
    </Box>
  );
}

/** Plain-English "what is this page?" line. Put it directly under the page title. */
export function PageHelpLine({ color }: { color?: string } = {}) {
  const { pathname } = useLocation();
  const setPlaced = useContext(PageHelpPlacedContext);
  useLayoutEffect(() => {
    if (!setPlaced) return;
    setPlaced((count) => count + 1);
    return () => setPlaced((count) => count - 1);
  }, [setPlaced]);
  const text = pageHelpFor(pathname);
  return text ? <HelpText text={text} sx={{ mt: 0.75, ...(color ? { color } : {}) }} /> : null;
}

/** Fallback used by the layout for pages that do not place their own line. */
export function PageHelpFallback() {
  const { pathname } = useLocation();
  const text = pageHelpFor(pathname);
  return text ? <HelpText text={text} /> : null;
}
