import { BrowserMultiFormatReader, BrowserQRCodeReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import jsQR from 'jsqr';

export interface EmvTlvTag {
  tag: string;
  value: string;
}

export interface EmvQrisInfo {
  isEmvQris: boolean;
  isStatic: boolean;
  isDynamic: boolean;
  hasAmount: boolean;
  amount?: string;
  merchantName?: string;
  merchantCity?: string;
  nmid?: string;
  crcValid: boolean;
}

export interface StaticQrisConversionResult {
  staticPayload: string;
  isEmvQris: boolean;
  wasDynamic: boolean;
  removedAmount?: string;
  merchantName?: string;
  merchantCity?: string;
  nmid?: string;
  crcFixed: boolean;
}

/**
 * Standar EMVCo / QRIS Bank Indonesia: CRC-16/CCITT-FALSE
 * Polynomial = 0x1021, Initial = 0xFFFF, No XOR out.
 */
export function computeEmvCrc16(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i] << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function parseEmvTlv(raw: string): EmvTlvTag[] | null {
  const text = raw.replace(/[\r\n]+/g, '').trim();
  if (text.length < 12) return null;
  const tags: EmvTlvTag[] = [];
  let idx = 0;

  while (idx < text.length) {
    if (idx + 4 > text.length) return null;
    const tag = text.slice(idx, idx + 2);
    const lenStr = text.slice(idx + 2, idx + 4);
    if (!/^\d{2}$/.test(lenStr)) return null;
    const len = Number.parseInt(lenStr, 10);
    const valStart = idx + 4;
    const valEnd = valStart + len;
    if (valEnd > text.length) return null;
    const value = text.slice(valStart, valEnd);
    tags.push({ tag, value });
    idx = valEnd;
  }

  return tags.length > 0 ? tags : null;
}

function serializeEmvTlv(tags: EmvTlvTag[]): string {
  return tags
    .map(({ tag, value }) => {
      const len = String(value.length).padStart(2, '0');
      return `${tag}${len}${value}`;
    })
    .join('');
}

function extractNmidFromTags(tags: EmvTlvTag[]): string | undefined {
  const candidateTagIds = [
    '51',
    ...Array.from({ length: 20 }, (_, i) => String(26 + i)),
  ];
  for (const id of candidateTagIds) {
    const found = tags.find((t) => t.tag === id);
    if (!found) continue;
    const subTags = parseEmvTlv(found.value);
    if (!subTags) continue;
    const subNmid = subTags.find((st) => st.tag === '02' && st.value.trim().length > 0);
    if (subNmid) return subNmid.value.trim();
  }
  return undefined;
}

export function inspectEmvQris(raw: string): EmvQrisInfo {
  const clean = raw.replace(/[\r\n]+/g, '').trim();
  if (!clean.startsWith('000201')) {
    return {
      isEmvQris: false,
      isStatic: false,
      isDynamic: false,
      hasAmount: false,
      crcValid: false,
    };
  }

  const tags = parseEmvTlv(clean);
  if (!tags || tags[0]?.tag !== '00') {
    return {
      isEmvQris: false,
      isStatic: false,
      isDynamic: false,
      hasAmount: false,
      crcValid: false,
    };
  }

  const poi = tags.find((t) => t.tag === '01')?.value;
  const amountTag = tags.find((t) => t.tag === '54');
  const merchantName = tags.find((t) => t.tag === '59')?.value.trim();
  const merchantCity = tags.find((t) => t.tag === '60')?.value.trim();
  const nmid = extractNmidFromTags(tags);
  const crcTag = tags.find((t) => t.tag === '63');

  let crcValid = false;
  if (crcTag && clean.length >= 8) {
    const crcIdx = clean.lastIndexOf('6304');
    if (crcIdx > 0 && crcIdx + 8 === clean.length) {
      const expected = computeEmvCrc16(clean.slice(0, crcIdx + 4));
      crcValid = crcTag.value.toUpperCase() === expected;
    }
  }

  return {
    isEmvQris: true,
    isStatic: poi === '11',
    isDynamic: poi === '12',
    hasAmount: Boolean(amountTag),
    amount: amountTag?.value,
    merchantName: merchantName || undefined,
    merchantCity: merchantCity || undefined,
    nmid,
    crcValid,
  };
}

/**
 * Mengubah payload QRIS (baik statis maupun dinamis dengan nominal tag 54)
 * menjadi payload QRIS Statis EMVCo standar (`010211`, tanpa tag 54, CRC-16 tag 63 valid).
 */
export function convertToStaticQris(raw: string): StaticQrisConversionResult {
  const clean = raw.replace(/[\r\n]+/g, '').trim();
  const info = inspectEmvQris(clean);
  const tags = info.isEmvQris ? parseEmvTlv(clean) : null;

  if (!info.isEmvQris || !tags) {
    return {
      staticPayload: clean,
      isEmvQris: false,
      wasDynamic: false,
      crcFixed: false,
    };
  }

  const nextTags: EmvTlvTag[] = [];
  let insertedPoi = false;
  let removedAmount: string | undefined;

  for (const tag of tags) {
    if (tag.tag === '63') continue;
    if (tag.tag === '54') {
      removedAmount = tag.value;
      continue;
    }
    if (tag.tag === '01') {
      nextTags.push({ tag: '01', value: '11' });
      insertedPoi = true;
      continue;
    }
    nextTags.push(tag);
    if (tag.tag === '00' && !tags.some((t) => t.tag === '01') && !insertedPoi) {
      nextTags.push({ tag: '01', value: '11' });
      insertedPoi = true;
    }
  }

  if (!insertedPoi) {
    nextTags.splice(1, 0, { tag: '01', value: '11' });
  }

  const bodyWithCrcHeader = `${serializeEmvTlv(nextTags)}6304`;
  const crc = computeEmvCrc16(bodyWithCrcHeader);
  const staticPayload = `${bodyWithCrcHeader}${crc}`;

  return {
    staticPayload,
    isEmvQris: true,
    wasDynamic: info.isDynamic,
    removedAmount,
    merchantName: info.merchantName,
    merchantCity: info.merchantCity,
    nmid: info.nmid,
    crcFixed: !info.crcValid || info.isDynamic || Boolean(removedAmount),
  };
}

function createQrCanvasReader(): BrowserQRCodeReader {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.QR_CODE]);
  return new BrowserQRCodeReader(hints);
}

