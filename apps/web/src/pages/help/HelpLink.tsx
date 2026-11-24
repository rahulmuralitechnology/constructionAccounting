import { Link as RouterLink } from 'react-router';
import Button from '@mui/material/Button';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';

export function HelpLink({
  guideId,
  label,
  companyId,
}: {
  guideId: string;
  label: string;
  companyId?: string;
}) {
  const params = new URLSearchParams({ guide: guideId });
  if (companyId) params.set('companyId', companyId);

  return (
    <Button
      component={RouterLink}
      to={`/help?${params.toString()}`}
      size="small"
      variant="text"
      startIcon={<HelpOutlineIcon />}
    >
      {label}
    </Button>
  );
}
