import { useEffect, useId, useState } from 'react';
import { useLoaderData, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Container from '@mui/material/Container';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import SaveIcon from '@mui/icons-material/Save';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import {
  buildLogoDataUrl,
  can,
  defaultDocumentTemplate,
  DOCUMENT_TEMPLATE_FIELD_OPTIONS,
  DOCUMENT_TEMPLATE_TYPE_LABELS,
  DOCUMENT_TEMPLATE_TYPES,
  formatPaise,
  LOGO_ACCEPT,
  validateDocumentTemplateInput,
  validateLogoUpload,
  type AuditEntry,
  type BankAccount,
  type CompanySummary,
  type DocumentTemplate,
  type DocumentTemplateFields,
  type DocumentTemplateType,
} from '@ledgerworks/domain';
import { RecordHistory } from '@ledgerworks/ui';
import {
  ApiError,
  exportTemplatePreviewPdf,
  getDocumentTemplateHistory,
  saveDocumentTemplate,
  triggerBlobDownload,
} from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { readBase64 } from '../attachments/file-utils';
import { CompanyHeader } from '../company/CompanyHeader';

export interface DocumentTemplatesData {
  company: CompanySummary;
  templates: DocumentTemplate[];
  bankAccounts: BankAccount[];
  histories: Record<DocumentTemplateType, AuditEntry[]>;
}

interface TemplateDraft {
  title: string;
  headerNote: string;
  termsAndConditions: string;
  footerNote: string;
  fields: DocumentTemplateFields;
  logoFileName: string;
  logoContentType: string;
  logoDataUrl: string | null;
  pendingLogoBase64?: string;
  clearLogo: boolean;
}

const UNREACHABLE = 'Could not reach the SAAMS Accountings server. Check your connection and try again.';

function toDraft(template: DocumentTemplate): TemplateDraft {
  return {
    title: template.title,
    headerNote: template.headerNote,
    termsAndConditions: template.termsAndConditions,
    footerNote: template.footerNote,
    fields: { ...template.fields },
    logoFileName: template.logoFileName,
    logoContentType: template.logoContentType,
    logoDataUrl: template.logoDataUrl,
    clearLogo: false,
  };
}

function formatBankSummary(accounts: readonly BankAccount[]): string[] {
  const bank = accounts.find((acc) => acc.accountType === 'bank' && acc.active);
  if (!bank) {
    return ['State Bank of India | A/C: 000123456789 | IFSC: SBIN0000123'];
  }
  const parts = [
    bank.bankName || bank.name,
    bank.accountNumber ? `A/C: ${bank.accountNumber}` : '',
    bank.ifsc ? `IFSC: ${bank.ifsc}` : '',
    bank.branch ? `Branch: ${bank.branch}` : '',
  ].filter(Boolean);
  return parts.length > 0 ? [parts.join(' | ')] : [bank.name];
}

export function DocumentTemplatesPage() {
  const data = useLoaderData() as DocumentTemplatesData;
  const revalidator = useRevalidator();
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const [activeType, setActiveType] = useState<DocumentTemplateType>('invoice');
  const [templatesByType, setTemplatesByType] = useState<
    Record<DocumentTemplateType, DocumentTemplate>
  >(() =>
    Object.fromEntries(
      data.templates.map((tpl) => [tpl.documentType, tpl]),
    ) as Record<DocumentTemplateType, DocumentTemplate>,
  );
  const [historiesByType, setHistoriesByType] = useState<
    Record<DocumentTemplateType, AuditEntry[]>
  >(data.histories);

  useEffect(() => {
    setTemplatesByType(
      Object.fromEntries(
        data.templates.map((tpl) => [tpl.documentType, tpl]),
      ) as Record<DocumentTemplateType, DocumentTemplate>,
    );
    setHistoriesByType(data.histories);
  }, [data.templates, data.histories]);

  const canEdit = can(data.company.role, 'accounting', 'edit') && !isOfflineReadOnly;
  const currentTemplate =
    templatesByType[activeType] ?? defaultDocumentTemplate(activeType, data.company.id);

  return (
    <Container component="main" maxWidth="xl" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <CompanyHeader company={data.company} title="Document templates" />
        <Typography color="text.secondary">
          Configure document titles, company logos, visible fields, terms and conditions, and footer
          notes for printed layouts and PDF exports across this company.
        </Typography>

        <Paper variant="outlined">
          <Tabs
            value={activeType}
            onChange={(_, next: DocumentTemplateType) => setActiveType(next)}
            aria-label="Document template types"
            variant="scrollable"
            scrollButtons="auto"
          >
            {DOCUMENT_TEMPLATE_TYPES.map((docType) => (
              <Tab
                key={docType}
                value={docType}
                label={DOCUMENT_TEMPLATE_TYPE_LABELS[docType]}
              />
            ))}
          </Tabs>
        </Paper>

        <TemplateEditor
          key={`${data.company.id}:${activeType}`}
          company={data.company}
          template={currentTemplate}
          bankSummary={formatBankSummary(data.bankAccounts)}
          history={historiesByType[activeType] ?? []}
          canEdit={canEdit}
          onSaved={async (saved) => {
            setTemplatesByType((prev) => ({ ...prev, [saved.documentType]: saved }));
            const nextHistory = await getDocumentTemplateHistory(
              data.company.id,
              saved.documentType,
            ).catch(() => null);
            if (nextHistory) {
              setHistoriesByType((prev) => ({ ...prev, [saved.documentType]: nextHistory }));
            }
            await revalidator.revalidate();
          }}
        />
      </Stack>
    </Container>
  );
}

function TemplateEditor({
  company,
  template,
  bankSummary,
  history,
  canEdit,
  onSaved,
}: {
  company: CompanySummary;
  template: DocumentTemplate;
  bankSummary: readonly string[];
  history: AuditEntry[];
  canEdit: boolean;
  onSaved: (saved: DocumentTemplate) => Promise<void>;
}) {
  const editorTitleId = useId();
  const previewTitleId = useId();
  const [draft, setDraft] = useState<TemplateDraft>(() => toDraft(template));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [downloadingPreview, setDownloadingPreview] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setDraft(toDraft(template));
    setErrors({});
  }, [template]);

  async function handleLogoSelected(file: File) {
    setErrors((prev) => {
      const next = { ...prev };
      delete next.logo;
      return next;
    });
    try {
      const base64 = await readBase64(file);
      const check = validateLogoUpload({
        fileName: file.name,
        contentType: file.type,
        dataBase64: base64,
      });
      if (!check.ok) {
        setErrors((prev) => ({ ...prev, logo: check.error }));
        return;
      }
      setDraft((prev) => ({
        ...prev,
        logoFileName: check.fileName,
        logoContentType: check.image.contentType,
        logoDataUrl: buildLogoDataUrl(check.image.contentType, check.image.base64),
        pendingLogoBase64: check.image.base64,
        clearLogo: false,
      }));
    } catch {
      setErrors((prev) => ({ ...prev, logo: 'Could not read the selected logo image.' }));
    }
  }

  function handleRemoveLogo() {
    setDraft((prev) => ({
      ...prev,
      logoFileName: '',
      logoContentType: '',
      logoDataUrl: null,
      pendingLogoBase64: undefined,
      clearLogo: true,
    }));
  }

  function handleResetDefaults() {
    const defaults = defaultDocumentTemplate(template.documentType, company.id);
    setDraft({
      ...toDraft(defaults),
      clearLogo: Boolean(template.logoDataUrl || draft.logoDataUrl),
    });
    setErrors({});
  }

  async function handleSave() {
    const payload = {
      title: draft.title,
      headerNote: draft.headerNote,
      fields: draft.fields,
      termsAndConditions: draft.termsAndConditions,
      footerNote: draft.footerNote,
      ...(draft.clearLogo ? { clearLogo: true } : {}),
      ...(!draft.clearLogo && draft.pendingLogoBase64
        ? {
            logoFileName: draft.logoFileName,
            logoContentType: draft.logoContentType,
            logoBase64: draft.pendingLogoBase64,
          }
        : {}),
    };
    const problems = validateDocumentTemplateInput(template.documentType, payload);
    setErrors(problems);
    setNotice(null);
    if (Object.keys(problems).length > 0) return;

    setSaving(true);
    try {
      const saved = await saveDocumentTemplate(company.id, template.documentType, payload);
      setDraft(toDraft(saved));
      await onSaved(saved);
      setNotice(`${DOCUMENT_TEMPLATE_TYPE_LABELS[template.documentType]} template saved.`);
    } catch (err) {
      setErrors(
        err instanceof ApiError
          ? { ...err.fieldErrors, form: err.message }
          : { form: UNREACHABLE },
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDownloadSamplePdf() {
    setDownloadingPreview(true);
    setErrors((prev) => {
      const next = { ...prev };
      delete next.form;
      return next;
    });
    try {
      const { blob, filename } = await exportTemplatePreviewPdf(
        company.id,
        template.documentType,
      );
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        form: err instanceof ApiError ? err.message : UNREACHABLE,
      }));
    } finally {
      setDownloadingPreview(false);
    }
  }

  return (
    <Stack spacing={3}>
      <Grid container spacing={3} sx={{ alignItems: 'flex-start' }}>
        <Grid size={{ xs: 12, lg: 7 }}>
          <Paper
            variant="outlined"
            component="section"
            aria-labelledby={editorTitleId}
            sx={{ p: 3 }}
          >
            <Stack spacing={2.5}>
              <Stack
                direction="row"
                spacing={1.5}
                sx={{ justifyContent: 'space-between', alignItems: 'center' }}
              >
                <Typography id={editorTitleId} variant="h6" component="h2">
                  {DOCUMENT_TEMPLATE_TYPE_LABELS[template.documentType]} layout
                </Typography>
                <Chip
                  size="small"
                  color={template.configured ? 'primary' : 'default'}
                  variant={template.configured ? 'filled' : 'outlined'}
                  label={template.configured ? 'Customized' : 'Using default'}
                />
              </Stack>

              {errors.form && <Alert severity="error">{errors.form}</Alert>}

              <TextField
                label="Document title"
                value={draft.title}
                required
                disabled={!canEdit}
                onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
                error={Boolean(errors.title)}
                helperText={errors.title}
                fullWidth
              />

              <TextField
                label="Header note"
                value={draft.headerNote}
                multiline
                minRows={2}
                disabled={!canEdit}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, headerNote: event.target.value }))
                }
                error={Boolean(errors.headerNote)}
                helperText={
                  errors.headerNote ?? 'Optional banner note printed above the line items table.'
                }
                fullWidth
              />

              <Box>
                <Typography variant="subtitle2" gutterBottom>
                  Company logo
                </Typography>
                <Stack spacing={1.5}>
                  {draft.logoDataUrl && (
                    <Paper
                      variant="outlined"
                      sx={{
                        p: 1.5,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 2,
                        alignSelf: 'flex-start',
                      }}
                    >
                      <Box
                        component="img"
                        src={draft.logoDataUrl}
                        alt={draft.logoFileName || 'Company logo'}
                        sx={{ maxHeight: 56, maxWidth: 180, objectFit: 'contain' }}
                      />
                      <Typography variant="body2" color="text.secondary">
                        {draft.logoFileName}
                      </Typography>
                    </Paper>
                  )}
                  <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
                    <Button
                      component="label"
                      variant="outlined"
                      startIcon={<UploadFileIcon />}
                      disabled={!canEdit}
                    >
                      Upload logo
                      <input
                        hidden
                        type="file"
                        aria-label="Logo file"
                        accept={LOGO_ACCEPT}
                        disabled={!canEdit}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.target.value = '';
                          if (file) void handleLogoSelected(file);
                        }}
                      />
                    </Button>
                    {draft.logoDataUrl && canEdit && (
                      <Button
                        variant="text"
                        color="error"
                        startIcon={<DeleteOutlineIcon />}
                        onClick={handleRemoveLogo}
                      >
                        Remove logo
                      </Button>
                    )}
                  </Stack>
                  {errors.logo ? (
                    <Alert severity="error">{errors.logo}</Alert>
                  ) : (
                    <Typography variant="caption" color="text.secondary">
                      PNG, JPEG, or WebP image up to 512 KB. Embedded directly into printed PDFs.
                    </Typography>
                  )}
                </Stack>
              </Box>

              <Box>
                <Typography variant="subtitle2" gutterBottom>
                  Visible fields
                </Typography>
                <FormGroup>
                  <Grid container spacing={1}>
                    {DOCUMENT_TEMPLATE_FIELD_OPTIONS.map((option) => (
                      <Grid key={option.key} size={{ xs: 12, sm: 6 }}>
                        <FormControlLabel
                          control={
                            <Switch
                              checked={draft.fields[option.key]}
                              disabled={!canEdit}
                              onChange={(_, checked) =>
                                setDraft((prev) => ({
                                  ...prev,
                                  fields: { ...prev.fields, [option.key]: checked },
                                }))
                              }
                            />
                          }
                          label={option.label}
                        />
                      </Grid>
                    ))}
                  </Grid>
                </FormGroup>
              </Box>

              <TextField
                label="Terms & conditions"
                value={draft.termsAndConditions}
                multiline
                minRows={3}
                disabled={!canEdit}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, termsAndConditions: event.target.value }))
                }
                error={Boolean(errors.termsAndConditions)}
                helperText={errors.termsAndConditions}
                fullWidth
              />

              <TextField
                label="Footer note"
                value={draft.footerNote}
                disabled={!canEdit}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, footerNote: event.target.value }))
                }
                error={Boolean(errors.footerNote)}
                helperText={errors.footerNote}
                fullWidth
              />

              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1.5}
                sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
              >
                <Button
                  variant="outlined"
                  startIcon={
                    downloadingPreview ? (
                      <CircularProgress size={16} color="inherit" />
                    ) : (
                      <PictureAsPdfIcon />
                    )
                  }
                  disabled={downloadingPreview}
                  onClick={() => void handleDownloadSamplePdf()}
                >
                  Download sample PDF
                </Button>
                {canEdit && (
                  <Stack direction="row" spacing={1.5}>
                    <Button
                      variant="outlined"
                      startIcon={<RestartAltIcon />}
                      disabled={saving}
                      onClick={handleResetDefaults}
                    >
                      Reset to defaults
                    </Button>
                    <Button
                      variant="contained"
                      startIcon={
                        saving ? <CircularProgress size={16} color="inherit" /> : <SaveIcon />
                      }
                      disabled={saving}
                      onClick={() => void handleSave()}
                    >
                      Save template
                    </Button>
                  </Stack>
                )}
              </Stack>
            </Stack>
          </Paper>
        </Grid>

        <Grid size={{ xs: 12, lg: 5 }}>
          <TemplatePreviewCard
            titleId={previewTitleId}
            company={company}
            documentType={template.documentType}
            draft={draft}
            bankSummary={bankSummary}
          />
        </Grid>
      </Grid>

      <RecordHistory entries={history} />

      <Snackbar
        open={notice !== null}
        autoHideDuration={4000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Stack>
  );
}

