import { useState } from 'react';
import { useLoaderData, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import AddIcon from '@mui/icons-material/Add';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  can,
  formatIsoDate,
  formatPaise,
  RECURRING_ACTION_LABELS,
  recurringCategoryLabel,
  recurringFrequencyLabel,
  type CompanySummary,
  type GeneratedRecurringBill,
  type Ledger,
  type Party,
  type Project,
  type RecurringBill,
  type RecurringBillReminder,
} from '@ledgerworks/domain';
import { CompanyHeader } from '../company/CompanyHeader';
import { RecurringBillDialog } from './RecurringBillDialog';
import { generatedNotice, RecurringRemindersPanel } from './RecurringRemindersPanel';

export interface RecurringBillsData {
  company: CompanySummary;
  templates: RecurringBill[];
  reminders: RecurringBillReminder[];
  /** Draft bills generated when the page was opened. */
  generated: GeneratedRecurringBill[];
  suppliers: Party[];
  ledgers: Ledger[];
  projects: Project[];
}

const statusOf = (template: RecurringBill) =>
  !template.active ? 'Paused' : template.nextDate ? 'Active' : 'Ended';

const columns: GridColDef<RecurringBill>[] = [
  { field: 'name', headerName: 'Name', flex: 1, minWidth: 180 },
  {
    field: 'category',
    headerName: 'Category',
    width: 120,
    valueFormatter: (value: RecurringBill['category']) => recurringCategoryLabel(value),
  },
  { field: 'partyName', headerName: 'Supplier', flex: 1, minWidth: 180 },
  {
    field: 'frequency',
    headerName: 'Frequency',
    width: 110,
    valueFormatter: (value: RecurringBill['frequency']) => recurringFrequencyLabel(value),
  },
  {
    field: 'totalPaise',
    headerName: 'Per bill',
    width: 140,
    type: 'number',
    valueFormatter: (value: number) => formatPaise(value),
  },
  {
    field: 'nextDate',
    headerName: 'Next bill',
    width: 120,
    valueFormatter: (value: string | null) => (value ? formatIsoDate(value) : '—'),
  },
  {
    field: 'action',
    headerName: 'On bill date',
    width: 150,
    valueFormatter: (value: RecurringBill['action']) => RECURRING_ACTION_LABELS[value],
  },
  { field: 'generatedCount', headerName: 'Bills', width: 80, type: 'number' },
  {
    field: 'active',
    headerName: 'Status',
    width: 100,
    valueGetter: (_, row) => statusOf(row),
    renderCell: ({ value }) => (
      <Chip size="small" label={value} color={value === 'Active' ? 'success' : 'default'} />
    ),
  },
];

export function RecurringBillsPage() {
  const { company, templates, reminders, generated, suppliers, ledgers, projects } =
    useLoaderData() as RecurringBillsData;
  const revalidator = useRevalidator();
  const canCreate = can(company.role, 'accounting', 'create');
  const canEdit = can(company.role, 'accounting', 'edit');
  const [editing, setEditing] = useState<RecurringBill | 'new' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const created = generatedNotice(generated);

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Recurring bills"
          actions={
            canCreate && (
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing('new')}>
                New recurring bill
              </Button>
            )
          }
        />
        {created && (
          <Alert severity="success" aria-label="Recurring bills generated">
            {created}
          </Alert>
        )}
        <RecurringRemindersPanel
          companyId={company.id}
          reminders={reminders}
          canCreate={canCreate}
          canEdit={canEdit}
          onChanged={async (message) => {
            await revalidator.revalidate();
            setNotice(message);
          }}
        />
        <Paper variant="outlined">
          <DataGrid
            aria-label="Recurring bills"
            rows={templates}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={templates.length <= 25}
            onRowClick={({ row }) => {
              if (canEdit) setEditing(row);
            }}
            localeText={{
              noRowsLabel: 'No recurring bills yet. Add rent, utilities or subscriptions.',
            }}
            sx={{ border: 0, '& .MuiDataGrid-row': { cursor: canEdit ? 'pointer' : 'default' } }}
          />
        </Paper>
      </Stack>
      {editing && (
        <RecurringBillDialog
          companyId={company.id}
          template={editing === 'new' ? null : editing}
          suppliers={suppliers}
          ledgers={ledgers}
          projects={projects}
          onClose={() => setEditing(null)}
          onSaved={async (saved) => {
            const isNew = editing === 'new';
            setEditing(null);
            await revalidator.revalidate();
            setNotice(isNew ? `Recurring bill ${saved.name} created.` : 'Recurring bill saved.');
          }}
        />
      )}
      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}
