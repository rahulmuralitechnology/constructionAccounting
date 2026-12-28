import { useId, useRef, useState, type FormEvent } from 'react';
import { useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DownloadIcon from '@mui/icons-material/Download';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import VisibilityIcon from '@mui/icons-material/Visibility';
import {
  DOCUMENT_CATEGORIES,
  documentCategoryLabel,
  DOCUMENT_EXTENSIONS,
  formatFileSize,
  isPreviewableDocument,
  resolveDocumentMimeType,
  validateDocumentUpload,
  type DocumentCategory,
  type DocumentContent,
  type DocumentUpload,
  type StoredDocument,
} from '@ledgerworks/domain';
import { ApiError } from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { CameraCaptureDialog } from './CameraCaptureDialog';
import { DocumentPreviewDialog, type PreviewDocument } from './DocumentPreviewDialog';
import { readBase64, saveFile } from './file-utils';

const UNREACHABLE =
  'Could not reach the SAAMS Accountings server. Check your connection and try again.';

const uploadedAt = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export interface AttachmentsSectionProps {
  title: string;
  description: string;
  tableLabel: string;
  documents: StoredDocument[];
  canUpload: boolean;
  upload: (upload: DocumentUpload) => Promise<unknown>;
  fetchContent: (id: string) => Promise<DocumentContent>;
  canDelete?: boolean;
  onDelete?: (id: string) => Promise<unknown>;
  defaultCategory?: DocumentCategory;
  enablePhotoCapture?: boolean;
}

/** Files kept against a record, with upload, photo capture, preview and download. */
export function AttachmentsSection({
  title,
  description,
  tableLabel,
  documents,
  canUpload,
  upload,
  fetchContent,
  canDelete = false,
  onDelete,
  defaultCategory,
  enablePhotoCapture = false,
}: AttachmentsSectionProps) {
  const revalidator = useRevalidator();
  const { isOfflineReadOnly } = useOfflineRestrictions();
  const titleId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<DocumentCategory | ''>(defaultCategory ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [capturingPhoto, setCapturingPhoto] = useState(false);
  const [preview, setPreview] = useState<PreviewDocument | null>(null);

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problems = validateDocumentUpload({
      category,
      fileName: file?.name ?? '',
      sizeBytes: file?.size ?? 0,
    });
    setErrors(problems);
    setNotice(null);
    if (!file || Object.keys(problems).length > 0) return;
    setUploading(true);
    try {
      await upload({
        category: category as DocumentCategory,
        fileName: file.name,
        contentType: file.type,
        dataBase64: await readBase64(file),
      });
      setNotice(`${file.name} uploaded.`);
      setCategory(defaultCategory ?? '');
      setFile(null);
      if (input.current) input.current.value = '';
      await revalidator.revalidate();
    } catch (error) {
      setErrors(
        error instanceof ApiError
          ? { ...error.fieldErrors, form: error.message }
          : { form: UNREACHABLE },
      );
    } finally {
      setUploading(false);
    }
  }

  async function download(stored: StoredDocument) {
    setErrors({});
    try {
      const content = await fetchContent(stored.id);
      saveFile(content.fileName, content.contentType, content.dataBase64);
    } catch (error) {
      setErrors({ form: error instanceof ApiError ? error.message : UNREACHABLE });
    }
  }

  async function viewDocument(stored: StoredDocument) {
    setErrors({});
    try {
      const content = await fetchContent(stored.id);
      const mimeType =
        resolveDocumentMimeType({ contentType: content.contentType, fileName: content.fileName }) ??
        content.contentType;
      setPreview({
        fileName: stored.fileName,
        contentType: mimeType,
        dataBase64: content.dataBase64,
        sizeBytes: stored.sizeBytes,
      });
    } catch (error) {
      setErrors({ form: error instanceof ApiError ? error.message : UNREACHABLE });
    }
  }

  async function removeDocument(stored: StoredDocument) {
    if (!onDelete) return;
    setErrors({});
    setNotice(null);
    setUploading(true);
    try {
      await onDelete(stored.id);
      setNotice(`${stored.fileName} removed.`);
      await revalidator.revalidate();
    } catch (error) {
      setErrors({ form: error instanceof ApiError ? error.message : UNREACHABLE });
    } finally {
      setUploading(false);
    }
  }

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby={titleId}
      sx={{ overflow: 'hidden' }}
    >
      <Box sx={{ p: { xs: 2, sm: 3 }, pb: 2 }}>
        <Typography id={titleId} variant="h6" component="h2">
          {title}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {description}
        </Typography>
      </Box>
      <Stack spacing={2} sx={{ px: { xs: 2, sm: 3 }, pb: 3 }}>
        {errors.form && <Alert severity="error">{errors.form}</Alert>}
        {notice && <Alert severity="success">{notice}</Alert>}
        {canUpload && (
          <Stack
            component="form"
            onSubmit={handleUpload}
            noValidate
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            useFlexGap
            sx={{ alignItems: { sm: 'flex-start' }, flexWrap: 'wrap' }}
          >
            <TextField
              select
              size="small"
              label="Document type"
              value={category}
              disabled={uploading || isOfflineReadOnly}
              onChange={(event) => {
                setCategory(event.target.value as DocumentCategory);
                setErrors((current) => ({ ...current, category: '' }));
              }}
              error={Boolean(errors.category)}
              helperText={errors.category}
              sx={{ minWidth: { sm: 200 } }}
            >
              {DOCUMENT_CATEGORIES.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
            <Box sx={{ minWidth: 0 }}>
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
                <Button
                  component="label"
                  variant="outlined"
                  startIcon={<AttachFileIcon />}
                  disabled={uploading || isOfflineReadOnly}
                  sx={{ maxWidth: '100%' }}
                >
                  {file ? file.name : 'Choose file'}
                  <input
                    ref={input}
                    hidden
                    type="file"
                    aria-label="Document file"
                    disabled={uploading || isOfflineReadOnly}
                    accept={DOCUMENT_EXTENSIONS.map((extension) => `.${extension}`).join(',')}
                    onChange={(event) => {
                      setFile(event.target.files?.[0] ?? null);
                      setErrors((current) => ({ ...current, file: '' }));
                    }}
                  />
                </Button>
                {enablePhotoCapture && (
                  <Button
                    type="button"
                    variant="outlined"
                    startIcon={<PhotoCameraIcon />}
                    disabled={uploading || isOfflineReadOnly}
                    onClick={() => setCapturingPhoto(true)}
                  >
                    Capture photo
                  </Button>
                )}
              </Stack>
              {errors.file && (
                <Typography variant="caption" color="error" component="p" sx={{ mt: 0.5 }}>
                  {errors.file}
                </Typography>
              )}
            </Box>
            <Button type="submit" variant="contained" disabled={uploading || isOfflineReadOnly}>
              Upload document
            </Button>
          </Stack>
        )}
      </Stack>
      <TableContainer>
        <Table aria-label={tableLabel}>
          <TableHead>
            <TableRow>
              <TableCell>File</TableCell>
              <TableCell>Type</TableCell>
              <TableCell align="right">Size</TableCell>
              <TableCell>Uploaded</TableCell>
              <TableCell aria-label="Actions" />
            </TableRow>
          </TableHead>
          <TableBody>
            {documents.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} sx={{ color: 'text.secondary' }}>
                  No documents yet.
                </TableCell>
              </TableRow>
            )}
            {documents.map((stored) => (
              <TableRow key={stored.id}>
                <TableCell>
                  <Stack
                    direction="row"
                    spacing={1}
                    useFlexGap
                    sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                  >
                    <Typography variant="body2" component="span">
                      {stored.fileName}
                    </Typography>
                    {(stored.uploadState === 'queued' || stored.uploadState === 'uploading') && (
                      <Chip size="small" color="info" variant="outlined" label="Queued to upload" />
                    )}
                    {stored.uploadState === 'failed' && (
                      <Chip
                        size="small"
                        color="warning"
                        variant="outlined"
                        label="Retrying upload"
                      />
                    )}
                  </Stack>
                </TableCell>
                <TableCell>{documentCategoryLabel(stored.category)}</TableCell>
                <TableCell align="right">{formatFileSize(stored.sizeBytes)}</TableCell>
                <TableCell>
                  {stored.uploadedBy}, {uploadedAt.format(new Date(stored.uploadedAt))}
                </TableCell>
                <TableCell align="right">
                  <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end' }}>
                    {isPreviewableDocument(stored) && (
                      <IconButton
                        aria-label={`View ${stored.fileName}`}
                        onClick={() => void viewDocument(stored)}
                      >
                        <VisibilityIcon fontSize="small" />
                      </IconButton>
                    )}
                    <IconButton
                      aria-label={`Download ${stored.fileName}`}
                      onClick={() => void download(stored)}
                    >
                      <DownloadIcon fontSize="small" />
                    </IconButton>
                    {canDelete && onDelete && (
                      <IconButton
                        aria-label={`Delete ${stored.fileName}`}
                        disabled={uploading || isOfflineReadOnly}
                        onClick={() => void removeDocument(stored)}
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    )}
                  </Stack>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <DocumentPreviewDialog target={preview} onClose={() => setPreview(null)} />

      <CameraCaptureDialog
        open={capturingPhoto}
        onClose={() => setCapturingPhoto(false)}
        onCapture={(capturedFile) => {
          setFile(capturedFile);
          if (!category) {
            setCategory(defaultCategory ?? 'receipt');
          }
          setErrors((current) => ({ ...current, file: '', category: '' }));
        }}
      />
    </Paper>
  );
}