function TemplatePreviewCard({
  titleId,
  company,
  documentType,
  draft,
  bankSummary,
}: {
  titleId: string;
  company: CompanySummary;
  documentType: DocumentTemplateType;
  draft: TemplateDraft;
  bankSummary: readonly string[];
}) {
  const sampleDocNo: Record<DocumentTemplateType, string> = {
    invoice: 'INV-00001',
    quotation: 'QTN-00001',
    purchase_order: 'PO-00001',
    voucher: 'JV/26-27/0001',
    expense_claim: 'CLM-00001',
  };
  const showParty = documentType !== 'voucher';
  const partyRole =
    documentType === 'purchase_order'
      ? 'Vendor'
      : documentType === 'expense_claim'
        ? 'Employee'
        : 'Bill To';
  const partyName =
    documentType === 'purchase_order'
      ? 'Apex Concrete Suppliers'
      : documentType === 'expense_claim'
        ? 'EMP-014 · Rajesh Kulkarni'
        : 'Metro Infrastructure Authority';

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby={titleId}
      aria-label="Live layout preview"
      sx={{ p: 3 }}
    >
      <Stack spacing={2}>
        <Typography id={titleId} variant="h6" component="h2">
          Live layout preview
        </Typography>

        <Paper variant="outlined" sx={{ p: 2.5, bgcolor: 'background.default' }}>
          <Stack spacing={2}>
            <Stack
              direction="row"
              spacing={2}
              sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
            >
              <Box>
                {draft.logoDataUrl && (
                  <Box
                    component="img"
                    src={draft.logoDataUrl}
                    alt={draft.logoFileName || 'Preview logo'}
                    sx={{
                      maxHeight: 48,
                      maxWidth: 140,
                      objectFit: 'contain',
                      mb: 1,
                      display: 'block',
                    }}
                  />
                )}
                <Typography variant="subtitle1" fontWeight={700}>
                  {company.legalName}
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block">
                  Code: {company.code}
                </Typography>
                {draft.fields.showGstin && (
                  <Typography variant="caption" color="text.secondary" display="block">
                    GSTIN: 27AAACS1234F1Z5
                  </Typography>
                )}
                {draft.fields.showPan && (
                  <Typography variant="caption" color="text.secondary" display="block">
                    PAN: AAACS1234F
                  </Typography>
                )}
              </Box>
              <Box sx={{ textAlign: 'right' }}>
                <Typography variant="subtitle1" color="primary.main" fontWeight={700}>
                  {draft.title.trim() || DOCUMENT_TEMPLATE_TYPE_LABELS[documentType]}
                </Typography>
                <Typography variant="body2" color="secondary.main" fontWeight={600}>
                  {sampleDocNo[documentType]}
                </Typography>
                <Typography variant="caption" color="text.secondary" display="block">
                  Date: 15 Oct 2026
                </Typography>
                {draft.fields.showDueDate &&
                  documentType !== 'voucher' &&
                  documentType !== 'expense_claim' && (
                    <Typography variant="caption" color="text.secondary" display="block">
                      Due date: 14 Nov 2026
                    </Typography>
                  )}
                {draft.fields.showReference && (
                  <Typography variant="caption" color="text.secondary" display="block">
                    Ref: JV/26-27/0001
                  </Typography>
                )}
              </Box>
            </Stack>

            <Divider />

            <Stack spacing={0.5}>
              {showParty && (
                <>
                  <Typography variant="caption" color="text.secondary">
                    {partyRole}: <strong>{partyName}</strong>
                  </Typography>
                  {draft.fields.showGstin && documentType !== 'expense_claim' && (
                    <Typography variant="caption" color="text.secondary">
                      Party GSTIN: 27AAACM9876E1Z2
                    </Typography>
                  )}
                  {draft.fields.showPan && documentType !== 'expense_claim' && (
                    <Typography variant="caption" color="text.secondary">
                      Party PAN: AAACM9876E
                    </Typography>
                  )}
                </>
              )}
              {draft.fields.showProject && (
                <Typography variant="caption" color="text.secondary">
                  Project: PRJ-01 · Elevated Metro Corridor
                </Typography>
              )}
              {draft.fields.showSite && (
                <Typography variant="caption" color="text.secondary">
                  Site: Sector 4 Pier Yard
                </Typography>
              )}
              {draft.fields.showPlaceOfSupply &&
                documentType !== 'voucher' &&
                documentType !== 'expense_claim' && (
                  <Typography variant="caption" color="text.secondary">
                    Place of supply: Maharashtra (27) · Intra-state
                  </Typography>
                )}
            </Stack>

            {draft.headerNote.trim() && (
              <Typography variant="body2" color="text.secondary">
                {draft.headerNote}
              </Typography>
            )}

            <TableContainer component={Paper} variant="outlined">
              <Table size="small" aria-label="Template sample lines">
                <TableHead>
                  <TableRow>
                    <TableCell>#</TableCell>
                    <TableCell>Item</TableCell>
                    <TableCell align="right">Amount</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  <TableRow>
                    <TableCell>1</TableCell>
                    <TableCell>RCC M40 Structural Pour</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                      {formatPaise(10_000_000)}
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell colSpan={2} align="right" sx={{ fontWeight: 700 }}>
                      Total
                    </TableCell>
                    <TableCell
                      align="right"
                      sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                    >
                      {formatPaise(10_000_000)}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </TableContainer>

            {draft.fields.showBankDetails && (
              <Box>
                <Typography variant="caption" color="text.secondary" display="block">
                  Bank details
                </Typography>
                {bankSummary.map((line) => (
                  <Typography key={line} variant="caption" display="block">
                    {line}
                  </Typography>
                ))}
              </Box>
            )}

            {draft.fields.showNarration && (
              <Box>
                <Typography variant="caption" color="text.secondary" display="block">
                  Narration
                </Typography>
                <Typography variant="caption">
                  Sample narration for layout verification.
                </Typography>
              </Box>
            )}

            {draft.termsAndConditions.trim() && (
              <Box>
                <Typography variant="caption" color="text.secondary" display="block">
                  Terms and conditions
                </Typography>
                <Typography variant="caption" sx={{ whiteSpace: 'pre-line' }}>
                  {draft.termsAndConditions}
                </Typography>
              </Box>
            )}

            {draft.footerNote.trim() && (
              <>
                <Divider />
                <Typography variant="caption" color="text.secondary">
                  {draft.footerNote}
                </Typography>
              </>
            )}
          </Stack>
        </Paper>
      </Stack>
    </Paper>
  );
}
