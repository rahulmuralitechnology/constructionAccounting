import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import InputAdornment from '@mui/material/InputAdornment';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import SearchIcon from '@mui/icons-material/Search';

export type TaskGroupKey = 'spending' | 'billing' | 'site' | 'accounting';

export interface TaskScenario {
  id: string;
  group: TaskGroupKey;
  groupLabel: string;
  happened: string;
  targetLabel: string;
  description: string;
  keywords: readonly string[];
  requiresAccountingCreate?: boolean;
  requiresProjectsView?: boolean;
  resolvePath: (
    companyId: string,
    activeProjects: readonly { id: string; name: string }[],
  ) => string;
}

export const TASK_SCENARIOS: readonly TaskScenario[] = [
  {
    id: 'supplier-bill',
    group: 'spending',
    groupLabel: 'Buying & Spending (Money going out)',
    happened: 'A supplier or contractor gave us a bill',
    targetLabel: 'Purchase Bill',
    description: 'Use this for invoices from material suppliers or subcontractors.',
    keywords: ['cement', 'steel', 'material', 'subcontractor', 'vendor', 'invoice', 'credit'],
    requiresAccountingCreate: true,
    resolvePath: (companyId) => `/c/${companyId}/bills/new`,
  },
  {
    id: 'office-expense',
    group: 'spending',
    groupLabel: 'Buying & Spending (Money going out)',
    happened: 'Small daily office cost (tea, fuel, electricity, stationery)',
    targetLabel: 'Office Expense',
    description: 'Quick everyday expense entry without full supplier bill details.',
    keywords: ['petrol', 'diesel', 'repair', 'rent', 'utility', 'receipt', 'tea', 'electricity'],
    requiresAccountingCreate: true,
    resolvePath: (companyId) => `/c/${companyId}/expenses/new`,
  },
  {
    id: 'petty-cash',
    group: 'spending',
    groupLabel: 'Buying & Spending (Money going out)',
    happened: 'Small cash spent from the site or office cash box',
    targetLabel: 'Petty Cash',
    description: 'Record site cash box spending, count cash on hand, or request top-up.',
    keywords: ['cash box', 'site cash', 'float', 'imprest'],
    requiresAccountingCreate: true,
    resolvePath: (companyId) => `/c/${companyId}/petty-cash`,
  },
  {
    id: 'travel-claim',
    group: 'spending',
    groupLabel: 'Buying & Spending (Money going out)',
    happened: 'Staff paid from their own pocket (travel or site expense)',
    targetLabel: 'Travel & Site Claim',
    description: 'Log employee taxi, hotel, meal, or per-km allowance to reimburse later.',
    keywords: [
      'taxi',
      'hotel',
      'food',
      'km',
      'allowance',
      'tada',
      'ta/da',
      'reimbursement',
      'travel',
    ],
    requiresAccountingCreate: true,
    resolvePath: (companyId) => `/c/${companyId}/claims/new`,
  },
  {
    id: 'payment-made',
    group: 'spending',
    groupLabel: 'Buying & Spending (Money going out)',
    happened: 'Paid money to a supplier or contractor for a bill',
    targetLabel: 'Payment Made',
    description: 'Record bank transfer, UPI, cheque, or cash paid against an unpaid bill.',
    keywords: ['pay bill', 'bank transfer', 'cheque', 'upi', 'settle payable', 'supplier payment'],
    requiresAccountingCreate: true,
    resolvePath: (companyId) => `/c/${companyId}/payments/new`,
  },
  {
    id: 'client-invoice',
    group: 'billing',
    groupLabel: 'Clients & Billing (Money coming in)',
    happened: 'Send a bill to a client for work completed',
    targetLabel: 'Client Invoice',
    description: 'Create a milestone, agreed-rate, cost-plus, or direct client invoice.',
    keywords: ['customer', 'ra bill', 'milestone', 'progress claim', 'billing'],
    requiresAccountingCreate: true,
    resolvePath: (companyId) => `/c/${companyId}/invoices/new`,
  },
  {
    id: 'money-received',
    group: 'billing',
    groupLabel: 'Clients & Billing (Money coming in)',
    happened: 'A client paid us money',
    targetLabel: 'Money Received',
    description: 'Record incoming bank or cash receipt and match it to client invoices.',
    keywords: ['customer receipt', 'collection', 'incoming payment', 'client paid'],
    requiresAccountingCreate: true,
    resolvePath: (companyId) => `/c/${companyId}/receipts/new`,
  },
  {
    id: 'site-operations',
    group: 'site',
    groupLabel: 'Construction Site Work',
    happened: 'Mark daily labour attendance, site materials, or equipment hire',
    targetLabel: 'Project Site Operations',
    description:
      'Open your project Site Operations tab for attendance, GRN/issues, and machine hire.',
    keywords: [
      'workers',
      'muster',
      'grn',
      'stock',
      'machine',
      'crane',
      'excavator',
      'attendance',
      'labour',
    ],
    requiresProjectsView: true,
    resolvePath: (companyId, activeProjects) =>
      activeProjects.length === 1
        ? `/c/${companyId}/projects/${activeProjects[0]!.id}?tab=operations`
        : `/c/${companyId}/projects`,
  },
  {
    id: 'banking-transfer',
    group: 'accounting',
    groupLabel: 'Bank, Contacts & Direct Accounting',
    happened: 'Move money between our own bank and cash accounts',
    targetLabel: 'Banking & Transfers',
    description: 'Deposit cash to bank, withdraw cash, or transfer between company bank accounts.',
    keywords: ['contra', 'withdraw', 'deposit', 'transfer', 'bank'],
    requiresAccountingCreate: true,
    resolvePath: (companyId) => `/c/${companyId}/banking`,
  },
  {
    id: 'new-contact',
    group: 'accounting',
    groupLabel: 'Bank, Contacts & Direct Accounting',
    happened: 'Add a new client, supplier, contractor, or employee',
    targetLabel: 'New Contact',
    description: 'Save contact details and payment terms once to reuse everywhere.',
    keywords: ['party', 'vendor', 'customer', 'staff', 'contractor', 'employee'],
    requiresAccountingCreate: true,
    resolvePath: (companyId) => `/c/${companyId}/parties/new`,
  },
  {
    id: 'journal-voucher',
    group: 'accounting',
    groupLabel: 'Bank, Contacts & Direct Accounting',
    happened: 'Direct cash/bank entry or accounting journal (CA / Accountant)',
    targetLabel: 'Money In / Out & Journals',
    description: 'Guided receipt/payment/transfer or full double-entry debit/credit journal.',
    keywords: ['voucher', 'debit', 'credit', 'adjustment', 'journal'],
    requiresAccountingCreate: true,
    resolvePath: (companyId) => `/c/${companyId}/vouchers/new`,
  },
];

