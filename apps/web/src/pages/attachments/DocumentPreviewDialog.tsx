import { useEffect, useId, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import DownloadIcon from '@mui/icons-material/Download';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import {
  formatFileSize,
  inspectPdfBytes,
  resolveDocumentMimeType,
  type PdfInspection,
} from '@ledgerworks/domain';
import { base64ToBytes, saveFile } from './file-utils';

export interface PreviewDocument {
  fileName: string;
  contentType: string;
  dataBase64: string;
  sizeBytes?: number;
}

export interface DocumentPreviewDialogProps {
  target: PreviewDocument | null;
  onClose: () => void;
}

const MAX_INLINE_PDF_DATA_URL_BYTES = 1_500_000;

interface PdfDetails {
  bytes: Uint8Array<ArrayBuffer>;
  sizeBytes: number;
  inspection: PdfInspection;
}

function PdfPreviewSurface({
  target,
  pdfDetails,
}: {
  target: PreviewDocument;
  pdfDetails: PdfDetails;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  const useInlineDataUrl =
    typeof window !== 'undefined' &&
    window.location.protocol === 'file:' &&
    pdfDetails.bytes.byteLength <= MAX_INLINE_PDF_DATA_URL_BYTES;

  useEffect(() => {
    if (useInlineDataUrl) return;
    const createdUrl = URL.createObjectURL(
      new Blob([pdfDetails.bytes], { type: 'application/pdf' }),
    );
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setBlobUrl(createdUrl);
      }
    });
    return () => {
      cancelled = true;
      URL.revokeObjectURL(createdUrl);
    };
  }, [pdfDetails, useInlineDataUrl]);

  const pdfViewerSupported =
    typeof navigator === 'undefined' || navigator.pdfViewerEnabled !== false;

  const pdfSrc = useInlineDataUrl ? `data:application/pdf;base64,${target.dataBase64}` : blobUrl;

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <PictureAsPdfIcon color="error" fontSize="small" />
        <Chip size="small" variant="outlined" label="PDF document" />
        {pdfDetails.inspection.pageCount !== null && (
          <Chip
            size="small"
            variant="outlined"
            label={`${pdfDetails.inspection.pageCount} ${
              pdfDetails.inspection.pageCount === 1 ? 'page' : 'pages'
            }`}
          />
        )}
        <Typography variant="body2" color="text.secondary">
          {formatFileSize(pdfDetails.sizeBytes)}
        </Typography>
      </Stack>
      <Box
        role="region"
        aria-label="PDF preview"
        sx={{
          bgcolor: 'background.default',
          borderRadius: 1,
          overflow: 'hidden',
          border: 1,
          borderColor: 'divider',
        }}
      >
        {pdfViewerSupported && pdfSrc ? (
          <Box
            component="embed"
            type="application/pdf"
            title={target.fileName}
            aria-label={`PDF viewer for ${target.fileName}`}
            src={pdfSrc}
            sx={{
              display: 'block',
              width: '100%',
              height: '65vh',
              border: 0,
            }}
          />
        ) : (
          <Stack
            spacing={1}
            sx={{
              p: 4,
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 240,
            }}
          >
            <PictureAsPdfIcon color="error" sx={{ fontSize: 40 }} />
            <Typography variant="subtitle1">{target.fileName}</Typography>
            <Typography variant="body2" color="text.secondary">
              PDF receipt ready ({formatFileSize(pdfDetails.sizeBytes)}). Use Download to open a
              copy.
            </Typography>
          </Stack>
        )}
      </Box>
    </Stack>
  );
}

/** Modal preview for image receipts (PNG, JPEG, WebP) and PDF documents across Web and Desktop. */
export function DocumentPreviewDialog({ target, onClose }: DocumentPreviewDialogProps) {
  const titleId = useId();

  const resolvedMime = target
    ? resolveDocumentMimeType({ contentType: target.contentType, fileName: target.fileName })
    : null;
  const isPdf = resolvedMime === 'application/pdf';

  const pdfDetails = useMemo<PdfDetails | null>(() => {
    if (!target || !isPdf) return null;
    const bytes = base64ToBytes(target.dataBase64);
    const inspection = inspectPdfBytes(bytes);
    return {
      bytes,
      sizeBytes: target.sizeBytes ?? bytes.byteLength,
      inspection,
    };
  }, [target, isPdf]);

  return (
    <Dialog
      open={Boolean(target)}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      aria-labelledby={titleId}
    >
      {target && (
        <>
          <DialogTitle id={titleId}>{target.fileName}</DialogTitle>
          <DialogContent dividers>
            {isPdf && pdfDetails ? (
              <PdfPreviewSurface
                key={`${target.fileName}-${target.dataBase64.length}`}
                target={target}
                pdfDetails={pdfDetails}
              />
            ) : (
              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  bgcolor: 'background.default',
                  p: 2,
                  borderRadius: 1,
                }}
              >
                <Box
                  component="img"
                  src={`data:${resolvedMime ?? target.contentType};base64,${target.dataBase64}`}
                  alt={target.fileName}
                  sx={{
                    display: 'block',
                    maxWidth: '100%',
                    maxHeight: '70vh',
                    objectFit: 'contain',
                  }}
                />
              </Box>
            )}
          </DialogContent>
          <DialogActions>
            <Button
              startIcon={<DownloadIcon />}
              onClick={() =>
                saveFile(target.fileName, resolvedMime ?? target.contentType, target.dataBase64)
              }
            >
              Download
            </Button>
            <Button variant="contained" onClick={onClose}>
              Close
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}
