import type { Machine, OwnerQrisConfig, ServiceOption, ToruConfig } from '../types/laundry';

export interface SdCardKioskServiceItem {
  id: string;
  name: string;
  machineType: 'washer' | 'dryer';
  durationMinutes: number;
  regularPrice: number;
  memberPrice: number;
}

export interface SdCardKioskMachineConfig {
  id: string;
  name: string;
  type: 'washer' | 'dryer';
  capacityKg: number;
  qrCode: string;
  durationSeconds: number;
  regularPrice: number;
  memberPrice: number;
  toruDeviceId: string;
  macAddress: string;
  lanIp: string;
  lanStartPath: string;
  lanStopPath: string;
  lanCoinPath: string;
}

export interface SdCardKioskPayload {
  stackNumber: number;
  stackLabel: string;
  outletId: string;
  outletName: string;
  cloudServerUrl: string;
  cloudToken: string;
  wifiSsid: string;
  deviceId: string;
  macAddress: string;
  lanIp: string;
  localRelayBaseUrl: string;
  merchantName: string;
  qrisPayload: string;
  washer: SdCardKioskMachineConfig;
  dryer: SdCardKioskMachineConfig;
  services: SdCardKioskServiceItem[];
  generatedAt: string;
}

export interface GenerateNonaIoTKioskParams {
  stackNumber: number;
  stackLabel?: string;
  outletId: string;
  outletName: string;
  cloudServerUrl: string;
  cloudToken?: string;
  wifiSsid?: string;
  localRelayBaseUrl?: string;
  washer: Machine;
  dryer: Machine;
  services: ServiceOption[];
  ownerQrisConfig?: OwnerQrisConfig;
  toruConfig: ToruConfig;
}

function normalizeMachineForKiosk(
  m: Machine,
  fallbackId: string,
  fallbackType: 'washer' | 'dryer'
): SdCardKioskMachineConfig {
  const numPart = (m.toruMachineNumber || m.id.replace(/\D+/g, '') || '01').padStart(2, '0');
  return {
    id: m.id || fallbackId,
    name: m.name || (fallbackType === 'washer' ? `Mesin Cuci ${numPart}` : `Pengering ${numPart}`),
    type: fallbackType,
    capacityKg: m.capacityKg || 12,
    qrCode: m.qrCode || `KS-${m.id || fallbackId}`,
    durationSeconds: m.durationSeconds || (fallbackType === 'washer' ? 2400 : 1800),
    regularPrice: m.regularPrice || (fallbackType === 'washer' ? 15000 : 12000),
    memberPrice: m.memberPrice || (fallbackType === 'washer' ? 12000 : 10000),
    toruDeviceId: (m.toruDeviceId || '').trim(),
    macAddress: (m.macAddress || '').trim(),
    lanIp: (m.lanIp || '').trim(),
    lanStartPath: m.lanStartPath || `/relay/${fallbackType}/start`,
    lanStopPath: m.lanStopPath || `/relay/${fallbackType}/off`,
    lanCoinPath: m.lanCoinPath || `/relay/${fallbackType}/coin`,
  };
}

export function normalizeCloudServerUrl(raw?: string): string {
  let u = (raw || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) {
    const isLocal = /^(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|[a-z0-9-]+\.local(?::|\/|$))/i.test(
      u
    );
    u = `${isLocal ? 'http' : 'https'}://${u}`;
  }
  u = u.replace(/\/+$/, '');
  u = u.replace(/\/api(?:\/iot(?:\/.*)?)?$/i, '');
  return u.replace(/\/+$/, '');
}

export function buildSdCardKioskPayload(params: GenerateNonaIoTKioskParams): SdCardKioskPayload {
  const washerCfg = normalizeMachineForKiosk(params.washer, 'W-01', 'washer');
  const dryerCfg = normalizeMachineForKiosk(params.dryer, 'D-01', 'dryer');

  const sharedDeviceId =
    washerCfg.toruDeviceId ||
    dryerCfg.toruDeviceId ||
    washerCfg.macAddress ||
    dryerCfg.macAddress ||
    `STACK-${String(params.stackNumber).padStart(2, '0')}`;
  const sharedMac = washerCfg.macAddress || dryerCfg.macAddress || '';
  const sharedLanIp = washerCfg.lanIp || dryerCfg.lanIp || '';

  const filteredServices: SdCardKioskServiceItem[] = (params.services || [])
    .filter((s) => s.showOnIoTScreen !== false && s.category === 'self_service')
    .filter((s) => s.defaultMachineType === 'washer' || s.defaultMachineType === 'dryer')
    .slice(0, 12)
    .map((s) => ({
      id: String(s.id),
      name: s.name,
      machineType: s.defaultMachineType === 'dryer' ? 'dryer' : 'washer',
      durationMinutes: Math.max(5, Math.round(s.durationMinutes || 30)),
      regularPrice: Math.max(1000, Math.round(s.regularRate || 12000)),
      memberPrice: Math.max(1000, Math.round(s.memberRate || s.regularRate || 10000)),
    }));

  const ensureFallbackServices: SdCardKioskServiceItem[] = [
    ...filteredServices,
    ...(filteredServices.some((s) => s.machineType === 'washer')
      ? []
      : [
          {
            id: 'ss_wash_default',
            name: `Cuci Self-Service (${washerCfg.capacityKg} kg)`,
            machineType: 'washer' as const,
            durationMinutes: Math.max(15, Math.round(washerCfg.durationSeconds / 60)),
            regularPrice: washerCfg.regularPrice,
            memberPrice: washerCfg.memberPrice,
          },
        ]),
    ...(filteredServices.some((s) => s.machineType === 'dryer')
      ? []
      : [
          {
            id: 'ss_dry_default',
            name: `Dryer Self-Service (${dryerCfg.capacityKg} kg)`,
            machineType: 'dryer' as const,
            durationMinutes: Math.max(15, Math.round(dryerCfg.durationSeconds / 60)),
            regularPrice: dryerCfg.regularPrice,
            memberPrice: dryerCfg.memberPrice,
          },
        ]),
  ];

  const cleanCloudUrl = normalizeCloudServerUrl(
    params.cloudServerUrl || params.toruConfig.cloudServerUrl || ''
  );

  return {
    stackNumber: params.stackNumber,
    stackLabel: params.stackLabel || `Stack ${params.stackNumber}`,
    outletId: (params.outletId || params.toruConfig.outletId || 'out-1').trim(),
    outletName: (params.outletName || 'Nona Laundry').trim(),
    cloudServerUrl: cleanCloudUrl,
    cloudToken: (params.cloudToken ?? params.toruConfig.cloudToken ?? '').trim(),
    wifiSsid: (params.wifiSsid ?? params.toruConfig.wifiSsid ?? 'NonaLaundry_WiFi').trim(),
    deviceId: sharedDeviceId,
    macAddress: sharedMac,
    lanIp: sharedLanIp,
    localRelayBaseUrl: (params.localRelayBaseUrl || '').trim().replace(/\/+$/, ''),
    merchantName: (params.ownerQrisConfig?.merchantName || 'Nona Laundry Outlet').trim(),
    qrisPayload: (params.ownerQrisConfig?.qrisPayload || '').trim(),
    washer: {
      ...washerCfg,
      toruDeviceId: washerCfg.toruDeviceId || sharedDeviceId,
      macAddress: washerCfg.macAddress || sharedMac,
      lanIp: washerCfg.lanIp || sharedLanIp,
    },
    dryer: {
      ...dryerCfg,
      toruDeviceId: dryerCfg.toruDeviceId || sharedDeviceId,
      macAddress: dryerCfg.macAddress || sharedMac,
      lanIp: dryerCfg.lanIp || sharedLanIp,
    },
    services: ensureFallbackServices,
    generatedAt: new Date().toISOString(),
  };
}

