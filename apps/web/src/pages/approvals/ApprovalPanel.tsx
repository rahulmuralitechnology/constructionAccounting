import { useState } from 'react';
import { useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Step from '@mui/material/Step';
import StepLabel from '@mui/material/StepLabel';
import Stepper from '@mui/material/Stepper';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import {
  APPROVAL_ACTION_LABELS,
  APPROVAL_STATUS_LABELS,
  approvalBlocker,
  approverRoleLabel,
  can,
  validateDecision,
  type ApprovalDecision,
  type ApprovalRequest,
  type CompanySummary,
} from '@ledgerworks/domain';
import { ApiError, decideApproval } from '../../api';
import { PolicyFlagsAlert } from '../expenses/PolicyFlagsAlert';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';
const when = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

const DECISIONS: Record<
  ApprovalDecision,
  {
    button: string;
    title: (noun: string) => string;
    confirm: string;
    color: 'success' | 'warning' | 'error';
  }
> = {
  approve: {
    button: 'Approve',
    title: (noun) => `Approve ${noun}`,
    confirm: 'Approve',
    color: 'success',
  },
  return: {
    button: 'Return for correction',
    title: (noun) => `Return ${noun} for correction`,
    confirm: 'Return',
    color: 'warning',
  },
  reject: {
    button: 'Reject',
    title: (noun) => `Reject ${noun}`,
    confirm: 'Reject',
    color: 'error',
  },
};

/** Approval progress of one document, with the decision buttons for whoever may decide. */
export function ApprovalPanel({
  company,
  userId,
  request,
  noun,
  onDecided,
}: {
  company: CompanySummary;
  userId: string;
  request: ApprovalRequest;
  /** "bill", "expense" … */
  noun: string;
  onDecided: (message: string) => void;
}) {
  const revalidator = useRevalidator();
  const theme = useTheme();
  const isSmUp = useMediaQuery(theme.breakpoints.up('sm'));
  const [decision, setDecision] = useState<ApprovalDecision | null>(null);
  const mayApprove = can(company.role, 'accounting', 'approve');
  const blocker = approvalBlocker(request, { id: userId, role: company.role });
  const finished = request.status === 'approved';
  const activeStep = finished ? request.steps.length : request.currentStep;

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby="approval-title"
      sx={{ p: { xs: 2, sm: 3 } }}
    >
      <Stack spacing={2.5}>
        <Stack
          direction="row"
          spacing={1.5}
          useFlexGap
          sx={{ alignItems: 'center', flexWrap: 'wrap' }}
        >
          <Typography id="approval-title" variant="h6" component="h2">
            Approval
          </Typography>
          <Chip
            size="small"
            aria-label="Approval status"
            label={APPROVAL_STATUS_LABELS[request.status]}
            color={
              request.status === 'approved'
                ? 'success'
                : request.status === 'pending'
                  ? 'info'
                  : 'warning'
            }
          />
        </Stack>
        <Stepper
          activeStep={activeStep}
          orientation={isSmUp ? 'horizontal' : 'vertical'}
          aria-label="Approval steps"
        >
          {request.steps.map((step, index) => (
            <Step key={step.name} completed={finished || index < request.currentStep}>
              <StepLabel
                error={index === request.currentStep && request.status !== 'pending' && !finished}
                optional={
                  <Typography variant="caption" color="text.secondary">
                    {approverRoleLabel(step.approverRole)}
                  </Typography>
                }
              >
                {step.name}
              </StepLabel>
            </Step>
          ))}
        </Stepper>

        {(request.policyFlags?.length ?? 0) > 0 && (
          <PolicyFlagsAlert flags={request.policyFlags} ariaLabel="Approval policy flags" />
        )}

        <List dense aria-label="Approval trail" disablePadding>
          {request.events.map((event, index) => (
            <ListItem key={index} disableGutters>
              <ListItemText
                primary={`${APPROVAL_ACTION_LABELS[event.action]} by ${event.actorName}${
                  event.stepName ? ` at ${event.stepName}` : ''
                }`}
                secondary={
                  <>
                    {when.format(new Date(event.at))}
                    {event.comment && (
                      <Typography component="span" display="block" color="text.primary">
                        “{event.comment}”
                      </Typography>
                    )}
                  </>
                }
              />
            </ListItem>
          ))}
        </List>

        {request.status === 'pending' && mayApprove && blocker && (
          <Typography variant="body2" color="text.secondary">
            {blocker}
          </Typography>
        )}
        {request.status === 'pending' && mayApprove && !blocker && (
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
            {(Object.keys(DECISIONS) as ApprovalDecision[]).map((option) => (
              <Button
                key={option}
                variant={option === 'approve' ? 'contained' : 'outlined'}
                color={DECISIONS[option].color}
                onClick={() => setDecision(option)}
              >
                {DECISIONS[option].button}
              </Button>
            ))}
          </Box>
        )}
      </Stack>
      {decision && (
        <DecisionDialog
          decision={decision}
          noun={noun}
          onClose={() => setDecision(null)}
          onConfirm={async (comment) => {
            await decideApproval(company.id, request.id, decision, comment);
            setDecision(null);
            await revalidator.revalidate();
            onDecided(
              decision === 'approve'
                ? 'Approved.'
                : decision === 'return'
                  ? `Returned to ${request.submittedByName} for correction.`
                  : 'Rejected.',
            );
          }}
        />
      )}
    </Paper>
  );
}

function DecisionDialog({
  decision,
  noun,
  onClose,
  onConfirm,
}: {
  decision: ApprovalDecision;
  noun: string;
  onClose: () => void;
  onConfirm: (comment: string) => Promise<void>;
}) {
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { title, confirm, color } = DECISIONS[decision];
  const needsComment = decision !== 'approve';

  async function submit() {
    const problem = validateDecision(decision, comment.trim());
    setError(problem);
    if (problem) return;
    setBusy(true);
    setFormError(null);
    try {
      await onConfirm(comment.trim());
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors.comment) setError(err.fieldErrors.comment);
      else setFormError(err instanceof ApiError ? err.message : UNREACHABLE);
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} aria-labelledby="decision-title" fullWidth maxWidth="sm">
      <DialogTitle id="decision-title">{title(noun)}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {formError && <Alert severity="error">{formError}</Alert>}
          <DialogContentText>
            {decision === 'approve' &&
              `The ${noun} moves to the next approval step, or is approved if this is the last one.`}
            {decision === 'return' &&
              `The ${noun} goes back to its submitter as a draft to correct and submit again.`}
            {decision === 'reject' && `The ${noun} is closed and cannot be submitted again.`}
          </DialogContentText>
          <TextField
            label="Comment"
            required={needsComment}
            multiline
            minRows={2}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            error={Boolean(error)}
            helperText={error ?? (needsComment ? 'Shown to the submitter.' : 'Optional.')}
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" color={color} onClick={() => void submit()} disabled={busy}>
          {confirm}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
