import type { IotConnectionMode, Machine, ToruConfig } from '../types/laundry';

export type LanCommandAction = 'ON' | 'OFF' | 'COIN';
export type ResolvedIoTRoute = 'lan' | 'cloud';

export interface LanCoinOptions {
  pulses?: number;
  pulseMs?: number;
  gapMs?: number;
}

export interface LanCommandResult {
  attempted: boolean;
  ok: boolean;
  ackConfirmed?: boolean;
  deviceOnline?: boolean;
  route?: ResolvedIoTRoute;
  commandId?: string;
  url?: string;
  note: string;
}

export interface DeviceIdValidationResult {
  ok: boolean;
  deviceId: string;
  reason?: string;
}

export interface CloudIoTDeviceStatus {
  key: string;
  outletId: string;
  machineId: string;
  deviceId: string;
  localIp?: string;
  rssi?: number;
  relayState?: string;
  internetConnected?: boolean;
  lastHeartbeatAt?: string;
  online: boolean;
  lastSeenAt: string;
  lastAckAt?: string;
  lastRoute?: 'lan' | 'cloud';
}

export interface CloudIoTSyncEvent {
  id: string;
  type:
    | 'command_queued'
    | 'dispatched_gateway'
    | 'command_pulled'
    | 'device_ack'
    | 'device_heartbeat'
    | 'toru_webhook_forward'
    | 'device_registered';
  commandId?: string;
  outletId: string;
  machineId: string;
  deviceId: string;
  relay?: 'washer' | 'dryer' | string;
  action?: LanCommandAction;
  ok: boolean;
  localIp?: string;
  rssi?: number;
  relayState?: string;
  routeLabel?: string;
  message: string;
  createdAt: string;
}

export interface CloudIoTSyncResponse {
  ok: boolean;
  serverTime: string;
  onlineThresholdMs?: number;
  events: CloudIoTSyncEvent[];
  devices: CloudIoTDeviceStatus[];
}

export const IOT_NETWORK_CHECK_INTERVAL_SEC = 60;

export interface AppOriginInfo {
  origin: string;
  hostname: string;
  protocol: string;
  port: string;
  isHttps: boolean;
  isLocalLan: boolean;
}

export function getAppOriginInfo(): AppOriginInfo {
  if (typeof window === 'undefined') {
    return {
      origin: '',
      hostname: '',
      protocol: '',
      port: '',
      isHttps: false,
      isLocalLan: false,
    };
  }
  const { origin, hostname, protocol, port } = window.location;
  const isHttps = protocol === 'https:';
  const isPrivateIpv4 =
    /^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})$/.test(
      hostname
    );
  const isLocalHost =
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.local');
  return {
    origin,
    hostname,
    protocol,
    port: port || (isHttps ? '443' : '80'),
    isHttps,
    isLocalLan: isPrivateIpv4 || isLocalHost,
  };
}

export function resolveIoTRouteMode(toruConfig?: ToruConfig): Exclude<IotConnectionMode, 'auto'> {
  const origin = getAppOriginInfo();
  if (origin.isHttps && !origin.isLocalLan) {
    return 'cloud_relay';
  }
  const mode = toruConfig?.connectionMode || 'auto';
  if (mode === 'lan_direct') return 'lan_direct';
  if (mode === 'cloud_relay') return 'cloud_relay';
  const driver = toruConfig?.toruDriver || 'toru_webhook';
  if (
    driver === 'cloud_relay' ||
    driver === 'static_port_forward' ||
    driver === 'toru_webhook'
  ) {
    return 'cloud_relay';
  }
  return origin.isLocalLan && !origin.isHttps ? 'lan_direct' : 'cloud_relay';
}

