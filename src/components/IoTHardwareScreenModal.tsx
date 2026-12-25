import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  CreditCard,
  Lock,
  Power,
  Settings,
  Unlock,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { DEFAULT_OWNER_QRIS } from '../data/seedData';
import type {
  IoTPaymentEvent,
  Machine,
  MachineType,
  OwnerQrisConfig,
  ServiceOption,
  ToruConfig,
} from '../types/laundry';
import { formatCountdown, formatRupiah } from '../utils/format';
import {
  IOT_NETWORK_CHECK_INTERVAL_SEC,
  sendIoTDeviceHeartbeat,
  type CloudIoTDeviceStatus,
} from '../utils/lanHardware';
import { inspectEmvQris } from '../utils/qris';
import {
  IoTHardwareSettingsViews,
  type IoTSettingsSubView,
} from './IoTHardwareSettingsViews';
import { PaymentSuccessAnimation } from './PaymentSuccessAnimation';
import { QrMatrix } from './QrMatrix';

const NONA_IOT_BG_URL =
  '/assets/aistudio/IMG_5aeb145c-a516-4d43-8a77-56e7afdd0239_266535d2.jpg';
const IOT_SCREEN_PREFS_KEY = 'nona_iot_screen_prefs_v1';

function loadIotScreenPrefs(): {
  brightnessPct: number;
  sensitivityPct: number;
  sleepMinutes: number;
} {
  try {
    const raw = window.localStorage.getItem(IOT_SCREEN_PREFS_KEY);
    if (!raw) return { brightnessPct: 100, sensitivityPct: 80, sleepMinutes: 2 };
    const parsed = JSON.parse(raw) as Partial<{
      brightnessPct: number;
      sensitivityPct: number;
      sleepMinutes: number;
    }>;
    const b =
      typeof parsed.brightnessPct === 'number'
        ? Math.min(100, Math.max(45, parsed.brightnessPct))
        : 100;
    const s =
      typeof parsed.sensitivityPct === 'number'
        ? Math.min(100, Math.max(50, parsed.sensitivityPct))
        : 80;
    const m =
      parsed.sleepMinutes === 0 || parsed.sleepMinutes === 2 || parsed.sleepMinutes === 5
        ? parsed.sleepMinutes
        : 2;
    return { brightnessPct: b, sensitivityPct: s, sleepMinutes: m };
  } catch {
    return { brightnessPct: 100, sensitivityPct: 80, sleepMinutes: 2 };
  }
}

type HardwareScreenStep =
  | 'home'
  | 'products'
  | 'payment_choice'
  | 'scan_pay'
  | 'success'
  | IoTSettingsSubView;

interface IoTHardwareScreenModalProps {
  machine: Machine | null;
  machines: Machine[];
  services: ServiceOption[];
  ownerQrisConfig?: OwnerQrisConfig;
  toruConfig?: ToruConfig;
  cloudDevices?: CloudIoTDeviceStatus[];
  initialView?: 'home' | IoTSettingsSubView;
  lastIoTPaymentEvent?: IoTPaymentEvent;
  onCompleteIoTPayment?: (payload: {
    sessionId: string;
    machineId: string;
    product: ServiceOption;
    paymentChoice: 'member' | 'qris';
  }) => boolean;
  onSyncConnectedWifi?: (ssid: string, password?: string) => void;
  onSwitchMachine?: (machineId: string) => void;
  onClose: () => void;
  onSelectSelfServiceProduct?: (machine: Machine, product: ServiceOption) => void;
  onOpenCameraScanner?: () => void;
}

function createUniqueSessionId(): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `IOT-${ts}-${rnd}`;
}

function ApplianceDrumVisual({
  variant,
  active,
}: {
  variant: 'dryer' | 'washer';
  active: boolean;
}) {
  const accent = variant === 'dryer' ? '#f9a8d4' : '#7dd3fc';
  const secondary =
    variant === 'dryer' ? 'rgba(249,168,212,0.32)' : 'rgba(125,211,252,0.32)';
  return (
    <svg
      viewBox="0 0 72 72"
      className="h-11 w-11 shrink-0"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="36" cy="36" r="32" stroke={secondary} strokeWidth="1.2" />
      <circle
        cx="36"
        cy="36"
        r="25"
        stroke={accent}
        strokeWidth="1.4"
        strokeOpacity={active ? '0.95' : '0.5'}
      />
      <circle
        cx="36"
        cy="36"
        r="17"
        stroke={secondary}
        strokeWidth="1"
        strokeDasharray="2.5 3.5"
      />
      {variant === 'dryer' ? (
        <>
          <path
            d="M27 42c3-6 6-6 9-12s6-6 9-12"
            stroke={accent}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M33 46c2.5-4.5 5.5-4.5 7.5-9"
            stroke={accent}
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeOpacity="0.65"
          />
        </>
      ) : (
        <>
          <path
            d="M20 38c4-3.5 8.5-3.5 12.5 0s8.5 3.5 12.5 0 4.5-2 6-1.2"
            stroke={accent}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M22 44c3.5-2.5 7.5-2.5 11 0s7.5 2.5 11 0"
            stroke={accent}
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeOpacity="0.6"
          />
        </>
      )}
    </svg>
  );
}

