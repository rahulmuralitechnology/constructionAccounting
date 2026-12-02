import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ForgotPasswordPage } from '@ledgerworks/ui';
import { ApiError, requestPasswordReset } from '../api';

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function ForgotPasswordRoute() {
  const navigate = useNavigate();
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(email: string) {
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const { validForMinutes } = await requestPasswordReset(email);
      setConfirmation(
        `If an account exists for ${email}, we have sent it a reset link. The link works once and expires in ${validForMinutes} minutes.`,
      );
    } catch (error) {
      setErrorMessage(error instanceof ApiError ? error.message : UNREACHABLE_MESSAGE);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ForgotPasswordPage
      onSubmit={handleSubmit}
      onBackToSignIn={() => navigate('/')}
      confirmationMessage={confirmation}
      errorMessage={errorMessage}
      submitting={submitting}
    />
  );
}
