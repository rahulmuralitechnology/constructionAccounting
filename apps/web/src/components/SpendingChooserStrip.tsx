import { useState } from 'react';
import { Link as RouterLink } from 'react-router';
import Alert from '@mui/material/Alert';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

export type SpendingModuleKey = 'bills' | 'expenses' | 'claims' | 'petty_cash';

const STORAGE_KEY = 'ledgerworks.spendingGuide.dismissed';

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDismissed(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

const SPENDING_SCREENS: ReadonlyArray<{
  key: SpendingModuleKey;
  label: string;
  path: string;
  hint: string;
}> = [
  {
    key: 'bills',
    label: 'Purchase Bills',
    path: 'bills',
    hint: 'supplier or contractor invoices with GST/TDS',
  },
  {
    key: 'expenses',
    label: 'Office Expenses',
    path: 'expenses',
    hint: 'daily fuel, tea, utilities, or rent',
  },
  {
    key: 'petty_cash',
    label: 'Petty Cash',
    path: 'petty-cash',
    hint: 'site or office cash box spending',
  },
  {
    key: 'claims',
    label: 'Travel & Site Claims',
    path: 'claims',
    hint: 'staff out-of-pocket expenses',
  },
];

export function SpendingChooserStrip({
  companyId,
  current,
}: {
  companyId: string;
  current: SpendingModuleKey;
}) {
  const [dismissed, setDismissed] = useState(readDismissed);
  if (dismissed) return null;

  const others = SPENDING_SCREENS.filter((item) => item.key !== current);

  return (
    <Alert
      severity="info"
      variant="outlined"
      aria-label="Spending screen guide"
      onClose={() => {
        setDismissed(true);
        writeDismissed();
      }}
    >
      <Stack spacing={0.5}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          Not sure which spending screen to use?
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Switch in 1 click:{' '}
          {others.map((item, idx) => (
            <span key={item.key}>
              {idx > 0 ? ' · ' : ''}
              <Link
                component={RouterLink}
                to={`/c/${companyId}/${item.path}`}
                underline="hover"
                sx={{ fontWeight: 600 }}
              >
                {item.label}
              </Link>{' '}
              ({item.hint})
            </span>
          ))}
          .
        </Typography>
      </Stack>
    </Alert>
  );
}
