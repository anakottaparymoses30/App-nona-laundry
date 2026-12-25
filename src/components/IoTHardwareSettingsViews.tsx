import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Hand,
  LayoutGrid,
  Plus,
  Power,
  RefreshCw,
  ShieldAlert,
  Sun,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { Machine, ToruConfig } from '../types/laundry';

export type IoTSettingsSubView = 'menu' | 'network' | 'display';

export interface SavedWifiNetwork {
  ssid: string;
  password?: string;
  saved: boolean;
  connected: boolean;
  security: string;
  maxRate: string;
  band: string;
  channel: number;
  signalPct: number;
  bssid: string;
  isCustom?: boolean;
}

const WIFI_STORAGE_KEY = 'nona_iot_wifi_profiles_v1';

function buildDefaultNetworks(activeSsid?: string): SavedWifiNetwork[] {
  const cleanActive = (activeSsid || '').trim();
  const base: SavedWifiNetwork[] = [];
  if (cleanActive) {
    base.push({
      ssid: cleanActive,
      password: '',
      saved: true,
      connected: true,
      security: 'TKIP AES WPA-PSK',
      maxRate: 'Max: 130 Mbits/s',
      band: '2.4 GHz',
      channel: 11,
      signalPct: 82,
      bssid: '74:A7:8E:51:35:75',
      isCustom: true,
    });
  }
  const presets: Array<{
    ssid: string;
    saved: boolean;
    security: string;
    maxRate: string;
    channel: number;
    signalPct: number;
    bssid: string;
  }> = [
    {
      ssid: 'Nona Laundry',
      saved: true,
      security: 'TKIP AES WPA-PSK',
      maxRate: 'Max: 130 Mbits/s',
      channel: 11,
      signalPct: 65,
      bssid: '74:A7:8E:51:35:75',
    },
    {
      ssid: 'Nona Laundry 2 2.4GHz',
      saved: true,
      security: 'TKIP AES WPA-PSK',
      maxRate: 'Max: 130 Mbits/s',
      channel: 1,
      signalPct: 49,
      bssid: 'E8:C7:4F:24:17:C0',
    },
  ];
  for (const item of presets) {
    if (!base.some((b) => b.ssid.toLowerCase() === item.ssid.toLowerCase())) {
      base.push({
        ...item,
        password: '',
        connected: base.length === 0 && item.ssid === 'Nona Laundry',
        band: '2.4 GHz',
      });
    }
  }
  return base;
}

export function loadSavedWifiNetworks(activeSsid?: string): SavedWifiNetwork[] {
  try {
    const raw = window.localStorage.getItem(WIFI_STORAGE_KEY);
    if (!raw) return buildDefaultNetworks(activeSsid);
    const parsed = JSON.parse(raw) as SavedWifiNetwork[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return buildDefaultNetworks(activeSsid);
    }
    const cleanActive = (activeSsid || '').trim();
    if (cleanActive && !parsed.some((n) => n.ssid.toLowerCase() === cleanActive.toLowerCase())) {
      return [
        {
          ssid: cleanActive,
          saved: true,
          connected: true,
          security: 'TKIP AES WPA-PSK',
          maxRate: 'Max: 130 Mbits/s',
          band: '2.4 GHz',
          channel: 11,
          signalPct: 80,
          bssid: '74:A7:8E:51:35:75',
          isCustom: true,
        },
        ...parsed.map((n) => ({ ...n, connected: false })),
      ];
    }
    return parsed;
  } catch {
    return buildDefaultNetworks(activeSsid);
  }
}

