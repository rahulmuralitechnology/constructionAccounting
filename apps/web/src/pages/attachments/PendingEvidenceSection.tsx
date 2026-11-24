import { useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import VisibilityIcon from '@mui/icons-material/Visibility';
import {
  DOCUMENT_EXTENSIONS,
  formatFileSize,
  isPreviewableDocument,
  RECEIPT_ACCEPT,
  resolveDocumentMimeType,
  validateDocumentUpload,
} from '@ledgerworks/domain';
import { CameraCaptureDialog } from './CameraCaptureDialog';
import { DocumentPreviewDialog, type PreviewDocument } from './DocumentPreviewDialog';
import { readBase64 } from './file-utils';

export interface PendingEvidenceSectionProps {
  title?: string;
  description?: string;
  files: File[];
  onChange: (next: File[]) => void;
  disabled?: boolean;
  error?: string;
}

/** Pending evidence file picker with preview & camera capture for payment/receipt forms. */
export function PendingEvidenceSection({
  title = 'Evidence / attachment',
  description = 'Attach cheque scan, deposit slip, or bank advice now, or upload later on the saved record.',
  files,
  onChange,
  disabled = false,
  error,
}: PendingEvidenceSectionProps) {
  const [localError, setLocalError] = useState<string | null>(null);
  const [capturingPhoto, setCapturingPhoto] = useState(false);
  const [preview, setPreview] = useState<PreviewDocument | null>(null);

  function addFile(selected: File) {
    const problems = validateDocumentUpload({
      category: 'receipt',
      fileName: selected.name,
      sizeBytes: selected.size,
    });
    if (problems.file) {
      setLocalError(problems.file);
      return;
    }
    setLocalError(null);
    onChange([...files, selected]);
  }

  async function viewPending(file: File) {
    const dataBase64 = await readBase64(file);
    const mimeType =
      resolveDocumentMimeType({ contentType: file.type, fileName: file.name }) ?? file.type;
    setPreview({
      fileName: file.name,
      contentType: mimeType,
      dataBase64,
      sizeBytes: file.size,
    });
  }

  const displayError = error ?? localError;

  return (
    <Paper variant="outlined" component="section" aria-label={title} sx={{ p: 3 }}>
      <Stack spacing={2}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
        >
          <Box>
            <Typography variant="h6" component="h2">
              {title}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {description}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }}>
            <Button
              component="label"
              variant="outlined"
              startIcon={<AttachFileIcon />}
              disabled={disabled}
            >
              Attach evidence
              <input
                hidden
                type="file"
                aria-label="Evidence file"
                disabled={disabled}
                accept={`${RECEIPT_ACCEPT},${DOCUMENT_EXTENSIONS.map((ext) => `.${ext}`).join(',')}`}
                onChange={(event) => {
                  const selected = event.target.files?.[0];
                  event.target.value = '';
                  if (selected) addFile(selected);
                }}
              />
            </Button>
            <Button
              type="button"
              variant="outlined"
              startIcon={<PhotoCameraIcon />}
              disabled={disabled}
              onClick={() => setCapturingPhoto(true)}
            >
              Capture photo
            </Button>
          </Stack>
        </Stack>

        {displayError && <Alert severity="error">{displayError}</Alert>}

        {files.length > 0 && (
          <Stack spacing={1}>
            {files.map((file, idx) => (
              <Stack
                key={`${file.name}-${idx}`}
                direction="row"
                spacing={1}
                sx={{ alignItems: 'center', flexWrap: 'wrap' }}
              >
                <Chip size="small" color="success" variant="outlined" label="Ready to attach" />
                <Typography variant="body2">{file.name}</Typography>
                <Typography variant="caption" color="text.secondary">
                  ({formatFileSize(file.size)})
                </Typography>
                {isPreviewableDocument({ fileName: file.name, contentType: file.type }) && (
                  <IconButton
                    size="small"
                    aria-label={`View ${file.name}`}
                    onClick={() => void viewPending(file)}
                  >
                    <VisibilityIcon fontSize="small" />
                  </IconButton>
                )}
                <IconButton
                  size="small"
                  aria-label={`Remove ${file.name}`}
                  disabled={disabled}
                  onClick={() => onChange(files.filter((_, i) => i !== idx))}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </Stack>
            ))}
          </Stack>
        )}
      </Stack>

      <CameraCaptureDialog
        open={capturingPhoto}
        onClose={() => setCapturingPhoto(false)}
        onCapture={(capturedFile) => addFile(capturedFile)}
      />

      <DocumentPreviewDialog target={preview} onClose={() => setPreview(null)} />
    </Paper>
  );
}
