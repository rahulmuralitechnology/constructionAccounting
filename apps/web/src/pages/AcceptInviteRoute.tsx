import { useState } from 'react';
import { useLoaderData, useNavigate, useSearchParams } from 'react-router';
import type { InvitationInfo } from '@ledgerworks/domain';
import { AcceptInvitePage } from '@ledgerworks/ui';
import { ApiError, acceptInvitation, getInvitation } from '../api';

const UNREACHABLE_MESSAGE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export type AcceptInviteData = { invitee: InvitationInfo } | { invitee: null; message: string };

export async function acceptInviteLoader({ request }: { request: Request }) {
  const token = new URL(request.url).searchParams.get('token');
  if (!token) {
    return { invitee: null, message: 'This invitation link is incomplete.' };
  }
  try {
    return { invitee: await getInvitation(token) };
  } catch (error) {
    if (error instanceof ApiError) return { invitee: null, message: error.message };
    return { invitee: null, message: UNREACHABLE_MESSAGE };
  }
}

export function AcceptInviteRoute() {
  const data = useLoaderData() as AcceptInviteData;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [invitee, setInvitee] = useState(data.invitee);
  const [errorMessage, setErrorMessage] = useState(data.invitee ? null : data.message);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(password: string) {
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await acceptInvitation(searchParams.get('token') ?? '', password);
      navigate('/?reason=invited', { replace: true });
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(error.message);
        if (error.code === 'INVALID_INVITATION') setInvitee(null);
      } else {
        setErrorMessage(UNREACHABLE_MESSAGE);
      }
      setSubmitting(false);
    }
  }

  return (
    <AcceptInvitePage
      invitee={invitee}
      onSubmit={handleSubmit}
      onSignIn={invitee ? undefined : () => navigate('/')}
      errorMessage={errorMessage}
      submitting={submitting}
    />
  );
}
