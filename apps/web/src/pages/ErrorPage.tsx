import { useNavigate, useRouteError } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { ApiError } from '../api';

export function ErrorPage() {
  const error = useRouteError();
  const navigate = useNavigate();

  // Missing records and records in companies the user cannot open: the server's message says which.
  if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
    return (
      <Container component="main" maxWidth="sm" sx={{ py: 6 }}>
        <Stack spacing={3}>
          <Typography variant="h4" component="h1">
            {error.status === 403 ? 'Access denied' : 'Not found'}
          </Typography>
          <Alert severity="warning">{error.message}</Alert>
          <Stack direction="row">
            <Button variant="contained" onClick={() => navigate('/home')}>
              Go to home
            </Button>
          </Stack>
        </Stack>
      </Container>
    );
  }

  return (
    <Container component="main" maxWidth="sm" sx={{ py: 6 }}>
      <Stack spacing={3}>
        <Typography variant="h4" component="h1">
          Something went wrong
        </Typography>
        <Alert severity="error">
          SAAMS Accountings could not load this page. The server may be unreachable.
        </Alert>
        <Stack direction="row">
          <Button variant="outlined" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </Stack>
      </Stack>
    </Container>
  );
}
