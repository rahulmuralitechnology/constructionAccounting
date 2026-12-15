import { useState, type MouseEvent } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router';
import Badge from '@mui/material/Badge';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip, { type ChipProps } from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import NotificationsIcon from '@mui/icons-material/Notifications';
import NotificationsOffOutlinedIcon from '@mui/icons-material/NotificationsOffOutlined';
import {
  ALERT_SEVERITY_LABELS,
  ALERT_TYPE_LABELS,
  type AlertSeverity,
  type NotificationsResponse,
} from '@ledgerworks/domain';

export const NOTIFICATIONS_UPDATED_EVENT = 'ledgerworks:notifications-updated';

export function dispatchNotificationsUpdated(digest?: NotificationsResponse) {
  window.dispatchEvent(new CustomEvent(NOTIFICATIONS_UPDATED_EVENT, { detail: digest }));
}

function severityColor(severity: AlertSeverity): ChipProps['color'] {
  if (severity === 'error') return 'error';
  if (severity === 'warning') return 'warning';
  return 'info';
}

export function NotificationBell({
  notifications,
  currentCompanyId,
  onOpenRefresh,
}: {
  notifications: NotificationsResponse | null;
  currentCompanyId?: string;
  onOpenRefresh?: () => void;
}) {
  const navigate = useNavigate();
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

  const activeCount = notifications?.activeCount ?? 0;
  const mutedTypesCount = notifications?.mutedTypesCount ?? 0;
  const allMuted = notifications ? mutedTypesCount === notifications.preferences.length : false;
  const hasCritical =
    (notifications?.allAlertsSummaryByType.some(
      (item) => item.severity === 'error' && item.activeCount > 0,
    ) ||
      notifications?.alerts.some((item) => item.severity === 'error')) ??
    false;
  const previewAlerts = notifications?.alerts.slice(0, 5) ?? [];
  const notificationsHref = currentCompanyId
    ? `/c/${currentCompanyId}/notifications`
    : '/notifications';

  function handleOpen(event: MouseEvent<HTMLElement>) {
    setAnchorEl(event.currentTarget);
    onOpenRefresh?.();
  }

  function handleClose() {
    setAnchorEl(null);
  }

  const open = Boolean(anchorEl);

  return (
    <>
      <Tooltip title="Notifications & alerts">
        <IconButton
          color="inherit"
          aria-label="Notifications"
          aria-haspopup="true"
          aria-expanded={open ? 'true' : undefined}
          onClick={handleOpen}
        >
          <Badge
            badgeContent={activeCount}
            color={hasCritical ? 'error' : 'warning'}
            max={99}
          >
            {allMuted ? <NotificationsOffOutlinedIcon /> : <NotificationsIcon />}
          </Badge>
        </IconButton>
      </Tooltip>

      <Popover
        open={open}
        anchorEl={anchorEl}
        onClose={handleClose}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-label': 'Notifications preview',
            sx: { width: { xs: 'calc(100vw - 24px)', sm: 400 }, maxWidth: '92vw' },
          },
        }}
      >
        <Box
          sx={{
            px: 2,
            py: 1.5,
            bgcolor: (theme) => theme.palette.pastel.surface,
          }}
        >
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600, flexGrow: 1 }}>
              Notifications
            </Typography>
            <Chip
              size="small"
              color={activeCount > 0 ? (hasCritical ? 'error' : 'warning') : 'default'}
              label={`${activeCount} active`}
            />
            {mutedTypesCount > 0 && (
              <Chip
                size="small"
                variant="outlined"
                icon={<NotificationsOffOutlinedIcon />}
                label={`${mutedTypesCount} alert ${mutedTypesCount === 1 ? 'type' : 'types'} muted`}
              />
            )}
          </Stack>
        </Box>
        <Divider />

        {previewAlerts.length === 0 ? (
          <Box sx={{ px: 2, py: 3 }}>
            <Typography variant="body2" color="text.secondary">
              {mutedTypesCount > 0
                ? 'No active unmuted alerts right now.'
                : 'No active alerts right now.'}
            </Typography>
          </Box>
        ) : (
          <List disablePadding dense aria-label="Recent alerts">
            {previewAlerts.map((alert) => (
              <ListItemButton
                key={alert.id}
                divider
                onClick={() => {
                  handleClose();
                  navigate(alert.link);
                }}
                sx={{ alignItems: 'flex-start', py: 1.25, px: 2 }}
              >
                <ListItemText
                  primary={
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{ alignItems: 'center', mb: 0.5, flexWrap: 'wrap' }}
                    >
                      <Chip
                        size="small"
                        color={severityColor(alert.severity)}
                        label={ALERT_SEVERITY_LABELS[alert.severity]}
                      />
                      <Typography variant="caption" color="text.secondary">
                        {ALERT_TYPE_LABELS[alert.alertType]} · {alert.companyCode}
                      </Typography>
                    </Stack>
                  }
                  secondary={
                    <Box component="span" sx={{ display: 'block' }}>
                      <Typography
                        variant="body2"
                        color="text.primary"
                        component="span"
                        sx={{ display: 'block', fontWeight: 600 }}
                      >
                        {alert.title}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" component="span">
                        {alert.message}
                      </Typography>
                    </Box>
                  }
                />
              </ListItemButton>
            ))}
          </List>
        )}

        <Divider />
        <Box sx={{ p: 1.5 }}>
          <Button
            component={RouterLink}
            to={notificationsHref}
            onClick={handleClose}
            variant="contained"
            fullWidth
            size="small"
          >
            View notification centre & settings
          </Button>
        </Box>
      </Popover>
    </>
  );
}
