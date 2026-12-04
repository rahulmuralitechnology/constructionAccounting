import { useState } from 'react';
import { useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Snackbar from '@mui/material/Snackbar';
import {
  can,
  formatTaxSignoffWarning,
  type CompanySummary,
  type TaxSignoffState,
} from '@ledgerworks/domain';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { TaxSignoffDialog } from './TaxSignoffDialog';

export interface TaxSignoffBannerProps {
  company: CompanySummary;
  signoff: TaxSignoffState | null;
  onSignedOff?: (next: TaxSignoffState) => void;
}

/**
 * Non-blocking warning banner shown on production tax screens until a CA sign-off covers the
 * latest tax codes and TDS configuration.
 */
export function TaxSignoffBanner({ company, signoff, onSignedOff }: TaxSignoffBannerProps) {
  const revalidator = useRevalidator();
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const canAdmin = !isOfflineReadOnly && can(company.role, 'accounting', 'admin');
  const warning = signoff && signoff.warningRequired ? formatTaxSignoffWarning(signoff) : null;

  return (
    <>
      {warning && (
        <Alert
          severity="warning"
          role="alert"
          aria-label="Tax configuration sign-off warning"
          action={
            canAdmin ? (
              <Button
                color="inherit"
                size="small"
                variant="outlined"
                onClick={() => setDialogOpen(true)}
                sx={{ whiteSpace: 'nowrap' }}
              >
                Record CA sign-off
              </Button>
            ) : undefined
          }
        >
          {warning}
        </Alert>
      )}

      {dialogOpen && (
        <TaxSignoffDialog
          companyId={company.id}
          onClose={() => setDialogOpen(false)}
          onSignedOff={(next) => {
            setDialogOpen(false);
            setNotice('CA tax configuration sign-off recorded.');
            onSignedOff?.(next);
            void revalidator.revalidate();
          }}
        />
      )}

      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </>
  );
}