function createMultiQrFallbackReader(): BrowserMultiFormatReader {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.QR_CODE]);
  return new BrowserMultiFormatReader(hints);
}

function computeOtsuThreshold(data: Uint8ClampedArray): number {
  const hist = new Int32Array(256);
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    hist[lum] += 1;
    total += 1;
  }
  if (total === 0) return 128;

  let sum = 0;
  for (let t = 0; t < 256; t += 1) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 128;

  for (let t = 0; t < 256; t += 1) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;

    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }
  return threshold;
}

type BinarizeMode = 'otsu' | 'otsu_bright' | 'inverted' | 'contrast';

function drawRegionCanvas(
  img: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  targetMaxDim: number,
  mode?: BinarizeMode
): HTMLCanvasElement {
  const scale = Math.min(2.2, targetMaxDim / Math.max(sw, sh, 1));
  const dw = Math.max(120, Math.round(sw * scale));
  const dh = Math.max(120, Math.round(sh * scale));
  const pad = Math.max(24, Math.round(Math.max(dw, dh) * 0.08));

  const canvas = document.createElement('canvas');
  canvas.width = dw + pad * 2;
  canvas.height = dh + pad * 2;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, pad, pad, dw, dh);

  if (mode) {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = imgData.data;

    if (mode === 'contrast') {
      // Peregangan kontras grayscale (membantu foto QRIS di balik plastik laminasi)
      let minL = 255;
      let maxL = 0;
      for (let i = 0; i < data.length; i += 16) {
        const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        if (l < minL) minL = l;
        if (l > maxL) maxL = l;
      }
      const span = Math.max(20, maxL - minL);
      for (let i = 0; i < data.length; i += 4) {
        const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        const v = Math.min(255, Math.max(0, Math.round(((l - minL) / span) * 255)));
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = 255;
      }
    } else {
      const otsu = computeOtsuThreshold(data);
      const threshold =
        mode === 'otsu_bright' ? Math.min(210, otsu + 24) : otsu;

      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        const isDark = lum < threshold;
        const val = mode === 'inverted' ? (isDark ? 255 : 0) : isDark ? 0 : 255;
        data[i] = val;
        data[i + 1] = val;
        data[i + 2] = val;
        data[i + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  return canvas;
}

function tryDecodeCanvas(
  qrReader: BrowserQRCodeReader,
  fallbackReader: BrowserMultiFormatReader,
  canvas: HTMLCanvasElement
): string | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    try {
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const jsQrRes = jsQR(imgData.data, canvas.width, canvas.height, {
        inversionAttempts: 'attemptBoth',
      });
      const txt = jsQrRes?.data?.trim();
      if (txt) return txt;
    } catch {
      // lanjut ke ZXing
    }
  }

  try {
    const res = qrReader.decodeFromCanvas(canvas);
    const txt = res?.getText()?.trim();
    if (txt) return txt;
  } catch {
    // coba fallback reader
  }
  try {
    const res = fallbackReader.decodeFromCanvas(canvas);
    const txt = res?.getText()?.trim();
    if (txt) return txt;
  } catch {
    // lanjut ke pass berikutnya
  }
  return null;
}

