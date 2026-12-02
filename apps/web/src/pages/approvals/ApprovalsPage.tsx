import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useLoaderData, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ReplayIcon from '@mui/icons-material/Replay';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  approvalDocumentLabel,
  approvalStepLabel,
  BULK_APPROVE_MAX_AMOUNT_PAISE,
  bulkApproveBlocker,
  claimEmployeeLabel,
  formatFileSize,
  formatIsoDate,
  formatPaise,
  resolveDocumentMimeType,
  validateDecision,
  type ApprovalDocumentType,
  type ApprovalRequest,
  type Bill,
  type CompanySummary,
  type ExpenseClaim,
  type Invoice,
  type Netting,
  type OfficeExpense,
  type StoredDocument,
  type Voucher,
} from '@ledgerworks/domain';
import {
  ApiError,
  decideApproval,
  getBill,
  getBillAttachmentContent,
  getExpenseClaim,
  getExpenseClaimAttachmentContent,
  getInvoice,
  getInvoiceAttachmentContent,
  getNetting,
  getOfficeExpense,
  getOfficeExpenseAttachmentContent,
  getVoucher,
  listBillAttachments,
  listExpenseClaimAttachments,
  listInvoiceAttachments,
  listOfficeExpenseAttachments,
} from '../../api';
import { DocumentPreviewDialog, type PreviewDocument } from '../attachments/DocumentPreviewDialog';
import { CompanyHeader } from '../company/CompanyHeader';
import { PolicyFlagsAlert, PolicyFlagsSummaryChip } from '../expenses/PolicyFlagsAlert';

export interface ApprovalsData {
  company: CompanySummary;
  inbox: ApprovalRequest[];
}

const submittedOn = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });
const ALL_TYPES = 'all';

const DOCUMENT_PATHS: Partial<Record<ApprovalDocumentType, string>> = {
  bill: 'bills',
  invoice: 'invoices',
  netting: 'netting',
  journal: 'vouchers',
  expense: 'expenses',
  claim: 'claims',
};

interface DrawerLineItem {
  key: string;
  description: string;
  accountOrCategory: string;
  amountPaise: number;
  taxPaise?: number;
}

interface DrawerAttachmentItem {
  id: string;
  fileName: string;
  category: string;
  sizeBytes?: number;
  source: 'bill' | 'invoice' | 'expense' | 'claim';
}

interface DrawerLoadedDetail {
  meta: { label: string; value: string }[];
  narration?: string;
  lines: DrawerLineItem[];
  attachments: DrawerAttachmentItem[];
}

const BulkSelectionContext = createContext<{
  selectedIds: ReadonlySet<string>;
  toggle: (id: string, nextChecked: boolean) => void;
  busy: boolean;
}>({
  selectedIds: new Set(),
  toggle: () => {},
  busy: false,
});

function BulkSelectCell({ row }: { row: ApprovalRequest }) {
  const { selectedIds, toggle, busy } = useContext(BulkSelectionContext);
  const blocker = bulkApproveBlocker(row);
  const checked = selectedIds.has(row.id);
  return (
    <Tooltip title={blocker ?? 'Eligible for bulk approval'} arrow disableInteractive>
      <Box
        component="span"
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
      >
        <Checkbox
          size="small"
          disabled={Boolean(blocker) || busy}
          checked={checked}
          onChange={(_event, nextChecked) => toggle(row.id, nextChecked)}
          slotProps={{
            input: {
              'aria-label': `Select ${row.title} for bulk approval`,
            },
          }}
        />
      </Box>
    </Tooltip>
  );
}

