import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Cloud,
  Coins,
  CreditCard,
  Download,
  ImagePlus,
  Lock,
  Pencil,
  Play,
  Plus,
  Power,
  QrCode,
  RotateCcw,
  Search,
  Server,
  Settings2,
  Store,
  Thermometer,
  Trash2,
  Unlock,
  Upload,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
import {
  ALL_WORKFLOW_STAGES,
  DEFAULT_OUTLETS,
  DEFAULT_OWNER_QRIS,
  SERVICE_CATEGORY_LABELS,
} from '../data/seedData';
import type {
  ActivationMode,
  AppState,
  AuditStatus,
  IoTLog,
  Machine,
  MachineType,
  MemberProduct,
  MemberProductType,
  OrderStatus,
  OwnerProfile,
  OwnerQrisConfig,
  ServiceCategory,
  ServiceOption,
  ServiceUnit,
} from '../types/laundry';
import {
  exportCsv,
  formatCountdown,
  formatDateTime,
  formatProcessingDuration,
  formatRupiah,
  getDryerThermostatTemp,
  getLast4Digits,
  getMembershipLabel,
  normalizePhoneDigits,
  readAndResizeImageFile,
} from '../utils/format';
import { buildLanCommandUrl } from '../utils/lanHardware';
import {
  convertToStaticQris,
  decodeQrFromImageFile,
  decodeQrFromImageSrc,
  inspectEmvQris,
} from '../utils/qris';
import { IoTControlModal, type IoTControlModalMode } from './IoTControlModal';
import { OwnerCoinSection } from './OwnerCoinSection';
import { OwnerDataSection } from './OwnerDataSection';
import { StaticQrisCard } from './QrMatrix';
import { TransactionDetailModal } from './TransactionDetailModal';

export type OwnerTab =
  | 'dashboard'
  | 'owner'
  | 'audit'
  | 'armada'
  | 'pelanggan'
  | 'member'
  | 'produk'
  | 'laporan'
  | 'coin';

interface OwnerViewProps {
  state: AppState;
  activeTab: OwnerTab;
  onResolveAudit: (logId: string, resolution: 'dikonfirmasi' | 'buat_nota', note?: string) => void;
  onSimulateManualStart: () => void;
  onToggleMachineStatus: (machineId: string, action: 'reset' | 'maintenance') => void;
  onUpdateMachineName?: (machineId: string, rawNumber: string) => { ok: boolean; error?: string };
  onRemoteStart: (payload: {
    machineId: string;
    programName: string;
    durationMinutes: number;
    activationMode: ActivationMode;
    expectedAmount: number;
    reason: string;
    actor: 'Owner';
  }) => void;
  onRemoteStop: (payload: {
    machineId: string;
    reason: string;
    actor: 'Owner';
    resetToIdle: boolean;
  }) => void;
  onPressPhysicalStart: (machineId: string) => void;
  onSaveService: (service: ServiceOption, isNew: boolean) => void;
  onDeleteService: (serviceId: string) => void;
  onSaveMemberProduct: (product: MemberProduct, isNew: boolean) => void;
  onDeleteMemberProduct: (productId: string) => void;
  onAdvanceOrderStatus: (orderId: string, nextStatus: OrderStatus) => void;
  onSaveOwnerQris?: (config: OwnerQrisConfig) => void;
  onSimulateCoin?: (payload: {
    machineId: string;
    pulses: number;
    pulseMs?: number;
    gapMs?: number;
    reason?: string;
  }) => void;
  onRequestBuyCoin?: (payload: {
    outletId: string;
    coinAmount: number;
    paymentNote?: string;
  }) => { ok: boolean; error?: string };
  onTransferCoinToStaff?: (payload: {
    outletId: string;
    amount: number;
  }) => { ok: boolean; error?: string };
  onReturnCoinFromStaff?: (outletId: string, amount: number) => { ok: boolean; error?: string };
  onUpdateOutletPhoto?: (outletId: string, photoUrl?: string) => void;
  currentOwnerId?: string;
  onSaveOwnerProfile?: (
    payload: Omit<OwnerProfile, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
    isNew: boolean
  ) => void;
  onAssignOutletOwner?: (outletId: string, ownerId: string) => void;
}

