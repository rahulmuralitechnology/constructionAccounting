import { useState } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Step from '@mui/material/Step';
import StepLabel from '@mui/material/StepLabel';
import Stepper from '@mui/material/Stepper';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';

const TOUR_STEPS = [
  '1. Core basics',
  '2. Which screen?',
  '3. Approvals & fixes',
  '4. Speed tips',
] as const;

export function GettingStartedDialog({
  open,
  onClose,
  isOwner,
}: {
  open: boolean;
  onClose: () => void;
  isOwner: boolean;
}) {
  const theme = useTheme();
  const isSmUp = useMediaQuery(theme.breakpoints.up('sm'));
  const [activeStep, setActiveStep] = useState(0);

  function handleClose() {
    setActiveStep(0);
    onClose();
  }

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      fullWidth
      maxWidth="md"
      aria-labelledby="getting-started-title"
    >
      <DialogTitle id="getting-started-title">
        2-minute guided tour
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, fontWeight: 400 }}>
          Everything you need to run daily construction accounts without accounting jargon.
        </Typography>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={3}>
          <Stepper
            activeStep={activeStep}
            orientation={isSmUp ? 'horizontal' : 'vertical'}
            alternativeLabel={isSmUp}
          >
            {TOUR_STEPS.map((label) => (
              <Step key={label}>
                <StepLabel>{label}</StepLabel>
              </Step>
            ))}
          </Stepper>

          {activeStep === 0 && (
            <Stack spacing={2}>
              <Typography variant="h6" component="h2">
                Only 3 everyday concepts to know
              </Typography>
              <Typography variant="body2" color="text.secondary">
                SAAMS Accountings automatically sets up your Chart of Accounts, GST slabs (0%–28%),
                TDS sections, and Financial Year when a company is created. Day-to-day work uses
                just three ideas:
              </Typography>
              <Stack spacing={1.25}>
                <Paper variant="outlined" sx={{ p: 1.75 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    1. Company
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Each business entity keeps its own separate bills, bank accounts, and GST/TDS
                    books. Switch companies anytime from the top bar.
                  </Typography>
                </Paper>
                <Paper variant="outlined" sx={{ p: 1.75 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    2. Project
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Every site or building job. Each Project already knows its Client and tracks
                    labour attendance, materials, equipment hire, and profit in one place.
                  </Typography>
                </Paper>
                <Paper variant="outlined" sx={{ p: 1.75 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    3. Contact
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Your Clients, Suppliers &amp; Contractors, and Employees. Save a contact once and
                    pick them across bills, invoices, and claims.
                  </Typography>
                </Paper>
              </Stack>
            </Stack>
          )}

          {activeStep === 1 && (
            <Stack spacing={2}>
              <Typography variant="h6" component="h2">
                10-second cheat sheet: Which screen should I open?
              </Typography>
              <List dense disablePadding>
                <ListItem divider>
                  <ListItemText
                    primary="Supplier or contractor gave a GST/TDS bill → Purchase Bills"
                    secondary="Use when you have a vendor invoice (materials, cement, steel, subcontractor work)."
                  />
                </ListItem>
                <ListItem divider>
                  <ListItemText
                    primary="Small daily office spend → Office Expenses"
                    secondary="Use for tea, fuel, utilities, repairs, or quick multi-row sheet entry."
                  />
                </ListItem>
                <ListItem divider>
                  <ListItemText
                    primary="Site or office cash box → Petty Cash"
                    secondary="Use for cash payouts from an imprest cash box and daily denomination counts."
                  />
                </ListItem>
                <ListItem divider>
                  <ListItemText
                    primary="Staff paid out of pocket → Travel & Site Claims"
                    secondary="Use for taxi, hotel, or fixed per-km/daily allowances to reimburse employees."
                  />
                </ListItem>
                <ListItem divider>
                  <ListItemText
                    primary="Billing your client → Client Invoices"
                    secondary="Supports direct, milestone, cost-plus, exact-cost, and agreed-rate billing."
                  />
                </ListItem>
                <ListItem>
                  <ListItemText
                    primary="Moving money or CA adjustments → Money In / Out & Journals"
                    secondary="Use guided Payment, Receipt, or Transfer mode — or full Debit/Credit for CAs."
                  />
                </ListItem>
              </List>
            </Stack>
          )}

          {activeStep === 2 && (
            <Stack spacing={2}>
              <Typography variant="h6" component="h2">
                How approvals and mistake fixes stay safe
              </Typography>
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                <Chip label="Draft" variant="outlined" />
                <Chip label="→ Waiting for Approval" color="warning" variant="outlined" />
                <Chip label="→ Confirmed (In Accounts)" color="success" />
                <Chip label="→ Paid / Settled" color="success" variant="outlined" />
              </Stack>
              <Alert severity="info">
                {isOwner
                  ? 'As the Owner, you can review pending items in one click from Approvals, or toggle "Already paid?" right on a new Purchase Bill or Client Invoice to confirm and mark it paid in a single step.'
                  : 'Accountants prepare drafts and click Submit for approval. Once the Owner approves and confirms an entry, it stays locked so books cannot be changed silently — use Request edit whenever you need to unlock or Cancel & Fix Entry.'}
              </Alert>
              <Typography variant="body2" color="text.secondary">
                Made a mistake on a Confirmed entry? Click <strong>Cancel &amp; Fix Entry</strong>{' '}
                (once unlocked) to record a clean accounting reversal and open a pre-filled draft copy
                ready to fix.
              </Typography>
            </Stack>
          )}

          {activeStep === 3 && (
            <Stack spacing={2}>
              <Typography variant="h6" component="h2">
                Everyday speed tips for beginners
              </Typography>
              <List dense disablePadding>
                <ListItem divider>
                  <ListItemText
                    primary='Click "What happened today?" on Overview or in + New'
                    secondary="Describe what happened in plain English (e.g. 'cement' or 'taxi') to jump straight to the right screen."
                  />
                </ListItem>
                <ListItem divider>
                  <ListItemText
                    primary='Turn on "Simple sidebar" in the left menu'
                    secondary="Hides CA reports and one-time settings so you only see the 8 everyday screens while learning."
                  />
                </ListItem>
                <ListItem divider>
                  <ListItemText
                    primary="Press Ctrl+K (or Cmd+K) anywhere"
                    secondary="Instantly jump to any page or search bills, invoices, contacts, and projects."
                  />
                </ListItem>
                <ListItem>
                  <ListItemText
                    primary="Duplicate Last, Copy Yesterday & Excel Paste"
                    secondary="Repeat recurring bills/invoices in 1 click, copy yesterday's site attendance, or Ctrl+V rows straight from Excel."
                  />
                </ListItem>
              </List>
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.75, justifyContent: 'space-between' }}>
        <Button onClick={handleClose} color="inherit">
          Close
        </Button>
        <Stack direction="row" spacing={1}>
          <Button
            disabled={activeStep === 0}
            onClick={() => setActiveStep((prev) => Math.max(0, prev - 1))}
          >
            Back
          </Button>
          {activeStep < TOUR_STEPS.length - 1 ? (
            <Button
              variant="contained"
              onClick={() => setActiveStep((prev) => Math.min(TOUR_STEPS.length - 1, prev + 1))}
            >
              Next
            </Button>
          ) : (
            <Button variant="contained" color="success" onClick={handleClose}>
              Done
            </Button>
          )}
        </Stack>
      </DialogActions>
    </Dialog>
  );
}
