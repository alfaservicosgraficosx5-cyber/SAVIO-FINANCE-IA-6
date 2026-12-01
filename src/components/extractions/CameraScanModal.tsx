import React, { useRef, useState, useEffect } from 'react';
import { Camera, RefreshCw, Trash2, Check, X, Plus, AlertCircle } from 'lucide-react';

interface CapturedPage {
  id: string;
  dataUrl: string;
  blob: Blob;
}

interface CameraScanModalProps {
  isOpen: boolean;
  onClose: () => void;
  onFinalizeScan: (pages: Blob[], combinedFileName: string) => void;
}

export const CameraScanModal: React.FC<CameraScanModalProps> = ({
  isOpen,
  onClose,
  onFinalizeScan,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [pages, setPages] = useState<CapturedPage[]>([]);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setPages([]);
      setErrorMsg('');
      return;
    }
    startCamera(facingMode);
    return () => {
      stopCamera();
    };
  }, [isOpen, facingMode]);

  const startCamera = async (mode: 'environment' | 'user') => {
    setErrorMsg('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setErrorMsg('Seu navegador ou dispositivo não suporta acesso à câmera. Utilize o envio de arquivo.');
        return;
      }
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      setStream(mediaStream);
      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
      }
    } catch (err) {
      console.error('Camera error:', err);
      setErrorMsg('Não foi possível acessar a câmera. Verifique as permissões do navegador ou envie um arquivo.');
    }
  };

  const stopCamera = () => {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      setStream(null);
    }
  };

  const handleCapturePage = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
        const newPage: CapturedPage = {
          id: Math.random().toString(36).slice(2, 9),
          dataUrl,
          blob,
        };
        setPages((prev) => [...prev, newPage]);
      },
      'image/jpeg',
      0.9
    );
  };

  const handleRemovePage = (id: string) => {
    setPages((prev) => prev.filter((p) => p.id !== id));
  };

  const handleFinish = () => {
    if (pages.length === 0) return;
    const blobs = pages.map((p) => p.blob);
    const fileName = `documento_digitalizado_${new Date().toISOString().slice(0, 10)}.jpg`;
    stopCamera();
    onFinalizeScan(blobs, fileName);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Digitalizar Documento por Câmera
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Capture uma ou mais páginas da fatura ou extrato.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-4 sm:p-6 flex-1 overflow-y-auto space-y-4">
          {errorMsg ? (
            <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          ) : (
            <div className="relative rounded-2xl overflow-hidden bg-black aspect-video flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              <canvas ref={canvasRef} className="hidden" />

              <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between pointer-events-auto">
                <button
                  type="button"
                  onClick={() => {
                    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
                    setFacingMode(nextMode);
                  }}
                  className="px-3 py-2 rounded-xl bg-black/60 backdrop-blur-md text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw size={14} /> Alternar Câmera
                </button>

                <button
                  type="button"
                  onClick={handleCapturePage}
                  className="px-6 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-lg inline-flex items-center gap-2 cursor-pointer text-sm"
                >
                  <Camera size={18} /> Capturar Página ({pages.length + 1})
                </button>
              </div>
            </div>
          )}

          {/* Captured pages thumbnail strip */}
          {pages.length > 0 && (
            <div className="space-y-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Páginas capturadas ({pages.length}):
              </span>
              <div className="flex gap-3 overflow-x-auto pb-2">
                {pages.map((page, idx) => (
                  <div
                    key={page.id}
                    className="relative w-20 h-28 rounded-xl overflow-hidden border-2 border-emerald-500 shrink-0 bg-slate-100 dark:bg-slate-800 group"
                  >
                    <img
                      src={page.dataUrl}
                      alt={`Página ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <button
                        type="button"
                        onClick={() => handleRemovePage(page.id)}
                        className="p-1.5 rounded-lg bg-red-600 text-white cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-bold">
                      {idx + 1}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="p-4 sm:p-5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3 bg-slate-50 dark:bg-slate-900/50">
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={pages.length === 0}
            onClick={handleFinish}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-md"
          >
            <Check size={16} /> Processar {pages.length} Página(s)
          </button>
        </div>
      </div>
    </div>
  );
};
