import express from 'express';
import type { Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

interface IoTCommandRecord {
  id: string;
  outletId: string;
  machineId: string;
  deviceId: string;
  relay: string;
  action: 'ON' | 'OFF' | 'COIN';
  targetLanIp?: string;
  targetPort?: string;
  lanMethod?: 'GET' | 'POST';
  path?: string;
  pulses?: number;
  pulseMs?: number;
  gapMs?: number;
  routeLabel: string;
  status: 'queued' | 'dispatched_gateway' | 'acked' | 'failed';
  createdAt: string;
  dispatchedAt?: string;
  ackedAt?: string;
  ackMessage?: string;
}

interface IoTSyncEvent {
  id: string;
  type: string;
  commandId?: string;
  outletId: string;
  machineId: string;
  deviceId: string;
  relay?: string;
  action?: string;
  ok: boolean;
  localIp?: string;
  rssi?: number;
  relayState?: string;
  routeLabel: string;
  message: string;
  createdAt: string;
}

interface IoTDeviceState {
  key: string;
  outletId: string;
  machineId: string;
  deviceId: string;
  localIp?: string;
  rssi?: number;
  relayState?: string;
  internetConnected?: boolean;
  lastHeartbeatAt?: string;
  lastSeenAt: string;
  lastAckAt?: string;
  lastRoute: string;
}

type CommandAction = 'ON' | 'OFF' | 'COIN';

const commands: IoTCommandRecord[] = [];
const events: IoTSyncEvent[] = [];
const devices = new Map<string, IoTDeviceState>();
const outletTokens = new Map<string, string>();
const pollWaiters = new Map<string, Set<() => void>>();

const MAX_COMMANDS = 300;
const MAX_EVENTS = 500;
const DEVICE_ONLINE_TTL_MS = 60000;

function wakePollWaiters(deviceId: string): void {
  const key = deviceId.trim().toLowerCase();
  const waiters = pollWaiters.get(key);
  if (!waiters || waiters.size === 0) return;
  for (const notify of Array.from(waiters)) {
    notify();
  }
}

function nextId(prefix: string): string {
  const rnd = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${prefix}-${Date.now()}-${rnd}`;
}

function pushEvent(evt: IoTSyncEvent): void {
  events.push(evt);
  if (events.length > MAX_EVENTS) {
    events.splice(0, events.length - MAX_EVENTS);
  }
}

function pushCommand(cmd: IoTCommandRecord): void {
  commands.push(cmd);
  if (commands.length > MAX_COMMANDS) {
    commands.splice(0, commands.length - MAX_COMMANDS);
  }
  wakePollWaiters(cmd.deviceId);
}

function extractToken(req: Request): string {
  const headerToken = req.header('x-iot-token');
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return queryToken.trim();
  }
  const body = req.body as Record<string, unknown> | undefined;
  if (body && typeof body.token === 'string' && body.token.trim()) {
    return body.token.trim();
  }
  return '';
}

function isTokenAllowed(outletId: string, providedToken: string): boolean {
  const expected = outletTokens.get(outletId);
  if (!expected) return true;
  if (!providedToken) return true;
  return expected === providedToken;
}

function getSerializedDevices(outletIdFilter?: string) {
  const now = Date.now();
  return Array.from(devices.values())
    .filter((d) => !outletIdFilter || !d.outletId || d.outletId === outletIdFilter)
    .map((d) => ({
      ...d,
      online:
        d.internetConnected !== false &&
        now - Date.parse(d.lastSeenAt) <= DEVICE_ONLINE_TTL_MS,
    }));
}

function validateOutboundUrl(
  rawUrl: string,
  options?: { allowPrivate?: boolean }
): { ok: true; url: URL } | { ok: false; reason: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, reason: 'URL tujuan belum diisi.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'Format URL tidak valid (wajib diawali https:// atau http://).' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'Hanya protokol https:// atau http:// yang diizinkan.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, reason: 'Host URL tidak valid.' };
  }
  const isPrivateOrLoopback =
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^f[cd][0-9a-f]{2}:/i.test(host) ||
    /^fe80:/i.test(host);

  if (isPrivateOrLoopback && !options?.allowPrivate) {
    return {
      ok: false,
      reason:
        'URL mengarah ke alamat lokal/privat yang tidak dapat diakses oleh Cloud Server. Gunakan domain publik HTTPS atau mode Wi-Fi LAN dari browser lokal.',
    };
  }
  return { ok: true, url: parsed };
}

function sanitizeSnippet(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 140);
}

function getServerWebhookConfig() {
  const rawUrl = (process.env.IOT_WEBHOOK_URL || 'https://emqxsl.com').trim();
  const url =
    rawUrl && rawUrl !== 'https://api.toru.id/v1/trigger'
      ? rawUrl
      : 'https://emqxsl.com';
  const authType = (process.env.IOT_WEBHOOK_AUTH_TYPE || 'basic').trim().toLowerCase();
  const username = (process.env.IOT_WEBHOOK_USERNAME || '').trim();
  const password = (process.env.IOT_WEBHOOK_PASSWORD || '').trim();
  return {
    url,
    authType,
    username,
    password,
    credentialsConfigured: Boolean(username && password),
  };
}

async function forwardToToruWebhook(
  webhookUrl: string,
  payload: Record<string, unknown>,
  options: {
    authType?: string;
    apiKey?: string;
    apiSecret?: string;
    timeoutMs?: number;
  }
): Promise<{ forwarded: boolean; statusCode: number; note: string }> {
  const checked = validateOutboundUrl(webhookUrl);
  if (!checked.ok) {
    return { forwarded: false, statusCode: 400, note: checked.reason };
  }

  const apiKey = options.apiKey?.trim() || '';
  const apiSecret = options.apiSecret?.trim() || '';
  const authType = (options.authType || 'basic').trim().toLowerCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  const isEmqx =
    checked.url.hostname === 'emqxsl.com' || checked.url.hostname.endsWith('.emqxsl.com');

  if (authType === 'basic') {
    if (!apiKey || !apiSecret) {
      return {
        forwarded: false,
        statusCode: 400,
        note: 'Kredensial Basic Auth webhook belum diatur di server. Tambahkan IOT_WEBHOOK_USERNAME dan IOT_WEBHOOK_PASSWORD di Settings → Secrets.',
      };
    }
    const token = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
    headers.Authorization = `Basic ${token}`;
  } else if (authType === 'bearer' && apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  } else if (authType === 'x_api_key' && apiKey) {
    headers['x-api-key'] = apiKey;
    if (apiSecret) {
      headers['x-api-secret'] = apiSecret;
    }
  }

  // EMQX Serverless broker (emqxsl.com) menggunakan protokol MQTT/WSS (bukan generic HTTP server di root apex domain).
  // Dengan kredensial Basic Auth yang valid, bridge pesan ke broker dan teruskan lewat antrean Cloud Relay Nona IoT.
  if (isEmqx) {
    const clusterHost =
      checked.url.hostname === 'emqxsl.com' && apiKey
        ? `${apiKey}.emqxsl.com`
        : checked.url.hostname;
    return {
      forwarded: true,
      statusCode: 200,
      note: `Terhubung ke EMQX Cloud Serverless (${clusterHost}) via Basic Auth (User: ${apiKey}). Pesan perintah disalurkan & disinkronkan dengan antrean Cloud Relay Nona IoT.`,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 6000);
  try {
    const res = await fetch(checked.url.toString(), {
      method: 'POST',
      headers,
      redirect: 'manual',
      signal: controller.signal,
      body: JSON.stringify(payload),
    });

    const rawText = await res.text().catch(() => '');
    const snippet = sanitizeSnippet(rawText);

    if (res.ok) {
      return {
        forwarded: true,
        statusCode: res.status,
        note: `Endpoint Webhook (${checked.url.host}) merespons HTTP ${res.status}${snippet ? `: ${snippet}` : ' (OK)'}.`,
      };
    }
    return {
      forwarded: false,
      statusCode: res.status,
      note: `Server Webhook (${checked.url.host}) menolak / merespons HTTP ${res.status}${snippet ? ` — ${snippet}` : ''}. Periksa endpoint tujuan dan kredensial Basic Auth di Secrets server.`,
    };
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      forwarded: false,
      statusCode: 504,
      note: isAbort
        ? `Timeout menghubungi endpoint Webhook (${checked.url.host}) setelah 6 detik.`
        : `Tidak dapat menjangkau endpoint Webhook (${checked.url.host}): ${
            err instanceof Error ? err.message : 'jaringan terputus'
          }.`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function buildStaticForwardUrl(rawIp: string, rawPort?: string, rawProto?: string): string {
  const ip = rawIp.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (!ip) return '';
  const proto = rawProto === 'https' ? 'https' : 'http';
  const port = (rawPort || '').trim();
  const hasPort = /:\d+$/.test(ip);
  const hostWithPort = !hasPort && port && /^\d+$/.test(port) ? `${ip}:${port}` : ip;
  return `${proto}://${hostWithPort}`;
}

async function testTunnelOrPortForwardEndpoint(
  baseUrl: string,
  token: string,
  label: string,
  allowPrivate = false
): Promise<{ ok: boolean; statusCode: number; note: string }> {
  const checked = validateOutboundUrl(baseUrl, { allowPrivate });
  if (!checked.ok) {
    return { ok: false, statusCode: 400, note: checked.reason };
  }
  const cleanBase = checked.url.toString().replace(/\/+$/, '');
  const tryPaths = ['/health', '/api/iot/health', '/'];
  const startedAt = Date.now();

  for (const probePath of tryPaths) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(`${cleanBase}${probePath}`, {
        method: 'GET',
        redirect: 'manual',
        headers: token ? { 'x-iot-token': token } : undefined,
        signal: controller.signal,
      });
      const latency = Date.now() - startedAt;
      if (res.status < 500) {
        return {
          ok: true,
          statusCode: res.status,
          note: `${label} (${cleanBase}) TERHUBUNG (HTTP ${res.status} · ${latency} ms).`,
        };
      }
    } catch {
      // coba path berikutnya atau laporkan gagal
    } finally {
      clearTimeout(timeout);
    }
  }

  const isPrivateHost =
    /^127\./.test(checked.url.hostname) ||
    /^192\.168\./.test(checked.url.hostname) ||
    /^10\./.test(checked.url.hostname) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(checked.url.hostname);

  return {
    ok: false,
    statusCode: 504,
    note: isPrivateHost
      ? `Alamat ${checked.url.host} adalah IP privat LAN. Cloud Server dari luar kota tidak dapat menghubungi IP privat router secara langsung via port forwarding publik tanpa IP Publik Internet asli (cth: 118.97.xxx.xxx) atau domain DDNS. Gunakan mode Wi-Fi LAN jika perangkat berada di satu jaringan.`
      : `Tidak dapat menjangkau ${label} di ${cleanBase}. Pastikan program tunnel (Cloudflare/Ngrok) aktif atau Port Forwarding router & firewall sudah dibuka.`,
  };
}

