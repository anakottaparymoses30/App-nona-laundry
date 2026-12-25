import type {
  Machine,
  MembershipCategory,
  Order,
  OrderChannel,
  OrderStatus,
  PaymentMethod,
  ServiceOption,
} from '../types/laundry';

export function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safe);
}

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTimeShort(isoString: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(isoString));
  } catch {
    return '--:--';
  }
}

export function formatDateTime(isoString: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(isoString));
  } catch {
    return '-';
  }
}

export function formatProcessingDuration(
  service?: Pick<ServiceOption, 'category' | 'durationMinutes' | 'processingDurationValue' | 'processingDurationUnit'> | null
): string {
  if (!service) return '-';
  if (
    typeof service.processingDurationValue === 'number' &&
    Number.isFinite(service.processingDurationValue) &&
    service.processingDurationValue > 0 &&
    (service.processingDurationUnit === 'jam' || service.processingDurationUnit === 'hari')
  ) {
    return `${service.processingDurationValue} ${service.processingDurationUnit}`;
  }
  return `${service.durationMinutes} mnt`;
}

export function computeEstimatedFinishIso(
  createdAtIso: string,
  service?: Pick<ServiceOption, 'category' | 'name' | 'durationMinutes' | 'processingDurationValue' | 'processingDurationUnit'> | null
): string {
  const baseMs = Date.parse(createdAtIso);
  const startMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  let addMs = 0;

  if (
    service &&
    typeof service.processingDurationValue === 'number' &&
    Number.isFinite(service.processingDurationValue) &&
    service.processingDurationValue > 0 &&
    (service.processingDurationUnit === 'jam' || service.processingDurationUnit === 'hari')
  ) {
    addMs =
      service.processingDurationUnit === 'hari'
        ? service.processingDurationValue * 24 * 60 * 60 * 1000
        : service.processingDurationValue * 60 * 60 * 1000;
  } else if (service) {
    const lowerName = service.name.toLowerCase();
    const hourMatch = lowerName.match(/(\d+)\s*jam/);
    if (hourMatch) {
      addMs = Number(hourMatch[1]) * 60 * 60 * 1000;
    } else if (service.category === 'drop_off_kiloan') {
      addMs = 48 * 60 * 60 * 1000;
    } else if (service.category === 'drop_off_satuan') {
      addMs = 72 * 60 * 60 * 1000;
    } else {
      addMs = Math.max(5, service.durationMinutes || 35) * 60 * 1000;
    }
  } else {
    addMs = 35 * 60 * 1000;
  }

  return new Date(startMs + addMs).toISOString();
}

export function getOrderEstimatedFinishAt(
  order: Pick<Order, 'status' | 'statusHistory' | 'createdAt' | 'estimatedFinishAt' | 'serviceName'>,
  service?: Pick<ServiceOption, 'category' | 'name' | 'durationMinutes' | 'processingDurationValue' | 'processingDurationUnit'> | null
): string {
  if (order.status === 'Selesai') {
    const doneEntry = order.statusHistory?.find((h) => h.status === 'Selesai');
    if (doneEntry?.timestamp) return doneEntry.timestamp;
  }
  if (order.estimatedFinishAt) return order.estimatedFinishAt;
  if (service) return computeEstimatedFinishIso(order.createdAt, service);
  const lower = (order.serviceName || '').toLowerCase();
  const hourMatch = lower.match(/(\d+)\s*jam/);
  if (hourMatch) {
    return new Date(Date.parse(order.createdAt) + Number(hourMatch[1]) * 60 * 60 * 1000).toISOString();
  }
  return new Date(Date.parse(order.createdAt) + 35 * 60 * 1000).toISOString();
}