export function validateMachineDeviceId(
  machine: Pick<Machine, 'id' | 'name' | 'type' | 'toruDeviceId'>,
  allMachines?: Array<Pick<Machine, 'id' | 'name' | 'type' | 'toruDeviceId'>>
): DeviceIdValidationResult {
  const deviceId = (machine.toruDeviceId || '').trim();
  if (!deviceId) {
    return {
      ok: false,
      deviceId: '',
      reason: `Pengiriman sinyal dibatalkan: mesin ${machine.id} belum didaftarkan ID Perangkat IoT-nya.`,
    };
  }

  if (allMachines && allMachines.length > 0) {
    const normalized = deviceId.toLowerCase();
    const conflict = allMachines.find(
      (other) =>
        other.id !== machine.id &&
        other.type === machine.type &&
        (other.toruDeviceId || '').trim().toLowerCase() === normalized
    );
    if (conflict) {
      const typeLabel = machine.type === 'washer' ? 'Washer' : 'Dryer';
      return {
        ok: false,
        deviceId,
        reason: `Konflik ID Perangkat "${deviceId}" pada jenis ${typeLabel} (${machine.id} dan ${conflict.id}). 1 ID Perangkat hanya bisa dipakai bersama oleh 1 Washer + 1 Dryer.`,
      };
    }
  }

  return { ok: true, deviceId };
}

export function extractMachineNumberKey(
  machine: Pick<Machine, 'id' | 'name' | 'toruMachineNumber'>
): string | null {
  const idMatch = machine.id.trim().match(/(\d+)\s*$/);
  if (idMatch) {
    return String(Number(idMatch[1]));
  }
  const numFieldMatch = (machine.toruMachineNumber || '').trim().match(/(\d+)/);
  if (numFieldMatch) {
    return String(Number(numFieldMatch[1]));
  }
  const nameMatch = machine.name.trim().match(/(\d+)\s*$/);
  if (nameMatch) {
    return String(Number(nameMatch[1]));
  }
  return null;
}

export function findPairedMachineByNumber<
  T extends Pick<Machine, 'id' | 'name' | 'type' | 'outletId' | 'toruMachineNumber'>
>(
  target: Pick<Machine, 'id' | 'name' | 'type' | 'outletId' | 'toruMachineNumber'>,
  machines: T[],
  partnerType: 'washer' | 'dryer' = target.type === 'washer' ? 'dryer' : 'washer'
): T | undefined {
  const numKey = extractMachineNumberKey(target);
  if (!numKey) return undefined;
  const targetOutlet = target.outletId || 'out-1';

  const sameOutletMatch = machines.find(
    (other) =>
      other.id !== target.id &&
      other.type === partnerType &&
      (other.outletId || 'out-1') === targetOutlet &&
      extractMachineNumberKey(other) === numKey
  );
  if (sameOutletMatch) return sameOutletMatch;

  if (!target.outletId) {
    return machines.find(
      (other) =>
        other.id !== target.id &&
        other.type === partnerType &&
        extractMachineNumberKey(other) === numKey
    );
  }
  return undefined;
}

export function syncWasherNetworkToMatchingDryers<T extends Machine>(
  machines: T[],
  options?: { fillMissingOnly?: boolean }
): T[] {
  const fillMissingOnly = options?.fillMissingOnly ?? false;
  const pairedWasherByDryerId = new Map<string, T>();

  for (const m of machines) {
    if (m.type !== 'washer') continue;
    const pairedDryer = findPairedMachineByNumber(m, machines, 'dryer');
    if (pairedDryer) {
      pairedWasherByDryerId.set(pairedDryer.id, m);
    }
  }

  if (pairedWasherByDryerId.size === 0) return machines;

  return machines.map((m) => {
    if (m.type !== 'dryer') return m;
    const washer = pairedWasherByDryerId.get(m.id);
    if (!washer) return m;

    const wDeviceId = washer.toruDeviceId?.trim() || undefined;
    const wMac = washer.macAddress?.trim() || undefined;
    const wIp = washer.lanIp?.trim() || undefined;
    const wPort = washer.lanPort?.trim() || undefined;

    if (fillMissingOnly) {
      const nextDeviceId = m.toruDeviceId?.trim() || wDeviceId;
      const nextMac = m.macAddress?.trim() || wMac;
      const nextIp = m.lanIp?.trim() || wIp;
      const nextPort = m.lanPort?.trim() || wPort;
      if (
        nextDeviceId === m.toruDeviceId &&
        nextMac === m.macAddress &&
        nextIp === m.lanIp &&
        nextPort === m.lanPort
      ) {
        return m;
      }
      return {
        ...m,
        toruDeviceId: nextDeviceId,
        macAddress: nextMac,
        lanIp: nextIp,
        lanPort: nextPort,
      };
    }

    return {
      ...m,
      toruDeviceId: wDeviceId,
      macAddress: wMac,
      lanIp: wIp,
      lanPort: wPort ?? m.lanPort,
    };
  });
}

