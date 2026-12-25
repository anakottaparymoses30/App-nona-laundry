import { encodeCode128B } from '../components/BarcodeSvg';

export interface PrintableLabelPayload {
  kind: 'produk' | 'customer';
  brandTitle: string;
  subtitle: string;
  invoiceNo: string;
  dateTime: string;
  dateIn?: string;
  dateOut?: string;
  channel: string;
  rows: Array<{ label: string; value: string; bold?: boolean }>;
  note?: string;
  barcodeValue: string;
  footerText: string;
  totalLabel?: string;
  totalValue?: string;
}

interface MinimalBluetoothCharacteristic {
  properties: { write?: boolean; writeWithoutResponse?: boolean };
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValue?: (value: BufferSource) => Promise<void>;
}

interface MinimalBluetoothService {
  getCharacteristics: () => Promise<MinimalBluetoothCharacteristic[]>;
}

interface MinimalBluetoothGattServer {
  connected: boolean;
  connect: () => Promise<MinimalBluetoothGattServer>;
  disconnect: () => void;
  getPrimaryService: (service: string) => Promise<MinimalBluetoothService>;
  getPrimaryServices?: () => Promise<MinimalBluetoothService[]>;
}

interface MinimalBluetoothDevice {
  name?: string;
  gatt?: MinimalBluetoothGattServer;
}

interface MinimalNavigatorBluetooth {
  requestDevice: (options: {
    acceptAllDevices?: boolean;
    optionalServices?: string[];
  }) => Promise<MinimalBluetoothDevice>;
}

const PRINTER_OPTIONAL_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
];

let cachedDevice: MinimalBluetoothDevice | null = null;
let cachedCharacteristic: MinimalBluetoothCharacteristic | null = null;

function getBluetoothApi(): MinimalNavigatorBluetooth | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { bluetooth?: MinimalNavigatorBluetooth };
  return nav.bluetooth || null;
}

export function isWebBluetoothSupported(): boolean {
  return Boolean(getBluetoothApi());
}

export function getConnectedPrinterName(): string | null {
  if (cachedDevice?.gatt?.connected && cachedCharacteristic) {
    return cachedDevice.name || 'Printer Bluetooth';
  }
  return null;
}

export function disconnectBluetoothPrinter(): void {
  try {
    if (cachedDevice?.gatt?.connected) {
      cachedDevice.gatt.disconnect();
    }
  } catch {
    // ignore disconnect errors
  }
  cachedDevice = null;
  cachedCharacteristic = null;
}

function sanitizeAscii(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/→/g, '->')
    .replace(/·/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ')
    .trim();
}

function wrapLine(text: string, width = 32): string[] {
  const clean = sanitizeAscii(text);
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= width) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function formatPair(label: string, value: string, width = 32): string[] {
  const l = sanitizeAscii(label);
  const v = sanitizeAscii(value);
  if (l.length + 1 + v.length <= width) {
    const spaces = ' '.repeat(Math.max(1, width - l.length - v.length));
    return [`${l}${spaces}${v}`];
  }
  return [`${l}:`, ...wrapLine(`  ${v}`, width)];
}

/**
 * Generate raw ESC/POS bytes optimized for 58mm (32-column) thermal label/receipt printers.
 */
