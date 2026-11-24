import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import CheckIcon from '@mui/icons-material/Check';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import ReplayIcon from '@mui/icons-material/Replay';
import { base64ToBytes } from './file-utils';

export interface CameraCaptureDialogProps {
  open: boolean;
  title?: string;
  onClose: () => void;
  onCapture: (file: File) => void;
}

function stopMediaStream(stream: MediaStream | null) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

function buildPhotoFileName(): string {
  const iso = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `receipt-photo-${iso}.png`;
}

function CameraCaptureBody({
  title,
  titleId,
  onClose,
  onCapture,
}: {
  title: string;
  titleId: string;
  onClose: () => void;
  onCapture: (file: File) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [captured, setCaptured] = useState<{ file: File; dataUrl: string } | null>(null);
  const [sessionKey, setSessionKey] = useState(0);

  const releaseStream = useCallback(() => {
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    if (captured) {
      return;
    }

    let cancelled = false;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        await Promise.resolve();
        if (!cancelled) {
          setCameraError(
            'Live camera preview is not available on this device. Choose a photo file below instead.',
          );
        }
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stopMediaStream(stream);
          return;
        }
        streamRef.current = stream;
        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.srcObject = stream;
          void videoEl.play().catch(() => {});
          if (videoEl.readyState >= 2) {
            setCameraReady(true);
          }
        }
      } catch {
        if (!cancelled) {
          setCameraError(
            'Could not access the camera. Grant camera permission or select a receipt photo from your device.',
          );
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      releaseStream();
    };
  }, [captured, sessionKey, releaseStream]);

  function takeSnapshot() {
    const video = videoRef.current;
    if (!video) return;
    const width = video.videoWidth > 0 ? video.videoWidth : 640;
    const height = video.videoHeight > 0 ? video.videoHeight : 480;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/png');
    const base64 = dataUrl.replace(/^data:[^,]*,/, '');
    const bytes = base64ToBytes(base64);
    const file = new File([bytes], buildPhotoFileName(), { type: 'image/png' });
    releaseStream();
    setCameraReady(false);
    setCaptured({ file, dataUrl });
  }

  function handleRetake() {
    setCaptured(null);
    setCameraError(null);
    setCameraReady(false);
    setSessionKey((k) => k + 1);
  }

  function handleUsePhoto() {
    if (!captured) return;
    const chosen = captured.file;
    releaseStream();
    onCapture(chosen);
    onClose();
  }

  function handleClose() {
    releaseStream();
    onClose();
  }

  return (
    <>
      <DialogTitle id={titleId}>{title}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {captured ? (
            <Box
              sx={{
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                bgcolor: 'background.default',
                p: 1.5,
                borderRadius: 1,
              }}
            >
              <Box
                component="img"
                src={captured.dataUrl}
                alt="Captured receipt photo"
                sx={{
                  display: 'block',
                  maxWidth: '100%',
                  maxHeight: '55vh',
                  objectFit: 'contain',
                  borderRadius: 1,
                }}
              />
            </Box>
          ) : cameraError ? (
            <Stack spacing={2} sx={{ py: 1 }}>
              <Alert severity="info">{cameraError}</Alert>
              <Box>
                <Button component="label" variant="outlined" startIcon={<PhotoCameraIcon />}>
                  Select photo from device
                  <input
                    hidden
                    type="file"
                    aria-label="Camera photo file"
                    accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                    capture="environment"
                    onChange={(event) => {
                      const selected = event.target.files?.[0];
                      event.target.value = '';
                      if (!selected) return;
                      releaseStream();
                      onCapture(selected);
                      onClose();
                    }}
                  />
                </Button>
              </Box>
            </Stack>
          ) : (
            <Stack spacing={1.5}>
              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  bgcolor: 'common.black',
                  borderRadius: 1,
                  overflow: 'hidden',
                  minHeight: 280,
                }}
              >
                <Box
                  component="video"
                  ref={videoRef}
                  aria-label="Camera preview"
                  autoPlay
                  playsInline
                  muted
                  onLoadedData={() => setCameraReady(true)}
                  sx={{
                    display: 'block',
                    width: '100%',
                    maxHeight: '55vh',
                    objectFit: 'contain',
                  }}
                />
              </Box>
              <Typography variant="body2" color="text.secondary">
                Position the receipt clearly in frame and take a photo.
              </Typography>
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose}>Cancel</Button>
        {captured ? (
          <>
            <Button startIcon={<ReplayIcon />} onClick={handleRetake}>
              Retake
            </Button>
            <Button variant="contained" startIcon={<CheckIcon />} onClick={handleUsePhoto}>
              Use photo
            </Button>
          </>
        ) : (
          !cameraError && (
            <Button
              variant="contained"
              startIcon={<PhotoCameraIcon />}
              disabled={!cameraReady}
              onClick={takeSnapshot}
            >
              Take photo
            </Button>
          )
        )}
      </DialogActions>
    </>
  );
}

/** Captures a receipt photo from the device camera, with file-capture fallback when unavailable. */
export function CameraCaptureDialog({
  open,
  title = 'Capture receipt photo',
  onClose,
  onCapture,
}: CameraCaptureDialogProps) {
  const titleId = useId();

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth aria-labelledby={titleId}>
      {open && (
        <CameraCaptureBody
          title={title}
          titleId={titleId}
          onClose={onClose}
          onCapture={onCapture}
        />
      )}
    </Dialog>
  );
}