const DEFAULT_START_PATH = '/relay/start?id={id}&relay={relay}';
const DEFAULT_STOP_PATH = '/relay/off?id={id}&relay={relay}';
const DEFAULT_COIN_PATH = '/relay/coin?id={id}&relay={relay}&pulses={pulses}&ms={pulse_ms}&gap={gap_ms}';

function buildNormalizedRelativePath(
  machine: Pick<
    Machine,
    | 'id'
    | 'type'
    | 'toruDeviceId'
    | 'lanStartPath'
    | 'lanStopPath'
    | 'lanCoinPath'
    | 'coinDefaultPulses'
    | 'coinPulseMs'
    | 'coinGapMs'
  >,
  action: LanCommandAction,
  coinOpts?: LanCoinOptions
): string | null {
  const rawDeviceId = (machine.toruDeviceId || '').trim();
  if (!rawDeviceId) return null;

  const rawPath =
    action === 'ON'
      ? machine.lanStartPath?.trim() || DEFAULT_START_PATH
      : action === 'OFF'
      ? machine.lanStopPath?.trim() || DEFAULT_STOP_PATH
      : machine.lanCoinPath?.trim() || DEFAULT_COIN_PATH;

  const normalizedPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const deviceId = encodeURIComponent(rawDeviceId);
  const pulsesNum = Math.max(1, Math.round(coinOpts?.pulses ?? machine.coinDefaultPulses ?? 1));
  const pulseMsNum = Math.max(20, Math.round(coinOpts?.pulseMs ?? machine.coinPulseMs ?? 100));
  const gapMsNum = Math.max(20, Math.round(coinOpts?.gapMs ?? machine.coinGapMs ?? 100));
  const pulses = String(pulsesNum);
  const pulseMs = String(pulseMsNum);
  const gapMs = String(gapMsNum);
  return normalizedPath
    .replace(/\{id\}/gi, deviceId)
    .replace(/\{relay\}/gi, machine.type)
    .replace(/\{pulses\}/gi, pulses)
    .replace(/\{pulse_ms\}/gi, pulseMs)
    .replace(/\{gap_ms\}/gi, gapMs);
}

export function buildLanCommandUrl(
  machine: Pick<
    Machine,
    | 'id'
    | 'type'
    | 'toruDeviceId'
    | 'lanIp'
    | 'lanPort'
    | 'lanStartPath'
    | 'lanStopPath'
    | 'lanCoinPath'
    | 'coinDefaultPulses'
    | 'coinPulseMs'
    | 'coinGapMs'
  >,
  action: LanCommandAction,
  coinOpts?: LanCoinOptions
): string | null {
  const rawHost = (machine.lanIp || '').trim();
  if (!rawHost) return null;

  const finalPath = buildNormalizedRelativePath(machine, action, coinOpts);
  if (!finalPath) return null;

  let protocol = 'http:';
  let hostPart = rawHost;
  if (/^https?:\/\//i.test(rawHost)) {
    try {
      const parsed = new URL(rawHost);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      protocol = parsed.protocol;
      hostPart = parsed.host;
    } catch {
      return null;
    }
  } else if (rawHost.includes('://')) {
    return null;
  }

  const cleanHost = hostPart.replace(/\/+$/, '');
  const port = (machine.lanPort || '').trim();
  const hasPortInHost = /:\d+$/.test(cleanHost);
  const hostWithPort =
    !hasPortInHost && port && port !== '80' && /^\d+$/.test(port)
      ? `${cleanHost}:${port}`
      : cleanHost;

  const candidate = `${protocol}//${hostWithPort}${finalPath}`;
  try {
    const validated = new URL(candidate);
    if (validated.protocol !== 'http:' && validated.protocol !== 'https:') return null;
    return validated.toString();
  } catch {
    return null;
  }
}

