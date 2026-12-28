import { useState } from 'react';
import { Link as RouterLink } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import HourglassTopOutlinedIcon from '@mui/icons-material/HourglassTopOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import type {
  LinkedPeriodBillLock,
  PeriodEditLockInfo,
  PeriodEditLockStatus,
} from '@ledgerworks/domain';
import {
  ApiError,
  approvePeriodBillUnlock,
  rejectPeriodBillUnlock,
  relockPeriodBill,
  requestPeriodBillUnlock,
} from '../api';
import { dispatchNotificationsUpdated } from '../pages/notifications/NotificationBell';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

function formatTimestamp(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function PeriodLockStatusChip({ status }: { status?: PeriodEditLockStatus }) {
  const effective: PeriodEditLockStatus = status ?? 'locked';
  if (effective === 'unlocked') {
    return (
      <Chip
        size="small"
        variant="outlined"
        color="info"
        icon={<LockOpenOutlinedIcon fontSize="small" />}
        label="Unlocked"
      />
    );
  }
  if (effective === 'unlock_requested') {
    return (
      <Chip
        size="small"
        variant="outlined"
        color="warning"
        icon={<HourglassTopOutlinedIcon fontSize="small" />}
        label="Unlock requested"
      />
    );
  }
  return (
    <Chip
      size="small"
      variant="outlined"
      color="default"
      icon={<LockOutlinedIcon fontSize="small" />}
      label="Locked"
    />
  );
}

type DialogKind = 'request' | 'approve' | 'reject' | 'lock' | null;

export interface PeriodBillLockBannerProps {
  companyId: string;
  isOwner: boolean;
  /** Full mode on the Period Bill invoice page itself. */
  periodBillInvoiceId?: string;
  periodBillInvoiceNumber?: string;
  editLock?: PeriodEditLockInfo;
  /** Compact mode on linked bills, expenses, claims, receipts, or vouchers. */
  linkedLock?: LinkedPeriodBillLock | null;
  disabled?: boolean;
  onUpdated: (notice: string) => void | Promise<void>;
}

export function PeriodBillLockBanner({
  companyId,
  isOwner,
  periodBillInvoiceId,
  periodBillInvoiceNumber,
  editLock,
  linkedLock,
  disabled = false,
  onUpdated,
}: PeriodBillLockBannerProps) {
  const [dialogKind, setDialogKind] = useState<DialogKind>(null);
  const [textValue, setTextValue] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const invoiceId = linkedLock ? linkedLock.invoiceId : periodBillInvoiceId;
  const invoiceNumber = linkedLock ? linkedLock.invoiceNumber : periodBillInvoiceNumber;
  const status: PeriodEditLockStatus = linkedLock
    ? linkedLock.status
    : (editLock?.status ?? 'locked');

  if (!invoiceId || !invoiceNumber) return null;

  const isCompact = Boolean(linkedLock);
  const invoiceHref = `/c/${companyId}/invoices/${invoiceId}`;

  function openDialog(kind: DialogKind) {
    setTextValue('');
    setFieldError(null);
    setDialogKind(kind);
  }

  function closeDialog() {
    if (submitting) return;
    setDialogKind(null);
    setFieldError(null);
  }

  async function handleSubmit() {
    if (!dialogKind || !invoiceId) return;
    if (dialogKind === 'request' && textValue.trim().length < 5) {
      setFieldError('Enter at least 5 characters explaining why this edit is needed.');
      return;
    }
    setSubmitting(true);
    setFieldError(null);
    try {
      let notice = '';
      if (dialogKind === 'request') {
        await requestPeriodBillUnlock(companyId, invoiceId, textValue.trim());
        notice = `Unlock request sent to the owner for period bill ${invoiceNumber}.`;
      } else if (dialogKind === 'approve') {
        await approvePeriodBillUnlock(companyId, invoiceId, textValue.trim());
        notice = `Period bill ${invoiceNumber} unlocked for editing.`;
        dispatchNotificationsUpdated();
      } else if (dialogKind === 'reject') {
        await rejectPeriodBillUnlock(companyId, invoiceId, textValue.trim());
        notice = `Unlock request rejected for period bill ${invoiceNumber}.`;
        dispatchNotificationsUpdated();
      } else if (dialogKind === 'lock') {
        await relockPeriodBill(companyId, invoiceId, textValue.trim());
        notice = `Period bill ${invoiceNumber} re-locked.`;
        dispatchNotificationsUpdated();
      }
      setDialogKind(null);
      setTextValue('');
      await onUpdated(notice);
    } catch (error) {
      setFieldError(error instanceof ApiError ? error.message : UNREACHABLE);
    } finally {
      setSubmitting(false);
    }
  }

  const severity =
    status === 'unlock_requested' ? 'warning' : status === 'unlocked' ? 'info' : 'warning';

  const icon =
    status === 'unlocked' ? (
      <LockOpenOutlinedIcon fontSize="inherit" />
    ) : status === 'unlock_requested' ? (
      <HourglassTopOutlinedIcon fontSize="inherit" />
    ) : (
      <LockOutlinedIcon fontSize="inherit" />
    );

  return (
    <>
      <Alert
        severity={severity}
        icon={icon}
        aria-label="Period bill edit lock status"
        action={
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ flexWrap: 'wrap', alignItems: 'center' }}
          >
            {isCompact && isOwner && status === 'unlock_requested' && (
              <Button
                component={RouterLink}
                to={invoiceHref}
                color="inherit"
                size="small"
                variant="outlined"
              >
                Review unlock request
              </Button>
            )}
            {!isOwner && status === 'locked' && (
              <Button
                color="inherit"
                size="small"
                variant="outlined"
                startIcon={<LockOpenOutlinedIcon fontSize="small" />}
                disabled={disabled}
                onClick={() => openDialog('request')}
              >
                Request owner unlock
              </Button>
            )}
            {!isCompact && isOwner && status === 'locked' && (
              <Button
                color="inherit"
                size="small"
                variant="outlined"
                startIcon={<LockOpenOutlinedIcon fontSize="small" />}
                disabled={disabled}
                onClick={() => openDialog('approve')}
              >
                Unlock for editing
              </Button>
            )}
            {!isCompact && isOwner && status === 'unlock_requested' && (
              <>
                <Button
                  color="inherit"
                  size="small"
                  variant="contained"
                  startIcon={<CheckCircleOutlineIcon fontSize="small" />}
                  disabled={disabled}
                  onClick={() => openDialog('approve')}
                >
                  Approve &amp; unlock
                </Button>
                <Button
                  color="inherit"
                  size="small"
                  variant="outlined"
                  startIcon={<CancelOutlinedIcon fontSize="small" />}
                  disabled={disabled}
                  onClick={() => openDialog('reject')}
                >
                  Reject request
                </Button>
              </>
            )}
            {!isCompact && isOwner && status === 'unlocked' && (
              <Button
                color="inherit"
                size="small"
                variant="outlined"
                startIcon={<LockOutlinedIcon fontSize="small" />}
                disabled={disabled}
                onClick={() => openDialog('lock')}
              >
                Re-lock period bill
              </Button>
            )}
          </Stack>
        }
      >
        <Stack spacing={0.5}>
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ alignItems: 'center', flexWrap: 'wrap' }}
          >
            <PeriodLockStatusChip status={status} />
            <Typography variant="body2" fontWeight={600} component="span">
              {isCompact ? (
                <>
                  Linked to period bill{' '}
                  <Link component={RouterLink} to={invoiceHref} color="inherit" underline="always">
                    {invoiceNumber}
                  </Link>
                </>
              ) : status === 'locked' ? (
                'Locked against edits without owner permission'
              ) : status === 'unlock_requested' ? (
                'Owner unlock request pending'
              ) : (
                'Unlocked by owner for editing'
              )}
            </Typography>
          </Stack>

          {status === 'locked' && (
            <Typography variant="body2">
              {isCompact
                ? isOwner
                  ? 'This record is part of a generated period bill. As owner, you can still make changes directly or manage the lock on the period bill.'
                  : 'Edits, reversals, debit notes, and allocation changes are blocked until the owner unlocks the period bill.'
                : isOwner
                  ? 'Accountants cannot edit, delete, reverse, or raise credit/debit notes on this period bill or its linked records until you unlock it. As owner, you can act directly.'
                  : 'Accountants cannot edit, delete, reverse, raise credit/debit notes, or modify records linked to this period bill without owner approval.'}
            </Typography>
          )}

          {status === 'unlock_requested' && (
            <Typography variant="body2">
              {isCompact
                ? isOwner
                  ? `An accountant requested permission to unlock ${invoiceNumber}. Review the request on the period bill.`
                  : 'Waiting for owner approval. Editing remains blocked until the owner unlocks the period bill.'
                : `${editLock?.requestedByName || 'An accountant'} requested unlock${
                    editLock?.requestedAt ? ` on ${formatTimestamp(editLock.requestedAt)}` : ''
                  }${editLock?.requestReason ? `: "${editLock.requestReason}"` : '.'}`}
            </Typography>
          )}

          {status === 'unlocked' && (
            <Typography variant="body2">
              {isCompact
                ? `Unlocked by the owner for editing. All changes are recorded in Audit History.`
                : `Unlocked by ${editLock?.unlockedByName || 'the owner'}${
                    editLock?.unlockedAt ? ` on ${formatTimestamp(editLock.unlockedAt)}` : ''
                  }. All changes are recorded in Audit History.${
                    editLock?.decisionNote ? ` Note: "${editLock.decisionNote}"` : ''
                  }`}
            </Typography>
          )}

          {!isCompact && status === 'locked' && editLock?.decisionNote && (
            <Typography variant="caption" color="text.secondary">
              Last owner decision note: &ldquo;{editLock.decisionNote}&rdquo;
            </Typography>
          )}
        </Stack>
      </Alert>

      <Dialog
        open={dialogKind !== null}
        onClose={closeDialog}
        fullWidth
        maxWidth="sm"
        aria-labelledby="period-lock-dialog-title"
      >
        <DialogTitle id="period-lock-dialog-title">
          {dialogKind === 'request'
            ? `Request owner unlock for ${invoiceNumber}`
            : dialogKind === 'approve'
              ? `Unlock period bill ${invoiceNumber}`
              : dialogKind === 'reject'
                ? `Reject unlock request for ${invoiceNumber}`
                : `Re-lock period bill ${invoiceNumber}`}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography variant="body2" color="text.secondary">
              {dialogKind === 'request'
                ? 'Explain what needs to be corrected on this period bill or its linked records. The owner will receive a notification.'
                : dialogKind === 'approve'
                  ? 'Unlocking lets the accountant edit, reverse, or adjust this period bill and its linked records. All changes are logged in Audit History.'
                  : dialogKind === 'reject'
                    ? 'The period bill and all linked records will remain locked against accountant edits.'
                    : 'Re-locking immediately freezes this period bill and all linked records again against accountant edits.'}
            </Typography>
            <TextField
              autoFocus
              fullWidth
              multiline
              minRows={3}
              required={dialogKind === 'request'}
              label={dialogKind === 'request' ? 'Reason for unlock request' : 'Note (optional)'}
              value={textValue}
              onChange={(event) => {
                setTextValue(event.target.value);
                if (fieldError) setFieldError(null);
              }}
              error={Boolean(fieldError)}
              helperText={fieldError ?? undefined}
              inputProps={{ maxLength: 500 }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDialog} disabled={submitting}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color={dialogKind === 'reject' ? 'warning' : 'primary'}
            onClick={() => void handleSubmit()}
            disabled={submitting}
          >
            {dialogKind === 'request'
              ? 'Send unlock request'
              : dialogKind === 'approve'
                ? 'Approve & unlock'
                : dialogKind === 'reject'
                  ? 'Reject request'
                  : 'Re-lock'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
