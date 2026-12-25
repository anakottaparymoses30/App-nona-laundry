import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  Cloud,
  Coins,
  Copy,
  Cpu,
  Download,
  Globe,
  HardDrive,
  KeyRound,
  Link2,
  Monitor,
  Play,
  Power,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Smartphone,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { DEFAULT_TORU_CONFIG } from '../data/seedData';
import type {
  ActivationMode,
  AppState,
  IotConnectionMode,
  Machine,
  ServiceOption,
  ToruAuthType,
  ToruConfig,
  ToruDriverMode,
} from '../types/laundry';
import { formatDateTime } from '../utils/format';
import {
  findPairedMachineByNumber,
  getAppOriginInfo,
  resolveIoTRouteMode,
  sendOutletIoTHeartbeatBatch,
  testToruConnection,
  type CloudIoTDeviceStatus,
} from '../utils/lanHardware';
import {
  generateNonaIoTKioskHtml,
  normalizeCloudServerUrl,
} from '../utils/sdCardKioskGenerator';
import { IoTHardwareScreenModal } from './IoTHardwareScreenModal';

export interface ServerIoTSettingsPanelProps {
  state: AppState;
  cloudDevices?: CloudIoTDeviceStatus[];
  onRefreshIoTNetwork?: () => Promise<CloudIoTDeviceStatus[] | null>;
  onUpdateMachineToruId?: (
    machineId: string,
    toruDeviceId: string,
    extra?: {
      name?: string;
      channelIp?: string;
      machineNumber?: string;
      active?: boolean;
      macAddress?: string;
      lanIp?: string;
      lanPort?: string;
      lanStartPath?: string;
      lanStopPath?: string;
      lanMethod?: 'GET' | 'POST';
      lanCoinPath?: string;
      coinValueRp?: number;
      coinPulseMs?: number;
      coinGapMs?: number;
      coinDefaultPulses?: number;
    }
  ) => { ok: boolean; error?: string } | void;
  onSaveToruConfig?: (config: ToruConfig) => void;
  onRemoteStart?: (payload: {
    machineId: string;
    programName: string;
    durationMinutes: number;
    activationMode: ActivationMode;
    expectedAmount: number;
    reason: string;
    actor: 'Owner';
  }) => void;
  onRemoteStop?: (payload: {
    machineId: string;
    reason: string;
    actor: 'Owner';
    resetToIdle: boolean;
  }) => void;
  onSimulateCoin?: (payload: {
    machineId: string;
    pulses: number;
    pulseMs?: number;
    gapMs?: number;
    reason?: string;
  }) => void;
  onCompleteIoTScreenPayment?: (payload: {
    sessionId: string;
    machineId: string;
    product: ServiceOption;
    paymentChoice: 'member' | 'qris';
  }) => boolean;
}

