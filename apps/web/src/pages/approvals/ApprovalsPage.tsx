import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link as RouterLink, useLoaderData, useRevalidator, useSearchParams } from 'react-router';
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
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableContainer from '@mui/material/TableContainer';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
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
  APPROVAL_ACTION_LABELS,
  APPROVAL_STATUS_LABELS,
  approvalDocumentLabel,
  approvalStepLabel,
  BULK_APPROVE_MAX_AMOUNT_PAISE,
  bulkApproveBlocker,
  can,
  claimEmployeeLabel,
  EDIT_REQUEST_STATUS_LABELS,
  formatFileSize,
  formatIsoDate,
  formatPaise,
  resolveDocumentMimeType,
  validateDecision,
  validateEditRequestDecision,
  type ApprovalDecision,
  type ApprovalDocumentType,
  type ApprovalRequest,
  type Bill,
  type CompanySummary,
  type EditRequest,
  type EditRequestDecision,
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
  decideEditRequest,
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
  entries: ApprovalRequest[];
  editRequests: EditRequest[];
}

export type ApprovalsTabKey =
  'pending-entries' | 'edit-requests' | 'approved' | 'rejected' | 'edit-history';

const TAB_KEYS: readonly ApprovalsTabKey[] = [
  'pending-entries',
  'edit-requests',
  'approved',
  'rejected',
  'edit-history',
];

const submittedOn = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });
const dateTimeFmt = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const ALL_TYPES = 'all';

