import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserCodeReader, BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { Camera, ImagePlus, RefreshCw, SwitchCamera } from 'lucide-react';

interface CameraBarcodeScannerProps {
  active: boolean;
  onDetected: (rawText: string) => void;
  helperNotice?: string;
}

function createScannerReader(): BrowserMultiFormatReader {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.CODE_128,
    BarcodeFormat.QR_CODE,
    BarcodeFormat.CODE_39,
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.ITF,
  ]);
  return new BrowserMultiFormatReader(hints, {
    delayBetweenScanAttempts: 160,
    delayBetweenScanSuccess: 900,
  });
}

export function CameraBarcodeScanner({
  active,
  onDetected,
  helperNotice,
}: CameraBarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [cameraState, setCameraState] = useState<'starting' | 'ready' | 'error'>('starting');
  const [errorMessage, setErrorMessage] = useState('');
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [retrySeed, setRetrySeed] = useState(0);
  const [decodingImage, setDecodingImage] = useState(false);

  const stopCamera = useCallback(() => {
    if (controlsRef.current) {
      try {
        void Promise.resolve(controlsRef.current.stop()).catch(() => {});
      } catch {
        // Ignore cleanup errors when scan loop is already stopped
      }
      controlsRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
    const videoEl = videoRef.current;
    if (videoEl) {
      if (videoEl.srcObject instanceof MediaStream) {
        videoEl.srcObject.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            // Ignore track stop errors
          }
        });
      }
      videoEl.srcObject = null;
    }
  }, []);

  useEffect(() => {
    if (!active) {
      stopCamera();
      return;
    }

    let cancelled = false;
    setCameraState('starting');
    setErrorMessage('');

    const startScanner = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        if (!cancelled) {
          setCameraState('error');
          setErrorMessage(
            'Browser tidak mendukung akses kamera langsung. Gunakan tombol Kamera Foto di bawah untuk memindai barcode.'
          );
        }
        return;
      }

      const videoEl = videoRef.current;
      if (!videoEl) return;

      const reader = createScannerReader();

      try {
        const primaryConstraints: MediaStreamConstraints = selectedDeviceId
          ? {
              audio: false,
              video: {
                deviceId: { exact: selectedDeviceId },
              },
            }
          : {
              audio: false,
              video: {
                facingMode: { ideal: facingMode },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
            };

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia(primaryConstraints);
        } catch {
          // Fallback without resolution/facing constraints for stricter camera drivers
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        videoEl.srcObject = stream;

        // Use decodeFromVideoElement directly so @zxing/browser never invokes
        // mediaStreamSetTorch (which causes "setPhotoOptions failed" on stop).
        const controls = await reader.decodeFromVideoElement(videoEl, (result, _err) => {
          if (cancelled || !result) return;
          const text = result.getText()?.trim();
          if (text) {
            onDetectedRef.current(text);
          }
        });

        if (cancelled) {
          controls.stop();
          stream.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
          videoEl.srcObject = null;
          return;
        }

        controlsRef.current = controls;
        setCameraState('ready');

        try {
          const devices = await BrowserCodeReader.listVideoInputDevices();
          if (!cancelled && devices.length > 0) {
            setCameras(devices);
          }
        } catch {
          // Device enumeration is optional
        }
      } catch (err) {
        if (cancelled) return;
        stopCamera();
        setCameraState('error');
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
          setErrorMessage(
            'Izin kamera ditolak atau diblokir browser. Izinkan akses kamera atau ambil foto barcode lewat tombol di bawah.'
          );
        } else if (msg.toLowerCase().includes('notfound') || msg.toLowerCase().includes('device')) {
          setErrorMessage(
            'Kamera tidak terdeteksi di perangkat ini. Gunakan tombol Kamera Foto / Upload Gambar Barcode di bawah.'
          );
        } else {
          setErrorMessage(
            'Kamera live belum bisa dibuka di perangkat ini. Gunakan tombol Kamera Foto HP atau input kode manual.'
          );
        }
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [active, facingMode, selectedDeviceId, retrySeed, stopCamera]);

  const handleSwitchCamera = () => {
    if (cameras.length > 1) {
      const idx = cameras.findIndex((c) => c.deviceId === selectedDeviceId);
      const next = cameras[(idx + 1) % cameras.length];
      if (next) {
        setSelectedDeviceId(next.deviceId);
        return;
      }
    }
    setSelectedDeviceId('');
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
  };

  const handleImageFileScan = async (file: File | undefined) => {
    if (!file) return;
    setDecodingImage(true);
    setErrorMessage('');
    const objectUrl = URL.createObjectURL(file);
    try {
      const reader = createScannerReader();
      const result = await reader.decodeFromImageUrl(objectUrl);
      const text = result.getText()?.trim();
      if (text) {
        onDetectedRef.current(text);
      } else {
        setErrorMessage('Barcode/QR tidak terbaca dari foto. Pastikan gambar jelas & tidak buram.');
      }
    } catch {
      setErrorMessage(
        'Barcode/QR pada foto belum terbaca. Dekatkan kamera ke barcode layar IoT lalu coba lagi.'
      );
    } finally {
      URL.revokeObjectURL(objectUrl);
      setDecodingImage(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          className="aspect-[4/3] w-full object-cover sm:aspect-video"
        />

        {/* Viewfinder overlay */}
        {cameraState === 'ready' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6">
            <div className="relative h-40 w-full max-w-[280px] rounded-xl border-2 border-teal-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]">
              <span className="absolute -top-0.5 -left-0.5 h-4 w-4 rounded-tl-md border-t-4 border-l-4 border-teal-300" />
              <span className="absolute -top-0.5 -right-0.5 h-4 w-4 rounded-tr-md border-t-4 border-r-4 border-teal-300" />
              <span className="absolute -bottom-0.5 -left-0.5 h-4 w-4 rounded-bl-md border-b-4 border-l-4 border-teal-300" />
              <span className="absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-br-md border-b-4 border-r-4 border-teal-300" />
              <div className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 bg-teal-400/90 shadow-[0_0_8px_rgba(45,212,191,0.9)]" />
            </div>
            <p className="relative z-10 mt-3 rounded-md bg-slate-950/80 px-3 py-1 text-center text-[11px] font-medium text-white">
              Arahkan kamera ke Barcode / QR pada Layar Perangkat Keras IoT
            </p>
          </div>
        )}

        {cameraState === 'starting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 p-5 text-center text-white">
            <Camera className="h-8 w-8 animate-pulse text-teal-400" />
            <p className="mt-2 text-xs font-semibold">Membuka kamera handphone...</p>
            <p className="mt-1 text-[11px] text-slate-400">
              Mohon izinkan akses kamera jika browser meminta konfirmasi.
            </p>
          </div>
        )}

        {cameraState === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/95 p-5 text-center text-white">
            <Camera className="h-8 w-8 text-amber-400" />
            <p className="mt-2 text-xs font-semibold text-amber-300">
              Kamera Live Tidak Tersedia
            </p>
            <p className="mt-1 max-w-sm text-[11px] leading-relaxed text-slate-300">
              {errorMessage}
            </p>
            <button
              type="button"
              onClick={() => setRetrySeed((s) => s + 1)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Coba Buka Kamera Lagi
            </button>
          </div>
        )}

        {/* Top camera controls */}
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleSwitchCamera}
            title="Ganti kamera depan/belakang"
            className="inline-flex items-center gap-1 rounded-md bg-slate-900/80 px-2.5 py-1.5 text-[11px] font-medium text-white backdrop-blur-xs hover:bg-slate-800"
          >
            <SwitchCamera className="h-3.5 w-3.5" />
            Ganti Kamera
          </button>
        </div>
      </div>

      {helperNotice && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {helperNotice}
        </div>
      )}

      {cameraState === 'ready' && errorMessage && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {errorMessage}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            void handleImageFileScan(file);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          disabled={decodingImage}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-teal-600 hover:text-teal-800 disabled:opacity-60"
        >
          <ImagePlus className="h-3.5 w-3.5" />
          {decodingImage ? 'Memindai foto...' : 'Buka Kamera Foto HP / Galeri'}
        </button>

        <span className="text-[11px] text-slate-500">
          Mendukung Barcode Code-128 &amp; QR Code
        </span>
      </div>
    </div>
  );
}
