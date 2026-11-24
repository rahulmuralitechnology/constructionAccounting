import { useState, type FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { AuthLayout } from './AuthLayout';

export interface ResetPasswordPageProps {
  onSubmit?: (password: string) => void | Promise<void>;
  /** Offered when the link is invalid or expired. */
  onRequestNewLink?: () => void;
  errorMessage?: string | null;
  submitting?: boolean;
  minLength?: number;
}

export function ResetPasswordPage({
  onSubmit,
  onRequestNewLink,
  errorMessage,
  submitting,
  minLength = 12,
}: ResetPasswordPageProps) {
  const [mismatch, setMismatch] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    const confirmation = String(form.get('confirmation') ?? '');
    if (password !== confirmation) {
      setMismatch(true);
      return;
    }
    setMismatch(false);
    void onSubmit?.(password);
  }

  return (
    <AuthLayout
      title="Choose a new password"
      description={`Use at least ${minLength} characters. You will be signed out of every device.`}
    >
      <Stack component="form" spacing={2} onSubmit={handleSubmit}>
        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
        <TextField
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          fullWidth
          slotProps={{ htmlInput: { minLength } }}
        />
        <TextField
          label="Confirm new password"
          name="confirmation"
          type="password"
          autoComplete="new-password"
          required
          fullWidth
          error={mismatch}
          helperText={mismatch ? 'The passwords do not match.' : undefined}
        />
        <Button type="submit" variant="contained" size="large" fullWidth disabled={submitting}>
          {submitting ? 'Saving…' : 'Set new password'}
        </Button>
        {onRequestNewLink && (
          <Link
            component="button"
            type="button"
            variant="body2"
            onClick={onRequestNewLink}
            sx={{ alignSelf: 'center' }}
          >
            Request a new reset link
          </Link>
        )}
      </Stack>
    </AuthLayout>
  );
}
