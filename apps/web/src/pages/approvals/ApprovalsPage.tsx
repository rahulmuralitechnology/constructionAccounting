import { useLoaderData } from 'react-router';
import Box from '@mui/material/Box';
import Container from '@mui/material/Container';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { CompanySummary, EditRequest } from '@ledgerworks/domain';
import { PageHelpLine } from '../../components/PageHelpLine';
import { EditRequestList } from './EditRequestList';

export interface ApprovalsData {
  company: CompanySummary;
  editRequests: EditRequest[];
}

export function ApprovalsPage() {
  const { company, editRequests } = useLoaderData() as ApprovalsData;
  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <Box>
          <Typography variant="h4" component="h1">
            Edit requests
          </Typography>
          <PageHelpLine />
        </Box>
        <EditRequestList requests={editRequests} canDecide={company.role === null} />
      </Stack>
    </Container>
  );
}
