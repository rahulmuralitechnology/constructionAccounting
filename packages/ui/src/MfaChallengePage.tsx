import { useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { AuthLayout } from './AuthLayout';

export interface MfaChallengePageProps {
  onSubmit?: (code: string) => void | Promise<void>;
  onCancel?: () => void;
  errorMessage?: string | null;
  submitting?: boolean;
}

/** Second sign-in step for users with two-step verification turned on. */
export function MfaChallengePage({
  onSubmit,
  onCancel,
  errorMessage,
  submitting,
}: MfaChallengePageProps) {
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = String(new FormData(form).get('code') ?? '');
    form.reset();
    void onSubmit?.(code);
  }

  return (
    <AuthLayout
      title="Two-step verification"
      description={
        useRecoveryCode
          ? 'Enter one of the recovery codes you saved when you set up two-step verification. Each code works once.'
          : 'Enter the 6-digit code from the authenticator app on your phone.'
      }
    >
      <Stack component="form" spacing={2} onSubmit={handleSubmit}>
        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
        {useRecoveryCode ? (
          <TextField
            key="recovery"
            label="Recovery code"
            name="code"
            autoComplete="off"
            required
            fullWidth
            autoFocus
          />
        ) : (
          <TextField
            key="totp"
            label="Authentication code"
            name="code"
            autoComplete="one-time-code"
            required
            fullWidth
            autoFocus
            slotProps={{ htmlInput: { inputMode: 'numeric', pattern: '[0-9 ]*', maxLength: 7 } }}
          />
        )}
        <Button type="submit" variant="contained" size="large" fullWidth disabled={submitting}>
          {submitting ? 'Verifying…' : 'Verify'}
        </Button>
        <Link
          component="button"
          type="button"
          variant="body2"
          onClick={() => setUseRecoveryCode((current) => !current)}
          sx={{ alignSelf: 'center' }}
        >
          {useRecoveryCode ? 'Use your authenticator app instead' : 'Use a recovery code instead'}
        </Link>
        {onCancel && (
          <Link
            component="button"
            type="button"
            variant="body2"
            onClick={onCancel}
            sx={{ alignSelf: 'center' }}
          >
            Back to sign in
          </Link>
        )}
      </Stack>
    </AuthLayout>
  );
}
