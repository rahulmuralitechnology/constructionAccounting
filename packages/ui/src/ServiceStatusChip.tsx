import Chip from '@mui/material/Chip';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import type { ServiceStatus } from '@ledgerworks/core';

const LABELS: Record<ServiceStatus, string> = {
  healthy: 'Healthy',
  unavailable: 'Unavailable',
};

export function ServiceStatusChip({ status }: { status: ServiceStatus }) {
  const healthy = status === 'healthy';
  return (
    <Chip
      size="small"
      variant="outlined"
      color={healthy ? 'success' : 'error'}
      icon={healthy ? <CheckCircleIcon /> : <ErrorIcon />}
      label={LABELS[status]}
    />
  );
}
