import { useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useLoaderData } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip, { type ChipProps } from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import EmailOutlinedIcon from '@mui/icons-material/EmailOutlined';
import NotificationsActiveOutlinedIcon from '@mui/icons-material/NotificationsActiveOutlined';
import NotificationsOffOutlinedIcon from '@mui/icons-material/NotificationsOffOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import RefreshIcon from '@mui/icons-material/Refresh';
import {
  ALERT_SEVERITY_LABELS,
  ALERT_TYPE_DESCRIPTIONS,
  ALERT_TYPE_LABELS,
  ALERT_TYPES,
  formatIsoDate,
  formatPaise,
  MAX_LOW_PETTY_CASH_PERCENT,
  MIN_LOW_PETTY_CASH_PERCENT,
  type AlertItem,
  type AlertSeverity,
  type AlertType,
  type CompanySummary,
  type NotificationsResponse,
  type UserAlertPreference,
} from '@ledgerworks/domain';
import {
  ApiError,
  getNotifications,
  sendNotificationEmailDigest,
  updateNotificationPreferences,
} from '../../api';
import { useSyncStatus } from '../../layout/AppLayout';
import { dispatchNotificationsUpdated } from './NotificationBell';
import { PageHelpLine } from '../../components/PageHelpLine';

export interface NotificationsPageData {
  companies: CompanySummary[];
  currentCompanyId: string | null;
  initialCompanyFilter: string;
  initialNotifications: NotificationsResponse;
}

type NotificationsTab = 'centre' | 'settings';

function severityColor(severity: AlertSeverity): ChipProps['color'] {
  if (severity === 'error') return 'error';
  if (severity === 'warning') return 'warning';
  return 'info';
}