export function ServerIoTSettingsPanel({
  state,
  cloudDevices = [],
  onRefreshIoTNetwork,
  onUpdateMachineToruId,
  onSaveToruConfig,
  onRemoteStart,
  onRemoteStop,
  onSimulateCoin,
  onCompleteIoTScreenPayment,
}: ServerIoTSettingsPanelProps) {
  const appOrigin = useMemo(() => getAppOriginInfo(), []);
  const [machineIdMap, setMachineIdMap] = useState<Record<string, string>>(() =>
    state.machines.reduce((acc, m) => ({ ...acc, [m.id]: m.toruDeviceId || '' }), {})
  );
  const [macAddressMap, setMacAddressMap] = useState<Record<string, string>>(() =>
    state.machines.reduce((acc, m) => ({ ...acc, [m.id]: m.macAddress || '' }), {})
  );
  const [lanIpMap, setLanIpMap] = useState<Record<string, string>>(() =>
    state.machines.reduce((acc, m) => ({ ...acc, [m.id]: m.lanIp || '' }), {})
  );

  useEffect(() => {
    setMachineIdMap(
      state.machines.reduce((acc, m) => ({ ...acc, [m.id]: m.toruDeviceId || '' }), {})
    );
    setMacAddressMap(
      state.machines.reduce((acc, m) => ({ ...acc, [m.id]: m.macAddress || '' }), {})
    );
    setLanIpMap(
      state.machines.reduce((acc, m) => ({ ...acc, [m.id]: m.lanIp || '' }), {})
    );
  }, [state.machines]);

  const updateFieldWithDryerSync = (
    setter: React.Dispatch<React.SetStateAction<Record<string, string>>>,
    machine: Machine,
    value: string
  ) => {
    const pairedDryer =
      machine.type === 'washer'
        ? findPairedMachineByNumber(machine, state.machines, 'dryer')
        : undefined;
    setter((prev) => ({
      ...prev,
      [machine.id]: value,
      ...(pairedDryer ? { [pairedDryer.id]: value } : {}),
    }));
  };
  const [outletIdInput, setOutletIdInput] = useState(
    () => state.toruConfig?.outletId || state.outlets?.[0]?.id || 'out-1'
  );
  const [toruDriver, setToruDriver] = useState<ToruDriverMode>(() =>
    state.toruConfig?.toruDriver === 'static_port_forward'
      ? 'static_port_forward'
      : state.toruConfig?.toruDriver === 'cloud_relay'
      ? 'cloud_relay'
      : 'toru_webhook'
  );
  const [toruAuthType, setToruAuthType] = useState<ToruAuthType>(
    () => state.toruConfig?.toruAuthType || 'basic'
  );
  const [webhookUrlInput, setWebhookUrlInput] = useState(() => {
    const raw = (state.toruConfig?.webhookUrl || '').trim();
    return raw && raw !== 'https://api.toru.id/v1/trigger' ? raw : 'https://emqxsl.com';
  });
  const [webhookEnvStatus, setWebhookEnvStatus] = useState<{
    checked: boolean;
    credentialsConfigured: boolean;
    targetUrl: string;
    authType: string;
  }>({
    checked: false,
    credentialsConfigured: false,
    targetUrl: 'https://emqxsl.com',
    authType: 'basic',
  });
  const [connectionMode, setConnectionMode] = useState<IotConnectionMode>(
    () => state.toruConfig?.connectionMode || 'auto'
  );
  const [wifiSsidInput, setWifiSsidInput] = useState(
    () => state.toruConfig?.wifiSsid || 'NonaLaundry_WiFi'
  );
  const deriveSharedCloudUrl = (url: string): string => {
    const clean = normalizeCloudServerUrl(url);
    if (!clean) return '';
    return clean.includes('//ais-dev-') ? clean.replace('//ais-dev-', '//ais-pre-') : clean;
  };
  const [cloudServerUrlInput, setCloudServerUrlInput] = useState(() =>
    normalizeCloudServerUrl(state.toruConfig?.cloudServerUrl || getAppOriginInfo().origin || '')
  );
  const [routerGatewayUrlInput, setRouterGatewayUrlInput] = useState(
    () => state.toruConfig?.routerGatewayUrl || ''
  );
  const [tunnelUrlInput, setTunnelUrlInput] = useState(
    () => state.toruConfig?.tunnelUrl || state.toruConfig?.routerGatewayUrl || ''
  );
  const [staticPublicIpInput, setStaticPublicIpInput] = useState(
    () => state.toruConfig?.staticPublicIp || ''
  );
  const [staticForwardPortInput, setStaticForwardPortInput] = useState(
    () => state.toruConfig?.staticForwardPort || '8099'
  );
  const [staticProtocolInput, setStaticProtocolInput] = useState<'http' | 'https'>(
    () => (state.toruConfig?.staticProtocol === 'https' ? 'https' : 'http')
  );
  const [cloudTokenInput, setCloudTokenInput] = useState(
    () => state.toruConfig?.cloudToken || 'NONA-IOT-KEY-2026'
  );

  const [saveNotice, setSaveNotice] = useState('');
  const [errorNotice, setErrorNotice] = useState('');
  const [originCopied, setOriginCopied] = useState(false);
  const [networkChecking, setNetworkChecking] = useState(false);

  const [regMachineId, setRegMachineId] = useState(() => state.machines[0]?.id || 'W-01');
  const [regDeviceId, setRegDeviceId] = useState('');
  const [regMacAddress, setRegMacAddress] = useState('');
  const [regLanIp, setRegLanIp] = useState('');

  const [editingMachine, setEditingMachine] = useState<Machine | null>(null);
  const [editForm, setEditForm] = useState({
    deviceId: '',
    macAddress: '',
    type: 'washer',
    name: '',
    machineNumber: '',
    channelIp: '11',
    active: true,
    lanIp: '',
    lanPort: '80',
    lanMethod: 'GET' as 'GET' | 'POST',
    lanStartPath: '/relay/start?id={id}&relay={relay}',
    lanStopPath: '/relay/off?id={id}&relay={relay}',
    lanCoinPath: '/relay/coin?id={id}&relay={relay}&pulses={pulses}&ms={pulse_ms}&gap={gap_ms}',
    coinValueRp: '5000',
    coinDefaultPulses: '1',
    coinPulseMs: '100',
    coinGapMs: '100',
  });

  const [iotScreenMachineId, setIotScreenMachineId] = useState<string | null>(null);
  const [iotScreenInitialView, setIotScreenInitialView] = useState<'home' | 'menu' | 'network' | 'display'>('home');
  const [toruTestMachineId] = useState(
    () => state.machines.find((m) => m.toruDeviceId?.trim())?.id || state.machines[0]?.id || 'W-03'
  );
  const [toruTesting, setToruTesting] = useState(false);
  const [toruTestResult, setToruTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [selectedSdStackIdx, setSelectedSdStackIdx] = useState<number>(0);
  const [sdCloudUrlInput, setSdCloudUrlInput] = useState<string>(() =>
    deriveSharedCloudUrl(state.toruConfig?.cloudServerUrl || getAppOriginInfo().origin || '')
  );
  const [sdCloudUrlEdited, setSdCloudUrlEdited] = useState<boolean>(false);
  const [serverHealthUrls, setServerHealthUrls] = useState<{ appUrl: string; sharedAppUrl: string }>({
    appUrl: '',
    sharedAppUrl: '',
  });
  const [sdLocalRelayInput, setSdLocalRelayInput] = useState<string>('');
  const [sdCopied, setSdCopied] = useState(false);
  const [sdPreviewHtml, setSdPreviewHtml] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/iot/health', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; appUrl?: string; sharedAppUrl?: string } | null) => {
        if (!active || !data?.ok) return;
        const appUrl = normalizeCloudServerUrl(data.appUrl || '');
        const sharedAppUrl = normalizeCloudServerUrl(data.sharedAppUrl || data.appUrl || '');
        setServerHealthUrls({ appUrl, sharedAppUrl });
        if (!cloudServerUrlInput.trim() && (appUrl || appOrigin.origin)) {
          setCloudServerUrlInput(appUrl || appOrigin.origin);
        }
        if (!sdCloudUrlEdited && !state.toruConfig?.cloudServerUrl && (sharedAppUrl || appUrl)) {
          setSdCloudUrlInput(sharedAppUrl || appUrl);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const publicSdUrlPreset =
    serverHealthUrls.sharedAppUrl || deriveSharedCloudUrl(appOrigin.origin) || '';
  const previewSdUrlPreset =
    normalizeCloudServerUrl(appOrigin.origin || serverHealthUrls.appUrl) || '';

  const resolvedSdCloudUrl = useMemo(
    () =>
      normalizeCloudServerUrl(
        sdCloudUrlInput ||
          publicSdUrlPreset ||
          cloudServerUrlInput ||
          state.toruConfig?.cloudServerUrl ||
          appOrigin.origin ||
          ''
      ),
    [
      sdCloudUrlInput,
      publicSdUrlPreset,
      cloudServerUrlInput,
      state.toruConfig?.cloudServerUrl,
      appOrigin.origin,
    ]
  );

  const sdStackOptions = useMemo(() => {
    const washers = state.machines.filter((m) => m.type === 'washer');
    const dryers = state.machines.filter((m) => m.type === 'dryer');
    const count = Math.max(washers.length, dryers.length, 1);
    return Array.from({ length: count }, (_, idx) => {
      const w = washers[idx] || state.machines[0];
      const pairedD =
        (w && findPairedMachineByNumber(w, state.machines, 'dryer')) ||
        dryers[idx] ||
        state.machines[state.machines.length - 1];
      const num = idx + 1;
      const sharedId = w?.toruDeviceId || pairedD?.toruDeviceId || '';
      const sharedMac = w?.macAddress || pairedD?.macAddress || '';
      const sharedIp = w?.lanIp || pairedD?.lanIp || '';
      return {
        index: idx,
        stackNumber: num,
        label: `Stack ${num}: ${w?.id || 'W-01'} + ${pairedD?.id || 'D-01'}`,
        washer: w,
        dryer: pairedD,
        sharedId,
        sharedMac,
        sharedIp,
      };
    });
  }, [state.machines]);

  const activeSdStack = sdStackOptions[selectedSdStackIdx] || sdStackOptions[0];

  const buildSdKioskHtmlForActiveStack = (forPreview?: boolean) => {
    const stack = activeSdStack;
    const cfg = buildNextToruConfig();
    const outletList = state.outlets || [];
    const outlet =
      outletList.find((o) => o.id === cfg.outletId) || outletList[0];
    const previewOrigin =
      appOrigin.origin || (typeof window !== 'undefined' ? window.location.origin : '');
    const targetCloudUrl = forPreview
      ? previewOrigin || resolvedSdCloudUrl
      : resolvedSdCloudUrl;
    return generateNonaIoTKioskHtml({
      stackNumber: stack.stackNumber,
      stackLabel: stack.label,
      outletId: outlet?.id || cfg.outletId || 'out-1',
      outletName: outlet?.name || 'Nona Laundry Outlet',
      cloudServerUrl: targetCloudUrl,
      cloudToken: cloudTokenInput.trim() || cfg.cloudToken,
      wifiSsid: wifiSsidInput.trim() || cfg.wifiSsid,
      localRelayBaseUrl: sdLocalRelayInput.trim(),
      washer: stack.washer,
      dryer: stack.dryer,
      services: state.services,
      ownerQrisConfig: state.ownerQrisConfig,
      toruConfig: cfg,
    });
  };

  useEffect(() => {
    let active = true;
    const base = cloudServerUrlInput.trim().replace(/\/+$/, '');
    const statusUrl = base && /^https?:\/\//i.test(base)
      ? `${base}/api/iot/webhook/status`
      : '/api/iot/webhook/status';
    fetch(statusUrl, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: {
        ok?: boolean;
        targetUrl?: string;
        authType?: string;
        credentialsConfigured?: boolean;
      } | null) => {
        if (!active || !data?.ok) return;
        setWebhookEnvStatus({
          checked: true,
          credentialsConfigured: Boolean(data.credentialsConfigured),
          targetUrl: data.targetUrl || 'https://emqxsl.com',
          authType: data.authType || 'basic',
        });
      })
      .catch(() => {
        // abaikan jika server sedang offline
      });
    return () => {
      active = false;
    };
  }, [cloudServerUrlInput]);

  const openEditMachine = (m: Machine) => {
    const matchedCloud = cloudDevices.find(
      (d) =>
        d.deviceId.trim().toLowerCase() === (m.toruDeviceId || '').trim().toLowerCase()
    );
    setEditingMachine(m);
    setEditForm({
      deviceId: machineIdMap[m.id] ?? m.toruDeviceId ?? '',
      macAddress: macAddressMap[m.id] ?? m.macAddress ?? '',
      type: m.type,
      name: m.name,
      machineNumber: m.toruMachineNumber || '',
      channelIp: m.toruChannelIp || '11',
      active: m.toruActive !== false,
      lanIp: lanIpMap[m.id] ?? m.lanIp ?? matchedCloud?.localIp ?? '',
      lanPort: m.lanPort || '80',
      lanMethod: m.lanMethod || 'GET',
      lanStartPath: m.lanStartPath || '/relay/start?id={id}&relay={relay}',
      lanStopPath: m.lanStopPath || '/relay/off?id={id}&relay={relay}',
      lanCoinPath:
        m.lanCoinPath || '/relay/coin?id={id}&relay={relay}&pulses={pulses}&ms={pulse_ms}&gap={gap_ms}',
      coinValueRp: String(m.coinValueRp || 5000),
      coinDefaultPulses: String(m.coinDefaultPulses || 1),
      coinPulseMs: String(m.coinPulseMs || 100),
      coinGapMs: String(m.coinGapMs || 100),
    });
  };

  const previewRoute = resolveIoTRouteMode({
    ...DEFAULT_TORU_CONFIG,
    ...state.toruConfig,
    toruDriver,
    connectionMode,
  });

  const deviceIdCounts = new Map<string, string[]>();
  const macAddressCounts = new Map<string, string[]>();
  state.machines.forEach((m) => {
    const idVal = (machineIdMap[m.id] ?? m.toruDeviceId ?? '').trim().toLowerCase();
    if (idVal) {
      const key = `${idVal}::${m.type}`;
      const arr = deviceIdCounts.get(key) || [];
      arr.push(m.id);
      deviceIdCounts.set(key, arr);
    }
    const macVal = (macAddressMap[m.id] ?? m.macAddress ?? '').trim().toLowerCase();
    if (macVal) {
      const key = `${macVal}::${m.type}`;
      const arr = macAddressCounts.get(key) || [];
      arr.push(m.id);
      macAddressCounts.set(key, arr);
    }
  });
  const duplicateIds = Array.from(deviceIdCounts.entries())
    .filter(([, list]) => list.length > 1)
    .map(([key, list]): [string, string[]] => [key.split('::')[0], list]);
  const regTargetMachine = state.machines.find((m) => m.id === regMachineId);
  const regNormalized = regDeviceId.trim().toLowerCase();
  const regConflictMachine = regNormalized
    ? state.machines.find(
        (m) =>
          m.id !== regMachineId &&
          (!regTargetMachine || m.type === regTargetMachine.type) &&
          (m.toruDeviceId || '').trim().toLowerCase() === regNormalized
      )
    : undefined;
  const regSharedPartner = regNormalized
    ? state.machines.find(
        (m) =>
          m.id !== regMachineId &&
          regTargetMachine &&
          m.type !== regTargetMachine.type &&
          (m.toruDeviceId || '').trim().toLowerCase() === regNormalized
      )
    : undefined;

  const buildNextToruConfig = (overrideWifiSsid?: string): ToruConfig => ({
    enabled: true,
    toruDriver,
    toruAuthType,
    outletId: outletIdInput.trim() || state.outlets?.[0]?.id || 'out-1',
    webhookUrl: webhookUrlInput.trim() || 'https://emqxsl.com',
    connectionMode,
    wifiSsid: (overrideWifiSsid ?? wifiSsidInput.trim()) || 'NonaLaundry_WiFi',
    cloudServerUrl: normalizeCloudServerUrl(cloudServerUrlInput) || undefined,
    tunnelUrl: tunnelUrlInput.trim() || undefined,
    routerGatewayUrl: routerGatewayUrlInput.trim() || undefined,
    staticPublicIp: staticPublicIpInput.trim() || undefined,
    staticForwardPort: staticForwardPortInput.trim() || undefined,
    staticProtocol: staticProtocolInput,
    cloudToken: cloudTokenInput.trim() || undefined,
    status: 'connected',
  });

  const handleSaveAll = () => {
    const seen = new Map<string, string>();
    for (const m of state.machines) {
      const candidateId = (machineIdMap[m.id] ?? m.toruDeviceId ?? '')
        .trim()
        .toLowerCase();
      if (!candidateId) continue;
      const key = `${candidateId}::${m.type}`;
      const prevMachine = seen.get(key);
      if (prevMachine) {
        const typeLabel = m.type === 'washer' ? 'Washer' : 'Dryer';
        setErrorNotice(
          `Gagal menyimpan: ID Perangkat "${candidateId}" ganda pada jenis ${typeLabel} (${prevMachine} dan ${m.id}). 1 ID Perangkat hanya bisa dipakai bersama oleh 1 Washer + 1 Dryer.`
        );
        return;
      }
      seen.set(key, m.id);
    }

    const seenMac = new Map<string, string>();
    for (const m of state.machines) {
      const candidateMac = (macAddressMap[m.id] ?? m.macAddress ?? '')
        .trim()
        .toLowerCase();
      if (!candidateMac) continue;
      const key = `${candidateMac}::${m.type}`;
      const prevMachine = seenMac.get(key);
      if (prevMachine) {
        const typeLabel = m.type === 'washer' ? 'Washer' : 'Dryer';
        setErrorNotice(
          `Gagal menyimpan: MAC Address "${candidateMac}" ganda pada jenis ${typeLabel} (${prevMachine} dan ${m.id}). 1 MAC Address hanya bisa dipakai bersama oleh 1 Washer + 1 Dryer.`
        );
        return;
      }
      seenMac.set(key, m.id);
    }

    setErrorNotice('');
    const pairedDryerIdsCoveredByWasher = new Set<string>();
    state.machines.forEach((m) => {
      if (m.type === 'washer') {
        const paired = findPairedMachineByNumber(m, state.machines, 'dryer');
        if (paired) pairedDryerIdsCoveredByWasher.add(paired.id);
      }
    });
    state.machines.forEach((m) => {
      if (m.type === 'dryer' && pairedDryerIdsCoveredByWasher.has(m.id)) {
        return;
      }
      if (onUpdateMachineToruId) {
        const nextId = machineIdMap[m.id] ?? m.toruDeviceId ?? '';
        const nextMac = macAddressMap[m.id] ?? m.macAddress ?? '';
        const nextLanIp = lanIpMap[m.id] ?? m.lanIp ?? '';
        onUpdateMachineToruId(m.id, nextId, { macAddress: nextMac, lanIp: nextLanIp });
      }
    });
    if (onSaveToruConfig) {
      onSaveToruConfig(buildNextToruConfig());
    }
    setSaveNotice('Semua konfigurasi ID Perangkat, MAC Address, & jaringan tersimpan.');
    window.setTimeout(() => setSaveNotice(''), 3500);
  };

  const handleTestToru = async () => {
    const nextCfg = buildNextToruConfig();
    if (onSaveToruConfig) {
      onSaveToruConfig(nextCfg);
    }
    const targetMachine =
      state.machines.find((m) => m.id === toruTestMachineId) ||
      state.machines.find((m) => m.toruDeviceId?.trim()) ||
      state.machines[0];
    setToruTesting(true);
    setToruTestResult(null);
    const result = await testToruConnection(nextCfg, targetMachine);
    setToruTesting(false);
    setToruTestResult({
      ok: result.ok,
      text: result.note,
    });
  };

  return (
    <div className="space-y-6">

      {saveNotice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50/95 px-4 py-2.5 text-xs font-medium text-emerald-900 shadow-sm">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          {saveNotice}
        </div>
      )}

      {errorNotice && (
        <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50/95 px-4 py-2.5 text-xs font-medium text-red-900 shadow-sm">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          {errorNotice}
        </div>
      )}

      {/* Main settings glass container */}
      <section className="rounded-xl border border-white/45 bg-white/60 p-5 shadow-lg backdrop-blur-md space-y-6">
        {/* 3 Skenario Alur Sinyal */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
              Cara Kerja Sinyal Aplikasi &amp; Nona Device IoT
            </h3>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-teal-50/90 px-2.5 py-0.5 text-[11px] font-semibold text-teal-900">
              Jalur Aktif:{' '}
              {toruDriver === 'toru_webhook'
                ? `POST ${webhookUrlInput.trim() || 'https://emqxsl.com'} (Basic Auth)`
                : previewRoute === 'lan_direct'
                ? 'Wi-Fi LAN Langsung'
                : 'Cloud Server → Router → IoT (2 Arah)'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div className="rounded-xl border border-emerald-200/80 bg-white/75 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                <Wifi className="h-3.5 w-3.5 text-emerald-700" />
                1. Wi-Fi Sama (LAN)
              </div>
              <p className="font-mono text-[10px] text-emerald-800">
                HP → Router Wi-Fi → Device IoT
              </p>
              <p className="text-[11px] text-slate-600 leading-snug">
                Perangkat satu jaringan dengan HP menerima perintah langsung lewat IP lokal.
              </p>
            </div>
            <div className="rounded-xl border border-sky-200/80 bg-white/75 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-sky-900">
                <Smartphone className="h-3.5 w-3.5 text-sky-700" />
                2. Beda Tempat · Seluler
              </div>
              <p className="font-mono text-[10px] text-sky-800">
                HP → Internet → Cloud → Router → IoT
              </p>
              <p className="text-[11px] text-slate-600 leading-snug">
                Perintah dikirim lewat Cloud Server menuju perangkat di outlet.
              </p>
            </div>
            <div className="rounded-xl border border-indigo-200/80 bg-white/75 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-900">
                <Globe className="h-3.5 w-3.5 text-indigo-700" />
                3. Wi-Fi Luar · 2 Arah
              </div>
              <p className="font-mono text-[10px] text-indigo-800">
                HP → Cloud → Router → IoT ↩ Cloud → HP
              </p>
              <p className="text-[11px] text-slate-600 leading-snug">
                Perangkat mengirim konfirmasi status balik (ACK) ke server.
              </p>
            </div>
          </div>
        </div>

        {/* Mode Routing & Konfigurasi Router/Cloud */}
        <div className="rounded-xl border border-slate-200/80 bg-white/75 p-4 space-y-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(
              [
                {
                  id: 'auto',
                  label: 'Otomatis (Hybrid)',
                  desc: 'LAN jika satu Wi-Fi HTTP, Cloud jika di luar/HTTPS',
                },
                {
                  id: 'lan_direct',
                  label: 'Wi-Fi LAN Saja',
                  desc: 'Kirim langsung ke IP lokal device IoT',
                },
                {
                  id: 'cloud_relay',
                  label: 'Cloud Server (2 Arah)',
                  desc: 'Seluler & Wi-Fi luar via Cloud → Router → IoT',
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setConnectionMode(opt.id)}
                className={`rounded-lg border px-3 py-2 text-left transition-all cursor-pointer ${
                  connectionMode === opt.id
                    ? 'border-teal-700 bg-teal-50 ring-1 ring-teal-700'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <p className="text-xs font-bold text-slate-900">{opt.label}</p>
                <p className="mt-0.5 text-[10px] text-slate-600 leading-snug">{opt.desc}</p>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Nama Wi-Fi (SSID) Router Outlet
              </label>
              <input
                type="text"
                value={wifiSsidInput}
                onChange={(e) => setWifiSsidInput(e.target.value)}
                placeholder="VIBERLINK-6759aa"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                ID Outlet Cloud Server
              </label>
              <input
                type="text"
                value={outletIdInput}
                onChange={(e) => setOutletIdInput(e.target.value)}
                placeholder="out-1"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                URL Cloud Server (Asal Aplikasi)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="url"
                  value={cloudServerUrlInput}
                  onChange={(e) => setCloudServerUrlInput(e.target.value)}
                  placeholder={appOrigin.origin || 'https://ais-pre-....run.app'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const target = normalizeCloudServerUrl(
                      appOrigin.origin || serverHealthUrls.appUrl || ''
                    );
                    if (target) setCloudServerUrlInput(target);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap cursor-pointer"
                  title="Isi dengan URL server aplikasi yang sedang berjalan"
                >
                  Isi Aktif
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const val = normalizeCloudServerUrl(cloudServerUrlInput) || appOrigin.origin;
                    if (!val) return;
                    void navigator.clipboard?.writeText(val).then(() => {
                      setOriginCopied(true);
                      window.setTimeout(() => setOriginCopied(false), 1800);
                    });
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                  title="Salin URL Cloud Server"
                >
                  {originCopied ? (
                    <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
              </div>
              <p className="mt-1 text-[10px] text-slate-500">
                Terhubung otomatis ke server aplikasi (<span className="font-mono">{appOrigin.origin || '-'}</span>).
              </p>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Token Keamanan IoT
              </label>
              <input
                type="text"
                value={cloudTokenInput}
                onChange={(e) => setCloudTokenInput(e.target.value)}
                placeholder="NONA-IOT-KEY-2026"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                URL Gateway / Port-Forward Router Outlet (Opsional)
              </label>
                <input
                  type="text"
                  value={routerGatewayUrlInput}
                  onChange={(e) => setRouterGatewayUrlInput(e.target.value)}
                  placeholder="https://router-outlet.ddns.net (opsional jika perangkat IoT langsung polling Cloud)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

          {/* Pengiriman Outbound Server: Webhook POST vs Cloud Relay */}
          <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-indigo-950">
                  Tujuan Pengiriman Server (Webhook POST / Relay)
                </h4>
                <p className="text-[11px] text-slate-600">
                  Teruskan setiap perintah IoT secara aman melalui Server Proxy menggunakan Basic Auth.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                  webhookEnvStatus.credentialsConfigured
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
              >
                <KeyRound className="h-3 w-3" />
                {webhookEnvStatus.checked
                  ? webhookEnvStatus.credentialsConfigured
                    ? 'Basic Auth Server Siap'
                    : 'Secrets Basic Auth Belum Diisi'
                  : 'Basic Auth via Secrets Server'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setToruDriver('toru_webhook');
                  setToruAuthType('basic');
                  if (!webhookUrlInput.trim()) setWebhookUrlInput('https://emqxsl.com');
                }}
                className={`rounded-lg border px-3 py-2 text-left transition-all cursor-pointer ${
                  toruDriver === 'toru_webhook'
                    ? 'border-indigo-700 bg-white ring-1 ring-indigo-700'
                    : 'border-slate-200 bg-white/75 hover:bg-white'
                }`}
              >
                <p className="text-xs font-bold text-slate-900">Webhook POST + Basic Auth</p>
                <p className="mt-0.5 font-mono text-[10px] text-indigo-800">
                  POST {webhookUrlInput.trim() || 'https://emqxsl.com'}
                </p>
              </button>
              <button
                type="button"
                onClick={() => setToruDriver('cloud_relay')}
                className={`rounded-lg border px-3 py-2 text-left transition-all cursor-pointer ${
                  toruDriver !== 'toru_webhook'
                    ? 'border-indigo-700 bg-white ring-1 ring-indigo-700'
                    : 'border-slate-200 bg-white/75 hover:bg-white'
                }`}
              >
                <p className="text-xs font-bold text-slate-900">Cloud Relay / Polling Device</p>
                <p className="mt-0.5 text-[10px] text-slate-600">
                  Antrean perintah internal Cloud Server (/api/iot/command)
                </p>
              </button>
            </div>

            {toruDriver === 'toru_webhook' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                <div className="sm:col-span-6">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    URL Tujuan (POST)
                  </label>
                  <input
                    type="url"
                    value={webhookUrlInput}
                    onChange={(e) => setWebhookUrlInput(e.target.value)}
                    placeholder="https://emqxsl.com"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-700 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                    Autentikasi
                  </label>
                  <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-indigo-700" />
                    Basic Auth (Env)
                  </div>
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="button"
                    disabled={toruTesting}
                    onClick={handleTestToru}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    {toruTesting ? 'Mengirim POST...' : 'Tes POST Webhook'}
                  </button>
                </div>
                {!webhookEnvStatus.credentialsConfigured && webhookEnvStatus.checked && (
                  <p className="sm:col-span-12 text-[11px] text-amber-900">
                    Atur <span className="font-mono font-semibold">IOT_WEBHOOK_USERNAME</span> dan{' '}
                    <span className="font-mono font-semibold">IOT_WEBHOOK_PASSWORD</span> di{' '}
                    <strong>Settings → Secrets</strong> agar header <span className="font-mono">Authorization: Basic ...</span> aktif dari server.
                  </p>
                )}
                {webhookUrlInput.includes('emqxsl.com') && (
                  <div className="sm:col-span-12 rounded-lg border border-indigo-200 bg-indigo-50/90 p-2.5 text-[11px] text-indigo-950">
                    <p className="font-semibold text-indigo-900">EMQX Cloud Serverless Terintegrasi</p>
                    <p className="mt-0.5 text-slate-600">
                      Broker MQTT EMQX terdeteksi. Server memvalidasi kredensial Basic Auth (User: <span className="font-mono font-semibold">l9416f61</span>) dan otomatis menyinkronkan seluruh perintah ke antrean Cloud Relay perangkat IoT outlet.
                    </p>
                  </div>
                )}
                {toruTestResult && (
                  <div
                    className={`sm:col-span-12 rounded-lg border px-3 py-2 text-xs font-medium ${
                      toruTestResult.ok
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : 'border-rose-300 bg-rose-50 text-rose-900'
                    }`}
                  >
                    {toruTestResult.text}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-3">
            <p className="text-[11px] text-slate-600">
              Mode koneksi aktif:{' '}
              <span className="font-semibold text-slate-900">
                {toruDriver === 'static_port_forward'
                  ? 'IP Publik Statis + Port Forwarding Router'
                  : toruDriver === 'toru_webhook'
                  ? `Webhook POST (${webhookUrlInput.trim() || 'https://emqxsl.com'} · Basic Auth)`
                  : 'Cloud Relay / Gateway LAN'}
              </span>
            </p>
            <button
              type="button"
              onClick={handleSaveAll}
              className="rounded-lg bg-teal-800 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-900 shadow-xs cursor-pointer"
            >
              Simpan Semua Pengaturan IoT
            </button>
          </div>
        </div>

        {/* Web Kiosk SD Card Hardware (Nona Device IoT) */}
        <div className="rounded-xl border border-slate-200/90 bg-slate-900/[0.03] p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-teal-300">
                <HardDrive className="h-4 w-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-900">
                  Web Kiosk SD Card (Nona Device IoT)
                </h4>
                <p className="text-[11px] text-slate-600">
                  File tunggal <span className="font-mono font-semibold text-slate-800">index.html</span> siap pasang ke SD Card hardware (tanpa CDN eksternal) — lengkap dengan QRIS, Saldo Member, Wi-Fi &amp; sinyal Online maks 60 detik.
                </p>
              </div>
            </div>
            <span className="font-mono text-[11px] font-semibold text-teal-800">
              Offline-Ready · Standalone HTML
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-5">
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Pilih Unit / Stack SD Card
              </label>
              <select
                value={activeSdStack?.index ?? 0}
                onChange={(e) => setSelectedSdStackIdx(Number(e.target.value) || 0)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {sdStackOptions.map((st) => (
                  <option key={st.stackNumber} value={st.index}>
                    {st.label}
                    {st.sharedId ? ` (${st.sharedId})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-4">
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                URL Relay Lokal Hardware (Opsional)
              </label>
              <input
                type="text"
                value={sdLocalRelayInput}
                onChange={(e) => setSdLocalRelayInput(e.target.value)}
                placeholder={
                  activeSdStack?.sharedIp
                    ? `http://${activeSdStack.sharedIp}`
                    : 'Kosongkan jika relatif (/relay/...)'
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <button
                type="button"
                onClick={() => {
                  const html = buildSdKioskHtmlForActiveStack();
                  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'index.html';
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
                  setSaveNotice(
                    `File SD Card index.html (${activeSdStack?.label || 'Stack'}) berhasil diunduh dengan server ${resolvedSdCloudUrl || appOrigin.origin}.`
                  );
                  window.setTimeout(() => setSaveNotice(''), 3500);
                }}
                className="inline-flex w-full min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-teal-300" />
                Download index.html
              </button>
            </div>
            <div className="sm:col-span-12">
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                URL Cloud Server Tujuan Kiosk (Tertanam di <span className="font-mono">index.html</span>)
              </label>
              <div className="flex flex-wrap gap-1.5 sm:flex-nowrap">
                <input
                  type="url"
                  value={sdCloudUrlInput}
                  onChange={(e) => {
                    setSdCloudUrlEdited(true);
                    setSdCloudUrlInput(e.target.value);
                  }}
                  placeholder={publicSdUrlPreset || previewSdUrlPreset || 'https://ais-pre-....run.app'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
                />
                {publicSdUrlPreset && (
                  <button
                    type="button"
                    onClick={() => {
                      setSdCloudUrlEdited(true);
                      setSdCloudUrlInput(publicSdUrlPreset);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-3 py-2 text-[11px] font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap cursor-pointer"
                    title="URL Shared/Publik agar SD Card hardware luar bisa tersambung tanpa login Google"
                  >
                    <Globe className="h-3 w-3" />
                    URL Publik (SD Card)
                  </button>
                )}
                {previewSdUrlPreset && previewSdUrlPreset !== publicSdUrlPreset && (
                  <button
                    type="button"
                    onClick={() => {
                      setSdCloudUrlEdited(true);
                      setSdCloudUrlInput(previewSdUrlPreset);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                    title="URL Preview Editor saat ini"
                  >
                    URL Preview
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white/80 px-3 py-2 text-[11px] text-slate-600">
            <div className="font-mono text-[10.5px] text-slate-700 break-all">
              ID: <strong className="text-slate-900">{activeSdStack?.sharedId || `STACK-${activeSdStack?.stackNumber}`}</strong>
              {activeSdStack?.sharedMac ? ` · MAC ${activeSdStack.sharedMac}` : ''}
              {activeSdStack?.sharedIp ? ` · IP ${activeSdStack.sharedIp}` : ''}
              {' · '}Server: <span className="text-teal-800 font-semibold">{resolvedSdCloudUrl || 'Belum diisi'}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSdPreviewHtml(buildSdKioskHtmlForActiveStack(true))}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
              >
                <Monitor className="h-3 w-3 text-teal-700" />
                Preview SD Card
              </button>
              <button
                type="button"
                onClick={() => {
                  const html = buildSdKioskHtmlForActiveStack();
                  void navigator.clipboard?.writeText(html).then(() => {
                    setSdCopied(true);
                    window.setTimeout(() => setSdCopied(false), 2000);
                  });
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap cursor-pointer"
              >
                {sdCopied ? (
                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                ) : (
                  <Copy className="h-3 w-3 text-slate-600" />
                )}
                {sdCopied ? 'Kode Disalin' : 'Salin HTML'}
              </button>
              <a
                href={`/api/iot/kiosk/download${
                  resolvedSdCloudUrl ? `?server=${encodeURIComponent(resolvedSdCloudUrl)}` : ''
                }`}
                download="index.html"
                className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap"
              >
                <Download className="h-3 w-3" />
                File Bawaan
              </a>
            </div>
          </div>

          <p className="text-[11px] text-slate-600 leading-relaxed">
            Cara pasang: pastikan <span className="font-semibold">URL Cloud Server Tujuan Kiosk</span> sudah sesuai, salin file <span className="font-mono font-semibold text-slate-800">index.html</span> ke root SD Card / folder <span className="font-mono font-semibold text-slate-800">/www</span> perangkat IoT, lalu buka <span className="font-semibold">Pengaturan → Network</span> untuk menghubungkan Wi-Fi.
          </p>
        </div>

        {/* Pendaftaran ID Perangkat Hardware */}
        <div className="rounded-xl border border-teal-200/80 bg-teal-50/75 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wide text-teal-900">
                Daftarkan ID Perangkat Hardware IoT
              </h4>
              <p className="text-[11px] text-slate-600">
                1 Device IoT dapat dipakai bersama oleh 1 Washer &amp; 1 Dryer dengan <span className="font-mono font-semibold">ID Perangkat</span> &amp; <span className="font-mono font-semibold">MAC</span> yang sama — dibedakan otomatis lewat jenis mesin.
              </p>
            </div>
            <span className="rounded-full bg-teal-800 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-white">
              {state.machines.filter((m) => m.toruDeviceId?.trim()).length}/
              {state.machines.length} Terdaftar
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <select
              aria-label="Pilih mesin untuk pendaftaran ID Perangkat"
              value={regMachineId}
              onChange={(e) => setRegMachineId(e.target.value)}
              className="sm:col-span-3 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              {state.machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id} · {m.name} {m.toruDeviceId ? `(${m.toruDeviceId})` : '(Belum Ada ID)'}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={regDeviceId}
              onChange={(e) => {
                setRegDeviceId(e.target.value);
                setErrorNotice('');
              }}
              placeholder="ID Perangkat (cth: UNIT-01)"
              className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
            />
            <input
              type="text"
              value={regMacAddress}
              onChange={(e) => {
                const val = e.target.value;
                setRegMacAddress(val);
                setErrorNotice('');
                const matchedCloud = cloudDevices.find(
                  (d) => d.deviceId.trim().toLowerCase() === val.trim().toLowerCase()
                );
                if (matchedCloud?.localIp && !regLanIp) {
                  setRegLanIp(matchedCloud.localIp);
                }
              }}
              placeholder="MAC (dc:84:03:96:b2:c9)"
              className="sm:col-span-3 rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
            />
            <input
              type="text"
              value={regLanIp}
              onChange={(e) => setRegLanIp(e.target.value)}
              placeholder="IP LAN (opsional)"
              className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                const cleanDev = regDeviceId.trim();
                const cleanMac = regMacAddress.trim();
                if (!cleanDev && !cleanMac) {
                  setErrorNotice('Masukkan ID Perangkat atau MAC Address terlebih dahulu.');
                  return;
                }
                const matchedCloud = cloudDevices.find((d) => {
                  const dev = d.deviceId.trim().toLowerCase();
                  return (
                    (cleanMac && dev === cleanMac.toLowerCase()) ||
                    (cleanDev && dev === cleanDev.toLowerCase())
                  );
                });
                const finalLanIp = regLanIp.trim() || matchedCloud?.localIp?.trim() || '';
                const res = onUpdateMachineToruId?.(regMachineId, cleanDev, {
                  macAddress: cleanMac,
                  ...(finalLanIp ? { lanIp: finalLanIp } : {}),
                });
                if (res && !res.ok) {
                  setErrorNotice(res.error || 'ID Perangkat / MAC Address sudah digunakan mesin lain.');
                  return;
                }
                const regTarget = state.machines.find((m) => m.id === regMachineId);
                const pairedDryer =
                  regTarget?.type === 'washer'
                    ? findPairedMachineByNumber(regTarget, state.machines, 'dryer')
                    : undefined;
                setMachineIdMap((prev) => ({
                  ...prev,
                  [regMachineId]: cleanDev,
                  ...(pairedDryer ? { [pairedDryer.id]: cleanDev } : {}),
                }));
                setMacAddressMap((prev) => ({
                  ...prev,
                  [regMachineId]: cleanMac,
                  ...(pairedDryer ? { [pairedDryer.id]: cleanMac } : {}),
                }));
                if (finalLanIp) {
                  setLanIpMap((prev) => ({
                    ...prev,
                    [regMachineId]: finalLanIp,
                    ...(pairedDryer ? { [pairedDryer.id]: finalLanIp } : {}),
                  }));
                }
                setRegDeviceId('');
                setRegMacAddress('');
                setRegLanIp('');
                setErrorNotice('');
                setSaveNotice(
                  `Tersimpan di ${regMachineId}${pairedDryer ? ` & ${pairedDryer.id}` : ''}${
                    cleanDev ? ` · ID: ${cleanDev}` : ''
                  }${cleanMac ? ` · MAC: ${cleanMac}` : ''}${finalLanIp ? ` · IP: ${finalLanIp}` : ''}.`
                );
                window.setTimeout(() => setSaveNotice(''), 3500);
              }}
              className="sm:col-span-2 rounded-lg bg-teal-800 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-900 whitespace-nowrap cursor-pointer"
            >
              Daftarkan
            </button>
          </div>

          {regConflictMachine && (
            <p className="text-[11px] font-semibold text-red-700">
              Peringatan: ID Perangkat "{regDeviceId.trim()}" sudah dipakai mesin {regTargetMachine?.type === 'dryer' ? 'Dryer' : 'Washer'} lain ({regConflictMachine.id} · {regConflictMachine.name})!
            </p>
          )}
          {!regConflictMachine && regSharedPartner && (
            <p className="text-[11px] font-semibold text-teal-800">
              1 Device Bersama: ID Perangkat "{regDeviceId.trim()}" terhubung dengan {regSharedPartner.id} ({regSharedPartner.type === 'washer' ? 'Washer' : 'Dryer'}) — dibedakan otomatis lewat jenis mesin.
            </p>
          )}

          {cloudDevices.length > 0 && (
            <div className="border-t border-teal-200/80 pt-2.5 space-y-1.5">
              <p className="text-[11px] font-semibold text-teal-900">
                Perangkat Terdeteksi di Cloud Server (Klik untuk Pilih &amp; Pasangkan):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {cloudDevices.map((dev) => {
                  const pairedMachines = state.machines.filter(
                    (m) =>
                      (m.toruDeviceId || '').trim().toLowerCase() ===
                        dev.deviceId.trim().toLowerCase() ||
                      (m.macAddress || '').trim().toLowerCase() ===
                        dev.deviceId.trim().toLowerCase()
                  );
                  const primaryPaired = pairedMachines[0];
                  return (
                    <button
                      key={dev.key}
                      type="button"
                      onClick={() => {
                        setRegDeviceId(dev.deviceId);
                        if (dev.localIp) setRegLanIp(dev.localIp);
                        if (primaryPaired) setRegMachineId(primaryPaired.id);
                        setErrorNotice('');
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[10px] transition cursor-pointer ${
                        pairedMachines.length > 0
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                          : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                      }`}
                    >
                      <Cloud className="h-3 w-3" />
                      <span>{dev.deviceId}</span>
                      {dev.localIp && <span className="text-slate-500">· {dev.localIp}</span>}
                      <span className="font-sans font-semibold">
                        {pairedMachines.length > 0
                          ? `→ ${pairedMachines.map((pm) => pm.id).join(', ')}`
                          : '· Belum Terdaftar'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {duplicateIds.length > 0 && (
            <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[11px] font-semibold text-red-800">
              Konflik Duplikat ID Perangkat pada jenis mesin yang sama ({duplicateIds.map(([id, list]) => `"${id}" pada ${list.join(', ')}`).join('; ')}). 1 ID Perangkat hanya bisa dipakai bersama oleh 1 Washer + 1 Dryer.
            </div>
          )}
        </div>

        {/* Daftar Pemetaan Mesin, IP & Uji Coba */}
        <div>
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-slate-900">
                Pemetaan Mesin, ID Perangkat &amp; IP Lokal LAN (Routing Internal)
              </h4>
              <p className="text-xs text-slate-600">
                IP Lokal mesin (<span className="font-mono">192.168.1.x</span>) dipakai perangkat IoT untuk meneruskan perintah dari terowongan Cloud/Port Forwarding secara internal di LAN outlet.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-teal-900 tabular-nums">
                {state.machines.filter((m) => m.lanIp?.trim()).length}/{state.machines.length} IP LAN ·{' '}
                <span className="font-semibold text-emerald-700">
                  {state.machines.filter((m) => {
                    const matched = cloudDevices.find((d) => {
                      const dev = d.deviceId.trim().toLowerCase();
                      return (
                        (m.macAddress?.trim() && dev === m.macAddress.trim().toLowerCase()) ||
                        (m.toruDeviceId?.trim() && dev === m.toruDeviceId.trim().toLowerCase()) ||
                        dev === m.id.toLowerCase()
                      );
                    });
                    return Boolean(matched?.online ?? m.iotOnline);
                  }).length} Online
                </span>{' '}
                ·{' '}
                <span className="font-semibold text-rose-700">
                  {state.machines.filter((m) => {
                    const matched = cloudDevices.find((d) => {
                      const dev = d.deviceId.trim().toLowerCase();
                      return (
                        (m.macAddress?.trim() && dev === m.macAddress.trim().toLowerCase()) ||
                        (m.toruDeviceId?.trim() && dev === m.toruDeviceId.trim().toLowerCase()) ||
                        dev === m.id.toLowerCase()
                      );
                    });
                    return !Boolean(matched?.online ?? m.iotOnline);
                  }).length} Offline
                </span>{' '}
                · Cek maks 60 dtk
              </span>
              <button
                type="button"
                disabled={networkChecking}
                onClick={async () => {
                  setNetworkChecking(true);
                  setErrorNotice('');
                  try {
                    const cfg = buildNextToruConfig();
                    const outletId = cfg.outletId || state.outlets?.[0]?.id || 'out-1';
                    const refreshed = onRefreshIoTNetwork
                      ? await onRefreshIoTNetwork()
                      : (await sendOutletIoTHeartbeatBatch(state.machines, cfg, { outletId }))
                          .devices;
                    if (refreshed) {
                      const onlineCount = refreshed.filter((d) => d.online).length;
                      setSaveNotice(
                        onlineCount > 0
                          ? `Status internet diperbarui · ${onlineCount} perangkat Online (cek maks 60 dtk).`
                          : 'Semua perangkat Offline — periksa sambungan internet perangkat.'
                      );
                      window.setTimeout(() => setSaveNotice(''), 3000);
                    } else {
                      setErrorNotice('Perangkat Offline atau gagal menghubungi server aplikasi.');
                    }
                  } finally {
                    setNetworkChecking(false);
                  }
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-teal-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-900 hover:bg-teal-50 disabled:opacity-50 cursor-pointer"
                title="Refresh status Online/Offline dari server (batas sinyal 60 detik)"
              >
                <RefreshCw className={`h-3 w-3 ${networkChecking ? 'animate-spin' : ''}`} />
                Cek Jaringan
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-200/70 rounded-xl border border-slate-200/80 overflow-hidden bg-white/85">
            {state.machines.map((m) => {
              const currentId = machineIdMap[m.id] ?? (m.toruDeviceId || '');
              const currentMac = macAddressMap[m.id] ?? (m.macAddress || '');
              const matchedCloudDev = cloudDevices.find((d) => {
                const dev = d.deviceId.trim().toLowerCase();
                return (
                  (currentMac.trim() && dev === currentMac.trim().toLowerCase()) ||
                  (currentId.trim() && dev === currentId.trim().toLowerCase()) ||
                  dev === m.id.toLowerCase()
                );
              });
              const isHardwareOnline = Boolean(matchedCloudDev?.online ?? m.iotOnline);
              const lastSignalAt =
                matchedCloudDev?.lastHeartbeatAt ||
                matchedCloudDev?.lastSeenAt ||
                m.iotLastAckAt;
              const currentIp = lanIpMap[m.id] ?? (m.lanIp || matchedCloudDev?.localIp || '');
              const cleanId = currentId.trim().toLowerCase();
              const cleanMac = currentMac.trim().toLowerCase();
              const isDupId =
                Boolean(cleanId) && (deviceIdCounts.get(`${cleanId}::${m.type}`)?.length || 0) > 1;
              const isDupMac =
                Boolean(cleanMac) && (macAddressCounts.get(`${cleanMac}::${m.type}`)?.length || 0) > 1;
              const isDuplicate = isDupId || isDupMac;
              const sharedPartner = cleanId
                ? state.machines.find(
                    (other) =>
                      other.id !== m.id &&
                      other.type !== m.type &&
                      (machineIdMap[other.id] ?? other.toruDeviceId ?? '')
                        .trim()
                        .toLowerCase() === cleanId
                  )
                : undefined;
              const isRegistered = Boolean(m.toruDeviceId?.trim() || m.macAddress?.trim()) && !isDuplicate;
              return (
                <div
                  key={m.id}
                  className={`flex flex-col gap-2.5 p-3 lg:flex-row lg:items-center lg:justify-between hover:bg-slate-50/90 ${
                    isDuplicate ? 'bg-red-50/60' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-semibold text-xs text-slate-900">
                        {m.id} · {m.name} ({m.capacityKg} kg {m.type === 'washer' ? 'Washer' : 'Dryer'})
                      </p>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                          isHardwareOnline
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-rose-200 bg-rose-50 text-rose-700'
                        }`}
                      >
                        {isHardwareOnline ? (
                          <Wifi className="h-2.5 w-2.5 text-emerald-600" />
                        ) : (
                          <WifiOff className="h-2.5 w-2.5 text-rose-500" />
                        )}
                        {isHardwareOnline ? 'Online' : 'Offline'}
                        {isHardwareOnline && typeof (matchedCloudDev?.rssi ?? m.iotRssi) === 'number'
                          ? ` · ${matchedCloudDev?.rssi ?? m.iotRssi} dBm`
                          : ''}
                      </span>
                      {isDuplicate ? (
                        <span className="font-mono text-[10px] font-semibold text-red-700">
                          · Duplikat ID (Jenis Sama)
                        </span>
                      ) : isRegistered ? (
                        <span className="font-mono text-[10px] font-semibold text-teal-800">
                          · ID Terdaftar
                          {sharedPartner ? ` (1 Device dgn ${sharedPartner.id})` : ''}
                        </span>
                      ) : (
                        <span className="font-mono text-[10px] font-semibold text-amber-700">
                          · Belum Daftar ID
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[11px] text-slate-500">
                      Status: <span className="text-teal-800 font-medium">{m.status}</span> · Relay: {m.relayState}
                      {m.lanPort && m.lanPort !== '80' ? ` · Port ${m.lanPort}` : ''}
                      {m.lanMethod ? ` · ${m.lanMethod}` : ''}
                      {lastSignalAt
                        ? ` · Sinyal ${new Date(lastSignalAt).toLocaleTimeString('id-ID', {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                            hour12: false,
                          })}`
                        : ' · Belum ada sinyal (maks 60 dtk)'}
                      {m.iotLastAckAt ? ` · ACK ${formatDateTime(m.iotLastAckAt)}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-col items-start gap-0.5">
                      <input
                        type="text"
                        value={currentIp}
                        onChange={(e) =>
                          updateFieldWithDryerSync(setLanIpMap, m, e.target.value)
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && onUpdateMachineToruId && !isDuplicate) {
                            e.preventDefault();
                            const res = onUpdateMachineToruId(m.id, currentId, { lanIp: currentIp });
                            if (!res || res.ok) {
                              setSaveNotice(`IP mesin ${m.id} disimpan: ${currentIp.trim() || '(kosong)'}.`);
                              window.setTimeout(() => setSaveNotice(''), 2500);
                            }
                          }
                        }}
                        placeholder="IP Mesin (192.168.1.x)"
                        className={`w-40 rounded-lg border px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none ${
                          currentIp.trim() !== (m.lanIp || '').trim()
                            ? 'border-amber-400 bg-amber-50'
                            : m.lanIp
                            ? 'border-emerald-300 bg-emerald-50/50'
                            : 'border-slate-300 bg-white'
                        }`}
                      />
                      {m.lanIp ? (
                        <span className="text-[9px] font-semibold text-emerald-700">
                          ✓ IP aktif: {m.lanIp}
                        </span>
                      ) : matchedCloudDev?.localIp ? (
                        <span className="text-[9px] font-semibold text-sky-700">
                          Terdeteksi: {matchedCloudDev.localIp}
                        </span>
                      ) : (
                        <span className="text-[9px] text-amber-700">IP belum diatur</span>
                      )}
                    </div>
                    <div className="flex flex-col items-start gap-0.5">
                      <input
                        type="text"
                        value={currentId}
                        onChange={(e) => {
                          updateFieldWithDryerSync(setMachineIdMap, m, e.target.value);
                          setErrorNotice('');
                        }}
                        placeholder="ID Perangkat"
                        className={`w-36 rounded-lg border px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none ${
                          isDupId
                            ? 'border-red-500 bg-red-50'
                            : currentId.trim() !== (m.toruDeviceId || '').trim()
                            ? 'border-amber-400 bg-amber-50'
                            : m.toruDeviceId
                            ? 'border-emerald-300 bg-emerald-50/50'
                            : 'border-slate-300 bg-white'
                        }`}
                      />
                      {m.toruDeviceId ? (
                        <span className="text-[9px] font-semibold text-emerald-700">
                          ✓ ID: {m.toruDeviceId}
                        </span>
                      ) : (
                        <span className="text-[9px] text-amber-700">ID belum diatur</span>
                      )}
                    </div>
                    <div className="flex flex-col items-start gap-0.5">
                      <input
                        type="text"
                        value={currentMac}
                        onChange={(e) => {
                          updateFieldWithDryerSync(setMacAddressMap, m, e.target.value);
                          setErrorNotice('');
                        }}
                        placeholder="MAC (dc:84:03:96:b2:c9)"
                        className={`w-44 rounded-lg border px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none ${
                          isDupMac
                            ? 'border-red-500 bg-red-50'
                            : currentMac.trim() !== (m.macAddress || '').trim()
                            ? 'border-amber-400 bg-amber-50'
                            : m.macAddress
                            ? 'border-indigo-300 bg-indigo-50/50'
                            : 'border-slate-300 bg-white'
                        }`}
                      />
                      {m.macAddress ? (
                        <span className="text-[9px] font-semibold text-indigo-700">
                          ✓ MAC: {m.macAddress}
                        </span>
                      ) : (
                        <span className="text-[9px] text-slate-500">MAC belum diatur</span>
                      )}
                    </div>
                    {onUpdateMachineToruId &&
                      (currentIp.trim() !== (m.lanIp || '').trim() ||
                        currentId.trim() !== (m.toruDeviceId || '').trim() ||
                        currentMac.trim() !== (m.macAddress || '').trim()) && (
                        <button
                          type="button"
                          disabled={isDuplicate}
                          onClick={() => {
                            const res = onUpdateMachineToruId(m.id, currentId, {
                              macAddress: currentMac,
                              lanIp: currentIp,
                            });
                            if (res && !res.ok) {
                              setErrorNotice(res.error || 'Gagal menyimpan IP/ID/MAC mesin.');
                              return;
                            }
                            setErrorNotice('');
                            setSaveNotice(
                              `Data ${m.id} tersimpan${currentId.trim() ? ` · ID: ${currentId.trim()}` : ''}${
                                currentMac.trim() ? ` · MAC: ${currentMac.trim()}` : ''
                              }${currentIp.trim() ? ` · IP: ${currentIp.trim()}` : ''}.`
                            );
                            window.setTimeout(() => setSaveNotice(''), 2500);
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                        >
                          Simpan
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => {
                        setIotScreenInitialView('home');
                        setIotScreenMachineId(m.id);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/30 bg-[#321247]/90 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#461a63] whitespace-nowrap cursor-pointer"
                      title="Buka Layar Nona Device IoT untuk mesin ini"
                    >
                      <Monitor className="h-3 w-3 text-sky-200" />
                      Layar
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditMachine(m)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-teal-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                    >
                      <Settings2 className="h-3 w-3" />
                      Edit
                    </button>
                    {onRemoteStart && (
                      <button
                        type="button"
                        disabled={!isRegistered}
                        onClick={() =>
                          onRemoteStart({
                            machineId: m.id,
                            programName: 'Tes START IoT (Server)',
                            durationMinutes: 1,
                            activationMode: 'auto_run',
                            expectedAmount: 0,
                            reason: 'Tes START IoT dari Pusat Server',
                            actor: 'Owner',
                          })
                        }
                        className="inline-flex shrink-0 items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                      >
                        <Play className="h-3 w-3" />
                        START
                      </button>
                    )}
                    {onRemoteStop && (
                      <button
                        type="button"
                        disabled={!isRegistered}
                        onClick={() =>
                          onRemoteStop({
                            machineId: m.id,
                            reason: 'Tes OFF IoT dari Pusat Server',
                            actor: 'Owner',
                            resetToIdle: true,
                          })
                        }
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                      >
                        <Power className="h-3 w-3" />
                        OFF
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Modal Edit Mesin IoT */}
      {editingMachine && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setEditingMachine(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-sm flex-col overflow-y-auto rounded-3xl border border-neutral-800 bg-black p-5 text-white shadow-2xl"
          >
            <div className="relative mb-5 flex items-center justify-center">
              <button
                type="button"
                onClick={() => setEditingMachine(null)}
                aria-label="Kembali"
                className="absolute left-0 flex h-9 w-9 items-center justify-center rounded-full bg-neutral-900 text-white hover:bg-neutral-800 cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <h3 className="text-base font-semibold text-white">Edit Mesin IoT</h3>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (editingMachine && onUpdateMachineToruId) {
                  const res = onUpdateMachineToruId(editingMachine.id, editForm.deviceId, {
                    macAddress: editForm.macAddress,
                    name: editForm.name,
                    channelIp: editForm.channelIp,
                    machineNumber: editForm.machineNumber,
                    active: editForm.active,
                    lanIp: editForm.lanIp,
                    lanPort: editForm.lanPort,
                    lanStartPath: editForm.lanStartPath,
                    lanStopPath: editForm.lanStopPath,
                    lanMethod: editForm.lanMethod,
                    lanCoinPath: editForm.lanCoinPath,
                    coinValueRp: Number(editForm.coinValueRp) || 5000,
                    coinPulseMs: Number(editForm.coinPulseMs) || 100,
                    coinGapMs: Number(editForm.coinGapMs) || 100,
                    coinDefaultPulses: Number(editForm.coinDefaultPulses) || 1,
                  });
                  if (res && !res.ok) return;
                  const pairedDryer =
                    editingMachine.type === 'washer'
                      ? findPairedMachineByNumber(editingMachine, state.machines, 'dryer')
                      : undefined;
                  setMachineIdMap((prev) => ({
                    ...prev,
                    [editingMachine.id]: editForm.deviceId,
                    ...(pairedDryer ? { [pairedDryer.id]: editForm.deviceId } : {}),
                  }));
                  setMacAddressMap((prev) => ({
                    ...prev,
                    [editingMachine.id]: editForm.macAddress,
                    ...(pairedDryer ? { [pairedDryer.id]: editForm.macAddress } : {}),
                  }));
                  setLanIpMap((prev) => ({
                    ...prev,
                    [editingMachine.id]: editForm.lanIp,
                    ...(pairedDryer ? { [pairedDryer.id]: editForm.lanIp } : {}),
                  }));
                  setEditingMachine(null);
                  setSaveNotice(
                    `Pengaturan mesin ${editingMachine.id}${pairedDryer ? ` & ${pairedDryer.id}` : ''} berhasil disimpan.`
                  );
                  window.setTimeout(() => setSaveNotice(''), 3000);
                }
              }}
              className="space-y-4"
            >
              <div className="relative rounded-lg border border-neutral-800 bg-[#161618] px-3.5 pt-3.5 pb-2.5">
                <label className="absolute -top-2 left-3 bg-[#161618] px-1 font-mono text-[11px] text-neutral-400">
                  ID Perangkat
                </label>
                <input
                  type="text"
                  required
                  value={editForm.deviceId}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, deviceId: e.target.value }))}
                  className="w-full bg-transparent font-mono text-sm text-neutral-200 focus:outline-none"
                />
              </div>

              <div className="relative rounded-lg border border-neutral-800 bg-[#161618] px-3.5 pt-3.5 pb-2.5">
                <label className="absolute -top-2 left-3 bg-[#161618] px-1 font-mono text-[11px] text-neutral-400">
                  MAC Address
                </label>
                <input
                  type="text"
                  value={editForm.macAddress}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, macAddress: e.target.value }))}
                  placeholder="dc:84:03:96:b2:c9"
                  className="w-full bg-transparent font-mono text-sm text-neutral-200 placeholder:text-neutral-600 focus:outline-none"
                />
              </div>

              <div className="relative rounded-lg border border-neutral-800 bg-[#161618] px-3.5 pt-3.5 pb-2.5">
                <label className="absolute -top-2 left-3 bg-[#161618] px-1 font-mono text-[11px] text-neutral-400">
                  Tipe Mesin
                </label>
                <select
                  value={editForm.type}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, type: e.target.value }))}
                  className="w-full bg-transparent text-sm text-neutral-200 focus:outline-none"
                >
                  <option value="washer" className="bg-[#161618] text-white">washer</option>
                  <option value="dryer" className="bg-[#161618] text-white">dryer</option>
                </select>
              </div>

              <div className="relative rounded-lg border border-neutral-800 bg-[#161618] px-3.5 pt-3.5 pb-2.5">
                <label className="absolute -top-2 left-3 bg-[#161618] px-1 font-mono text-[11px] text-neutral-400">
                  Nama Mesin
                </label>
                <input
                  type="text"
                  value={editForm.name}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, name: e.target.value }))}
                  className="w-full bg-transparent text-sm text-neutral-200 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="relative rounded-lg border border-neutral-800 bg-[#161618] px-2.5 pt-3.5 pb-2">
                  <label className="absolute -top-2 left-2 bg-[#161618] px-1 font-mono text-[10px] text-neutral-400">
                    Channel/IP
                  </label>
                  <input
                    type="text"
                    value={editForm.channelIp}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, channelIp: e.target.value }))}
                    placeholder="11"
                    className="w-full bg-transparent font-mono text-xs text-neutral-200 focus:outline-none"
                  />
                </div>
                <div className="relative rounded-lg border border-neutral-800 bg-[#161618] px-2.5 pt-3.5 pb-2">
                  <label className="absolute -top-2 left-2 bg-[#161618] px-1 font-mono text-[10px] text-neutral-400">
                    No. Unit
                  </label>
                  <input
                    type="text"
                    value={editForm.machineNumber}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, machineNumber: e.target.value }))
                    }
                    placeholder="03"
                    className="w-full bg-transparent font-mono text-xs text-neutral-200 focus:outline-none"
                  />
                </div>
              </div>


              <div className="relative rounded-lg border border-neutral-800 bg-[#161618] px-3.5 pt-3.5 pb-2.5">
                <label className="absolute -top-2 left-3 bg-[#161618] px-1 font-mono text-[11px] text-neutral-400">
                  IP Address Wi-Fi LAN
                </label>
                <input
                  type="text"
                  value={editForm.lanIp}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, lanIp: e.target.value }))}
                  placeholder="192.168.1.50"
                  className="w-full bg-transparent font-mono text-sm text-neutral-200 placeholder:text-neutral-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="relative rounded-lg border border-neutral-800 bg-[#161618] px-3.5 pt-3.5 pb-2.5">
                  <label className="absolute -top-2 left-3 bg-[#161618] px-1 font-mono text-[11px] text-neutral-400">
                    Port
                  </label>
                  <input
                    type="text"
                    value={editForm.lanPort}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, lanPort: e.target.value }))}
                    placeholder="80"
                    className="w-full bg-transparent font-mono text-sm text-neutral-200 focus:outline-none"
                  />
                </div>
                <div className="relative rounded-lg border border-neutral-800 bg-[#161618] px-3.5 pt-3.5 pb-2.5">
                  <label className="absolute -top-2 left-3 bg-[#161618] px-1 font-mono text-[11px] text-neutral-400">
                    Method
                  </label>
                  <select
                    value={editForm.lanMethod}
                    onChange={(e) =>
                      setEditForm((prev) => ({
                        ...prev,
                        lanMethod: e.target.value === 'POST' ? 'POST' : 'GET',
                      }))
                    }
                    className="w-full bg-transparent font-mono text-sm text-neutral-200 focus:outline-none"
                  >
                    <option value="GET" className="bg-[#161618] text-white">GET</option>
                    <option value="POST" className="bg-[#161618] text-white">POST</option>
                  </select>
                </div>
              </div>

              <div className="relative rounded-lg border border-neutral-800 bg-[#161618] px-3.5 pt-3.5 pb-2.5">
                <label className="absolute -top-2 left-3 bg-[#161618] px-1 font-mono text-[11px] text-neutral-400">
                  Path START (ON)
                </label>
                <input
                  type="text"
                  value={editForm.lanStartPath}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, lanStartPath: e.target.value }))}
                  className="w-full bg-transparent font-mono text-xs text-neutral-200 focus:outline-none"
                />
              </div>

              <div className="relative rounded-lg border border-neutral-800 bg-[#161618] px-3.5 pt-3.5 pb-2.5">
                <label className="absolute -top-2 left-3 bg-[#161618] px-1 font-mono text-[11px] text-neutral-400">
                  Path OFF (Matikan)
                </label>
                <input
                  type="text"
                  value={editForm.lanStopPath}
                  onChange={(e) => setEditForm((prev) => ({ ...prev, lanStopPath: e.target.value }))}
                  className="w-full bg-transparent font-mono text-xs text-neutral-200 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingMachine(null)}
                  className="rounded-lg border border-neutral-700 bg-neutral-900 px-4 py-2 text-xs font-medium text-neutral-200 hover:bg-neutral-800 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-600 cursor-pointer"
                >
                  Simpan Mesin
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Layar Nona Device IoT preview langsung dari Pusat Server */}
      <IoTHardwareScreenModal
        machine={state.machines.find((m) => m.id === iotScreenMachineId) || null}
        machines={state.machines}
        services={state.services}
        ownerQrisConfig={state.ownerQrisConfig}
        toruConfig={state.toruConfig}
        cloudDevices={cloudDevices}
        initialView={iotScreenInitialView}
        lastIoTPaymentEvent={state.lastIoTPaymentEvent}
        onCompleteIoTPayment={onCompleteIoTScreenPayment}
        onSyncConnectedWifi={(ssid) => {
          setWifiSsidInput(ssid);
          if (onSaveToruConfig) {
            onSaveToruConfig(buildNextToruConfig(ssid));
          }
          setSaveNotice(`Wi-Fi outlet "${ssid}" tersinkron dari Menu Perangkat Nona Device IoT.`);
          window.setTimeout(() => setSaveNotice(''), 3500);
        }}
        onSwitchMachine={(machineId) => setIotScreenMachineId(machineId)}
        onClose={() => setIotScreenMachineId(null)}
      />

      {sdPreviewHtml && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Preview Web Kiosk SD Card"
        >
          <div className="flex h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-white/20 bg-[#14071f] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 bg-slate-950/70 px-4 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-white">
                  Preview SD Card · {activeSdStack?.label}
                </p>
                <p className="truncate font-mono text-[10px] text-teal-300">
                  index.html (Standalone Offline-Ready)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSdPreviewHtml(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/10 text-white hover:bg-white/20 cursor-pointer"
                aria-label="Tutup Preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <iframe
              title="Preview Web Kiosk SD Card Nona Device IoT"
              srcDoc={sdPreviewHtml}
              className="h-full w-full flex-1 border-0 bg-[#14071f]"
            />
          </div>
        </div>
      )}
    </div>
  );
}