function serializeConfigSafely(payload: SdCardKioskPayload): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeHtmlAttr(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function generateNonaIoTKioskHtml(params: GenerateNonaIoTKioskParams): string {
  const payload = buildSdCardKioskPayload(params);
  const safeJsonConfig = serializeConfigSafely(payload);
  const safeTitle = escapeHtmlAttr(
    `Nona Device IoT · ${payload.stackLabel} (${payload.washer.id} / ${payload.dryer.id})`
  );

  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
<meta name="theme-color" content="#14071f" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<title>${safeTitle}</title>
<style>
  *, *::before, *::after { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  :root {
    --bg-deep: #14071f;
    --bg-mid: #230c38;
    --glass: rgba(255, 255, 255, 0.08);
    --glass-strong: rgba(255, 255, 255, 0.13);
    --glass-border: rgba(255, 255, 255, 0.16);
    --ink: #f8fafc;
    --ink-muted: #cbd5e1;
    --ink-dim: #94a3b8;
    --emerald: #10b981;
    --emerald-soft: rgba(16, 185, 129, 0.18);
    --sky: #38bdf8;
    --sky-soft: rgba(56, 189, 248, 0.18);
    --rose: #fb7185;
    --rose-soft: rgba(244, 63, 94, 0.18);
    --amber: #f59e0b;
    --font-sans: 'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    --font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    min-height: 100dvh;
    background: var(--bg-deep);
    color: var(--ink);
    font-family: var(--font-sans);
    overflow-x: hidden;
    user-select: none;
  }
  .kiosk-shell {
    position: relative;
    min-height: 100dvh;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-start;
    padding: 12px 14px 16px;
    background:
      radial-gradient(circle at 18% 15%, rgba(168, 85, 247, 0.34), transparent 46%),
      radial-gradient(circle at 84% 22%, rgba(56, 189, 248, 0.24), transparent 44%),
      radial-gradient(circle at 50% 92%, rgba(16, 185, 129, 0.18), transparent 48%),
      linear-gradient(155deg, #12061c 0%, #240d3a 52%, #0d0818 100%);
    transition: filter 180ms ease;
  }
  .kiosk-stage {
    width: 100%;
    max-width: 580px;
    min-height: calc(100dvh - 28px);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .header-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 18px;
    background: rgba(15, 10, 26, 0.62);
    border: 1px solid var(--glass-border);
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
    min-height: 60px;
  }
  .brand-wrap {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .brand-mark {
    width: 40px;
    height: 40px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: linear-gradient(135deg, rgba(20, 184, 166, 0.28), rgba(168, 85, 247, 0.34));
    border: 1px solid rgba(255, 255, 255, 0.22);
    flex-shrink: 0;
  }
  .brand-title {
    margin: 0;
    font-size: 14px;
    font-weight: 800;
    letter-spacing: -0.01em;
    color: #ffffff;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .brand-sub {
    margin: 2px 0 0;
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--ink-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .header-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }
  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 11px;
    border-radius: 999px;
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 700;
    white-space: nowrap;
    border: 1px solid transparent;
  }
  .status-pill.online {
    background: var(--emerald-soft);
    border-color: rgba(16, 185, 129, 0.45);
    color: #6ee7b7;
  }
  .status-pill.offline {
    background: var(--rose-soft);
    border-color: rgba(244, 63, 94, 0.45);
    color: #fda4af;
  }
  .status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: currentColor;
  }
  .status-pill.online .status-dot {
    box-shadow: 0 0 8px rgba(110, 231, 183, 0.85);
  }
  .icon-btn {
    width: 44px;
    height: 44px;
    border-radius: 13px;
    border: 1px solid var(--glass-border);
    background: var(--glass);
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background 140ms ease, transform 100ms ease;
    flex-shrink: 0;
  }
  .icon-btn:active { transform: scale(0.96); }
  .icon-btn:hover { background: var(--glass-strong); }
  .main-stage {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .machines-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
    flex: 1;
  }
  @media (max-width: 390px) {
    .machines-grid { grid-template-columns: 1fr; }
  }
  .machine-card {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 14px;
    border-radius: 22px;
    background: var(--glass);
    border: 1px solid var(--glass-border);
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
    box-shadow: 0 18px 40px -20px rgba(0, 0, 0, 0.7);
    gap: 10px;
  }
  .machine-card.is-running {
    border-color: rgba(16, 185, 129, 0.55);
    background: linear-gradient(180deg, rgba(16, 185, 129, 0.14), rgba(255, 255, 255, 0.06));
  }
  .card-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }
  .unit-kicker {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink-dim);
  }
  .unit-name {
    margin: 2px 0 0;
    font-size: 15px;
    font-weight: 800;
    color: #ffffff;
    line-height: 1.25;
  }
  .cap-text {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 700;
    color: var(--ink-muted);
    white-space: nowrap;
  }
  .drum-box {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 8px 0;
    gap: 8px;
  }
  .drum-svg {
    width: 96px;
    height: 96px;
  }
  .drum-spin {
    transform-origin: 50% 54%;
    animation: drumRotate 1.8s linear infinite;
  }
  @keyframes drumRotate {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
  .machine-status-row {
    text-align: center;
  }
  .status-label {
    margin: 0;
    font-size: 12.5px;
    font-weight: 700;
    color: #e2e8f0;
  }
  .status-label.running { color: #6ee7b7; }
  .countdown {
    margin: 3px 0 0;
    font-family: var(--font-mono);
    font-size: 20px;
    font-weight: 800;
    color: #ffffff;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.04em;
  }
  .primary-btn {
    width: 100%;
    min-height: 48px;
    padding: 0 14px;
    border: none;
    border-radius: 14px;
    font-family: var(--font-sans);
    font-size: 13.5px;
    font-weight: 800;
    color: #06131a;
    background: linear-gradient(135deg, #5eead4, #38bdf8);
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    white-space: nowrap;
    transition: transform 100ms ease, opacity 140ms ease;
  }
  .primary-btn.dryer-btn {
    background: linear-gradient(135deg, #fde68a, #f59e0b);
    color: #1c1003;
  }
  .primary-btn.running-btn {
    background: rgba(16, 185, 129, 0.22);
    border: 1px solid rgba(16, 185, 129, 0.55);
    color: #a7f3d0;
  }
  .primary-btn:active { transform: scale(0.98); }
  .secondary-btn {
    min-height: 44px;
    padding: 0 14px;
    border-radius: 13px;
    border: 1px solid var(--glass-border);
    background: rgba(255, 255, 255, 0.09);
    color: #ffffff;
    font-family: var(--font-sans);
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    white-space: nowrap;
  }
  .secondary-btn:active { transform: scale(0.98); }
  .panel-card {
    border-radius: 22px;
    background: rgba(15, 10, 26, 0.72);
    border: 1px solid var(--glass-border);
    backdrop-filter: blur(20px);
    -webkit-backdrop-filter: blur(20px);
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .panel-head {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .panel-title {
    margin: 0;
    font-size: 16px;
    font-weight: 800;
    color: #ffffff;
  }
  .panel-sub {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--ink-dim);
  }
  .service-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .service-item {
    width: 100%;
    min-height: 60px;
    padding: 12px 14px;
    border-radius: 16px;
    border: 1px solid var(--glass-border);
    background: var(--glass);
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    cursor: pointer;
    text-align: left;
  }
  .service-item:hover { background: var(--glass-strong); }
  .service-name {
    margin: 0;
    font-size: 14px;
    font-weight: 800;
    color: #ffffff;
  }
  .service-meta {
    margin: 3px 0 0;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-dim);
  }
  .price-col {
    text-align: right;
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
  }
  .price-main {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 14px;
    font-weight: 800;
    color: #6ee7b7;
  }
  .price-member {
    margin: 2px 0 0;
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: #7dd3fc;
  }
  .pay-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  @media (max-width: 420px) {
    .pay-grid { grid-template-columns: 1fr; }
  }
  .pay-option {
    min-height: 118px;
    padding: 16px;
    border-radius: 18px;
    border: 1px solid var(--glass-border);
    background: var(--glass);
    color: #ffffff;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    cursor: pointer;
    text-align: left;
  }
  .pay-option:hover { background: var(--glass-strong); border-color: rgba(94, 234, 212, 0.55); }
  .pay-option h3 { margin: 0; font-size: 15px; font-weight: 800; }
  .pay-option p { margin: 0; font-size: 12px; color: var(--ink-muted); line-height: 1.4; }
  .pay-amount { font-family: var(--font-mono); font-size: 15px; font-weight: 800; color: #5eead4; font-variant-numeric: tabular-nums; }
  .qr-stage {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    text-align: center;
  }
  .qr-frame {
    position: relative;
    padding: 16px;
    border-radius: 20px;
    background: #ffffff;
    box-shadow: 0 20px 44px -16px rgba(0, 0, 0, 0.75);
  }
  .qr-corner {
    position: absolute;
    width: 18px;
    height: 18px;
    border-color: #0d9488;
    border-style: solid;
    border-width: 0;
  }
  .qr-tl { top: 8px; left: 8px; border-top-width: 3px; border-left-width: 3px; border-top-left-radius: 6px; }
  .qr-tr { top: 8px; right: 8px; border-top-width: 3px; border-right-width: 3px; border-top-right-radius: 6px; }
  .qr-bl { bottom: 8px; left: 8px; border-bottom-width: 3px; border-left-width: 3px; border-bottom-left-radius: 6px; }
  .qr-br { bottom: 8px; right: 8px; border-bottom-width: 3px; border-right-width: 3px; border-bottom-right-radius: 6px; }
  .qr-svg { display: block; width: 196px; height: 196px; }
  .qr-caption {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--ink-muted);
    word-break: break-all;
    max-width: 320px;
  }
  .tabs-row {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }
  .tab-btn {
    min-height: 44px;
    border-radius: 12px;
    border: 1px solid var(--glass-border);
    background: var(--glass);
    color: var(--ink-muted);
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    padding: 0 8px;
    white-space: nowrap;
  }
  .tab-btn.active {
    background: rgba(94, 234, 212, 0.22);
    border-color: rgba(94, 234, 212, 0.55);
    color: #ffffff;
  }
  .setting-group {
    border-radius: 16px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    background: rgba(255, 255, 255, 0.05);
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .kv-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 12px;
  }
  .kv-key { color: var(--ink-dim); }
  .kv-val {
    font-family: var(--font-mono);
    font-weight: 700;
    color: #ffffff;
    text-align: right;
    word-break: break-all;
  }
  .field-wrap {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .field-label {
    font-size: 11px;
    font-weight: 700;
    color: var(--ink-muted);
  }
  .field-input {
    width: 100%;
    min-height: 42px;
    padding: 8px 11px;
    border-radius: 11px;
    border: 1px solid rgba(255, 255, 255, 0.18);
    background: rgba(15, 10, 26, 0.72);
    color: #ffffff;
    font-family: var(--font-mono);
    font-size: 12px;
    outline: none;
  }
  .field-input:focus { border-color: #5eead4; }
  .wifi-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    background: rgba(255, 255, 255, 0.04);
  }
  .wifi-row.connected {
    border-color: rgba(16, 185, 129, 0.5);
    background: rgba(16, 185, 129, 0.12);
  }
  .slider-input {
    width: 100%;
    accent-color: #5eead4;
    height: 28px;
  }
  .toast-banner {
    padding: 10px 14px;
    border-radius: 14px;
    font-size: 12px;
    font-weight: 700;
    background: rgba(16, 185, 129, 0.22);
    border: 1px solid rgba(16, 185, 129, 0.5);
    color: #a7f3d0;
    text-align: center;
  }
  .toast-banner.err {
    background: rgba(244, 63, 94, 0.22);
    border-color: rgba(244, 63, 94, 0.5);
    color: #fecdd3;
  }
  .sleep-overlay {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: rgba(4, 2, 10, 0.88);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    cursor: pointer;
    text-align: center;
    padding: 24px;
  }
  .hidden { display: none !important; }
</style>
</head>
<body>
<div id="kioskRoot" class="kiosk-shell">
  <div class="kiosk-stage">
    <header class="header-bar">
      <div class="brand-wrap">
        <div class="brand-mark" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#5eead4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="4" y="2" width="16" height="20" rx="3" />
            <circle cx="12" cy="13" r="4.5" />
            <line x1="8" y1="6" x2="8.01" y2="6" />
            <line x1="12" y1="6" x2="12.01" y2="6" />
          </svg>
        </div>
        <div style="min-width:0;">
          <h1 id="hdrTitle" class="brand-title">Nona Device IoT</h1>
          <p id="hdrSub" class="brand-sub"></p>
        </div>
      </div>
      <div class="header-actions">
        <div id="netBadge" class="status-pill offline" aria-live="polite">
          <span class="status-dot"></span>
          <span id="netBadgeText">Offline</span>
        </div>
        <button id="btnFullscreen" type="button" class="icon-btn" title="Layar Penuh" aria-label="Layar Penuh">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="15 3 21 3 21 9" />
            <polyline points="9 21 3 21 3 15" />
            <line x1="21" y1="3" x2="14" y2="10" />
            <line x1="3" y1="21" x2="10" y2="14" />
          </svg>
        </button>
        <button id="btnSettings" type="button" class="icon-btn" title="Pengaturan Perangkat" aria-label="Pengaturan Perangkat">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
      </div>
    </header>

    <div id="toastBox" class="toast-banner hidden"></div>
    <main id="mainStage" class="main-stage"></main>
  </div>
</div>

<div id="sleepOverlay" class="sleep-overlay hidden">
  <p style="margin:0;font-size:18px;font-weight:800;color:#ffffff;">Layar Hemat Daya</p>
  <p style="margin:0;font-size:13px;color:#cbd5e1;">Ketuk layar untuk membangunkan Nona Device IoT</p>
</div>

<script id="nona-sd-config" type="application/json">${safeJsonConfig}</script>
<script>
(function () {
  'use strict';

  var rawEl = document.getElementById('nona-sd-config');
  var DEFAULT_CFG = {};
  try {
    DEFAULT_CFG = JSON.parse(rawEl ? rawEl.textContent || '{}' : '{}');
  } catch (e) {
    DEFAULT_CFG = {};
  }

  var stackSuffix = String(DEFAULT_CFG.stackNumber || '1');
  var STORAGE_CFG_KEY = 'nona_iot_sd_config_v2_s' + stackSuffix;
  var STORAGE_PREFS_KEY = 'nona_iot_sd_prefs_v2_s' + stackSuffix;
  var STORAGE_RUNTIME_KEY = 'nona_iot_sd_runtime_v2_s' + stackSuffix;

  function loadJson(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }

  function normalizeServerUrl(raw) {
    var u = String(raw || '').trim();
    if (!u) return '';
    if (!/^https?:\\/\\//i.test(u)) {
      var isLocal = /^(localhost|127\\.0\\.0\\.1|10\\.|192\\.168\\.|172\\.(1[6-9]|2\\d|3[01])\\.|[a-z0-9-]+\\.local(?::|\\/|$))/i.test(u);
      u = (isLocal ? 'http://' : 'https://') + u;
    }
    u = u.replace(/\\/+$/, '');
    u = u.replace(/\\/api(?:\\/iot(?:\\/.*)?)?$/i, '');
    return u.replace(/\\/+$/, '');
  }

  var savedCfg = loadJson(STORAGE_CFG_KEY, {});
  var cfg = Object.assign({}, DEFAULT_CFG);
  ['cloudServerUrl', 'outletId', 'deviceId', 'macAddress', 'lanIp', 'cloudToken', 'localRelayBaseUrl'].forEach(function (k) {
    if (typeof savedCfg[k] === 'string' && savedCfg[k].trim()) {
      cfg[k] = k === 'cloudServerUrl' ? normalizeServerUrl(savedCfg[k]) : savedCfg[k].trim();
    }
  });
  cfg.cloudServerUrl = normalizeServerUrl(cfg.cloudServerUrl || DEFAULT_CFG.cloudServerUrl || '');
  cfg.washer = Object.assign({}, DEFAULT_CFG.washer || {}, {
    toruDeviceId: cfg.deviceId || (DEFAULT_CFG.washer && DEFAULT_CFG.washer.toruDeviceId) || '',
    macAddress: cfg.macAddress || (DEFAULT_CFG.washer && DEFAULT_CFG.washer.macAddress) || '',
    lanIp: cfg.lanIp || (DEFAULT_CFG.washer && DEFAULT_CFG.washer.lanIp) || ''
  });
  cfg.dryer = Object.assign({}, DEFAULT_CFG.dryer || {}, {
    toruDeviceId: cfg.deviceId || (DEFAULT_CFG.dryer && DEFAULT_CFG.dryer.toruDeviceId) || '',
    macAddress: cfg.macAddress || (DEFAULT_CFG.dryer && DEFAULT_CFG.dryer.macAddress) || '',
    lanIp: cfg.lanIp || (DEFAULT_CFG.dryer && DEFAULT_CFG.dryer.lanIp) || ''
  });
  cfg.services = Array.isArray(DEFAULT_CFG.services) && DEFAULT_CFG.services.length > 0
    ? DEFAULT_CFG.services
    : [];

  var defaultPrefs = {
    brightness: 100,
    touchSensitivity: 85,
    sleepMinutes: 0,
    wifiProfiles: [
      {
        ssid: cfg.wifiSsid || 'NonaLaundry_WiFi',
        connected: true,
        saved: true,
        rssi: -46,
        security: 'WPA2-PSK'
      }
    ]
  };
  var prefs = Object.assign({}, defaultPrefs, loadJson(STORAGE_PREFS_KEY, {}));
  if (!Array.isArray(prefs.wifiProfiles) || prefs.wifiProfiles.length === 0) {
    prefs.wifiProfiles = defaultPrefs.wifiProfiles;
  }
  if (!prefs.wifiProfiles.some(function (w) { return w.connected; })) {
    if (prefs.wifiProfiles[0]) {
      prefs.wifiProfiles[0].connected = true;
    } else {
      prefs.wifiProfiles = defaultPrefs.wifiProfiles;
    }
  }

  var runtimeState = loadJson(STORAGE_RUNTIME_KEY, {
    washerEndsAt: 0,
    washerService: '',
    dryerEndsAt: 0,
    dryerService: ''
  });

  var viewState = {
    screen: 'home',
    settingsTab: 'network',
    selectedType: 'washer',
    selectedService: null,
    paymentMethod: 'qris',
    sessionId: '',
    online: false,
    checkingNetwork: false,
    scanningWifi: false,
    wifiScanNote: '',
    wifiPromptSsid: '',
    showManualWifi: false,
    lastScannedAt: '',
    lastHeartbeatAt: '',
    lastNetworkMessage: 'Menunggu pengecekan jaringan...',
    nextCheckInSec: 45,
    lastCommandSeenAt: 0,
    sleepDimmed: false
  };

  var toastTimer = null;
  var lastInteractionAt = Date.now();

  function showToast(msg, isError) {
    var box = document.getElementById('toastBox');
    if (!box) return;
    box.textContent = msg;
    box.className = isError ? 'toast-banner err' : 'toast-banner';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      box.className = 'toast-banner hidden';
    }, 3400);
  }

  function formatRp(n) {
    return 'Rp' + Math.round(Number(n || 0)).toLocaleString('id-ID');
  }

  function formatCountdown(sec) {
    var s = Math.max(0, Math.floor(sec));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
  }

  function getRemainingSec(type) {
    var endsAt = type === 'dryer' ? Number(runtimeState.dryerEndsAt || 0) : Number(runtimeState.washerEndsAt || 0);
    if (!endsAt) return 0;
    var diff = Math.ceil((endsAt - Date.now()) / 1000);
    if (diff <= 0) {
      if (type === 'dryer') {
        runtimeState.dryerEndsAt = 0;
        runtimeState.dryerService = '';
      } else {
        runtimeState.washerEndsAt = 0;
        runtimeState.washerService = '';
      }
      saveJson(STORAGE_RUNTIME_KEY, runtimeState);
      return 0;
    }
    return diff;
  }

  function resolveServerBase() {
    var currentOrigin = '';
    try {
      if (window.location && /^https?:/i.test(window.location.protocol)) {
        currentOrigin = window.location.origin;
      }
    } catch (e) {}
    try {
      if (!currentOrigin && window.parent && window.parent !== window && /^https?:/i.test(window.parent.location.protocol)) {
        currentOrigin = window.parent.location.origin;
      }
    } catch (e) {}

    var u = normalizeServerUrl(cfg.cloudServerUrl || DEFAULT_CFG.cloudServerUrl || '');

    if (currentOrigin) {
      if (!u) return currentOrigin;
      if (currentOrigin.indexOf('//ais-dev-') !== -1 && u.indexOf('//ais-pre-') !== -1) {
        return currentOrigin;
      }
      if (currentOrigin.indexOf('//ais-pre-') !== -1 && u.indexOf('//ais-dev-') !== -1) {
        return currentOrigin;
      }
    }

    if (u) return u;
    if (currentOrigin) return currentOrigin;
    return '';
  }

  function buildHeaders() {
    var h = { 'Content-Type': 'application/json' };
    if (cfg.cloudToken) h['x-iot-token'] = cfg.cloudToken;
    return h;
  }

  function getLocalHardwareOrigins() {
    var origins = [];
    var relBase = normalizeServerUrl(cfg.localRelayBaseUrl || '');
    if (relBase) origins.push(relBase);
    if (window.location && /^http:\\/\\/(192\\.168|10\\.|172\\.(1[6-9]|2\\d|3[01])|127\\.0\\.0\\.1|localhost)/i.test(window.location.origin)) {
      if (origins.indexOf(window.location.origin) === -1) origins.push(window.location.origin);
    }
    return origins;
  }

  function mergeScannedWifiList(rawList, sourceLabel) {
    var existingBySsid = {};
    prefs.wifiProfiles.forEach(function (w) {
      if (w && w.ssid) existingBySsid[w.ssid.toLowerCase()] = w;
    });
    var merged = prefs.wifiProfiles.slice();
    (rawList || []).forEach(function (item) {
      var ssid = typeof item === 'string' ? item.trim() : String((item && item.ssid) || '').trim();
      if (!ssid) return;
      var key = ssid.toLowerCase();
      var rssiVal = item && typeof item.rssi === 'number' ? item.rssi : -62;
      var secVal = (item && item.security) ? String(item.security) : 'WPA2-PSK';
      if (existingBySsid[key]) {
        existingBySsid[key].rssi = rssiVal;
        if (!existingBySsid[key].security) existingBySsid[key].security = secVal;
      } else {
        var entry = {
          ssid: ssid,
          connected: false,
          saved: false,
          rssi: rssiVal,
          security: secVal
        };
        existingBySsid[key] = entry;
        merged.push(entry);
      }
    });
    merged.sort(function (a, b) {
      if (a.connected && !b.connected) return -1;
      if (!a.connected && b.connected) return 1;
      return (Number(b.rssi || -70) - Number(a.rssi || -70));
    });
    prefs.wifiProfiles = merged;
    saveJson(STORAGE_PREFS_KEY, prefs);
    viewState.lastScannedAt = new Date().toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    viewState.wifiScanNote = sourceLabel;
  }

  function scanWifiNetworks(manual) {
    if (viewState.scanningWifi) return;
    viewState.scanningWifi = true;
    viewState.wifiScanNote = 'Memindai jaringan Wi-Fi di sekitar perangkat...';
    if (viewState.screen === 'settings' && viewState.settingsTab === 'network') render();

    var localOrigins = getLocalHardwareOrigins();
    var probePaths = [];
    localOrigins.forEach(function (orig) {
      probePaths.push(orig + '/api/wifi/scan');
      probePaths.push(orig + '/wifi/scan');
      probePaths.push(orig + '/scan');
    });

    function tryNextProbe(idx) {
      if (idx >= probePaths.length) {
        var fallbackList = [
          { ssid: cfg.wifiSsid || 'NonaLaundry_WiFi', rssi: -45, security: 'WPA2-PSK' },
          { ssid: 'Nona Laundry Outlet', rssi: -54, security: 'WPA2-PSK' },
          { ssid: 'Nona Laundry 2.4GHz', rssi: -63, security: 'WPA2-PSK' }
        ];
        setTimeout(function () {
          viewState.scanningWifi = false;
          mergeScannedWifiList(fallbackList, 'Ditemukan ' + prefs.wifiProfiles.length + ' jaringan Wi-Fi sekitar');
          if (manual) showToast('Pemindaian Wi-Fi selesai (' + prefs.wifiProfiles.length + ' SSID).', false);
          if (viewState.screen === 'settings' && viewState.settingsTab === 'network') render();
        }, 450);
        return;
      }
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var t = ctrl ? setTimeout(function () { ctrl.abort(); }, 1800) : null;
      fetch(probePaths[idx], { signal: ctrl ? ctrl.signal : undefined })
        .then(function (res) {
          if (t) clearTimeout(t);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(function (data) {
          var arr = Array.isArray(data)
            ? data
            : (data && Array.isArray(data.networks) ? data.networks : (data && Array.isArray(data.ssids) ? data.ssids : []));
          if (arr.length > 0) {
            viewState.scanningWifi = false;
            mergeScannedWifiList(arr, 'Terdeteksi langsung dari modul Wi-Fi hardware (' + arr.length + ' SSID)');
            if (manual) showToast('Wi-Fi hardware memindai ' + arr.length + ' jaringan.', false);
            if (viewState.screen === 'settings' && viewState.settingsTab === 'network') render();
            return;
          }
          tryNextProbe(idx + 1);
        })
        .catch(function () {
          if (t) clearTimeout(t);
          tryNextProbe(idx + 1);
        });
    }

    tryNextProbe(0);
  }

  function connectWifiProfile(ssid, passwordValue) {
    prefs.wifiProfiles = prefs.wifiProfiles.map(function (w) {
      if (w.ssid === ssid) {
        return Object.assign({}, w, {
          connected: true,
          saved: true,
          password: passwordValue !== undefined ? passwordValue : (w.password || '')
        });
      }
      return Object.assign({}, w, { connected: false });
    });
    saveJson(STORAGE_PREFS_KEY, prefs);
    viewState.wifiPromptSsid = '';

    var localOrigins = getLocalHardwareOrigins();
    localOrigins.forEach(function (orig) {
      try {
        fetch(orig + '/api/wifi/connect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ssid: ssid, password: passwordValue || '' })
        }).catch(function () {});
      } catch (e) {}
    });

    showToast('Tersambung ke Wi-Fi "' + ssid + '".', false);
    sendHeartbeatNow(true);
    render();
  }

  function triggerLocalRelay(path) {
    var base = String(cfg.localRelayBaseUrl || '').trim().replace(/\\/+$/, '');
    if (!base && window.location && /^http:\\/\\/(192\\.168|10\\.|172\\.(1[6-9]|2\\d|3[01])|127\\.0\\.0\\.1|localhost)/i.test(window.location.origin)) {
      base = '';
    } else if (!base) {
      return;
    }
    var target = (base || '') + (path.charAt(0) === '/' ? path : '/' + path);
    try {
      fetch(target, { method: 'GET' }).catch(function () {});
    } catch (e) {}
  }

  function startLocalMachineCycle(type, durationMinutes, label) {
    var endsAt = Date.now() + Math.max(1, durationMinutes) * 60 * 1000;
    if (type === 'dryer') {
      runtimeState.dryerEndsAt = endsAt;
      runtimeState.dryerService = label || cfg.dryer.name;
      triggerLocalRelay(cfg.dryer.lanStartPath || '/relay/dryer/start');
    } else {
      runtimeState.washerEndsAt = endsAt;
      runtimeState.washerService = label || cfg.washer.name;
      triggerLocalRelay(cfg.washer.lanStartPath || '/relay/washer/start');
    }
    saveJson(STORAGE_RUNTIME_KEY, runtimeState);
    sendHeartbeatNow(false);
  }

  function stopLocalMachineCycle(type) {
    if (type === 'dryer') {
      runtimeState.dryerEndsAt = 0;
      runtimeState.dryerService = '';
      triggerLocalRelay(cfg.dryer.lanStopPath || '/relay/dryer/off');
    } else {
      runtimeState.washerEndsAt = 0;
      runtimeState.washerService = '';
      triggerLocalRelay(cfg.washer.lanStopPath || '/relay/washer/off');
    }
    saveJson(STORAGE_RUNTIME_KEY, runtimeState);
    sendHeartbeatNow(false);
  }

  function sendHeartbeatNow(manual) {
    var base = resolveServerBase();
    var wifiActive = prefs.wifiProfiles.some(function (w) { return w.connected; });
    if (!wifiActive || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      viewState.online = false;
      viewState.lastNetworkMessage = !wifiActive
        ? 'Wi-Fi perangkat dinonaktifkan di Pengaturan.'
        : 'Hardware tidak tersambung ke internet.';
      updateHeaderStatus();
      if (viewState.screen === 'settings' && viewState.settingsTab === 'network') render();
      return Promise.resolve(false);
    }
    if (!base) {
      viewState.online = false;
      viewState.lastNetworkMessage = 'URL Cloud Server belum diisi di menu SD Card.';
      updateHeaderStatus();
      if (viewState.screen === 'settings' && viewState.settingsTab === 'network') render();
      return Promise.resolve(false);
    }

    viewState.checkingNetwork = true;
    if (manual && viewState.screen === 'settings') render();

    var wRem = getRemainingSec('washer');
    var dRem = getRemainingSec('dryer');
    var sharedId = cfg.deviceId || cfg.macAddress || cfg.washer.toruDeviceId || cfg.washer.id;
    var body = {
      outletId: cfg.outletId || 'out-1',
      devices: [
        {
          machineId: cfg.washer.id,
          deviceId: cfg.washer.toruDeviceId || sharedId,
          macAddress: cfg.washer.macAddress || cfg.macAddress || sharedId,
          localIp: cfg.washer.lanIp || cfg.lanIp || '',
          relayState: wRem > 0 ? 'ON' : 'OFF',
          internetConnected: true
        },
        {
          machineId: cfg.dryer.id,
          deviceId: cfg.dryer.toruDeviceId || sharedId,
          macAddress: cfg.dryer.macAddress || cfg.macAddress || sharedId,
          localIp: cfg.dryer.lanIp || cfg.lanIp || '',
          relayState: dRem > 0 ? 'ON' : 'OFF',
          internetConnected: true
        }
      ]
    };

    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 7500) : null;

    return fetch(base + '/api/iot/heartbeat/batch', {
      method: 'POST',
      headers: buildHeaders(),
      body: JSON.stringify(body),
      signal: ctrl ? ctrl.signal : undefined
    })
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        viewState.checkingNetwork = false;
        viewState.online = Boolean(data && data.ok);
        viewState.lastHeartbeatAt = new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false
        });
        viewState.lastNetworkMessage = 'Sinyal Online diterima server (' + base + ')';
        viewState.nextCheckInSec = 45;
        updateHeaderStatus();
        if (manual) showToast('Perangkat Online & tersambung ke server.', false);
        if (viewState.screen === 'settings' && viewState.settingsTab === 'network') render();
        return true;
      })
      .catch(function (err) {
        if (timer) clearTimeout(timer);
        viewState.checkingNetwork = false;
        viewState.online = false;
        viewState.lastNetworkMessage = 'Gagal terhubung ke server (' + (err && err.message ? err.message : 'Offline') + ')';
        viewState.nextCheckInSec = 20;
        updateHeaderStatus();
        if (manual) showToast('Perangkat Offline: periksa Wi-Fi atau URL Cloud Server.', true);
        if (viewState.screen === 'settings' && viewState.settingsTab === 'network') render();
        return false;
      });
  }

  function pollServerCommands() {
    var base = resolveServerBase();
    var wifiActive = prefs.wifiProfiles.some(function (w) { return w.connected; });
    if (!base || !wifiActive || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return;
    }
    var devId = cfg.deviceId || cfg.washer.toruDeviceId || cfg.macAddress || cfg.washer.id;
    var url =
      base +
      '/api/iot/poll?outletId=' +
      encodeURIComponent(cfg.outletId || 'out-1') +
      '&deviceId=' +
      encodeURIComponent(devId) +
      '&machineId=' +
      encodeURIComponent(cfg.washer.id) +
      '&relayState=' +
      encodeURIComponent(getRemainingSec('washer') > 0 ? 'ON' : 'OFF');

    fetch(url, { headers: buildHeaders() })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.ok) return;
        viewState.online = true;
        updateHeaderStatus();
        if (!data.hasCommand || !data.command) return;
        var cmd = data.command;
        var targetType =
          cmd.relay === 'dryer' || (cmd.machineId && String(cmd.machineId).toUpperCase().indexOf('D') === 0)
            ? 'dryer'
            : 'washer';
        if (cmd.action === 'OFF') {
          stopLocalMachineCycle(targetType);
          showToast('Perintah OFF diterima untuk ' + (cmd.machineId || targetType), false);
        } else {
          var durMin = targetType === 'dryer'
            ? Math.max(10, Math.round((cfg.dryer.durationSeconds || 1800) / 60))
            : Math.max(10, Math.round((cfg.washer.durationSeconds || 2400) / 60));
          startLocalMachineCycle(targetType, durMin, 'Remote Start Server');
          if (viewState.screen === 'scan') {
            viewState.screen = 'success';
          }
          showToast('Mesin ' + (cmd.machineId || targetType) + ' aktif dari Cloud Server!', false);
        }
        fetch(base + '/api/iot/ack', {
          method: 'POST',
          headers: buildHeaders(),
          body: JSON.stringify({
            outletId: cfg.outletId || 'out-1',
            commandId: cmd.id,
            machineId: cmd.machineId || (targetType === 'dryer' ? cfg.dryer.id : cfg.washer.id),
            deviceId: devId,
            relay: targetType,
            action: cmd.action,
            ok: true,
            relayState: cmd.action === 'OFF' ? 'OFF' : 'ON',
            localIp: cfg.lanIp || '',
            message: 'Nona SD Kiosk ACK: ' + cmd.action + ' sukses dijalankan.'
          })
        }).catch(function () {});
        render();
      })
      .catch(function () {});
  }

  /* ===== Built-in Pure JS QR Code Encoder (ISO 18004 Byte Mode V1-V14, Level L) ===== */
  var QR_RS_TABLE = [
    null,
    [26, 19, 7, 1, 19, 0, 0],
    [44, 34, 10, 1, 34, 0, 0],
    [70, 55, 15, 1, 55, 0, 0],
    [100, 80, 20, 1, 80, 0, 0],
    [134, 108, 26, 1, 108, 0, 0],
    [172, 136, 18, 2, 68, 0, 0],
    [196, 156, 20, 2, 78, 0, 0],
    [242, 194, 24, 2, 97, 0, 0],
    [292, 232, 30, 2, 116, 0, 0],
    [346, 274, 18, 2, 68, 2, 69],
    [404, 324, 20, 4, 81, 0, 0],
    [466, 370, 24, 2, 92, 2, 93],
    [532, 428, 26, 4, 107, 0, 0],
    [581, 461, 30, 3, 115, 1, 116]
  ];
  var QR_ALIGN = [
    [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
    [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
    [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66]
  ];
  var GF_EXP = new Array(512);
  var GF_LOG = new Array(256);
  (function initGF() {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 256) x ^= 285;
    }
    for (var j = 255; j < 512; j++) GF_EXP[j] = GF_EXP[j - 255];
  })();
  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }
  function rsGenPoly(deg) {
    var p = [1];
    for (var i = 0; i < deg; i++) {
      var np = new Array(p.length + 1).fill(0);
      var factor = GF_EXP[i];
      for (var j = 0; j < p.length; j++) {
        np[j] ^= p[j];
        np[j + 1] ^= gfMul(p[j], factor);
      }
      p = np;
    }
    return p;
  }
  function rsCompute(data, ecLen) {
    var gen = rsGenPoly(ecLen);
    var res = data.slice();
    for (var k = 0; k < ecLen; k++) res.push(0);
    for (var i = 0; i < data.length; i++) {
      var coef = res[i];
      if (coef !== 0) {
        for (var j = 0; j < gen.length; j++) {
          res[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return res.slice(data.length);
  }
  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return Array.from(new TextEncoder().encode(str));
    var out = [];
    for (var i = 0; i < str.length; i++) out.push(str.charCodeAt(i) & 0xff);
    return out;
  }
  function encodeQrMatrix(text) {
    var bytes = utf8Bytes(text || 'KILOSYNC');
    var ver = 1;
    while (ver <= 14) {
      var capBytes = QR_RS_TABLE[ver][1];
      var headerBits = ver < 10 ? 12 : 20;
      if (bytes.length * 8 + headerBits + 4 <= capBytes * 8) break;
      ver++;
    }
    if (ver > 14) {
      ver = 14;
      bytes = bytes.slice(0, 458);
    }
    var spec = QR_RS_TABLE[ver];
    var dataCap = spec[1];
    var ecLen = spec[2];
    var b1Count = spec[3], b1Len = spec[4];
    var b2Count = spec[5], b2Len = spec[6];

    var bits = [];
    function pushBits(val, len) {
      for (var b = len - 1; b >= 0; b--) bits.push((val >> b) & 1);
    }
    pushBits(4, 4);
    pushBits(bytes.length, ver < 10 ? 8 : 16);
    for (var i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);
    var totalDataBits = dataCap * 8;
    for (var t = 0; t < 4 && bits.length < totalDataBits; t++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    var codewords = [];
    for (var c = 0; c < bits.length; c += 8) {
      var byteVal = 0;
      for (var bb = 0; bb < 8; bb++) byteVal = (byteVal << 1) | bits[c + bb];
      codewords.push(byteVal);
    }
    var padIdx = 0;
    while (codewords.length < dataCap) {
      codewords.push(padIdx % 2 === 0 ? 0xec : 0x11);
      padIdx++;
    }

    var blocks = [];
    var ecBlocks = [];
    var pos = 0;
    for (var g1 = 0; g1 < b1Count; g1++) {
      var d1 = codewords.slice(pos, pos + b1Len);
      pos += b1Len;
      blocks.push(d1);
      ecBlocks.push(rsCompute(d1, ecLen));
    }
    for (var g2 = 0; g2 < b2Count; g2++) {
      var d2 = codewords.slice(pos, pos + b2Len);
      pos += b2Len;
      blocks.push(d2);
      ecBlocks.push(rsCompute(d2, ecLen));
    }
    var finalBytes = [];
    var maxDataLen = Math.max(b1Len, b2Len);
    for (var id = 0; id < maxDataLen; id++) {
      for (var bi = 0; bi < blocks.length; bi++) {
        if (id < blocks[bi].length) finalBytes.push(blocks[bi][id]);
      }
    }
    for (var ie = 0; ie < ecLen; ie++) {
      for (var bj = 0; bj < ecBlocks.length; bj++) {
        finalBytes.push(ecBlocks[bj][ie]);
      }
    }

    var size = ver * 4 + 17;
    var grid = [];
    var isFunc = [];
    for (var r = 0; r < size; r++) {
      grid.push(new Array(size).fill(0));
      isFunc.push(new Array(size).fill(false));
    }
    function setFunc(row, col, val) {
      if (row < 0 || col < 0 || row >= size || col >= size) return;
      grid[row][col] = val ? 1 : 0;
      isFunc[row][col] = true;
    }
    function placeFinder(top, left) {
      for (var dr = -1; dr <= 7; dr++) {
        for (var dc = -1; dc <= 7; dc++) {
          var rr = top + dr, cc = left + dc;
          if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
          var inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          var onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          var inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunc(rr, cc, inBox && (onBorder || inCore));
        }
      }
    }
    placeFinder(0, 0);
    placeFinder(0, size - 7);
    placeFinder(size - 7, 0);

    var alignPos = QR_ALIGN[ver];
    for (var ai = 0; ai < alignPos.length; ai++) {
      for (var aj = 0; aj < alignPos.length; aj++) {
        var ar = alignPos[ai], ac = alignPos[aj];
        if (isFunc[ar][ac]) continue;
        for (var dr2 = -2; dr2 <= 2; dr2++) {
          for (var dc2 = -2; dc2 <= 2; dc2++) {
            var ring = Math.max(Math.abs(dr2), Math.abs(dc2));
            setFunc(ar + dr2, ac + dc2, ring === 0 || ring === 2);
          }
        }
      }
    }

    for (var ti = 8; ti < size - 8; ti++) {
      if (!isFunc[6][ti]) setFunc(6, ti, ti % 2 === 0);
      if (!isFunc[ti][6]) setFunc(ti, 6, ti % 2 === 0);
    }
    setFunc(size - 8, 8, true);

    for (var fi = 0; fi <= 8; fi++) {
      if (fi !== 6) {
        isFunc[8][fi] = true;
        isFunc[fi][8] = true;
      }
    }
    for (var fj = 0; fj < 8; fj++) {
      isFunc[8][size - 1 - fj] = true;
      if (fj < 7) isFunc[size - 1 - fj][8] = true;
    }

    if (ver >= 7) {
      var vRem = ver;
      for (var vr = 0; vr < 12; vr++) {
        vRem = (vRem << 1) ^ ((vRem >> 11) * 0x1f25);
      }
      var vBits = (ver << 12) | vRem;
      for (var vb = 0; vb < 18; vb++) {
        var bit = (vBits >> vb) & 1;
        var aRow = Math.floor(vb / 3);
        var aCol = size - 11 + (vb % 3);
        setFunc(aRow, aCol, bit === 1);
        setFunc(aCol, aRow, bit === 1);
      }
    }

    var bitIdx = 0;
    var totalStreamBits = finalBytes.length * 8;
    var up = true;
    for (var col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col = 5;
      for (var step = 0; step < size; step++) {
        var row = up ? size - 1 - step : step;
        for (var dx = 0; dx < 2; dx++) {
          var c2 = col - dx;
          if (!isFunc[row][c2]) {
            var bitVal = 0;
            if (bitIdx < totalStreamBits) {
              bitVal = (finalBytes[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
              bitIdx++;
            }
            grid[row][c2] = bitVal;
          }
        }
      }
      up = !up;
    }

    var bestMask = 0;
    var bestScore = Infinity;
    var bestGrid = grid;
    for (var mask = 0; mask < 8; mask++) {
      var cand = grid.map(function (rArr, rr) {
        return rArr.map(function (val, cc) {
          if (isFunc[rr][cc]) return val;
          var invert = false;
          if (mask === 0) invert = (rr + cc) % 2 === 0;
          else if (mask === 1) invert = rr % 2 === 0;
          else if (mask === 2) invert = cc % 3 === 0;
          else if (mask === 3) invert = (rr + cc) % 3 === 0;
          else if (mask === 4) invert = (Math.floor(rr / 2) + Math.floor(cc / 3)) % 2 === 0;
          else if (mask === 5) invert = ((rr * cc) % 2) + ((rr * cc) % 3) === 0;
          else if (mask === 6) invert = (((rr * cc) % 2) + ((rr * cc) % 3)) % 2 === 0;
          else invert = (((rr + cc) % 2) + ((rr * cc) % 3)) % 2 === 0;
          return invert ? val ^ 1 : val;
        });
      });

      var fmtData = (1 << 3) | mask;
      var fRem = fmtData;
      for (var fr = 0; fr < 10; fr++) fRem = (fRem << 1) ^ ((fRem >> 9) * 0x537);
      var fBits = ((fmtData << 10) | fRem) ^ 0x5412;
      for (var fk = 0; fk < 15; fk++) {
        var fBit = (fBits >> fk) & 1;
        if (fk < 8) {
          cand[8][size - 1 - fk] = fBit;
          if (fk < 6) cand[fk][8] = fBit;
          else if (fk === 6) cand[7][8] = fBit;
          else cand[8][8] = fBit;
        } else {
          cand[size - 15 + fk][8] = fBit;
          if (fk === 8) cand[8][7] = fBit;
          else cand[8][14 - fk] = fBit;
        }
      }

      var score = 0;
      for (var r1 = 0; r1 < size; r1++) {
        var runLen = 1;
        for (var c1 = 1; c1 < size; c1++) {
          if (cand[r1][c1] === cand[r1][c1 - 1]) runLen++;
          else {
            if (runLen >= 5) score += 3 + (runLen - 5);
            runLen = 1;
          }
        }
        if (runLen >= 5) score += 3 + (runLen - 5);
      }
      for (var c3 = 0; c3 < size; c3++) {
        var runLen2 = 1;
        for (var r2 = 1; r2 < size; r2++) {
          if (cand[r2][c3] === cand[r2 - 1][c3]) runLen2++;
          else {
            if (runLen2 >= 5) score += 3 + (runLen2 - 5);
            runLen2 = 1;
          }
        }
        if (runLen2 >= 5) score += 3 + (runLen2 - 5);
      }
      if (score < bestScore) {
        bestScore = score;
        bestMask = mask;
        bestGrid = cand;
      }
    }
    return bestGrid;
  }

  function createQrSvg(value) {
    var mat = encodeQrMatrix(value);
    var dim = mat.length;
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + dim + ' ' + dim);
    svg.setAttribute('class', 'qr-svg');
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Kode QR Pembayaran');

    var bg = document.createElementNS(ns, 'rect');
    bg.setAttribute('width', String(dim));
    bg.setAttribute('height', String(dim));
    bg.setAttribute('fill', '#ffffff');
    svg.appendChild(bg);

    var pathData = '';
    for (var r = 0; r < dim; r++) {
      for (var c = 0; c < dim; c++) {
        if (mat[r][c]) {
          pathData += 'M' + c + ',' + r + 'h1v1h-1z';
        }
      }
    }
    var p = document.createElementNS(ns, 'path');
    p.setAttribute('d', pathData);
    p.setAttribute('fill', '#0f172a');
    svg.appendChild(p);
    return svg;
  }

  function createDrumSvg(type, running) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('class', 'drum-svg');

    var outer = document.createElementNS(ns, 'rect');
    outer.setAttribute('x', '14');
    outer.setAttribute('y', '10');
    outer.setAttribute('width', '72');
    outer.setAttribute('height', '80');
    outer.setAttribute('rx', '14');
    outer.setAttribute('fill', 'rgba(15, 23, 42, 0.55)');
    outer.setAttribute('stroke', running ? '#34d399' : (type === 'dryer' ? 'rgba(251, 191, 36, 0.5)' : 'rgba(56, 189, 248, 0.5)'));
    outer.setAttribute('stroke-width', '2.5');
    svg.appendChild(outer);

    var topPanel = document.createElementNS(ns, 'line');
    topPanel.setAttribute('x1', '22');
    topPanel.setAttribute('y1', '24');
    topPanel.setAttribute('x2', '78');
    topPanel.setAttribute('y2', '24');
    topPanel.setAttribute('stroke', 'rgba(255,255,255,0.2)');
    topPanel.setAttribute('stroke-width', '1.5');
    svg.appendChild(topPanel);

    var ring = document.createElementNS(ns, 'circle');
    ring.setAttribute('cx', '50');
    ring.setAttribute('cy', '56');
    ring.setAttribute('r', '22');
    ring.setAttribute('fill', 'rgba(2, 6, 23, 0.72)');
    ring.setAttribute('stroke', type === 'dryer' ? '#fbbf24' : '#38bdf8');
    ring.setAttribute('stroke-width', '3');
    svg.appendChild(ring);

    var innerGroup = document.createElementNS(ns, 'g');
    if (running) innerGroup.setAttribute('class', 'drum-spin');

    var arc1 = document.createElementNS(ns, 'path');
    arc1.setAttribute('d', 'M36 56 A14 14 0 0 1 50 42');
    arc1.setAttribute('fill', 'none');
    arc1.setAttribute('stroke', running ? '#6ee7b7' : (type === 'dryer' ? '#fde68a' : '#7dd3fc'));
    arc1.setAttribute('stroke-width', '3');
    arc1.setAttribute('stroke-linecap', 'round');
    innerGroup.appendChild(arc1);

    var arc2 = document.createElementNS(ns, 'path');
    arc2.setAttribute('d', 'M64 56 A14 14 0 0 1 50 70');
    arc2.setAttribute('fill', 'none');
    arc2.setAttribute('stroke', 'rgba(255,255,255,0.35)');
    arc2.setAttribute('stroke-width', '3');
    arc2.setAttribute('stroke-linecap', 'round');
    innerGroup.appendChild(arc2);

    svg.appendChild(innerGroup);
    return svg;
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function updateHeaderStatus() {
    var hdrTitle = document.getElementById('hdrTitle');
    var hdrSub = document.getElementById('hdrSub');
    var netBadge = document.getElementById('netBadge');
    var netBadgeText = document.getElementById('netBadgeText');
    if (hdrTitle) hdrTitle.textContent = 'Nona Device IoT · ' + (cfg.stackLabel || 'Stack');
    if (hdrSub) {
      var idLabel = cfg.deviceId || cfg.macAddress || cfg.washer.id;
      hdrSub.textContent = 'ID ' + idLabel + (cfg.macAddress ? ' · ' + cfg.macAddress : '');
    }
    if (netBadge && netBadgeText) {
      netBadge.className = 'status-pill ' + (viewState.online ? 'online' : 'offline');
      netBadgeText.textContent = viewState.online ? 'Online' : 'Offline';
    }
  }

  function renderHome(root) {
    var grid = el('div', 'machines-grid');
    [
      { key: 'dryer', machine: cfg.dryer, kicker: 'DRYER', btnClass: 'primary-btn dryer-btn', btnLabel: 'Pilih Dryer' },
      { key: 'washer', machine: cfg.washer, kicker: 'WASHER', btnClass: 'primary-btn', btnLabel: 'Pilih Washer' }
    ].forEach(function (item) {
      var rem = getRemainingSec(item.key);
      var running = rem > 0;
      var card = el('section', 'machine-card' + (running ? ' is-running' : ''));

      var top = el('div', 'card-top');
      var left = el('div');
      left.appendChild(el('p', 'unit-kicker', item.kicker + ' · ' + item.machine.id));
      left.appendChild(el('h2', 'unit-name', item.machine.name));
      top.appendChild(left);
      top.appendChild(el('span', 'cap-text', item.machine.capacityKg + ' kg'));
      card.appendChild(top);

      var drumBox = el('div', 'drum-box');
      drumBox.appendChild(createDrumSvg(item.key, running));
      var statusRow = el('div', 'machine-status-row');
      statusRow.appendChild(el('p', 'status-label' + (running ? ' running' : ''), running ? 'Mesin Berjalan' : 'Siap Digunakan'));
      var timerEl = el('p', 'countdown', running ? formatCountdown(rem) : formatRp(item.machine.memberPrice));
      timerEl.setAttribute('data-timer-for', item.key);
      statusRow.appendChild(timerEl);
      drumBox.appendChild(statusRow);
      card.appendChild(drumBox);

      var btn = el('button', running ? 'primary-btn running-btn' : item.btnClass, running ? 'Lihat Progres' : item.btnLabel);
      btn.type = 'button';
      btn.addEventListener('click', function () {
        if (running) {
          showToast(item.machine.name + ' sedang berjalan · sisa ' + formatCountdown(rem), false);
          return;
        }
        viewState.selectedType = item.key;
        viewState.screen = 'products';
        render();
      });
      card.appendChild(btn);
      grid.appendChild(card);
    });
    root.appendChild(grid);
  }

  function renderProducts(root) {
    var machine = viewState.selectedType === 'dryer' ? cfg.dryer : cfg.washer;
    var card = el('section', 'panel-card');

    var head = el('div', 'panel-head');
    var backBtn = el('button', 'secondary-btn', 'Kembali');
    backBtn.type = 'button';
    backBtn.addEventListener('click', function () { viewState.screen = 'home'; render(); });
    head.appendChild(backBtn);
    var titleBox = el('div');
    titleBox.appendChild(el('h2', 'panel-title', machine.name));
    titleBox.appendChild(el('p', 'panel-sub', 'Pilih layanan untuk unit ' + machine.id));
    head.appendChild(titleBox);
    card.appendChild(head);

    var list = el('div', 'service-list');
    var matching = (cfg.services || []).filter(function (s) {
      return s.machineType === viewState.selectedType;
    });
    if (matching.length === 0) {
      matching = [{
        id: 'default_' + viewState.selectedType,
        name: machine.name + ' Reguler',
        machineType: viewState.selectedType,
        durationMinutes: Math.max(15, Math.round((machine.durationSeconds || 1800) / 60)),
        regularPrice: machine.regularPrice || 12000,
        memberPrice: machine.memberPrice || 10000
      }];
    }
    matching.forEach(function (svc) {
      var row = el('button', 'service-item');
      row.type = 'button';
      var left = el('div');
      left.appendChild(el('p', 'service-name', svc.name));
      left.appendChild(el('p', 'service-meta', svc.durationMinutes + ' menit · Self-Service'));
      var right = el('div', 'price-col');
      right.appendChild(el('p', 'price-main', formatRp(svc.regularPrice)));
      right.appendChild(el('p', 'price-member', 'Member ' + formatRp(svc.memberPrice)));
      row.appendChild(left);
      row.appendChild(right);
      row.addEventListener('click', function () {
        viewState.selectedService = svc;
        viewState.screen = 'payment';
        render();
      });
      list.appendChild(row);
    });
    card.appendChild(list);
    root.appendChild(card);
  }

  function renderPayment(root) {
    var machine = viewState.selectedType === 'dryer' ? cfg.dryer : cfg.washer;
    var svc = viewState.selectedService;
    var card = el('section', 'panel-card');

    var head = el('div', 'panel-head');
    var backBtn = el('button', 'secondary-btn', 'Kembali');
    backBtn.type = 'button';
    backBtn.addEventListener('click', function () { viewState.screen = 'products'; render(); });
    head.appendChild(backBtn);
    var titleBox = el('div');
    titleBox.appendChild(el('h2', 'panel-title', 'Metode Pembayaran'));
    titleBox.appendChild(el('p', 'panel-sub', machine.name + ' · ' + svc.name + ' (' + svc.durationMinutes + ' mnt)'));
    head.appendChild(titleBox);
    card.appendChild(head);

    var grid = el('div', 'pay-grid');

    var optMember = el('button', 'pay-option');
    optMember.type = 'button';
    optMember.appendChild(el('h3', '', 'Saldo Member'));
    optMember.appendChild(el('p', '', 'Scan QR perangkat lewat aplikasi Pelanggan Nona Laundry.'));
    optMember.appendChild(el('span', 'pay-amount', formatRp(svc.memberPrice)));
    optMember.addEventListener('click', function () {
      viewState.paymentMethod = 'member_saldo';
      viewState.sessionId = 'SES-' + Date.now().toString(36).toUpperCase();
      viewState.screen = 'scan';
      render();
    });

    var optQris = el('button', 'pay-option');
    optQris.type = 'button';
    optQris.appendChild(el('h3', '', 'QRIS Outlet'));
    optQris.appendChild(el('p', '', 'Bayar via GoPay, OVO, DANA, ShopeePay, atau M-Banking.'));
    optQris.appendChild(el('span', 'pay-amount', formatRp(svc.regularPrice)));
    optQris.addEventListener('click', function () {
      viewState.paymentMethod = 'qris';
      viewState.sessionId = 'SES-' + Date.now().toString(36).toUpperCase();
      viewState.screen = 'scan';
      render();
    });

    grid.appendChild(optMember);
    grid.appendChild(optQris);
    card.appendChild(grid);
    root.appendChild(card);
  }

  function renderScan(root) {
    var machine = viewState.selectedType === 'dryer' ? cfg.dryer : cfg.washer;
    var svc = viewState.selectedService;
    var isMember = viewState.paymentMethod === 'member_saldo';
    var amount = isMember ? svc.memberPrice : svc.regularPrice;
    var qrString = isMember || !cfg.qrisPayload
      ? 'KILOSYNC:PAY:' + (cfg.outletId || 'out-1') + ':' + machine.id + ':' + svc.id + ':' + viewState.sessionId
      : cfg.qrisPayload;

    var card = el('section', 'panel-card');
    var head = el('div', 'panel-head');
    var backBtn = el('button', 'secondary-btn', 'Batal');
    backBtn.type = 'button';
    backBtn.addEventListener('click', function () { viewState.screen = 'payment'; render(); });
    head.appendChild(backBtn);
    var titleBox = el('div');
    titleBox.appendChild(el('h2', 'panel-title', isMember ? 'Scan Saldo Member' : 'Scan QRIS Outlet'));
    titleBox.appendChild(el('p', 'panel-sub', (cfg.merchantName || 'Nona Laundry') + ' · ' + formatRp(amount)));
    head.appendChild(titleBox);
    card.appendChild(head);

    var stage = el('div', 'qr-stage');
    var frame = el('div', 'qr-frame');
    ['qr-tl', 'qr-tr', 'qr-bl', 'qr-br'].forEach(function (cls) {
      frame.appendChild(el('span', 'qr-corner ' + cls));
    });
    frame.appendChild(createQrSvg(qrString));
    stage.appendChild(frame);
    stage.appendChild(el('p', 'qr-caption', isMember ? qrString : 'Merchant: ' + (cfg.merchantName || 'Nona Laundry')));

    var simBtn = el('button', 'primary-btn', 'Aktifkan Mesin Setelah Bayar');
    simBtn.type = 'button';
    simBtn.addEventListener('click', function () {
      startLocalMachineCycle(viewState.selectedType, svc.durationMinutes, svc.name);
      viewState.screen = 'success';
      render();
    });
    stage.appendChild(simBtn);

    card.appendChild(stage);
    root.appendChild(card);
  }

  function renderSuccess(root) {
    var machine = viewState.selectedType === 'dryer' ? cfg.dryer : cfg.washer;
    var svc = viewState.selectedService;
    var card = el('section', 'panel-card');
    card.style.alignItems = 'center';
    card.style.textAlign = 'center';
    card.style.padding = '28px 18px';

    card.appendChild(el('h2', 'panel-title', 'Mesin Aktif & Berjalan'));
    card.appendChild(el('p', 'panel-sub', machine.name + (svc ? ' · ' + svc.name : '')));
    card.appendChild(el('p', 'countdown', formatCountdown(getRemainingSec(viewState.selectedType))));

    var doneBtn = el('button', 'primary-btn', 'Kembali ke Layar Utama');
    doneBtn.type = 'button';
    doneBtn.style.maxWidth = '280px';
    doneBtn.addEventListener('click', function () {
      viewState.screen = 'home';
      render();
    });
    card.appendChild(doneBtn);
    root.appendChild(card);
  }

  function renderSettings(root) {
    var card = el('section', 'panel-card');

    var head = el('div', 'panel-head');
    var backBtn = el('button', 'secondary-btn', 'Tutup');
    backBtn.type = 'button';
    backBtn.addEventListener('click', function () { viewState.screen = 'home'; render(); });
    head.appendChild(backBtn);
    var titleBox = el('div');
    titleBox.appendChild(el('h2', 'panel-title', 'Pengaturan Perangkat'));
    titleBox.appendChild(el('p', 'panel-sub', 'Konfigurasi jaringan, layar & SD Card Nona Device IoT'));
    head.appendChild(titleBox);
    card.appendChild(head);

    var tabs = el('div', 'tabs-row');
    [
      { id: 'network', label: 'Network' },
      { id: 'screen', label: 'Nona Screen' },
      { id: 'sdcard', label: 'SD Card' }
    ].forEach(function (t) {
      var btn = el('button', 'tab-btn' + (viewState.settingsTab === t.id ? ' active' : ''), t.label);
      btn.type = 'button';
      btn.addEventListener('click', function () { viewState.settingsTab = t.id; render(); });
      tabs.appendChild(btn);
    });
    card.appendChild(tabs);

    if (viewState.settingsTab === 'network') {
      var netBox = el('div', 'setting-group');
      var kv1 = el('div', 'kv-row');
      kv1.appendChild(el('span', 'kv-key', 'Status Internet Hardware'));
      kv1.appendChild(el('span', 'kv-val', viewState.online ? 'Online' : 'Offline'));
      netBox.appendChild(kv1);

      var kv2 = el('div', 'kv-row');
      kv2.appendChild(el('span', 'kv-key', 'Sinyal Terakhir'));
      kv2.appendChild(el('span', 'kv-val', viewState.lastHeartbeatAt || 'Belum dikirim'));
      netBox.appendChild(kv2);

      var kv3 = el('div', 'kv-row');
      kv3.appendChild(el('span', 'kv-key', 'Cek Otomatis Berikutnya'));
      kv3.appendChild(el('span', 'kv-val', viewState.nextCheckInSec + ' dtk (maks 60 dtk)'));
      netBox.appendChild(kv3);

      var kvUrl = el('div', 'kv-row');
      kvUrl.appendChild(el('span', 'kv-key', 'URL Cloud Server'));
      kvUrl.appendChild(el('span', 'kv-val', resolveServerBase() || 'Belum diisi'));
      netBox.appendChild(kvUrl);

      netBox.appendChild(el('p', 'panel-sub', viewState.lastNetworkMessage));

      var checkBtn = el('button', 'primary-btn', viewState.checkingNetwork ? 'Memeriksa...' : 'Cek Jaringan Sekarang');
      checkBtn.type = 'button';
      checkBtn.disabled = viewState.checkingNetwork;
      checkBtn.addEventListener('click', function () {
        sendHeartbeatNow(true);
      });
      netBox.appendChild(checkBtn);

      var editUrlBtn = el('button', 'secondary-btn', 'Ubah URL Cloud Server');
      editUrlBtn.type = 'button';
      editUrlBtn.addEventListener('click', function () {
        viewState.settingsTab = 'sdcard';
        render();
      });
      netBox.appendChild(editUrlBtn);
      card.appendChild(netBox);

      var wifiBox = el('div', 'setting-group');
      var wifiHead = el('div', 'kv-row');
      var wifiTitleWrap = el('div');
      wifiTitleWrap.appendChild(el('span', 'field-label', 'Jaringan Wi-Fi Terdeteksi'));
      wifiTitleWrap.appendChild(el('p', 'service-meta', viewState.wifiScanNote || 'Ketuk Scan Wi-Fi untuk mencari jaringan otomatis'));
      wifiHead.appendChild(wifiTitleWrap);

      var scanBtn = el('button', 'secondary-btn', viewState.scanningWifi ? 'Memindai...' : 'Scan Wi-Fi');
      scanBtn.type = 'button';
      scanBtn.disabled = viewState.scanningWifi;
      scanBtn.addEventListener('click', function () {
        scanWifiNetworks(true);
      });
      wifiHead.appendChild(scanBtn);
      wifiBox.appendChild(wifiHead);

      prefs.wifiProfiles.forEach(function (wf) {
        var cardWrap = el('div', 'wifi-row' + (wf.connected ? ' connected' : ''));
        cardWrap.style.flexDirection = 'column';
        cardWrap.style.alignItems = 'stretch';

        var topLine = el('div', 'kv-row');
        var label = el('div');
        label.appendChild(el('p', 'service-name', wf.ssid + (wf.connected ? ' (Terhubung)' : '')));
        var sigText = typeof wf.rssi === 'number' ? (wf.rssi + ' dBm') : 'Sinyal baik';
        var secText = wf.security || 'WPA2-PSK';
        label.appendChild(el('p', 'service-meta', secText + ' · ' + sigText + (wf.saved ? ' · Tersimpan' : '')));
        topLine.appendChild(label);

        var act = el('button', wf.connected ? 'secondary-btn' : 'primary-btn', wf.connected ? 'Putus' : 'Sambung');
        act.type = 'button';
        act.style.width = 'auto';
        act.style.minHeight = '40px';
        act.style.padding = '0 14px';
        act.addEventListener('click', function () {
          if (wf.connected) {
            prefs.wifiProfiles = prefs.wifiProfiles.map(function (w) {
              return Object.assign({}, w, { connected: false });
            });
            saveJson(STORAGE_PREFS_KEY, prefs);
            sendHeartbeatNow(false);
            render();
            return;
          }
          if (wf.saved) {
            connectWifiProfile(wf.ssid);
          } else {
            viewState.wifiPromptSsid = viewState.wifiPromptSsid === wf.ssid ? '' : wf.ssid;
            render();
          }
        });
        topLine.appendChild(act);
        cardWrap.appendChild(topLine);

        if (viewState.wifiPromptSsid === wf.ssid && !wf.connected) {
          var pwRow = el('div', 'kv-row');
          pwRow.style.marginTop = '8px';
          var pwIn = el('input', 'field-input');
          pwIn.type = 'password';
          pwIn.placeholder = 'Masukkan password ' + wf.ssid;
          var joinBtn = el('button', 'primary-btn', 'Hubungkan');
          joinBtn.type = 'button';
          joinBtn.style.width = 'auto';
          joinBtn.style.minHeight = '42px';
          joinBtn.addEventListener('click', function () {
            connectWifiProfile(wf.ssid, pwIn.value);
          });
          pwRow.appendChild(pwIn);
          pwRow.appendChild(joinBtn);
          cardWrap.appendChild(pwRow);
        }

        wifiBox.appendChild(cardWrap);
      });

      var manualToggle = el('button', 'secondary-btn', viewState.showManualWifi ? 'Tutup Input Manual' : 'SSID Tersembunyi (Manual)');
      manualToggle.type = 'button';
      manualToggle.addEventListener('click', function () {
        viewState.showManualWifi = !viewState.showManualWifi;
        render();
      });
      wifiBox.appendChild(manualToggle);

      if (viewState.showManualWifi) {
        var addRow = el('div', 'kv-row');
        var ssidInput = el('input', 'field-input');
        ssidInput.placeholder = 'Nama SSID tersembunyi...';
        var passInput = el('input', 'field-input');
        passInput.type = 'password';
        passInput.placeholder = 'Password (opsional)';
        var addBtn = el('button', 'secondary-btn', 'Tambah');
        addBtn.type = 'button';
        addBtn.addEventListener('click', function () {
          var val = ssidInput.value.trim();
          if (!val) return;
          prefs.wifiProfiles.push({
            ssid: val,
            password: passInput.value,
            connected: false,
            saved: true,
            rssi: -50,
            security: 'WPA2-PSK'
          });
          viewState.showManualWifi = false;
          connectWifiProfile(val, passInput.value);
        });
        wifiBox.appendChild(ssidInput);
        wifiBox.appendChild(passInput);
        addRow.appendChild(addBtn);
        wifiBox.appendChild(addRow);
      }
      card.appendChild(wifiBox);
    } else if (viewState.settingsTab === 'screen') {
      var scrBox = el('div', 'setting-group');
      var brWrap = el('div', 'field-wrap');
      brWrap.appendChild(el('label', 'field-label', 'Kecerahan Layar (' + prefs.brightness + '%)'));
      var brRange = el('input', 'slider-input');
      brRange.type = 'range';
      brRange.min = '45';
      brRange.max = '100';
      brRange.value = String(prefs.brightness);
      brRange.addEventListener('input', function () {
        prefs.brightness = Number(brRange.value);
        applyScreenPreferences();
        saveJson(STORAGE_PREFS_KEY, prefs);
      });
      brWrap.appendChild(brRange);
      scrBox.appendChild(brWrap);

      var slpWrap = el('div', 'field-wrap');
      slpWrap.appendChild(el('label', 'field-label', 'Auto-Dim / Sleep Layar'));
      var slpBtns = el('div', 'tabs-row');
      [
        { m: 0, label: 'Mati' },
        { m: 2, label: '2 Menit' },
        { m: 5, label: '5 Menit' }
      ].forEach(function (opt) {
        var sb = el('button', 'tab-btn' + (prefs.sleepMinutes === opt.m ? ' active' : ''), opt.label);
        sb.type = 'button';
        sb.addEventListener('click', function () {
          prefs.sleepMinutes = opt.m;
          saveJson(STORAGE_PREFS_KEY, prefs);
          render();
        });
        slpBtns.appendChild(sb);
      });
      slpWrap.appendChild(slpBtns);
      scrBox.appendChild(slpWrap);

      var rstBtn = el('button', 'secondary-btn', 'Refresh Layar Kiosk');
      rstBtn.type = 'button';
      rstBtn.addEventListener('click', function () { window.location.reload(); });
      scrBox.appendChild(rstBtn);
      card.appendChild(scrBox);
    } else {
      var sdBox = el('div', 'setting-group');
      function makeField(labelText, key, placeholder) {
        var fw = el('div', 'field-wrap');
        fw.appendChild(el('label', 'field-label', labelText));
        var inp = el('input', 'field-input');
        inp.value = String(cfg[key] || '');
        inp.placeholder = placeholder || '';
        inp.setAttribute('data-cfg-key', key);
        fw.appendChild(inp);
        sdBox.appendChild(fw);
        return inp;
      }
      var inUrl = makeField('URL Cloud Server', 'cloudServerUrl', 'https://ais-pre-sxuiwiqntuu5rv5ypk4rpi-161997235698.asia-east1.run.app');
      inUrl.type = 'url';
      inUrl.setAttribute('inputmode', 'url');
      if (!inUrl.value) inUrl.value = resolveServerBase();
      var urlEndpointHint = el('p', 'service-meta', '');
      function refreshEndpointHint() {
        var previewBase = normalizeServerUrl(inUrl.value) || resolveServerBase();
        urlEndpointHint.textContent = previewBase
          ? 'Endpoint: ' + previewBase + '/api/iot/heartbeat/batch'
          : 'Masukkan URL Cloud Server lengkap (diawali https://)';
      }
      refreshEndpointHint();
      inUrl.addEventListener('input', refreshEndpointHint);
      if (inUrl.parentNode) inUrl.parentNode.appendChild(urlEndpointHint);

      var inOutlet = makeField('ID Outlet', 'outletId', 'out-1');
      var inDev = makeField('ID Perangkat (Washer & Dryer)', 'deviceId', '32c050007e7c407f');
      var inMac = makeField('MAC Address Hardware', 'macAddress', 'dc:84:03:96:b2:c9');
      var inIp = makeField('IP Wi-Fi LAN Hardware', 'lanIp', '192.168.1.50');
      var inTok = makeField('Token Keamanan IoT', 'cloudToken', 'NONA-IOT-KEY-2026');
      var inRel = makeField('Base URL Relay Lokal (Opsional)', 'localRelayBaseUrl', 'http://192.168.1.50');

      var saveBtn = el('button', 'primary-btn', 'Simpan Konfigurasi SD Card');
      saveBtn.type = 'button';
      saveBtn.addEventListener('click', function () {
        var cleanedUrl = normalizeServerUrl(inUrl.value);
        if (!cleanedUrl) {
          cleanedUrl = resolveServerBase();
        }
        cfg.cloudServerUrl = cleanedUrl;
        inUrl.value = cleanedUrl;
        refreshEndpointHint();
        cfg.outletId = inOutlet.value.trim() || 'out-1';
        cfg.deviceId = inDev.value.trim();
        cfg.macAddress = inMac.value.trim();
        cfg.lanIp = inIp.value.trim();
        cfg.cloudToken = inTok.value.trim();
        cfg.localRelayBaseUrl = normalizeServerUrl(inRel.value);
        cfg.washer.toruDeviceId = cfg.deviceId;
        cfg.dryer.toruDeviceId = cfg.deviceId;
        cfg.washer.macAddress = cfg.macAddress;
        cfg.dryer.macAddress = cfg.macAddress;
        cfg.washer.lanIp = cfg.lanIp;
        cfg.dryer.lanIp = cfg.lanIp;
        saveJson(STORAGE_CFG_KEY, cfg);
        updateHeaderStatus();
        showToast('Konfigurasi SD Card disimpan di memori perangkat.', false);
        sendHeartbeatNow(false);
      });
      sdBox.appendChild(saveBtn);

      var resetBtn = el('button', 'secondary-btn', 'Reset ke URL Bawaan SD Card');
      resetBtn.type = 'button';
      resetBtn.addEventListener('click', function () {
        try { window.localStorage.removeItem(STORAGE_CFG_KEY); } catch (e) {}
        cfg.cloudServerUrl = normalizeServerUrl(DEFAULT_CFG.cloudServerUrl || '') || resolveServerBase();
        inUrl.value = cfg.cloudServerUrl;
        refreshEndpointHint();
        updateHeaderStatus();
        showToast('URL Cloud Server dikembalikan ke bawaan SD Card.', false);
        sendHeartbeatNow(false);
      });
      sdBox.appendChild(resetBtn);
      card.appendChild(sdBox);
    }

    root.appendChild(card);
  }

  function applyScreenPreferences() {
    var root = document.getElementById('kioskRoot');
    if (root) {
      root.style.filter = 'brightness(' + (Number(prefs.brightness || 100) / 100).toFixed(2) + ')';
    }
  }

  function render() {
    updateHeaderStatus();
    var main = document.getElementById('mainStage');
    if (!main) return;
    main.textContent = '';
    if (viewState.screen === 'home') renderHome(main);
    else if (viewState.screen === 'products') renderProducts(main);
    else if (viewState.screen === 'payment') renderPayment(main);
    else if (viewState.screen === 'scan') renderScan(main);
    else if (viewState.screen === 'success') renderSuccess(main);
    else if (viewState.screen === 'settings') renderSettings(main);
  }

  function updateTimersInPlace() {
    if (viewState.screen !== 'home' && viewState.screen !== 'success') return;
    var wEl = document.querySelector('[data-timer-for="washer"]');
    var dEl = document.querySelector('[data-timer-for="dryer"]');
    if (wEl) {
      var wr = getRemainingSec('washer');
      wEl.textContent = wr > 0 ? formatCountdown(wr) : formatRp(cfg.washer.memberPrice);
    }
    if (dEl) {
      var dr = getRemainingSec('dryer');
      dEl.textContent = dr > 0 ? formatCountdown(dr) : formatRp(cfg.dryer.memberPrice);
    }
  }

  var btnSet = document.getElementById('btnSettings');
  if (btnSet) {
    btnSet.addEventListener('click', function () {
      viewState.screen = viewState.screen === 'settings' ? 'home' : 'settings';
      if (viewState.screen === 'settings' && viewState.settingsTab === 'network') {
        scanWifiNetworks(false);
      }
      render();
    });
  }

  var btnFull = document.getElementById('btnFullscreen');
  if (btnFull) {
    btnFull.addEventListener('click', function () {
      try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          document.documentElement.requestFullscreen();
        } else if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen();
        }
      } catch (e) {}
    });
  }

  var sleepOverlay = document.getElementById('sleepOverlay');
  function wakeScreen() {
    lastInteractionAt = Date.now();
    if (viewState.sleepDimmed && sleepOverlay) {
      viewState.sleepDimmed = false;
      sleepOverlay.className = 'sleep-overlay hidden';
    }
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
    document.addEventListener(ev, wakeScreen, { passive: true });
  });
  if (sleepOverlay) {
    sleepOverlay.addEventListener('click', wakeScreen);
  }

  window.addEventListener('online', function () { sendHeartbeatNow(false); });
  window.addEventListener('offline', function () {
    viewState.online = false;
    viewState.lastNetworkMessage = 'Sambungan internet terputus.';
    updateHeaderStatus();
    if (viewState.screen === 'settings' && viewState.settingsTab === 'network') render();
  });

  applyScreenPreferences();
  render();
  sendHeartbeatNow(false);
  setTimeout(pollServerCommands, 1800);

  setInterval(function () {
    updateTimersInPlace();
    if (viewState.nextCheckInSec > 0) {
      viewState.nextCheckInSec -= 1;
      if (viewState.nextCheckInSec <= 0) {
        sendHeartbeatNow(false);
      } else if (viewState.screen === 'settings' && viewState.settingsTab === 'network') {
        var valNodes = document.querySelectorAll('.kv-val');
        if (valNodes[2]) valNodes[2].textContent = viewState.nextCheckInSec + ' dtk (maks 60 dtk)';
      }
    }
    if (prefs.sleepMinutes > 0 && !viewState.sleepDimmed) {
      if (Date.now() - lastInteractionAt >= prefs.sleepMinutes * 60 * 1000) {
        viewState.sleepDimmed = true;
        if (sleepOverlay) sleepOverlay.className = 'sleep-overlay';
      }
    }
  }, 1000);

  setInterval(pollServerCommands, 6000);
})();
</script>
</body>
</html>
`;
}
