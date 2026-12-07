import { useState } from 'react';
import { useRevalidator } from 'react-router';
import Button from '@mui/material/Button';
import { ApiError, cancelDocument } from '../api';

/** Cancels an entry that has not been posted, releasing any work or costs billed on it. */
export function CancelDraftButton({
  companyId,
  kind,
  id,
  disabled,
  onError,
}: {
  companyId: string;
  kind: Parameters<typeof cancelDocument>[1];
  id: string;
  disabled?: boolean;
  onError: (message: string) => void;
}) {
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      color="error"
      disabled={busy || disabled}
      onClick={() => {
        if (!window.confirm('Cancel this draft? You can still edit it to bring it back.')) return;
        setBusy(true);
        cancelDocument(companyId, kind, id)
          .then(() => revalidator.revalidate())
          .catch((caught: unknown) =>
            onError(caught instanceof ApiError ? caught.message : 'Could not reach the server.'),
          )
          .finally(() => setBusy(false));
      }}
    >
      Cancel draft
    </Button>
  );
}
