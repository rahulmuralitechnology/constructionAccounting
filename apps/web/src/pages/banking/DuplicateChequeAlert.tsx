import { useCallback, useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import {
  CHEQUE_SOURCE_LABELS,
  formatDuplicateChequeWarning,
  formatIsoDate,
  formatPaise,
  normalizeChequeNumber,
  type ChequeCheckResponse,
  type ChequeDirection,
  type PaymentMode,
} from '@ledgerworks/domain';
import { checkDuplicateCheque } from '../../api';

export function useDuplicateChequeCheck({
  companyId,
  mode,
  ledgerId,
  chequeNumber,
  direction,
}: {
  companyId: string;
  mode: PaymentMode;
  ledgerId: string;
  chequeNumber: string;
  direction: ChequeDirection;
}) {
  const normalized = normalizeChequeNumber(chequeNumber);
  const lookupKey =
    mode === 'cheque' && ledgerId && normalized ? `${direction}:${ledgerId}:${normalized}` : '';

  const [state, setState] = useState<{
    key: string;
    result: ChequeCheckResponse;
  } | null>(null);
  const [confirmedKey, setConfirmedKey] = useState('');
  const [requireConfirmErrorKey, setRequireConfirmErrorKey] = useState('');

  useEffect(() => {
    if (!lookupKey) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void checkDuplicateCheque(companyId, {
        ledgerId,
        chequeNumber: normalized,
        direction,
      })
        .then((result) => {
          if (!cancelled) {
            setState({ key: lookupKey, result });
          }
        })
        .catch(() => {
          // Non-blocking: server still validates and returns warnings on save.
        });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [companyId, direction, ledgerId, lookupKey, normalized]);

  const checkResult = lookupKey && state?.key === lookupKey ? state.result : null;
  const confirmed = Boolean(lookupKey) && confirmedKey === lookupKey;
  const duplicateError =
    Boolean(lookupKey) &&
    requireConfirmErrorKey === lookupKey &&
    checkResult?.duplicate &&
    !confirmed
      ? 'Tick the confirmation box above to record a duplicate cheque number.'
      : null;

  const setConfirmed = useCallback(
    (next: boolean) => {
      setConfirmedKey(next ? lookupKey : '');
      if (next) setRequireConfirmErrorKey('');
    },
    [lookupKey],
  );

  const verifyBeforeSubmit = useCallback(async (): Promise<boolean> => {
    if (!lookupKey) return true;
    let active = state?.key === lookupKey ? state.result : null;
    if (!active) {
      try {
        active = await checkDuplicateCheque(companyId, {
          ledgerId,
          chequeNumber: normalized,
          direction,
        });
        setState({ key: lookupKey, result: active });
      } catch {
        return true;
      }
    }
    if (active.duplicate && confirmedKey !== lookupKey) {
      setRequireConfirmErrorKey(lookupKey);
      return false;
    }
    return true;
  }, [companyId, confirmedKey, direction, ledgerId, lookupKey, normalized, state]);

  return {
    checkResult,
    confirmed,
    setConfirmed,
    duplicateError,
    verifyBeforeSubmit,
  };
}

export function DuplicateChequeAlert({
  checkResult,
  confirmed,
  onConfirmChange,
  error,
}: {
  checkResult: ChequeCheckResponse | null;
  confirmed: boolean;
  onConfirmChange: (next: boolean) => void;
  error?: string | null;
}) {
  if (!checkResult?.duplicate || checkResult.matches.length === 0) return null;

  return (
    <Alert severity="warning" role="alert" aria-label="Duplicate cheque number warning">
      <AlertTitle>Duplicate cheque number</AlertTitle>
      <Stack spacing={1}>
        <Typography variant="body2">
          {formatDuplicateChequeWarning(checkResult.normalizedChequeNumber, checkResult.matches)}
        </Typography>
        <Stack component="ul" spacing={0.25} sx={{ m: 0, pl: 2.5 }}>
          {checkResult.matches.slice(0, 5).map((match) => (
            <Typography key={match.id} component="li" variant="body2">
              {`${CHEQUE_SOURCE_LABELS[match.sourceType]} · ${match.documentNumber}${match.partyName ? ` (${match.partyName})` : ''} · ${formatIsoDate(match.paymentDate)} · ${formatPaise(match.amountPaise)}`}
            </Typography>
          ))}
        </Stack>
        <FormControlLabel
          control={
            <Checkbox checked={confirmed} onChange={(_, checked) => onConfirmChange(checked)} />
          }
          label="Record anyway despite duplicate cheque number"
        />
        {error && (
          <Typography variant="caption" color="error" component="p">
            {error}
          </Typography>
        )}
      </Stack>
    </Alert>
  );
}
