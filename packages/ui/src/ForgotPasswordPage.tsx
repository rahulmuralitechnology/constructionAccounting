import type { FormEvent } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { AuthLayout } from './AuthLayout';

export interface ForgotPasswordPageProps {
  onSubmit?: (email: string) => void | Promise<void>;
  onBackToSignIn?: () => void;
  /** Set once the request is accepted; replaces the form with a confirmation. */
  confirmationMessage?: string | null;
  errorMessage?: string | null;
  submitting?: boolean;
}

export function ForgotPasswordPage({
  onSubmit,
  onBackToSignIn,
  confirmationMessage,
  errorMessage,
  submitting,
}: ForgotPasswordPageProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onSubmit?.(String(new FormData(event.currentTarget).get('email') ?? ''));
  }

  const backLink = onBackToSignIn && (
    <Link
      component="button"
      type="button"
      variant="body2"
      onClick={onBackToSignIn}
      sx={{ alignSelf: 'center' }}
    >
      Back to sign in
    </Link>
  );

  return (
    <AuthLayout
      title="Reset your password"
      description="Enter the email you sign in with and we will send you a link to set a new password."
    >
      {confirmationMessage ? (
        <Stack spacing={2}>
          <Alert severity="success">{confirmationMessage}</Alert>
          {backLink}
        </Stack>
      ) : (
        <Stack component="form" spacing={2} onSubmit={handleSubmit}>
          {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
          <TextField
            label="Email"
            name="email"
            type="email"
            autoComplete="username"
            required
            fullWidth
          />
          <Button type="submit" variant="contained" size="large" fullWidth disabled={submitting}>
            {submitting ? 'Sending…' : 'Send reset link'}
          </Button>
          {backLink}
        </Stack>
      )}
    </AuthLayout>
  );
}