export function NotificationsPage() {
  const { companies, currentCompanyId, initialCompanyFilter, initialNotifications } =
    useLoaderData() as NotificationsPageData;
  const syncStatus = useSyncStatus();

  const [tab, setTab] = useState<NotificationsTab>('centre');
  const [data, setData] = useState<NotificationsResponse>(initialNotifications);
  const [companyFilter, setCompanyFilter] = useState<string>(initialCompanyFilter);
  const [typeFilter, setTypeFilter] = useState<AlertType | 'all'>('all');
  const [loading, setLoading] = useState(false);
  const [busyType, setBusyType] = useState<AlertType | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [sendingDigest, setSendingDigest] = useState(false);
  const [feedback, setFeedback] = useState<{
    severity: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  const [draftPrefs, setDraftPrefs] = useState<UserAlertPreference[]>(
    initialNotifications.preferences,
  );
  const draftPrefsRef = useRef<UserAlertPreference[]>(initialNotifications.preferences);
  const prefRequestSeqRef = useRef(0);
  const updateDraftPrefs = (
    updater: UserAlertPreference[] | ((current: UserAlertPreference[]) => UserAlertPreference[]),
  ) => {
    const next = typeof updater === 'function' ? updater(draftPrefsRef.current) : updater;
    draftPrefsRef.current = next;
    setDraftPrefs(next);
  };

  const [thresholdText, setThresholdText] = useState<string>(
    String(
      initialNotifications.preferences.find((p) => p.alertType === 'low_petty_cash')
        ?.lowPettyCashPercent ?? 20,
    ),
  );
  const [thresholdError, setThresholdError] = useState<string | null>(null);

  useEffect(() => {
    ++prefRequestSeqRef.current;
    setData(initialNotifications);
    setCompanyFilter(initialCompanyFilter);
    updateDraftPrefs(initialNotifications.preferences);
    setThresholdText(
      String(
        initialNotifications.preferences.find((p) => p.alertType === 'low_petty_cash')
          ?.lowPettyCashPercent ?? 20,
      ),
    );
    setThresholdError(null);
    setFeedback(null);
    dispatchNotificationsUpdated(initialNotifications);
  }, [initialCompanyFilter, initialNotifications]);

  const activeCompanies = useMemo(
    () =>
      companies
        .filter((company) => company.status === 'active')
        .sort((a, b) => a.legalName.localeCompare(b.legalName, 'en-IN', { sensitivity: 'base' })),
    [companies],
  );

  function queryFor(filterValue: string) {
    return filterValue === 'all' ? {} : { companyId: filterValue };
  }

  async function refreshNotifications(filterValue = companyFilter) {
    const seq = ++prefRequestSeqRef.current;
    setLoading(true);
    setFeedback(null);
    try {
      const next = await getNotifications(queryFor(filterValue));
      if (seq !== prefRequestSeqRef.current) return;
      setData(next);
      updateDraftPrefs(next.preferences);
      setThresholdText(
        String(
          next.preferences.find((p) => p.alertType === 'low_petty_cash')?.lowPettyCashPercent ?? 20,
        ),
      );
      dispatchNotificationsUpdated(next);
    } catch (error) {
      if (seq !== prefRequestSeqRef.current) return;
      setFeedback({
        severity: 'error',
        message: error instanceof ApiError ? error.message : 'Could not load notifications.',
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleCompanyChange(nextCompany: string) {
    setCompanyFilter(nextCompany);
    await refreshNotifications(nextCompany);
  }

  async function handleQuickMute(alertType: AlertType) {
    const seq = ++prefRequestSeqRef.current;
    setBusyType(alertType);
    setFeedback(null);
    updateDraftPrefs((current) =>
      current.map((pref) =>
        pref.alertType === alertType ? { ...pref, inAppEnabled: false } : pref,
      ),
    );
    try {
      const next = await updateNotificationPreferences(
        [{ alertType, inAppEnabled: false }],
        queryFor(companyFilter),
      );
      const updated = next.preferences.find((pref) => pref.alertType === alertType);
      if (updated) {
        updateDraftPrefs((current) =>
          current.map((pref) => (pref.alertType === alertType ? updated : pref)),
        );
      }
      if (seq === prefRequestSeqRef.current) {
        setData(next);
        dispatchNotificationsUpdated(next);
      }
      setFeedback({
        severity: 'info',
        message: `${ALERT_TYPE_LABELS[alertType]} alerts muted. You can re-enable them anytime in Alert settings.`,
      });
    } catch (error) {
      updateDraftPrefs((current) =>
        current.map((pref) =>
          pref.alertType === alertType ? { ...pref, inAppEnabled: true } : pref,
        ),
      );
      setFeedback({
        severity: 'error',
        message: error instanceof ApiError ? error.message : 'Could not update alert preference.',
      });
    } finally {
      setBusyType(null);
    }
  }

  async function handleToggleSwitch(
    alertType: AlertType,
    field: 'inAppEnabled' | 'emailEnabled',
    checked: boolean,
  ) {
    const seq = ++prefRequestSeqRef.current;
    updateDraftPrefs((current) =>
      current.map((pref) => (pref.alertType === alertType ? { ...pref, [field]: checked } : pref)),
    );
    setBusyType(alertType);
    setFeedback(null);
    try {
      const next = await updateNotificationPreferences(
        [{ alertType, [field]: checked }],
        queryFor(companyFilter),
      );
      const updated = next.preferences.find((pref) => pref.alertType === alertType);
      if (updated) {
        updateDraftPrefs((current) =>
          current.map((pref) => (pref.alertType === alertType ? updated : pref)),
        );
      }
      if (seq === prefRequestSeqRef.current) {
        setData(next);
        dispatchNotificationsUpdated(next);
      }
    } catch (error) {
      updateDraftPrefs((current) =>
        current.map((pref) =>
          pref.alertType === alertType ? { ...pref, [field]: !checked } : pref,
        ),
      );
      setFeedback({
        severity: 'error',
        message: error instanceof ApiError ? error.message : 'Could not save alert preference.',
      });
    } finally {
      setBusyType(null);
    }
  }

  async function handleSaveSettings() {
    const parsedThreshold = Number(thresholdText.trim());
    if (
      !Number.isSafeInteger(parsedThreshold) ||
      parsedThreshold < MIN_LOW_PETTY_CASH_PERCENT ||
      parsedThreshold > MAX_LOW_PETTY_CASH_PERCENT
    ) {
      setThresholdError(
        `Enter a whole percentage between ${MIN_LOW_PETTY_CASH_PERCENT} and ${MAX_LOW_PETTY_CASH_PERCENT}.`,
      );
      return;
    }
    setThresholdError(null);
    const seq = ++prefRequestSeqRef.current;
    setSavingSettings(true);
    setFeedback(null);
    try {
      const payload = draftPrefsRef.current.map((pref) => ({
        alertType: pref.alertType,
        inAppEnabled: pref.inAppEnabled,
        emailEnabled: pref.emailEnabled,
        ...(pref.alertType === 'low_petty_cash' ? { lowPettyCashPercent: parsedThreshold } : {}),
      }));
      const next = await updateNotificationPreferences(payload, queryFor(companyFilter));
      if (seq === prefRequestSeqRef.current) {
        setData(next);
        updateDraftPrefs(next.preferences);
        setThresholdText(
          String(
            next.preferences.find((p) => p.alertType === 'low_petty_cash')?.lowPettyCashPercent ??
              20,
          ),
        );
        dispatchNotificationsUpdated(next);
      }
      setFeedback({
        severity: 'success',
        message: 'Alert settings saved.',
      });
    } catch (error) {
      setFeedback({
        severity: 'error',
        message: error instanceof ApiError ? error.message : 'Could not save alert settings.',
      });
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSendEmailDigest() {
    setSendingDigest(true);
    setFeedback(null);
    try {
      const result = await sendNotificationEmailDigest(queryFor(companyFilter));
      if (result.sent) {
        setFeedback({
          severity: 'success',
          message: `Email alert digest sent to ${result.recipient} (${result.alertCount} ${result.alertCount === 1 ? 'alert' : 'alerts'}).`,
        });
      } else {
        setFeedback({
          severity: 'info',
          message: result.reason ?? 'No active email-enabled alerts to send.',
        });
      }
    } catch (error) {
      setFeedback({
        severity: 'error',
        message: error instanceof ApiError ? error.message : 'Could not send email digest.',
      });
    } finally {
      setSendingDigest(false);
    }
  }

  const visibleAlerts = useMemo(
    () =>
      typeFilter === 'all'
        ? data.alerts
        : data.alerts.filter((alert) => alert.alertType === typeFilter),
    [data.alerts, typeFilter],
  );

  const groupedAlerts = useMemo(() => {
    const groups: { alertType: AlertType; label: string; items: AlertItem[] }[] = [];
    for (const alertType of ALERT_TYPES) {
      const items = visibleAlerts.filter((item) => item.alertType === alertType);
      if (items.length > 0) {
        groups.push({ alertType, label: ALERT_TYPE_LABELS[alertType], items });
      }
    }
    return groups;
  }, [visibleAlerts]);

  const backTo = currentCompanyId ? `/c/${currentCompanyId}/overview` : '/home';
  const backLabel = currentCompanyId ? 'Back to company' : 'Back to home';

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button component={RouterLink} to={backTo} startIcon={<ArrowBackIcon />} sx={{ mb: 1 }}>
            {backLabel}
          </Button>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
          >
            <Box>
              <Typography variant="h4" component="h1">
                Notifications & alerts
              </Typography>
              <PageHelpLine />
              <Typography variant="body2" color="text.secondary">
                Overdue balances, low petty cash funds, and project budget overruns across your
                permitted companies.
              </Typography>
            </Box>
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <Chip
                color={data.activeCount > 0 ? 'warning' : 'success'}
                icon={<NotificationsActiveOutlinedIcon />}
                label={`${data.activeCount} active ${data.activeCount === 1 ? 'alert' : 'alerts'}`}
                aria-label="Active alerts"
              />
              {data.mutedTypesCount > 0 && (
                <Chip
                  variant="outlined"
                  icon={<NotificationsOffOutlinedIcon />}
                  label={`${data.mutedTypesCount} alert ${data.mutedTypesCount === 1 ? 'type' : 'types'} muted`}
                  onClick={() => setTab('settings')}
                  aria-label="Muted alert types"
                />
              )}
            </Stack>
          </Stack>
        </Box>

        {feedback && (
          <Alert severity={feedback.severity} onClose={() => setFeedback(null)}>
            {feedback.message}
          </Alert>
        )}

        <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
          <Tabs
            value={tab}
            onChange={(_event, next: NotificationsTab) => setTab(next)}
            aria-label="Notifications tabs"
            variant="scrollable"
            scrollButtons="auto"
            allowScrollButtonsMobile
          >
            <Tab value="centre" label="Notification centre" />
            <Tab value="settings" label="Alert settings" />
          </Tabs>
        </Box>

        {tab === 'centre' && (
          <Stack spacing={3}>
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Stack
                direction={{ xs: 'column', md: 'row' }}
                spacing={2}
                sx={{ alignItems: { md: 'center' } }}
              >
                <TextField
                  select
                  label="Company"
                  size="small"
                  value={companyFilter}
                  onChange={(event) => void handleCompanyChange(event.target.value)}
                  sx={{ minWidth: { xs: 0, sm: 260 } }}
                >
                  <MenuItem value="all">All my companies</MenuItem>
                  {activeCompanies.map((company) => (
                    <MenuItem key={company.id} value={company.id}>
                      {company.code} · {company.legalName}
                    </MenuItem>
                  ))}
                </TextField>

                <TextField
                  select
                  label="Alert type"
                  size="small"
                  value={typeFilter}
                  onChange={(event) => setTypeFilter(event.target.value as AlertType | 'all')}
                  sx={{ minWidth: { xs: 0, sm: 220 } }}
                >
                  <MenuItem value="all">All alert types</MenuItem>
                  {ALERT_TYPES.map((type) => (
                    <MenuItem key={type} value={type}>
                      {ALERT_TYPE_LABELS[type]}
                    </MenuItem>
                  ))}
                </TextField>

                <Box sx={{ flexGrow: 1 }} />

                <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<RefreshIcon />}
                    onClick={() => void refreshNotifications()}
                    disabled={loading}
                  >
                    Refresh
                  </Button>
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<EmailOutlinedIcon />}
                    onClick={() => void handleSendEmailDigest()}
                    disabled={sendingDigest || Boolean(syncStatus?.offline)}
                  >
                    Send email digest
                  </Button>
                </Stack>
              </Stack>

              <Stack
                direction="row"
                spacing={1}
                sx={{ mt: 2, flexWrap: 'wrap', gap: 1 }}
                aria-label="Alert type summary"
              >
                {data.allAlertsSummaryByType.map((summary) => (
                  <Chip
                    key={summary.alertType}
                    size="small"
                    clickable
                    variant={typeFilter === summary.alertType ? 'filled' : 'outlined'}
                    color={
                      summary.muted
                        ? 'default'
                        : summary.activeCount > 0
                          ? severityColor(summary.severity)
                          : 'default'
                    }
                    label={
                      summary.muted
                        ? `${summary.label} (muted)`
                        : `${summary.label}: ${summary.activeCount}`
                    }
                    onClick={() =>
                      setTypeFilter((prev) =>
                        prev === summary.alertType ? 'all' : summary.alertType,
                      )
                    }
                  />
                ))}
              </Stack>
            </Paper>

            {groupedAlerts.length === 0 ? (
              <Alert
                severity="info"
                action={
                  data.mutedTypesCount > 0 ? (
                    <Button color="inherit" size="small" onClick={() => setTab('settings')}>
                      Manage settings
                    </Button>
                  ) : undefined
                }
              >
                {data.mutedTypesCount > 0 && data.totalUnfilteredCount > 0
                  ? `No active unmuted alerts match the current filter (${data.mutedAlertsCount} hidden by muted alert types).`
                  : 'No active alerts match the current filter.'}
              </Alert>
            ) : (
              <Stack spacing={2.5}>
                {groupedAlerts.map((group) => (
                  <Paper
                    key={group.alertType}
                    variant="outlined"
                    component="section"
                    aria-label={group.label}
                  >
                    <Stack
                      direction="row"
                      spacing={1.5}
                      sx={{
                        px: 2.5,
                        py: 1.5,
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                      }}
                    >
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <Typography variant="h6" component="h2">
                          {group.label}
                        </Typography>
                        <Chip size="small" label={group.items.length} />
                      </Stack>
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<NotificationsOffOutlinedIcon />}
                        onClick={() => void handleQuickMute(group.alertType)}
                        disabled={busyType === group.alertType}
                      >
                        Mute this type
                      </Button>
                    </Stack>
                    <Divider />
                    <List disablePadding>
                      {group.items.map((item, idx) => (
                        <ListItem
                          key={item.id}
                          divider={idx < group.items.length - 1}
                          sx={{
                            px: 2.5,
                            py: 1.75,
                            gap: 2,
                            flexWrap: 'wrap',
                            alignItems: 'center',
                          }}
                        >
                          <Chip
                            size="small"
                            color={severityColor(item.severity)}
                            label={ALERT_SEVERITY_LABELS[item.severity]}
                          />
                          <Box sx={{ flex: '1 1 280px', minWidth: 0 }}>
                            <Typography variant="subtitle2" component="p" sx={{ fontWeight: 600 }}>
                              {item.title}
                            </Typography>
                            <Typography variant="body2" color="text.secondary">
                              {item.message}
                            </Typography>
                            <Stack
                              direction="row"
                              spacing={1}
                              sx={{ mt: 0.75, flexWrap: 'wrap', alignItems: 'center', gap: 0.75 }}
                            >
                              <Chip
                                size="small"
                                variant="outlined"
                                label={`${item.companyCode} · ${item.companyName}`}
                              />
                              <Chip size="small" variant="outlined" label={item.metricLabel} />
                              {item.date && (
                                <Typography variant="caption" color="text.secondary">
                                  {formatIsoDate(item.date)}
                                </Typography>
                              )}
                              {item.amountPaise !== null && (
                                <Typography
                                  variant="caption"
                                  sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}
                                >
                                  {formatPaise(item.amountPaise)}
                                </Typography>
                              )}
                            </Stack>
                          </Box>
                          <Button
                            component={RouterLink}
                            to={item.link}
                            size="small"
                            variant="contained"
                            endIcon={<OpenInNewIcon />}
                          >
                            Open
                          </Button>
                        </ListItem>
                      ))}
                    </List>
                  </Paper>
                ))}
              </Stack>
            )}
          </Stack>
        )}

        {tab === 'settings' && (
          <Stack spacing={2.5}>
            {draftPrefs.map((pref) => {
              const label = ALERT_TYPE_LABELS[pref.alertType];
              return (
                <Paper
                  key={pref.alertType}
                  variant="outlined"
                  component="section"
                  aria-label={label}
                  sx={{ p: 2.5 }}
                >
                  <Stack spacing={1.5}>
                    <Stack
                      direction="row"
                      spacing={1.5}
                      sx={{
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                      }}
                    >
                      <Box>
                        <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
                          {label}
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                          {ALERT_TYPE_DESCRIPTIONS[pref.alertType]}
                        </Typography>
                      </Box>
                      <Chip
                        size="small"
                        color={pref.inAppEnabled ? 'success' : 'default'}
                        variant={pref.inAppEnabled ? 'outlined' : 'filled'}
                        label={pref.inAppEnabled ? 'Active' : 'Muted'}
                      />
                    </Stack>

                    <Stack
                      direction={{ xs: 'column', sm: 'row' }}
                      spacing={2}
                      sx={{ alignItems: { sm: 'center' }, pt: 0.5 }}
                    >
                      <FormControlLabel
                        control={
                          <Switch
                            checked={pref.inAppEnabled}
                            disabled={busyType === pref.alertType || savingSettings}
                            onChange={(_event, checked) =>
                              void handleToggleSwitch(pref.alertType, 'inAppEnabled', checked)
                            }
                          />
                        }
                        label="In-app alerts"
                      />
                      <FormControlLabel
                        control={
                          <Switch
                            checked={pref.emailEnabled}
                            disabled={busyType === pref.alertType || savingSettings}
                            onChange={(_event, checked) =>
                              void handleToggleSwitch(pref.alertType, 'emailEnabled', checked)
                            }
                          />
                        }
                        label="Email alerts"
                      />

                      {pref.alertType === 'low_petty_cash' && (
                        <TextField
                          label="Low petty cash threshold (%)"
                          type="number"
                          size="small"
                          value={thresholdText}
                          onChange={(event) => {
                            setThresholdText(event.target.value);
                            setThresholdError(null);
                          }}
                          error={Boolean(thresholdError)}
                          helperText={
                            thresholdError ??
                            `Alert at or below this % of float (${MIN_LOW_PETTY_CASH_PERCENT}–${MAX_LOW_PETTY_CASH_PERCENT}%).`
                          }
                          slotProps={{
                            htmlInput: {
                              min: MIN_LOW_PETTY_CASH_PERCENT,
                              max: MAX_LOW_PETTY_CASH_PERCENT,
                              step: 1,
                            },
                          }}
                          sx={{ width: { xs: '100%', sm: 280 } }}
                        />
                      )}
                    </Stack>
                  </Stack>
                </Paper>
              );
            })}

            <Box>
              <Button
                variant="contained"
                onClick={() => void handleSaveSettings()}
                disabled={savingSettings}
              >
                Save settings
              </Button>
            </Box>
          </Stack>
        )}
      </Stack>
    </Container>
  );
}
