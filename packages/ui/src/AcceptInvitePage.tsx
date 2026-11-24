import { useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { AuthLayout } from './AuthLayout';

export interface AcceptInvitePageProps {
  /** The invited person; null when the link is invalid, so only the error is shown. */
  invitee: { email: string; displayName: string } | null;
  onSubmit?: (password: string) => void | Promise<void>;
  onSignIn?: () => void;
  errorMessage?: string | null;
  submitting?: boolean;
  minLength?: number;
}

export function AcceptInvitePage({
  invitee,
  onSubmit,
  onSignIn,
  errorMessage,
  submitting,
  minLength = 12,
}: AcceptInvitePageProps) {
  const [mismatch, setMismatch] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    if (password !== String(form.get('confirmation') ?? '')) {
      setMismatch(true);
      return;
    }
    setMismatch(false);
    void onSubmit?.(password);
  }

  return (
    <AuthLayout
      title="Accept your invitation"
      description={
        invitee
          ? `Welcome, ${invitee.displayName}. Choose a password of at least ${minLength} characters to finish setting up your account.`
          : 'This invitation can no longer be used.'
      }
    >
      <Stack component="form" spacing={2} onSubmit={handleSubmit}>
        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
        {invitee && (
          <>
            <TextField
              label="Email"
              name="username"
              value={invitee.email}
              autoComplete="username"
              fullWidth
              slotProps={{ htmlInput: { readOnly: true } }}
            />
            <TextField
              label="Password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              fullWidth
              slotProps={{ htmlInput: { minLength } }}
            />
            <TextField
              label="Confirm password"
              name="confirmation"
              type="password"
              autoComplete="new-password"
              required
              fullWidth
              error={mismatch}
              helperText={mismatch ? 'The passwords do not match.' : undefined}
            />
            <Button type="submit" variant="contained" size="large" fullWidth disabled={submitting}>
              {submitting ? 'Saving…' : 'Accept invitation'}
            </Button>
          </>
        )}
        {onSignIn && (
          <Link
            component="button"
            type="button"
            variant="body2"
            onClick={onSignIn}
            sx={{ alignSelf: 'center' }}
          >
            Go to sign in
          </Link>
        )}
      </Stack>
    </AuthLayout>
  );
}
