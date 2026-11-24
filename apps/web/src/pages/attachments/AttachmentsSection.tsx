import { useId, useRef, useState, type FormEvent } from 'react';
import { useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import DownloadIcon from '@mui/icons-material/Download';
import {
  DOCUMENT_CATEGORIES,
  documentCategoryLabel,
  DOCUMENT_EXTENSIONS,
  formatFileSize,
  validateDocumentUpload,
  type DocumentCategory,
  type DocumentContent,
  type DocumentUpload,
  type StoredDocument,
} from '@ledgerworks/domain';
import { ApiError } from '../../api';

const UNREACHABLE = 'Could not reach the LedgerWorks server. Check your connection and try again.';

const uploadedAt = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsDataURL(file);
  });
}

function saveFile(fileName: string, contentType: string, dataBase64: string) {
  const bytes = Uint8Array.from(atob(dataBase64), (char) => char.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: contentType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export interface AttachmentsSectionProps {
  title: string;
  description: string;
  tableLabel: string;
  documents: StoredDocument[];
  canUpload: boolean;
  upload: (upload: DocumentUpload) => Promise<unknown>;
  fetchContent: (id: string) => Promise<DocumentContent>;
  defaultCategory?: DocumentCategory;
}

/** Files kept against a record, with upload and download. */
export function AttachmentsSection({
  title,
  description,
  tableLabel,
  documents,
  canUpload,
  upload,
  fetchContent,
  defaultCategory,
}: AttachmentsSectionProps) {
  const revalidator = useRevalidator();
  const titleId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<DocumentCategory | ''>(defaultCategory ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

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

  return (
    <Paper variant="outlined" component="section" aria-labelledby={titleId}>
      <Box sx={{ p: 3, pb: 2 }}>
        <Typography id={titleId} variant="h6" component="h2">
          {title}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {description}
        </Typography>
      </Box>
      <Stack spacing={2} sx={{ px: 3, pb: 3 }}>
        {errors.form && <Alert severity="error">{errors.form}</Alert>}
        {notice && <Alert severity="success">{notice}</Alert>}
        {canUpload && (
          <Stack
            component="form"
            onSubmit={handleUpload}
            noValidate
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ alignItems: { sm: 'flex-start' } }}
          >
            <TextField
              select
              size="small"
              label="Document type"
              value={category}
              onChange={(event) => {
                setCategory(event.target.value as DocumentCategory);
                setErrors((current) => ({ ...current, category: '' }));
              }}
              error={Boolean(errors.category)}
              helperText={errors.category}
              sx={{ minWidth: 200 }}
            >
              {DOCUMENT_CATEGORIES.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
            <Box>
              <Button component="label" variant="outlined" startIcon={<AttachFileIcon />}>
                {file ? file.name : 'Choose file'}
                <input
                  ref={input}
                  hidden
                  type="file"
                  aria-label="Document file"
                  accept={DOCUMENT_EXTENSIONS.map((extension) => `.${extension}`).join(',')}
                  onChange={(event) => {
                    setFile(event.target.files?.[0] ?? null);
                    setErrors((current) => ({ ...current, file: '' }));
                  }}
                />
              </Button>
              {errors.file && (
                <Typography variant="caption" color="error" component="p" sx={{ mt: 0.5 }}>
                  {errors.file}
                </Typography>
              )}
            </Box>
            <Button type="submit" variant="contained" disabled={uploading}>
              Upload document
            </Button>
          </Stack>
        )}
      </Stack>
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
              <TableCell>{stored.fileName}</TableCell>
              <TableCell>{documentCategoryLabel(stored.category)}</TableCell>
              <TableCell align="right">{formatFileSize(stored.sizeBytes)}</TableCell>
              <TableCell>
                {stored.uploadedBy}, {uploadedAt.format(new Date(stored.uploadedAt))}
              </TableCell>
              <TableCell align="right">
                <IconButton
                  aria-label={`Download ${stored.fileName}`}
                  onClick={() => void download(stored)}
                >
                  <DownloadIcon fontSize="small" />
                </IconButton>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Paper>
  );
}
