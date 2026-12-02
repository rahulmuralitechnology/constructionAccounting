import { useState } from 'react';
import { useLoaderData, useNavigate, useSearchParams } from 'react-router';
import { LoginPage, MfaChallengePage } from '@ledgerworks/ui';
import { ApiError, login, verifyMfa } from '../api';
import { resolveLandingPath, SIGN_IN_NOTICES, type LoginData, type SignInReason } from '../session';
import { ServerConnectionNote } from './server/ServerConnectionNote';

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function LoginRoute() {
  const { connection } = useLoaderData() as LoginData;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [challengeToken, setChallengeToken] = useState<string | null>(null);

  const reason = searchParams.get('reason') as SignInReason | null;
  const noticeMessage = reason ? (SIGN_IN_NOTICES[reason] ?? null) : null;

  function fail(error: unknown) {
    setErrorMessage(error instanceof ApiError ? error.message : UNREACHABLE_MESSAGE);
    setSubmitting(false);
  }

  async function handleSubmit(credentials: { email: string; password: string }) {
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await login(credentials);
      if (result.mfaRequired) {
        setChallengeToken(result.challengeToken);
        setSubmitting(false);
      } else {
        navigate(await resolveLandingPath(result.session), { replace: true });
      }
    } catch (error) {
      fail(error);
    }
  }

  async function handleCode(code: string) {
    if (!challengeToken) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const session = await verifyMfa(challengeToken, code);
      navigate(await resolveLandingPath(session), { replace: true });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'MFA_CHALLENGE_EXPIRED') {
        setChallengeToken(null);
      }
      fail(error);
    }
  }

  if (challengeToken) {
    return (
      <MfaChallengePage
        onSubmit={handleCode}
        onCancel={() => {
          setChallengeToken(null);
          setErrorMessage(null);
        }}
        errorMessage={errorMessage}
        submitting={submitting}
      />
    );
  }

  return (
    <LoginPage
      onSubmit={handleSubmit}
      errorMessage={errorMessage}
      noticeMessage={errorMessage ? null : noticeMessage}
      submitting={submitting}
      onForgotPassword={() => navigate('/forgot-password')}
      footer={connection && <ServerConnectionNote connection={connection} />}
    />
  );
}