export function buildEscPosBytes(payload: PrintableLabelPayload): Uint8Array {
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  const pushStr = (s: string) => {
    for (const b of encoder.encode(s)) bytes.push(b);
  };
  const pushCmd = (...cmds: number[]) => {
    for (const c of cmds) bytes.push(c);
  };

  const divider = '--------------------------------\n';

  // Initialize printer
  pushCmd(0x1b, 0x40);
  // Center align
  pushCmd(0x1b, 0x61, 0x01);
  // Bold ON
  pushCmd(0x1b, 0x45, 0x01);
  pushStr(`${sanitizeAscii(payload.brandTitle)}\n`);
  pushCmd(0x1b, 0x45, 0x00);
  pushStr(`${sanitizeAscii(payload.subtitle)}\n`);
  // Double height for invoice no
  pushCmd(0x1d, 0x21, 0x01);
  pushCmd(0x1b, 0x45, 0x01);
  pushStr(`${sanitizeAscii(payload.invoiceNo)}\n`);
  pushCmd(0x1d, 0x21, 0x00);
  pushCmd(0x1b, 0x45, 0x00);
  if (payload.dateIn || payload.dateOut) {
    if (payload.dateIn) {
      pushStr(`Masuk  : ${sanitizeAscii(payload.dateIn)}\n`);
    }
    if (payload.dateOut) {
      pushStr(`Selesai: ${sanitizeAscii(payload.dateOut)}\n`);
    }
  } else {
    pushStr(`${sanitizeAscii(payload.dateTime)}\n`);
  }
  pushStr(`${sanitizeAscii(payload.channel)}\n`);
  pushStr(divider);

  // Left align for details
  pushCmd(0x1b, 0x61, 0x00);
  for (const row of payload.rows) {
    const lines = formatPair(row.label, row.value, 32);
    if (row.bold) pushCmd(0x1b, 0x45, 0x01);
    for (const line of lines) {
      pushStr(`${line}\n`);
    }
    if (row.bold) pushCmd(0x1b, 0x45, 0x00);
  }

  if (payload.totalLabel && payload.totalValue) {
    pushStr(divider);
    pushCmd(0x1b, 0x45, 0x01);
    for (const line of formatPair(payload.totalLabel, payload.totalValue, 32)) {
      pushStr(`${line}\n`);
    }
    pushCmd(0x1b, 0x45, 0x00);
  }

  if (payload.note) {
    pushStr(divider);
    pushStr('Catatan:\n');
    for (const line of wrapLine(payload.note, 32)) {
      pushStr(`${line}\n`);
    }
  }

  // Center align barcode as ESC/POS raster bit image (GS v 0) — 100% compatible with 58mm printers & RawBT
  pushStr(divider);
  pushCmd(0x1b, 0x61, 0x01);

  const bcText = sanitizeAscii(payload.barcodeValue) || sanitizeAscii(payload.invoiceNo) || 'KILOSYNC';
  const rasterBytes = buildRasterBarcodeCommand(bcText, payload.invoiceNo, 384, 60);
  for (const b of rasterBytes) bytes.push(b);
  pushStr('\n');
  pushCmd(0x1b, 0x45, 0x01);
  pushStr(`${bcText}\n`);
  pushCmd(0x1b, 0x45, 0x00);

  for (const line of wrapLine(payload.footerText, 32)) {
    pushStr(`${line}\n`);
  }

  // Feed 3 lines & partial cut (if supported)
  pushStr('\n\n\n');
  pushCmd(0x1d, 0x56, 0x42, 0x00);

  return new Uint8Array(bytes);
}

/**
 * Render an ISO/IEC 15417 Code-128B barcode into an ESC/POS GS v 0 monochrome raster bitmap.
 * Fits strictly within maxWidthDots (384 dots for standard 58mm thermal heads) so printers never drop it.
 */
function buildRasterBarcodeCommand(
  barcodeValue: string,
  fallbackValue: string,
  maxWidthDots = 384,
  heightDots = 60
): number[] {
  let encoded = encodeCode128B(barcodeValue);
  if (encoded.totalWidth > maxWidthDots) {
    encoded = encodeCode128B(sanitizeAscii(fallbackValue) || 'KILOSYNC');
  }

  const widthDots = Math.ceil(maxWidthDots / 8) * 8; // 384 -> 48 bytes/row
  const bytesPerRow = widthDots / 8;
  const scale = Math.max(1, Math.floor(widthDots / Math.max(1, encoded.totalWidth)));
  const barcodePixelWidth = encoded.totalWidth * scale;
  const offsetX = Math.max(0, Math.floor((widthDots - barcodePixelWidth) / 2));

  const row = new Uint8Array(bytesPerRow);
  for (const bar of encoded.bars) {
    const startX = offsetX + bar.x * scale;
    const endX = Math.min(widthDots, startX + bar.w * scale);
    for (let x = startX; x < endX; x += 1) {
      row[x >> 3] |= 0x80 >> (x & 7);
    }
  }

  // GS v 0 m xL xH yL yH d1...dk
  const out: number[] = [
    0x1d,
    0x76,
    0x30,
    0x00,
    bytesPerRow & 0xff,
    (bytesPerRow >> 8) & 0xff,
    heightDots & 0xff,
    (heightDots >> 8) & 0xff,
  ];
  for (let y = 0; y < heightDots; y += 1) {
    for (let i = 0; i < bytesPerRow; i += 1) {
      out.push(row[i]);
    }
  }
  return out;
}