export const APPROVAL_DOCUMENT_PATHS: Partial<Record<ApprovalDocumentType, string>> = {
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

function latestDecisionSummary(req: ApprovalRequest): {
  actionLabel: string;
  actorName: string;
  at: string;
  comment: string;
} | null {
  for (let i = req.events.length - 1; i >= 0; i -= 1) {
    const ev = req.events[i]!;
    if (ev.action !== 'submit') {
      return {
        actionLabel: APPROVAL_ACTION_LABELS[ev.action],
        actorName: ev.actorName,
        at: ev.at,
        comment: ev.comment,
      };
    }
  }
  return null;
}

function editStatusChipColor(
  status: EditRequest['status'],
): 'warning' | 'success' | 'error' | 'default' {
  switch (status) {
    case 'pending':
      return 'warning';
    case 'approved':
      return 'success';
    case 'rejected':
      return 'error';
    case 'completed':
      return 'default';
  }
}

export function ApprovalsPage() {
  const { company, entries, editRequests } = useLoaderData() as ApprovalsData;
  const revalidator = useRevalidator();
  const [searchParams, setSearchParams] = useSearchParams();
  const canApprove = can(company.role, 'accounting', 'approve');

  const rawTab = searchParams.get('tab') as ApprovalsTabKey | null;
  const activeTab: ApprovalsTabKey =
    rawTab && TAB_KEYS.includes(rawTab) ? rawTab : 'pending-entries';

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

  const [editDecisionTarget, setEditDecisionTarget] = useState<{
    request: EditRequest;
    decision: EditRequestDecision;
  } | null>(null);
  const [editComment, setEditComment] = useState('');
  const [editDecisionError, setEditDecisionError] = useState<string | null>(null);
  const [editDeciding, setEditDeciding] = useState(false);

  const pendingEntries = useMemo(
    () => entries.filter((item) => item.status === 'pending'),
    [entries],
  );
  const approvedEntries = useMemo(
    () => entries.filter((item) => item.status === 'approved'),
    [entries],
  );
  const rejectedEntries = useMemo(
    () => entries.filter((item) => item.status === 'rejected' || item.status === 'returned'),
    [entries],
  );
  const pendingEditRequests = useMemo(
    () => editRequests.filter((item) => item.status === 'pending'),
    [editRequests],
  );
  const decidedEditRequests = useMemo(
    () => editRequests.filter((item) => item.status !== 'pending'),
    [editRequests],
  );

  const currentEntryPool = useMemo(() => {
    if (activeTab === 'approved') return approvedEntries;
    if (activeTab === 'rejected') return rejectedEntries;
    return pendingEntries;
  }, [activeTab, approvedEntries, rejectedEntries, pendingEntries]);

  const typeCounts = useMemo(() => {
    const map = new Map<ApprovalDocumentType, number>();
    for (const item of currentEntryPool) {
      map.set(item.documentType, (map.get(item.documentType) ?? 0) + 1);
    }
    return [...map.entries()];
  }, [currentEntryPool]);

  const effectiveFilter =
    typeFilter !== ALL_TYPES && !currentEntryPool.some((item) => item.documentType === typeFilter)
      ? ALL_TYPES
      : typeFilter;

  const visibleEntries = useMemo(
    () =>
      effectiveFilter === ALL_TYPES
        ? currentEntryPool
        : currentEntryPool.filter((item) => item.documentType === effectiveFilter),
    [currentEntryPool, effectiveFilter],
  );

  const cleanSelectedIds = useMemo(
    () =>
      selectedIds.filter((id) => {
        const match = visibleEntries.find((row) => row.id === id);
        return Boolean(match && match.status === 'pending' && !bulkApproveBlocker(match));
      }),
    [selectedIds, visibleEntries],
  );

  const activeRequest = useMemo(
    () => entries.find((item) => item.id === activeId) ?? null,
    [entries, activeId],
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
            { label: 'Number', value: voucher.number ?? 'Draft' },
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

  async function handleDrawerDecision(decision: ApprovalDecision) {
    if (!activeRequest || !canApprove) return;
    const problem = validateDecision(decision, comment.trim());
    if (problem) {
      setDecisionError(problem);
      return;
    }

    setDeciding(true);
    setDecisionError(null);
    try {
      await decideApproval(company.id, activeRequest.id, decision, comment.trim());
      const currentIdx = visibleEntries.findIndex((item) => item.id === activeRequest.id);
      const remaining = visibleEntries.filter((item) => item.id !== activeRequest.id);
      const nextItem =
        remaining.length > 0
          ? remaining[Math.min(currentIdx >= 0 ? currentIdx : 0, remaining.length - 1)]
          : undefined;
      setComment('');
      setActiveId(nextItem?.id ?? null);
      setNotice(
        decision === 'approve'
          ? `Approved "${activeRequest.title}".`
          : decision === 'return'
            ? `Returned "${activeRequest.title}" for correction.`
            : `Rejected "${activeRequest.title}".`,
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
    if (cleanSelectedIds.length === 0 || !canApprove) return;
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

  async function submitEditRequestDecision() {
    if (!editDecisionTarget || !canApprove) return;
    const trimmed = editComment.trim();
    const problem = validateEditRequestDecision(editDecisionTarget.decision, trimmed);
    if (problem) {
      setEditDecisionError(problem);
      return;
    }
    setEditDeciding(true);
    setEditDecisionError(null);
    try {
      await decideEditRequest(
        company.id,
        editDecisionTarget.request.id,
        editDecisionTarget.decision,
        trimmed,
      );
      setNotice(
        editDecisionTarget.decision === 'approve'
          ? `Approved edit request for "${editDecisionTarget.request.documentTitle}".`
          : `Rejected edit request for "${editDecisionTarget.request.documentTitle}".`,
      );
      setEditDecisionTarget(null);
      setEditComment('');
      await revalidator.revalidate();
    } catch (caught) {
      setEditDecisionError(
        caught instanceof ApiError ? caught.message : 'Could not save edit request decision.',
      );
    } finally {
      setEditDeciding(false);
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

  const columns = useMemo<GridColDef<ApprovalRequest>[]>(() => {
    const base: GridColDef<ApprovalRequest>[] = [];
    if (activeTab === 'pending-entries' && canApprove) {
      base.push({
        field: 'bulkSelect',
        headerName: '',
        width: 54,
        sortable: false,
        filterable: false,
        disableColumnMenu: true,
        renderCell: ({ row }) => <BulkSelectCell row={row} />,
      });
    }
    base.push(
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
    );

    if (activeTab === 'pending-entries') {
      base.push(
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
      );
    } else {
      base.push({
        field: 'decisionOutcome',
        headerName: activeTab === 'approved' ? 'Approved details' : 'Rejection / return reason',
        flex: 1,
        minWidth: 240,
        sortable: false,
        renderCell: ({ row }) => {
          const summary = latestDecisionSummary(row);
          return (
            <Stack spacing={0.25} sx={{ py: 0.5, overflow: 'hidden' }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Chip
                  size="small"
                  color={row.status === 'approved' ? 'success' : 'error'}
                  label={APPROVAL_STATUS_LABELS[row.status]}
                />
                {summary && (
                  <Typography variant="caption" color="text.secondary" noWrap>
                    by {summary.actorName} · {dateTimeFmt.format(new Date(summary.at))}
                  </Typography>
                )}
              </Stack>
              {summary?.comment && (
                <Typography variant="caption" color="text.primary" noWrap>
                  {summary.comment}
                </Typography>
              )}
            </Stack>
          );
        },
      });
    }

    base.push(
      { field: 'submittedByName', headerName: 'Submitted by', width: 150 },
      {
        field: 'submittedAt',
        headerName: 'Submitted',
        width: 120,
        valueFormatter: (value: string) => submittedOn.format(new Date(value)),
      },
    );
    return base;
  }, [activeTab, canApprove]);

  const selectedRows = visibleEntries.filter((item) => cleanSelectedIds.includes(item.id));
  const selectedTotalPaise = selectedRows.reduce((sum, item) => sum + item.amountPaise, 0);
  const activeBlocker =
    activeRequest && activeRequest.status === 'pending' ? bulkApproveBlocker(activeRequest) : null;
  const fullPagePath =
    activeRequest && APPROVAL_DOCUMENT_PATHS[activeRequest.documentType]
      ? `/c/${company.id}/${APPROVAL_DOCUMENT_PATHS[activeRequest.documentType]}/${activeRequest.documentId}`
      : null;

  const displayedEditRequests =
    activeTab === 'edit-requests' ? pendingEditRequests : decidedEditRequests;

  return (
    <Container component="main" maxWidth="lg" sx={{ py: { xs: 2.5, sm: 4 } }}>
      <Stack spacing={3}>
        <CompanyHeader
          company={company}
          title="Approvals"
          subtitle={
            canApprove
              ? 'Review pending entries, inspect edit requests, and track full approval and modification history.'
              : 'Track approval status, rejection reasons, and edit request history for entries submitted by your team.'
          }
        />

        <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
          <Tabs
            value={activeTab}
            onChange={(_event, next: ApprovalsTabKey) => {
              setSelectedIds([]);
              setSearchParams(next === 'pending-entries' ? {} : { tab: next }, { replace: true });
            }}
            variant="scrollable"
            scrollButtons="auto"
            aria-label="Approval sections"
          >
            <Tab value="pending-entries" label={`Pending Entries (${pendingEntries.length})`} />
            <Tab
              value="edit-requests"
              label={`Pending Edit Requests (${pendingEditRequests.length})`}
            />
            <Tab value="approved" label={`Approved (${approvedEntries.length})`} />
            <Tab value="rejected" label={`Rejected (${rejectedEntries.length})`} />
            <Tab
              value="edit-history"
              label={`Edit Request History (${decidedEditRequests.length})`}
            />
          </Tabs>
        </Box>

        {(activeTab === 'pending-entries' ||
          activeTab === 'approved' ||
          activeTab === 'rejected') && (
          <>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              sx={{
                justifyContent: 'space-between',
                alignItems: { sm: 'center' },
                flexWrap: 'wrap',
              }}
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
                  label={`All (${currentEntryPool.length})`}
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

              {activeTab === 'pending-entries' && canApprove && (
                <Button
                  variant="contained"
                  startIcon={<DoneAllIcon />}
                  disabled={cleanSelectedIds.length === 0 || bulkBusy}
                  onClick={() => setConfirmBulkOpen(true)}
                >
                  Bulk Approve Selected ({cleanSelectedIds.length})
                </Button>
              )}
            </Stack>

            {activeTab === 'pending-entries' && canApprove && (
              <Typography variant="caption" color="text.secondary">
                Bulk approval is enabled only for clean items at or below{' '}
                {formatPaise(BULK_APPROVE_MAX_AMOUNT_PAISE)} with no policy flags and supporting
                attachments uploaded. Flagged, missing-receipt, or higher-value items require
                inspection in the review drawer.
              </Typography>
            )}

            <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
              <BulkSelectionContext.Provider value={bulkSelectionCtx}>
                <DataGrid
                  aria-label="Approval inbox"
                  rows={visibleEntries}
                  columns={columns}
                  autoHeight
                  disableVirtualization
                  disableRowSelectionOnClick
                  getRowHeight={() => (activeTab === 'pending-entries' ? 52 : 'auto')}
                  hideFooter={visibleEntries.length <= 25}
                  onRowClick={({ row }: { row: ApprovalRequest }) => {
                    setComment('');
                    setDecisionError(null);
                    setActiveId(row.id);
                  }}
                  localeText={{
                    noRowsLabel:
                      activeTab === 'pending-entries'
                        ? 'No entries are waiting for approval.'
                        : activeTab === 'approved'
                          ? 'No approved entries recorded yet.'
                          : 'No rejected or returned entries.',
                  }}
                  sx={{ border: 0, '& .MuiDataGrid-row': { cursor: 'pointer' } }}
                />
              </BulkSelectionContext.Provider>
            </Paper>
          </>
        )}

        {(activeTab === 'edit-requests' || activeTab === 'edit-history') && (
          <Stack spacing={2}>
            {displayedEditRequests.length === 0 ? (
              <Paper variant="outlined" sx={{ p: 4, textAlign: 'center' }}>
                <Typography color="text.secondary">
                  {activeTab === 'edit-requests'
                    ? 'No pending edit requests.'
                    : 'No completed or decided edit requests yet.'}
                </Typography>
              </Paper>
            ) : (
              displayedEditRequests.map((item) => {
                const entryPath = APPROVAL_DOCUMENT_PATHS[item.documentType]
                  ? `/c/${company.id}/${APPROVAL_DOCUMENT_PATHS[item.documentType]}/${item.documentId}`
                  : null;
                return (
                  <Paper key={item.id} variant="outlined" sx={{ p: 2.5 }}>
                    <Stack spacing={1.5}>
                      <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        spacing={1}
                        sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
                      >
                        <Stack
                          direction="row"
                          spacing={1}
                          useFlexGap
                          sx={{ flexWrap: 'wrap', alignItems: 'center' }}
                        >
                          <Chip
                            size="small"
                            color="primary"
                            variant="outlined"
                            label={approvalDocumentLabel(item.documentType)}
                          />
                          <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
                            {item.documentTitle}
                          </Typography>
                          <Chip
                            size="small"
                            color={editStatusChipColor(item.status)}
                            label={EDIT_REQUEST_STATUS_LABELS[item.status]}
                          />
                        </Stack>
                        {entryPath && (
                          <Button
                            size="small"
                            component={RouterLink}
                            to={entryPath}
                            endIcon={<OpenInNewIcon fontSize="small" />}
                          >
                            Open entry
                          </Button>
                        )}
                      </Stack>

                      <Typography variant="caption" color="text.secondary">
                        Requested by {item.requestedByName} ·{' '}
                        {dateTimeFmt.format(new Date(item.requestedAt))} · Original entry (
                        {item.originalSnapshot.status.toUpperCase()}):{' '}
                        {formatPaise(item.originalSnapshot.amountPaise)}
                        {item.originalSnapshot.documentDate
                          ? ` · Dated ${item.originalSnapshot.documentDate}`
                          : ''}
                      </Typography>

                      <Box sx={{ bgcolor: 'background.default', p: 1.5, borderRadius: 1 }}>
                        <Stack spacing={0.75}>
                          <Typography variant="body2">
                            <strong>Reason:</strong> {item.reason}
                          </Typography>
                          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                            <strong>Requested changes:</strong> {item.requestedChanges}
                          </Typography>
                          {item.originalSnapshot.narration && (
                            <Typography variant="caption" color="text.secondary">
                              Original narration: {item.originalSnapshot.narration}
                            </Typography>
                          )}
                        </Stack>
                      </Box>

                      {item.decidedAt && (
                        <Typography variant="body2" color="text.secondary">
                          {item.status === 'rejected' ? 'Rejected' : 'Approved'} by{' '}
                          {item.decidedByName ?? 'Owner'} on{' '}
                          {dateTimeFmt.format(new Date(item.decidedAt))}
                          {item.decisionComment ? ` — "${item.decisionComment}"` : ''}
                          {item.completedAt
                            ? ` · Completed on ${dateTimeFmt.format(new Date(item.completedAt))}`
                            : ''}
                        </Typography>
                      )}

                      {item.status === 'pending' && canApprove && (
                        <Stack direction="row" spacing={1}>
                          <Button
                            size="small"
                            variant="contained"
                            color="success"
                            onClick={() => {
                              setEditDecisionTarget({ request: item, decision: 'approve' });
                              setEditComment('');
                              setEditDecisionError(null);
                            }}
                          >
                            Approve edit request
                          </Button>
                          <Button
                            size="small"
                            variant="outlined"
                            color="error"
                            onClick={() => {
                              setEditDecisionTarget({ request: item, decision: 'reject' });
                              setEditComment('');
                              setEditDecisionError(null);
                            }}
                          >
                            Reject edit request
                          </Button>
                        </Stack>
                      )}
                    </Stack>
                  </Paper>
                );
              })
            )}
          </Stack>
        )}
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
                  <Chip
                    size="small"
                    color={
                      activeRequest.status === 'approved'
                        ? 'success'
                        : activeRequest.status === 'rejected' || activeRequest.status === 'returned'
                          ? 'error'
                          : 'warning'
                    }
                    label={APPROVAL_STATUS_LABELS[activeRequest.status]}
                  />
                  {activeRequest.status === 'pending' && (
                    <Chip
                      size="small"
                      variant="outlined"
                      label={approvalStepLabel(activeRequest)}
                    />
                  )}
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
                  <PolicyFlagsAlert
                    flags={activeRequest.policyFlags}
                    ariaLabel="Drawer policy flags"
                  />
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
                              <Typography
                                variant="body2"
                                sx={{ fontWeight: 500, textAlign: 'right' }}
                              >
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
                          <TableContainer>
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
                          </TableContainer>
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

                {activeRequest.events.length > 0 && (
                  <Box>
                    <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
                      Approval timeline
                    </Typography>
                    <Paper variant="outlined" sx={{ px: 2, py: 1 }}>
                      <List dense disablePadding aria-label="Approval timeline">
                        {activeRequest.events.map((ev, idx) => (
                          <ListItem key={idx} disableGutters>
                            <ListItemText
                              primary={`${APPROVAL_ACTION_LABELS[ev.action]} by ${ev.actorName}${ev.stepName ? ` (${ev.stepName})` : ''}`}
                              secondary={
                                <>
                                  {dateTimeFmt.format(new Date(ev.at))}
                                  {ev.comment ? ` — "${ev.comment}"` : ''}
                                </>
                              }
                            />
                          </ListItem>
                        ))}
                      </List>
                    </Paper>
                  </Box>
                )}
              </Stack>
            </Box>

            {activeRequest.status === 'pending' && canApprove && (
              <>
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
                    helperText="Optional when approving; required when rejecting or returning for correction."
                  />
                  <Stack
                    direction="row"
                    spacing={1}
                    useFlexGap
                    sx={{ flexWrap: 'wrap', justifyContent: 'space-between' }}
                  >
                    <Stack direction="row" spacing={1}>
                      <Button
                        variant="outlined"
                        color="error"
                        disabled={deciding}
                        onClick={() => void handleDrawerDecision('reject')}
                      >
                        Reject
                      </Button>
                      <Button
                        variant="outlined"
                        color="warning"
                        startIcon={<ReplayIcon />}
                        disabled={deciding}
                        onClick={() => void handleDrawerDecision('return')}
                      >
                        Return for correction
                      </Button>
                    </Stack>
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
              </>
            )}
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
            <TableContainer>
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
            </TableContainer>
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

      <Dialog
        open={Boolean(editDecisionTarget)}
        onClose={() => !editDeciding && setEditDecisionTarget(null)}
        fullWidth
        maxWidth="xs"
      >
        <DialogTitle>
          {editDecisionTarget?.decision === 'approve'
            ? 'Approve edit request?'
            : 'Reject edit request'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            <DialogContentText>
              {editDecisionTarget?.decision === 'approve'
                ? 'Approving unlocks the approved entry to Draft (or enables single reversal for posted entries) so the Accountant can apply changes and resubmit.'
                : 'Provide a clear reason for rejecting this edit request.'}
            </DialogContentText>
            <TextField
              label={
                editDecisionTarget?.decision === 'approve'
                  ? 'Comment (optional)'
                  : 'Rejection reason'
              }
              value={editComment}
              onChange={(event) => {
                setEditComment(event.target.value);
                setEditDecisionError(null);
              }}
              required={editDecisionTarget?.decision === 'reject'}
              multiline
              minRows={2}
              fullWidth
              autoFocus
              error={Boolean(editDecisionError)}
              helperText={editDecisionError}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditDecisionTarget(null)} disabled={editDeciding}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color={editDecisionTarget?.decision === 'approve' ? 'success' : 'error'}
            disabled={editDeciding}
            onClick={() => void submitEditRequestDecision()}
          >
            {editDeciding
              ? 'Saving…'
              : editDecisionTarget?.decision === 'approve'
                ? 'Approve edit request'
                : 'Reject edit request'}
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
