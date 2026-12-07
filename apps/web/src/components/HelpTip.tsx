import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';

/** Compact accessible `?` helper icon showing a plain-English tooltip explanation. */
export function HelpTip({ label, title }: { label: string; title: string }) {
  return (
    <Tooltip title={title} arrow enterTouchDelay={0}>
      <IconButton
        // A span, because these sit inside accordion headers, which are already buttons.
        component="span"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
        size="small"
        aria-label={`Help: ${label}`}
        sx={{ p: 0.25, color: 'text.secondary' }}
      >
        <HelpOutlineIcon sx={{ fontSize: 16 }} />
      </IconButton>
    </Tooltip>
  );
}
