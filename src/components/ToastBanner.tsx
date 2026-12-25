import { CheckCircle2, AlertCircle, X } from 'lucide-react';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'warning' | 'info';
}

interface ToastBannerProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function ToastBanner({ toast, onDismiss }: ToastBannerProps) {
  if (!toast) return null;

  const toneStyle =
    toast.tone === 'warning'
      ? 'border-amber-200 bg-amber-50 text-amber-900'
      : toast.tone === 'success'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
      : 'border-slate-200 bg-white text-slate-900';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed right-5 bottom-5 z-50 flex max-w-md items-center gap-3 rounded-lg border px-4 py-3 text-sm font-medium shadow-sm transition-all ${toneStyle}`}
    >
      {toast.tone === 'warning' ? (
        <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
      ) : (
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
      )}
      <span className="leading-snug">{toast.text}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Tutup notifikasi"
        className="ml-1 shrink-0 rounded p-0.5 text-slate-500 hover:bg-black/5 hover:text-slate-900"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