const GROUP_ORDER: readonly TaskGroupKey[] = ['spending', 'billing', 'site', 'accounting'];

export interface TaskChooserDialogProps {
  open: boolean;
  onClose: () => void;
  companyId: string;
  canCreateAccounting: boolean;
  canViewProjects: boolean;
  canCreateProjects?: boolean;
  activeProjects?: readonly { id: string; name: string }[];
}

export function TaskChooserDialog({
  open,
  onClose,
  companyId,
  canCreateAccounting,
  canViewProjects,
  activeProjects = [],
}: TaskChooserDialogProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');

  const filteredScenarios = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TASK_SCENARIOS.filter((scenario) => {
      if (scenario.requiresAccountingCreate && !canCreateAccounting) return false;
      if (scenario.requiresProjectsView && !canViewProjects) return false;
      if (!q) return true;
      return (
        scenario.happened.toLowerCase().includes(q) ||
        scenario.targetLabel.toLowerCase().includes(q) ||
        scenario.description.toLowerCase().includes(q) ||
        scenario.keywords.some((kw) => kw.toLowerCase().includes(q))
      );
    });
  }, [canCreateAccounting, canViewProjects, query]);

  const grouped = useMemo(() => {
    return GROUP_ORDER.map((groupKey) => {
      const items = filteredScenarios.filter((s) => s.group === groupKey);
      return items.length > 0 ? { key: groupKey, label: items[0]!.groupLabel, items } : null;
    }).filter((g): g is NonNullable<typeof g> => g !== null);
  }, [filteredScenarios]);

  function handleSelect(scenario: TaskScenario) {
    const path = scenario.resolvePath(companyId, activeProjects);
    setQuery('');
    onClose();
    navigate(path);
  }

  return (
    <Dialog
      open={open}
      onClose={() => {
        setQuery('');
        onClose();
      }}
      fullWidth
      maxWidth="md"
      aria-labelledby="task-chooser-title"
    >
      <DialogTitle id="task-chooser-title" sx={{ pb: 0.5 }}>
        What happened today?
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, fontWeight: 400 }}>
          Pick what actually happened in plain English and we’ll take you straight to the right
          screen.
        </Typography>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <TextField
            autoFocus
            fullWidth
            size="small"
            label="Search what happened"
            placeholder="e.g. bought cement, paid driver, client paid, fuel, attendance…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" color="action" />
                  </InputAdornment>
                ),
              },
            }}
          />

          {grouped.length === 0 ? (
            <Box sx={{ py: 4, textAlign: 'center' }}>
              <Typography color="text.secondary">
                No matching tasks found for “{query}”. Try words like bill, fuel, taxi, client, or
                attendance.
              </Typography>
            </Box>
          ) : (
            <Stack spacing={2}>
              {grouped.map((group, groupIndex) => (
                <Box key={group.key}>
                  {groupIndex > 0 && <Divider sx={{ mb: 1.5 }} />}
                  <Typography
                    variant="overline"
                    color="text.secondary"
                    sx={{ display: 'block', mb: 0.5, fontWeight: 700 }}
                  >
                    {group.label}
                  </Typography>
                  <List dense disablePadding aria-label={group.label}>
                    {group.items.map((scenario) => (
                      <ListItemButton
                        key={scenario.id}
                        onClick={() => handleSelect(scenario)}
                        sx={{
                          borderRadius: 1.5,
                          mb: 0.5,
                          border: 1,
                          borderColor: 'divider',
                          '&:hover': {
                            borderColor: 'primary.light',
                            bgcolor: (theme) => theme.palette.pastel.lavender,
                          },
                        }}
                      >
                        <ListItemText
                          primary={
                            <Stack
                              direction="row"
                              spacing={1}
                              useFlexGap
                              sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                            >
                              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                {scenario.happened}
                              </Typography>
                              <Chip
                                size="small"
                                color="primary"
                                variant="outlined"
                                label={scenario.targetLabel}
                              />
                            </Stack>
                          }
                          secondary={scenario.description}
                        />
                      </ListItemButton>
                    ))}
                  </List>
                </Box>
              ))}
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.5 }}>
        <Button
          onClick={() => {
            setQuery('');
            onClose();
          }}
        >
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}
