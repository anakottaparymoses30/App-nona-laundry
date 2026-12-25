import type { CSSProperties } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { formatRupiah } from '../utils/format';

interface PaymentSuccessAnimationProps {
  title?: string;
  subtitle?: string;
  amount?: number;
  methodLabel?: string;
  detailText?: string;
  theme?: 'dark' | 'light';
  onDoneNow?: () => void;
  doneButtonLabel?: string;
}

const PARTICLES: Array<{ tx: string; ty: string; color: string; size: string }> = [
  { tx: '-56px', ty: '-36px', color: '#10b981', size: 'h-2 w-2' },
  { tx: '58px', ty: '-34px', color: '#14b8a6', size: 'h-2 w-2' },
  { tx: '-64px', ty: '18px', color: '#34d399', size: 'h-1.5 w-1.5' },
  { tx: '64px', ty: '22px', color: '#f59e0b', size: 'h-1.5 w-1.5' },
  { tx: '-28px', ty: '-64px', color: '#2dd4bf', size: 'h-1.5 w-1.5' },
  { tx: '30px', ty: '-62px', color: '#10b981', size: 'h-2 w-2' },
  { tx: '-40px', ty: '52px', color: '#14b8a6', size: 'h-1.5 w-1.5' },
  { tx: '42px', ty: '50px', color: '#34d399', size: 'h-2 w-2' },
];

export function PaymentSuccessAnimation({
  title = 'Pembayaran Berhasil',
  subtitle,
  amount,
  methodLabel,
  detailText = 'Otomatis kembali ke tampilan utama...',
  theme = 'light',
  onDoneNow,
  doneButtonLabel = 'Kembali Sekarang',
}: PaymentSuccessAnimationProps) {
  const isDark = theme === 'dark';

  return (
    <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
      {/* Animated SVG Check + Ripples + Micro-particles */}
      <div className="relative flex h-28 w-28 items-center justify-center">
        <span
          aria-hidden="true"
          className="animate-ks-ripple absolute inset-2 rounded-full border-2 border-emerald-400/60"
        />
        <span
          aria-hidden="true"
          className="animate-ks-ripple-delayed absolute inset-2 rounded-full border border-teal-400/50"
        />

        {PARTICLES.map((p, idx) => (
          <span
            key={idx}
            aria-hidden="true"
            style={
              {
                '--tx': p.tx,
                '--ty': p.ty,
                backgroundColor: p.color,
              } as CSSProperties
            }
            className={`animate-ks-particle absolute rounded-full ${p.size}`}
          />
        ))}

        <div
          className={`relative flex h-24 w-24 items-center justify-center rounded-full shadow-lg ${
            isDark
              ? 'bg-emerald-500/15 shadow-emerald-500/20'
              : 'bg-emerald-50 shadow-emerald-200/70'
          }`}
        >
          <svg
            viewBox="0 0 96 96"
            className="h-24 w-24"
            aria-hidden="true"
          >
            <circle
              cx="48"
              cy="48"
              r="40"
              fill="none"
              stroke={isDark ? 'rgba(16, 185, 129, 0.25)' : 'rgba(16, 185, 129, 0.2)'}
              strokeWidth="4"
            />
            <circle
              cx="48"
              cy="48"
              r="40"
              fill="none"
              stroke="#10b981"
              strokeWidth="4.5"
              strokeLinecap="round"
              transform="rotate(-90 48 48)"
              className="animate-ks-circle"
            />
            <path
              d="M30 49.5 L42.5 62 L66 36"
              fill="none"
              stroke={isDark ? '#6ee7b7' : '#059669'}
              strokeWidth="5.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="animate-ks-check"
            />
          </svg>
        </div>
      </div>

      {/* Text & Amount Summary */}
      <div className="animate-ks-fade-up mt-5 max-w-sm space-y-2">
        <div
          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
            isDark ? 'text-emerald-300' : 'text-emerald-700'
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>Transaksi Terverifikasi</span>
        </div>

        <h4
          className={`text-xl font-bold tracking-tight ${
            isDark ? 'text-white' : 'text-slate-900'
          }`}
        >
          {title}
        </h4>

        {typeof amount === 'number' && (
          <p
            className={`font-mono text-2xl font-bold tabular-nums ${
              isDark ? 'text-emerald-300' : 'text-emerald-700'
            }`}
          >
            {formatRupiah(amount)}
          </p>
        )}

        {(subtitle || methodLabel) && (
          <p className={`text-xs ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            {subtitle}
            {subtitle && methodLabel ? ' · ' : ''}
            {methodLabel ? <span className="font-semibold">{methodLabel}</span> : null}
          </p>
        )}

        <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          {detailText}
        </p>

        {/* Smooth Progress Countdown Bar */}
        <div
          className={`mx-auto mt-3 h-1.5 w-48 overflow-hidden rounded-full ${
            isDark ? 'bg-slate-800' : 'bg-slate-200'
          }`}
        >
          <div className="animate-ks-progress h-full w-full rounded-full bg-emerald-500" />
        </div>

        {onDoneNow && (
          <button
            type="button"
            onClick={onDoneNow}
            className={`mt-4 inline-flex items-center justify-center rounded-lg border px-4 py-2 text-xs font-semibold transition-colors ${
              isDark
                ? 'border-slate-700 bg-slate-800 text-slate-100 hover:bg-slate-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {doneButtonLabel}
          </button>
        )}
      </div>
    </div>
  );
}
