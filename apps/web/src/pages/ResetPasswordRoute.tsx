import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ResetPasswordPage } from '@ledgerworks/ui';
import { ApiError, confirmPasswordReset } from '../api';

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';
const INVALID_LINK_MESSAGE = 'This reset link is invalid or has expired. Request a new one.';

export function ResetPasswordRoute() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const [errorMessage, setErrorMessage] = useState<string | null>(
    token ? null : INVALID_LINK_MESSAGE,
  );
  const [linkInvalid, setLinkInvalid] = useState(!token);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(password: string) {
    if (!token) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await confirmPasswordReset(token, password);
      navigate('/?reason=password-reset', { replace: true });
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(error.message);
        setLinkInvalid(error.code === 'INVALID_RESET_TOKEN');
      } else {
        setErrorMessage(UNREACHABLE_MESSAGE);
      }
      setSubmitting(false);
    }
  }

  return (
    <ResetPasswordPage
      onSubmit={handleSubmit}
      onRequestNewLink={linkInvalid ? () => navigate('/forgot-password') : undefined}
      errorMessage={errorMessage}
      submitting={submitting}
    />
  );
}
