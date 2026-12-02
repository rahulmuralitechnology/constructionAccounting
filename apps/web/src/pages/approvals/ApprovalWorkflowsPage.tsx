import { useId, useState } from 'react';
import { useLoaderData } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import {
  approvalDocumentLabel,
  APPROVER_ROLES,
  can,
  MAX_APPROVAL_STEPS,
  roleLabel,
  rupeesToPaise,
  validateApprovalSteps,
  type ApprovalStep,
  type ApprovalWorkflow,
  type CompanyRole,
  type CompanySummary,
  type Project,
} from '@ledgerworks/domain';
import { ApiError, saveApprovalWorkflow } from '../../api';
import { CompanyHeader } from '../company/CompanyHeader';

export interface ApprovalWorkflowsData {
  company: CompanySummary;
  workflows: ApprovalWorkflow[];
  projects: Project[];
}

interface StepDraft {
  name: string;
  approverRole: CompanyRole;
  /** Rupees as typed; blank for every amount. */
  minAmount: string;
  projectId: string;
}

const toDraft = (step: ApprovalStep): StepDraft => ({
  name: step.name,
  approverRole: step.approverRole,
  minAmount: step.minAmountPaise == null ? '' : String(step.minAmountPaise / 100),
  projectId: step.projectId ?? '',
});

const fromDraft = (step: StepDraft): ApprovalStep => ({
  name: step.name.trim(),
  approverRole: step.approverRole,
  minAmountPaise: step.minAmount.trim() ? rupeesToPaise(step.minAmount) : null,
  projectId: step.projectId || null,
});

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

export function ApprovalWorkflowsPage() {
  const { company, workflows, projects } = useLoaderData() as ApprovalWorkflowsData;
  const canEdit = can(company.role, 'accounting', 'admin');

  return (
    <Container component="main" maxWidth="md" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader company={company} title="Approval workflows" />
        <Typography color="text.secondary">
          Each kind of document passes through these steps in order. A step is decided by any user
          with its role, other than the person who submitted the document. Later steps can apply
          only from an amount or only to one project, so larger or project-specific documents go to
          a higher approver.
        </Typography>
        {workflows.map((workflow) => (
          <WorkflowEditor
            key={workflow.documentType}
            company={company}
            workflow={workflow}
            projects={projects}
            canEdit={canEdit}
          />
        ))}
      </Stack>
    </Container>
  );
}

function WorkflowEditor({
  company,
  workflow,
  projects,
  canEdit,
}: {
  company: CompanySummary;
  workflow: ApprovalWorkflow;
  projects: Project[];
  canEdit: boolean;
}) {
  const titleId = useId();
  const label = approvalDocumentLabel(workflow.documentType);
  const [steps, setSteps] = useState<StepDraft[]>(workflow.steps.map(toDraft));
  const [configured, setConfigured] = useState(workflow.configured);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const update = (index: number, change: Partial<StepDraft>) =>
    setSteps((current) => current.map((step, i) => (i === index ? { ...step, ...change } : step)));

  async function save() {
    const trimmed = steps.map(fromDraft);
    const problems = validateApprovalSteps(trimmed);
    setErrors(problems);
    setNotice(null);
    if (Object.keys(problems).length > 0) return;
    setSaving(true);
    try {
      const saved = await saveApprovalWorkflow(company.id, workflow.documentType, trimmed);
      setSteps(saved.steps.map(toDraft));
      setConfigured(true);
      setNotice(`${label} workflow saved.`);
    } catch (error) {
      setErrors(
        error instanceof ApiError
          ? { ...error.fieldErrors, steps: error.message }
          : { steps: UNREACHABLE },
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Paper variant="outlined" component="section" aria-labelledby={titleId} sx={{ p: 3 }}>
      <Stack spacing={2}>
        <Box>
          <Typography id={titleId} variant="h6" component="h2">
            {label}
          </Typography>
          {!configured && (
            <Typography variant="body2" color="text.secondary">
              Using the default: one approval step by an Approver.
            </Typography>
          )}
        </Box>
        {errors.steps && <Alert severity="error">{errors.steps}</Alert>}
        {notice && <Alert severity="success">{notice}</Alert>}
        {steps.map((step, index) => {
          const n = index + 1;
          const conditionError =
            errors[`steps.${index}.minAmountPaise`] ?? errors[`steps.${index}.projectId`];
          return (
            <Stack key={index} spacing={1.5}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  size="small"
                  label={`Step ${n} name`}
                  value={step.name}
                  disabled={!canEdit}
                  onChange={(event) => update(index, { name: event.target.value })}
                  error={Boolean(errors[`steps.${index}.name`])}
                  helperText={errors[`steps.${index}.name`]}
                  sx={{ flexGrow: 1 }}
                />
                <TextField
                  select
                  size="small"
                  label={`Step ${n} approver`}
                  value={step.approverRole}
                  disabled={!canEdit}
                  onChange={(event) =>
                    update(index, { approverRole: event.target.value as CompanyRole })
                  }
                  error={Boolean(errors[`steps.${index}.approverRole`])}
                  helperText={errors[`steps.${index}.approverRole`]}
                  sx={{ minWidth: 240 }}
                >
                  {APPROVER_ROLES.map((role) => (
                    <MenuItem key={role} value={role}>
                      {roleLabel(role)}
                    </MenuItem>
                  ))}
                </TextField>
                {canEdit && (
                  <IconButton
                    aria-label={`Remove step ${n}`}
                    disabled={steps.length <= 1}
                    onClick={() => setSteps((current) => current.filter((_, i) => i !== index))}
                  >
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                )}
              </Stack>
              {index > 0 && (
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ pl: { sm: 2 } }}>
                  <TextField
                    size="small"
                    label={`Step ${n} applies from (₹)`}
                    value={step.minAmount}
                    disabled={!canEdit}
                    onChange={(event) => update(index, { minAmount: event.target.value })}
                    error={Boolean(conditionError)}
                    helperText={conditionError ?? 'Blank for every amount.'}
                    slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                    sx={{ minWidth: 220 }}
                  />
                  {projects.length > 0 && (
                    <TextField
                      select
                      size="small"
                      label={`Step ${n} project`}
                      value={step.projectId}
                      disabled={!canEdit}
                      onChange={(event) => update(index, { projectId: event.target.value })}
                      error={Boolean(errors[`steps.${index}.projectId`])}
                      sx={{ minWidth: 240 }}
                    >
                      <MenuItem value="">All projects</MenuItem>
                      {projects.map((project) => (
                        <MenuItem key={project.id} value={project.id}>
                          {project.code} · {project.name}
                        </MenuItem>
                      ))}
                    </TextField>
                  )}
                </Stack>
              )}
            </Stack>
          );
        })}
        {canEdit && (
          <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'space-between' }}>
            <Button
              startIcon={<AddIcon />}
              disabled={steps.length >= MAX_APPROVAL_STEPS}
              onClick={() =>
                setSteps((current) => [
                  ...current,
                  { name: '', approverRole: 'company_admin', minAmount: '', projectId: '' },
                ])
              }
            >
              Add step
            </Button>
            <Button variant="contained" disabled={saving} onClick={() => void save()}>
              Save workflow
            </Button>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}
