import { useLoaderData } from 'react-router';
import Box from '@mui/material/Box';
import Container from '@mui/material/Container';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { CompanySummary } from '@ledgerworks/domain';
import type { OwnerApprovalsResponse } from '../../api';
import { PageHelpLine } from '../../components/PageHelpLine';
import { EditRequestList } from './EditRequestList';

export interface OwnerApprovalsData {
  companies: CompanySummary[];
  approvals: OwnerApprovalsResponse;
}

export function OwnerApprovalsPage() {
  const { approvals } = useLoaderData() as OwnerApprovalsData;
  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <Box>
          <Typography variant="h4" component="h1">
            Edit requests
          </Typography>
          <PageHelpLine />
        </Box>
        <EditRequestList requests={approvals.editRequests} canDecide />
      </Stack>
    </Container>
  );
}