export function buildRawbtDeepLink(payload: PrintableLabelPayload): string {
  const bytes = buildEscPosBytes(payload);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = typeof btoa === 'function' ? btoa(binary) : '';
  return `rawbt:base64,${b64}`;
}

async function writeChunk(
  characteristic: MinimalBluetoothCharacteristic,
  chunk: Uint8Array
): Promise<void> {
  const copy = new Uint8Array(chunk.length);
  copy.set(chunk);
  if (characteristic.properties.writeWithoutResponse && characteristic.writeValueWithoutResponse) {
    await characteristic.writeValueWithoutResponse(copy);
  } else if (characteristic.writeValueWithResponse) {
    await characteristic.writeValueWithResponse(copy);
  } else if (characteristic.writeValue) {
    await characteristic.writeValue(copy);
  } else {
    throw new Error('Karakteristik Bluetooth tidak mendukung penulisan data.');
  }
}

export function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export interface BluetoothPrintResult {
  ok: boolean;
  printerName?: string;
  blockedByPolicy?: boolean;
  error?: string;
}

function isPermissionsPolicyError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  const name = err instanceof DOMException ? err.name : '';
  return (
    name === 'SecurityError' ||
    /permissions policy|disallowed by permissions|bluetooth.*blocked/i.test(msg)
  );
}

