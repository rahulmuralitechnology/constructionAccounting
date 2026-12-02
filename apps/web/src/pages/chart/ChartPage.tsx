import { useMemo, useState } from 'react';
import { Link as RouterLink, useLoaderData, useRevalidator } from 'react-router';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Container from '@mui/material/Container';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import AddIcon from '@mui/icons-material/Add';
import CreateNewFolderIcon from '@mui/icons-material/CreateNewFolder';
import FolderIcon from '@mui/icons-material/FolderOutlined';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLongOutlined';
import {
  buildChart,
  can,
  natureLabel,
  type ChartNode,
  type CompanySummary,
  type Ledger,
  type LedgerGroup,
  type TaxCode,
} from '@ledgerworks/domain';
import { CompanyHeader } from '../company/CompanyHeader';
import { NewGroupDialog, NewLedgerDialog } from './ChartDialogs';

export interface ChartData {
  company: CompanySummary;
  groups: LedgerGroup[];
  ledgers: Ledger[];
  taxCodes: TaxCode[];
}

function GroupBranch({
  node,
  companyId,
  depth,
}: {
  node: ChartNode;
  companyId: string;
  depth: number;
}) {
  const indent = 2 + depth * 3;
  const empty = node.groups.length === 0 && node.ledgers.length === 0;
  return (
    <>
      <ListItem sx={{ pl: indent, py: 0.5 }}>
        <ListItemIcon sx={{ minWidth: 36 }}>
          <FolderIcon color={node.group.isPrimary ? 'primary' : 'action'} fontSize="small" />
        </ListItemIcon>
        <ListItemText
          primary={node.group.name}
          slotProps={{
            primary: { sx: { fontWeight: node.group.isPrimary ? 600 : 500 } },
          }}
        />
        {node.group.isPrimary && (
          <Chip size="small" variant="outlined" label={natureLabel(node.group.nature)} />
        )}
      </ListItem>
      {!empty && (
        <List aria-label={node.group.name} disablePadding>
          {node.groups.map((child) => (
            <GroupBranch
              key={child.group.id}
              node={child}
              companyId={companyId}
              depth={depth + 1}
            />
          ))}
          {node.ledgers.map((ledger) => (
            <ListItemButton
              key={ledger.id}
              component={RouterLink}
              to={`/c/${companyId}/ledgers/${ledger.id}`}
              sx={{ pl: indent + 3, py: 0.25 }}
            >
              <ListItemIcon sx={{ minWidth: 36 }}>
                <ReceiptLongIcon fontSize="small" color="secondary" />
              </ListItemIcon>
              <ListItemText primary={ledger.name} />
            </ListItemButton>
          ))}
        </List>
      )}
    </>
  );
}

export function ChartPage() {
  const { company, groups, ledgers, taxCodes } = useLoaderData() as ChartData;
  const revalidator = useRevalidator();
  const [dialog, setDialog] = useState<'group' | 'ledger' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const chart = useMemo(() => buildChart(groups, ledgers), [groups, ledgers]);
  const canCreate = can(company.role, 'accounting', 'create');

  function created(message: string) {
    setDialog(null);
    setNotice(message);
    void revalidator.revalidate();
  }

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Accounts"
          subtitle="Chart of Accounts — organize income, expense, asset, and liability groups"
          actions={
            canCreate && (
              <Stack direction="row" spacing={1.5}>
                <Button
                  variant="outlined"
                  startIcon={<CreateNewFolderIcon />}
                  onClick={() => setDialog('group')}
                >
                  New group
                </Button>
                <Button
                  variant="contained"
                  startIcon={<AddIcon />}
                  onClick={() => setDialog('ledger')}
                >
                  New ledger
                </Button>
              </Stack>
            )
          }
        />
        <Paper variant="outlined" sx={{ py: 1 }}>
          <List aria-label="Chart of accounts" disablePadding>
            {chart.map((node) => (
              <GroupBranch key={node.group.id} node={node} companyId={company.id} depth={0} />
            ))}
          </List>
        </Paper>
      </Stack>

      {dialog === 'group' && (
        <NewGroupDialog
          companyId={company.id}
          groups={groups}
          onClose={() => setDialog(null)}
          onCreated={() => created('Group created.')}
        />
      )}
      {dialog === 'ledger' && (
        <NewLedgerDialog
          companyId={company.id}
          groups={groups}
          taxCodes={taxCodes}
          onClose={() => setDialog(null)}
          onCreated={() => created('Ledger created.')}
        />
      )}
      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}