export function OwnerView({
  state,
  activeTab,
  onResolveAudit,
  onSimulateManualStart,
  onToggleMachineStatus,
  onUpdateMachineName,
  onRemoteStart,
  onRemoteStop,
  onPressPhysicalStart,
  onSaveService,
  onDeleteService,
  onSaveMemberProduct,
  onDeleteMemberProduct,
  onAdvanceOrderStatus,
  onSaveOwnerQris,
  onSimulateCoin,
  onRequestBuyCoin,
  onTransferCoinToStaff,
  onReturnCoinFromStaff,
  onUpdateOutletPhoto,
  currentOwnerId,
  onSaveOwnerProfile,
  onAssignOutletOwner,
}: OwnerViewProps) {
  const [auditFilter, setAuditFilter] = useState<'semua' | AuditStatus>('semua');
  const [editingPhotoOutletId, setEditingPhotoOutletId] = useState<string | null>(null);
  const [outletPhotoDraft, setOutletPhotoDraft] = useState('');
  const [outletPhotoError, setOutletPhotoError] = useState('');
  const [outletPhotoLoading, setOutletPhotoLoading] = useState(false);
  const [editingMachineNameId, setEditingMachineNameId] = useState<string | null>(null);
  const [machineNumberDraft, setMachineNumberDraft] = useState('');
  const [machineNumberError, setMachineNumberError] = useState('');
  const [auditQuery, setAuditQuery] = useState('');
  const [customerQuery, setCustomerQuery] = useState('');
  const [selectedLog, setSelectedLog] = useState<IoTLog | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [memberQuery, setMemberQuery] = useState('');
  const [memberFilter, setMemberFilter] = useState<'semua' | 'saldo' | 'kiloan'>('semua');
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [svcName, setSvcName] = useState('');
  const [svcCategory, setSvcCategory] = useState<ServiceCategory>('drop_off_kiloan');
  const [svcUnit, setSvcUnit] = useState<ServiceUnit>('kg');
  const [svcRegularRate, setSvcRegularRate] = useState('8000');
  const [svcMemberRate, setSvcMemberRate] = useState('7000');
  const [svcDuration, setSvcDuration] = useState('40');
  const [svcProcValue, setSvcProcValue] = useState('2');
  const [svcProcUnit, setSvcProcUnit] = useState<'jam' | 'hari'>('hari');
  const [svcMachineType, setSvcMachineType] = useState<MachineType>('washer');
  const [svcAllowedMachineIds, setSvcAllowedMachineIds] = useState<string[]>([]);
  const [svcShowOnIoT, setSvcShowOnIoT] = useState(false);
  const [qrisModalOpen, setQrisModalOpen] = useState(false);
  const [qrisMerchantName, setQrisMerchantName] = useState(
    () => (state.ownerQrisConfig || DEFAULT_OWNER_QRIS).merchantName
  );
  const [qrisPayloadInput, setQrisPayloadInput] = useState(
    () => (state.ownerQrisConfig || DEFAULT_OWNER_QRIS).qrisPayload
  );
  const [qrisImageInput, setQrisImageInput] = useState(
    () => state.ownerQrisConfig?.qrisImageUrl || ''
  );
  const [qrisInlineSaved, setQrisInlineSaved] = useState(false);
  const [qrisDecoding, setQrisDecoding] = useState(false);
  const [qrisConvertNotice, setQrisConvertNotice] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!state.ownerQrisConfig) return;
    setQrisMerchantName(state.ownerQrisConfig.merchantName);
    setQrisPayloadInput(state.ownerQrisConfig.qrisPayload);
    setQrisImageInput(state.ownerQrisConfig.qrisImageUrl || '');
  }, [
    state.ownerQrisConfig?.merchantName,
    state.ownerQrisConfig?.qrisPayload,
    state.ownerQrisConfig?.qrisImageUrl,
  ]);
  const [memberProdModalOpen, setMemberProdModalOpen] = useState(false);
  const [editingMemberProdId, setEditingMemberProdId] = useState<string | null>(null);
  const [memberProdName, setMemberProdName] = useState('');
  const [memberProdType, setMemberProdType] = useState<MemberProductType>('member_saldo');
  const [memberProdPrice, setMemberProdPrice] = useState('50000');
  const [memberProdBonus, setMemberProdBonus] = useState('5000');
  const [memberProdQuotaKg, setMemberProdQuotaKg] = useState('25');
  const [machinePickerOpen, setMachinePickerOpen] = useState(false);
  const [machinePickerType, setMachinePickerType] = useState<MachineType>('washer');
  const [machinePickerSelection, setMachinePickerSelection] = useState<string[]>([]);
  const [svcStages, setSvcStages] = useState<OrderStatus[]>([
    'Menunggu Diproses',
    'Dicuci',
    'Dikeringkan',
    'Menunggu Diambil / Diantar',
    'Selesai',
  ]);
  const [controlTarget, setControlTarget] = useState<{
    machineId: string;
    mode: IoTControlModalMode;
  } | null>(null);

  const [coinModalMachineId, setCoinModalMachineId] = useState<string | null>(null);
  const [coinPulsesInput, setCoinPulsesInput] = useState<number>(1);
  const [coinPulseState, setCoinPulseState] = useState<{
    machineId: string;
    activeIndex: number;
    total: number;
    high: boolean;
  } | null>(null);

  const openCoinModal = (m: Machine) => {
    setCoinModalMachineId(m.id);
    setCoinPulsesInput(m.coinDefaultPulses || 1);
  };

  const triggerCoinSimulation = (machine: Machine, pulses: number) => {
    const safePulses = Math.min(20, Math.max(1, Math.round(pulses)));
    const pulseMs = machine.coinPulseMs || 100;
    const gapMs = machine.coinGapMs || 100;
    const visualOnMs = Math.max(120, Math.min(320, pulseMs));
    const visualOffMs = Math.max(100, Math.min(260, gapMs));

    if (onSimulateCoin) {
      onSimulateCoin({
        machineId: machine.id,
        pulses: safePulses,
        pulseMs,
        gapMs,
        reason: `Simulasi Koin (${safePulses} pulsa)`,
      });
    }

    let step = 0;
    const runPulse = () => {
      if (step >= safePulses) {
        setCoinPulseState(null);
        return;
      }
      setCoinPulseState({
        machineId: machine.id,
        activeIndex: step + 1,
        total: safePulses,
        high: true,
      });
      window.setTimeout(() => {
        setCoinPulseState({
          machineId: machine.id,
          activeIndex: step + 1,
          total: safePulses,
          high: false,
        });
        step += 1;
        window.setTimeout(runPulse, visualOffMs);
      }, visualOnMs);
    };
    runPulse();
  };

  const controlMachine = controlTarget
    ? state.machines.find((m) => m.id === controlTarget.machineId) || null
    : null;

  const metrics = useMemo(() => {
    const totalRevenue = state.orders
      .filter((o) => o.paid)
      .reduce((acc, o) => acc + o.total, 0);
    const totalCycles = state.machines.reduce((acc, m) => acc + m.cyclesToday, 0);
    const activeMachines = state.machines.filter((m) => m.status === 'berjalan').length;
    const discrepancies = state.iotLogs.filter((l) => l.auditStatus === 'selisih');
    const varianceAmount = discrepancies.reduce(
      (acc, l) => acc + Math.max(0, l.expectedAmount - l.recordedAmount),
      0
    );
    const matchedCount = state.iotLogs.filter(
      (l) => l.auditStatus === 'cocok' || l.auditStatus === 'dikonfirmasi'
    ).length;
    const syncRate =
      state.iotLogs.length > 0 ? Math.round((matchedCount / state.iotLogs.length) * 100) : 100;
    const totalWalletLiability = state.customers.reduce((acc, c) => acc + c.balance, 0);
    const totalKiloanQuota = state.customers.reduce((acc, c) => acc + (c.kiloanQuotaKg || 0), 0);
    const totalPoints = state.customers.reduce((acc, c) => acc + c.points, 0);

    const byChannel = {
      kasir: state.orders
        .filter((o) => o.paid && o.channel === 'POS Kasir')
        .reduce((a, b) => a + b.total, 0),
      kurir: state.orders
        .filter((o) => o.paid && o.channel === 'Kurir')
        .reduce((a, b) => a + b.total, 0),
      selfService: state.orders
        .filter((o) => o.paid && o.channel === 'Self-Service QR')
        .reduce((a, b) => a + b.total, 0),
    };

    return {
      totalRevenue,
      totalCycles,
      activeMachines,
      discrepancyCount: discrepancies.length,
      varianceAmount,
      syncRate,
      totalWalletLiability,
      totalKiloanQuota,
      totalPoints,
      byChannel,
    };
  }, [state]);

  const filteredLogs = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    return state.iotLogs.filter((log) => {
      if (auditFilter !== 'semua' && log.auditStatus !== auditFilter) return false;
      if (!q) return true;
      return (
        log.machineId.toLowerCase().includes(q) ||
        log.machineName.toLowerCase().includes(q) ||
        (log.invoiceNo || '').toLowerCase().includes(q) ||
        log.source.toLowerCase().includes(q)
      );
    });
  }, [state.iotLogs, auditFilter, auditQuery]);

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return state.customers;
    const qDigits = normalizePhoneDigits(q);
    return state.customers.filter((c) => {
      if (c.name.toLowerCase().includes(q)) return true;
      if ((c.memberCode || '').toLowerCase().includes(q)) return true;
      if ((c.username || '').toLowerCase().includes(q)) return true;
      if (c.tier.toLowerCase().includes(q)) return true;
      if (qDigits.length > 0 && normalizePhoneDigits(c.phone).includes(qDigits)) return true;
      return false;
    });
  }, [state.customers, customerQuery]);

  const onlyMembers = useMemo(() => {
    return state.customers.filter(
      (c) => c.membershipCategory === 'saldo' || c.membershipCategory === 'kiloan'
    );
  }, [state.customers]);

  const filteredMembers = useMemo(() => {
    const q = memberQuery.trim().toLowerCase();
    const qDigits = normalizePhoneDigits(q);
    return onlyMembers.filter((c) => {
      if (memberFilter !== 'semua' && c.membershipCategory !== memberFilter) return false;
      if (!q) return true;
      if (c.name.toLowerCase().includes(q)) return true;
      if ((c.memberCode || '').toLowerCase().includes(q)) return true;
      if ((c.username || '').toLowerCase().includes(q)) return true;
      if (qDigits.length > 0 && normalizePhoneDigits(c.phone).includes(qDigits)) return true;
      return false;
    });
  }, [onlyMembers, memberFilter, memberQuery]);

  const formatAllowedMachinesSummary = (ids: string[]) => {
    const idSet = new Set(ids);
    const washerIds = state.machines.filter((m) => m.type === 'washer' && idSet.has(m.id)).map((m) => m.id);
    const dryerIds = state.machines.filter((m) => m.type === 'dryer' && idSet.has(m.id)).map((m) => m.id);
    const parts: string[] = [];
    if (washerIds.length > 0) parts.push(`Washer: ${washerIds.join(', ')}`);
    if (dryerIds.length > 0) parts.push(`Dryer: ${dryerIds.join(', ')}`);
    return parts.length > 0 ? parts.join(' · ') : 'Belum ada mesin dipilih';
  };

  const openNewMemberProductModal = (defaultType: MemberProductType = 'member_saldo') => {
    setEditingMemberProdId(null);
    setMemberProdName('');
    setMemberProdType(defaultType);
    setMemberProdPrice(defaultType === 'member_saldo' ? '50000' : '150000');
    setMemberProdBonus('5000');
    setMemberProdQuotaKg('25');
    setMemberProdModalOpen(true);
  };

  const openEditMemberProductModal = (pkg: MemberProduct) => {
    setEditingMemberProdId(pkg.id);
    setMemberProdName(pkg.name);
    setMemberProdType(pkg.memberType);
    setMemberProdPrice(String(pkg.price));
    setMemberProdBonus(String(pkg.bonusBalance ?? 0));
    setMemberProdQuotaKg(String(pkg.quotaKg ?? 25));
    setMemberProdModalOpen(true);
  };

  const handleSaveMemberProductForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = memberProdName.trim();
    if (!cleanName) return;
    const price = Math.max(1000, Number.parseInt(memberProdPrice, 10) || 0);
    const bonusBalance =
      memberProdType === 'member_saldo'
        ? Math.max(0, Number.parseInt(memberProdBonus, 10) || 0)
        : 0;
    const quotaKg =
      memberProdType === 'member_kiloan'
        ? Math.max(1, Number.parseFloat(memberProdQuotaKg) || 1)
        : 0;
    const isNew = !editingMemberProdId;
    const id = editingMemberProdId || `mp_${Date.now().toString(36)}`;
    onSaveMemberProduct(
      {
        id,
        name: cleanName,
        memberType: memberProdType,
        price,
        balanceAmount: memberProdType === 'member_saldo' ? price + bonusBalance : undefined,
        bonusBalance: memberProdType === 'member_saldo' ? bonusBalance : undefined,
        quotaKg: memberProdType === 'member_kiloan' ? quotaKg : undefined,
      },
      isNew
    );
    setMemberProdModalOpen(false);
  };

  const handleUploadOutletQrisImage = async (
    file: File | undefined,
    autoSave: boolean
  ) => {
    if (!file) return;
    setQrisDecoding(true);
    setQrisConvertNotice(null);
    try {
      const decodedText = await decodeQrFromImageFile(file);
      const converted = convertToStaticQris(decodedText);
      const nextMerchant =
        converted.merchantName || qrisMerchantName.trim() || 'KiloSync Laundry Outlet';

      setQrisPayloadInput(converted.staticPayload);
      setQrisMerchantName(nextMerchant);
      setQrisImageInput('');

      const details: string[] = [];
      if (converted.isEmvQris) {
        details.push(
          converted.wasDynamic
            ? 'QRIS Dinamis otomatis diubah ke QRIS Statis (01=11)'
            : 'Standar EMVCo QRIS Statis (01=11 · CRC valid)'
        );
        if (converted.removedAmount) {
          const nominal = Number.parseFloat(converted.removedAmount);
          details.push(
            Number.isFinite(nominal)
              ? `Nominal tetap Rp ${nominal.toLocaleString('id-ID')} dihapus`
              : 'Tag nominal tetap dihapus'
          );
        }
        if (converted.nmid) {
          details.push(`NMID ${converted.nmid}`);
        }
      } else {
        details.push('QR pada foto diekstrak menjadi kode QR Statis');
      }

      setQrisConvertNotice({
        type: 'success',
        message: `Foto QRIS Outlet berhasil dibentuk ke QRIS Statis (${details.join(' · ')}).`,
      });

      if (autoSave) {
        onSaveOwnerQris?.({
          merchantName: nextMerchant,
          qrisPayload: converted.staticPayload,
          qrisImageUrl: undefined,
          updatedAt: new Date().toISOString(),
        });
        setQrisInlineSaved(true);
        window.setTimeout(() => setQrisInlineSaved(false), 3000);
      }
    } catch (err) {
      setQrisConvertNotice({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'QR Code pada foto belum terbaca. Pastikan gambar QRIS jelas dan tidak terpotong.',
      });
    } finally {
      setQrisDecoding(false);
    }
  };

  const handleConvertExistingImageToStatic = async (autoSave: boolean) => {
    if (!qrisImageInput) return;
    setQrisDecoding(true);
    setQrisConvertNotice(null);
    try {
      const decodedText = await decodeQrFromImageSrc(qrisImageInput);
      const converted = convertToStaticQris(decodedText);
      const nextMerchant =
        converted.merchantName || qrisMerchantName.trim() || 'KiloSync Laundry Outlet';
      setQrisPayloadInput(converted.staticPayload);
      setQrisMerchantName(nextMerchant);
      setQrisImageInput('');
      setQrisConvertNotice({
        type: 'success',
        message: `Foto QRIS berhasil dibentuk ke QRIS Statis${
          converted.nmid ? ` (NMID ${converted.nmid})` : ''
        }.`,
      });
      if (autoSave) {
        onSaveOwnerQris?.({
          merchantName: nextMerchant,
          qrisPayload: converted.staticPayload,
          qrisImageUrl: undefined,
          updatedAt: new Date().toISOString(),
        });
        setQrisInlineSaved(true);
        window.setTimeout(() => setQrisInlineSaved(false), 3000);
      }
    } catch (err) {
      setQrisConvertNotice({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Foto QRIS lama belum terbaca. Silakan upload foto QRIS yang lebih dekat dan jelas.',
      });
    } finally {
      setQrisDecoding(false);
    }
  };

  const handleNormalizeQrisPayload = () => {
    const raw = qrisPayloadInput.trim();
    if (!raw) return;
    const converted = convertToStaticQris(raw);
    setQrisPayloadInput(converted.staticPayload);
    if (converted.merchantName) {
      setQrisMerchantName(converted.merchantName);
    }
    setQrisImageInput('');
    setQrisConvertNotice({
      type: 'success',
      message: converted.isEmvQris
        ? `Payload dinormalisasi menjadi QRIS Statis (01=11 · CRC valid)${
            converted.removedAmount ? ' · Tag nominal tetap dihapus' : ''
          }.`
        : 'Payload diterapkan sebagai QR Statis.',
    });
  };

  const handleSaveInlineQris = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = qrisPayloadInput.trim() || DEFAULT_OWNER_QRIS.qrisPayload;
    const converted = convertToStaticQris(raw);
    const resolvedPayload = converted.isEmvQris ? converted.staticPayload : raw;
    if (converted.isEmvQris) {
      setQrisPayloadInput(resolvedPayload);
    }
    onSaveOwnerQris?.({
      merchantName: qrisMerchantName.trim() || converted.merchantName || 'KiloSync Laundry Outlet',
      qrisPayload: resolvedPayload,
      qrisImageUrl: qrisImageInput || undefined,
      updatedAt: new Date().toISOString(),
    });
    setQrisInlineSaved(true);
    window.setTimeout(() => setQrisInlineSaved(false), 2500);
  };

  const openNewServiceModal = () => {
    setEditingServiceId(null);
    setSvcName('');
    setSvcCategory('drop_off_kiloan');
    setSvcUnit('kg');
    setSvcRegularRate('8000');
    setSvcMemberRate('7000');
    setSvcDuration('40');
    setSvcProcValue('2');
    setSvcProcUnit('hari');
    setSvcMachineType('washer');
    setSvcAllowedMachineIds(state.machines.map((m) => m.id));
    setSvcShowOnIoT(false);
    setSvcStages([
      'Menunggu Diproses',
      'Dicuci',
      'Dikeringkan',
      'Menunggu Diambil / Diantar',
      'Selesai',
    ]);
    setServiceModalOpen(true);
  };

  const openEditServiceModal = (svc: ServiceOption) => {
    setEditingServiceId(svc.id);
    setSvcName(svc.name);
    setSvcCategory(svc.category);
    setSvcUnit(svc.unit);
    setSvcRegularRate(String(svc.regularRate));
    setSvcMemberRate(String(svc.memberRate));
    setSvcDuration(String(svc.durationMinutes));
    setSvcProcValue(
      String(svc.processingDurationValue || (svc.category === 'drop_off_satuan' ? 3 : 2))
    );
    setSvcProcUnit(svc.processingDurationUnit || 'hari');
    setSvcMachineType(svc.defaultMachineType);
    setSvcAllowedMachineIds(Array.isArray(svc.allowedMachineIds) ? [...svc.allowedMachineIds] : []);
    setSvcShowOnIoT(svc.category === 'self_service' && svc.showOnIoTScreen !== false);
    setSvcStages(
      svc.workflowStages.includes('Selesai')
        ? [...svc.workflowStages]
        : [...svc.workflowStages, 'Selesai']
    );
    setServiceModalOpen(true);
  };

  const openMachinePickerPopup = () => {
    setMachinePickerType(svcMachineType);
    setMachinePickerSelection([...svcAllowedMachineIds]);
    setMachinePickerOpen(true);
  };

  const handleSelectPickerType = (type: MachineType) => {
    setMachinePickerType(type);
    // Self Service strictly separates Washer and Dryer; Drop Off categories allow both in one product
    if (svcCategory === 'self_service') {
      const validIds = new Set(state.machines.filter((m) => m.type === type).map((m) => m.id));
      setMachinePickerSelection((prev) => prev.filter((id) => validIds.has(id)));
    }
  };

  const togglePickerMachine = (machineId: string) => {
    setMachinePickerSelection((prev) =>
      prev.includes(machineId) ? prev.filter((id) => id !== machineId) : [...prev, machineId]
    );
  };

  const applyMachinePicker = () => {
    if (svcCategory === 'self_service') {
      const validIds = new Set(
        state.machines.filter((m) => m.type === machinePickerType).map((m) => m.id)
      );
      const filtered = machinePickerSelection.filter((id) => validIds.has(id));
      setSvcMachineType(machinePickerType);
      setSvcAllowedMachineIds(filtered);
    } else {
      const validAllIds = new Set(state.machines.map((m) => m.id));
      const filtered = machinePickerSelection.filter((id) => validAllIds.has(id));
      const hasWasher = state.machines.some((m) => m.type === 'washer' && filtered.includes(m.id));
      const hasDryer = state.machines.some((m) => m.type === 'dryer' && filtered.includes(m.id));
      setSvcMachineType(hasWasher ? 'washer' : hasDryer ? 'dryer' : machinePickerType);
      setSvcAllowedMachineIds(filtered);
    }
    setMachinePickerOpen(false);
  };

  const toggleStage = (stage: OrderStatus) => {
    if (stage === 'Selesai') return;
    setSvcStages((prev) => {
      const exists = prev.includes(stage);
      const next = exists ? prev.filter((s) => s !== stage) : [...prev, stage];
      return ALL_WORKFLOW_STAGES.filter((s) => s === 'Selesai' || next.includes(s));
    });
  };

  const handleSaveServiceForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = svcName.trim();
    if (!cleanName) return;
    const reg = Math.max(0, Number.parseInt(svcRegularRate, 10) || 0);
    const mem = Math.max(0, Number.parseInt(svcMemberRate, 10) || 0);
    const dur = Math.max(5, Number.parseInt(svcDuration, 10) || 30);
    const orderedStages = ALL_WORKFLOW_STAGES.filter(
      (s) => s === 'Selesai' || svcStages.includes(s)
    );
    const isNew = !editingServiceId;
    const slugId = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    const id = editingServiceId || `svc_${slugId || Date.now()}_${Date.now().toString(36).slice(-3)}`;

    const isDropOff =
      svcCategory === 'drop_off_kiloan' || svcCategory === 'drop_off_satuan';
    const procVal = Math.max(1, Number.parseInt(svcProcValue, 10) || 1);

    onSaveService(
      {
        id,
        name: cleanName,
        category: svcCategory,
        unit: svcUnit,
        regularRate: reg,
        memberRate: mem,
        durationMinutes: dur,
        ...(isDropOff
          ? {
              processingDurationValue: procVal,
              processingDurationUnit: svcProcUnit,
            }
          : {}),
        defaultMachineType: svcMachineType,
        allowedMachineIds: svcAllowedMachineIds,
        showOnIoTScreen: svcCategory === 'self_service' ? svcShowOnIoT : false,
        pointsPerUnit: svcUnit === 'kg' ? Math.max(1, Math.round(reg / 3500)) : Math.max(5, Math.round(reg / 1000)),
        workflowStages: orderedStages,
      },
      isNew
    );
    setServiceModalOpen(false);
  };

  const handleExportAudit = () => {
    exportCsv(
      'nona-laundry-audit-iot-kasir.csv',
      ['Waktu', 'Mesin', 'Sumber Pemicu', 'No Nota', 'Tagihan Mesin', 'Tercatat Kasir', 'Selisih', 'Status'],
      state.iotLogs.map((l) => [
        formatDateTime(l.triggeredAt),
        `${l.machineId} - ${l.machineName}`,
        l.source,
        l.invoiceNo || 'TIDAK ADA',
        l.expectedAmount,
        l.recordedAmount,
        l.expectedAmount - l.recordedAmount,
        l.auditStatus,
      ])
    );
  };

  const handleExportRevenue = () => {
    exportCsv(
      'nona-laundry-laporan-transaksi.csv',
      ['No Nota', 'Pelanggan', 'Kanal', 'Layanan', 'Berat (kg)', 'Metode Bayar', 'Total', 'Poin', 'Status'],
      state.orders.map((o) => [
        o.invoiceNo,
        o.customerName,
        o.channel,
        o.serviceName,
        o.weightKg,
        o.paymentMethod,
        o.total,
        o.pointsEarned,
        o.status,
      ])
    );
  };

  const renderAuditStatusLabel = (status: AuditStatus) => {
    if (status === 'cocok') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          Cocok
        </span>
      );
    }
    if (status === 'dikonfirmasi') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          Dikonfirmasi
        </span>
      );
    }
    if (status === 'selisih') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          Selisih Audit
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
        <Clock className="h-3.5 w-3.5 shrink-0" />
        Menunggu Log
      </span>
    );
  };

  const renderMachineStatusLabel = (machine: Machine) => {
    if (machine.status === 'tersedia') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          Tersedia · Relay OFF
        </span>
      );
    }
    if (machine.status === 'siap_start') {
      return (
        <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-teal-700 tabular-nums">
          <Unlock className="h-3.5 w-3.5 shrink-0" />
          Siap Start · Relay ARMED ({machine.armedSecondsLeft ?? 60} dtk)
        </span>
      );
    }
    if (machine.status === 'berjalan') {
      return (
        <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-amber-700 tabular-nums">
          <Power className="h-3.5 w-3.5 shrink-0" />
          Berjalan · {formatCountdown(machine.remainingSeconds)}
        </span>
      );
    }
    if (machine.status === 'selesai') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          Selesai · Mati Otomatis
        </span>
      );
    }
    return <span className="text-xs font-medium text-red-700">Perawatan · Relay OFF</span>;
  };

  const maxChannelVal = Math.max(
    1,
    metrics.byChannel.kasir,
    metrics.byChannel.kurir,
    metrics.byChannel.selfService
  );

  return (
    <div className="space-y-6">
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          {/* KPI Strip: hanya tampil di menu Dashboard Owner */}
          <section className="grid grid-cols-1 divide-y divide-white/35 overflow-hidden rounded-xl border border-white/40 bg-white/52 shadow-lg backdrop-blur-md sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
            <div className="p-5">
              <p className="text-xs font-medium text-slate-700">Pendapatan Lunas Hari Ini</p>
              <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {formatRupiah(metrics.totalRevenue)}
              </p>
              <p className="mt-1.5 text-xs text-slate-700 tabular-nums">
                {state.orders.filter((o) => o.paid).length} nota tercatat lunas
              </p>
            </div>

            <div className="p-5">
              <p className="text-xs font-medium text-slate-700">Sinkronisasi Log IoT</p>
              <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {metrics.syncRate}%
              </p>
              <p className="mt-1.5 text-xs text-slate-700 tabular-nums">
                {metrics.totalCycles} siklus · {metrics.activeMachines} mesin berjalan
              </p>
            </div>

            <div className="p-5">
              <p className="text-xs font-medium text-slate-700">Selisih Audit Kasir</p>
              <p
                className={`mt-2 font-mono text-2xl font-semibold tracking-tight tabular-nums ${
                  metrics.discrepancyCount > 0 ? 'text-red-700' : 'text-emerald-800'
                }`}
              >
                {metrics.discrepancyCount > 0
                  ? `${metrics.discrepancyCount} Anomali`
                  : 'Nihil'}
              </p>
              <p className="mt-1.5 font-mono text-xs text-slate-700 tabular-nums">
                Potensi selisih {formatRupiah(metrics.varianceAmount)}
              </p>
            </div>

            <div className="p-5">
              <p className="text-xs font-medium text-slate-700">Saldo &amp; Kuota Member</p>
              <p className="mt-2 font-mono text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {formatRupiah(metrics.totalWalletLiability)}
              </p>
              <p className="mt-1.5 text-xs text-slate-700 tabular-nums">
                Kuota {metrics.totalKiloanQuota.toFixed(1)} kg · {metrics.totalPoints.toLocaleString('id-ID')} poin
              </p>
            </div>
          </section>
          {/* Ringkasan Operasional Dashboard Owner */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="rounded-xl border border-white/40 bg-white/52 p-5 shadow-lg backdrop-blur-md lg:col-span-6 space-y-4">
              <div className="border-b border-white/35 pb-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Ringkasan Mesin &amp; Coin Outlet
                </h2>
                <p className="mt-0.5 text-xs text-slate-700">
                  Status operasional armada IoT, stok Coin outlet, dan pembagian ke karyawan.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-lg border border-white/50 bg-white/60 p-3">
                  <p className="text-[11px] font-medium text-slate-600">Tersedia</p>
                  <p className="mt-1 font-mono text-lg font-bold text-emerald-700 tabular-nums">
                    {state.machines.filter((m) => m.status === 'tersedia').length}
                  </p>
                </div>
                <div className="rounded-lg border border-white/50 bg-white/60 p-3">
                  <p className="text-[11px] font-medium text-slate-600">Berjalan</p>
                  <p className="mt-1 font-mono text-lg font-bold text-amber-700 tabular-nums">
                    {state.machines.filter((m) => m.status === 'berjalan').length}
                  </p>
                </div>
                <div className="rounded-lg border border-white/50 bg-white/60 p-3">
                  <p className="text-[11px] font-medium text-slate-600">Perawatan</p>
                  <p className="mt-1 font-mono text-lg font-bold text-red-700 tabular-nums">
                    {state.machines.filter((m) => m.status === 'perawatan').length}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-amber-200/80 bg-amber-50/75 p-3.5">
                  <p className="text-[11px] font-semibold text-amber-900">Total Coin Outlet</p>
                  <p className="mt-1 font-mono text-xl font-bold text-amber-950 tabular-nums">
                    {(state.outlets || [])
                      .reduce((sum, o) => sum + (o.coinBalance ?? 0), 0)
                      .toLocaleString('id-ID')}{' '}
                    Coin
                  </p>
                </div>
                <div className="rounded-lg border border-white/50 bg-white/60 p-3.5">
                  <p className="text-[11px] font-semibold text-slate-700">Coin Karyawan (Gabungan)</p>
                  <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {(state.outlets || [])
                      .reduce((sum, o) => sum + (o.employeeCoinBalance ?? 0), 0)
                      .toLocaleString('id-ID')}{' '}
                    Coin
                  </p>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <p className="text-xs font-semibold text-slate-800">Pendapatan per Kanal</p>
                {[
                  { label: 'POS Kasir', value: metrics.byChannel.kasir, color: '#0f766e' },
                  { label: 'Kurir Lapangan', value: metrics.byChannel.kurir, color: '#0f172a' },
                  { label: 'Self-Service QR', value: metrics.byChannel.selfService, color: '#0d9488' },
                ].map((item) => {
                  const widthPct = Math.max(4, Math.round((item.value / maxChannelVal) * 100));
                  return (
                    <div key={item.label}>
                      <div className="mb-1 flex items-baseline justify-between text-xs">
                        <span className="font-medium text-slate-700">{item.label}</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatRupiah(item.value)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded bg-slate-100">
                        <div
                          className="h-full rounded transition-all duration-300"
                          style={{ width: `${widthPct}%`, backgroundColor: item.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-xl border border-white/40 bg-white/52 p-5 shadow-lg backdrop-blur-md lg:col-span-6 space-y-4">
              <div className="border-b border-white/35 pb-3">
                <h2 className="text-base font-semibold text-slate-900">
                  Transaksi &amp; Aktivitas Terbaru
                </h2>
                <p className="mt-0.5 text-xs text-slate-700">
                  5 nota transaksi terakhir di outlet beserta status penyelesaiannya.
                </p>
              </div>
              <div className="divide-y divide-white/35">
                {state.orders.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    Belum ada transaksi tercatat.
                  </p>
                ) : (
                  state.orders.slice(0, 5).map((order) => (
                    <button
                      key={order.id}
                      type="button"
                      onClick={() => setSelectedOrderId(order.id)}
                      className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-xs hover:bg-white/45 rounded px-1.5 -mx-1.5 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">
                          <span className="font-mono text-teal-800">{order.invoiceNo}</span> ·{' '}
                          {order.customerName}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600 truncate">
                          {order.channel} · {order.serviceName}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-mono font-semibold text-slate-900 tabular-nums">
                          {order.paymentMethod === 'Kuota Kiloan'
                            ? `-${(order.quotaUsedKg || order.weightKg).toFixed(1)} kg`
                            : formatRupiah(order.total)}
                        </p>
                        <p className="text-[11px] text-slate-600">{order.status}</p>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Profil & Foto Outlet */}
          <section className="rounded-xl border border-white/40 bg-white/52 p-5 shadow-lg backdrop-blur-md space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/35 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Profil &amp; Foto Outlet
                </h2>
                <p className="mt-0.5 text-xs text-slate-700">
                  Masukkan atau edit foto outlet. Foto ini tampil di atas menu slide bersama nama outlet dari Pusat Server, sedangkan bagian atas aplikasi tetap memakai Logo Aplikasi.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {(state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS).map(
                (outlet) => {
                  const outletMachines = state.machines.filter(
                    (m) => (m.outletId || 'out-1') === outlet.id
                  ).length;
                  return (
                    <div
                      key={outlet.id}
                      className="flex flex-col gap-4 rounded-xl border border-white/55 bg-white/65 p-4 shadow-xs sm:flex-row sm:items-center"
                    >
                      <div className="relative h-28 w-full shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 sm:w-40">
                        {outlet.photoUrl ? (
                          <img
                            src={outlet.photoUrl}
                            alt={`Foto ${outlet.name}`}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-slate-400">
                            <Store className="h-6 w-6" />
                            <span className="text-[11px] font-medium">Belum ada foto</span>
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                            {outlet.code}
                          </span>
                          <h3 className="text-sm font-bold text-slate-900 truncate">
                            {outlet.name}
                          </h3>
                        </div>
                        <p className="text-xs text-slate-600 line-clamp-2">
                          {outlet.address} · {outlet.phone}
                        </p>
                        <p className="font-mono text-[11px] text-teal-800">
                          {outletMachines} mesin · {(outlet.coinBalance ?? 0).toLocaleString('id-ID')} Coin Outlet
                        </p>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPhotoOutletId(outlet.id);
                              setOutletPhotoDraft(outlet.photoUrl || '');
                              setOutletPhotoError('');
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                          >
                            <Camera className="h-3.5 w-3.5" />
                            {outlet.photoUrl ? 'Edit Foto Outlet' : 'Masukkan Foto Outlet'}
                          </button>
                          {outlet.photoUrl && (
                            <button
                              type="button"
                              onClick={() => onUpdateOutletPhoto?.(outlet.id, undefined)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3 w-3" />
                              Hapus Foto
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }
              )}
            </div>
          </section>
        </div>
      )}

      {activeTab === 'owner' && (
        <OwnerDataSection
          state={state}
          activeOwnerId={currentOwnerId}
          onSaveOwnerProfile={onSaveOwnerProfile}
          onAssignOutletOwner={onAssignOutletOwner}
        />
      )}

      {activeTab === 'audit' && (
        <section className="overflow-hidden rounded-xl border border-white/40 bg-white/52 shadow-lg backdrop-blur-md">
          <div className="flex flex-col gap-4 border-b border-white/35 p-5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Rekonsiliasi Log Nyala Mesin vs Laporan Kasir
              </h2>
              <p className="mt-0.5 text-xs text-slate-700">
                Setiap sinyal relay mesin dibandingkan otomatis dengan nota POS, Self-Service QR, atau setoran kurir.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onSimulateManualStart}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/50 bg-white/60 px-3 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-white/85 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <Power className="h-3.5 w-3.5" />
                Simulasi Nyala Tanpa Nota
              </button>
              <button
                type="button"
                onClick={handleExportAudit}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/50 bg-white/60 px-3 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-white/85 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh CSV
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-b border-white/30 bg-white/30 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-white/40 p-1">
              {(
                [
                  { id: 'semua', label: 'Semua' },
                  { id: 'selisih', label: 'Selisih' },
                  { id: 'menunggu', label: 'Menunggu' },
                  { id: 'cocok', label: 'Cocok' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAuditFilter(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    auditFilter === tab.id
                      ? 'bg-white/85 text-slate-900 shadow-xs'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={auditQuery}
                onChange={(e) => setAuditQuery(e.target.value)}
                placeholder="Cari mesin atau no. nota..."
                className="w-full rounded-lg border border-white/50 bg-white/65 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-500 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/35 bg-white/30 text-xs font-semibold text-slate-700">
                  <th className="px-5 py-3">Waktu</th>
                  <th className="px-4 py-3">Mesin IoT</th>
                  <th className="px-4 py-3">Sumber Pemicu</th>
                  <th className="px-4 py-3">No. Nota Kasir</th>
                  <th className="px-4 py-3 text-right">Nilai Siklus</th>
                  <th className="px-4 py-3 text-right">Tercatat Kasir</th>
                  <th className="px-4 py-3">Status Audit</th>
                  <th className="px-5 py-3 text-right">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center text-xs text-slate-500">
                      Tidak ada log mesin yang cocok dengan filter saat ini.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => {
                    const diff = log.expectedAmount - log.recordedAmount;
                    return (
                      <tr
                        key={log.id}
                        className="transition-colors hover:bg-slate-50/80"
                      >
                        <td className="px-5 py-3 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                          {formatDateTime(log.triggeredAt)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="font-mono text-xs font-semibold text-slate-900">
                            {log.machineId}
                          </span>
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span className="text-xs text-slate-600">{log.durationMinutes} mnt</span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">
                          {log.source}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs whitespace-nowrap tabular-nums">
                          {log.invoiceNo && log.orderId ? (
                            <button
                              type="button"
                              onClick={() => setSelectedOrderId(log.orderId || null)}
                              className="font-medium text-teal-800 hover:underline"
                            >
                              {log.invoiceNo}
                            </button>
                          ) : log.invoiceNo ? (
                            <span className="text-slate-900">{log.invoiceNo}</span>
                          ) : (
                            <span className="text-red-700 font-medium">Tanpa nota</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                          {formatRupiah(log.expectedAmount)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono text-xs font-medium whitespace-nowrap tabular-nums ${
                            diff > 0 ? 'text-red-700' : 'text-slate-900'
                          }`}
                        >
                          {formatRupiah(log.recordedAmount)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {renderAuditStatusLabel(log.auditStatus)}
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          {log.auditStatus === 'selisih' || log.auditStatus === 'menunggu' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedLog(log);
                                setResolutionNote(log.auditNote || '');
                              }}
                              className="text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline whitespace-nowrap shrink-0"
                            >
                              Tindak Lanjut
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedLog(log);
                                setResolutionNote(log.auditNote || '');
                              }}
                              className="text-xs font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap shrink-0"
                            >
                              Rincian
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'armada' && (
        <section className="overflow-hidden rounded-xl border border-white/40 bg-white/52 shadow-lg backdrop-blur-md">
          <div className="flex flex-col gap-3 border-b border-white/35 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Status Armada Mesin IoT</h2>
              <p className="mt-0.5 text-xs text-slate-700">
                Pendaftaran &amp; pengaturan teknis mesin (IP, ID Perangkat, firmware, tarif) dilakukan oleh Pusat Server. Owner hanya dapat mengubah nama nomor urut mesin (<span className="font-semibold">Washer/Dryer No</span>).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <p className="font-mono text-xs text-slate-700 tabular-nums">
                {state.machines.filter((m) => m.type === 'washer').length} Washer ·{' '}
                {state.machines.filter((m) => m.type === 'dryer').length} Dryer ·{' '}
                {state.machines.filter((m) => m.status === 'tersedia').length} tersedia ·{' '}
                {state.machines.filter((m) => m.status === 'berjalan').length} berjalan ·{' '}
                {state.machines.filter((m) => m.status === 'perawatan').length} perawatan
              </p>
              <button
                type="button"
                onClick={() => {
                  const current = state.ownerQrisConfig || DEFAULT_OWNER_QRIS;
                  setQrisMerchantName(current.merchantName);
                  setQrisPayloadInput(current.qrisPayload);
                  setQrisImageInput(current.qrisImageUrl || '');
                  setQrisConvertNotice(null);
                  setQrisModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 bg-teal-50/85 px-3 py-1.5 text-xs font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap"
              >
                <QrCode className="h-3.5 w-3.5" />
                Atur QRIS Outlet
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-px bg-white/35 sm:grid-cols-2 xl:grid-cols-4">
            {state.machines.map((machine) => {
              const progressPct =
                machine.status === 'berjalan' && machine.durationSeconds > 0
                  ? Math.min(
                      100,
                      Math.max(
                        4,
                        Math.round(
                          ((machine.durationSeconds - machine.remainingSeconds) /
                            machine.durationSeconds) *
                            100
                        )
                      )
                    )
                  : machine.status === 'selesai'
                  ? 100
                  : 0;

              return (
                <div key={machine.id} className="flex flex-col justify-between bg-white/45 p-5">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-sm font-semibold text-slate-900">
                          {machine.id}
                        </p>
                        {editingMachineNameId === machine.id ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (!onUpdateMachineName) return;
                              const res = onUpdateMachineName(machine.id, machineNumberDraft);
                              if (res.ok) {
                                setEditingMachineNameId(null);
                                setMachineNumberDraft('');
                                setMachineNumberError('');
                              } else {
                                setMachineNumberError(res.error || 'Nomor urut tidak valid.');
                              }
                            }}
                            className="mt-1 space-y-1"
                          >
                            <div className="flex items-center gap-1">
                              <span className="inline-flex shrink-0 items-center rounded-md border border-slate-300 bg-slate-100 px-1.5 py-1 text-[11px] font-semibold text-slate-700">
                                {machine.type === 'dryer' ? 'Dryer No' : 'Washer No'}
                              </span>
                              <input
                                type="text"
                                inputMode="numeric"
                                autoFocus
                                maxLength={3}
                                value={machineNumberDraft}
                                onChange={(e) => {
                                  setMachineNumberDraft(e.target.value.replace(/\D/g, '').slice(0, 3));
                                  setMachineNumberError('');
                                }}
                                placeholder="01"
                                aria-label={`Nomor urut ${machine.type === 'dryer' ? 'Dryer' : 'Washer'} ${machine.id}`}
                                className="w-14 rounded-md border border-teal-600 bg-white px-2 py-1 font-mono text-xs font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-teal-600"
                              />
                              <button
                                type="submit"
                                title="Simpan nomor urut"
                                aria-label="Simpan nomor urut"
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-teal-700 text-white hover:bg-teal-800 cursor-pointer"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Batal"
                                aria-label="Batal edit nomor urut"
                                onClick={() => {
                                  setEditingMachineNameId(null);
                                  setMachineNumberDraft('');
                                  setMachineNumberError('');
                                }}
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            {machineNumberError && (
                              <p className="text-[10px] font-medium text-red-700">{machineNumberError}</p>
                            )}
                            <p className="text-[10px] text-slate-500">
                              Hanya nomor urut nama mesin yang dapat diubah Owner.
                            </p>
                          </form>
                        ) : (
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <p className="text-xs font-medium text-slate-800">
                              {machine.name} · {machine.capacityKg} kg
                            </p>
                            {onUpdateMachineName && (
                              <button
                                type="button"
                                title={`Edit nomor urut ${machine.type === 'dryer' ? 'Dryer' : 'Washer'}`}
                                aria-label={`Edit nama ${machine.id}`}
                                onClick={() => {
                                  const existingDigits =
                                    (machine.name.match(/\d+/) || machine.id.match(/\d+/))?.[0] || '';
                                  setEditingMachineNameId(machine.id);
                                  setMachineNumberDraft(existingDigits.slice(-3));
                                  setMachineNumberError('');
                                }}
                                className="inline-flex items-center gap-1 rounded border border-slate-300/90 bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800 hover:bg-teal-50 hover:border-teal-400 cursor-pointer"
                              >
                                <Pencil className="h-2.5 w-2.5" />
                                Edit No
                              </button>
                            )}
                          </div>
                        )}
                        {machine.lanIp ? (
                          <span className="mt-1 flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-md bg-teal-900/90 px-2 py-0.5 font-mono text-[10px] font-semibold text-teal-100 shadow-xs text-left">
                            <Wifi className="h-2.5 w-2.5 shrink-0 text-emerald-300" />
                            <span className="break-all">
                              LAN: {machine.lanIp}
                              {machine.lanPort && machine.lanPort !== '80' ? `:${machine.lanPort}` : ''}
                            </span>
                            {machine.lanMethod && (
                              <>
                                <span className="text-teal-500">·</span>
                                <span className="text-amber-300">{machine.lanMethod}</span>
                              </>
                            )}
                          </span>
                        ) : (
                          <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-600">
                            <Wifi className="h-3 w-3 text-slate-400" />
                            IP LAN diatur di Pusat Server
                          </span>
                        )}
                        {machine.iotOnline && (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800">
                            <Cloud className="h-2.5 w-2.5 text-emerald-700" />
                            Cloud Online{typeof machine.iotRssi === 'number' ? ` · ${machine.iotRssi} dBm` : ''}
                          </span>
                        )}
                        <div className="mt-1 flex max-w-full flex-wrap items-center gap-1.5 text-left">
                          {machine.toruDeviceId ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-400 shadow-xs">
                              <span className="break-all">ID: {machine.toruDeviceId}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-300/80 bg-amber-50/90 px-2 py-0.5 text-[10px] font-medium text-amber-900">
                              <AlertTriangle className="h-2.5 w-2.5 text-amber-700" />
                              ID Perangkat belum diatur
                            </span>
                          )}
                          {machine.macAddress ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-indigo-950 px-2 py-0.5 font-mono text-[10px] font-semibold text-cyan-300 shadow-xs">
                              <span className="break-all">MAC: {machine.macAddress}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md border border-slate-300/80 bg-slate-100/90 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                              MAC belum diatur
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500">
                        {machine.qrCode}
                      </span>
                    </div>

                    <div className="mt-4">{renderMachineStatusLabel(machine)}</div>

                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full transition-all duration-300 ${
                          machine.status === 'selesai'
                            ? 'bg-teal-600'
                            : machine.status === 'berjalan'
                            ? 'bg-amber-500'
                            : 'bg-slate-200'
                        }`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>

                    <dl className="mt-4 space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Program / Mode</dt>
                        <dd className="text-slate-900 font-medium truncate max-w-[140px]">
                          {machine.selectedProgramName || (machine.activationMode === 'auto_run' ? 'Auto-Run' : 'Izin Start')}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Siklus hari ini</dt>
                        <dd className="font-mono font-medium text-slate-900 tabular-nums">
                          {machine.cyclesToday} kali
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">Est. energi</dt>
                        <dd className="font-mono text-slate-700 tabular-nums">
                          {(machine.cyclesToday * machine.kwhPerCycle).toFixed(1)} kWh
                        </dd>
                      </div>
                      {machine.type === 'dryer' && (() => {
                        const tempC = getDryerThermostatTemp(machine);
                        return (
                          <div className="flex justify-between">
                            <dt className="inline-flex items-center gap-1 text-slate-500">
                              <Thermometer className="h-3.5 w-3.5" />
                              Sensor Thermostat
                            </dt>
                            <dd
                              className={`font-mono font-semibold tabular-nums ${
                                tempC >= 50
                                  ? 'text-amber-700'
                                  : tempC >= 36
                                  ? 'text-teal-700'
                                  : 'text-slate-700'
                              }`}
                            >
                              {tempC}°C
                            </dd>
                          </div>
                        );
                      })()}
                    </dl>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    {(machine.status === 'tersedia' || machine.status === 'selesai') && (
                      <button
                        type="button"
                        onClick={() => setControlTarget({ machineId: machine.id, mode: 'start' })}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-teal-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                      >
                        <Power className="h-3.5 w-3.5" />
                        Nyalakan
                      </button>
                    )}
                    {machine.status === 'siap_start' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onPressPhysicalStart(machine.id)}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-teal-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                        >
                          <Play className="h-3.5 w-3.5" />
                          Tekan Start
                        </button>
                        <button
                          type="button"
                          onClick={() => setControlTarget({ machineId: machine.id, mode: 'stop' })}
                          className="flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
                        >
                          Matikan
                        </button>
                      </>
                    )}
                    {machine.status === 'berjalan' && (
                      <button
                        type="button"
                        onClick={() => setControlTarget({ machineId: machine.id, mode: 'stop' })}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 whitespace-nowrap"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        Matikan
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onToggleMachineStatus(machine.id, 'maintenance')}
                      className="inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap"
                    >
                      <Wrench className="h-3.5 w-3.5" />
                      {machine.status === 'perawatan' ? 'Aktifkan' : 'Rawat'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Form Upload Foto / Gambar QRIS Pembayaran Outlet */}
          <form
            onSubmit={handleSaveInlineQris}
            className="border-t border-white/35 bg-white/35 p-6"
          >
            <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
              <div className="flex shrink-0 flex-col items-center gap-2 rounded-xl border border-white/50 bg-white/70 p-4">
                {qrisImageInput ? (
                  <>
                    <img
                      src={qrisImageInput}
                      alt="Foto QRIS Pembayaran Outlet"
                      referrerPolicy="no-referrer"
                      className="h-44 w-44 rounded-lg border border-slate-200 bg-white object-contain p-1.5"
                    />
                    <button
                      type="button"
                      disabled={qrisDecoding}
                      onClick={() => void handleConvertExistingImageToStatic(true)}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                    >
                      {qrisDecoding ? 'Mengonversi...' : 'Konversi ke QRIS Statis'}
                    </button>
                  </>
                ) : (
                  <StaticQrisCard
                    payload={qrisPayloadInput.trim() || DEFAULT_OWNER_QRIS.qrisPayload}
                    merchantName={qrisMerchantName.trim() || 'KiloSync Laundry Outlet'}
                    size={148}
                  />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Upload Foto QRIS Outlet (Otomatis ke QRIS Statis)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Upload foto QRIS outlet Anda. Sistem otomatis membaca QR dari foto dan mengubahnya menjadi kartu <span className="font-semibold text-slate-800">QRIS Statis</span> standar untuk Kasir dan layar IoT.
                  </p>
                </div>

                {qrisDecoding && (
                  <div className="rounded-lg border border-teal-200 bg-teal-50/90 px-3 py-2 text-xs font-medium text-teal-800">
                    Membaca QR dari foto &amp; membentuk QRIS Statis...
                  </div>
                )}

                {qrisConvertNotice && (
                  <div
                    className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                      qrisConvertNotice.type === 'success'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-red-200 bg-red-50 text-red-700'
                    }`}
                  >
                    {qrisConvertNotice.message}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="owner-qris-merchant"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Nama Merchant QRIS
                    </label>
                    <input
                      id="owner-qris-merchant"
                      type="text"
                      value={qrisMerchantName}
                      onChange={(e) => setQrisMerchantName(e.target.value)}
                      placeholder="KiloSync Laundry Outlet"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <span className="mb-1.5 block text-xs font-medium text-slate-700">
                      Upload Foto QRIS (Konversi ke QRIS Statis)
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-teal-700 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100">
                        <ImagePlus className="h-3.5 w-3.5" />
                        {qrisDecoding ? 'Memproses...' : 'Upload Foto QRIS'}
                        <input
                          type="file"
                          accept="image/*"
                          disabled={qrisDecoding}
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            void handleUploadOutletQrisImage(file, true);
                          }}
                        />
                      </label>
                      {qrisImageInput && (
                        <button
                          type="button"
                          onClick={() => setQrisImageInput('')}
                          className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          Pakai QRIS Statis
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="owner-qris-payload"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Payload QRIS Statis (EMVCo)
                    </label>
                    {(() => {
                      const info = inspectEmvQris(qrisPayloadInput);
                      if (info.isEmvQris && (info.isDynamic || info.hasAmount || !info.crcValid)) {
                        return (
                          <button
                            type="button"
                            onClick={handleNormalizeQrisPayload}
                            className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                          >
                            Bentuk QRIS Statis
                          </button>
                        );
                      }
                      return null;
                    })()}
                  </div>
                  <input
                    id="owner-qris-payload"
                    type="text"
                    value={qrisPayloadInput}
                    onChange={(e) => setQrisPayloadInput(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Simpan QRIS Statis Outlet
                  </button>
                  {qrisInlineSaved && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      QRIS Statis Outlet tersimpan &amp; aktif di Kasir serta layar IoT
                    </span>
                  )}
                </div>
              </div>
            </div>
          </form>
        </section>
      )}

      {activeTab === 'pelanggan' && (
        <section className="overflow-hidden rounded-xl border border-white/40 bg-white/52 shadow-lg backdrop-blur-md">
          <div className="flex flex-col gap-3 border-b border-white/35 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Database Pelanggan
              </h2>
              <p className="mt-0.5 text-xs text-slate-700">
                {state.customers.length} pelanggan terdaftar. Pembelian saldo &amp; kuota kiloan dilakukan di Kasir melalui produk member yang diatur Owner.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={customerQuery}
                onChange={(e) => setCustomerQuery(e.target.value)}
                placeholder="Cari nama atau 4 digit HP..."
                className="w-full rounded-lg border border-white/50 bg-white/65 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-500 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/35 bg-white/30 text-xs font-semibold text-slate-700">
                  <th className="px-5 py-3">Nama Pelanggan</th>
                  <th className="px-4 py-3">Nomor HP</th>
                  <th className="px-4 py-3">4 Digit</th>
                  <th className="px-4 py-3">Kategori Member</th>
                  <th className="px-4 py-3 text-right">Saldo Dompet</th>
                  <th className="px-4 py-3 text-right">Kuota Kiloan</th>
                  <th className="px-5 py-3 text-right">Poin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-xs text-slate-500">
                      Tidak ada pelanggan yang cocok dengan pencarian.
                    </td>
                  </tr>
                ) : (
                  filteredCustomers.map((c) => (
                    <tr key={c.id} className="transition-colors hover:bg-slate-50/80">
                      <td className="px-5 py-3">
                        <p className="text-xs font-semibold text-slate-900">{c.name}</p>
                        <p className="font-mono text-[11px] text-teal-700 tabular-nums">
                          {c.memberCode || '-'}
                          <span className="mx-1.5 text-slate-300">·</span>
                          <span className="font-sans text-slate-500">
                            Tier {c.tier} · {c.totalOrders} nota
                          </span>
                        </p>
                        {c.address && (
                          <p className="mt-0.5 max-w-xs truncate text-[11px] text-slate-500">
                            {c.address}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                        {c.phone}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-teal-700 whitespace-nowrap tabular-nums">
                        {getLast4Digits(c.phone)}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-800 whitespace-nowrap">
                        {getMembershipLabel(c.membershipCategory)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-medium text-slate-900 whitespace-nowrap tabular-nums">
                        {formatRupiah(c.balance)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-teal-800 whitespace-nowrap tabular-nums">
                        {(c.kiloanQuotaKg || 0).toFixed(1)} kg
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-teal-700 whitespace-nowrap tabular-nums">
                        {c.points.toLocaleString('id-ID')} pts
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'member' && (
        <section className="overflow-hidden rounded-xl border border-white/40 bg-white/52 shadow-lg backdrop-blur-md">
          <div className="flex flex-col gap-3 border-b border-white/35 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Daftar Member &amp; Sisa Saldo
              </h2>
              <p className="mt-0.5 text-xs text-slate-700">
                Saldo &amp; kuota member terhubung ke grup Owner dan dapat digunakan di seluruh cabang milik Owner yang sama. Pengisian hanya melalui transaksi produk member di Kasir.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex overflow-hidden rounded-lg border border-white/50 bg-white/60 text-xs">
                {(
                  [
                    { id: 'semua', label: 'Semua' },
                    { id: 'saldo', label: 'Member Saldo' },
                    { id: 'kiloan', label: 'Member Kiloan' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setMemberFilter(tab.id)}
                    className={`px-3 py-1.5 font-medium transition-colors whitespace-nowrap ${
                      memberFilter === tab.id
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-700 hover:bg-white/70'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={memberQuery}
                  onChange={(e) => setMemberQuery(e.target.value)}
                  placeholder="Cari nama / kode / 4 digit HP..."
                  className="w-full rounded-lg border border-white/50 bg-white/65 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-500 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-px border-b border-white/35 bg-white/35 sm:grid-cols-3">
            <div className="bg-white/45 px-5 py-3.5">
              <p className="text-[11px] font-medium text-slate-600">Total Member Aktif</p>
              <p className="mt-0.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {onlyMembers.length}
                <span className="ml-2 font-sans text-[11px] font-normal text-slate-600">
                  ({onlyMembers.filter((m) => m.membershipCategory === 'saldo').length} Saldo ·{' '}
                  {onlyMembers.filter((m) => m.membershipCategory === 'kiloan').length} Kiloan)
                </span>
              </p>
            </div>
            <div className="bg-white/45 px-5 py-3.5">
              <p className="text-[11px] font-medium text-slate-600">Total Sisa Saldo Member</p>
              <p className="mt-0.5 font-mono text-lg font-semibold text-teal-800 tabular-nums">
                {formatRupiah(
                  onlyMembers.reduce((acc, m) => acc + m.balance, 0)
                )}
              </p>
            </div>
            <div className="bg-white/45 px-5 py-3.5">
              <p className="text-[11px] font-medium text-slate-600">Total Sisa Kuota Kiloan</p>
              <p className="mt-0.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {onlyMembers
                  .reduce((acc, m) => acc + (m.kiloanQuotaKg || 0), 0)
                  .toFixed(1)}{' '}
                kg
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/35 bg-white/30 text-xs font-semibold text-slate-700">
                  <th className="px-5 py-3">Nama Member</th>
                  <th className="px-4 py-3">Nomor HP</th>
                  <th className="px-4 py-3">Kategori Member</th>
                  <th className="px-4 py-3 text-right">Sisa Saldo</th>
                  <th className="px-5 py-3 text-right">Sisa Kuota Kiloan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMembers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-10 text-center text-xs text-slate-500">
                      Belum ada member yang cocok dengan filter atau pencarian.
                    </td>
                  </tr>
                ) : (
                  filteredMembers.map((m) => (
                    <tr key={m.id} className="transition-colors hover:bg-slate-50/80">
                      <td className="px-5 py-3">
                        <p className="text-xs font-semibold text-slate-900">{m.name}</p>
                        <p className="font-mono text-[11px] text-teal-700 tabular-nums">
                          {m.memberCode || '-'}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                        {m.phone}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-800 whitespace-nowrap">
                        {getMembershipLabel(m.membershipCategory)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                        {m.membershipCategory === 'saldo' || m.balance > 0
                          ? formatRupiah(m.balance)
                          : '-'}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-teal-800 whitespace-nowrap tabular-nums">
                        {m.membershipCategory === 'kiloan' || (m.kiloanQuotaKg || 0) > 0
                          ? `${(m.kiloanQuotaKg || 0).toFixed(1)} kg`
                          : '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'produk' && (
        <div className="space-y-6">
          <section className="overflow-hidden rounded-xl border border-white/40 bg-white/52 shadow-lg backdrop-blur-md">
            <div className="flex flex-col gap-3 border-b border-white/35 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Produk &amp; Alur Tahapan Proses
                </h2>
                <p className="mt-0.5 text-xs text-slate-700">
                  Atur tahapan yang berlaku untuk setiap produk (jemput, proses, cuci, kering, setrika, ambil/antar, selesai). Transaksi baru otomatis mengikuti alur produknya.
                </p>
              </div>
              <button
                type="button"
                onClick={openNewServiceModal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Produk
              </button>
            </div>

            <div className="divide-y divide-white/30">
              {state.services.map((svc) => (
                <div
                  key={svc.id}
                  className="flex flex-col gap-4 p-5 lg:flex-row lg:items-start lg:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <h3 className="text-sm font-semibold text-slate-900">{svc.name}</h3>
                      <span className="text-xs font-medium text-teal-700">
                        {SERVICE_CATEGORY_LABELS[svc.category]}
                      </span>
                      <span className="font-mono text-xs text-slate-500 tabular-nums">
                        Reguler {formatRupiah(svc.regularRate)}/{svc.unit} · Member{' '}
                        {formatRupiah(svc.memberRate)}/{svc.unit} ·{' '}
                        {svc.category === 'drop_off_kiloan' || svc.category === 'drop_off_satuan'
                          ? `Pengerjaan ${formatProcessingDuration(svc)} (mesin ${svc.durationMinutes} mnt)`
                          : `${svc.durationMinutes} mnt`}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      <span className="font-medium text-slate-500">Mesin Aktif: </span>
                      <span className="font-mono font-medium text-slate-800">
                        {formatAllowedMachinesSummary(svc.allowedMachineIds || [])}
                      </span>
                    </p>
                    <p className="text-xs leading-relaxed text-slate-600">
                      <span className="font-medium text-slate-500">
                        Tahapan ({svc.workflowStages.length}):{' '}
                      </span>
                      {svc.workflowStages.join(' → ')}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditServiceModal(svc)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Atur Alur
                    </button>
                    {state.services.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteService(svc.id)}
                        aria-label={`Hapus ${svc.name}`}
                        className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Produk Kategori Member (Member Saldo & Member Kiloan) */}
          <section className="overflow-hidden rounded-xl border border-white/40 bg-white/52 shadow-lg backdrop-blur-md">
            <div className="flex flex-col gap-3 border-b border-white/35 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
                  <CreditCard className="h-4 w-4 text-teal-800" />
                  Produk Kategori Member (Member Saldo &amp; Member Kiloan)
                </h2>
                <p className="mt-0.5 text-xs text-slate-700">
                  Paket yang ditambahkan di sini otomatis muncul pada popup Pilihan Paket Top-Up Member di Kasir.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openNewMemberProductModal('member_saldo')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Paket Member
              </button>
            </div>

            <div className="grid grid-cols-1 divide-y divide-white/35 lg:grid-cols-2 lg:divide-x lg:divide-y-0">
              {(
                [
                  { type: 'member_saldo', title: 'Member Saldo' },
                  { type: 'member_kiloan', title: 'Member Kiloan' },
                ] as const
              ).map((group) => {
                const items = state.memberProducts.filter((p) => p.memberType === group.type);
                return (
                  <div key={group.type} className="p-5">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">{group.title}</h3>
                      <button
                        type="button"
                        onClick={() => openNewMemberProductModal(group.type)}
                        className="text-xs font-semibold text-teal-700 hover:underline"
                      >
                        + Tambah {group.title}
                      </button>
                    </div>
                    {items.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                        Belum ada produk {group.title}.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {items.map((pkg) => (
                          <div
                            key={pkg.id}
                            className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3.5 py-2.5 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900">{pkg.name}</p>
                              <p className="mt-0.5 font-mono text-[11px] text-slate-600 tabular-nums">
                                Harga {formatRupiah(pkg.price)} ·{' '}
                                {pkg.memberType === 'member_saldo'
                                  ? `Saldo masuk ${formatRupiah(
                                      pkg.balanceAmount ?? pkg.price + (pkg.bonusBalance || 0)
                                    )}`
                                  : `Kuota +${(pkg.quotaKg || 0).toFixed(1)} kg`}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditMemberProductModal(pkg)}
                                aria-label={`Ubah ${pkg.name}`}
                                className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteMemberProduct(pkg.id)}
                                aria-label={`Hapus ${pkg.name}`}
                                className="rounded-md border border-slate-200 p-1.5 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {activeTab === 'laporan' && (
        <div className="space-y-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="rounded-xl border border-white/40 bg-white/52 p-5 shadow-lg backdrop-blur-md lg:col-span-7">
            <div className="flex items-start justify-between gap-4 border-b border-white/35 pb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Komposisi Pendapatan per Kanal
                </h2>
                <p className="mt-0.5 text-xs text-slate-700">
                  Perbandingan transaksi lunas dari POS Kasir, Kurir QRIS, dan Self-Service QR.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportRevenue}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh CSV
              </button>
            </div>

            <div className="mt-6 space-y-5">
              {[
                { label: 'POS Kasir (Nota Kiloan)', value: metrics.byChannel.kasir, color: '#0f766e' },
                { label: 'Kurir Lapangan (Timbang & QRIS)', value: metrics.byChannel.kurir, color: '#0f172a' },
                { label: 'Self-Service QR (Dompet & Voucher)', value: metrics.byChannel.selfService, color: '#0d9488' },
              ].map((item) => {
                const widthPct = Math.max(4, Math.round((item.value / maxChannelVal) * 100));
                return (
                  <div key={item.label}>
                    <div className="mb-1.5 flex items-baseline justify-between text-xs">
                      <span className="font-medium text-slate-700">{item.label}</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {formatRupiah(item.value)}
                      </span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded bg-slate-100">
                      <div
                        className="h-full rounded transition-all duration-300"
                        style={{ width: `${widthPct}%`, backgroundColor: item.color }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-8 border-t border-slate-100 pt-5">
              <h3 className="text-sm font-semibold text-slate-900">Ringkasan Saldo Member</h3>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 text-slate-500">
                      <th className="py-2 pr-4 font-medium">Member</th>
                      <th className="py-2 px-3 font-medium">Kategori</th>
                      <th className="py-2 px-3 text-right font-medium">Saldo</th>
                      <th className="py-2 px-3 text-right font-medium">Kuota</th>
                      <th className="py-2 pl-3 text-right font-medium">Poin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {onlyMembers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-xs text-slate-500">
                          Belum ada pelanggan yang terdaftar sebagai member.
                        </td>
                      </tr>
                    ) : (
                      onlyMembers.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2.5 pr-4 font-medium text-slate-900">{c.name}</td>
                        <td className="py-2.5 px-3 text-slate-600">
                          {getMembershipLabel(c.membershipCategory)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-900 tabular-nums">
                          {formatRupiah(c.balance)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-teal-800 tabular-nums">
                          {(c.kiloanQuotaKg || 0).toFixed(1)} kg
                        </td>
                        <td className="py-2.5 pl-3 text-right font-mono text-teal-700 tabular-nums">
                          {c.points.toLocaleString('id-ID')} pts
                        </td>
                      </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-white/40 bg-white/52 p-5 shadow-lg backdrop-blur-md lg:col-span-5">
            <h2 className="text-base font-semibold text-slate-900">
              Mutasi Dompet &amp; Penukaran Poin
            </h2>
            <p className="mt-0.5 text-xs text-slate-700">
              Aktivitas top-up, kuota kiloan, pembayaran, dan penukaran voucher terbaru.
            </p>
            <ul className="mt-4 divide-y divide-white/30">
              {state.walletTransactions.slice(0, 8).map((tx) => {
                const matchInv = tx.description.match(/KS-\d{4}-\d{3}/);
                const linkedOrder = matchInv
                  ? state.orders.find((o) => o.invoiceNo === matchInv[0])
                  : undefined;
                return (
                  <li key={tx.id}>
                    <button
                      type="button"
                      disabled={!linkedOrder}
                      onClick={() => linkedOrder && setSelectedOrderId(linkedOrder.id)}
                      className={`flex w-full items-start justify-between gap-3 py-3 text-left text-xs ${
                        linkedOrder ? 'cursor-pointer hover:bg-teal-50/40 rounded px-1 -mx-1 transition-colors' : 'cursor-default'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className={`font-medium truncate ${linkedOrder ? 'text-teal-900' : 'text-slate-900'}`}>
                          {tx.description}
                        </p>
                        <p className="mt-0.5 text-slate-500">
                          {tx.customerName} · {formatDateTime(tx.createdAt)}
                        </p>
                      </div>
                      <div className="shrink-0 text-right font-mono tabular-nums">
                        {tx.amount !== 0 && (
                          <p className={tx.amount > 0 ? 'font-semibold text-emerald-700' : 'text-slate-900'}>
                            {tx.amount > 0 ? `+${formatRupiah(tx.amount)}` : formatRupiah(tx.amount)}
                          </p>
                        )}
                        {tx.quotaDeltaKg !== undefined && tx.quotaDeltaKg !== 0 && (
                          <p className={tx.quotaDeltaKg > 0 ? 'font-semibold text-emerald-700' : 'text-slate-900'}>
                            {tx.quotaDeltaKg > 0 ? `+${tx.quotaDeltaKg.toFixed(1)}` : tx.quotaDeltaKg.toFixed(1)} kg
                          </p>
                        )}
                        {tx.pointsDelta !== 0 && (
                          <p className={tx.pointsDelta > 0 ? 'text-teal-700' : 'text-amber-700'}>
                            {tx.pointsDelta > 0
                              ? `+${tx.pointsDelta.toLocaleString('id-ID')}`
                              : tx.pointsDelta.toLocaleString('id-ID')}{' '}
                            poin
                          </p>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>

        {/* All Transactions Table */}
        <section className="overflow-hidden rounded-xl border border-white/40 bg-white/52 shadow-lg backdrop-blur-md">
          <div className="border-b border-white/35 p-5">
            <h2 className="text-base font-semibold text-slate-900">
              Riwayat Seluruh Transaksi
            </h2>
            <p className="mt-0.5 text-xs text-slate-700">
              Klik salah satu transaksi untuk menampilkan detail nota, pelanggan, mesin IoT, dan rincian pembayaran.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/35 bg-white/30 text-xs font-semibold text-slate-700">
                  <th className="px-5 py-3">No. Nota</th>
                  <th className="px-4 py-3">Pelanggan</th>
                  <th className="px-4 py-3">Kanal</th>
                  <th className="px-4 py-3">Layanan / Produk</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-5 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.orders.map((order) => (
                  <tr
                    key={order.id}
                    tabIndex={0}
                    role="button"
                    onClick={() => setSelectedOrderId(order.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedOrderId(order.id);
                      }
                    }}
                    className="cursor-pointer transition-colors hover:bg-teal-50/40 focus:bg-teal-50/40 focus:outline-none"
                  >
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-teal-800 whitespace-nowrap tabular-nums">
                      {order.invoiceNo}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-900 whitespace-nowrap">
                      {order.customerName}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {order.channel}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {order.serviceId === 'retail'
                        ? order.itemsSummary || 'Penjualan Retail'
                        : order.serviceName}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                      {order.paymentMethod === 'Kuota Kiloan'
                        ? `-${(order.quotaUsedKg || order.weightKg).toFixed(1)} kg`
                        : formatRupiah(order.total)}
                    </td>
                    <td className="px-5 py-3 text-right text-xs font-medium text-slate-700 whitespace-nowrap">
                      {order.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        </div>
      )}

      {activeTab === 'coin' && (
        <OwnerCoinSection
          state={state}
          onRequestBuyCoin={onRequestBuyCoin}
          onTransferCoinToStaff={onTransferCoinToStaff}
          onReturnCoinFromStaff={onReturnCoinFromStaff}
        />
      )}

      {/* Audit Detail / Resolution Modal */}
      {selectedLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Audit {selectedLog.machineId} — {selectedLog.machineName}
                </h3>
                <p className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
                  {formatDateTime(selectedLog.triggeredAt)} · {selectedLog.source}
                </p>
              </div>
              {renderAuditStatusLabel(selectedLog.auditStatus)}
            </div>

            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Nomor Nota</dt>
                <dd className="font-mono font-medium text-slate-900">
                  {selectedLog.invoiceNo || 'Tidak ada nota terkait'}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Nilai Siklus IoT</dt>
                <dd className="font-mono text-slate-900 tabular-nums">
                  {formatRupiah(selectedLog.expectedAmount)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Tercatat di Kasir</dt>
                <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatRupiah(selectedLog.recordedAmount)}
                </dd>
              </div>
            </dl>

            <div className="mt-4">
              <label
                htmlFor="audit-note"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Catatan Pemeriksaan
              </label>
              <textarea
                id="audit-note"
                rows={3}
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                placeholder="Misal: Uji coba teknisi, atau dibuatkan nota susulan tunai."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
              />
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
              {selectedLog.orderId && (
                <button
                  type="button"
                  onClick={() => {
                    const oid = selectedLog.orderId || null;
                    setSelectedLog(null);
                    setSelectedOrderId(oid);
                  }}
                  className="mr-auto rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-teal-700 hover:bg-teal-50"
                >
                  Lihat Detail Nota
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Tutup
              </button>
              {selectedLog.auditStatus === 'selisih' && (
                <button
                  type="button"
                  onClick={() => {
                    onResolveAudit(selectedLog.id, 'buat_nota', resolutionNote);
                    setSelectedLog(null);
                  }}
                  className="rounded-lg border border-teal-700 bg-white px-4 py-2 text-xs font-medium text-teal-700 hover:bg-teal-50"
                >
                  Buat Nota Susulan
                </button>
              )}
              {(selectedLog.auditStatus === 'selisih' ||
                selectedLog.auditStatus === 'menunggu') && (
                <button
                  type="button"
                  onClick={() => {
                    onResolveAudit(selectedLog.id, 'dikonfirmasi', resolutionNote);
                    setSelectedLog(null);
                  }}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
                >
                  Tandai Dikonfirmasi
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      <IoTControlModal
        machine={controlMachine}
        mode={controlTarget?.mode || 'start'}
        actor="Owner"
        onClose={() => setControlTarget(null)}
        onRemoteStart={onRemoteStart}
        onRemoteStop={onRemoteStop}
        onPressPhysicalStart={onPressPhysicalStart}
      />
      {(() => {
        const activeOrder = selectedOrderId
          ? state.orders.find((o) => o.id === selectedOrderId) || null
          : null;
        return (
          <TransactionDetailModal
            order={activeOrder}
            customer={
              activeOrder
                ? state.customers.find((c) => c.id === activeOrder.customerId) || null
                : null
            }
            machine={
              activeOrder?.machineId
                ? state.machines.find((m) => m.id === activeOrder.machineId) || null
                : null
            }
            service={
              activeOrder
                ? state.services.find((s) => s.id === activeOrder.serviceId) || null
                : null
            }
            iotLog={
              activeOrder
                ? state.iotLogs.find((l) => l.orderId === activeOrder.id) || null
                : null
            }
            courierJob={
              activeOrder
                ? state.courierJobs.find((j) => j.orderId === activeOrder.id) || null
                : null
            }
            onClose={() => setSelectedOrderId(null)}
            onAdvanceOrderStatus={onAdvanceOrderStatus}
          />
        );
      })()}

      {/* Service / Product Workflow Editor Modal */}
      {serviceModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="svc-modal-title"
          onClick={() => setServiceModalOpen(false)}
        >
          <form
            onSubmit={handleSaveServiceForm}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
              <div>
                <h3 id="svc-modal-title" className="text-base font-semibold text-slate-900">
                  {editingServiceId ? 'Ubah Produk & Alur Tahapan' : 'Tambah Produk Baru'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Centang tahapan yang harus dilewati setiap transaksi produk ini.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setServiceModalOpen(false)}
                aria-label="Tutup form produk"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto px-6 py-5 space-y-4">
              <div>
                <label
                  htmlFor="svc-name"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Nama Produk / Layanan
                </label>
                <input
                  id="svc-name"
                  type="text"
                  required
                  value={svcName}
                  onChange={(e) => setSvcName(e.target.value)}
                  placeholder="Contoh: Cuci Bedcover, Setrika Saja..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="svc-category"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Kategori Produk
                  </label>
                  <select
                    id="svc-category"
                    value={svcCategory}
                    onChange={(e) => {
                      const nextCat = e.target.value as ServiceCategory;
                      setSvcCategory(nextCat);
                      if (nextCat === 'self_service') {
                        setSvcUnit('siklus');
                        setSvcShowOnIoT(true);
                        // Enforce single machine type for Self Service
                        const currentTypeIds = svcAllowedMachineIds.filter((id) =>
                          state.machines.some((m) => m.id === id && m.type === svcMachineType)
                        );
                        if (currentTypeIds.length > 0) {
                          setSvcAllowedMachineIds(currentTypeIds);
                        } else {
                          const otherType: MachineType =
                            svcMachineType === 'washer' ? 'dryer' : 'washer';
                          const otherTypeIds = svcAllowedMachineIds.filter((id) =>
                            state.machines.some((m) => m.id === id && m.type === otherType)
                          );
                          setSvcMachineType(otherTypeIds.length > 0 ? otherType : svcMachineType);
                          setSvcAllowedMachineIds(otherTypeIds);
                        }
                      } else if (nextCat === 'drop_off_self_service') {
                        setSvcUnit('siklus');
                        setSvcShowOnIoT(false);
                      } else if (nextCat === 'drop_off_kiloan') {
                        setSvcUnit('kg');
                        setSvcShowOnIoT(false);
                      } else {
                        setSvcUnit('pcs');
                        setSvcShowOnIoT(false);
                      }
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="self_service">Self Service</option>
                    <option value="drop_off_self_service">Drop Off Self Service (Titip)</option>
                    <option value="drop_off_kiloan">Drop Off Kiloan</option>
                    <option value="drop_off_satuan">Drop Off Satuan</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="svc-unit"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Satuan Hitung
                  </label>
                  <select
                    id="svc-unit"
                    value={svcUnit}
                    onChange={(e) => setSvcUnit(e.target.value as ServiceUnit)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                  >
                    <option value="kg">Per Kilogram (kg)</option>
                    <option value="siklus">Per Siklus (Mesin)</option>
                    <option value="pcs">Per Satuan (pcs)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-slate-700">
                      Diaktifkan di Mesin Mana Saja
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-slate-900">
                      {formatAllowedMachinesSummary(svcAllowedMachineIds)}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {svcCategory === 'self_service'
                        ? 'Self Service dipisah: hanya satu tipe mesin (Washer atau Dryer) per produk.'
                        : 'Drop Off, Kiloan, dan Satuan dapat menggabungkan Washer dan Dryer dalam satu produk.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openMachinePickerPopup}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 bg-white px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 whitespace-nowrap shrink-0"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    Pilih Tipe &amp; Mesin
                  </button>
                </div>

                <label
                  className={`flex items-start gap-2.5 border-t border-slate-200 pt-3 text-xs ${
                    svcCategory === 'self_service'
                      ? 'cursor-pointer text-slate-800'
                      : 'cursor-not-allowed text-slate-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={svcCategory === 'self_service' && svcShowOnIoT}
                    disabled={svcCategory !== 'self_service'}
                    onChange={(e) => setSvcShowOnIoT(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600 disabled:opacity-60"
                  />
                  <span>
                    <span className="font-medium block">
                      Tampilkan di layar perangkat keras mesin IoT
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {svcCategory === 'self_service'
                        ? 'Produk ini akan tampil pada layar sentuh unit mesin yang dicentang.'
                        : 'Khusus kategori Self Service. Produk Drop Off hanya tampil di Kasir.'}
                    </span>
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="svc-reg"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Tarif Reguler
                  </label>
                  <input
                    id="svc-reg"
                    type="number"
                    min="0"
                    step="500"
                    required
                    value={svcRegularRate}
                    onChange={(e) => setSvcRegularRate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="svc-mem"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Tarif Member
                  </label>
                  <input
                    id="svc-mem"
                    type="number"
                    min="0"
                    step="500"
                    required
                    value={svcMemberRate}
                    onChange={(e) => setSvcMemberRate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="svc-dur"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Durasi (mnt)
                  </label>
                  <input
                    id="svc-dur"
                    type="number"
                    min="5"
                    step="5"
                    required
                    value={svcDuration}
                    onChange={(e) => setSvcDuration(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              {(svcCategory === 'drop_off_kiloan' || svcCategory === 'drop_off_satuan') && (
                <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="svc-proc-val"
                      className="text-xs font-semibold text-teal-950"
                    >
                      Lama Pengerjaan ({svcCategory === 'drop_off_satuan' ? 'Satuan' : 'Kiloan'})
                    </label>
                    <span className="text-[11px] text-teal-700">
                      Untuk hitung Tgl Selesai otomatis
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      id="svc-proc-val"
                      type="number"
                      min="1"
                      step="1"
                      required
                      value={svcProcValue}
                      onChange={(e) => setSvcProcValue(e.target.value)}
                      className="w-full rounded-lg border border-teal-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none"
                    />
                    <select
                      id="svc-proc-unit"
                      aria-label="Satuan lama pengerjaan"
                      value={svcProcUnit}
                      onChange={(e) => setSvcProcUnit(e.target.value as 'jam' | 'hari')}
                      className="w-full rounded-lg border border-teal-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
                    >
                      <option value="jam">Jam</option>
                      <option value="hari">Hari</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="border-t border-slate-100 pt-4">
                <p className="mb-2 text-xs font-medium text-slate-700">
                  Pilih Alur Tahapan Transaksi ({svcStages.length} aktif)
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {ALL_WORKFLOW_STAGES.map((stage) => {
                    const checked = stage === 'Selesai' || svcStages.includes(stage);
                    const locked = stage === 'Selesai';
                    return (
                      <label
                        key={stage}
                        className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
                          checked
                            ? 'border-teal-700 bg-teal-50/50 text-teal-950 font-medium'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        } ${locked ? 'cursor-not-allowed opacity-80' : 'cursor-pointer'}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={locked}
                          onChange={() => toggleStage(stage)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                        />
                        <span>{stage}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/70 px-6 py-3.5">
              <button
                type="button"
                onClick={() => setServiceModalOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={!svcName.trim()}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:bg-slate-300"
              >
                {editingServiceId ? 'Simpan Perubahan' : 'Simpan Produk'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Machine Type & Checklist Popup (Washer / Dryer) */}
      {machinePickerOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="machine-picker-title"
          onClick={() => setMachinePickerOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div>
                <h4 id="machine-picker-title" className="text-sm font-semibold text-slate-900">
                  Pilih Tipe &amp; Daftar Mesin Aktif
                </h4>
                <p className="mt-0.5 text-xs text-slate-500">
                  {svcCategory === 'self_service'
                    ? 'Self Service: pilih satu tipe mesin saja (Washer atau Dryer), lalu centang unit yang ditampilkan di layar IoT.'
                    : 'Drop Off / Kiloan / Satuan: Anda dapat mencentang Washer sekaligus Dryer dalam satu produk.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMachinePickerOpen(false)}
                aria-label="Tutup popup mesin"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto px-5 py-4 space-y-4">
              <div>
                <p className="mb-1.5 text-xs font-medium text-slate-700">
                  {svcCategory === 'self_service' ? 'Tipe Mesin (Dipisah)' : 'Tab Tipe Mesin (Bisa Digabung)'}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'washer', label: 'Washer', desc: 'Mesin Cuci' },
                      { id: 'dryer', label: 'Dryer', desc: 'Mesin Pengering' },
                    ] as const
                  ).map((t) => {
                    const active = machinePickerType === t.id;
                    const countInTab = state.machines.filter(
                      (m) => m.type === t.id && machinePickerSelection.includes(m.id)
                    ).length;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleSelectPickerType(t.id)}
                        className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                          active
                            ? 'border-teal-700 bg-teal-50/70 text-teal-950'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <p className="text-xs font-semibold tabular-nums">
                          {t.label} ({countInTab})
                        </p>
                        <p className="text-[11px] text-slate-500">{t.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-slate-700 tabular-nums">
                    Centang Mesin {machinePickerType === 'washer' ? 'Washer' : 'Dryer'} (
                    {
                      state.machines.filter(
                        (m) =>
                          m.type === machinePickerType && machinePickerSelection.includes(m.id)
                      ).length
                    }{' '}
                    dipilih)
                  </p>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        const tabIds = state.machines
                          .filter((m) => m.type === machinePickerType)
                          .map((m) => m.id);
                        if (svcCategory === 'self_service') {
                          setMachinePickerSelection(tabIds);
                        } else {
                          setMachinePickerSelection((prev) => Array.from(new Set([...prev, ...tabIds])));
                        }
                      }}
                      className="font-medium text-teal-700 hover:underline"
                    >
                      Pilih Semua
                    </button>
                    <span className="text-slate-300">·</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (svcCategory === 'self_service') {
                          setMachinePickerSelection([]);
                        } else {
                          const tabIdSet = new Set(
                            state.machines
                              .filter((m) => m.type === machinePickerType)
                              .map((m) => m.id)
                          );
                          setMachinePickerSelection((prev) =>
                            prev.filter((id) => !tabIdSet.has(id))
                          );
                        }
                      }}
                      className="font-medium text-slate-500 hover:text-slate-800 hover:underline"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  {state.machines
                    .filter((m) => m.type === machinePickerType)
                    .map((m) => {
                      const checked = machinePickerSelection.includes(m.id);
                      return (
                        <label
                          key={m.id}
                          className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-xs transition-colors ${
                            checked
                              ? 'border-teal-700 bg-teal-50/50 text-teal-950 font-medium'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => togglePickerMachine(m.id)}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                            />
                            <span className="font-mono font-semibold">{m.id}</span>
                            <span className="truncate">{m.name}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">
                            {m.capacityKg} kg
                            {m.type === 'dryer' ? ` · ${getDryerThermostatTemp(m)}°C` : ''}
                          </span>
                        </label>
                      );
                    })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3">
              <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                Total: {machinePickerSelection.length} mesin dipilih
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMachinePickerOpen(false)}
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={applyMachinePicker}
                  className="rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  Terapkan Pilihan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {qrisModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setQrisModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Pengaturan QRIS Outlet
                </h3>
                <p className="text-xs text-slate-500">
                  QRIS ini digunakan untuk pembayaran outlet yang terhubung dengan perangkat keras Anda.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrisModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div className="flex flex-col items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-4">
                {qrisImageInput ? (
                  <img
                    src={qrisImageInput}
                    alt="Preview QRIS Outlet"
                    className="h-44 w-44 rounded-lg border border-slate-200 bg-white object-contain p-2"
                  />
                ) : (
                  <StaticQrisCard
                    payload={qrisPayloadInput.trim() || DEFAULT_OWNER_QRIS.qrisPayload}
                    merchantName={qrisMerchantName.trim() || 'KiloSync Laundry Outlet'}
                    size={140}
                  />
                )}
              </div>

              {qrisDecoding && (
                <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-medium text-teal-800">
                  Membaca QR dari foto &amp; mengubah ke QRIS Statis...
                </div>
              )}

              {qrisConvertNotice && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                    qrisConvertNotice.type === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-red-200 bg-red-50 text-red-700'
                  }`}
                >
                  {qrisConvertNotice.message}
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Nama Merchant QRIS</span>
                <input
                  type="text"
                  value={qrisMerchantName}
                  onChange={(e) => setQrisMerchantName(e.target.value)}
                  placeholder="KiloSync Laundry Outlet"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">
                  Upload Foto QRIS Outlet (otomatis ke QRIS Statis)
                </span>
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    <Upload className="h-3.5 w-3.5" />
                    {qrisDecoding ? 'Memproses...' : 'Pilih Foto QRIS'}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={qrisDecoding}
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        void handleUploadOutletQrisImage(file, false);
                      }}
                    />
                  </label>
                  {qrisImageInput && (
                    <button
                      type="button"
                      onClick={() => setQrisImageInput('')}
                      className="rounded-lg border border-red-200 px-2.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      Pakai QRIS Statis
                    </button>
                  )}
                </div>
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700">
                    Payload String QRIS Statis (EMVCo)
                  </span>
                  {(() => {
                    const info = inspectEmvQris(qrisPayloadInput);
                    if (info.isEmvQris && (info.isDynamic || info.hasAmount || !info.crcValid)) {
                      return (
                        <button
                          type="button"
                          onClick={handleNormalizeQrisPayload}
                          className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          Bentuk QRIS Statis
                        </button>
                      );
                    }
                    return null;
                  })()}
                </div>
                <textarea
                  rows={3}
                  value={qrisPayloadInput}
                  onChange={(e) => setQrisPayloadInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-[11px] text-slate-800 focus:border-teal-700 focus:outline-none"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3">
              <button
                type="button"
                onClick={() => setQrisModalOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  const raw = qrisPayloadInput.trim() || DEFAULT_OWNER_QRIS.qrisPayload;
                  const converted = convertToStaticQris(raw);
                  const resolvedPayload = converted.isEmvQris ? converted.staticPayload : raw;
                  onSaveOwnerQris?.({
                    merchantName:
                      qrisMerchantName.trim() || converted.merchantName || 'KiloSync Laundry Outlet',
                    qrisPayload: resolvedPayload,
                    qrisImageUrl: qrisImageInput || undefined,
                    updatedAt: new Date().toISOString(),
                  });
                  setQrisModalOpen(false);
                }}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                Simpan QRIS Outlet
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah / Ubah Produk Member (Member Saldo & Member Kiloan) */}
      {memberProdModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setMemberProdModalOpen(false)}
        >
          <form
            onSubmit={handleSaveMemberProductForm}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {editingMemberProdId ? 'Ubah Produk Member' : 'Tambah Produk Member Baru'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Tentukan kategori Member Saldo atau Member Kiloan untuk tampil di Kasir.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMemberProdModalOpen(false)}
                aria-label="Tutup form produk member"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div>
                <span className="mb-1.5 block text-xs font-medium text-slate-700">
                  Kategori Member
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'member_saldo', label: 'Member Saldo' },
                      { id: 'member_kiloan', label: 'Member Kiloan' },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setMemberProdType(cat.id)}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                        memberProdType === cat.id
                          ? 'border-teal-700 bg-teal-700 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="mp-name"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Nama Paket Member
                </label>
                <input
                  id="mp-name"
                  type="text"
                  required
                  value={memberProdName}
                  onChange={(e) => setMemberProdName(e.target.value)}
                  placeholder={
                    memberProdType === 'member_saldo'
                      ? 'Contoh: Saldo Hemat 100K'
                      : 'Contoh: Paket Kiloan 25 kg'
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="mp-price"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Harga Bayar (Rp)
                  </label>
                  <input
                    id="mp-price"
                    type="number"
                    min="1000"
                    step="1000"
                    required
                    value={memberProdPrice}
                    onChange={(e) => setMemberProdPrice(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none"
                  />
                </div>

                {memberProdType === 'member_saldo' ? (
                  <div>
                    <label
                      htmlFor="mp-bonus"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Bonus Saldo (Rp)
                    </label>
                    <input
                      id="mp-bonus"
                      type="number"
                      min="0"
                      step="1000"
                      value={memberProdBonus}
                      onChange={(e) => setMemberProdBonus(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor="mp-quota"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Kuota Kiloan (kg)
                    </label>
                    <input
                      id="mp-quota"
                      type="number"
                      min="1"
                      step="0.5"
                      required
                      value={memberProdQuotaKg}
                      onChange={(e) => setMemberProdQuotaKg(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3">
              <button
                type="button"
                onClick={() => setMemberProdModalOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={!memberProdName.trim()}
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:bg-slate-300"
              >
                Simpan Paket Member
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Simulasi Sistem Koin */}
      {(() => {
        const coinMachine = coinModalMachineId
          ? state.machines.find((m) => m.id === coinModalMachineId) || null
          : null;
        if (!coinMachine) return null;
        const unitRp = coinMachine.coinValueRp || 5000;
        const pulseMs = coinMachine.coinPulseMs || 100;
        const gapMs = coinMachine.coinGapMs || 100;
        const totalRp = coinPulsesInput * unitRp;
        const previewUrl = buildLanCommandUrl(coinMachine, 'COIN', {
          pulses: coinPulsesInput,
          pulseMs,
          gapMs,
        });
        const isPulsing = coinPulseState?.machineId === coinMachine.id;

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
            role="dialog"
            aria-modal="true"
            onClick={() => setCoinModalMachineId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-slate-200 bg-amber-50/80 px-5 py-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500 text-slate-950">
                    <Coins className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Simulasi Sistem Koin · {coinMachine.id}
                    </h3>
                    <p className="text-xs text-slate-600">
                      {coinMachine.name} · ON {pulseMs} ms / jeda {gapMs} ms · {formatRupiah(unitRp)}/pulsa
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCoinModalMachineId(null)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-amber-100 hover:text-slate-900"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-4 p-5">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    Pilih Jumlah Pulsa Koin
                  </label>
                  <div className="grid grid-cols-5 gap-2">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setCoinPulsesInput(n)}
                        className={`rounded-lg border py-2 font-mono text-sm font-bold transition ${
                          coinPulsesInput === n
                            ? 'border-amber-500 bg-amber-500 text-slate-950 shadow-xs'
                            : 'border-slate-200 bg-white text-slate-800 hover:border-amber-400 hover:bg-amber-50'
                        }`}
                      >
                        {n}x
                      </button>
                    ))}
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-3">
                    <span className="text-xs text-slate-500">Custom (1–20 pulsa):</span>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={coinPulsesInput}
                      onChange={(e) =>
                        setCoinPulsesInput(Math.min(20, Math.max(1, Number(e.target.value) || 1)))
                      }
                      className="w-20 rounded-lg border border-slate-300 px-2.5 py-1.5 text-center font-mono text-xs font-semibold text-slate-900 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Live Pulse Indicator */}
                <div className="rounded-lg border border-slate-200 bg-slate-950 p-3.5 text-white">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-slate-400">SINYAL PULSA RELAY</span>
                    <span className={isPulsing ? 'text-amber-400 font-semibold' : 'text-emerald-400'}>
                      {isPulsing
                        ? `PULSA ${coinPulseState.activeIndex}/${coinPulseState.total} · ${
                            coinPulseState.high ? 'HIGH (ON)' : 'LOW (JEDA)'
                          }`
                        : 'SIAP KIRIM'}
                    </span>
                  </div>
                  <div className="mt-2.5 flex h-7 items-end gap-1">
                    {Array.from({ length: Math.min(coinPulsesInput, 16) }).map((_, idx) => {
                      const active = isPulsing && coinPulseState.activeIndex === idx + 1;
                      const done = isPulsing && coinPulseState.activeIndex > idx + 1;
                      return (
                        <div
                          key={idx}
                          className={`flex-1 rounded-t-xs transition-all duration-100 ${
                            active && coinPulseState.high
                              ? 'h-7 bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                              : done
                              ? 'h-4 bg-emerald-500/80'
                              : 'h-2 bg-slate-700'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <div className="mt-2.5 flex items-center justify-between border-t border-slate-800 pt-2 text-[11px] font-mono">
                    <span className="text-slate-400">Nilai Simulasi</span>
                    <span className="text-amber-300 font-semibold tabular-nums">
                      {coinPulsesInput} × {formatRupiah(unitRp)} = {formatRupiah(totalRp)}
                    </span>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
                  <p className="font-semibold text-slate-800">
                    {previewUrl ? 'Endpoint Wi-Fi LAN' : 'Mode Simulasi Lokal'}
                  </p>
                  <p className="mt-0.5 break-all font-mono text-[10px] text-slate-700">
                    {previewUrl || 'IP Wi-Fi LAN belum diatur — sinyal disimulasikan di aplikasi & dicatat di Log Audit.'}
                  </p>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    {coinMachine.type === 'washer'
                      ? 'Washer akan berjalan mengikuti waktu realita mesin.'
                      : coinMachine.status === 'berjalan'
                      ? `Dryer sedang berjalan: simulasi koin menambah +${coinPulsesInput * 10} menit.`
                      : 'Dryer akan mulai mengikuti durasi konfigurasi mesin/produk.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">

                <button
                  type="button"
                  onClick={() => setCoinModalMachineId(null)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={isPulsing || coinMachine.status === 'perawatan'}
                  onClick={() => triggerCoinSimulation(coinMachine, coinPulsesInput)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  <Coins className="h-3.5 w-3.5" />
                  Kirim {coinPulsesInput} Pulsa Koin
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal Masukkan / Edit Foto Outlet */}
      {editingPhotoOutletId && (() => {
        const outletsList =
          state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
        const targetOutlet = outletsList.find((o) => o.id === editingPhotoOutletId);
        if (!targetOutlet) return null;

        const handlePickOutletPhotoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setOutletPhotoError('');
          setOutletPhotoLoading(true);
          try {
            const compressed = await readAndResizeImageFile(file, 900, 0.82);
            setOutletPhotoDraft(compressed);
          } catch (err) {
            setOutletPhotoError(
              err instanceof Error ? err.message : 'Gagal memproses foto outlet.'
            );
          } finally {
            setOutletPhotoLoading(false);
            e.target.value = '';
          }
        };

        const handleSubmitOutletPhoto = (e: React.FormEvent) => {
          e.preventDefault();
          onUpdateOutletPhoto?.(targetOutlet.id, outletPhotoDraft.trim() || undefined);
          setEditingPhotoOutletId(null);
        };

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
            role="dialog"
            aria-modal="true"
            onClick={() => setEditingPhotoOutletId(null)}
          >
            <form
              onSubmit={handleSubmitOutletPhoto}
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
            >
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Foto Outlet — {targetOutlet.name}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Unggah foto outlet ({targetOutlet.code}). Bagian atas aplikasi tetap memakai Logo Aplikasi.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingPhotoOutletId(null)}
                  aria-label="Tutup edit foto outlet"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="overflow-y-auto space-y-4 p-5">
                {outletPhotoError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                    {outletPhotoError}
                  </div>
                )}

                <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100 aspect-video flex items-center justify-center">
                  {outletPhotoDraft.trim() ? (
                    <img
                      src={outletPhotoDraft.trim()}
                      alt={`Pratinjau ${targetOutlet.name}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-1.5 text-slate-400">
                      <Store className="h-8 w-8" />
                      <span className="text-xs font-medium">Pratinjau foto outlet</span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-800">
                    Pilih / Ganti Foto dari Perangkat
                  </label>
                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-teal-400 bg-teal-50/50 px-4 py-3 text-xs font-semibold text-teal-800 hover:bg-teal-50">
                    <ImagePlus className="h-4 w-4" />
                    <span>
                      {outletPhotoLoading
                        ? 'Memproses foto...'
                        : outletPhotoDraft
                        ? 'Ganti Foto Outlet'
                        : 'Pilih Foto Outlet'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePickOutletPhotoFile}
                      className="hidden"
                    />
                  </label>
                </div>

                <div>
                  <label
                    htmlFor="outlet-photo-url"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Atau Tempel URL Foto Outlet (Opsional)
                  </label>
                  <input
                    id="outlet-photo-url"
                    type="text"
                    value={outletPhotoDraft.startsWith('data:') ? '' : outletPhotoDraft}
                    onChange={(e) => setOutletPhotoDraft(e.target.value)}
                    placeholder="https://contoh.com/foto-outlet.jpg"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none"
                  />
                  {outletPhotoDraft.startsWith('data:') && (
                    <p className="mt-1 text-[11px] text-emerald-700">
                      Foto dari perangkat siap disimpan.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
                {outletPhotoDraft ? (
                  <button
                    type="button"
                    onClick={() => setOutletPhotoDraft('')}
                    className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    Kosongkan Foto
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingPhotoOutletId(null)}
                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={outletPhotoLoading}
                    className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
                  >
                    Simpan Foto Outlet
                  </button>
                </div>
              </div>
            </form>
          </div>
        );
      })()}
    </div>
  );
}