export async function printViaBluetoothThermal(
  payload: PrintableLabelPayload,
  options?: { forceReconnect?: boolean }
): Promise<BluetoothPrintResult> {
  const bt = getBluetoothApi();
  if (!bt) {
    return {
      ok: false,
      blockedByPolicy: false,
      error:
        'Browser ini tidak mendukung Bluetooth langsung. Gunakan tombol "Bagikan ke Aplikasi Printer HP" atau "Buka Langsung di RawBT".',
    };
  }

  try {
    let device = cachedDevice;
    let characteristic = cachedCharacteristic;

    if (options?.forceReconnect || !device?.gatt?.connected || !characteristic) {
      device = await bt.requestDevice({
        acceptAllDevices: true,
        optionalServices: PRINTER_OPTIONAL_SERVICES,
      });
      if (!device.gatt) {
        return { ok: false, error: 'Perangkat Bluetooth tidak memiliki layanan GATT printer.' };
      }
      const server = await device.gatt.connect();

      let foundChar: MinimalBluetoothCharacteristic | null = null;
      const tryServices = async (services: MinimalBluetoothService[]) => {
        for (const svc of services) {
          try {
            const chars = await svc.getCharacteristics();
            const writable = chars.find(
              (c) => c.properties.writeWithoutResponse || c.properties.write
            );
            if (writable) {
              foundChar = writable;
              return;
            }
          } catch {
            // continue searching other services
          }
        }
      };

      for (const uuid of PRINTER_OPTIONAL_SERVICES) {
        if (foundChar) break;
        try {
          const svc = await server.getPrimaryService(uuid);
          await tryServices([svc]);
        } catch {
          // service not exposed by this printer
        }
      }

      if (!foundChar && server.getPrimaryServices) {
        try {
          const allServices = await server.getPrimaryServices();
          await tryServices(allServices);
        } catch {
          // ignore
        }
      }

      if (!foundChar) {
        return {
          ok: false,
          error:
            'Printer terhubung, namun layanan tulis ESC/POS tidak ditemukan. Gunakan tombol "Bagikan ke Aplikasi Printer HP" atau RawBT.',
        };
      }

      cachedDevice = device;
      cachedCharacteristic = foundChar;
      characteristic = foundChar;
    }

    const escPosData = buildEscPosBytes(payload);
    const activeChar = characteristic;
    let chunkSize = 100;

    for (let offset = 0; offset < escPosData.length; offset += chunkSize) {
      const slice = escPosData.subarray(offset, offset + chunkSize);
      try {
        await writeChunk(activeChar, slice);
      } catch {
        // Retry with smaller MTU (20 bytes)
        chunkSize = 20;
        for (let sub = offset; sub < Math.min(offset + 100, escPosData.length); sub += chunkSize) {
          await writeChunk(activeChar, escPosData.subarray(sub, sub + chunkSize));
          await new Promise((r) => window.setTimeout(r, 15));
        }
        offset += 100 - chunkSize;
      }
      await new Promise((r) => window.setTimeout(r, 18));
    }

    return {
      ok: true,
      printerName: device?.name || 'Printer Bluetooth',
    };
  } catch (err) {
    if (isPermissionsPolicyError(err)) {
      return {
        ok: false,
        blockedByPolicy: true,
        error:
          'Akses Bluetooth langsung diblokir oleh jendela preview. Gunakan tombol "Bagikan ke Aplikasi Printer HP" / "RawBT", atau buka aplikasi ini langsung di tab Chrome Android.',
      };
    }
    if (err instanceof DOMException && err.name === 'NotFoundError') {
      return { ok: false, error: 'Pemilihan printer Bluetooth dibatalkan.' };
    }
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Tidak bisa menghubungkan Bluetooth: ${err.message}`
          : 'Gagal terhubung ke printer Bluetooth.',
    };
  }
}

export async function renderLabelToPngBlob(payload: PrintableLabelPayload): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;

  const width = 384; // standard 58mm thermal width at 203 dpi
  const pad = 20;
  const contentWidth = width - pad * 2;
  const lineH = 22;

  const noteLines = payload.note ? wrapLine(`Catatan: ${payload.note}`, 36) : [];
  const footerLines = wrapLine(payload.footerText, 38);

  const estHeight =
    180 +
    payload.rows.length * (lineH + 4) +
    (payload.totalValue ? 46 : 0) +
    (noteLines.length > 0 ? noteLines.length * lineH + 22 : 0) +
    120 +
    footerLines.length * 18 +
    36;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.max(320, estHeight);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // White thermal background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#0f172a';
  ctx.textBaseline = 'top';

  let y = pad;

  // Header
  ctx.textAlign = 'center';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText(payload.brandTitle.toUpperCase(), width / 2, y);
  y += 22;

  ctx.font = 'bold 12px sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText(payload.subtitle, width / 2, y);
  y += 20;

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 20px monospace';
  ctx.fillText(payload.invoiceNo, width / 2, y);
  y += 26;

  ctx.font = '12px monospace';
  ctx.fillStyle = '#475569';
  if (payload.dateIn || payload.dateOut) {
    if (payload.dateIn) {
      ctx.fillText(`Masuk: ${payload.dateIn}`, width / 2, y);
      y += 17;
    }
    if (payload.dateOut) {
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 12px monospace';
      ctx.fillText(`Selesai: ${payload.dateOut}`, width / 2, y);
      y += 17;
    }
    ctx.font = '11px monospace';
    ctx.fillStyle = '#475569';
    ctx.fillText(payload.channel, width / 2, y);
    y += 18;
  } else {
    ctx.fillText(`${payload.dateTime} · ${payload.channel}`, width / 2, y);
    y += 22;
  }

  // Dashed divider
  const drawDivider = () => {
    ctx.strokeStyle = '#94a3b8';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(width - pad, y);
    ctx.stroke();
    ctx.setLineDash([]);
    y += 14;
  };

  drawDivider();

  // Key-value rows
  ctx.fillStyle = '#0f172a';
  for (const row of payload.rows) {
    ctx.textAlign = 'left';
    ctx.font = '13px sans-serif';
    ctx.fillStyle = '#475569';
    ctx.fillText(row.label, pad, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0f172a';
    ctx.font = row.bold ? 'bold 13px sans-serif' : '13px monospace';
    const maxVal = row.value.length > 26 ? `${row.value.slice(0, 25)}…` : row.value;
    ctx.fillText(maxVal, width - pad, y);
    y += lineH + 4;
  }

  if (payload.totalLabel && payload.totalValue) {
    y += 4;
    drawDivider();
    ctx.textAlign = 'left';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillStyle = '#0f172a';
    ctx.fillText(payload.totalLabel, pad, y);
    ctx.textAlign = 'right';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(payload.totalValue, width - pad, y);
    y += 28;
  }

  if (noteLines.length > 0) {
    y += 4;
    drawDivider();
    ctx.textAlign = 'left';
    ctx.font = '12px sans-serif';
    ctx.fillStyle = '#0f172a';
    for (const line of noteLines) {
      ctx.fillText(line, pad, y);
      y += lineH;
    }
    y += 4;
  }

  drawDivider();

  // Real Code-128B Barcode
  const { bars, totalWidth } = encodeCode128B(payload.barcodeValue);
  const bcDrawHeight = 64;
  const scale = Math.min(contentWidth / totalWidth, 1.5);
  const bcDrawWidth = totalWidth * scale;
  const bcStartX = (width - bcDrawWidth) / 2;

  ctx.fillStyle = '#000000';
  for (const bar of bars) {
    ctx.fillRect(bcStartX + bar.x * scale, y, Math.max(1, bar.w * scale), bcDrawHeight);
  }
  y += bcDrawHeight + 8;

  ctx.textAlign = 'center';
  ctx.font = 'bold 12px monospace';
  ctx.fillStyle = '#0f172a';
  ctx.fillText(payload.barcodeValue, width / 2, y);
  y += 22;

  ctx.font = '11px sans-serif';
  ctx.fillStyle = '#475569';
  for (const line of footerLines) {
    ctx.fillText(line, width / 2, y);
    y += 16;
  }

  // Crop final height tightly
  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = width;
  finalCanvas.height = Math.min(canvas.height, y + pad);
  const fCtx = finalCanvas.getContext('2d');
  if (!fCtx) return null;
  fCtx.fillStyle = '#ffffff';
  fCtx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);
  fCtx.drawImage(canvas, 0, 0);

  return new Promise((resolve) => {
    finalCanvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}

export async function downloadLabelPng(payload: PrintableLabelPayload): Promise<boolean> {
  const blob = await renderLabelToPngBlob(payload);
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${payload.kind === 'produk' ? 'label' : 'struk'}-${payload.invoiceNo}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}

export async function shareLabelToPrinterApp(
  payload: PrintableLabelPayload
): Promise<{ ok: boolean; method: 'share' | 'download' | 'cancel'; error?: string }> {
  const blob = await renderLabelToPngBlob(payload);
  if (!blob) {
    return { ok: false, method: 'cancel', error: 'Gagal membuat gambar label untuk dicetak.' };
  }
  const fileName = `${payload.kind === 'produk' ? 'label' : 'struk'}-${payload.invoiceNo}.png`;
  const file = new File([blob], fileName, { type: 'image/png' });

  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
  };

  if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
    try {
      await nav.share({
        title: `${payload.subtitle} - ${payload.invoiceNo}`,
        text: `${payload.invoiceNo} · ${payload.barcodeValue}`,
        files: [file],
      });
      return { ok: true, method: 'share' };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { ok: false, method: 'cancel' };
      }
      // Fall back to download
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { ok: true, method: 'download' };
}
