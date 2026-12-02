import { useState } from 'react';
import { useNavigate } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { formatPaise, type RecurringBillReminder } from '@ledgerworks/domain';
import { ApiError, generateRecurringBill, skipRecurringBill } from '../../api';

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

/** Recurring bills that are due or coming up, with actions for reminder-only templates. */
export function RecurringRemindersPanel({
  companyId,
  reminders,
  canCreate,
  canEdit,
  onChanged,
}: {
  companyId: string;
  reminders: RecurringBillReminder[];
  canCreate: boolean;
  canEdit: boolean;
  onChanged: (notice: string) => Promise<void>;
}) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (reminders.length === 0) return null;

  async function act(reminder: RecurringBillReminder, action: 'create' | 'skip') {
    setBusy(reminder.recurringBillId);
    setError(null);
    try {
      if (action === 'create') {
        const bill = await generateRecurringBill(companyId, reminder.recurringBillId);
        navigate(`/c/${companyId}/bills/${bill.billId}`, {
          state: { notice: `Draft bill ${bill.supplierInvoiceNumber} created.` },
        });
        return;
      }
      await skipRecurringBill(companyId, reminder.recurringBillId);
      await onChanged(`Skipped ${reminder.name} for this period.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : UNREACHABLE);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Paper variant="outlined" component="section" aria-labelledby="recurring-reminders-title">
      <Box sx={{ p: 3, pb: 2 }}>
        <Typography id="recurring-reminders-title" variant="h6" component="h2">
          Recurring bill reminders
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Rent, utilities and subscriptions that are due or coming up.
        </Typography>
      </Box>
      <Stack spacing={1.5} sx={{ px: 3, pb: 3 }}>
        {error && <Alert severity="error">{error}</Alert>}
        {reminders.map((reminder) => (
          <Alert
            key={reminder.recurringBillId}
            severity={reminder.kind === 'due' ? 'warning' : 'info'}
            aria-label={`Reminder: ${reminder.name}`}
            action={
              reminder.action === 'reminder' && (
                <Stack direction="row" spacing={1}>
                  {canCreate && (
                    <Button
                      color="inherit"
                      size="small"
                      disabled={busy === reminder.recurringBillId}
                      aria-label={`Create draft bill for ${reminder.name}`}
                      onClick={() => void act(reminder, 'create')}
                    >
                      Create draft bill
                    </Button>
                  )}
                  {canEdit && reminder.kind === 'due' && (
                    <Button
                      color="inherit"
                      size="small"
                      disabled={busy === reminder.recurringBillId}
                      aria-label={`Skip ${reminder.name}`}
                      onClick={() => void act(reminder, 'skip')}
                    >
                      Skip
                    </Button>
                  )}
                </Stack>
              )
            }
          >
            {reminder.message} {formatPaise(reminder.totalPaise)} including GST.
          </Alert>
        ))}
      </Stack>
    </Paper>
  );
}

/** Notice for draft bills created automatically when bills were opened. */
export function generatedNotice(created: { supplierInvoiceNumber: string }[]): string | null {
  if (created.length === 0) return null;
  const references = created.map((bill) => bill.supplierInvoiceNumber).join(', ');
  return created.length === 1
    ? `Created 1 draft bill from recurring bills: ${references}.`
    : `Created ${created.length} draft bills from recurring bills: ${references}.`;
}