function QrCornerBrackets({ tone }: { tone: 'sky' | 'pink' }) {
  const color = tone === 'sky' ? 'border-sky-500' : 'border-pink-500';
  return (
    <>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-2 left-2 h-4 w-4 rounded-tl-md border-t-2 border-l-2 ${color}`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-2 right-2 h-4 w-4 rounded-tr-md border-t-2 border-r-2 ${color}`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-2 left-2 h-4 w-4 rounded-bl-md border-b-2 border-l-2 ${color}`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-2 right-2 h-4 w-4 rounded-br-md border-b-2 border-r-2 ${color}`}
      />
    </>
  );
}

export function IoTHardwareScreenModal({
  machine,
  machines,
  services,
  ownerQrisConfig = DEFAULT_OWNER_QRIS,
  toruConfig,
  cloudDevices = [],
  initialView = 'home',
  lastIoTPaymentEvent,
  onCompleteIoTPayment: _onCompleteIoTPayment,
  onSyncConnectedWifi,
  onSwitchMachine,
  onClose,
}: IoTHardwareScreenModalProps) {
  const [viewStep, setViewStep] = useState<HardwareScreenStep>(initialView);
  const [screenPrefs] = useState(() => loadIotScreenPrefs());
  const [brightnessPct, setBrightnessPct] = useState<number>(screenPrefs.brightnessPct);
  const [sensitivityPct, setSensitivityPct] = useState<number>(screenPrefs.sensitivityPct);
  const [sleepMinutes, setSleepMinutes] = useState<number>(screenPrefs.sleepMinutes);
  const lastTouchAtRef = useRef<number>(0);
  const [selectedType, setSelectedType] = useState<MachineType>('dryer');
  const [selectedProduct, setSelectedProduct] = useState<ServiceOption | null>(null);
  const [paymentChoice, setPaymentChoice] = useState<'member' | 'qris'>('member');
  const [sessionId, setSessionId] = useState<string>(() => createUniqueSessionId());
  const [paidSummary, setPaidSummary] = useState<{
    productName: string;
    amount: number;
    methodLabel: string;
    machineId: string;
  } | null>(null);
  const [wifiEnabled, setWifiEnabled] = useState(true);
  const [hwInternetOnline, setHwInternetOnline] = useState<boolean>(
    () => (typeof navigator !== 'undefined' ? navigator.onLine : true)
  );
  const [hwChecking, setHwChecking] = useState(false);
  const [hwSecondsLeft, setHwSecondsLeft] = useState<number>(IOT_NETWORK_CHECK_INTERVAL_SEC);
  const [hwLastCheckedAt, setHwLastCheckedAt] = useState<string | undefined>(undefined);
  const [hwLatencyMs, setHwLatencyMs] = useState<number | undefined>(undefined);
  const [hwNote, setHwNote] = useState<string>('');
  const checkingRef = useRef(false);

  const isOpen = Boolean(machine);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        IOT_SCREEN_PREFS_KEY,
        JSON.stringify({ brightnessPct, sensitivityPct, sleepMinutes })
      );
    } catch {
      // Abaikan error penyimpanan
    }
  }, [brightnessPct, sensitivityPct, sleepMinutes]);

  useEffect(() => {
    if (isOpen && machine) {
      setViewStep(initialView);
      setSelectedType(machine.type);
      setSelectedProduct(null);
      setPaidSummary(null);
    }
  }, [isOpen, machine?.id, initialView]);

  const dryers = machines.filter((m) => m.type === 'dryer');
  const washers = machines.filter((m) => m.type === 'washer');
  const stackCount = Math.max(dryers.length, washers.length);

  const stackIndex = machine
    ? machine.type === 'dryer'
      ? Math.max(0, dryers.findIndex((d) => d.id === machine.id))
      : Math.max(0, washers.findIndex((w) => w.id === machine.id))
    : 0;

  const findSharedPartner = (base: Machine | null, targetType: MachineType): Machine | undefined => {
    if (!base) return undefined;
    const baseDev = (base.toruDeviceId || '').trim().toLowerCase();
    const baseMac = (base.macAddress || '').trim().toLowerCase();
    if (!baseDev && !baseMac) return undefined;
    return machines.find(
      (m) =>
        m.id !== base.id &&
        m.type === targetType &&
        ((baseDev && (m.toruDeviceId || '').trim().toLowerCase() === baseDev) ||
          (baseMac && (m.macAddress || '').trim().toLowerCase() === baseMac))
    );
  };

  const stackDryer =
    machine?.type === 'dryer'
      ? machine
      : findSharedPartner(machine, 'dryer') || dryers[stackIndex] || dryers[0] || machine;
  const stackWasher =
    machine?.type === 'washer'
      ? machine
      : findSharedPartner(machine, 'washer') || washers[stackIndex] || washers[0] || machine;
  const activeMachine = selectedType === 'dryer' ? stackDryer : stackWasher;

  useEffect(() => {
    if (
      viewStep === 'scan_pay' &&
      lastIoTPaymentEvent &&
      lastIoTPaymentEvent.sessionId === sessionId
    ) {
      setPaidSummary({
        productName: lastIoTPaymentEvent.productName,
        amount: lastIoTPaymentEvent.amount,
        methodLabel: lastIoTPaymentEvent.paymentMethod === 'QRIS' ? 'QRIS' : 'MEMBER',
        machineId: lastIoTPaymentEvent.machineId,
      });
      setViewStep('success');
    }
  }, [viewStep, lastIoTPaymentEvent, sessionId]);

  useEffect(() => {
    if (viewStep !== 'success') return;
    const timer = window.setTimeout(() => {
      setViewStep('home');
      setSelectedProduct(null);
      setPaidSummary(null);
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [viewStep]);

  const runNetworkCheckAndHeartbeat = async (overrideWifiEnabled?: boolean) => {
    if (!activeMachine || checkingRef.current) return;
    checkingRef.current = true;
    setHwChecking(true);
    const wifiOn = overrideWifiEnabled ?? wifiEnabled;
    try {
      const res = await sendIoTDeviceHeartbeat(activeMachine, toruConfig, {
        internetConnected: wifiOn,
        timeoutMs: 8000,
        outletId: toruConfig?.outletId || 'out-1',
      });
      setHwInternetOnline(res.online);
      setHwLastCheckedAt(res.checkedAt);
      setHwLatencyMs(res.latencyMs);
      setHwNote(res.note);
      setHwSecondsLeft(IOT_NETWORK_CHECK_INTERVAL_SEC);
    } finally {
      checkingRef.current = false;
      setHwChecking(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !activeMachine?.id) return;
    void runNetworkCheckAndHeartbeat();
    const tick = window.setInterval(() => {
      setHwSecondsLeft((prev) => {
        if (prev <= 1) {
          void runNetworkCheckAndHeartbeat();
          return IOT_NETWORK_CHECK_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);
    const onBrowserOnline = () => {
      void runNetworkCheckAndHeartbeat();
    };
    const onBrowserOffline = () => {
      setHwInternetOnline(false);
      setHwNote('Tidak ada koneksi internet pada perangkat.');
      setHwSecondsLeft(IOT_NETWORK_CHECK_INTERVAL_SEC);
    };
    window.addEventListener('online', onBrowserOnline);
    window.addEventListener('offline', onBrowserOffline);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener('online', onBrowserOnline);
      window.removeEventListener('offline', onBrowserOffline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeMachine?.id, activeMachine?.toruDeviceId, activeMachine?.macAddress, wifiEnabled]);

  useEffect(() => {
    if (!machine) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [machine, onClose]);

  if (!machine || !stackDryer || !stackWasher || !activeMachine) return null;

  const matchedCloudDev = cloudDevices.find((d) => {
    if (d.machineId && d.machineId.trim().toLowerCase() === activeMachine.id.trim().toLowerCase()) {
      return true;
    }
    const dev = d.deviceId.trim().toLowerCase();
    const regId = (activeMachine.toruDeviceId || '').trim().toLowerCase();
    const regMac = (activeMachine.macAddress || '').trim().toLowerCase();
    return (
      (regMac && dev === regMac) ||
      (regId && dev === regId) ||
      dev === activeMachine.id.toLowerCase()
    );
  });
  const effectiveOnline = wifiEnabled && (hwLastCheckedAt ? hwInternetOnline : Boolean(matchedCloudDev?.online ?? activeMachine.iotOnline));

  const getStatusLabel = (m: Machine) => {
    if (m.status === 'tersedia') return 'Tersedia';
    if (m.status === 'siap_start') return `Siap mulai · ${m.armedSecondsLeft ?? 60} dtk`;
    if (m.status === 'berjalan') return `Berjalan · ${formatCountdown(m.remainingSeconds)}`;
    if (m.status === 'selesai') return 'Selesai';
    return 'Perawatan';
  };

  const getStatusTone = (m: Machine) => {
    if (m.status === 'tersedia') return 'text-emerald-200';
    if (m.status === 'siap_start') return 'text-sky-200';
    if (m.status === 'berjalan') return 'text-pink-200';
    if (m.status === 'perawatan') return 'text-rose-200';
    return 'text-white/80';
  };

  const iotProducts = services.filter(
    (s) =>
      s.category === 'self_service' &&
      s.showOnIoTScreen !== false &&
      Array.isArray(s.allowedMachineIds) &&
      s.allowedMachineIds.includes(activeMachine.id)
  );

  const isAvailable = activeMachine.status === 'tersedia';
  const isRunning = activeMachine.status === 'berjalan';
  const isArmed = activeMachine.status === 'siap_start';
  const isMaintenance = activeMachine.status === 'perawatan';

  const touchCooldownMs = Math.round(((100 - sensitivityPct) / 50) * 280);
  const canAcceptTouch = () => {
    const now = Date.now();
    if (now - lastTouchAtRef.current < touchCooldownMs) return false;
    lastTouchAtRef.current = now;
    return true;
  };

  const handleEnterType = (type: MachineType) => {
    if (!canAcceptTouch()) return;
    setSelectedType(type);
    setSelectedProduct(null);
    setViewStep('products');
  };

  const handlePickProduct = (prod: ServiceOption) => {
    if (!isAvailable || !canAcceptTouch()) return;
    setSelectedProduct(prod);
    setViewStep('payment_choice');
  };

  const handleChoosePayment = (choice: 'member' | 'qris') => {
    if (!canAcceptTouch()) return;
    setPaymentChoice(choice);
    setSessionId(createUniqueSessionId());
    setViewStep('scan_pay');
  };

  const dynamicMemberQrValue = selectedProduct
    ? `KILOSYNC:IOT-PAY:${sessionId}:${activeMachine.id}:${selectedProduct.id}:${selectedProduct.memberRate}`
    : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#14071f]/55 p-3 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="iot-screen-title"
      onClick={onClose}
    >
      {/* Compact Ultra-Transparent Liquid Glass Display using uploaded background */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ backgroundImage: `url(${NONA_IOT_BG_URL})` }}
        className="relative flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/30 bg-cover bg-center text-white shadow-[0_32px_90px_-16px_rgba(0,0,0,0.65)]"
      >
        <div
          style={{ filter: `brightness(${brightnessPct / 100})` }}
          className="flex max-h-[90vh] flex-col bg-black/10 transition-[filter] duration-200"
        >
          {/* Ultra-Transparent Header */}
          <header className="flex items-center justify-between gap-3 border-b border-white/15 bg-white/[0.06] px-4 py-3 sm:px-5 backdrop-blur-md">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11px] text-white/80 truncate">
                <span className="font-semibold text-white">Nona Device IoT</span>
                <span aria-hidden="true" className="text-white/40">·</span>
                <span className="font-mono tabular-nums">Stack {stackIndex + 1}</span>
                <span aria-hidden="true" className="text-white/40">·</span>
                <span className="font-mono truncate">
                  {activeMachine.toruDeviceId || activeMachine.qrCode}
                </span>
              </div>
              <h3
                id="iot-screen-title"
                className="font-display text-xl font-semibold tracking-tight text-white leading-tight truncate drop-shadow-sm"
              >
                {viewStep === 'home'
                  ? 'Pilih Unit Mesin'
                  : viewStep === 'products'
                  ? `${activeMachine.type === 'dryer' ? 'Dryer' : 'Washer'} · ${activeMachine.name}`
                  : viewStep === 'payment_choice'
                  ? 'Metode Pembayaran'
                  : viewStep === 'scan_pay'
                  ? 'Pindai Untuk Memulai'
                  : viewStep === 'menu'
                  ? 'Pengaturan Perangkat'
                  : viewStep === 'network'
                  ? 'Jaringan Wi-Fi'
                  : viewStep === 'display'
                  ? 'Pengaturan Layar'
                  : 'Pembayaran Diterima'}
              </h3>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold backdrop-blur-md ${
                  effectiveOnline
                    ? 'border-emerald-300/45 bg-emerald-500/20 text-emerald-100'
                    : 'border-rose-300/45 bg-rose-500/20 text-rose-100'
                }`}
              >
                {effectiveOnline ? (
                  <Wifi className="h-3 w-3 shrink-0 text-emerald-300" />
                ) : (
                  <WifiOff className="h-3 w-3 shrink-0 text-rose-300" />
                )}
                {effectiveOnline ? 'Online' : 'Offline'}
              </span>
              <button
                type="button"
                onClick={() =>
                  setViewStep((prev) =>
                    prev === 'menu' || prev === 'network' || prev === 'display' ? 'home' : 'menu'
                  )
                }
                aria-label="Menu pengaturan perangkat & Wi-Fi"
                title="Menu Pengaturan & Network Wi-Fi"
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors backdrop-blur-md cursor-pointer ${
                  viewStep === 'menu' || viewStep === 'network' || viewStep === 'display'
                    ? 'border-sky-300/70 bg-sky-500/30 text-white'
                    : 'border-white/25 bg-white/[0.08] text-white hover:bg-white/[0.2]'
                }`}
              >
                <Settings className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup layar Nona Device IoT"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/25 bg-white/[0.08] text-white transition-colors hover:bg-white/[0.2] backdrop-blur-md cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>

          {/* Compact Transparent Stack Switcher */}
          {viewStep === 'home' && stackCount > 1 && onSwitchMachine && (
            <div className="flex items-center gap-2 overflow-x-auto border-b border-white/10 bg-white/[0.03] px-4 py-2 sm:px-5 backdrop-blur-sm">
              <span className="shrink-0 text-[11px] font-medium text-white/75">Unit</span>
              <div className="flex items-center gap-1 rounded-lg border border-white/20 bg-white/[0.05] p-0.5 backdrop-blur-md">
                {Array.from({ length: stackCount }).map((_, idx) => {
                  const targetId = washers[idx]?.id || dryers[idx]?.id;
                  const isSelected = idx === stackIndex;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => targetId && onSwitchMachine(targetId)}
                      className={`rounded-md px-2.5 py-1 font-mono text-[11px] tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isSelected
                          ? 'bg-white/25 font-semibold text-white border border-white/40'
                          : 'text-white/75 hover:bg-white/[0.12] hover:text-white'
                      }`}
                    >
                      Stack {idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Contextual Transparent Back Bar */}
          {(viewStep === 'products' || viewStep === 'payment_choice' || viewStep === 'scan_pay') && (
            <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-white/[0.03] px-4 py-2 sm:px-5 backdrop-blur-sm">
              <button
                type="button"
                onClick={() => {
                  if (viewStep === 'products') setViewStep('home');
                  else if (viewStep === 'payment_choice') setViewStep('products');
                  else setViewStep('payment_choice');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/[0.18] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Kembali
              </button>
              <div className="flex items-center gap-1.5 text-[11px] font-medium tabular-nums truncate">
                {isAvailable ? (
                  <Lock className="h-3.5 w-3.5 text-emerald-200 shrink-0" />
                ) : isArmed ? (
                  <Unlock className="h-3.5 w-3.5 text-sky-200 shrink-0" />
                ) : isRunning ? (
                  <Power className="h-3.5 w-3.5 text-pink-200 shrink-0" />
                ) : (
                  <Lock className="h-3.5 w-3.5 text-white/60 shrink-0" />
                )}
                <span
                  className={
                    isAvailable
                      ? 'text-emerald-200'
                      : isArmed
                      ? 'text-sky-200'
                      : isRunning
                      ? 'text-pink-200'
                      : isMaintenance
                      ? 'text-rose-200'
                      : 'text-white/85'
                  }
                >
                  {activeMachine.id} · {getStatusLabel(activeMachine)}
                </span>
              </div>
            </div>
          )}

          {/* Ultra-Transparent Display Surface */}
          <div className="overflow-y-auto p-4 sm:p-5">
            {viewStep === 'home' && (
              <div className="space-y-3.5">
                <p className="text-xs text-white/80 drop-shadow-sm">
                  Pilih unit pada stack ini untuk melihat layanan dan pembayaran.
                </p>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {/* DRYER — Ultra-Transparent Glass */}
                  <button
                    type="button"
                    onClick={() => handleEnterType('dryer')}
                    className="group flex flex-col justify-between rounded-xl border border-white/25 bg-white/[0.07] p-4 text-left backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition-all duration-150 hover:border-pink-200/60 hover:bg-white/[0.14] active:scale-[0.99] cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <ApplianceDrumVisual
                        variant="dryer"
                        active={stackDryer.status === 'tersedia' || stackDryer.status === 'berjalan'}
                      />
                      <span className="font-mono text-[11px] text-white/75 tabular-nums">
                        {stackDryer.id}
                      </span>
                    </div>

                    <div className="mt-3.5">
                      <h4 className="font-display text-2xl font-semibold tracking-tight text-white leading-none">
                        Dryer
                      </h4>
                      <p className="mt-1.5 text-[11px] text-white/80 tabular-nums">
                        <span>{stackDryer.capacityKg} kg</span>
                        <span aria-hidden="true" className="mx-1.5 text-white/40">·</span>
                        <span className={`font-semibold ${getStatusTone(stackDryer)}`}>
                          {getStatusLabel(stackDryer)}
                        </span>
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-white/15 pt-3">
                      <span className="text-xs font-semibold text-pink-200">Pilih Dryer</span>
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/30 bg-white/[0.15] text-white transition-transform duration-150 group-hover:translate-x-0.5 group-hover:bg-white/[0.25]">
                        <ChevronRight className="h-4 w-4" />
                      </span>
                    </div>
                  </button>

                  {/* WASHER — Ultra-Transparent Glass */}
                  <button
                    type="button"
                    onClick={() => handleEnterType('washer')}
                    className="group flex flex-col justify-between rounded-xl border border-white/25 bg-white/[0.07] p-4 text-left backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition-all duration-150 hover:border-sky-200/60 hover:bg-white/[0.14] active:scale-[0.99] cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <ApplianceDrumVisual
                        variant="washer"
                        active={stackWasher.status === 'tersedia' || stackWasher.status === 'berjalan'}
                      />
                      <span className="font-mono text-[11px] text-white/75 tabular-nums">
                        {stackWasher.id}
                      </span>
                    </div>

                    <div className="mt-3.5">
                      <h4 className="font-display text-2xl font-semibold tracking-tight text-white leading-none">
                        Washer
                      </h4>
                      <p className="mt-1.5 text-[11px] text-white/80 tabular-nums">
                        <span>{stackWasher.capacityKg} kg</span>
                        <span aria-hidden="true" className="mx-1.5 text-white/40">·</span>
                        <span className={`font-semibold ${getStatusTone(stackWasher)}`}>
                          {getStatusLabel(stackWasher)}
                        </span>
                      </p>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-white/15 pt-3">
                      <span className="text-xs font-semibold text-sky-200">Pilih Washer</span>
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/30 bg-white/[0.15] text-white transition-transform duration-150 group-hover:translate-x-0.5 group-hover:bg-white/[0.25]">
                        <ChevronRight className="h-4 w-4" />
                      </span>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {viewStep === 'products' && (
              <div className="space-y-3">
                {!isAvailable && (
                  <div className="rounded-lg border border-pink-200/35 bg-white/[0.08] px-3.5 py-2 text-xs text-pink-100 backdrop-blur-md">
                    Mesin sedang {getStatusLabel(activeMachine).toLowerCase()}. Pilihan program aktif kembali setelah selesai.
                  </div>
                )}

                {iotProducts.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/30 bg-white/[0.05] px-4 py-8 text-center backdrop-blur-md">
                    <p className="text-xs font-medium text-white/85">
                      Belum ada layanan Self Service aktif untuk unit ini.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {iotProducts.map((prod) => (
                      <button
                        key={prod.id}
                        type="button"
                        disabled={!isAvailable}
                        onClick={() => handlePickProduct(prod)}
                        className={`flex flex-col justify-between rounded-xl border p-3.5 text-left backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-all duration-150 ${
                          isAvailable
                            ? 'border-white/25 bg-white/[0.07] hover:border-white/55 hover:bg-white/[0.15] cursor-pointer'
                            : 'border-white/15 bg-white/[0.04] opacity-55 cursor-not-allowed'
                        }`}
                      >
                        <div>
                          <p className="font-display text-lg font-semibold text-white leading-tight">
                            {prod.name}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-white/75 tabular-nums">
                            {prod.durationMinutes} menit
                          </p>
                        </div>

                        <div className="mt-3 flex items-baseline justify-between border-t border-white/15 pt-2.5">
                          <div>
                            <p className="text-[10px] text-white/70">Member</p>
                            <p className="font-mono text-sm font-semibold text-sky-200 tabular-nums">
                              {formatRupiah(prod.memberRate)}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-[10px] text-white/70">QRIS</p>
                            <p className="font-mono text-sm font-semibold text-white tabular-nums">
                              {formatRupiah(prod.regularRate)}
                            </p>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {viewStep === 'payment_choice' && selectedProduct && (
              <div className="space-y-4">
                <div className="flex items-baseline justify-between gap-2 border-b border-white/15 pb-3">
                  <div>
                    <p className="text-[11px] text-white/75">
                      {activeMachine.type === 'dryer' ? 'Dryer' : 'Washer'} · {activeMachine.id}
                    </p>
                    <h4 className="font-display text-xl font-semibold text-white">
                      {selectedProduct.name}
                    </h4>
                  </div>
                  <span className="font-mono text-xs font-medium text-sky-200 tabular-nums">
                    {selectedProduct.durationMinutes} menit
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => handleChoosePayment('member')}
                    className="group flex flex-col justify-between rounded-xl border border-white/25 bg-white/[0.08] p-4 text-left backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] transition-all hover:border-sky-200/60 hover:bg-white/[0.16] cursor-pointer"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-sky-200/35 bg-white/[0.1] text-sky-200">
                        <Wallet className="h-4 w-4" />
                      </span>
                      <ChevronRight className="h-4 w-4 text-white/70 group-hover:text-sky-200" />
                    </div>
                    <div className="mt-4">
                      <p className="font-display text-xl font-semibold text-white">
                        Saldo Member
                      </p>
                      <p className="mt-0.5 text-[11px] text-white/75">
                        Scan QR lewat aplikasi pelanggan.
                      </p>
                      <p className="mt-3 font-mono text-base font-bold text-sky-200 tabular-nums">
                        {formatRupiah(selectedProduct.memberRate)}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleChoosePayment('qris')}
                    className="group flex flex-col justify-between rounded-xl border border-white/25 bg-white/[0.08] p-4 text-left backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] transition-all hover:border-pink-200/60 hover:bg-white/[0.16] cursor-pointer"
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-pink-200/35 bg-white/[0.1] text-pink-200">
                        <CreditCard className="h-4 w-4" />
                      </span>
                      <ChevronRight className="h-4 w-4 text-white/70 group-hover:text-pink-200" />
                    </div>
                    <div className="mt-4">
                      <p className="font-display text-xl font-semibold text-white">
                        QRIS Outlet
                      </p>
                      <p className="mt-0.5 text-[11px] text-white/75 truncate">
                        {ownerQrisConfig.merchantName}
                      </p>
                      <p className="mt-3 font-mono text-base font-bold text-pink-200 tabular-nums">
                        {formatRupiah(selectedProduct.regularRate)}
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {viewStep === 'scan_pay' && selectedProduct && (
              <div className="flex flex-col items-center space-y-3 py-1">
                {paymentChoice === 'member' ? (
                  <>
                    <div className="text-center">
                      <p className="text-[11px] font-semibold text-sky-200">Saldo Member</p>
                      <h4 className="font-display text-xl font-semibold text-white">
                        {selectedProduct.name} ·{' '}
                        <span className="font-mono text-lg text-sky-200 tabular-nums">
                          {formatRupiah(selectedProduct.memberRate)}
                        </span>
                      </h4>
                    </div>

                    <div className="relative rounded-xl border border-white/80 bg-white p-4 shadow-xl">
                      <QrCornerBrackets tone="sky" />
                      <QrMatrix
                        value={dynamicMemberQrValue}
                        size={164}
                        variant="scanner"
                        headerText="MEMBER NONA IOT"
                      />
                    </div>

                    <p className="text-center font-mono text-[11px] text-white/80 tabular-nums">
                      Menunggu pemindaian · {sessionId}
                    </p>
                  </>
                ) : (
                  <>
                    <div className="text-center">
                      <p className="text-[11px] font-semibold text-pink-200">
                        QRIS Outlet · {ownerQrisConfig.merchantName}
                      </p>
                      <h4 className="font-display text-xl font-semibold text-white">
                        {selectedProduct.name} ·{' '}
                        <span className="font-mono text-lg text-pink-200 tabular-nums">
                          {formatRupiah(selectedProduct.regularRate)}
                        </span>
                      </h4>
                    </div>

                    <div className="relative rounded-xl border border-white/80 bg-white p-4 shadow-xl">
                      <QrCornerBrackets tone="pink" />
                      {ownerQrisConfig.qrisImageUrl ? (
                        <>
                          <p className="mb-1.5 text-center text-[11px] font-semibold text-slate-800">
                            {ownerQrisConfig.merchantName}
                          </p>
                          <img
                            src={ownerQrisConfig.qrisImageUrl}
                            alt={`QRIS ${ownerQrisConfig.merchantName}`}
                            referrerPolicy="no-referrer"
                            className="h-44 w-44 rounded-md object-contain"
                          />
                          <p className="mt-1.5 text-center font-mono text-sm font-bold text-slate-900 tabular-nums">
                            {formatRupiah(selectedProduct.regularRate)}
                          </p>
                        </>
                      ) : (
                        (() => {
                          const qrisInfo = inspectEmvQris(ownerQrisConfig.qrisPayload);
                          const displayMerchant =
                            ownerQrisConfig.merchantName ||
                            qrisInfo.merchantName ||
                            'Outlet Laundry';
                          return (
                            <div className="flex flex-col items-center text-center">
                              <div className="mb-1.5 flex items-center justify-center gap-1.5">
                                <span className="rounded bg-slate-900 px-2 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
                                  QRIS STATIS
                                </span>
                                {qrisInfo.isEmvQris && (
                                  <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                                    EMVCo
                                  </span>
                                )}
                              </div>
                              <p className="max-w-[196px] truncate text-xs font-bold text-slate-900 uppercase">
                                {displayMerchant}
                              </p>
                              {qrisInfo.nmid && (
                                <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                                  NMID: {qrisInfo.nmid}
                                </p>
                              )}
                              <div className="mt-2">
                                <QrMatrix
                                  value={ownerQrisConfig.qrisPayload}
                                  size={160}
                                  variant="default"
                                />
                              </div>
                              <p className="mt-2 font-mono text-sm font-bold text-slate-900 tabular-nums">
                                {formatRupiah(selectedProduct.regularRate)}
                              </p>
                            </div>
                          );
                        })()
                      )}
                    </div>

                    <p className="text-center font-mono text-[11px] text-white/80 tabular-nums">
                      Menunggu pembayaran · {sessionId}
                    </p>
                  </>
                )}
              </div>
            )}

            {viewStep === 'success' && (
              <PaymentSuccessAnimation
                theme="dark"
                title="Pembayaran Berhasil"
                amount={paidSummary?.amount}
                subtitle={paidSummary?.productName}
                methodLabel={paidSummary?.methodLabel}
                detailText={`Nona Device IoT memicu ${
                  activeMachine.type === 'washer' ? 'Relay Washer' : 'Relay Dryer'
                } pada ${paidSummary?.machineId || activeMachine.id} (ID: ${
                  activeMachine.toruDeviceId || activeMachine.qrCode
                }) setelah konfirmasi perangkat diterima.`}
                onDoneNow={() => {
                  setViewStep('home');
                  setSelectedProduct(null);
                  setPaidSummary(null);
                }}
              />
            )}

            {(viewStep === 'menu' || viewStep === 'network' || viewStep === 'display') && (
              <IoTHardwareSettingsViews
                subView={viewStep}
                machine={activeMachine}
                toruConfig={toruConfig}
                brightnessPct={brightnessPct}
                sensitivityPct={sensitivityPct}
                sleepMinutes={sleepMinutes}
                internetStatus={{
                  online: effectiveOnline,
                  checking: hwChecking,
                  secondsLeft: hwSecondsLeft,
                  lastCheckedAt: hwLastCheckedAt || matchedCloudDev?.lastHeartbeatAt || matchedCloudDev?.lastSeenAt,
                  latencyMs: hwLatencyMs,
                  note: hwNote,
                }}
                onCheckNetworkNow={() => void runNetworkCheckAndHeartbeat()}
                onWifiEnabledChange={(enabled) => {
                  setWifiEnabled(enabled);
                  if (!enabled) {
                    setHwInternetOnline(false);
                    void runNetworkCheckAndHeartbeat(false);
                  } else {
                    void runNetworkCheckAndHeartbeat(true);
                  }
                }}
                onChangeBrightness={setBrightnessPct}
                onChangeSensitivity={(pct) =>
                  setSensitivityPct(Math.min(100, Math.max(50, pct)))
                }
                onChangeSleepMinutes={setSleepMinutes}
                onNavigateSubView={(next) => setViewStep(next)}
                onRestartScreen={() => {
                  setViewStep('home');
                  setSelectedProduct(null);
                  setPaidSummary(null);
                }}
                onSyncConnectedWifi={onSyncConnectedWifi}
              />
            )}
          </div>

          {/* Ultra-Transparent Footer */}
          <footer className="flex items-center justify-between gap-2 border-t border-white/15 bg-white/[0.05] px-4 py-2.5 sm:px-5 backdrop-blur-md">
            <p className="text-[11px] text-white/75 truncate">
              Nona Device IoT · Stack {stackIndex + 1}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/25 bg-white/[0.1] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/[0.2] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Tutup
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}
