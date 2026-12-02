import type { FormEvent, ReactNode } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { AuthLayout } from './AuthLayout';
import { APP_NAME } from './BrandLogo';

export interface LoginPageProps {
  onSubmit?: (credentials: { email: string; password: string }) => void | Promise<void>;
  /** Shown when sign-in fails, e.g. wrong password or account locked. */
  errorMessage?: string | null;
  /** Informational message, e.g. why the user was signed out. */
  noticeMessage?: string | null;
  submitting?: boolean;
  onForgotPassword?: () => void;
  /** Extra content below the form, e.g. the desktop app's server connection. */
  footer?: ReactNode;
}

export function LoginPage({
  onSubmit,
  errorMessage,
  noticeMessage,
  submitting,
  onForgotPassword,
  footer,
}: LoginPageProps) {
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void onSubmit?.({
      email: String(form.get('email') ?? ''),
      password: String(form.get('password') ?? ''),
    });
  }

  return (
    <AuthLayout
      title={`Sign in to ${APP_NAME}`}
      description="Accounting and construction operations for your companies."
    >
      <Stack component="form" spacing={2} onSubmit={handleSubmit}>
        {noticeMessage && <Alert severity="info">{noticeMessage}</Alert>}
        {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          required
          fullWidth
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          fullWidth
        />
        <Button type="submit" variant="contained" size="large" fullWidth disabled={submitting}>
          {submitting ? 'Signing in…' : 'Sign in'}
        </Button>
        {onForgotPassword && (
          <Link
            component="button"
            type="button"
            variant="body2"
            onClick={onForgotPassword}
            sx={{ alignSelf: 'center' }}
          >
            Forgot password?
          </Link>
        )}
      </Stack>
      {footer}
    </AuthLayout>
  );
}
