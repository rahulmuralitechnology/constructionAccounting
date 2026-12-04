import { useNavigate } from 'react-router';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CloseIcon from '@mui/icons-material/Close';
import type { CompanySummary } from '@ledgerworks/domain';

interface WorkflowStep {
  step: number;
  title: string;
  description: string;
  done?: boolean;
  badge?: string;
  onClick: () => void;
}

export interface DailyWorkflowGuideProps {
  company: CompanySummary;
  pendingApprovalsCount: number;
  hasContacts: boolean;
  hasProjects: boolean;
  onOpenTaskChooser: () => void;
  dismissed: boolean;
  onDismiss: () => void;
}

export function DailyWorkflowGuide({
  company,
  pendingApprovalsCount,
  hasContacts,
  hasProjects,
  onOpenTaskChooser,
  dismissed,
  onDismiss,
}: DailyWorkflowGuideProps) {
  const navigate = useNavigate();
  const base = `/c/${company.id}`;
  const isOwnerView = company.role === null;

  if (dismissed) return null;

  const steps: WorkflowStep[] = isOwnerView
    ? [
        {
          step: 1,
          title: 'Check Cash & Dues',
          description: 'See today’s bank/cash balances and overdue bills.',
          onClick: () => navigate(`${base}/cash-position`),
        },
        {
          step: 2,
          title: 'Review Approvals',
          description: 'Approve or send back items submitted by your team.',
          badge: pendingApprovalsCount > 0 ? `${pendingApprovalsCount} waiting` : undefined,
          onClick: () => navigate('/owner-approvals'),
        },
        {
          step: 3,
          title: 'Track Project Profit',
          description: 'Compare budgets vs actual site costs and margins.',
          onClick: () => navigate(`${base}/project-reports`),
        },
        {
          step: 4,
          title: 'Review Group Summary',
          description: 'View Profit & Loss and your all-company dashboard.',
          onClick: () => navigate('/owner-dashboard'),
        },
      ]
    : [
        {
          step: 1,
          title: 'Add Contacts & Projects',
          description: 'Save suppliers, clients, workers, and active sites once.',
          done: hasContacts && hasProjects,
          onClick: () => navigate(`${base}/parties`),
        },
        {
          step: 2,
          title: 'Record Daily Work',
          description: 'Bills, expenses, or site attendance — let us help you pick.',
          onClick: onOpenTaskChooser,
        },
        {
          step: 3,
          title: 'Send to Owner',
          description: 'Submit drafts so the Owner can review and approve them.',
          badge: pendingApprovalsCount > 0 ? `${pendingApprovalsCount} waiting` : undefined,
          onClick: () => navigate(`${base}/approvals`),
        },
        {
          step: 4,
          title: 'Settle Payments',
          description: 'Pay suppliers or record money received from clients.',
          onClick: () => navigate(`${base}/payments/new`),
        },
      ];

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-label="How daily work flows here"
      sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 1.5 }}
    >
      <Stack spacing={1.75}>
        <Stack
          direction="row"
          spacing={1}
          sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
        >
          <Box>
            <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 700 }}>
              How daily work flows here
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {isOwnerView
                ? 'Your 4-step Owner routine: monitor cash, approve pending entries, and check project profits.'
                : 'Your 4-step Accountant routine: add contacts, record daily work, send to Owner, and settle payments.'}
            </Typography>
          </Box>
          <IconButton
            size="small"
            aria-label="Dismiss daily workflow guide"
            onClick={onDismiss}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>

        <Grid container spacing={1.5}>
          {steps.map((item) => (
            <Grid key={item.step} size={{ xs: 12, sm: 6, lg: 3 }}>
              <Card variant="outlined" sx={{ height: '100%' }}>
                <CardActionArea
                  onClick={item.onClick}
                  sx={{ height: '100%', alignItems: 'flex-start', display: 'flex', flexDirection: 'column' }}
                >
                  <CardContent sx={{ width: '100%' }}>
                    <Stack spacing={0.75}>
                      <Stack
                        direction="row"
                        spacing={1}
                        useFlexGap
                        sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}
                      >
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                          <Box
                            aria-hidden="true"
                            sx={{
                              width: 24,
                              height: 24,
                              borderRadius: '50%',
                              bgcolor: item.done ? 'success.main' : 'primary.main',
                              color: 'primary.contrastText',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 700,
                              fontSize: '0.75rem',
                              flexShrink: 0,
                            }}
                          >
                            {item.step}
                          </Box>
                          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                            {item.title}
                          </Typography>
                        </Stack>
                        {item.done && <CheckCircleIcon color="success" fontSize="small" />}
                        {item.badge && (
                          <Chip size="small" color="warning" variant="outlined" label={item.badge} />
                        )}
                      </Stack>
                      <Typography variant="caption" color="text.secondary">
                        {item.description}
                      </Typography>
                    </Stack>
                  </CardContent>
                </CardActionArea>
              </Card>
            </Grid>
          ))}
        </Grid>
      </Stack>
    </Paper>
  );
}
