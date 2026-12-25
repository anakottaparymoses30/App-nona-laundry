interface BarcodeSvgProps {
  value: string;
  height?: number;
  label?: string;
}

// ISO/IEC 15417 Code 128 bar/space module widths (indices 0..106)
const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

export function encodeCode128B(input: string): { bars: Array<{ x: number; w: number }>; totalWidth: number } {
  const sanitized = Array.from(input)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code <= 126;
    })
    .join('');
  const text = sanitized || 'KILOSYNC';

  const symbolValues: number[] = [104]; // Start Code B
  let checksum = 104;
  for (let i = 0; i < text.length; i += 1) {
    const val = text.charCodeAt(i) - 32;
    symbolValues.push(val);
    checksum += val * (i + 1);
  }
  symbolValues.push(checksum % 103);
  symbolValues.push(106); // Stop symbol

  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 10; // Quiet zone (10 modules minimum per Code 128 spec)

  for (const sym of symbolValues) {
    const pattern = CODE128_PATTERNS[sym] || CODE128_PATTERNS[0];
    for (let i = 0; i < pattern.length; i += 1) {
      const width = Number(pattern[i]);
      const isBar = i % 2 === 0;
      if (isBar) {
        bars.push({ x: cursor, w: width });
      }
      cursor += width;
    }
  }

  const totalWidth = cursor + 10; // Trailing quiet zone
  return { bars, totalWidth };
}

/**
 * Standard scannable 1D Code-128B SVG barcode for IoT hardware screens and printed labels.
 */
export function BarcodeSvg({ value, height = 46, label }: BarcodeSvgProps) {
  const clean = value.trim() || 'KILOSYNC';
  const { bars, totalWidth } = encodeCode128B(clean);

  return (
    <div className="inline-flex max-w-full flex-col items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-2">
      <svg
        viewBox={`0 0 ${totalWidth} ${height}`}
        className="h-12 w-full max-w-[260px]"
        role="img"
        aria-label={`Barcode ${clean}`}
        shapeRendering="crispEdges"
      >
        <rect x={0} y={0} width={totalWidth} height={height} fill="#ffffff" />
        {bars.map((bar, idx) => (
          <rect
            key={`${bar.x}-${idx}`}
            x={bar.x}
            y={2}
            width={bar.w}
            height={height - 4}
            fill="#0f172a"
          />
        ))}
      </svg>
      <span className="font-mono text-[11px] font-semibold tracking-wider text-slate-800 tabular-nums">
        {label || clean}
      </span>
    </div>
  );
}