function loadImageFromSrc(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('File gambar tidak dapat dibuka oleh browser.'));
    img.src = src;
  });
}

async function decodeQrFromLoadedImage(img: HTMLImageElement): Promise<string> {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) {
    throw new Error('Dimensi foto tidak valid.');
  }

  const qrReader = createQrCanvasReader();
  const fallbackReader = createMultiQrFallbackReader();

  const minSide = Math.min(w, h);
  const regions: Array<{ sx: number; sy: number; sw: number; sh: number; dim: number }> = [
    // Gambar penuh pada beberapa skala
    { sx: 0, sy: 0, sw: w, sh: h, dim: 1200 },
    { sx: 0, sy: 0, sw: w, sh: h, dim: 720 },
    // Crop tengah 70% & 52% (foto standee / kertas QRIS di meja atau dinding)
    {
      sx: Math.round((w - minSide * 0.7) / 2),
      sy: Math.round((h - minSide * 0.7) / 2),
      sw: Math.round(minSide * 0.7),
      sh: Math.round(minSide * 0.7),
      dim: 800,
    },
    {
      sx: Math.round((w - minSide * 0.52) / 2),
      sy: Math.round((h - minSide * 0.52) / 2),
      sw: Math.round(minSide * 0.52),
      sh: Math.round(minSide * 0.52),
      dim: 800,
    },
    // Area poster QRIS sedikit bergeser (kanan-tengah, tengah-bawah, kiri-tengah)
    {
      sx: Math.round(w * 0.18),
      sy: Math.round(h * 0.22),
      sw: Math.round(w * 0.68),
      sh: Math.round(h * 0.56),
      dim: 840,
    },
    {
      sx: Math.round(w * 0.26),
      sy: Math.round(h * 0.30),
      sw: Math.round(w * 0.56),
      sh: Math.round(h * 0.44),
      dim: 840,
    },
    {
      sx: Math.round(w * 0.12),
      sy: Math.round(h * 0.28),
      sw: Math.round(w * 0.58),
      sh: Math.round(h * 0.46),
      dim: 840,
    },
  ];

  const modes: Array<BinarizeMode | undefined> = [
    undefined,
    'contrast',
    'otsu',
    'otsu_bright',
    'inverted',
  ];

  for (const reg of regions) {
    if (reg.sw < 20 || reg.sh < 20) continue;
    for (const mode of modes) {
      const canvas = drawRegionCanvas(img, reg.sx, reg.sy, reg.sw, reg.sh, reg.dim, mode);
      const decoded = tryDecodeCanvas(qrReader, fallbackReader, canvas);
      if (decoded) {
        return decoded;
      }
    }
  }

  throw new Error(
    'QR Code pada foto belum terbaca. Pastikan foto QRIS jelas, tidak terlalu jauh/buram, lalu coba upload ulang.'
  );
}

/**
 * Membaca kode QR dari DataURL / URL gambar yang sudah tersimpan.
 */
export async function decodeQrFromImageSrc(src: string): Promise<string> {
  const img = await loadImageFromSrc(src);
  return decodeQrFromLoadedImage(img);
}

/**
 * Membaca kode QR dari foto/screenshot QRIS yang diupload Owner.
 */
export async function decodeQrFromImageFile(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageFromSrc(objectUrl);
    return await decodeQrFromLoadedImage(img);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
