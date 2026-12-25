import { useMemo } from 'react';
import { BarcodeFormat, EncodeHintType, QRCodeWriter } from '@zxing/library';
import { inspectEmvQris } from '../utils/qris';

interface QrMatrixProps {
  value: string;
  size?: number;
  label?: string;
  variant?: 'default' | 'scanner';
  headerText?: string;
}

/**
 * Real, standards-compliant SVG QR code generator using ZXing QRCodeWriter
 * with an upgraded viewfinder frame for reliable smartphone scanning.
 */
export function QrMatrix({
  value,
  size = 148,
  label,
  variant = 'default',
  headerText,
}: QrMatrixProps) {
  const { modules, rects } = useMemo(() => {
    const clean = value.trim() || 'KILOSYNC';
    try {
      const hints = new Map();
      hints.set(EncodeHintType.MARGIN, 0);
      const matrix = new QRCodeWriter().encode(clean, BarcodeFormat.QR_CODE, 0, 0, hints);
      const dim = matrix.getWidth();
      const points: Array<{ x: number; y: number }> = [];
      for (let y = 0; y < dim; y += 1) {
        for (let x = 0; x < dim; x += 1) {
          if (matrix.get(x, y)) {
            points.push({ x, y });
          }
        }
      }
      return { modules: dim, rects: points };
    } catch {
      return { modules: 21, rects: [] };
    }
  }, [value]);

  const isScanner = variant === 'scanner';

  return (
    <div className="inline-flex flex-col items-center gap-2.5">
      <div
        className={`relative rounded-2xl bg-white transition-shadow ${
          isScanner
            ? 'border border-slate-200/90 p-5 shadow-[0_14px_34px_-12px_rgba(15,23,42,0.22)]'
            : 'border border-slate-200 p-3.5 shadow-xs'
        }`}
      >
        {isScanner && (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-2.5 left-2.5 h-5 w-5 rounded-tl-lg border-t-[3px] border-l-[3px] border-teal-600"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-2.5 right-2.5 h-5 w-5 rounded-tr-lg border-t-[3px] border-r-[3px] border-teal-600"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-2.5 left-2.5 h-5 w-5 rounded-bl-lg border-b-[3px] border-l-[3px] border-teal-600"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-2.5 right-2.5 h-5 w-5 rounded-br-lg border-b-[3px] border-r-[3px] border-teal-600"
            />
          </>
        )}

        {headerText && (
          <p className="mb-2.5 text-center text-[11px] font-bold tracking-wider text-teal-700 uppercase">
            {headerText}
          </p>
        )}

        <div className="rounded-lg bg-white p-1.5 ring-1 ring-slate-100">
          <svg
            width={size}
            height={size}
            viewBox={`0 0 ${modules} ${modules}`}
            role="img"
            aria-label={label || `Kode QR ${value}`}
            className="block"
            shapeRendering="crispEdges"
          >
            <rect width={modules} height={modules} fill="#ffffff" />
            {rects.map((pt, idx) => (
              <rect
                key={idx}
                x={pt.x}
                y={pt.y}
                width={1}
                height={1}
                fill="#0f172a"
              />
            ))}
          </svg>
        </div>
      </div>

      {label ? (
        <span className="font-mono text-xs font-medium text-slate-600 tabular-nums">
          {label}
        </span>
      ) : null}
    </div>
  );
}

interface StaticQrisCardProps {
  payload: string;
  merchantName: string;
  size?: number;
  amountLabel?: string;
}

/**
 * Kartu QRIS Statis standar untuk menampilkan QRIS Outlet hasil konversi foto/payload.
 */
export function StaticQrisCard({
  payload,
  merchantName,
  size = 160,
  amountLabel,
}: StaticQrisCardProps) {
  const info = useMemo(() => inspectEmvQris(payload), [payload]);

  return (
    <div className="inline-flex flex-col items-center rounded-2xl border border-slate-200 bg-white px-4 py-3.5 text-center shadow-sm">
      <div className="mb-2 flex items-center justify-center gap-1.5">
        <span className="rounded bg-slate-900 px-2 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
          QRIS STATIS
        </span>
        {info.isEmvQris && (
          <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
            EMVCo
          </span>
        )}
      </div>

      <p className="max-w-[210px] truncate text-xs font-bold text-slate-900 uppercase">
        {merchantName || info.merchantName || 'OUTLET LAUNDRY'}
      </p>
      {info.nmid && (
        <p className="mt-0.5 font-mono text-[10px] text-slate-500">NMID: {info.nmid}</p>
      )}

      <div className="mt-2.5">
        <QrMatrix value={payload} size={size} variant="scanner" />
      </div>

      {amountLabel ? (
        <p className="mt-2 font-mono text-sm font-bold text-slate-900 tabular-nums">
          {amountLabel}
        </p>
      ) : (
        <p className="mt-2 text-[10px] text-slate-500">
          Satu QRIS untuk semua E-Wallet &amp; M-Banking
        </p>
      )}
    </div>
  );
}