export function exportCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (value: string | number) => {
    const str = String(value ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ].join('\n');
  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function getTierFromPoints(points: number): 'Reguler' | 'Silver' | 'Gold' {
  if (points >= 400) return 'Gold';
  if (points >= 150) return 'Silver';
  return 'Reguler';
}

export function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

export function getLast4Digits(phone: string): string {
  const digits = normalizePhoneDigits(phone);
  return digits.slice(-4);
}

export function getNextOrderStatus(order: Pick<Order, 'status' | 'workflowStages'>): OrderStatus | null {
  const stages = order.workflowStages && order.workflowStages.length > 0 ? order.workflowStages : ['Selesai' as OrderStatus];
  const idx = stages.indexOf(order.status);
  if (idx === -1) return stages[0] === order.status ? null : stages[0];
  if (idx >= stages.length - 1) return null;
  return stages[idx + 1];
}

export function getInitialOrderStatus(stages: OrderStatus[], channel: OrderChannel): OrderStatus {
  const safe = stages.length > 0 ? stages : (['Menunggu Diproses', 'Selesai'] as OrderStatus[]);
  if (channel === 'Kurir') return safe[0];
  const inStoreStart = safe.find(
    (st) => st !== 'Menunggu Dijemput' && st !== 'Terjemput'
  );
  return inStoreStart || safe[0];
}

export function getDryerTargetTemp(programName?: string): number {
  const lower = (programName || '').toLowerCase();
  if (lower.includes('low')) return 52;
  if (lower.includes('extra') || lower.includes('heavy') || lower.includes('high') || lower.includes('bedcover')) {
    return 76;
  }
  return 65;
}

export function getDryerThermostatTemp(machine: Pick<Machine, 'type' | 'status' | 'selectedProgramName' | 'thermostatTempC'>): number {
  if (typeof machine.thermostatTempC === 'number' && Number.isFinite(machine.thermostatTempC)) {
    return Math.round(machine.thermostatTempC);
  }
  if (machine.status === 'berjalan') return getDryerTargetTemp(machine.selectedProgramName);
  if (machine.status === 'selesai') return 41;
  if (machine.status === 'siap_start') return 30;
  return 29;
}

export function stepDryerThermostatTemp(machine: Machine, tickCount: number): number {
  const current = getDryerThermostatTemp(machine);
  if (machine.status === 'berjalan') {
    const target = getDryerTargetTemp(machine.selectedProgramName);
    if (current < target) {
      return tickCount % 2 === 0 ? Math.min(target, current + 1) : current;
    }
    if (current > target + 1) {
      return tickCount % 3 === 0 ? current - 1 : current;
    }
    // Slight realistic thermostat oscillation around target (±1°C)
    if (tickCount % 4 === 0) {
      return current <= target ? target + 1 : target - 1;
    }
    return current;
  }
  if (machine.status === 'selesai') {
    // Gradual cool-down toward ambient room temperature
    if (current > 29 && tickCount % 5 === 0) return current - 1;
    return current;
  }
  if (current > 29 && tickCount % 4 === 0) return current - 1;
  if (current < 28 && tickCount % 6 === 0) return current + 1;
  return current;
}

export function calculateTransactionPoints(
  amountPaid: number,
  paymentMethod: PaymentMethod
): number {
  if (
    paymentMethod === 'Dompet Saldo' ||
    paymentMethod === 'Kuota Kiloan' ||
    paymentMethod === 'Voucher'
  ) {
    return 0;
  }
  if (!Number.isFinite(amountPaid) || amountPaid < 10000) return 0;
  return Math.floor(amountPaid / 10000) * 1000;
}

export function getMembershipLabel(category: MembershipCategory): string {
  if (category === 'kiloan') return 'Member Kiloan';
  if (category === 'saldo') return 'Member Top-Up Saldo';
  return 'Reguler (Non-Member)';
}

export function readAndResizeImageFile(
  file: File,
  maxDimension = 900,
  quality = 0.82
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        reject(new Error('File gambar kosong.'));
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(dataUrl);
      img.onload = () => {
        try {
          const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
          const width = Math.max(1, Math.round(img.width * scale));
          const height = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(dataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', quality);
          resolve(compressed || dataUrl);
        } catch {
          resolve(dataUrl);
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}