export async function sendLanHardwareCommand(
  machine: Machine,
  action: LanCommandAction,
  coinOpts?: LanCoinOptions,
  allMachines?: Machine[]
): Promise<LanCommandResult> {
  const validation = validateMachineDeviceId(machine, allMachines);
  if (!validation.ok) {
    return {
      attempted: false,
      ok: false,
      route: 'lan',
      note: validation.reason || 'ID Perangkat tidak valid.',
    };
  }

  const url = buildLanCommandUrl(machine, action, coinOpts);
  if (!url) {
    return {
      attempted: false,
      ok: false,
      route: 'lan',
      note: 'IP Wi-Fi LAN belum diatur.',
    };
  }

  const isHttpsPage =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  const isHttpTarget = url.startsWith('http://');
  const method = machine.lanMethod || 'GET';
  const pulses = Math.max(1, Math.round(coinOpts?.pulses ?? machine.coinDefaultPulses ?? 1));
  const pulseMs = Math.max(20, Math.round(coinOpts?.pulseMs ?? machine.coinPulseMs ?? 100));
  const gapMs = Math.max(20, Math.round(coinOpts?.gapMs ?? machine.coinGapMs ?? 100));

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 3500);

  try {
    const response = await fetch(url, {
      method,
      mode: 'cors',
      cache: 'no-store',
      signal: controller.signal,
      ...(method === 'POST'
        ? {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: validation.deviceId,
              deviceId: validation.deviceId,
              machineId: machine.id,
              relay: machine.type,
              action,
              origin: typeof window !== 'undefined' ? window.location.origin : undefined,
              ...(action === 'COIN' ? { pulses, pulseMs, gapMs } : {}),
            }),
          }
        : {}),
    });

    const data = (await response.json().catch(() => ({}))) as Record<string, unknown> & {
      ok?: boolean;
      error?: string;
      deviceId?: string;
    };

    if (!response.ok || data.ok === false) {
      return {
        attempted: true,
        ok: false,
        ackConfirmed: false,
        route: 'lan',
        url,
        note: `Wi-Fi LAN menolak perintah (HTTP ${response.status}${
          data.error ? `: ${data.error}` : ''
        }).`,
      };
    }

    return {
      attempted: true,
      ok: true,
      ackConfirmed: true,
      route: 'lan',
      url,
      note: `Sinyal balik Wi-Fi LAN diterima (ID ${data.deviceId || validation.deviceId} · ${
        machine.lanIp
      }): ${action === 'COIN' ? `${pulses} pulsa koin` : action} → modul ${machine.type} OK.`,
    };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    if (isAbort) {
      return {
        attempted: true,
        ok: false,
        route: 'lan',
        url,
        note: `Timeout menghubungi LAN ${url} (tidak satu subnet Wi-Fi).`,
      };
    }
    if (isHttpsPage && isHttpTarget) {
      return {
        attempted: true,
        ok: false,
        route: 'lan',
        url,
        note: `Browser memblokir HTTPS → HTTP lokal (${url}) walau di Wi-Fi yang sama (aturan keamanan Mixed Content). Gunakan mode Cloud Relay agar perangkat menghubungi server HTTPS secara langsung.`,
      };
    }
    return {
      attempted: true,
      ok: false,
      route: 'lan',
      url,
      note: `Gagal langsung ke LAN ${url}. Pastikan IP benar, perangkat IoT terhubung ke Wi-Fi, dan router tidak mengaktifkan AP Isolation.`,
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

function resolveCloudBaseUrl(toruConfig?: ToruConfig): string {
  const custom = toruConfig?.cloudServerUrl?.trim().replace(/\/+$/, '');
  if (custom && /^https?:\/\//i.test(custom)) {
    if (typeof window !== 'undefined' && window.location?.origin === custom) {
      return '';
    }
    return custom;
  }
  return '';
}

export async function sendCloudHardwareCommand(
  machine: Machine,
  action: LanCommandAction,
  toruConfig?: ToruConfig,
  outletId?: string,
  coinOpts?: LanCoinOptions,
  allMachines?: Machine[]
): Promise<LanCommandResult> {
  const validation = validateMachineDeviceId(machine, allMachines);
  if (!validation.ok) {
    return {
      attempted: false,
      ok: false,
      route: 'cloud',
      note: validation.reason || 'ID Perangkat tidak valid.',
    };
  }

  const cloudBase = resolveCloudBaseUrl(toruConfig);
  const endpoint = `${cloudBase}/api/iot/command`;
  const resolvedOutletId = outletId || machine.outletId || toruConfig?.outletId || 'out-1';
  const pulses = Math.max(1, Math.round(coinOpts?.pulses ?? machine.coinDefaultPulses ?? 1));
  const pulseMs = Math.max(20, Math.round(coinOpts?.pulseMs ?? machine.coinPulseMs ?? 100));
  const gapMs = Math.max(20, Math.round(coinOpts?.gapMs ?? machine.coinGapMs ?? 100));
  const path = buildNormalizedRelativePath(machine, action, coinOpts) || '/relay/start';
  const originInfo = getAppOriginInfo();
  const routeLabel = originInfo.isLocalLan
    ? 'HP → Cloud Server → Router → IoT'
    : 'HP (Seluler/Wi-Fi Luar) → Cloud Server → Router → IoT';

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(toruConfig?.cloudToken?.trim()
          ? { 'x-iot-token': toruConfig.cloudToken.trim() }
          : {}),
      },
      signal: controller.signal,
      body: JSON.stringify({
        outletId: resolvedOutletId,
        machineId: machine.id,
        deviceId: validation.deviceId,
        macAddress: machine.macAddress?.trim() || undefined,
        relay: machine.type,
        action,
        minutes:
          machine.type === 'dryer'
            ? Math.max(1, Math.round((machine.durationSeconds || 2700) / 60))
            : undefined,
        targetLanIp: machine.lanIp?.trim() || undefined,
        targetPort: machine.lanPort?.trim() || '80',
        lanMethod: machine.lanMethod || 'GET',
        path,
        pulses: action === 'COIN' ? pulses : undefined,
        pulseMs: action === 'COIN' ? pulseMs : undefined,
        gapMs: action === 'COIN' ? gapMs : undefined,
        toruDriver: toruConfig?.toruDriver || 'toru_webhook',
        toruWebhookUrl: toruConfig?.webhookUrl?.trim() || undefined,
        toruAuthType: toruConfig?.toruAuthType || 'basic',
        apiKey: toruConfig?.apiKey?.trim() || undefined,
        apiSecret: toruConfig?.apiSecret?.trim() || undefined,
        toruMachineNumber: machine.toruMachineNumber?.trim() || undefined,
        toruChannelIp: machine.toruChannelIp?.trim() || undefined,
        tunnelUrl: toruConfig?.tunnelUrl?.trim() || undefined,
        routerGatewayUrl: toruConfig?.routerGatewayUrl?.trim() || undefined,
        staticPublicIp: toruConfig?.staticPublicIp?.trim() || undefined,
        staticForwardPort: toruConfig?.staticForwardPort?.trim() || undefined,
        staticProtocol: toruConfig?.staticProtocol || 'http',
        token: toruConfig?.cloudToken?.trim() || undefined,
        routeLabel,
      }),
    });

    const data = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      commandId?: string;
      status?: string;
      deviceOnline?: boolean;
      note?: string;
      error?: string;
    };

    if (!response.ok || !data.ok) {
      return {
        attempted: true,
        ok: false,
        ackConfirmed: false,
        route: 'cloud',
        commandId: data.commandId,
        url: endpoint,
        note:
          data.error ||
          data.note ||
          `Cloud Server gagal memproses perintah (HTTP ${response.status}).`,
      };
    }

    const ackConfirmed = data.status === 'acked';
    return {
      attempted: true,
      ok: true,
      ackConfirmed,
      deviceOnline: typeof data.deviceOnline === 'boolean' ? data.deviceOnline : undefined,
      route: 'cloud',
      commandId: data.commandId,
      url: endpoint,
      note:
        data.note ||
        `Cloud Relay (${routeLabel} · ID Perangkat ${validation.deviceId}) mengirim ${action}. Menunggu ACK.`,
    };
  } catch {
    return {
      attempted: true,
      ok: false,
      route: 'cloud',
      url: endpoint,
      note: `Gagal menghubungi Cloud Server (${endpoint || window.location.origin}). Periksa koneksi internet HP.`,
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export interface ToruTestResult {
  ok: boolean;
  statusCode?: number;
  online?: boolean;
  deviceName?: string;
  note: string;
}

export async function testToruConnection(
  toruConfig?: ToruConfig,
  machine?: Pick<
    Machine,
    'id' | 'toruDeviceId' | 'macAddress' | 'toruMachineNumber' | 'toruChannelIp' | 'lanIp' | 'lanPort'
  >
): Promise<ToruTestResult> {
  const cloudBase = resolveCloudBaseUrl(toruConfig);
  const endpoint = `${cloudBase}/api/iot/toru/test`;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(toruConfig?.cloudToken?.trim()
          ? { 'x-iot-token': toruConfig.cloudToken.trim() }
          : {}),
      },
      signal: controller.signal,
      body: JSON.stringify({
        driver: toruConfig?.toruDriver || 'toru_webhook',
        webhookUrl: toruConfig?.webhookUrl?.trim() || '',
        outletId: toruConfig?.outletId?.trim() || 'out-1',
        authType: toruConfig?.toruAuthType || 'basic',
        apiKey: toruConfig?.apiKey?.trim() || undefined,
        apiSecret: toruConfig?.apiSecret?.trim() || undefined,
        deviceId: machine?.toruDeviceId?.trim() || '',
        macAddress: machine?.macAddress?.trim() || undefined,
        targetLanIp: machine?.lanIp?.trim() || undefined,
        targetPort: machine?.lanPort?.trim() || undefined,
        machineNumber: machine?.toruMachineNumber?.trim() || undefined,
        channelIp: machine?.toruChannelIp?.trim() || undefined,
        tunnelUrl: toruConfig?.tunnelUrl?.trim() || undefined,
        routerGatewayUrl: toruConfig?.routerGatewayUrl?.trim() || undefined,
        staticPublicIp: toruConfig?.staticPublicIp?.trim() || undefined,
        staticForwardPort: toruConfig?.staticForwardPort?.trim() || undefined,
        staticProtocol: toruConfig?.staticProtocol || 'http',
        cloudToken: toruConfig?.cloudToken?.trim() || undefined,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      statusCode?: number;
      online?: boolean;
      deviceName?: string;
      note?: string;
    };
    return {
      ok: Boolean(data.ok),
      statusCode: data.statusCode,
      online: data.online,
      deviceName: data.deviceName,
      note: data.note || `Server merespons HTTP ${res.status}.`,
    };
  } catch {
    return {
      ok: false,
      note: 'Gagal menghubungi server tes koneksi Device IoT.',
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function sendHybridIoTCommand(
  machine: Machine,
  action: LanCommandAction,
  toruConfig?: ToruConfig,
  outletId?: string,
  coinOpts?: LanCoinOptions,
  allMachines?: Machine[]
): Promise<LanCommandResult> {
  const validation = validateMachineDeviceId(machine, allMachines);
  if (!validation.ok) {
    return {
      attempted: false,
      ok: false,
      note: validation.reason || 'ID Perangkat belum terdaftar.',
    };
  }

  const origin = getAppOriginInfo();
  const canAttemptDirectLan = !(origin.isHttps && !origin.isLocalLan);
  const hasToruId = Boolean(machine.toruDeviceId?.trim());
  const driver = toruConfig?.toruDriver || 'toru_webhook';
  const isCloudDriver =
    driver === 'cloud_relay' ||
    driver === 'static_port_forward' ||
    driver === 'toru_webhook';

  if (
    canAttemptDirectLan &&
    !hasToruId &&
    !isCloudDriver &&
    toruConfig?.connectionMode === 'lan_direct' &&
    Boolean(machine.lanIp?.trim())
  ) {
    const lanResult = await sendLanHardwareCommand(machine, action, coinOpts, allMachines);
    if (lanResult.ok) {
      return lanResult;
    }
    const cloudFallback = await sendCloudHardwareCommand(
      machine,
      action,
      toruConfig,
      outletId,
      coinOpts,
      allMachines
    );
    return {
      ...cloudFallback,
      note: `${lanResult.note} Beralih otomatis ke Cloud: ${cloudFallback.note}`,
    };
  }

  return sendCloudHardwareCommand(machine, action, toruConfig, outletId, coinOpts, allMachines);
}

export async function fetchIoTSyncState(
  toruConfig?: ToruConfig,
  outletId?: string,
  since?: string
): Promise<CloudIoTSyncResponse | null> {
  if (typeof window === 'undefined') return null;
  const cloudBase = resolveCloudBaseUrl(toruConfig);
  const params = new URLSearchParams();
  if (outletId) params.set('outletId', outletId);
  if (since) params.set('since', since);
  const url = `${cloudBase}/api/iot/events${params.toString() ? `?${params.toString()}` : ''}`;

  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as CloudIoTSyncResponse;
    if (!data || !data.ok) return null;
    return {
      ...data,
      serverTime: data.serverTime || new Date().toISOString(),
      events: Array.isArray(data.events) ? data.events : [],
      devices: Array.isArray(data.devices) ? data.devices : [],
    };
  } catch {
    return null;
  }
}

export interface IoTHeartbeatResult {
  ok: boolean;
  online: boolean;
  checkedAt: string;
  serverTime?: string;
  latencyMs?: number;
  note: string;
}

export async function sendIoTDeviceHeartbeat(
  machine: Pick<
    Machine,
    'id' | 'toruDeviceId' | 'macAddress' | 'lanIp' | 'relayState'
  >,
  toruConfig?: ToruConfig,
  options?: {
    internetConnected?: boolean;
    timeoutMs?: number;
    outletId?: string;
  }
): Promise<IoTHeartbeatResult> {
  const checkedAt = new Date().toISOString();
  const deviceId =
    machine.toruDeviceId?.trim() || machine.macAddress?.trim() || machine.id;
  const browserOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const reportedOnline =
    options?.internetConnected !== undefined
      ? options.internetConnected && browserOnline
      : browserOnline;

  const cloudBase = resolveCloudBaseUrl(toruConfig);
  const endpoint = `${cloudBase}/api/iot/heartbeat`;
  const timeoutMs = Math.min(20000, Math.max(2000, options?.timeoutMs ?? 8000));
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        outletId: options?.outletId || toruConfig?.outletId || 'out-1',
        machineId: machine.id,
        deviceId,
        macAddress: machine.macAddress?.trim() || undefined,
        localIp: machine.lanIp?.trim() || undefined,
        relayState: machine.relayState || undefined,
        internetConnected: reportedOnline,
        token: toruConfig?.cloudToken?.trim() || undefined,
      }),
    });
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      online?: boolean;
      serverTime?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        online: false,
        checkedAt,
        latencyMs,
        note: data.error || `Gagal kirim sinyal ke aplikasi (HTTP ${res.status}).`,
      };
    }
    const online = Boolean(reportedOnline && data.online !== false);
    return {
      ok: true,
      online,
      checkedAt,
      serverTime: data.serverTime || checkedAt,
      latencyMs,
      note: online
        ? `Tersambung ke internet · sinyal terkirim (${latencyMs} ms).`
        : 'Perangkat Offline (Wi-Fi/Internet terputus).',
    };
  } catch {
    return {
      ok: false,
      online: false,
      checkedAt,
      note: !browserOnline
        ? 'Tidak ada koneksi internet pada perangkat.'
        : 'Gagal menghubungi server aplikasi (Offline).',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function sendOutletIoTHeartbeatBatch(
  machines: Array<
    Pick<Machine, 'id' | 'toruDeviceId' | 'macAddress' | 'lanIp' | 'relayState' | 'toruActive'>
  >,
  toruConfig?: ToruConfig,
  options?: {
    outletId?: string;
    timeoutMs?: number;
  }
): Promise<{ ok: boolean; online: boolean; devices: CloudIoTDeviceStatus[]; serverTime?: string }> {
  const browserOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  if (!browserOnline) {
    return { ok: false, online: false, devices: [] };
  }

  const cloudBase = resolveCloudBaseUrl(toruConfig);
  const endpoint = `${cloudBase}/api/iot/heartbeat/batch`;
  const timeoutMs = Math.min(20000, Math.max(2000, options?.timeoutMs ?? 8000));
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        outletId: options?.outletId || toruConfig?.outletId || 'out-1',
        token: toruConfig?.cloudToken?.trim() || undefined,
        devices: machines.map((m) => ({
          machineId: m.id,
          deviceId: m.toruDeviceId?.trim() || m.macAddress?.trim() || m.id,
          macAddress: m.macAddress?.trim() || undefined,
          localIp: m.lanIp?.trim() || undefined,
          relayState: m.relayState || undefined,
          internetConnected: m.toruActive !== false && browserOnline,
        })),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      devices?: CloudIoTDeviceStatus[];
      serverTime?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, online: false, devices: [] };
    }
    return {
      ok: true,
      online: true,
      devices: Array.isArray(data.devices) ? data.devices : [],
      serverTime: data.serverTime,
    };
  } catch {
    return { ok: false, online: false, devices: [] };
  } finally {
    window.clearTimeout(timer);
  }
}