export function ApprovalsPage() {
  const { company, inbox } = useLoaderData() as ApprovalsData;
  const revalidator = useRevalidator();

  const [typeFilter, setTypeFilter] = useState<ApprovalDocumentType | typeof ALL_TYPES>(ALL_TYPES);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBulkOpen, setConfirmBulkOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<DrawerLoadedDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailSeq = useRef(0);

  const [comment, setComment] = useState('');
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState(false);
  const [previewTarget, setPreviewTarget] = useState<PreviewDocument | null>(null);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const typeCounts = useMemo(() => {
    const map = new Map<ApprovalDocumentType, number>();
    for (const item of inbox) {
      map.set(item.documentType, (map.get(item.documentType) ?? 0) + 1);
    }
    return [...map.entries()];
  }, [inbox]);

  const effectiveFilter =
    typeFilter !== ALL_TYPES && !inbox.some((item) => item.documentType === typeFilter)
      ? ALL_TYPES
      : typeFilter;

  const visibleInbox = useMemo(
    () =>
      effectiveFilter === ALL_TYPES
        ? inbox
        : inbox.filter((item) => item.documentType === effectiveFilter),
    [inbox, effectiveFilter],
  );

  const cleanSelectedIds = useMemo(
    () =>
      selectedIds.filter((id) => {
        const match = visibleInbox.find((row) => row.id === id);
        return Boolean(match && !bulkApproveBlocker(match));
      }),
    [selectedIds, visibleInbox],
  );

  const activeRequest = useMemo(
    () => inbox.find((item) => item.id === activeId) ?? null,
    [inbox, activeId],
  );

  useEffect(() => {
    if (!activeRequest) {
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      return;
    }

    const seq = ++detailSeq.current;
    setDetailLoading(true);
    setDetailError(null);
    setDetail(null);

    async function load() {
      const req = activeRequest!;
      const docId = req.documentId;
      if (req.documentType === 'bill') {
        const [bill, atts]: [Bill, StoredDocument[]] = await Promise.all([
          getBill(company.id, docId),
          listBillAttachments(company.id, docId).catch(() => []),
        ]);
        return {
          meta: [
            { label: 'Supplier', value: bill.partyName },
            { label: 'Bill #', value: bill.supplierInvoiceNumber },
            { label: 'Bill date', value: formatIsoDate(bill.invoiceDate) },
            { label: 'Total', value: formatPaise(bill.totalPaise) },
          ],
          narration: bill.narration,
          lines: bill.lines.map((l) => ({
            key: String(l.lineNo),
            description: l.description,
            accountOrCategory: l.ledgerName,
            amountPaise: l.amountPaise,
            taxPaise: l.taxPaise,
          })),
          attachments: atts.map((a) => ({
            id: a.id,
            fileName: a.fileName,
            category: a.category,
            sizeBytes: a.sizeBytes,
            source: 'bill' as const,
          })),
        } satisfies DrawerLoadedDetail;
      }

      if (req.documentType === 'invoice') {
        const [inv, atts]: [Invoice, StoredDocument[]] = await Promise.all([
          getInvoice(company.id, docId),
          listInvoiceAttachments(company.id, docId).catch(() => []),
        ]);
        return {
          meta: [
            { label: 'Client', value: inv.partyName },
            { label: 'Invoice #', value: inv.invoiceNumber },
            { label: 'Invoice date', value: formatIsoDate(inv.invoiceDate) },
            { label: 'Total', value: formatPaise(inv.totalPaise) },
          ],
          narration: inv.narration,
          lines: inv.lines.map((l) => ({
            key: String(l.lineNo),
            description: l.description,
            accountOrCategory: l.ledgerName,
            amountPaise: l.amountPaise,
            taxPaise: l.taxPaise,
          })),
          attachments: atts.map((a) => ({
            id: a.id,
            fileName: a.fileName,
            category: a.category,
            sizeBytes: a.sizeBytes,
            source: 'invoice' as const,
          })),
        } satisfies DrawerLoadedDetail;
      }

      if (req.documentType === 'expense') {
        const [exp, atts]: [OfficeExpense, StoredDocument[]] = await Promise.all([
          getOfficeExpense(company.id, docId),
          listOfficeExpenseAttachments(company.id, docId).catch(() => []),
        ]);
        return {
          meta: [
            { label: 'Expense #', value: exp.expenseNumber },
            { label: 'Category', value: exp.categoryName },
            { label: 'Vendor / payee', value: exp.vendorName || '—' },
            { label: 'Date', value: formatIsoDate(exp.expenseDate) },
          ],
          narration: exp.narration,
          lines: [
            {
              key: '1',
              description: exp.description,
              accountOrCategory: exp.expenseLedgerName,
              amountPaise: exp.amountPaise,
              taxPaise: exp.taxPaise,
            },
          ],
          attachments: atts.map((a) => ({
            id: a.id,
            fileName: a.fileName,
            category: a.category,
            sizeBytes: a.sizeBytes,
            source: 'expense' as const,
          })),
        } satisfies DrawerLoadedDetail;
      }

      if (req.documentType === 'claim') {
        const [claim, atts]: [ExpenseClaim, StoredDocument[]] = await Promise.all([
          getExpenseClaim(company.id, docId),
          listExpenseClaimAttachments(company.id, docId).catch(() => []),
        ]);
        const lineAtts: DrawerAttachmentItem[] = claim.lines
          .filter((l) => Boolean(l.receiptAttachmentId))
          .map((l) => ({
            id: l.receiptAttachmentId!,
            fileName: l.receiptFileName ?? `Line ${l.lineNo} receipt`,
            category: 'receipt',
            sizeBytes: l.receiptSizeBytes ?? undefined,
            source: 'claim' as const,
          }));
        const seen = new Set(lineAtts.map((a) => a.id));
        const allAtts = [
          ...lineAtts,
          ...atts
            .filter((a) => !seen.has(a.id))
            .map((a) => ({
              id: a.id,
              fileName: a.fileName,
              category: a.category,
              sizeBytes: a.sizeBytes,
              source: 'claim' as const,
            })),
        ];
        return {
          meta: [
            { label: 'Claim #', value: claim.claimNumber },
            { label: 'Employee', value: claimEmployeeLabel(claim) },
            {
              label: 'Dates',
              value: `${formatIsoDate(claim.fromDate)} – ${formatIsoDate(claim.toDate)}`,
            },
            { label: 'Total', value: formatPaise(claim.totalPaise) },
          ],
          narration: claim.purpose,
          lines: claim.lines.map((l) => ({
            key: String(l.lineNo),
            description: l.description,
            accountOrCategory: l.ledgerName ?? l.lineType,
            amountPaise: l.amountPaise,
          })),
          attachments: allAtts,
        } satisfies DrawerLoadedDetail;
      }

      if (req.documentType === 'journal') {
        const voucher: Voucher = await getVoucher(company.id, docId);
        return {
          meta: [
            { label: 'Voucher type', value: voucher.type },
            { label: 'Date', value: formatIsoDate(voucher.voucherDate) },
          ],
          narration: voucher.narration,
          lines: voucher.lines.map((l) => ({
            key: String(l.lineNo),
            description: l.partyName ?? l.ledgerName,
            accountOrCategory: l.debitPaise > 0 ? 'Debit' : 'Credit',
            amountPaise: l.debitPaise > 0 ? l.debitPaise : l.creditPaise,
          })),
          attachments: [],
        } satisfies DrawerLoadedDetail;
      }

      if (req.documentType === 'netting') {
        const netting: Netting = await getNetting(company.id, docId);
        return {
          meta: [
            { label: 'Contact', value: netting.partyName },
            { label: 'Netting date', value: formatIsoDate(netting.nettingDate) },
            { label: 'Amount', value: formatPaise(netting.amountPaise) },
          ],
          narration: netting.narration,
          lines: [],
          attachments: [],
        } satisfies DrawerLoadedDetail;
      }

      return { meta: [], lines: [], attachments: [] } satisfies DrawerLoadedDetail;
    }

    load()
      .then((loaded) => {
        if (seq !== detailSeq.current) return;
        setDetail(loaded);
      })
      .catch((err) => {
        if (seq !== detailSeq.current) return;
        setDetailError(err instanceof ApiError ? err.message : 'Could not load document details.');
      })
      .finally(() => {
        if (seq !== detailSeq.current) return;
        setDetailLoading(false);
      });
  }, [activeRequest, company.id]);

  async function openAttachmentPreview(att: DrawerAttachmentItem) {
    if (!activeRequest) return;
    setPreviewLoadingId(att.id);
    setDecisionError(null);
    try {
      const docId = activeRequest.documentId;
      const content =
        att.source === 'bill'
          ? await getBillAttachmentContent(company.id, docId, att.id)
          : att.source === 'invoice'
            ? await getInvoiceAttachmentContent(company.id, docId, att.id)
            : att.source === 'expense'
              ? await getOfficeExpenseAttachmentContent(company.id, docId, att.id)
              : await getExpenseClaimAttachmentContent(company.id, docId, att.id);
      const mimeType =
        resolveDocumentMimeType({
          contentType: content.contentType,
          fileName: content.fileName,
        }) ?? content.contentType;
      setPreviewTarget({
        fileName: content.fileName,
        contentType: mimeType,
        dataBase64: content.dataBase64,
        sizeBytes: att.sizeBytes,
      });
    } catch (err) {
      setDecisionError(
        err instanceof ApiError ? err.message : 'Could not load attachment preview.',
      );
    } finally {
      setPreviewLoadingId(null);
    }
  }

  async function handleDrawerDecision(decision: 'approve' | 'return') {
    if (!activeRequest) return;
    const problem = validateDecision(decision, comment.trim());
    if (problem) {
      setDecisionError(problem);
      return;
    }

    setDeciding(true);
    setDecisionError(null);
    try {
      await decideApproval(company.id, activeRequest.id, decision, comment.trim());
      const currentIdx = visibleInbox.findIndex((item) => item.id === activeRequest.id);
      const remaining = visibleInbox.filter((item) => item.id !== activeRequest.id);
      const nextItem =
        remaining.length > 0
          ? remaining[Math.min(currentIdx >= 0 ? currentIdx : 0, remaining.length - 1)]
          : undefined;
      setComment('');
      setActiveId(nextItem?.id ?? null);
      setNotice(
        decision === 'approve'
          ? `Approved "${activeRequest.title}".`
          : `Returned "${activeRequest.title}" for correction.`,
      );
      await revalidator.revalidate();
    } catch (err) {
      setDecisionError(
        err instanceof ApiError ? err.message : 'Could not save decision. Try again.',
      );
    } finally {
      setDeciding(false);
    }
  }

  async function executeBulkApprove() {
    if (cleanSelectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      for (const id of cleanSelectedIds) {
        await decideApproval(company.id, id, 'approve', 'Bulk approved');
      }
      const count = cleanSelectedIds.length;
      setConfirmBulkOpen(false);
      setSelectedIds([]);
      if (activeId && cleanSelectedIds.includes(activeId)) {
        setActiveId(null);
      }
      setNotice(`Bulk approved ${count} clean ${count === 1 ? 'item' : 'items'}.`);
      await revalidator.revalidate();
    } catch (err) {
      setConfirmBulkOpen(false);
      setNotice(err instanceof ApiError ? err.message : 'Bulk approve failed.');
    } finally {
      setBulkBusy(false);
    }
  }

  const cleanSelectedSet = useMemo(() => new Set(cleanSelectedIds), [cleanSelectedIds]);
  const toggleBulkSelect = useCallback((id: string, nextChecked: boolean) => {
    setSelectedIds((curr) =>
      nextChecked ? (curr.includes(id) ? curr : [...curr, id]) : curr.filter((x) => x !== id),
    );
  }, []);
  const bulkSelectionCtx = useMemo(
    () => ({ selectedIds: cleanSelectedSet, toggle: toggleBulkSelect, busy: bulkBusy }),
    [cleanSelectedSet, toggleBulkSelect, bulkBusy],
  );

  const columns = useMemo<GridColDef<ApprovalRequest>[]>(
    () => [
      {
        field: 'bulkSelect',
        headerName: '',
        width: 54,
        sortable: false,
        filterable: false,
        disableColumnMenu: true,
        renderCell: ({ row }) => <BulkSelectCell row={row} />,
      },
      {
        field: 'documentType',
        headerName: 'Type',
        width: 145,
        valueFormatter: (value: ApprovalDocumentType) => approvalDocumentLabel(value),
      },
      { field: 'title', headerName: 'Document', flex: 1, minWidth: 220 },
      {
        field: 'amountPaise',
        headerName: 'Amount',
        width: 135,
        type: 'number',
        valueFormatter: (value: number) => formatPaise(value),
      },
      {
        field: 'reviewStatus',
        headerName: 'Review & Policy',
        minWidth: 220,
        flex: 0.9,
        sortable: false,
        renderCell: ({ row }) => {
          const blocker = bulkApproveBlocker(row);
          const flags = row.policyFlags ?? [];
          return (
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', overflow: 'hidden' }}>
              {flags.length > 0 && <PolicyFlagsSummaryChip flags={flags} />}
              <Tooltip title={blocker ?? 'Clean low-value item with receipt attached'}>
                <Chip
                  size="small"
                  variant="outlined"
                  color={blocker ? 'warning' : 'success'}
                  label={blocker ? 'Drawer review required' : 'Bulk ready'}
                />
              </Tooltip>
            </Stack>
          );
        },
      },
      {
        field: 'currentStep',
        headerName: 'Step',
        width: 190,
        valueGetter: (_value, row) => approvalStepLabel(row),
      },
      { field: 'submittedByName', headerName: 'Submitted by', width: 150 },
      {
        field: 'submittedAt',
        headerName: 'Submitted',
        width: 120,
        valueFormatter: (value: string) => submittedOn.format(new Date(value)),
      },
    ],
    [],
  );

  const selectedRows = visibleInbox.filter((item) => cleanSelectedIds.includes(item.id));
  const selectedTotalPaise = selectedRows.reduce((sum, item) => sum + item.amountPaise, 0);
  const activeBlocker = activeRequest ? bulkApproveBlocker(activeRequest) : null;
  const fullPagePath =
    activeRequest && DOCUMENT_PATHS[activeRequest.documentType]
      ? `/c/${company.id}/${DOCUMENT_PATHS[activeRequest.documentType]}/${activeRequest.documentId}`
      : null;

  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Approvals"
          subtitle="Click any row to inspect details and receipts in the review drawer, or bulk approve clean low-value items."
        />

        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, flexWrap: 'wrap' }}
        >
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ flexWrap: 'wrap' }}
            aria-label="Document type filters"
          >
            <Chip
              clickable
              color={effectiveFilter === ALL_TYPES ? 'primary' : 'default'}
              variant={effectiveFilter === ALL_TYPES ? 'filled' : 'outlined'}
              label={`All (${inbox.length})`}
              onClick={() => setTypeFilter(ALL_TYPES)}
            />
            {typeCounts.map(([docType, count]) => (
              <Chip
                key={docType}
                clickable
                color={effectiveFilter === docType ? 'primary' : 'default'}
                variant={effectiveFilter === docType ? 'filled' : 'outlined'}
                label={`${approvalDocumentLabel(docType)} (${count})`}
                onClick={() => setTypeFilter(docType)}
              />
            ))}
          </Stack>

          <Button
            variant="contained"
            startIcon={<DoneAllIcon />}
            disabled={cleanSelectedIds.length === 0 || bulkBusy}
            onClick={() => setConfirmBulkOpen(true)}
          >
            Bulk Approve Selected ({cleanSelectedIds.length})
          </Button>
        </Stack>

        <Typography variant="caption" color="text.secondary">
          Bulk approval is enabled only for clean items at or below{' '}
          {formatPaise(BULK_APPROVE_MAX_AMOUNT_PAISE)} with no policy flags and supporting
          attachments uploaded. Flagged, missing-receipt, or higher-value items require inspection
          in the review drawer.
        </Typography>

        <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
          <BulkSelectionContext.Provider value={bulkSelectionCtx}>
            <DataGrid
              aria-label="Approval inbox"
              rows={visibleInbox}
              columns={columns}
              autoHeight
              disableVirtualization
              disableRowSelectionOnClick
              hideFooter={visibleInbox.length <= 25}
              onRowClick={({ row }: { row: ApprovalRequest }) => {
                setComment('');
                setDecisionError(null);
                setActiveId(row.id);
              }}
              localeText={{ noRowsLabel: 'Nothing is waiting for your approval.' }}
              sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
            />
          </BulkSelectionContext.Provider>
        </Paper>
      </Stack>

      <Drawer
        anchor="right"
        open={Boolean(activeRequest)}
        onClose={() => !deciding && setActiveId(null)}
        sx={{ zIndex: (theme) => theme.zIndex.modal }}
        slotProps={{
          paper: {
            sx: { width: { xs: '100%', sm: 560 }, maxWidth: '100vw' },
          },
        }}
      >
        {activeRequest && (
          <Box
            component="section"
            aria-label="Approval review drawer"
            sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}
          >
            <Stack
              direction="row"
              spacing={1.5}
              sx={{
                p: 2.5,
                borderBottom: 1,
                borderColor: 'divider',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
              }}
            >
              <Box sx={{ minWidth: 0 }}>
                <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', mb: 0.5 }}>
                  <Chip
                    size="small"
                    color="primary"
                    label={approvalDocumentLabel(activeRequest.documentType)}
                  />
                  <Chip size="small" variant="outlined" label={approvalStepLabel(activeRequest)} />
                </Stack>
                <Typography variant="h6" component="h2" sx={{ wordBreak: 'break-word' }}>
                  {activeRequest.title}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Submitted by {activeRequest.submittedByName} ·{' '}
                  {submittedOn.format(new Date(activeRequest.submittedAt))}
                </Typography>
              </Box>
              <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', flexShrink: 0 }}>
                {fullPagePath && (
                  <Tooltip title="Open full page">
                    <IconButton
                      size="small"
                      component={RouterLink}
                      to={fullPagePath}
                      aria-label="Open full document page"
                    >
                      <OpenInNewIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
                <IconButton
                  size="small"
                  aria-label="Close review drawer"
                  disabled={deciding}
                  onClick={() => setActiveId(null)}
                >
                  <CloseIcon fontSize="small" />
                </IconButton>
              </Stack>
            </Stack>

            <Box sx={{ flex: 1, overflowY: 'auto', p: 2.5 }}>
              <Stack spacing={2.5}>
                <Paper variant="outlined" sx={{ p: 2 }}>
                  <Typography variant="caption" color="text.secondary" component="p">
                    Document total
                  </Typography>
                  <Typography variant="h5" component="p" sx={{ fontWeight: 700 }}>
                    {formatPaise(activeRequest.amountPaise)}
                  </Typography>
                </Paper>

                {(activeRequest.policyFlags?.length ?? 0) > 0 && (
                  <PolicyFlagsAlert flags={activeRequest.policyFlags} ariaLabel="Drawer policy flags" />
                )}

                {activeBlocker && (
                  <Alert severity="warning">
                    <strong>Requires individual review:</strong> {activeBlocker}
                  </Alert>
                )}

                {detailLoading && (
                  <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', py: 2 }}>
                    <CircularProgress size={20} />
                    <Typography variant="body2" color="text.secondary">
                      Loading lines and attachments…
                    </Typography>
                  </Stack>
                )}

                {detailError && <Alert severity="error">{detailError}</Alert>}

                {detail && (
                  <>
                    {detail.meta.length > 0 && (
                      <Paper variant="outlined" sx={{ p: 2 }}>
                        <Stack spacing={1}>
                          {detail.meta.map((entry) => (
                            <Stack
                              key={entry.label}
                              direction="row"
                              sx={{ justifyContent: 'space-between', gap: 2 }}
                            >
                              <Typography variant="body2" color="text.secondary">
                                {entry.label}
                              </Typography>
                              <Typography variant="body2" sx={{ fontWeight: 500, textAlign: 'right' }}>
                                {entry.value}
                              </Typography>
                            </Stack>
                          ))}
                          {detail.narration && (
                            <Typography variant="body2" color="text.secondary" sx={{ pt: 0.5 }}>
                              Note: {detail.narration}
                            </Typography>
                          )}
                        </Stack>
                      </Paper>
                    )}

                    {detail.lines.length > 0 && (
                      <Box>
                        <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
                          Line items ({detail.lines.length})
                        </Typography>
                        <Paper variant="outlined">
                          <Table size="small" aria-label="Drawer line items">
                            <TableHead>
                              <TableRow>
                                <TableCell>Item</TableCell>
                                <TableCell>Account</TableCell>
                                <TableCell align="right">Amount</TableCell>
                              </TableRow>
                            </TableHead>
                            <TableBody>
                              {detail.lines.map((line) => (
                                <TableRow key={line.key}>
                                  <TableCell>{line.description}</TableCell>
                                  <TableCell>{line.accountOrCategory}</TableCell>
                                  <TableCell align="right">
                                    {formatPaise(line.amountPaise + (line.taxPaise ?? 0))}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </Paper>
                      </Box>
                    )}

                    <Box>
                      <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
                        Attachments ({detail.attachments.length})
                      </Typography>
                      {detail.attachments.length === 0 ? (
                        <Alert
                          severity={
                            activeRequest.documentType === 'bill' ||
                              activeRequest.documentType === 'expense' ||
                              activeRequest.documentType === 'claim'
                              ? 'warning'
                              : 'info'
                          }
                        >
                          No supporting attachment uploaded.
                        </Alert>
                      ) : (
                        <Stack spacing={1}>
                          {detail.attachments.map((att) => (
                            <Paper
                              key={att.id}
                              variant="outlined"
                              sx={{
                                px: 2,
                                py: 1,
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: 1,
                              }}
                            >
                              <Box sx={{ minWidth: 0 }}>
                                <Typography variant="body2" noWrap sx={{ fontWeight: 500 }}>
                                  {att.fileName}
                                </Typography>
                                <Typography variant="caption" color="text.secondary">
                                  {att.category}
                                  {att.sizeBytes ? ` · ${formatFileSize(att.sizeBytes)}` : ''}
                                </Typography>
                              </Box>
                              <Button
                                size="small"
                                variant="outlined"
                                startIcon={<VisibilityIcon />}
                                disabled={previewLoadingId === att.id}
                                onClick={() => void openAttachmentPreview(att)}
                              >
                                {previewLoadingId === att.id ? 'Loading…' : 'Preview'}
                              </Button>
                            </Paper>
                          ))}
                        </Stack>
                      )}
                    </Box>
                  </>
                )}
              </Stack>
            </Box>

            <Divider />
            <Stack spacing={1.5} sx={{ p: 2.5, bgcolor: 'background.paper' }}>
              {decisionError && <Alert severity="error">{decisionError}</Alert>}
              <TextField
                label="Review comment"
                size="small"
                multiline
                minRows={2}
                value={comment}
                disabled={deciding}
                onChange={(event) => {
                  setComment(event.target.value);
                  setDecisionError(null);
                }}
                helperText="Optional when approving; required when returning for correction."
              />
              <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'space-between' }}>
                <Button
                  variant="outlined"
                  color="warning"
                  startIcon={<ReplayIcon />}
                  disabled={deciding}
                  onClick={() => void handleDrawerDecision('return')}
                >
                  Return for correction
                </Button>
                <Button
                  variant="contained"
                  color="success"
                  startIcon={<CheckIcon />}
                  disabled={deciding}
                  onClick={() => void handleDrawerDecision('approve')}
                >
                  Approve
                </Button>
              </Stack>
            </Stack>
          </Box>
        )}
      </Drawer>

      <Dialog
        open={confirmBulkOpen}
        onClose={() => !bulkBusy && setConfirmBulkOpen(false)}
        fullWidth
        maxWidth="sm"
        aria-labelledby="bulk-approve-title"
      >
        <DialogTitle id="bulk-approve-title">
          Bulk approve {selectedRows.length} {selectedRows.length === 1 ? 'item' : 'items'}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">
              Every selected item is clean, below {formatPaise(BULK_APPROVE_MAX_AMOUNT_PAISE)}, has
              no policy flags, and includes supporting attachments.
            </Typography>
            <Table size="small" aria-label="Selected items for bulk approval">
              <TableHead>
                <TableRow>
                  <TableCell>Document</TableCell>
                  <TableCell>Type</TableCell>
                  <TableCell align="right">Amount</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {selectedRows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>{row.title}</TableCell>
                    <TableCell>{approvalDocumentLabel(row.documentType)}</TableCell>
                    <TableCell align="right">{formatPaise(row.amountPaise)}</TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell colSpan={2} sx={{ fontWeight: 700 }}>
                    Total
                  </TableCell>
                  <TableCell align="right" sx={{ fontWeight: 700 }}>
                    {formatPaise(selectedTotalPaise)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmBulkOpen(false)} disabled={bulkBusy}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color="success"
            disabled={bulkBusy}
            onClick={() => void executeBulkApprove()}
          >
            {bulkBusy ? 'Approving…' : 'Confirm & Bulk Approve'}
          </Button>
        </DialogActions>
      </Dialog>

      <DocumentPreviewDialog target={previewTarget} onClose={() => setPreviewTarget(null)} />

      <Snackbar
        open={Boolean(notice)}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}