export function persistWifiNetworks(list: SavedWifiNetwork[]) {
  try {
    window.localStorage.setItem(WIFI_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

function getSignalColorClass(pct: number): string {
  if (pct >= 55) return 'text-sky-300';
  if (pct >= 35) return 'text-amber-300';
  return 'text-rose-300';
}

function SignalBarIcon({ pct, connected }: { pct: number; connected: boolean }) {
  if (pct < 30) {
    return <ShieldAlert className={`h-5 w-5 shrink-0 ${getSignalColorClass(pct)}`} />;
  }
  return (
    <Wifi
      className={`h-5 w-5 shrink-0 ${connected ? 'text-sky-300' : getSignalColorClass(pct)}`}
    />
  );
}

interface IoTHardwareSettingsViewsProps {
  subView: IoTSettingsSubView;
  machine: Machine;
  toruConfig?: ToruConfig;
  brightnessPct: number;
  sensitivityPct: number;
  sleepMinutes: number;
  internetStatus?: {
    online: boolean;
    checking: boolean;
    secondsLeft: number;
    lastCheckedAt?: string;
    latencyMs?: number;
    note?: string;
  };
  onCheckNetworkNow?: () => void;
  onWifiEnabledChange?: (enabled: boolean) => void;
  onChangeBrightness: (pct: number) => void;
  onChangeSensitivity: (pct: number) => void;
  onChangeSleepMinutes: (minutes: number) => void;
  onNavigateSubView: (view: IoTSettingsSubView | 'home') => void;
  onRestartScreen: () => void;
  onSyncConnectedWifi?: (ssid: string, password?: string) => void;
}

export function IoTHardwareSettingsViews({
  subView,
  machine,
  toruConfig,
  brightnessPct,
  sensitivityPct,
  sleepMinutes,
  internetStatus,
  onCheckNetworkNow,
  onWifiEnabledChange,
  onChangeBrightness,
  onChangeSensitivity,
  onChangeSleepMinutes,
  onNavigateSubView,
  onRestartScreen,
  onSyncConnectedWifi,
}: IoTHardwareSettingsViewsProps) {
  const [wifiEnabled, setWifiEnabled] = useState(true);
  const [networks, setNetworks] = useState<SavedWifiNetwork[]>(() =>
    loadSavedWifiNetworks(toruConfig?.wifiSsid)
  );
  const [passwordTargetSsid, setPasswordTargetSsid] = useState<string | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [newSsid, setNewSsid] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newSecurity, setNewSecurity] = useState('TKIP AES WPA-PSK');
  const [newChannel, setNewChannel] = useState('11');
  const [statusNotice, setStatusNotice] = useState('');
  const [scanningWifi, setScanningWifi] = useState(false);
  const [wifiScanNote, setWifiScanNote] = useState('');
  const [touchTestStatus, setTouchTestStatus] = useState<string>('');
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false })
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(
        new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false })
      );
    }, 15000);
    return () => window.clearInterval(id);
  }, []);

  const flashNotice = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => setStatusNotice(''), 2800);
  };

  const commitNetworks = (next: SavedWifiNetwork[]) => {
    setNetworks(next);
    persistWifiNetworks(next);
  };

  const handleScanWifi = async (manual = true) => {
    if (scanningWifi || !wifiEnabled) return;
    setScanningWifi(true);
    setWifiScanNote('Memindai jaringan Wi-Fi sekitar perangkat...');

    let hardwareList: Array<{ ssid: string; signalPct?: number; security?: string; channel?: number }> = [];
    const targetLanIp = machine.lanIp?.trim();
    const isHttp = typeof window !== 'undefined' && window.location.protocol === 'http:';
    if (targetLanIp && isHttp) {
      try {
        const ctrl = new AbortController();
        const t = window.setTimeout(() => ctrl.abort(), 1600);
        const res = await fetch(`http://${targetLanIp}/api/wifi/scan`, { signal: ctrl.signal });
        window.clearTimeout(t);
        if (res.ok) {
          const data = await res.json();
          const arr = Array.isArray(data) ? data : data?.networks || data?.ssids || [];
          if (Array.isArray(arr) && arr.length > 0) {
            hardwareList = arr.map((item: { ssid?: string; rssi?: number; signalPct?: number; security?: string; channel?: number } | string) =>
              typeof item === 'string'
                ? { ssid: item }
                : {
                    ssid: String(item?.ssid || ''),
                    signalPct:
                      typeof item?.signalPct === 'number'
                        ? item.signalPct
                        : typeof item?.rssi === 'number'
                        ? Math.max(20, Math.min(100, (item.rssi + 100) * 2))
                        : 70,
                    security: item?.security || 'WPA2-PSK',
                    channel: item?.channel || 11,
                  }
            );
          }
        }
      } catch {
        // Fallback to local detected profiles
      }
    }

    if (hardwareList.length === 0) {
      await new Promise((r) => window.setTimeout(r, 450));
    }

    const candidates: Array<{ ssid: string; signalPct: number; security: string; channel: number }> = [
      ...(hardwareList.length > 0
        ? hardwareList.map((h) => ({
            ssid: h.ssid,
            signalPct: h.signalPct ?? 72,
            security: h.security || 'WPA2-PSK',
            channel: h.channel || 11,
          }))
        : [
            ...(toruConfig?.wifiSsid?.trim()
              ? [{ ssid: toruConfig.wifiSsid.trim(), signalPct: 86, security: 'WPA2-PSK', channel: 11 }]
              : []),
            { ssid: 'Nona Laundry', signalPct: 78, security: 'TKIP AES WPA-PSK', channel: 11 },
            { ssid: 'Nona Laundry 2 2.4GHz', signalPct: 64, security: 'TKIP AES WPA-PSK', channel: 1 },
            { ssid: 'VIBERLINK-6759aa', signalPct: 58, security: 'WPA2-PSK', channel: 6 },
          ]),
    ];

    setNetworks((prev) => {
      const merged = [...prev];
      for (const c of candidates) {
        if (!c.ssid.trim()) continue;
        const idx = merged.findIndex((m) => m.ssid.toLowerCase() === c.ssid.toLowerCase());
        if (idx >= 0) {
          merged[idx] = { ...merged[idx], signalPct: c.signalPct };
        } else {
          merged.push({
            ssid: c.ssid,
            saved: false,
            connected: false,
            security: c.security,
            maxRate: 'Max: 130 Mbits/s',
            band: '2.4 GHz',
            channel: c.channel,
            signalPct: c.signalPct,
            bssid: `A4:2B:8C:${String(c.channel).padStart(2, '0')}:44:10`,
          });
        }
      }
      merged.sort((a, b) => {
        if (a.connected && !b.connected) return -1;
        if (!a.connected && b.connected) return 1;
        return b.signalPct - a.signalPct;
      });
      persistWifiNetworks(merged);
      return merged;
    });

    setScanningWifi(false);
    setWifiScanNote(
      hardwareList.length > 0
        ? `Scan hardware menemukan ${hardwareList.length} jaringan Wi-Fi`
        : 'Pemindaian Wi-Fi sekitar selesai · pilih SSID untuk sambungkan'
    );
    if (manual) flashNotice('Pemindaian jaringan Wi-Fi sekitar selesai.');
  };

  useEffect(() => {
    if (subView === 'network' && wifiEnabled) {
      void handleScanWifi(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subView, wifiEnabled]);

  const connectedNet = wifiEnabled ? networks.find((n) => n.connected) : undefined;

  const handleToggleWifi = () => {
    const nextEnabled = !wifiEnabled;
    setWifiEnabled(nextEnabled);
    onWifiEnabledChange?.(nextEnabled);
    flashNotice(
      nextEnabled
        ? 'Wi-Fi diaktifkan · memeriksa jaringan & mengirim sinyal online.'
        : 'Wi-Fi dinonaktifkan · status perangkat Offline.'
    );
  };

  const handleConnect = (ssid: string, passwordValue?: string) => {
    const next = networks.map((n) => {
      if (n.ssid === ssid) {
        return {
          ...n,
          connected: true,
          saved: true,
          password: passwordValue !== undefined ? passwordValue : n.password,
        };
      }
      return { ...n, connected: false };
    });
    commitNetworks(next);
    setWifiEnabled(true);
    onWifiEnabledChange?.(true);
    setPasswordTargetSsid(null);
    setPasswordInput('');
    onSyncConnectedWifi?.(ssid, passwordValue);
    const targetLanIp = machine.lanIp?.trim();
    if (targetLanIp && typeof window !== 'undefined' && window.location.protocol === 'http:') {
      void fetch(`http://${targetLanIp}/api/wifi/connect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ssid, password: passwordValue || '' }),
      }).catch(() => {});
    }
    flashNotice(`Terhubung ke "${ssid}" & disinkronkan ke konfigurasi outlet.`);
  };

  const handleDisconnect = (ssid: string) => {
    const next = networks.map((n) => (n.ssid === ssid ? { ...n, connected: false } : n));
    commitNetworks(next);
    flashNotice(`Koneksi "${ssid}" diputus.`);
  };

  const handleDeleteNetwork = (ssid: string) => {
    const next = networks.filter((n) => n.ssid !== ssid);
    commitNetworks(next);
    if (passwordTargetSsid === ssid) setPasswordTargetSsid(null);
    flashNotice(`Jaringan "${ssid}" dihapus dari daftar tersimpan.`);
  };

  const handleAddNetwork = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSsid = newSsid.trim();
    if (!cleanSsid) return;
    const ch = Math.min(13, Math.max(1, Number(newChannel) || 11));
    const exists = networks.some((n) => n.ssid.toLowerCase() === cleanSsid.toLowerCase());
    const entry: SavedWifiNetwork = {
      ssid: cleanSsid,
      password: newPass,
      saved: true,
      connected: true,
      security: newSecurity,
      maxRate: 'Max: 130 Mbits/s',
      band: '2.4 GHz',
      channel: ch,
      signalPct: 78,
      bssid: `A4:${Math.floor(10 + Math.random() * 89)}:3F:${ch.toString().padStart(2, '0')}:18:C0`,
      isCustom: true,
    };
    const next = exists
      ? networks.map((n) =>
          n.ssid.toLowerCase() === cleanSsid.toLowerCase()
            ? { ...n, ...entry }
            : { ...n, connected: false }
        )
      : [entry, ...networks.map((n) => ({ ...n, connected: false }))];
    commitNetworks(next);
    setWifiEnabled(true);
    setAddOpen(false);
    setNewSsid('');
    setNewPass('');
    onSyncConnectedWifi?.(cleanSsid, newPass);
    flashNotice(`"${cleanSsid}" ditambahkan, terhubung & disinkronkan ke server.`);
  };

  return (
    <div className="flex flex-col justify-between min-h-[380px]">
      {/* Main Sub-Screen Body */}
      <div className="flex-1 space-y-3">
        {/* Top clock & status strip (mirrors Menu / 00:44 reference) */}
        <div className="flex items-center justify-between border-b border-white/15 pb-2.5">
          <div className="min-w-0">
            <h4 className="font-display text-2xl font-semibold tracking-tight text-white leading-none">
              {subView === 'menu'
                ? 'Menu'
                : subView === 'network'
                ? 'Network'
                : 'Nona Screen'}
            </h4>
            {subView === 'network' && (
              <p className="mt-1 text-[11px] text-white/75 truncate">
                {connectedNet
                  ? `Terhubung ke ${connectedNet.ssid}`
                  : wifiEnabled
                  ? 'Pilih jaringan Wi-Fi outlet (2.4 GHz)'
                  : 'Wi-Fi sedang dimatikan'}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {subView === 'network' && (
              <button
                type="button"
                role="switch"
                aria-checked={wifiEnabled}
                onClick={handleToggleWifi}
                title={wifiEnabled ? 'Matikan Wi-Fi' : 'Nyalakan Wi-Fi'}
                className={`relative h-7 w-12 rounded-full border transition-colors cursor-pointer ${
                  wifiEnabled
                    ? 'border-sky-200/70 bg-sky-500/80 shadow-[0_0_12px_rgba(56,189,248,0.5)]'
                    : 'border-white/30 bg-white/15'
                }`}
              >
                <span
                  className={`absolute top-0.5 h-5.5 w-5.5 rounded-full bg-white shadow transition-transform ${
                    wifiEnabled ? 'translate-x-[22px]' : 'translate-x-0.5'
                  }`}
                />
              </button>
            )}
            <span className="font-mono text-xs font-semibold text-white/85 tabular-nums">
              {clockText}
            </span>
          </div>
        </div>

        {statusNotice && (
          <div className="rounded-lg border border-sky-200/35 bg-sky-500/20 px-3 py-1.5 text-[11px] font-medium text-sky-100 backdrop-blur-md">
            {statusNotice}
          </div>
        )}

        {/* VIEW 1: MENU (Network & Nona Screen) */}
        {subView === 'menu' && (
          <div className="flex flex-col justify-center py-6">
            <button
              type="button"
              onClick={() => onNavigateSubView('network')}
              className="group flex w-full flex-col items-center justify-center py-8 text-center transition-colors hover:bg-white/[0.06] rounded-xl cursor-pointer"
            >
              <span className="text-lg font-bold tracking-wide text-white group-hover:text-sky-200 transition-colors">
                Network
              </span>
              <span className="mt-1 text-xs text-white/70">
                {internetStatus ? (internetStatus.online ? 'Online' : 'Offline') : 'Offline'} ·{' '}
                {connectedNet
                  ? `Wi-Fi ${connectedNet.ssid}`
                  : wifiEnabled
                  ? 'Wi-Fi Siap'
                  : 'Wi-Fi Nonaktif'}{' '}
                {internetStatus ? `· Cek ${internetStatus.secondsLeft} dtk` : ''}
              </span>
            </button>

            {/* Accent Horizontal Divider (Mirrors glowing magenta line in Photo 1) */}
            <div className="mx-2 my-1 h-[2px] rounded-full bg-gradient-to-r from-pink-400/80 via-fuchsia-300/80 to-sky-300/70 shadow-[0_0_10px_rgba(232,121,249,0.55)]" />

            <button
              type="button"
              onClick={() => onNavigateSubView('display')}
              className="group flex w-full flex-col items-center justify-center py-8 text-center transition-colors hover:bg-white/[0.06] rounded-xl cursor-pointer"
            >
              <span className="text-lg font-bold tracking-wide text-sky-200 group-hover:text-white transition-colors">
                Nona Screen
              </span>
              <span className="mt-1 text-xs text-white/70">
                Kecerahan {brightnessPct}% · Sensitif {sensitivityPct}% · ID{' '}
                {machine.toruDeviceId || machine.id}
              </span>
            </button>
          </div>
        )}

        {/* VIEW 2: NETWORK (Mirrors Photo 2: Wi-Fi list with signal bars, details, trash & connect) */}
        {subView === 'network' && (
          <div className="space-y-2.5">
            {internetStatus && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 backdrop-blur-md ${
                  internetStatus.online
                    ? 'border-emerald-300/45 bg-emerald-500/15'
                    : 'border-rose-300/45 bg-rose-500/15'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        internetStatus.online
                          ? 'bg-emerald-300 shadow-[0_0_8px_rgba(110,231,183,0.9)]'
                          : 'bg-rose-400'
                      }`}
                    />
                    <span>
                      Status Internet Hardware:{' '}
                      {internetStatus.checking
                        ? 'Memeriksa...'
                        : internetStatus.online
                        ? 'Online'
                        : 'Offline'}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[10px] text-white/80 tabular-nums">
                    Cek otomatis maks 60 dtk · berikutnya {internetStatus.secondsLeft} dtk
                    {internetStatus.latencyMs ? ` · ${internetStatus.latencyMs} ms` : ''}
                    {internetStatus.lastCheckedAt
                      ? ` · sinyal ${new Date(internetStatus.lastCheckedAt).toLocaleTimeString('id-ID', {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                          hour12: false,
                        })}`
                      : ''}
                  </p>
                  {internetStatus.note && (
                    <p className="mt-0.5 text-[10px] text-white/70">{internetStatus.note}</p>
                  )}
                </div>
                {onCheckNetworkNow && (
                  <button
                    type="button"
                    disabled={internetStatus.checking}
                    onClick={onCheckNetworkNow}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/30 bg-white/[0.14] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/[0.24] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${internetStatus.checking ? 'animate-spin' : ''}`}
                    />
                    Cek Jaringan
                  </button>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={scanningWifi || !wifiEnabled}
                onClick={() => {
                  void handleScanWifi(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200/45 bg-sky-500/25 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500/40 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-sky-200 ${scanningWifi ? 'animate-spin' : ''}`} />
                {scanningWifi ? 'Mencari Wi-Fi...' : 'Scan Wi-Fi Sekitar'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddOpen((v) => !v);
                  setPasswordTargetSsid(null);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/[0.07] px-2.5 py-1.5 text-[11px] font-medium text-white/85 hover:bg-white/[0.15] cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                {addOpen ? 'Tutup Manual' : 'SSID Manual'}
              </button>
            </div>
            {wifiScanNote && (
              <p className="text-[11px] text-sky-200/90">{wifiScanNote}</p>
            )}

            {addOpen && (
              <form
                onSubmit={handleAddNetwork}
                className="rounded-xl border border-sky-200/35 bg-white/[0.09] p-3 backdrop-blur-md space-y-2"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    value={newSsid}
                    onChange={(e) => setNewSsid(e.target.value)}
                    placeholder="Nama Wi-Fi (SSID)"
                    className="rounded-lg border border-white/25 bg-black/25 px-3 py-2 text-xs text-white placeholder:text-white/50 focus:border-sky-300 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    placeholder="Password Wi-Fi"
                    className="rounded-lg border border-white/25 bg-black/25 px-3 py-2 font-mono text-xs text-white placeholder:text-white/50 focus:border-sky-300 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newSecurity}
                    onChange={(e) => setNewSecurity(e.target.value)}
                    className="rounded-lg border border-white/25 bg-[#2a123d] px-2.5 py-1.5 text-[11px] text-white focus:border-sky-300 focus:outline-none"
                  >
                    <option value="TKIP AES WPA-PSK">TKIP AES WPA-PSK</option>
                    <option value="AES WPA-PSK">AES WPA-PSK</option>
                    <option value="WPA2/WPA3">WPA2/WPA3</option>
                  </select>
                  <select
                    value={newChannel}
                    onChange={(e) => setNewChannel(e.target.value)}
                    className="rounded-lg border border-white/25 bg-[#2a123d] px-2.5 py-1.5 text-[11px] text-white focus:border-sky-300 focus:outline-none"
                  >
                    {[1, 6, 11, 13].map((ch) => (
                      <option key={ch} value={String(ch)}>
                        2.4 GHz · Channel {ch}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-sky-500/85 py-2 text-xs font-bold text-white hover:bg-sky-400 cursor-pointer"
                >
                  Simpan &amp; Hubungkan Wi-Fi
                </button>
              </form>
            )}

            {!wifiEnabled ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/25 bg-white/[0.05] px-4 py-10 text-center">
                <WifiOff className="h-7 w-7 text-white/60" />
                <p className="mt-2 text-xs font-semibold text-white/85">Wi-Fi Nonaktif</p>
                <p className="mt-0.5 text-[11px] text-white/65">
                  Aktifkan sakelar di kanan atas untuk memilih jaringan outlet.
                </p>
              </div>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {networks.map((net) => {
                  const isPromptOpen = passwordTargetSsid === net.ssid;
                  return (
                    <div
                      key={net.ssid}
                      className={`rounded-xl border p-3 backdrop-blur-md transition ${
                        net.connected
                          ? 'border-sky-300/60 bg-white/[0.13] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                          : 'border-white/20 bg-white/[0.07] hover:bg-white/[0.11]'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="pt-0.5">
                          <SignalBarIcon pct={net.signalPct} connected={net.connected} />
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-white leading-tight break-words">
                            {net.ssid}{' '}
                            {net.connected && (
                              <span className="font-semibold text-sky-200">(Connected)</span>
                            )}
                          </p>
                          {net.saved && (
                            <p className="mt-0.5 text-[11px] font-medium text-white/85">
                              Password saved
                            </p>
                          )}
                          <div className="mt-1 space-y-0.5 font-mono text-[10px] leading-snug text-white/75">
                            <p>{net.security}</p>
                            <p>{net.maxRate}</p>
                            <p>
                              {net.band} Channel {net.channel} · {net.signalPct}%
                            </p>
                            <p className="text-white/60">{net.bssid}</p>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-col items-end justify-between gap-2 self-stretch">
                          <div className="flex items-center gap-1.5">
                            {net.saved && (
                              <button
                                type="button"
                                onClick={() => handleDeleteNetwork(net.ssid)}
                                title="Lupakan / Hapus jaringan"
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-white/[0.07] text-white/80 hover:border-rose-300/60 hover:bg-rose-500/25 hover:text-white cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (net.connected) {
                                  handleDisconnect(net.ssid);
                                } else if (net.saved) {
                                  handleConnect(net.ssid);
                                } else {
                                  setPasswordTargetSsid(isPromptOpen ? null : net.ssid);
                                  setPasswordInput('');
                                }
                              }}
                              title={net.connected ? 'Putuskan koneksi' : 'Hubungkan'}
                              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition cursor-pointer ${
                                net.connected
                                  ? 'border-sky-300/60 bg-sky-500/35 text-white hover:bg-rose-500/35'
                                  : 'border-white/25 bg-white/[0.1] text-white hover:border-sky-300/60 hover:bg-sky-500/30'
                              }`}
                            >
                              <ChevronRight className="h-4 w-4" />
                            </button>
                          </div>

                          {/* Blue bar indicators echoing Photo 2 */}
                          <div className="flex items-center gap-1 pt-2">
                            {net.saved && (
                              <span className="h-1 w-6 rounded-full bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.65)]" />
                            )}
                            <span
                              className={`h-1 w-6 rounded-full ${
                                net.connected
                                  ? 'bg-sky-300 shadow-[0_0_6px_rgba(125,211,252,0.85)]'
                                  : 'bg-sky-400/55'
                              }`}
                            />
                          </div>
                        </div>
                      </div>

                      {isPromptOpen && (
                        <div className="mt-2.5 flex items-center gap-1.5 border-t border-white/15 pt-2.5">
                          <div className="relative flex-1">
                            <input
                              type={showPassword ? 'text' : 'password'}
                              value={passwordInput}
                              onChange={(e) => setPasswordInput(e.target.value)}
                              placeholder={`Password ${net.ssid}`}
                              className="w-full rounded-lg border border-white/25 bg-black/25 py-1.5 pl-2.5 pr-8 font-mono text-xs text-white placeholder:text-white/50 focus:border-sky-300 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((v) => !v)}
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-white/70 hover:text-white cursor-pointer"
                            >
                              {showPassword ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleConnect(net.ssid, passwordInput)}
                            className="rounded-lg bg-sky-500/85 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 cursor-pointer"
                          >
                            Sambung
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <p className="text-[10px] leading-snug text-white/60">
              Profil Wi-Fi ini tersimpan lokal di aplikasi dan otomatis disinkronkan ke konfigurasi SSID outlet perangkat IoT.
            </p>
          </div>
        )}

        {/* VIEW 3: NONA SCREEN (Device & Display Settings) */}
        {subView === 'display' && (
          <div className="space-y-3">
            <div className="rounded-xl border border-white/20 bg-white/[0.08] p-3.5 backdrop-blur-md space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                  <Sun className="h-3.5 w-3.5 text-sky-200" />
                  Kecerahan Layar
                </span>
                <span className="font-mono font-bold text-sky-200 tabular-nums">
                  {brightnessPct}%
                </span>
              </div>
              <input
                type="range"
                min={45}
                max={100}
                step={5}
                value={brightnessPct}
                onChange={(e) => onChangeBrightness(Number(e.target.value))}
                className="w-full accent-sky-400 cursor-pointer"
              />
            </div>

            <div className="rounded-xl border border-white/20 bg-white/[0.08] p-3.5 backdrop-blur-md space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                  <Hand className="h-3.5 w-3.5 text-pink-200" />
                  Sensitivitas Sentuh Layar
                </span>
                <span className="font-mono font-bold text-pink-200 tabular-nums">
                  {sensitivityPct}%
                </span>
              </div>

              <input
                type="range"
                min={50}
                max={100}
                step={5}
                value={sensitivityPct}
                aria-label="Pengaturan sensitif layar device IoT Nona 50 sampai 100 persen"
                onChange={(e) =>
                  onChangeSensitivity(Math.min(100, Math.max(50, Number(e.target.value))))
                }
                className="w-full accent-pink-400 cursor-pointer"
              />

              <div className="flex items-center justify-between text-[10px] text-white/70">
                <span>50% · Ketuk Mantap</span>
                <span className="font-medium text-pink-100">
                  {sensitivityPct >= 90
                    ? 'Ultra Responsif'
                    : sensitivityPct >= 70
                    ? 'Seimbang Standar'
                    : 'Anti-Salah Sentuh'}
                </span>
                <span>100% · Ultra Peka</span>
              </div>

              <div className="grid grid-cols-5 gap-1.5 pt-0.5">
                {[50, 65, 75, 85, 100].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => {
                      onChangeSensitivity(val);
                      setTouchTestStatus(`Sensitivitas disetel ke ${val}%`);
                    }}
                    className={`rounded-lg border py-1 font-mono text-[11px] font-semibold transition cursor-pointer tabular-nums ${
                      sensitivityPct === val
                        ? 'border-pink-300/80 bg-pink-500/40 text-white'
                        : 'border-white/20 bg-white/[0.05] text-white/75 hover:bg-white/[0.12]'
                    }`}
                  >
                    {val}%
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-white/15 pt-2">
                <span className="text-[10px] text-white/70">
                  {touchTestStatus ||
                    `Filter anti-sentuh acak: ${Math.round(((100 - sensitivityPct) / 50) * 280)} ms`}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setTouchTestStatus(
                      `Sentuhan terbaca (${sensitivityPct}% · ${
                        sensitivityPct >= 90 ? 'Cepat' : sensitivityPct >= 70 ? 'Normal' : 'Mantap'
                      })`
                    )
                  }
                  className="shrink-0 rounded-md border border-pink-300/45 bg-pink-500/20 px-2.5 py-1 text-[10px] font-semibold text-pink-100 hover:bg-pink-500/35 cursor-pointer"
                >
                  Uji Sentuh
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-white/20 bg-white/[0.08] p-3.5 backdrop-blur-md space-y-2">
              <p className="text-xs font-semibold text-white">Redup Otomatis (Screen Sleep)</p>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { val: 0, label: 'Mati' },
                  { val: 2, label: '2 mnt' },
                  { val: 5, label: '5 mnt' },
                ].map((opt) => (
                  <button
                    key={opt.val}
                    type="button"
                    onClick={() => onChangeSleepMinutes(opt.val)}
                    className={`rounded-lg border py-1.5 text-xs font-semibold transition cursor-pointer ${
                      sleepMinutes === opt.val
                        ? 'border-sky-300/70 bg-sky-500/35 text-white'
                        : 'border-white/20 bg-white/[0.05] text-white/75 hover:bg-white/[0.12]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-white/20 bg-white/[0.08] p-3.5 backdrop-blur-md space-y-1.5 text-xs">
              <p className="font-semibold text-sky-200">Info Perangkat Nona Device IoT</p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px]">
                <span className="text-white/65">Unit / Jenis Mesin</span>
                <span className="text-right text-white">
                  {machine.id} · {machine.type === 'washer' ? 'Washer (Cuci)' : 'Dryer (Kering)'}
                </span>
                <span className="text-white/65">ID Perangkat</span>
                <span className="text-right text-white truncate">
                  {machine.toruDeviceId || 'Belum diatur'}
                </span>
                <span className="text-white/65">MAC Address</span>
                <span className="text-right text-white truncate">
                  {machine.macAddress || 'Belum diatur'}
                </span>
                <span className="text-white/65">IP Wi-Fi LAN</span>
                <span className="text-right text-white">
                  {machine.lanIp || 'Otomatis'}
                </span>
                <span className="text-white/65">Wi-Fi Outlet</span>
                <span className="text-right text-sky-200 truncate">
                  {connectedNet?.ssid || toruConfig?.wifiSsid || '-'}
                </span>
                <span className="text-white/65">Mode Jalur</span>
                <span className="text-right text-white">
                  {toruConfig?.connectionMode || 'auto'}
                </span>
                {internetStatus && (
                  <>
                    <span className="text-white/65">Status Internet</span>
                    <span
                      className={`text-right font-semibold ${
                        internetStatus.online ? 'text-emerald-200' : 'text-rose-200'
                      }`}
                    >
                      {internetStatus.online ? 'Online' : 'Offline'} (cek {internetStatus.secondsLeft} dtk)
                    </span>
                    <span className="text-white/65">Sinyal Terakhir</span>
                    <span className="text-right text-white">
                      {internetStatus.lastCheckedAt
                        ? new Date(internetStatus.lastCheckedAt).toLocaleTimeString('id-ID', {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                            hour12: false,
                          })
                        : '-'}
                      {internetStatus.latencyMs ? ` (${internetStatus.latencyMs} ms)` : ''}
                    </span>
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onRestartScreen}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-pink-300/45 bg-white/[0.1] py-2.5 text-xs font-semibold text-pink-100 hover:bg-pink-500/20 cursor-pointer"
            >
              <Power className="h-3.5 w-3.5" />
              Restart Layar Nona Device IoT
            </button>
          </div>
        )}
      </div>

      {/* Bottom 3-Icon Hardware Nav Bar (Mirrors Photo 1 & Photo 2 bottom bar) */}
      <div className="mt-4 pt-2">
        <div className="h-[2px] w-full rounded-full bg-gradient-to-r from-lime-300/60 via-emerald-300/50 to-amber-300/55 mb-2" />
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => {
              if (subView === 'menu') onNavigateSubView('home');
              else onNavigateSubView('menu');
            }}
            aria-label="Kembali"
            className="flex items-center justify-center rounded-lg py-2 text-white/80 hover:bg-white/[0.1] hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigateSubView('home')}
            aria-label="Beranda Pilih Unit"
            className="flex items-center justify-center rounded-lg py-2 text-white/80 hover:bg-white/[0.1] hover:text-white cursor-pointer"
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onRestartScreen}
            aria-label="Restart Layar"
            className="flex items-center justify-center rounded-lg py-2 text-sky-200 hover:bg-white/[0.1] hover:text-white cursor-pointer"
          >
            <Power className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
