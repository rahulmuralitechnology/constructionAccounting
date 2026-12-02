import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Step from '@mui/material/Step';
import StepLabel from '@mui/material/StepLabel';
import Stepper from '@mui/material/Stepper';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';

export interface LifecycleStepDef {
  key: string;
  label: string;
  tooltip?: string;
}

export const STANDARD_LIFECYCLE_STEPS: readonly LifecycleStepDef[] = [
  { key: 'draft', label: 'Draft' },
  { key: 'approval', label: 'Waiting for Approval' },
  { key: 'confirmed', label: 'Confirmed', tooltip: 'Posted to accounts' },
  { key: 'settled', label: 'Paid / Settled' },
];

export const VOUCHER_LIFECYCLE_STEPS: readonly LifecycleStepDef[] = [
  { key: 'draft', label: 'Draft' },
  { key: 'approval', label: 'Waiting for Approval' },
  { key: 'confirmed', label: 'Confirmed', tooltip: 'Posted to accounts' },
];

export const ADVANCE_LIFECYCLE_STEPS: readonly LifecycleStepDef[] = [
  { key: 'issued', label: 'Confirmed', tooltip: 'Posted to accounts' },
  { key: 'settled', label: 'Settled / Returned' },
];

export interface LinkedDocLink {
  label: string;
  to: string;
}

/**
 * Compact visual lifecycle stepper highlighting the current step, the single primary next action,
 * plain-English status explanation, and direct links to downstream records.
 */
export function DocumentFlowStepper({
  steps = STANDARD_LIFECYCLE_STEPS,
  activeStep,
  errorStep = null,
  statusSummary,
  nextAction,
  linkedDocs = [],
}: {
  steps?: readonly LifecycleStepDef[];
  activeStep: number;
  errorStep?: number | null;
  statusSummary: string;
  nextAction?: ReactNode;
  linkedDocs?: readonly LinkedDocLink[];
}) {
  const theme = useTheme();
  const isSmall = useMediaQuery(theme.breakpoints.down('sm'));

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-label="Document lifecycle"
      sx={{ p: { xs: 2, sm: 2.75 }, borderRadius: 1.5, bgcolor: 'background.paper' }}
    >
      <Stack spacing={2}>
        <Stepper
          activeStep={activeStep}
          alternativeLabel={!isSmall}
          orientation={isSmall ? 'vertical' : 'horizontal'}
        >
          {steps.map((step, index) => (
            <Step key={step.key} completed={activeStep > index}>
              <StepLabel error={errorStep === index}>
                {step.tooltip ? (
                  <Tooltip title={step.tooltip} arrow enterTouchDelay={0}>
                    <span>{step.label}</span>
                  </Tooltip>
                ) : (
                  step.label
                )}
              </StepLabel>
            </Step>
          ))}
        </Stepper>

        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
        >
          <Box>
            <Typography variant="body2" color="text.secondary">
              {statusSummary}
            </Typography>
            {linkedDocs.length > 0 && (
              <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap', mt: 0.5 }}>
                <Typography variant="caption" color="text.secondary">
                  Related records:
                </Typography>
                {linkedDocs.map((doc) => (
                  <Link
                    key={`${doc.label}-${doc.to}`}
                    component={RouterLink}
                    to={doc.to}
                    variant="caption"
                    underline="hover"
                  >
                    {doc.label}
                  </Link>
                ))}
              </Stack>
            )}
          </Box>
          {nextAction && <Box sx={{ flexShrink: 0 }}>{nextAction}</Box>}
        </Stack>
      </Stack>
    </Paper>
  );
}
