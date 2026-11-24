import { useLoaderData, useNavigate } from 'react-router';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  approvalDocumentLabel,
  approvalStepLabel,
  formatPaise,
  type ApprovalDocumentType,
  type ApprovalRequest,
  type CompanySummary,
} from '@ledgerworks/domain';
import { CompanyHeader } from '../company/CompanyHeader';
import { PolicyFlagsSummaryChip } from '../expenses/PolicyFlagsAlert';

export interface ApprovalsData {
  company: CompanySummary;
  inbox: ApprovalRequest[];
}

const submittedOn = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });

/** Where each kind of document is opened; types without a page yet are not linked. */
const DOCUMENT_PATHS: Partial<Record<ApprovalDocumentType, string>> = {
  bill: 'bills',
  invoice: 'invoices',
  netting: 'netting',
  journal: 'vouchers',
  expense: 'expenses',
  claim: 'claims',
};

const columns: GridColDef<ApprovalRequest>[] = [
  {
    field: 'documentType',
    headerName: 'Type',
    width: 150,
    valueFormatter: (value: ApprovalDocumentType) => approvalDocumentLabel(value),
  },
  { field: 'title', headerName: 'Document', flex: 1, minWidth: 240 },
  {
    field: 'amountPaise',
    headerName: 'Amount',
    width: 150,
    type: 'number',
    valueFormatter: (value: number) => formatPaise(value),
  },
  {
    field: 'policyFlags',
    headerName: 'Policy',
    minWidth: 220,
    flex: 0.9,
    sortable: false,
    renderCell: ({ row }) => {
      const flags = row.policyFlags ?? [];
      if (flags.length === 0) {
        return (
          <Typography variant="body2" color="text.secondary">
            —
          </Typography>
        );
      }
      return (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', overflow: 'hidden' }}>
          <PolicyFlagsSummaryChip flags={flags} />
          <Typography variant="caption" color="text.secondary" noWrap>
            {flags[0]!.message}
          </Typography>
        </Stack>
      );
    },
  },
  {
    field: 'currentStep',
    headerName: 'Step',
    width: 220,
    valueGetter: (_value, row) => approvalStepLabel(row),
  },
  { field: 'submittedByName', headerName: 'Submitted by', width: 170 },
  {
    field: 'submittedAt',
    headerName: 'Submitted',
    width: 130,
    valueFormatter: (value: string) => submittedOn.format(new Date(value)),
  },
];

export function ApprovalsPage() {
  const { company, inbox } = useLoaderData() as ApprovalsData;
  const navigate = useNavigate();

  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <CompanyHeader company={company} title="Approvals" />
        <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
          <DataGrid
            aria-label="Approval inbox"
            rows={inbox}
            columns={columns}
            autoHeight
            disableVirtualization
            disableRowSelectionOnClick
            hideFooter={inbox.length <= 25}
            onRowClick={({ row }: { row: ApprovalRequest }) => {
              const path = DOCUMENT_PATHS[row.documentType];
              if (path) navigate(`/c/${company.id}/${path}/${row.documentId}`);
            }}
            localeText={{ noRowsLabel: 'Nothing is waiting for your approval.' }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
          />
        </Paper>
      </Stack>
    </Container>
  );
}