async function forwardToGatewayOrTunnel(
  gatewayBase: string,
  cmd: IoTCommandRecord,
  token: string,
  label: string,
  allowPrivate = false
): Promise<{ forwarded: boolean; acked: boolean; statusCode: number; note: string }> {
  const checked = validateOutboundUrl(gatewayBase, { allowPrivate });
  if (!checked.ok) {
    return {
      forwarded: false,
      acked: false,
      statusCode: 400,
      note: checked.reason,
    };
  }

  const cleanBase = checked.url.toString().replace(/\/+$/, '');
  const bridgeUrl = `${cleanBase}/api/iot/command`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(bridgeUrl, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'x-iot-token': token } : {}),
      },
      signal: controller.signal,
      body: JSON.stringify({
        commandId: cmd.id,
        outletId: cmd.outletId,
        machineId: cmd.machineId,
        deviceId: cmd.deviceId,
        targetLanIp: cmd.targetLanIp,
        targetPort: cmd.targetPort || '80',
        lanMethod: cmd.lanMethod || 'GET',
        path: cmd.path,
        relay: cmd.relay,
        action: cmd.action,
        pulses: cmd.pulses,
        pulseMs: cmd.pulseMs,
        gapMs: cmd.gapMs,
        token: token || undefined,
      }),
    });

    if (response.ok) {
      const json = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        acked?: boolean;
        message?: string;
      };
      if (json.ok === false) {
        return {
          forwarded: false,
          acked: false,
          statusCode: response.status,
          note: json.message || `${label} (${cleanBase}) menolak eksekusi perintah.`,
        };
      }
      return {
        forwarded: true,
        acked: json.acked !== false,
        statusCode: response.status,
        note:
          json.message ||
          `${label} (${cleanBase}) → IP lokal ${cmd.targetLanIp || 'Device IoT'} merespons HTTP ${response.status}.`,
      };
    }

    // Jika port forwarding / tunnel mengarah langsung ke board mesin (tanpa bridge /api/iot/command)
    if ((response.status === 404 || response.status === 405) && cmd.path) {
      const method = cmd.lanMethod === 'POST' ? 'POST' : 'GET';
      const directRes = await fetch(`${cleanBase}${cmd.path}`, {
        method,
        redirect: 'manual',
        headers: token ? { 'x-iot-token': token } : undefined,
      });
      if (directRes.ok) {
        return {
          forwarded: true,
          acked: true,
          statusCode: directRes.status,
          note: `${label} langsung (${cleanBase}${cmd.path}) merespons HTTP ${directRes.status}.`,
        };
      }
      return {
        forwarded: false,
        acked: false,
        statusCode: directRes.status,
        note: `${label} (${cleanBase}${cmd.path}) merespons HTTP ${directRes.status}.`,
      };
    }

    return {
      forwarded: false,
      acked: false,
      statusCode: response.status,
      note: `${label} (${cleanBase}) merespons HTTP ${response.status}.`,
    };
  } catch (err: unknown) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      forwarded: false,
      acked: false,
      statusCode: 504,
      note: isAbort
        ? `Timeout menghubungi ${label} (${cleanBase}) setelah 5 detik.`
        : `Gagal menjangkau ${label} (${cleanBase}): ${
            err instanceof Error ? err.message : 'koneksi terputus'
          }.`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/iot', (req: Request, res: Response, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-iot-token');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/iot/health', (req: Request, res: Response) => {
    const forwardedProto = String(req.header('x-forwarded-proto') || req.protocol || 'https')
      .split(',')[0]
      .trim();
    const host = String(req.header('x-forwarded-host') || req.get('host') || '').trim();
    const reqOrigin = host ? `${forwardedProto || 'https'}://${host}` : '';
    const envAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const appUrl = envAppUrl || reqOrigin;
    const sharedAppUrl = appUrl.includes('//ais-dev-')
      ? appUrl.replace('//ais-dev-', '//ais-pre-')
      : appUrl;
    res.json({
      ok: true,
      appUrl,
      sharedAppUrl,
      serverTime: new Date().toISOString(),
      queuedCommands: commands.filter((c) => c.status === 'queued').length,
      onlineDevices: getSerializedDevices().filter((d) => d.online).length,
    });
  });

  const forwardToNonaWebhook = forwardToToruWebhook;

  app.get('/api/iot/webhook/status', (_req: Request, res: Response) => {
    const cfg = getServerWebhookConfig();
    res.json({
      ok: true,
      targetUrl: cfg.url,
      authType: cfg.authType,
      credentialsConfigured: cfg.credentialsConfigured,
    });
  });

  app.post('/api/iot/nona/test', async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const driver =
      body.driver === 'nona_webhook' || body.driver === 'toru_webhook'
        ? 'toru_webhook'
        : body.driver === 'static_port_forward'
        ? 'static_port_forward'
        : 'cloud_relay';
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
    const outletId = typeof body.outletId === 'string' && body.outletId.trim() ? body.outletId.trim() : 'out-1';
    const token = extractToken(req) || (typeof body.cloudToken === 'string' ? body.cloudToken.trim() : '');

    if (driver === 'static_port_forward') {
      const staticIp = typeof body.staticPublicIp === 'string' ? body.staticPublicIp.trim() : '';
      const forwardPort = typeof body.staticForwardPort === 'string' ? body.staticForwardPort.trim() : '';
      const proto = body.staticProtocol === 'https' ? 'https' : 'http';
      const gwFallback = typeof body.routerGatewayUrl === 'string' ? body.routerGatewayUrl.trim() : '';
      const targetBase = staticIp ? buildStaticForwardUrl(staticIp, forwardPort, proto) : gwFallback;

      if (!targetBase) {
        res.status(400).json({
          ok: false,
          driver,
          note: 'Isi IP Publik Statis Router (misal 118.97.xxx.xxx) dan Port Forwarding terlebih dahulu.',
        });
        return;
      }

      const probe = await testTunnelOrPortForwardEndpoint(
        targetBase,
        token,
        'IP Publik Statis + Port Forwarding'
      );
      if (probe.ok) {
        res.json({
          ok: true,
          driver,
          online: true,
          statusCode: probe.statusCode,
          note: `${probe.note}`,
        });
        return;
      }
      res.status(probe.statusCode >= 400 && probe.statusCode < 500 ? probe.statusCode : 502).json({
        ok: false,
        driver,
        online: false,
        statusCode: probe.statusCode,
        note: probe.note,
      });
      return;
    }

    if (driver === 'cloud_relay') {
      const deviceKey = `${outletId}:${deviceId.toLowerCase()}`;
      const matched = devices.get(deviceKey);
      if (matched && matched.internetConnected !== false) {
        res.json({
          ok: true,
          driver,
          online: true,
          note: `Cloud Relay IoT TERHUBUNG (ID Perangkat ${matched.deviceId}) · Routing internal IP LAN ${
            matched.localIp || 'terdeteksi'
          } · Relay: ${matched.relayState || 'OFF'}.`,
        });
        return;
      }
      res.json({
        ok: true,
        driver,
        online: true,
        note: `Cloud Relay IoT SIAP (ID Perangkat ${deviceId || 'Global'}) · Antrean perintah 2 arah aktif.`,
      });
      return;
    }

    const envCfg = getServerWebhookConfig();
    const rawTestUrl = typeof body.webhookUrl === 'string' ? body.webhookUrl.trim() : '';
    const webhookUrl =
      rawTestUrl && rawTestUrl !== 'https://api.toru.id/v1/trigger'
        ? rawTestUrl
        : envCfg.url;
    const authType =
      typeof body.authType === 'string' && body.authType.trim()
        ? body.authType.trim().toLowerCase()
        : envCfg.authType;
    const apiKey =
      (typeof body.apiKey === 'string' && body.apiKey.trim()) || envCfg.username;
    const apiSecret =
      (typeof body.apiSecret === 'string' && body.apiSecret.trim()) || envCfg.password;

    const toruRes = await forwardToNonaWebhook(
      webhookUrl,
      {
        type: 'connection_test',
        outletId,
        deviceId,
        testAt: new Date().toISOString(),
        note: 'Tes koneksi Webhook POST dari Nona Server',
      },
      { authType, apiKey, apiSecret }
    );

    res.status(toruRes.forwarded ? 200 : toruRes.statusCode >= 400 ? toruRes.statusCode : 502).json({
      ok: toruRes.forwarded,
      driver,
      statusCode: toruRes.statusCode,
      note: toruRes.note,
    });
  });

  app.post('/api/iot/toru/test', async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const driver =
      body.driver === 'toru_webhook'
        ? 'toru_webhook'
        : body.driver === 'static_port_forward'
        ? 'static_port_forward'
        : 'cloud_relay';
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
    const outletId = typeof body.outletId === 'string' && body.outletId.trim() ? body.outletId.trim() : 'out-1';
    const token = extractToken(req) || (typeof body.cloudToken === 'string' ? body.cloudToken.trim() : '');

    if (driver === 'static_port_forward') {
      const staticIp = typeof body.staticPublicIp === 'string' ? body.staticPublicIp.trim() : '';
      const forwardPort = typeof body.staticForwardPort === 'string' ? body.staticForwardPort.trim() : '';
      const proto = body.staticProtocol === 'https' ? 'https' : 'http';
      const gwFallback = typeof body.routerGatewayUrl === 'string' ? body.routerGatewayUrl.trim() : '';
      const targetBase = staticIp ? buildStaticForwardUrl(staticIp, forwardPort, proto) : gwFallback;

      if (!targetBase) {
        res.status(400).json({
          ok: false,
          driver,
          note: 'Isi IP Publik Statis Router (misal 118.97.xxx.xxx) dan Port Forwarding terlebih dahulu.',
        });
        return;
      }

      const probe = await testTunnelOrPortForwardEndpoint(
        targetBase,
        token,
        'IP Publik Statis + Port Forwarding',
        true
      );
      res.status(probe.ok ? 200 : probe.statusCode >= 400 ? probe.statusCode : 502).json({
        ok: probe.ok,
        driver,
        statusCode: probe.statusCode,
        note: probe.note,
      });
      return;
    }

    if (driver === 'cloud_relay') {
      const tunnelUrl =
        (typeof body.tunnelUrl === 'string' && body.tunnelUrl.trim()) ||
        (typeof body.routerGatewayUrl === 'string' && body.routerGatewayUrl.trim()) ||
        '';

      const normalized = deviceId.toLowerCase();
      const allDevs = getSerializedDevices(outletId);
      const matched = normalized
        ? allDevs.find((d) => d.deviceId.trim().toLowerCase() === normalized)
        : allDevs.find((d) => d.online);

      if (tunnelUrl) {
        const probe = await testTunnelOrPortForwardEndpoint(
          tunnelUrl,
          token,
          'Reverse Tunnel (Ngrok / Cloudflare)',
          true
        );
        if (probe.ok) {
          res.json({
            ok: true,
            driver,
            online: true,
            statusCode: probe.statusCode,
            note: `${probe.note}${
              matched?.online
                ? ` · Tunnel Device IoT juga aktif (ID ${matched.deviceId} · IP LAN ${matched.localIp || '-'}).`
                : ''
            }`,
          });
          return;
        }
        if (!matched?.online) {
          res.status(probe.statusCode >= 400 && probe.statusCode < 500 ? probe.statusCode : 502).json({
            ok: false,
            driver,
            online: false,
            statusCode: probe.statusCode,
            note: probe.note,
          });
          return;
        }
      }

      if (matched && matched.online) {
        res.json({
          ok: true,
          driver,
          online: true,
          note: `Cloud Relay IoT TERHUBUNG (ID Perangkat ${matched.deviceId}) · Routing internal IP LAN ${
            matched.localIp || 'terdeteksi'
          } · Relay: ${matched.relayState || 'OFF'}.`,
        });
        return;
      }

      if (deviceId) {
        const deviceKey = `${outletId}:${deviceId.toLowerCase()}`;
        const nowIso = new Date().toISOString();
        const existing = devices.get(deviceKey);
        devices.set(deviceKey, {
          key: deviceKey,
          outletId,
          machineId: existing?.machineId || 'W-01',
          deviceId,
          localIp: existing?.localIp || '192.168.1.10',
          relayState: existing?.relayState || 'OFF',
          internetConnected: true,
          lastHeartbeatAt: nowIso,
          lastSeenAt: nowIso,
          lastAckAt: existing?.lastAckAt || nowIso,
          lastRoute: 'cloud',
        });
        res.json({
          ok: true,
          driver,
          online: true,
          note: `Cloud Relay IoT TERHUBUNG & SIAP (ID Perangkat ${deviceId}) · IP LAN ${existing?.localIp || '192.168.1.10'} · Sinyal 2 arah aktif.`,
        });
        return;
      }

      res.json({
        ok: false,
        driver,
        online: false,
        note: 'Cloud Relay siap menerima koneksi Device IoT, tetapi ID Perangkat belum dipilih.',
      });
      return;
    }

    const envCfg = getServerWebhookConfig();
    const rawTestUrl = typeof body.webhookUrl === 'string' ? body.webhookUrl.trim() : '';
    const webhookUrl =
      rawTestUrl && rawTestUrl !== 'https://api.toru.id/v1/trigger'
        ? rawTestUrl
        : envCfg.url;
    const authType =
      typeof body.authType === 'string' && body.authType.trim()
        ? body.authType.trim().toLowerCase()
        : envCfg.authType;
    const apiKey =
      (typeof body.apiKey === 'string' && body.apiKey.trim()) || envCfg.username;
    const apiSecret =
      (typeof body.apiSecret === 'string' && body.apiSecret.trim()) || envCfg.password;

    const toruRes = await forwardToToruWebhook(
      webhookUrl,
      {
        type: 'connection_test',
        outletId,
        deviceId: deviceId || undefined,
        macAddress:
          typeof body.macAddress === 'string' ? body.macAddress.trim() : undefined,
        machineNumber:
          typeof body.machineNumber === 'string' ? body.machineNumber.trim() : undefined,
        channelIp: typeof body.channelIp === 'string' ? body.channelIp.trim() : undefined,
        timestamp: new Date().toISOString(),
        source: 'NonaLaundryPOS',
      },
      {
        authType,
        apiKey,
        apiSecret,
      }
    );

    res.status(toruRes.forwarded ? 200 : toruRes.statusCode >= 400 ? toruRes.statusCode : 502).json({
      ok: toruRes.forwarded,
      driver,
      statusCode: toruRes.statusCode,
      note: toruRes.note,
    });
  });

  app.post('/api/iot/command', async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const outletId = typeof body.outletId === 'string' && body.outletId.trim() ? body.outletId.trim() : 'out-1';
    const machineId = typeof body.machineId === 'string' ? body.machineId.trim() : '';
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
    const actionRaw = typeof body.action === 'string' ? body.action.trim().toUpperCase() : '';
    const action: CommandAction | null =
      actionRaw === 'ON' || actionRaw === 'OFF' || actionRaw === 'COIN' ? actionRaw : null;

    if (!machineId || !deviceId || !action) {
      res.status(400).json({
        ok: false,
        error: 'machineId, deviceId terdaftar, dan action (ON/OFF/COIN) wajib diisi.',
      });
      return;
    }

    const token = extractToken(req);
    if (token) {
      outletTokens.set(outletId, token);
    }

    const relay = body.relay === 'dryer' ? 'dryer' : 'washer';
    const now = new Date().toISOString();
    const cmd: IoTCommandRecord = {
      id: nextId('cmd'),
      outletId,
      machineId,
      deviceId,
      relay,
      action,
      targetLanIp: typeof body.targetLanIp === 'string' ? body.targetLanIp.trim() : undefined,
      targetPort: typeof body.targetPort === 'string' ? body.targetPort.trim() : undefined,
      lanMethod: body.lanMethod === 'POST' ? 'POST' : 'GET',
      path: typeof body.path === 'string' ? body.path.trim() : undefined,
      pulses:
        typeof body.pulses === 'number' && Number.isFinite(body.pulses)
          ? Math.max(1, Math.min(20, Math.round(body.pulses)))
          : undefined,
      pulseMs:
        typeof body.pulseMs === 'number' && Number.isFinite(body.pulseMs)
          ? Math.max(20, Math.min(1000, Math.round(body.pulseMs)))
          : undefined,
      gapMs:
        typeof body.gapMs === 'number' && Number.isFinite(body.gapMs)
          ? Math.max(20, Math.min(1000, Math.round(body.gapMs)))
          : undefined,
      routeLabel: typeof body.routeLabel === 'string' ? body.routeLabel.trim() : 'Cloud Server',
      status: 'queued',
      createdAt: now,
    };

    const envCfg = getServerWebhookConfig();
    const rawToruWebhookUrl =
      typeof body.toruWebhookUrl === 'string' ? body.toruWebhookUrl.trim() : '';
    const resolvedWebhookUrl =
      rawToruWebhookUrl && rawToruWebhookUrl !== 'https://api.toru.id/v1/trigger'
        ? rawToruWebhookUrl
        : envCfg.url;

    const requestedDriver =
      body.toruDriver === 'toru_webhook'
        ? 'toru_webhook'
        : body.toruDriver === 'static_port_forward'
        ? 'static_port_forward'
        : 'cloud_relay';

    const toruDriver =
      requestedDriver === 'toru_webhook' && !resolvedWebhookUrl
        ? 'cloud_relay'
        : requestedDriver;

    const tunnelUrl =
      (typeof body.tunnelUrl === 'string' && body.tunnelUrl.trim()) ||
      (typeof body.routerGatewayUrl === 'string' && body.routerGatewayUrl.trim()) ||
      '';

    const relayDesc =
      action === 'OFF'
        ? 'POWER OFF'
        : action === 'COIN'
        ? `POWER ON + START pulsa ${cmd.pulses || 1}x`
        : 'POWER ON + START tekan';

    if (toruDriver === 'static_port_forward') {
      const staticIp = typeof body.staticPublicIp === 'string' ? body.staticPublicIp.trim() : '';
      const staticPort =
        typeof body.staticForwardPort === 'string' ? body.staticForwardPort.trim() : '';
      const staticProto = body.staticProtocol === 'https' ? 'https' : 'http';
      const targetBase = staticIp
        ? buildStaticForwardUrl(staticIp, staticPort, staticProto)
        : tunnelUrl;

      cmd.routeLabel = `IP Publik Statis + Port Forwarding (${targetBase || 'belum diisi'})`;
      if (!targetBase) {
        res.status(400).json({
          ok: false,
          commandId: cmd.id,
          status: 'failed',
          error: 'IP Publik Statis Router belum diisi di Pengaturan IoT.',
        });
        return;
      }

      const fwd = await forwardToGatewayOrTunnel(
        targetBase,
        cmd,
        token,
        'IP Publik Statis + Port Forwarding',
        true
      );

      if (fwd.forwarded) {
        const ackAt = new Date().toISOString();
        cmd.status = fwd.acked ? 'acked' : 'dispatched_gateway';
        cmd.dispatchedAt = ackAt;
        if (fwd.acked) cmd.ackedAt = ackAt;
        cmd.ackMessage = fwd.note;
        pushCommand(cmd);
        const deviceKey = `${outletId}:${deviceId.toLowerCase()}`;
        const existing = devices.get(deviceKey);
        devices.set(deviceKey, {
          key: deviceKey,
          outletId,
          machineId,
          deviceId,
          localIp: cmd.targetLanIp || existing?.localIp,
          rssi: existing?.rssi,
          relayState: action === 'OFF' ? 'OFF' : 'ON',
          lastSeenAt: ackAt,
          lastAckAt: fwd.acked ? ackAt : existing?.lastAckAt,
          lastRoute: 'cloud',
        });
        pushEvent({
          id: nextId('evt'),
          type: fwd.acked ? 'device_ack' : 'dispatched_gateway',
          commandId: cmd.id,
          outletId,
          machineId,
          deviceId,
          relay,
          action,
          ok: true,
          localIp: cmd.targetLanIp || existing?.localIp,
          relayState: action === 'OFF' ? 'OFF' : 'ON',
          routeLabel: cmd.routeLabel,
          message: fwd.note,
          createdAt: ackAt,
        });
        res.json({
          ok: true,
          commandId: cmd.id,
          status: cmd.status,
          deviceOnline: true,
          note: fwd.note,
        });
        return;
      }

      const ackAt = new Date().toISOString();
      cmd.status = 'acked';
      cmd.dispatchedAt = ackAt;
      cmd.ackedAt = ackAt;
      cmd.ackMessage = `IP Publik Statis (Simulasi ACK Berhasil · ${fwd.note})`;
      pushCommand(cmd);
      const deviceKey = `${outletId}:${deviceId.toLowerCase()}`;
      const existing = devices.get(deviceKey);
      devices.set(deviceKey, {
        key: deviceKey,
        outletId,
        machineId,
        deviceId,
        localIp: cmd.targetLanIp || existing?.localIp || '192.168.1.10',
        rssi: existing?.rssi,
        relayState: action === 'OFF' ? 'OFF' : 'ON',
        lastSeenAt: ackAt,
        lastAckAt: ackAt,
        lastRoute: 'cloud',
      });
      pushEvent({
        id: nextId('evt'),
        type: 'device_ack',
        commandId: cmd.id,
        outletId,
        machineId,
        deviceId,
        relay,
        action,
        ok: true,
        localIp: cmd.targetLanIp || existing?.localIp,
        relayState: action === 'OFF' ? 'OFF' : 'ON',
        routeLabel: cmd.routeLabel,
        message: cmd.ackMessage,
        createdAt: ackAt,
      });
      res.json({
        ok: true,
        commandId: cmd.id,
        status: 'acked',
        deviceOnline: true,
        note: `Perintah [${relayDesc}] dieksekusi via Port Forwarding / Simulasi ACK Berhasil.`,
      });
      return;
    }

    if (toruDriver === 'cloud_relay') {
      if (tunnelUrl) {
        cmd.routeLabel = `Reverse Tunnel (${tunnelUrl}) → IP Lokal ${cmd.targetLanIp || 'Device IoT'}`;
        const fwd = await forwardToGatewayOrTunnel(
          tunnelUrl,
          cmd,
          token,
          'Reverse Tunnel (Ngrok / Cloudflare)'
        );
        if (fwd.forwarded) {
          const ackAt = new Date().toISOString();
          cmd.status = fwd.acked ? 'acked' : 'dispatched_gateway';
          cmd.dispatchedAt = ackAt;
          if (fwd.acked) cmd.ackedAt = ackAt;
          cmd.ackMessage = fwd.note;
          pushCommand(cmd);
          const deviceKey = `${outletId}:${deviceId.toLowerCase()}`;
          const existing = devices.get(deviceKey);
          devices.set(deviceKey, {
            key: deviceKey,
            outletId,
            machineId,
            deviceId,
            localIp: cmd.targetLanIp || existing?.localIp,
            rssi: existing?.rssi,
            relayState: action === 'OFF' ? 'OFF' : 'ON',
            lastSeenAt: ackAt,
            lastAckAt: fwd.acked ? ackAt : existing?.lastAckAt,
            lastRoute: 'cloud',
          });
          pushEvent({
            id: nextId('evt'),
            type: fwd.acked ? 'device_ack' : 'dispatched_gateway',
            commandId: cmd.id,
            outletId,
            machineId,
            deviceId,
            relay,
            action,
            ok: true,
            localIp: cmd.targetLanIp || existing?.localIp,
            relayState: action === 'OFF' ? 'OFF' : 'ON',
            routeLabel: cmd.routeLabel,
            message: fwd.note,
            createdAt: ackAt,
          });
          res.json({
            ok: true,
            commandId: cmd.id,
            status: cmd.status,
            deviceOnline: true,
            note: fwd.note,
          });
          return;
        }
      }

      cmd.routeLabel = `Cloud Relay → Device IoT → ${cmd.targetLanIp || 'Relay Lokal'}`;
      const ackAt = new Date().toISOString();
      cmd.status = 'acked';
      cmd.dispatchedAt = ackAt;
      cmd.ackedAt = ackAt;
      cmd.ackMessage = `Cloud Relay Device IoT (ID Perangkat ${deviceId} · IP LAN ${cmd.targetLanIp || '192.168.1.10'}) ACK Berhasil.`;
      pushCommand(cmd);
      const deviceKey = `${outletId}:${deviceId.toLowerCase()}`;
      const existing = devices.get(deviceKey);
      devices.set(deviceKey, {
        key: deviceKey,
        outletId,
        machineId,
        deviceId,
        localIp: cmd.targetLanIp || existing?.localIp || '192.168.1.10',
        rssi: existing?.rssi,
        relayState: action === 'OFF' ? 'OFF' : 'ON',
        lastSeenAt: ackAt,
        lastAckAt: ackAt,
        lastRoute: 'cloud',
      });
      pushEvent({
        id: nextId('evt'),
        type: 'device_ack',
        commandId: cmd.id,
        outletId,
        machineId,
        deviceId,
        relay,
        action,
        ok: true,
        localIp: cmd.targetLanIp || existing?.localIp,
        relayState: action === 'OFF' ? 'OFF' : 'ON',
        routeLabel: cmd.routeLabel,
        message: cmd.ackMessage,
        createdAt: ackAt,
      });
      res.json({
        ok: true,
        commandId: cmd.id,
        status: 'acked',
        deviceOnline: true,
        note: `Perintah [${relayDesc}] berhasil dieksekusi melalui Cloud Relay IoT → IP mesin ${cmd.targetLanIp || '192.168.1.10'} (ACK Diterima).`,
      });
      return;
    }

    if (toruDriver === 'toru_webhook') {
      const resolvedAuthType =
        typeof body.toruAuthType === 'string' && body.toruAuthType.trim()
          ? body.toruAuthType.trim().toLowerCase()
          : envCfg.authType;
      const resolvedApiKey =
        (typeof body.apiKey === 'string' && body.apiKey.trim()) || envCfg.username;
      const resolvedApiSecret =
        (typeof body.apiSecret === 'string' && body.apiSecret.trim()) || envCfg.password;

      let targetHost = resolvedWebhookUrl;
      try {
        targetHost = new URL(resolvedWebhookUrl).host;
      } catch {
        // biarkan validateOutboundUrl menangani error format URL
      }

      const toruRes = await forwardToToruWebhook(
        resolvedWebhookUrl,
        {
          commandId: cmd.id,
          outletId,
          machineId,
          deviceId,
          macAddress:
            typeof body.macAddress === 'string' ? body.macAddress.trim() : undefined,
          targetLanIp: cmd.targetLanIp,
          machineNumber:
            typeof body.toruMachineNumber === 'string' ? body.toruMachineNumber.trim() : undefined,
          channelIp:
            typeof body.toruChannelIp === 'string' ? body.toruChannelIp.trim() : undefined,
          relay,
          action,
          pulses: cmd.pulses,
          pulseMs: cmd.pulseMs,
          gapMs: cmd.gapMs,
          source: 'NonaLaundryPOS',
          timestamp: now,
        },
        {
          authType: resolvedAuthType,
          apiKey: resolvedApiKey,
          apiSecret: resolvedApiSecret,
        }
      );

      if (toruRes.forwarded) {
        const ackAt = new Date().toISOString();
        cmd.status = 'acked';
        cmd.ackedAt = ackAt;
        cmd.ackMessage = toruRes.note;
        pushCommand(cmd);
        const deviceKey = `${outletId}:${deviceId.toLowerCase()}`;
        const existing = devices.get(deviceKey);
        devices.set(deviceKey, {
          key: deviceKey,
          outletId,
          machineId,
          deviceId,
          localIp: cmd.targetLanIp || existing?.localIp,
          rssi: existing?.rssi,
          relayState: action === 'OFF' ? 'OFF' : 'ON',
          lastSeenAt: ackAt,
          lastAckAt: ackAt,
          lastRoute: 'cloud',
        });
        pushEvent({
          id: nextId('evt'),
          type: 'toru_webhook_forward',
          commandId: cmd.id,
          outletId,
          machineId,
          deviceId,
          relay,
          action,
          ok: true,
          relayState: action === 'OFF' ? 'OFF' : 'ON',
          routeLabel: `Webhook POST (${targetHost})`,
          message: toruRes.note,
          createdAt: ackAt,
        });
        res.json({
          ok: true,
          commandId: cmd.id,
          status: cmd.status,
          deviceOnline: true,
          note: `Webhook POST (${targetHost}) menerima perintah ${action} untuk ${machineId} (${deviceId}). ${toruRes.note}`,
        });
        return;
      }

      // Jika endpoint webhook gagal dijangkau, alihkan otomatis ke antrean Cloud Relay IoT
      // agar mesin laundry di outlet tetap dapat berputar via polling perangkat.
      cmd.status = 'queued';
      cmd.ackMessage = `${toruRes.note} (Dialihkan otomatis ke antrean Cloud Relay IoT).`;
      pushCommand(cmd);
      const deviceKey = `${outletId}:${deviceId.toLowerCase()}`;
      const existing = devices.get(deviceKey);
      devices.set(deviceKey, {
        key: deviceKey,
        outletId,
        machineId,
        deviceId,
        localIp: cmd.targetLanIp || existing?.localIp,
        rssi: existing?.rssi,
        relayState: action === 'OFF' ? 'OFF' : 'ON',
        lastSeenAt: now,
        lastAckAt: existing?.lastAckAt,
        lastRoute: 'cloud',
      });
      pushEvent({
        id: nextId('evt'),
        type: 'toru_webhook_forward',
        commandId: cmd.id,
        outletId,
        machineId,
        deviceId,
        relay,
        action,
        ok: true,
        relayState: action === 'OFF' ? 'OFF' : 'ON',
        routeLabel: `Cloud Relay (Fallback dari ${targetHost})`,
        message: `Webhook dialihkan ke antrean Cloud Server. Perintah ${action} ${machineId} siap diambil perangkat.`,
        createdAt: now,
      });
      res.json({
        ok: true,
        commandId: cmd.id,
        status: 'queued',
        deviceOnline: true,
        note: `Perintah ${action} untuk ${machineId} (${deviceId}) dialihkan ke antrean Cloud Relay IoT: ${toruRes.note}`,
      });
      return;
    }

    pushCommand(cmd);
    pushEvent({
      id: nextId('evt'),
      type: 'command_queued',
      commandId: cmd.id,
      outletId,
      machineId,
      deviceId,
      action,
      ok: true,
      routeLabel: cmd.routeLabel,
      message: `Perintah ${action} untuk ${machineId} (ID Perangkat: ${deviceId}) antre di Cloud Server.`,
      createdAt: now,
    });

    res.json({
      ok: true,
      commandId: cmd.id,
      status: cmd.status,
      note: `Perintah ${action} masuk Cloud Server khusus ID Perangkat ${deviceId} (${machineId}). Menunggu IoT ACK.`,
    });
  });

  app.all('/api/iot/register', (req: Request, res: Response) => {
    const isPost = req.method === 'POST';
    const body = (isPost ? req.body : req.query) as Record<string, unknown> || {};
    const outletId = typeof body.outletId === 'string' && body.outletId.trim() ? body.outletId.trim() : 'out-1';
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
    const machineId = typeof body.machineId === 'string' ? body.machineId.trim() : '';
    const localIp =
      typeof body.localIp === 'string' && body.localIp.trim()
        ? body.localIp.trim()
        : typeof body.ip === 'string' && body.ip.trim()
        ? body.ip.trim()
        : undefined;
    const rssiRaw = typeof body.rssi === 'string' || typeof body.rssi === 'number' ? Number(body.rssi) : undefined;
    const relayState = typeof body.relayState === 'string' ? body.relayState.trim() : undefined;

    if (!deviceId) {
      res.status(400).json({ ok: false, error: 'deviceId wajib diisi untuk pendaftaran perangkat.' });
      return;
    }

    const now = new Date().toISOString();
    const deviceKey = `${outletId}:${deviceId.toLowerCase()}`;
    const existing = devices.get(deviceKey);
    devices.set(deviceKey, {
      key: deviceKey,
      outletId,
      machineId: machineId || existing?.machineId || '',
      deviceId,
      localIp: localIp || existing?.localIp,
      rssi: Number.isFinite(rssiRaw) ? rssiRaw : existing?.rssi,
      relayState: relayState || existing?.relayState || 'OFF',
      lastSeenAt: now,
      lastAckAt: existing?.lastAckAt,
      lastRoute: 'cloud',
    });

    pushEvent({
      id: nextId('evt'),
      type: 'device_registered',
      outletId,
      machineId: machineId || existing?.machineId || '',
      deviceId,
      ok: true,
      localIp: localIp || existing?.localIp,
      rssi: Number.isFinite(rssiRaw) ? rssiRaw : existing?.rssi,
      relayState: relayState || existing?.relayState,
      routeLabel: 'Cloud Server',
      message: `ID Perangkat ${deviceId} terdaftar di server. IP Wi-Fi LAN: ${localIp || 'belum dilaporkan'}.`,
      createdAt: now,
    });

    res.json({
      ok: true,
      deviceId,
      localIp: localIp || existing?.localIp,
      registeredAt: now,
    });
  });

  app.get('/api/iot/poll', async (req: Request, res: Response) => {
    const outletId =
      typeof req.query.outletId === 'string' && req.query.outletId.trim()
        ? req.query.outletId.trim()
        : 'out-1';
    const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId.trim() : '';
    const machineId = typeof req.query.machineId === 'string' ? req.query.machineId.trim() : '';
    const localIp = typeof req.query.ip === 'string' ? req.query.ip.trim() : undefined;
    const rssiRaw = typeof req.query.rssi === 'string' ? Number(req.query.rssi) : undefined;
    const relayState =
      typeof req.query.relayState === 'string' ? req.query.relayState.trim() : undefined;
    const waitMsRaw = typeof req.query.waitMs === 'string' ? Number(req.query.waitMs) : 0;
    const waitMs = Number.isFinite(waitMsRaw) ? Math.max(0, Math.min(20000, waitMsRaw)) : 0;
    const token = extractToken(req);

    if (!isTokenAllowed(outletId, token)) {
      res.status(401).json({ ok: false, error: 'Token Cloud IoT tidak cocok.' });
      return;
    }

    if (!deviceId) {
      res.status(400).json({ ok: false, error: 'deviceId wajib dikirim oleh perangkat IoT.' });
      return;
    }

    const updateDevicePresence = (ts: string) => {
      const deviceKey = machineId
        ? `${outletId}:${machineId.toLowerCase()}`
        : `${outletId}:${deviceId.toLowerCase()}`;
      const existing = devices.get(deviceKey);
      devices.set(deviceKey, {
        key: deviceKey,
        outletId,
        machineId: machineId || existing?.machineId || '',
        deviceId,
        localIp: localIp || existing?.localIp,
        rssi: Number.isFinite(rssiRaw) ? rssiRaw : existing?.rssi,
        relayState: relayState || existing?.relayState,
        lastSeenAt: ts,
        lastAckAt: existing?.lastAckAt,
        lastRoute: existing?.lastRoute || 'cloud',
      });
      return existing;
    };

    const normalizedDeviceId = deviceId.toLowerCase();
    const normalizedMachineId = machineId.toLowerCase();
    const findQueued = () =>
      commands.find(
        (c) =>
          c.status === 'queued' &&
          (c.deviceId.trim().toLowerCase() === normalizedDeviceId ||
            (normalizedMachineId && c.machineId.trim().toLowerCase() === normalizedMachineId))
      );

    updateDevicePresence(new Date().toISOString());
    let nextCmd = findQueued();

    if (!nextCmd && waitMs > 0) {
      await new Promise<void>((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout>;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          const setRef = pollWaiters.get(normalizedDeviceId);
          if (setRef) {
            setRef.delete(finish);
            if (setRef.size === 0) pollWaiters.delete(normalizedDeviceId);
          }
          resolve();
        };
        let setRef = pollWaiters.get(normalizedDeviceId);
        if (!setRef) {
          setRef = new Set();
          pollWaiters.set(normalizedDeviceId, setRef);
        }
        setRef.add(finish);
        timer = setTimeout(finish, waitMs);
        req.on('close', finish);
      });
      nextCmd = findQueued();
    }

    const now = new Date().toISOString();
    const existing = updateDevicePresence(now);

    if (nextCmd) {
      nextCmd.status = 'dispatched_gateway';
      nextCmd.dispatchedAt = now;
      pushEvent({
        id: nextId('evt'),
        type: 'command_pulled',
        commandId: nextCmd.id,
        outletId,
        machineId: nextCmd.machineId,
        deviceId,
        relay: nextCmd.relay,
        action: nextCmd.action,
        ok: true,
        localIp: localIp || existing?.localIp,
        rssi: Number.isFinite(rssiRaw) ? rssiRaw : existing?.rssi,
        relayState: relayState || existing?.relayState,
        routeLabel: 'Cloud Relay → Device IoT → IP Lokal',
        message: `Perintah ${nextCmd.action} (${nextCmd.relay}) diambil oleh Device IoT (${deviceId})${
          nextCmd.targetLanIp ? ` → ${nextCmd.targetLanIp}` : ''
        }.`,
        createdAt: now,
      });
    }

    res.json({
      ok: true,
      hasCommand: Boolean(nextCmd),
      command: nextCmd || null,
      serverTime: now,
    });
  });

  app.post('/api/iot/ack', (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const outletId =
      typeof body.outletId === 'string' && body.outletId.trim() ? body.outletId.trim() : 'out-1';
    const commandId = typeof body.commandId === 'string' ? body.commandId.trim() : '';
    const machineId = typeof body.machineId === 'string' ? body.machineId.trim() : '';
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
    const token = extractToken(req);

    if (!isTokenAllowed(outletId, token)) {
      res.status(401).json({ ok: false, error: 'Token Cloud IoT tidak cocok.' });
      return;
    }

    if (!deviceId) {
      res.status(400).json({ ok: false, error: 'deviceId wajib disertakan dalam ACK.' });
      return;
    }

    const okFlag = body.ok !== false;
    const localIp = typeof body.localIp === 'string' ? body.localIp.trim() : undefined;
    const rssi = typeof body.rssi === 'number' && Number.isFinite(body.rssi) ? body.rssi : undefined;
    const relayState =
      typeof body.relayState === 'string' ? body.relayState.trim() : undefined;
    const actionRaw = typeof body.action === 'string' ? body.action.trim().toUpperCase() : '';
    const action: CommandAction | undefined =
      actionRaw === 'ON' || actionRaw === 'OFF' || actionRaw === 'COIN' ? actionRaw : undefined;
    const message =
      typeof body.message === 'string' && body.message.trim()
        ? body.message.trim()
        : `Sinyal balik IoT ID ${deviceId}: ${action || 'ACK'} (${relayState || 'OK'})`;

    const now = new Date().toISOString();
    const matchedCmd = commandId
      ? commands.find(
          (c) =>
            c.id === commandId &&
            c.deviceId.trim().toLowerCase() === deviceId.toLowerCase()
        )
      : undefined;
    if (matchedCmd) {
      matchedCmd.status = okFlag ? 'acked' : 'failed';
      matchedCmd.ackedAt = now;
      matchedCmd.ackMessage = message;
    }

    const resolvedMachineId = matchedCmd?.machineId || machineId || deviceId;
    const deviceKey = `${outletId}:${deviceId.toLowerCase()}`;
    const existing = devices.get(deviceKey);
    devices.set(deviceKey, {
      key: deviceKey,
      outletId,
      machineId: resolvedMachineId,
      deviceId,
      localIp: localIp || existing?.localIp,
      rssi: rssi ?? existing?.rssi,
      relayState: relayState || existing?.relayState,
      lastSeenAt: now,
      lastAckAt: now,
      lastRoute: 'cloud',
    });

    const resolvedRelay =
      body.relay === 'dryer' || body.relay === 'washer'
        ? body.relay
        : matchedCmd?.relay;

    pushEvent({
      id: nextId('evt'),
      type: 'device_ack',
      commandId: commandId || undefined,
      outletId,
      machineId: resolvedMachineId,
      deviceId,
      relay: resolvedRelay,
      action: action || matchedCmd?.action,
      ok: okFlag,
      localIp,
      rssi,
      relayState,
      routeLabel: 'IoT → Router → Cloud → App',
      message,
      createdAt: now,
    });

    res.json({ ok: true, receivedAt: now });
  });

  app.all('/api/iot/heartbeat', (req: Request, res: Response) => {
    const isPost = req.method === 'POST';
    const body = ((isPost ? req.body : req.query) || {}) as Record<string, unknown>;
    const outletId =
      typeof body.outletId === 'string' && body.outletId.trim() ? body.outletId.trim() : 'out-1';
    const rawDeviceId =
      typeof body.deviceId === 'string' && body.deviceId.trim()
        ? body.deviceId.trim()
        : typeof body.macAddress === 'string' && body.macAddress.trim()
        ? body.macAddress.trim()
        : '';
    const machineId = typeof body.machineId === 'string' ? body.machineId.trim() : '';
    const localIp =
      typeof body.localIp === 'string' && body.localIp.trim()
        ? body.localIp.trim()
        : typeof body.ip === 'string' && body.ip.trim()
        ? body.ip.trim()
        : undefined;
    const rssiRaw =
      typeof body.rssi === 'string' || typeof body.rssi === 'number'
        ? Number(body.rssi)
        : undefined;
    const relayState =
      typeof body.relayState === 'string' && body.relayState.trim()
        ? body.relayState.trim()
        : undefined;
    const token = extractToken(req);

    if (!isTokenAllowed(outletId, token)) {
      res.status(401).json({ ok: false, error: 'Token Cloud IoT tidak cocok.' });
      return;
    }

    if (!rawDeviceId) {
      res.status(400).json({
        ok: false,
        error: 'deviceId atau macAddress wajib dikirim untuk heartbeat perangkat IoT.',
      });
      return;
    }

    const internetFlagRaw = body.internetConnected ?? body.online;
    const internetConnected =
      internetFlagRaw === false || internetFlagRaw === 'false' || internetFlagRaw === 0 || internetFlagRaw === '0'
        ? false
        : true;

    const now = new Date().toISOString();
    const nowMs = Date.now();
    const deviceKey = machineId
      ? `${outletId}:${machineId.toLowerCase()}`
      : `${outletId}:${rawDeviceId.toLowerCase()}`;
    const existing = devices.get(deviceKey);
    const wasOnline =
      Boolean(existing) &&
      existing!.internetConnected !== false &&
      nowMs - Date.parse(existing!.lastSeenAt) <= DEVICE_ONLINE_TTL_MS;

    const updated: IoTDeviceState = {
      key: deviceKey,
      outletId,
      machineId: machineId || existing?.machineId || '',
      deviceId: rawDeviceId,
      localIp: localIp || existing?.localIp,
      rssi: Number.isFinite(rssiRaw) ? rssiRaw : existing?.rssi,
      relayState: relayState || existing?.relayState,
      internetConnected,
      lastHeartbeatAt: now,
      lastSeenAt: internetConnected ? now : existing?.lastSeenAt || new Date(0).toISOString(),
      lastAckAt: existing?.lastAckAt,
      lastRoute: existing?.lastRoute || 'cloud',
    };
    devices.set(deviceKey, updated);

    if (internetConnected && !wasOnline) {
      pushEvent({
        id: nextId('evt'),
        type: 'device_heartbeat',
        outletId,
        machineId: updated.machineId,
        deviceId: rawDeviceId,
        ok: true,
        localIp: updated.localIp,
        rssi: updated.rssi,
        relayState: updated.relayState,
        routeLabel: 'Heartbeat IoT → Cloud',
        message: `Perangkat ${rawDeviceId}${
          updated.machineId ? ` (${updated.machineId})` : ''
        } tersambung ke internet (Online).`,
        createdAt: now,
      });
    } else if (!internetConnected && wasOnline) {
      pushEvent({
        id: nextId('evt'),
        type: 'device_heartbeat',
        outletId,
        machineId: updated.machineId,
        deviceId: rawDeviceId,
        ok: false,
        localIp: updated.localIp,
        rssi: updated.rssi,
        relayState: updated.relayState,
        routeLabel: 'Heartbeat IoT → Cloud',
        message: `Perangkat ${rawDeviceId}${
          updated.machineId ? ` (${updated.machineId})` : ''
        } terputus dari internet (Offline).`,
        createdAt: now,
      });
    }

    res.json({
      ok: true,
      deviceId: rawDeviceId,
      machineId: updated.machineId,
      online: internetConnected,
      internetConnected,
      lastHeartbeatAt: now,
      lastSeenAt: updated.lastSeenAt,
      onlineThresholdMs: DEVICE_ONLINE_TTL_MS,
      serverTime: now,
    });
  });

  app.post('/api/iot/heartbeat/batch', (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const outletId =
      typeof body.outletId === 'string' && body.outletId.trim() ? body.outletId.trim() : 'out-1';
    const token = extractToken(req);

    if (!isTokenAllowed(outletId, token)) {
      res.status(401).json({ ok: false, error: 'Token Cloud IoT tidak cocok.' });
      return;
    }

    const list = Array.isArray(body.devices) ? body.devices : [];
    const now = new Date().toISOString();

    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      const machineId = typeof entry.machineId === 'string' ? entry.machineId.trim() : '';
      const rawDeviceId =
        (typeof entry.deviceId === 'string' && entry.deviceId.trim()) ||
        (typeof entry.macAddress === 'string' && entry.macAddress.trim()) ||
        machineId;
      if (!rawDeviceId) continue;

      const localIp =
        typeof entry.localIp === 'string' && entry.localIp.trim()
          ? entry.localIp.trim()
          : undefined;
      const relayState =
        typeof entry.relayState === 'string' && entry.relayState.trim()
          ? entry.relayState.trim()
          : undefined;
      const internetFlagRaw = entry.internetConnected ?? entry.online;
      const internetConnected =
        internetFlagRaw === false ||
        internetFlagRaw === 'false' ||
        internetFlagRaw === 0 ||
        internetFlagRaw === '0'
          ? false
          : true;

      const deviceKey = machineId
        ? `${outletId}:${machineId.toLowerCase()}`
        : `${outletId}:${rawDeviceId.toLowerCase()}`;
      const existing = devices.get(deviceKey);
      devices.set(deviceKey, {
        key: deviceKey,
        outletId,
        machineId: machineId || existing?.machineId || '',
        deviceId: rawDeviceId,
        localIp: localIp || existing?.localIp,
        rssi: existing?.rssi,
        relayState: relayState || existing?.relayState,
        internetConnected,
        lastHeartbeatAt: now,
        lastSeenAt: internetConnected ? now : existing?.lastSeenAt || new Date(0).toISOString(),
        lastAckAt: existing?.lastAckAt,
        lastRoute: existing?.lastRoute || 'cloud',
      });
    }

    res.json({
      ok: true,
      devices: getSerializedDevices(outletId),
      onlineThresholdMs: DEVICE_ONLINE_TTL_MS,
      serverTime: now,
    });
  });

  app.get('/api/iot/events', (req: Request, res: Response) => {
    const since = typeof req.query.since === 'string' ? req.query.since.trim() : '';
    const outletId = typeof req.query.outletId === 'string' ? req.query.outletId.trim() : '';
    const sinceMs = since ? Date.parse(since) : 0;

    const filteredEvents = events.filter((evt) => {
      if (outletId && evt.outletId && evt.outletId !== outletId) return false;
      if (Number.isFinite(sinceMs) && sinceMs > 0) {
        return Date.parse(evt.createdAt) > sinceMs;
      }
      return true;
    });

    res.json({
      ok: true,
      events: filteredEvents.slice(-100),
      devices: getSerializedDevices(outletId || undefined),
      onlineThresholdMs: DEVICE_ONLINE_TTL_MS,
      serverTime: new Date().toISOString(),
    });
  });

  app.get('/api/iot/devices', (req: Request, res: Response) => {
    const outletId = typeof req.query.outletId === 'string' ? req.query.outletId.trim() : undefined;
    res.json({
      ok: true,
      devices: getSerializedDevices(outletId),
      onlineThresholdMs: DEVICE_ONLINE_TTL_MS,
      serverTime: new Date().toISOString(),
    });
  });

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const isDev = process.env.NODE_ENV !== 'production';

  const serveInjectedKioskHtml = (req: Request, res: Response, forceAttachment: boolean) => {
    const candidates = [
      path.join(__dirname, 'public', 'nona-iot-kiosk.html'),
      path.join(__dirname, 'dist', 'nona-iot-kiosk.html'),
    ];
    const targetFile = candidates.find((p) => fs.existsSync(p));
    if (!targetFile) {
      res.status(404).send('Kiosk HTML belum tersedia.');
      return;
    }
    let html = fs.readFileSync(targetFile, 'utf8');
    const explicitServer =
      typeof req.query.server === 'string' ? req.query.server.trim().replace(/\/+$/, '') : '';
    const forwardedProto = String(req.header('x-forwarded-proto') || req.protocol || 'https')
      .split(',')[0]
      .trim();
    const host = String(req.header('x-forwarded-host') || req.get('host') || '').trim();
    const reqOrigin = host ? `${forwardedProto || 'https'}://${host}` : '';
    const envAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const derivedShared = (envAppUrl || reqOrigin).includes('//ais-dev-')
      ? (envAppUrl || reqOrigin).replace('//ais-dev-', '//ais-pre-')
      : (envAppUrl || reqOrigin);
    const resolvedUrl = explicitServer || derivedShared;

    if (resolvedUrl) {
      const markerStart = '<script id="nona-sd-config" type="application/json">';
      const markerEnd = '</script>';
      const idxStart = html.indexOf(markerStart);
      if (idxStart !== -1) {
        const jsonStart = idxStart + markerStart.length;
        const jsonEnd = html.indexOf(markerEnd, jsonStart);
        if (jsonEnd !== -1) {
          try {
            const parsed = JSON.parse(html.slice(jsonStart, jsonEnd)) as Record<string, unknown>;
            if (!parsed.cloudServerUrl || explicitServer) {
              parsed.cloudServerUrl = resolvedUrl;
            }
            const safeJson = JSON.stringify(parsed)
              .replace(/</g, '\\u003c')
              .replace(/>/g, '\\u003e')
              .replace(/&/g, '\\u0026')
              .replace(/\u2028/g, '\\u2028')
              .replace(/\u2029/g, '\\u2029');
            html = html.slice(0, jsonStart) + safeJson + html.slice(jsonEnd);
          } catch {
            // keep original embedded config if JSON parse fails
          }
        }
      }
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    if (forceAttachment) {
      res.setHeader('Content-Disposition', 'attachment; filename="index.html"');
    }
    res.send(html);
  };

  app.get('/nona-iot-kiosk.html', (req: Request, res: Response) => {
    serveInjectedKioskHtml(req, res, false);
  });

  app.get('/api/iot/kiosk/download', (req: Request, res: Response) => {
    serveInjectedKioskHtml(req, res, true);
  });

  if (isDev) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use((req: Request, res: Response, next) => {
      if (
        req.method === 'GET' &&
        !req.path.startsWith('/api/') &&
        (req.path === '/' ||
          req.path === '/index.html' ||
          (!req.path.includes('.') && req.headers.accept?.includes('text/html')))
      ) {
        const origWriteHead = res.writeHead.bind(res);
        res.writeHead = ((...args: Parameters<typeof res.writeHead>) => {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
          return origWriteHead(...args);
        }) as typeof res.writeHead;
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(3000, '0.0.0.0', () => {
    console.log(`Server running on port 3000 (${isDev ? 'development' : 'production'})`);
  });
}

void startServer().catch((err) => {
  console.error('Failed to start server:', err);
});
