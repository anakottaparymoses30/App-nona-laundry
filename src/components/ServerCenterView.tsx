import { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Coins,
  Copy,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  Truck,
  Upload,
  UserCheck,
  Users,
  Wifi,
  Wrench,
} from 'lucide-react';
import {
  DEFAULT_APP_UPDATE_CONFIG,
  DEFAULT_COIN_PRICE_RP,
  DEFAULT_CUSTOMER_PASSWORD,
  DEFAULT_OUTLETS,
  DEFAULT_OWNERS,
  DEFAULT_STAFF_ACCOUNTS,
} from '../data/seedData';
import type {
  ActivationMode,
  AppState,
  AppUpdateChannel,
  AppUpdateConfig,
  MachineType,
  Outlet,
  Role,
  ServerAdminAccount,
  ServiceOption,
  StaffAccount,
  StaffRole,
  ToruConfig,
} from '../types/laundry';
import { formatDateTime, formatRupiah, getMembershipLabel } from '../utils/format';
import {
  findPairedMachineByNumber,
  type CloudIoTDeviceStatus,
} from '../utils/lanHardware';
import { ServerIoTSettingsPanel } from './ServerIoTSettingsPanel';

export type ServerTab = 'outlet' | 'mesin' | 'iot' | 'coin' | 'pengguna' | 'update';

export interface AddMachinePayload {
  id: string;
  name: string;
  type: MachineType;
  outletId: string;
  capacityKg: number;
  durationMinutes: number;
  regularPrice: number;
  memberPrice: number;
  toruDeviceId?: string;
  macAddress?: string;
  lanIp?: string;
}

interface ServerCenterViewProps {
  state: AppState;
  activeTab: ServerTab;
  serverAdmin: ServerAdminAccount;
  onSaveOutlet: (outlet: Omit<Outlet, 'id' | 'createdAt'> & { id?: string }, isNew: boolean) => void;
  onDeleteOutlet: (outletId: string) => void;
  onAddMachine: (payload: AddMachinePayload) => { ok: boolean; error?: string };
  onDeleteMachine: (machineId: string) => void;
  onAssignMachineOutlet: (machineId: string, outletId: string) => void;
  onSaveStaffAccount: (
    payload: Omit<StaffAccount, 'id' | 'createdAt'> & { id?: string },
    isNew: boolean
  ) => { ok: boolean; error?: string };
  onToggleStaffStatus: (staffId: string) => void;
  onDeleteStaffAccount: (staffId: string) => void;
  onToggleCustomerStatus: (customerId: string) => void;
  onResetCustomerPassword: (customerId: string, newPassword: string) => { ok: boolean; error?: string };
  onSaveServerAdmin: (next: ServerAdminAccount) => { ok: boolean; error?: string };
  onSetCoinPrice: (priceRp: number) => void;
  onDirectSendOutletCoin: (outletId: string, amount: number, note?: string) => { ok: boolean; error?: string };
  onResolveCoinPurchaseRequest: (requestId: string, decision: 'disetujui' | 'ditolak') => void;
  onPublishAppUpdate: (payload: {
    version: string;
    channel: AppUpdateChannel;
    forceUpdate: boolean;
    notes: string;
  }) => void;
  onUpdateAppSettings: (
    patch: Partial<
      Pick<
        AppUpdateConfig,
        'autoUpdateEnabled' | 'forceUpdate' | 'maintenanceMode' | 'maintenanceMessage' | 'channel'
      >
    >
  ) => void;
  onApplyAppUpdate: () => void;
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

const ROLE_SHARE_META: Array<{ id: Role; label: string; desc: string }> = [
  { id: 'server', label: 'Pusat Server', desc: 'Pengelola utama (outlet, mesin, akun & update)' },
  { id: 'owner', label: 'Owner', desc: 'Operasional, audit IoT & laporan outlet' },
  { id: 'kasir', label: 'Kasir', desc: 'Karyawan POS & pemicu mesin' },
  { id: 'kurir', label: 'Kurir', desc: 'Karyawan antar-jemput & QRIS' },
  { id: 'customer', label: 'Customer', desc: 'Pelanggan, saldo, riwayat & QR' },
];

function suggestNextMachineId(existingIds: string[], type: MachineType): string {
  const prefix = type === 'washer' ? 'W' : 'D';
  let maxNum = 0;
  existingIds.forEach((id) => {
    const match = id.match(new RegExp(`^${prefix}-(\\d+)$`, 'i'));
    if (match) {
      const n = Number(match[1]);
      if (n > maxNum) maxNum = n;
    }
  });
  return `${prefix}-${String(maxNum + 1).padStart(2, '0')}`;
}

function bumpPatchVersion(version: string): string {
  const parts = version.split('.').map((p) => Number(p));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
    return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
  }
  return '1.0.1';
}

function getRoleShareUrl(target: Role) {
  if (typeof window === 'undefined') return `?role=${target}`;
  return `${window.location.origin}${window.location.pathname}?role=${target}`;
}

export function ServerCenterView({
  state,
  activeTab,
  serverAdmin,
  onSaveOutlet,
  onDeleteOutlet,
  onAddMachine,
  onDeleteMachine,
  onAssignMachineOutlet,
  onSaveStaffAccount,
  onToggleStaffStatus,
  onDeleteStaffAccount,
  onToggleCustomerStatus,
  onResetCustomerPassword,
  onSaveServerAdmin,
  onSetCoinPrice,
  onDirectSendOutletCoin,
  onResolveCoinPurchaseRequest,
  onPublishAppUpdate,
  onUpdateAppSettings,
  onApplyAppUpdate,
  cloudDevices = [],
  onRefreshIoTNetwork,
  onUpdateMachineToruId,
  onSaveToruConfig,
  onRemoteStart,
  onRemoteStop,
  onSimulateCoin,
  onCompleteIoTScreenPayment,
}: ServerCenterViewProps) {
  const outlets = state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
  const owners = state.owners && state.owners.length > 0 ? state.owners : DEFAULT_OWNERS;
  const staffAccounts =
    state.staffAccounts && state.staffAccounts.length > 0
      ? state.staffAccounts
      : DEFAULT_STAFF_ACCOUNTS;
  const updateConfig = state.appUpdateConfig || DEFAULT_APP_UPDATE_CONFIG;

  // Outlet form state
  const [editingOutletId, setEditingOutletId] = useState<string | null>(null);
  const [outletCode, setOutletCode] = useState('');
  const [outletName, setOutletName] = useState('');
  const [outletAddress, setOutletAddress] = useState('');
  const [outletPhone, setOutletPhone] = useState('');
  const [outletWifi, setOutletWifi] = useState('');
  const [outletOwnerId, setOutletOwnerId] = useState(owners[0]?.id || 'own-1');
  const [outletStatus, setOutletStatus] = useState<'aktif' | 'nonaktif'>('aktif');
  const [confirmDeleteOutletId, setConfirmDeleteOutletId] = useState<string | null>(null);

  // Machine form state
  const [machineFilterOutlet, setMachineFilterOutlet] = useState<string>('semua');
  const [mType, setMType] = useState<MachineType>('washer');
  const [mId, setMId] = useState(() =>
    suggestNextMachineId(
      state.machines.map((m) => m.id),
      'washer'
    )
  );
  const [mName, setMName] = useState('');
  const [mOutletId, setMOutletId] = useState(outlets[0]?.id || 'out-1');
  const [mCapacity, setMCapacity] = useState('10');
  const [mDuration, setMDuration] = useState('35');
  const [mRegPrice, setMRegPrice] = useState('15000');
  const [mMemPrice, setMMemPrice] = useState('13000');
  const [mToruId, setMToruId] = useState('');
  const [mMacAddress, setMMacAddress] = useState('');
  const [mLanIp, setMLanIp] = useState('');
  const [mError, setMError] = useState('');
  const [confirmDeleteMachineId, setConfirmDeleteMachineId] = useState<string | null>(null);
  const [machineIdDrafts, setMachineIdDrafts] = useState<Record<string, string>>({});
  const [machineMacDrafts, setMachineMacDrafts] = useState<Record<string, string>>({});
  const [machineIpDrafts, setMachineIpDrafts] = useState<Record<string, string>>({});
  const [machinePortDrafts, setMachinePortDrafts] = useState<Record<string, string>>({});
  const [machineIpSavedId, setMachineIpSavedId] = useState<string | null>(null);
  const [machineNetErrors, setMachineNetErrors] = useState<Record<string, string>>({});

  const mirrorWasherDraft = (
    setter: React.Dispatch<React.SetStateAction<Record<string, string>>>,
    machine: AppState['machines'][number],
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

  const prefillDryerFromPairedWasher = (nextId: string, nextType: MachineType, nextOutletId: string) => {
    if (nextType !== 'dryer') return;
    const pairedWasher = findPairedMachineByNumber(
      { id: nextId, name: mName, type: nextType, outletId: nextOutletId },
      state.machines,
      'washer'
    );
    if (!pairedWasher) return;
    if (pairedWasher.toruDeviceId && !mToruId.trim()) {
      setMToruId(pairedWasher.toruDeviceId);
    }
    if (pairedWasher.macAddress && !mMacAddress.trim()) {
      setMMacAddress(pairedWasher.macAddress);
    }
    if (pairedWasher.lanIp && !mLanIp.trim()) {
      setMLanIp(pairedWasher.lanIp);
    }
  };

  // Staff / Owner account form state
  const [staffFilter, setStaffFilter] = useState<'semua' | StaffRole>('semua');
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [sRole, setSRole] = useState<StaffRole>('owner');
  const [sName, setSName] = useState('');
  const [sUsername, setSUsername] = useState('');
  const [sPassword, setSPassword] = useState('');
  const [sOutletId, setSOutletId] = useState(outlets[0]?.id || 'out-1');
  const [sOwnerId, setSOwnerId] = useState(owners[0]?.id || 'own-1');
  const [sStatus, setSStatus] = useState<'aktif' | 'nonaktif'>('aktif');
  const [sError, setSError] = useState('');
  const [confirmDeleteStaffId, setConfirmDeleteStaffId] = useState<string | null>(null);

  // Customer management state
  const [custSearch, setCustSearch] = useState('');
  const [editingCustPassId, setEditingCustPassId] = useState<string | null>(null);
  const [custNewPassword, setCustNewPassword] = useState('');
  const [custPassError, setCustPassError] = useState('');

  // Server Master Admin state
  const [adminUser, setAdminUser] = useState(serverAdmin.username);
  const [adminPass, setAdminPass] = useState(serverAdmin.password);
  const [adminError, setAdminError] = useState('');
  const [copiedLinkRole, setCopiedLinkRole] = useState<Role | null>(null);

  // Coin Server state
  const [coinPriceInput, setCoinPriceInput] = useState(
    String(state.coinPricePerUnitRp || DEFAULT_COIN_PRICE_RP)
  );
  const [directCoinOutletId, setDirectCoinOutletId] = useState(outlets[0]?.id || 'out-1');
  const [directCoinAmount, setDirectCoinAmount] = useState('100');
  const [directCoinNote, setDirectCoinNote] = useState('');
  const [directCoinError, setDirectCoinError] = useState('');

  // App update form state
  const [releaseVersion, setReleaseVersion] = useState(() =>
    bumpPatchVersion(updateConfig.latestVersion)
  );
  const [releaseChannel, setReleaseChannel] = useState<AppUpdateChannel>(updateConfig.channel);
  const [releaseForce, setReleaseForce] = useState(false);
  const [releaseNotes, setReleaseNotes] = useState('');

  const ownerCount = staffAccounts.filter((s) => s.role === 'owner').length;
  const employeeCount = staffAccounts.filter((s) => s.role === 'kasir' || s.role === 'kurir').length;
  const customerCount = state.customers.length;

  const filteredMachines = useMemo(() => {
    if (machineFilterOutlet === 'semua') return state.machines;
    const defaultOutletId = outlets[0]?.id || 'out-1';
    return state.machines.filter((m) => (m.outletId || defaultOutletId) === machineFilterOutlet);
  }, [state.machines, machineFilterOutlet, outlets]);

  const filteredStaff = useMemo(() => {
    const orderRank: Record<StaffRole, number> = { owner: 0, kasir: 1, kurir: 2 };
    return staffAccounts
      .filter((s) => (staffFilter === 'semua' ? true : s.role === staffFilter))
      .sort((a, b) => orderRank[a.role] - orderRank[b.role]);
  }, [staffAccounts, staffFilter]);

  const filteredCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase();
    if (!q) return state.customers;
    return state.customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.username || '').toLowerCase().includes(q) ||
        c.memberCode.toLowerCase().includes(q)
    );
  }, [state.customers, custSearch]);

  const hasPendingUpdate = updateConfig.latestVersion !== updateConfig.currentVersion;

  const getOutletLabel = (outletId?: string) => {
    const found = outlets.find((o) => o.id === outletId) || outlets[0];
    return found ? `${found.code} · ${found.name}` : 'Pusat';
  };

  // --- Outlet handlers ---
  const resetOutletForm = () => {
    setEditingOutletId(null);
    setOutletCode('');
    setOutletName('');
    setOutletAddress('');
    setOutletPhone('');
    setOutletWifi('');
    setOutletOwnerId(owners[0]?.id || 'own-1');
    setOutletStatus('aktif');
  };

  const handleOutletSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!outletName.trim()) return;
    const nextCode =
      outletCode.trim().toUpperCase() || `OUT-${String(outlets.length + 1).padStart(2, '0')}`;
    onSaveOutlet(
      {
        id: editingOutletId || undefined,
        code: nextCode,
        name: outletName.trim(),
        address: outletAddress.trim() || '-',
        phone: outletPhone.trim() || '-',
        wifiSsid: outletWifi.trim() || undefined,
        ownerId: outletOwnerId || owners[0]?.id || 'own-1',
        status: outletStatus,
      },
      !editingOutletId
    );
    resetOutletForm();
  };

  const handleSelectEditOutlet = (outlet: Outlet) => {
    setEditingOutletId(outlet.id);
    setOutletCode(outlet.code);
    setOutletName(outlet.name);
    setOutletAddress(outlet.address);
    setOutletPhone(outlet.phone);
    setOutletWifi(outlet.wifiSsid || '');
    setOutletOwnerId(outlet.ownerId || owners[0]?.id || 'own-1');
    setOutletStatus(outlet.status);
  };

  // --- Machine handlers ---
  const handleMachineTypeChange = (nextType: MachineType) => {
    setMType(nextType);
    const nextId = suggestNextMachineId(
      state.machines.map((m) => m.id),
      nextType
    );
    setMId(nextId);
    setMDuration(nextType === 'washer' ? '35' : '40');
    setMRegPrice(nextType === 'washer' ? '15000' : '12000');
    setMMemPrice(nextType === 'washer' ? '13000' : '10000');
    setMError('');
    prefillDryerFromPairedWasher(nextId, nextType, mOutletId);
  };

  const handleAddMachineSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = mId.trim().toUpperCase();
    const numSuffix = cleanId.replace(/\D/g, '') || String(state.machines.length + 1).padStart(2, '0');
    const finalName = mName.trim() || `${mType === 'washer' ? 'Washer' : 'Dryer'} ${numSuffix}`;

    const res = onAddMachine({
      id: cleanId,
      name: finalName,
      type: mType,
      outletId: mOutletId || outlets[0]?.id || 'out-1',
      capacityKg: Math.max(1, Number(mCapacity) || 10),
      durationMinutes: Math.max(5, Number(mDuration) || 35),
      regularPrice: Math.max(0, Number(mRegPrice) || 15000),
      memberPrice: Math.max(0, Number(mMemPrice) || 13000),
      toruDeviceId: mToruId.trim() || undefined,
      macAddress: mMacAddress.trim() || undefined,
      lanIp: mLanIp.trim() || undefined,
    });

    if (!res.ok) {
      setMError(res.error || 'Gagal menambahkan mesin.');
      return;
    }

    setMError('');
    const nextIds = [...state.machines.map((m) => m.id), cleanId];
    setMId(suggestNextMachineId(nextIds, mType));
    setMName('');
    setMToruId('');
    setMMacAddress('');
    setMLanIp('');
  };

  const handleSaveMachineNetwork = (machineId: string) => {
    const target = state.machines.find((m) => m.id === machineId);
    if (!target || !onUpdateMachineToruId) return;
    const rawId = (machineIdDrafts[machineId] ?? target.toruDeviceId ?? '').trim();
    const rawMac = (machineMacDrafts[machineId] ?? target.macAddress ?? '').trim();
    const rawIp = (machineIpDrafts[machineId] ?? target.lanIp ?? '').trim();
    const rawPort = (machinePortDrafts[machineId] ?? target.lanPort ?? '').trim();
    const res = onUpdateMachineToruId(machineId, rawId, {
      macAddress: rawMac,
      lanIp: rawIp,
      lanPort: rawPort,
    });
    if (res && !res.ok) {
      setMachineNetErrors((prev) => ({
        ...prev,
        [machineId]: res.error || 'ID Perangkat atau MAC Address sudah digunakan mesin lain.',
      }));
      return;
    }
    const pairedDryer =
      target.type === 'washer'
        ? findPairedMachineByNumber(target, state.machines, 'dryer')
        : undefined;
    setMachineNetErrors((prev) => {
      if (!prev[machineId] && !(pairedDryer && prev[pairedDryer.id])) return prev;
      const next = { ...prev };
      delete next[machineId];
      if (pairedDryer) delete next[pairedDryer.id];
      return next;
    });
    setMachineIdDrafts((prev) => ({
      ...prev,
      [machineId]: rawId,
      ...(pairedDryer ? { [pairedDryer.id]: rawId } : {}),
    }));
    setMachineMacDrafts((prev) => ({
      ...prev,
      [machineId]: rawMac,
      ...(pairedDryer ? { [pairedDryer.id]: rawMac } : {}),
    }));
    setMachineIpDrafts((prev) => ({
      ...prev,
      [machineId]: rawIp,
      ...(pairedDryer ? { [pairedDryer.id]: rawIp } : {}),
    }));
    setMachinePortDrafts((prev) => ({
      ...prev,
      [machineId]: rawPort,
      ...(pairedDryer ? { [pairedDryer.id]: rawPort } : {}),
    }));
    setMachineIpSavedId(machineId);
    window.setTimeout(() => {
      setMachineIpSavedId((curr) => (curr === machineId ? null : curr));
    }, 2000);
  };

  // --- Staff handlers ---
  const resetStaffForm = () => {
    setEditingStaffId(null);
    setSRole('owner');
    setSName('');
    setSUsername('');
    setSPassword('');
    setSOutletId(outlets[0]?.id || 'out-1');
    setSOwnerId(owners[0]?.id || 'own-1');
    setSStatus('aktif');
    setSError('');
  };

  const handleStaffSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onSaveStaffAccount(
      {
        id: editingStaffId || undefined,
        role: sRole,
        name: sName.trim(),
        username: sUsername.trim(),
        password: sPassword.trim(),
        outletId: sOutletId || outlets[0]?.id || 'out-1',
        ownerId: sRole === 'owner' ? sOwnerId || owners[0]?.id || 'own-1' : undefined,
        status: sStatus,
      },
      !editingStaffId
    );
    if (!res.ok) {
      setSError(res.error || 'Gagal menyimpan akun.');
      return;
    }
    resetStaffForm();
  };

  const handleSelectEditStaff = (acc: StaffAccount) => {
    setEditingStaffId(acc.id);
    setSRole(acc.role);
    setSName(acc.name);
    setSUsername(acc.username);
    setSPassword(acc.password);
    setSOutletId(acc.outletId || outlets[0]?.id || 'out-1');
    setSOwnerId(acc.ownerId || owners[0]?.id || 'own-1');
    setSStatus(acc.status);
    setSError('');
  };

  // --- Customer password reset handler ---
  const handleSaveCustPassword = (customerId: string) => {
    const res = onResetCustomerPassword(customerId, custNewPassword);
    if (!res.ok) {
      setCustPassError(res.error || 'Password tidak valid.');
      return;
    }
    setEditingCustPassId(null);
    setCustNewPassword('');
    setCustPassError('');
  };

  // --- Server Admin handler ---
  const handleServerAdminSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onSaveServerAdmin({
      username: adminUser.trim(),
      password: adminPass.trim(),
    });
    if (!res.ok) {
      setAdminError(res.error || 'Gagal menyimpan akun Pusat Server.');
      return;
    }
    setAdminError('');
  };

  // --- App Update handler ---
  const handlePublishSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanVersion = releaseVersion.trim();
    if (!cleanVersion) return;
    onPublishAppUpdate({
      version: cleanVersion,
      channel: releaseChannel,
      forceUpdate: releaseForce,
      notes: releaseNotes.trim() || `Pembaruan aplikasi versi ${cleanVersion}.`,
    });
    setReleaseVersion(bumpPatchVersion(cleanVersion));
    setReleaseNotes('');
    setReleaseForce(false);
  };

  return (
    <div className="space-y-5">
      {/* Top Hierarchy Banner: Owner, Karyawan, Customer under Pusat Server */}
      <section className="overflow-hidden rounded-xl border border-white/40 bg-white/60 shadow-lg backdrop-blur-md">
        <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
              <Server className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Pusat Server · Pengelola Utama
              </h2>
              <p className="text-xs text-slate-700">
                Owner, Karyawan (Kasir &amp; Kurir), dan Customer seluruhnya berada di bawah naungan Pusat Server.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 font-mono text-xs tabular-nums">
            <div className="rounded-lg bg-slate-900 px-3 py-2 text-white">
              <span className="block font-sans text-[10px] font-medium text-slate-300">Coin Server</span>
              <span className="font-bold text-amber-300">∞ Unlimited</span>
            </div>
            <div className="rounded-lg bg-white/75 px-3 py-2">
              <span className="block font-sans text-[10px] font-medium text-slate-500">Outlet</span>
              <span className="font-bold text-slate-900">{outlets.length}</span>
            </div>
            <div className="rounded-lg bg-white/75 px-3 py-2">
              <span className="block font-sans text-[10px] font-medium text-slate-500">Owner</span>
              <span className="font-bold text-slate-900">{ownerCount}</span>
            </div>
            <div className="rounded-lg bg-white/75 px-3 py-2">
              <span className="block font-sans text-[10px] font-medium text-slate-500">Karyawan</span>
              <span className="font-bold text-slate-900">{employeeCount}</span>
            </div>
            <div className="rounded-lg bg-white/75 px-3 py-2">
              <span className="block font-sans text-[10px] font-medium text-slate-500">Customer</span>
              <span className="font-bold text-slate-900">{customerCount}</span>
            </div>
          </div>
        </div>
      </section>

      {/* OUTLET TAB */}
      {activeTab === 'outlet' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[360px_1fr]">
          <form
            onSubmit={handleOutletSubmit}
            className="h-fit space-y-3 rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md"
          >
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Building2 className="h-4 w-4 text-teal-800" />
                {editingOutletId ? 'Edit Outlet' : 'Tambah Outlet Baru'}
              </h3>
              {editingOutletId && (
                <button
                  type="button"
                  onClick={resetOutletForm}
                  className="text-xs font-medium text-teal-800 hover:underline"
                >
                  Batal
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Kode</label>
                <input
                  type="text"
                  value={outletCode}
                  onChange={(e) => setOutletCode(e.target.value)}
                  placeholder={`OUT-${String(outlets.length + 1).padStart(2, '0')}`}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">Nama Outlet</label>
                <input
                  type="text"
                  required
                  value={outletName}
                  onChange={(e) => setOutletName(e.target.value)}
                  placeholder="Contoh: Nona Laundry Cabang 2"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Alamat</label>
              <input
                type="text"
                value={outletAddress}
                onChange={(e) => setOutletAddress(e.target.value)}
                placeholder="Jl. Merdeka No. 12"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">No. Telepon</label>
                <input
                  type="tel"
                  value={outletPhone}
                  onChange={(e) => setOutletPhone(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Status</label>
                <select
                  value={outletStatus}
                  onChange={(e) =>
                    setOutletStatus(e.target.value === 'nonaktif' ? 'nonaktif' : 'aktif')
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  <option value="aktif">Aktif</option>
                  <option value="nonaktif">Nonaktif</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Grup Owner Pemilik Outlet
              </label>
              <select
                value={outletOwnerId}
                onChange={(e) => setOutletOwnerId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {owners.map((ow) => (
                  <option key={ow.id} value={ow.id}>
                    {ow.code} · {ow.brandName} ({ow.name})
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[10px] text-slate-500">
                Outlet dengan grup Owner yang sama otomatis berbagi saldo, kuota &amp; poin member.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Nama Wi-Fi Lokal (Opsional)
              </label>
              <input
                type="text"
                value={outletWifi}
                onChange={(e) => setOutletWifi(e.target.value)}
                placeholder="Catatan SSID router cabang"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" />
              {editingOutletId ? 'Simpan Perubahan Outlet' : 'Tambahkan Outlet'}
            </button>
          </form>

          <section className="overflow-hidden rounded-xl border border-white/40 bg-white/65 shadow-lg backdrop-blur-md">
            <div className="border-b border-slate-200/70 px-5 py-4">
              <h3 className="text-sm font-bold text-slate-900">Daftar Outlet Terdaftar</h3>
            </div>
            <div className="divide-y divide-slate-200/60">
              {outlets.map((outlet) => {
                const defaultOutletId = outlets[0]?.id || 'out-1';
                const machineCount = state.machines.filter(
                  (m) => (m.outletId || defaultOutletId) === outlet.id
                ).length;
                const staffCount = staffAccounts.filter(
                  (s) => (s.outletId || defaultOutletId) === outlet.id
                ).length;
                return (
                  <div
                    key={outlet.id}
                    className="flex flex-col gap-3 p-4 hover:bg-white/40 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <div className="h-14 w-20 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 flex items-center justify-center">
                        {outlet.photoUrl ? (
                          <img
                            src={outlet.photoUrl}
                            alt={`Foto ${outlet.name}`}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Building2 className="h-5 w-5 text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-900">
                            {outlet.code}
                          </span>
                          <span className="text-sm font-semibold text-slate-900">{outlet.name}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              outlet.status === 'aktif'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {outlet.status === 'aktif' ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          {outlet.address} · {outlet.phone}
                          {outlet.wifiSsid ? ` · Wi-Fi: ${outlet.wifiSsid}` : ''}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-teal-800">
                          {(() => {
                            const ow = owners.find((x) => x.id === (outlet.ownerId || owners[0]?.id));
                            return ow ? `Owner: ${ow.code} · ${ow.brandName} · ` : '';
                          })()}
                          {machineCount} mesin · {staffCount} akun owner/karyawan
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelectEditOutlet(outlet)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Pencil className="h-3 w-3" />
                        Edit
                      </button>
                      {outlets.length > 1 &&
                        (confirmDeleteOutletId === outlet.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteOutlet(outlet.id);
                                setConfirmDeleteOutletId(null);
                              }}
                              className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                            >
                              Yakin Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteOutletId(null)}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-600"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteOutletId(outlet.id)}
                            aria-label={`Hapus ${outlet.name}`}
                            className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* MESIN TAB */}
      {activeTab === 'mesin' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[360px_1fr]">
          <form
            onSubmit={handleAddMachineSubmit}
            className="h-fit space-y-3 rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md"
          >
            <h3 className="text-sm font-bold text-slate-900">Tambah Mesin Baru</h3>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Outlet</label>
              <select
                value={mOutletId}
                onChange={(e) => setMOutletId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              >
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.code} · {o.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Tipe Mesin</label>
                <select
                  value={mType}
                  onChange={(e) =>
                    handleMachineTypeChange(e.target.value === 'dryer' ? 'dryer' : 'washer')
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  <option value="washer">Washer</option>
                  <option value="dryer">Dryer</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">ID Mesin</label>
                <input
                  type="text"
                  required
                  value={mId}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setMId(nextVal);
                    setMError('');
                    prefillDryerFromPairedWasher(nextVal, mType, mOutletId);
                  }}
                  placeholder="W-07"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Nama Mesin</label>
              <input
                type="text"
                value={mName}
                onChange={(e) => setMName(e.target.value)}
                placeholder={`Contoh: ${mType === 'washer' ? 'Washer 07' : 'Dryer 07'}`}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Kapasitas (kg)</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={mCapacity}
                  onChange={(e) => setMCapacity(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Durasi (mnt)</label>
                <input
                  type="number"
                  min={5}
                  required
                  value={mDuration}
                  onChange={(e) => setMDuration(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Tarif Reguler (Rp)</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={mRegPrice}
                  onChange={(e) => setMRegPrice(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Tarif Member (Rp)</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={mMemPrice}
                  onChange={(e) => setMMemPrice(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">ID Perangkat</label>
                <input
                  type="text"
                  value={mToruId}
                  onChange={(e) => setMToruId(e.target.value)}
                  placeholder="UNIT-01 / 32c0..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">MAC Address</label>
                <input
                  type="text"
                  value={mMacAddress}
                  onChange={(e) => setMMacAddress(e.target.value)}
                  placeholder="dc:84:03:96:b2:c9"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">IP Wi-Fi LAN</label>
                <input
                  type="text"
                  value={mLanIp}
                  onChange={(e) => setMLanIp(e.target.value)}
                  placeholder="192.168.1.50"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            {mError && <p className="text-xs font-medium text-red-700">{mError}</p>}

            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambahkan Mesin
            </button>
          </form>

          <section className="overflow-hidden rounded-xl border border-white/40 bg-white/65 shadow-lg backdrop-blur-md">
            <div className="flex flex-col gap-2 border-b border-slate-200/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-sm font-bold text-slate-900">Daftar Mesin per Outlet</h3>
              <select
                value={machineFilterOutlet}
                onChange={(e) => setMachineFilterOutlet(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
              >
                <option value="semua">Semua Outlet ({state.machines.length})</option>
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.code} · {o.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="divide-y divide-slate-200/60">
              {filteredMachines.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-600">
                  Belum ada mesin di outlet ini.
                </p>
              ) : (
                filteredMachines.map((m) => {
                  const assignedOutletId = m.outletId || outlets[0]?.id || 'out-1';
                  const draftId = machineIdDrafts[m.id] ?? m.toruDeviceId ?? '';
                  const draftMac = machineMacDrafts[m.id] ?? m.macAddress ?? '';
                  const draftIp = machineIpDrafts[m.id] ?? m.lanIp ?? '';
                  const draftPort = machinePortDrafts[m.id] ?? m.lanPort ?? '';
                  const netDirty =
                    draftId.trim() !== (m.toruDeviceId || '').trim() ||
                    draftMac.trim() !== (m.macAddress || '').trim() ||
                    draftIp.trim() !== (m.lanIp || '').trim() ||
                    draftPort.trim() !== (m.lanPort || '').trim();
                  const justSaved = machineIpSavedId === m.id;
                  const netError = machineNetErrors[m.id];
                  return (
                    <div
                      key={m.id}
                      className="flex flex-col gap-3 p-4 hover:bg-white/40"
                    >
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-slate-900">{m.id}</span>
                            <span className="text-sm font-semibold text-slate-900">{m.name}</span>
                            <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
                              {m.type}
                            </span>
                            {m.toruDeviceId ? (
                              <span className="inline-flex items-center gap-1 rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                                ID: {m.toruDeviceId}
                              </span>
                            ) : (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                ID belum diatur
                              </span>
                            )}
                            {m.macAddress ? (
                              <span className="inline-flex items-center gap-1 rounded bg-indigo-950 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-300">
                                MAC: {m.macAddress}
                              </span>
                            ) : (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                MAC belum diatur
                              </span>
                            )}
                            {m.lanIp ? (
                              <span className="inline-flex items-center gap-1 rounded bg-teal-900 px-1.5 py-0.5 font-mono text-[10px] text-teal-100">
                                <Wifi className="h-2.5 w-2.5" />
                                {m.lanIp}
                                {m.lanPort ? `:${m.lanPort}` : ''}
                              </span>
                            ) : (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                IP opsional
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-600">
                            {m.capacityKg} kg · {Math.round(m.durationSeconds / 60)} mnt · Reguler{' '}
                            {formatRupiah(m.regularPrice)} / Member {formatRupiah(m.memberPrice)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <select
                            aria-label={`Pilih outlet untuk ${m.id}`}
                            value={assignedOutletId}
                            onChange={(e) => onAssignMachineOutlet(m.id, e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800 focus:border-teal-700 focus:outline-none"
                          >
                            {outlets.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.code}
                              </option>
                            ))}
                          </select>
                          {confirmDeleteMachineId === m.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteMachine(m.id);
                                  setConfirmDeleteMachineId(null);
                                }}
                                className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                              >
                                Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteMachineId(null)}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-600"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMachineId(m.id)}
                              aria-label={`Hapus ${m.id}`}
                              className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {onUpdateMachineToruId && (
                        <div className="flex flex-col gap-1.5 rounded-lg border border-slate-200/80 bg-white/75 px-3 py-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-semibold text-slate-700">
                              ID Perangkat
                            </span>
                            <input
                              type="text"
                              aria-label={`ID Perangkat mesin ${m.id}`}
                              value={draftId}
                              onChange={(e) => {
                                mirrorWasherDraft(setMachineIdDrafts, m, e.target.value);
                                if (netError) {
                                  setMachineNetErrors((prev) => {
                                    const next = { ...prev };
                                    delete next[m.id];
                                    return next;
                                  });
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveMachineNetwork(m.id);
                                }
                              }}
                              placeholder="32c050..."
                              className={`w-36 rounded-md border px-2.5 py-1 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none ${
                                netError
                                  ? 'border-red-500 bg-red-50'
                                  : draftId.trim() !== (m.toruDeviceId || '').trim()
                                  ? 'border-amber-400 bg-amber-50'
                                  : 'border-slate-300 bg-white'
                              }`}
                            />
                            <span className="text-[11px] font-semibold text-slate-700">
                              MAC Address
                            </span>
                            <input
                              type="text"
                              aria-label={`MAC address mesin ${m.id}`}
                              value={draftMac}
                              onChange={(e) => {
                                mirrorWasherDraft(setMachineMacDrafts, m, e.target.value);
                                if (netError) {
                                  setMachineNetErrors((prev) => {
                                    const next = { ...prev };
                                    delete next[m.id];
                                    return next;
                                  });
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveMachineNetwork(m.id);
                                }
                              }}
                              placeholder="dc:84:03:96:b2:c9"
                              className={`w-40 rounded-md border px-2.5 py-1 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none ${
                                netError
                                  ? 'border-red-500 bg-red-50'
                                  : draftMac.trim() !== (m.macAddress || '').trim()
                                  ? 'border-amber-400 bg-amber-50'
                                  : 'border-slate-300 bg-white'
                              }`}
                            />
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                              <Wifi className="h-3 w-3 text-teal-700" />
                              IP
                            </span>
                            <input
                              type="text"
                              aria-label={`IP address mesin ${m.id}`}
                              value={draftIp}
                              onChange={(e) =>
                                mirrorWasherDraft(setMachineIpDrafts, m, e.target.value)
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveMachineNetwork(m.id);
                                }
                              }}
                              placeholder="192.168.1.50"
                              className={`w-36 rounded-md border px-2.5 py-1 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none ${
                                draftIp.trim() !== (m.lanIp || '').trim()
                                  ? 'border-amber-400 bg-amber-50'
                                  : 'border-slate-300 bg-white'
                              }`}
                            />
                            <input
                              type="text"
                              aria-label={`Port mesin ${m.id}`}
                              value={draftPort}
                              onChange={(e) =>
                                mirrorWasherDraft(setMachinePortDrafts, m, e.target.value)
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveMachineNetwork(m.id);
                                }
                              }}
                              placeholder="Port"
                              className={`w-20 rounded-md border px-2 py-1 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:outline-none ${
                                draftPort.trim() !== (m.lanPort || '').trim()
                                  ? 'border-amber-400 bg-amber-50'
                                  : 'border-slate-300 bg-white'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveMachineNetwork(m.id)}
                              disabled={!netDirty && !justSaved}
                              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                justSaved
                                  ? 'bg-emerald-700 text-white'
                                  : netDirty
                                  ? 'bg-teal-700 text-white hover:bg-teal-800'
                                  : 'border border-slate-200 bg-slate-100 text-slate-400 cursor-default'
                              }`}
                            >
                              {justSaved ? (
                                <>
                                  <CheckCircle2 className="h-3 w-3" />
                                  Tersimpan
                                </>
                              ) : (
                                'Simpan'
                              )}
                            </button>
                          </div>
                          {netError && (
                            <p className="text-[11px] font-medium text-red-700">{netError}</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      )}

      {/* COIN & DISTRIBUSI TAB */}
      {activeTab === 'coin' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[360px_1fr]">
            <div className="space-y-4">
              {/* Direct Send Unlimited Coin to Outlet */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const amt = Math.max(0, Math.round(Number(directCoinAmount) || 0));
                  const res = onDirectSendOutletCoin(
                    directCoinOutletId || outlets[0]?.id || 'out-1',
                    amt,
                    directCoinNote.trim() || undefined
                  );
                  if (!res.ok) {
                    setDirectCoinError(res.error || 'Gagal mengirim coin.');
                    return;
                  }
                  setDirectCoinError('');
                  setDirectCoinNote('');
                }}
                className="space-y-3 rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md"
              >
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Coins className="h-4 w-4 text-amber-600" />
                    Kirim Coin ke Outlet
                  </h3>
                  <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                    Stok: ∞ Unlimited
                  </span>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Outlet Tujuan</label>
                  <select
                    value={directCoinOutletId}
                    onChange={(e) => setDirectCoinOutletId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                  >
                    {outlets.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.code} · {o.name} ({o.coinBalance ?? 0} Coin)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Jumlah Coin</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={directCoinAmount}
                    onChange={(e) => {
                      setDirectCoinAmount(e.target.value);
                      setDirectCoinError('');
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Catatan (Opsional)</label>
                  <input
                    type="text"
                    value={directCoinNote}
                    onChange={(e) => setDirectCoinNote(e.target.value)}
                    placeholder="Contoh: Pembelian tunai / bonus outlet"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>

                {directCoinError && <p className="text-xs font-medium text-red-700">{directCoinError}</p>}

                <button
                  type="submit"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Kirim Coin ke Outlet
                </button>
              </form>

              {/* Price per Coin config */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const parsed = Math.max(100, Math.round(Number(coinPriceInput) || DEFAULT_COIN_PRICE_RP));
                  onSetCoinPrice(parsed);
                  setCoinPriceInput(String(parsed));
                }}
                className="space-y-3 rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md"
              >
                <h3 className="text-sm font-bold text-slate-900">Harga Jual Coin ke Owner</h3>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Harga per 1 Coin (Rp)</label>
                  <input
                    type="number"
                    min={100}
                    step={100}
                    required
                    value={coinPriceInput}
                    onChange={(e) => setCoinPriceInput(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-teal-700 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  Simpan Harga Coin
                </button>
              </form>
            </div>

            <div className="space-y-5">
              {/* Owner Coin Purchase Requests */}
              <section className="overflow-hidden rounded-xl border border-white/40 bg-white/65 shadow-lg backdrop-blur-md">
                <div className="border-b border-slate-200/70 px-5 py-4">
                  <h3 className="text-sm font-bold text-slate-900">
                    Permintaan Beli Coin dari Owner
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    Setujui pembelian agar Coin otomatis masuk ke saldo Outlet tujuan.
                  </p>
                </div>
                <div className="divide-y divide-slate-200/60">
                  {(state.coinPurchaseRequests || []).length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-600">
                      Belum ada pengajuan pembelian coin dari Owner.
                    </p>
                  ) : (
                    (state.coinPurchaseRequests || []).map((req) => (
                      <div
                        key={req.id}
                        className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-bold text-slate-900">
                              +{req.coinAmount} Coin
                            </span>
                            <span className="text-xs font-semibold text-teal-900">
                              → {req.outletName}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                req.status === 'disetujui'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : req.status === 'ditolak'
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {req.status === 'disetujui'
                                ? 'Disetujui'
                                : req.status === 'ditolak'
                                ? 'Ditolak'
                                : 'Menunggu'}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-600">
                            {formatRupiah(req.totalPriceRp)} · Oleh {req.requestedBy} ·{' '}
                            {formatDateTime(req.createdAt)}
                            {req.paymentNote ? ` · ${req.paymentNote}` : ''}
                          </p>
                        </div>
                        {req.status === 'menunggu' && (
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onResolveCoinPurchaseRequest(req.id, 'disetujui')}
                              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                            >
                              Setujui &amp; Kirim
                            </button>
                            <button
                              type="button"
                              onClick={() => onResolveCoinPurchaseRequest(req.id, 'ditolak')}
                              className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                            >
                              Tolak
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* Outlet & Employee Coin Summary */}
              <section className="overflow-hidden rounded-xl border border-white/40 bg-white/65 shadow-lg backdrop-blur-md">
                <div className="border-b border-slate-200/70 px-5 py-4">
                  <h3 className="text-sm font-bold text-slate-900">
                    Saldo Coin Outlet &amp; Pegangan Karyawan
                  </h3>
                </div>
                <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
                  {outlets.map((o) => {
                    const outletEmployees = staffAccounts.filter(
                      (s) =>
                        (s.role === 'kasir' || s.role === 'kurir') &&
                        (s.outletId || outlets[0]?.id) === o.id
                    );
                    return (
                      <div key={o.id} className="rounded-xl border border-slate-200 bg-white/85 p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-[10px] font-bold text-slate-500">{o.code}</p>
                            <p className="truncate text-xs font-bold text-slate-900">{o.name}</p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span className="rounded-lg bg-teal-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-teal-900">
                              Outlet: {o.coinBalance ?? 0} Coin
                            </span>
                            <span className="rounded-lg bg-amber-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-amber-900">
                              Karyawan: {o.employeeCoinBalance ?? 0} Coin
                            </span>
                          </div>
                        </div>
                        <div className="border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                          {outletEmployees.length > 0 ? (
                            <p>
                              Dipakai bersama:{' '}
                              <span className="font-medium text-slate-800">
                                {outletEmployees
                                  .map((emp) => `${emp.name} (${emp.role})`)
                                  .join(', ')}
                              </span>
                            </p>
                          ) : (
                            <p>Belum ada Kasir/Kurir terdaftar di outlet ini.</p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>

          {/* Coin Ledger */}
          <section className="overflow-hidden rounded-xl border border-white/40 bg-white/65 shadow-lg backdrop-blur-md">
            <div className="border-b border-slate-200/70 px-5 py-4">
              <h3 className="text-sm font-bold text-slate-900">Log Pemakaian &amp; Pembelian Coin</h3>
            </div>
            <div className="divide-y divide-slate-200/60">
              {(state.coinTransactions || []).length === 0 ? (
                <p className="p-5 text-center text-xs text-slate-600">Belum ada aktivitas coin.</p>
              ) : (
                (state.coinTransactions || []).slice(0, 20).map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between gap-3 px-5 py-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{tx.description}</p>
                      <p className="text-[11px] text-slate-500">
                        {tx.outletName} · {formatDateTime(tx.createdAt)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 font-mono font-bold tabular-nums ${
                        tx.deltaCoin > 0 ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {tx.deltaCoin > 0 ? `+${tx.deltaCoin}` : tx.deltaCoin} Coin
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* PENGGUNA & AKSES TAB (Owner, Karyawan, Customer under Pusat Server) */}
      {activeTab === 'pengguna' && (
        <div className="space-y-5">
          {/* Owner & Karyawan Management */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[360px_1fr]">
            <form
              onSubmit={handleStaffSubmit}
              className="h-fit space-y-3 rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md"
            >
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Users className="h-4 w-4 text-teal-800" />
                  {editingStaffId ? 'Edit Akun Owner / Karyawan' : 'Tambah Owner / Karyawan'}
                </h3>
                {editingStaffId && (
                  <button
                    type="button"
                    onClick={resetStaffForm}
                    className="text-xs font-medium text-teal-800 hover:underline"
                  >
                    Batal
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Peran</label>
                  <select
                    value={sRole}
                    onChange={(e) => setSRole(e.target.value as StaffRole)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                  >
                    <option value="owner">Owner</option>
                    <option value="kasir">Kasir (Karyawan)</option>
                    <option value="kurir">Kurir (Karyawan)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Status</label>
                  <select
                    value={sStatus}
                    onChange={(e) =>
                      setSStatus(e.target.value === 'nonaktif' ? 'nonaktif' : 'aktif')
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                  >
                    <option value="aktif">Aktif</option>
                    <option value="nonaktif">Nonaktif</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Nama Lengkap</label>
                <input
                  type="text"
                  required
                  value={sName}
                  onChange={(e) => {
                    setSName(e.target.value);
                    setSError('');
                  }}
                  placeholder="Contoh: Andi (Kasir Malam)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Outlet Penugasan</label>
                <select
                  value={sOutletId}
                  onChange={(e) => setSOutletId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                >
                  {outlets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code} · {o.name}
                    </option>
                  ))}
                </select>
              </div>

              {sRole === 'owner' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Grup Owner (Kepemilikan Outlet)
                  </label>
                  <select
                    value={sOwnerId}
                    onChange={(e) => setSOwnerId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                  >
                    {owners.map((ow) => (
                      <option key={ow.id} value={ow.id}>
                        {ow.code} · {ow.brandName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Username</label>
                  <input
                    type="text"
                    required
                    value={sUsername}
                    onChange={(e) => {
                      setSUsername(e.target.value);
                      setSError('');
                    }}
                    placeholder="kasir2.nona"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Password</label>
                  <input
                    type="text"
                    required
                    minLength={4}
                    value={sPassword}
                    onChange={(e) => {
                      setSPassword(e.target.value);
                      setSError('');
                    }}
                    placeholder="Min. 4 karakter"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
              </div>

              {sError && <p className="text-xs font-medium text-red-700">{sError}</p>}

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Plus className="h-3.5 w-3.5" />
                {editingStaffId ? 'Simpan Perubahan Akun' : 'Tambahkan Akun'}
              </button>
            </form>

            <section className="overflow-hidden rounded-xl border border-white/40 bg-white/65 shadow-lg backdrop-blur-md">
              <div className="flex flex-col gap-2 border-b border-slate-200/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Daftar Owner &amp; Karyawan (di bawah Pusat Server)
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    Kelola akses login Owner, Kasir, dan Kurir di setiap outlet.
                  </p>
                </div>
                <select
                  value={staffFilter}
                  onChange={(e) => setStaffFilter(e.target.value as 'semua' | StaffRole)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-700 focus:outline-none"
                >
                  <option value="semua">Semua ({staffAccounts.length})</option>
                  <option value="owner">Owner ({ownerCount})</option>
                  <option value="kasir">Kasir</option>
                  <option value="kurir">Kurir</option>
                </select>
              </div>
              <div className="divide-y divide-slate-200/60">
                {filteredStaff.map((acc) => {
                  const isOwner = acc.role === 'owner';
                  const isKurir = acc.role === 'kurir';
                  const RoleBadgeIcon = isOwner ? ShieldCheck : isKurir ? Truck : UserCheck;
                  return (
                    <div
                      key={acc.id}
                      className="flex flex-col gap-3 p-4 hover:bg-white/40 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                              isOwner
                                ? 'bg-slate-900 text-white'
                                : isKurir
                                ? 'bg-indigo-100 text-indigo-800'
                                : 'bg-teal-100 text-teal-800'
                            }`}
                          >
                            <RoleBadgeIcon className="h-3 w-3" />
                            {acc.role}
                          </span>
                          <span className="text-sm font-semibold text-slate-900">{acc.name}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              acc.status === 'aktif'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-red-100 text-red-700'
                            }`}
                          >
                            {acc.status === 'aktif' ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-600">
                          Login:{' '}
                          <span className="font-mono font-semibold text-slate-900">
                            {acc.username}
                          </span>{' '}
                          / <span className="font-mono">{acc.password}</span> ·{' '}
                          {getOutletLabel(acc.outletId)}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onToggleStaffStatus(acc.id)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {acc.status === 'aktif' ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectEditStaff(acc)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </button>
                        {confirmDeleteStaffId === acc.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteStaffAccount(acc.id);
                                setConfirmDeleteStaffId(null);
                              }}
                              className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                            >
                              Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteStaffId(null)}
                              className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-600"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteStaffId(acc.id)}
                            aria-label={`Hapus ${acc.name}`}
                            className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Customer Management under Pusat Server */}
          <section className="overflow-hidden rounded-xl border border-white/40 bg-white/65 shadow-lg backdrop-blur-md">
            <div className="flex flex-col gap-3 border-b border-slate-200/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Daftar Customer ({state.customers.length})
                </h3>
                <p className="text-[11px] text-slate-600">
                  Pusat Server dapat menonaktifkan/mengaktifkan akses dan mereset password pelanggan.
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={custSearch}
                  onChange={(e) => setCustSearch(e.target.value)}
                  placeholder="Cari nama, HP, username..."
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>
            <div className="divide-y divide-slate-200/60">
              {filteredCustomers.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-600">Customer tidak ditemukan.</p>
              ) : (
                filteredCustomers.map((c) => {
                  const isActive = c.status !== 'nonaktif';
                  const isEditingPass = editingCustPassId === c.id;
                  return (
                    <div
                      key={c.id}
                      className="flex flex-col gap-2.5 p-4 hover:bg-white/40 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-700">
                            {c.memberCode}
                          </span>
                          <span className="text-sm font-semibold text-slate-900">{c.name}</span>
                          <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                            {getMembershipLabel(c.membershipCategory)}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              isActive
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-red-100 text-red-700'
                            }`}
                          >
                            {isActive ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {c.phone}
                          {c.username ? ` · @${c.username}` : ''} · Saldo{' '}
                          {formatRupiah(c.balance)} · {c.totalOrders} pesanan
                        </p>
                        {isEditingPass && (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={custNewPassword}
                              onChange={(e) => {
                                setCustNewPassword(e.target.value);
                                setCustPassError('');
                              }}
                              placeholder="Password baru (min. 4)"
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveCustPassword(c.id)}
                              className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCustPassId(null);
                                setCustNewPassword('');
                                setCustPassError('');
                              }}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600"
                            >
                              Batal
                            </button>
                            {custPassError && (
                              <span className="text-xs font-medium text-red-700">
                                {custPassError}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCustPassId(c.id);
                            setCustNewPassword(c.password || DEFAULT_CUSTOMER_PASSWORD);
                            setCustPassError('');
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Reset Password
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleCustomerStatus(c.id)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {isActive ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Master Server Credentials & Role Direct Links */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[360px_1fr]">
            <form
              onSubmit={handleServerAdminSubmit}
              className="h-fit space-y-3 rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md"
            >
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <KeyRound className="h-4 w-4 text-slate-900" />
                Akun Utama Pusat Server
              </h3>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Username Server</label>
                <input
                  type="text"
                  required
                  value={adminUser}
                  onChange={(e) => {
                    setAdminUser(e.target.value);
                    setAdminError('');
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Password Server</label>
                <input
                  type="text"
                  required
                  minLength={4}
                  value={adminPass}
                  onChange={(e) => {
                    setAdminPass(e.target.value);
                    setAdminError('');
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              {adminError && <p className="text-xs font-medium text-red-700">{adminError}</p>}
              <button
                type="submit"
                className="w-full rounded-lg bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Simpan Akun Pusat Server
              </button>
            </form>

            <section className="rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900">Link Login Langsung per Peran</h3>
              {ROLE_SHARE_META.map((item) => {
                const link = getRoleShareUrl(item.id);
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white/80 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900">
                        {item.label}{' '}
                        <span className="font-normal text-slate-500">— {item.desc}</span>
                      </p>
                      <p className="truncate font-mono text-[11px] text-slate-600">{link}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(link).then(() => {
                          setCopiedLinkRole(item.id);
                          window.setTimeout(() => setCopiedLinkRole(null), 1800);
                        });
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {copiedLinkRole === item.id ? (
                        <>
                          <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                          Tersalin
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Salin Link
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </section>
          </div>
        </div>
      )}

      {/* PEMBARUAN APLIKASI TAB */}
      {activeTab === 'update' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[400px_1fr]">
          <div className="space-y-4">
            <form
              onSubmit={handlePublishSubmit}
              className="space-y-3 rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md"
            >
              <h3 className="text-sm font-bold text-slate-900">Publikasikan Pembaruan Aplikasi</h3>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Versi Baru</label>
                  <input
                    type="text"
                    required
                    value={releaseVersion}
                    onChange={(e) => setReleaseVersion(e.target.value)}
                    placeholder="1.0.1"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Jalur Rilis</label>
                  <select
                    value={releaseChannel}
                    onChange={(e) =>
                      setReleaseChannel(e.target.value === 'beta' ? 'beta' : 'stable')
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                  >
                    <option value="stable">Stabil</option>
                    <option value="beta">Beta</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Catatan Rilis</label>
                <textarea
                  rows={3}
                  value={releaseNotes}
                  onChange={(e) => setReleaseNotes(e.target.value)}
                  placeholder="Perbaikan bug, fitur baru, penyesuaian tarif..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-800">
                <input
                  type="checkbox"
                  checked={releaseForce}
                  onChange={(e) => setReleaseForce(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                Wajib perbarui (tampilkan ke Owner, Karyawan &amp; Customer)
              </label>

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Upload className="h-3.5 w-3.5" />
                Publikasikan Pembaruan
              </button>
            </form>

            {/* Operational Toggles */}
            <div className="space-y-3 rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md">
              <h3 className="text-sm font-bold text-slate-900">Pengaturan Pembaruan &amp; Sistem</h3>

              <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-slate-800">
                <span>Pembaruan otomatis di perangkat</span>
                <input
                  type="checkbox"
                  checked={updateConfig.autoUpdateEnabled}
                  onChange={(e) => onUpdateAppSettings({ autoUpdateEnabled: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-slate-800">
                <span>Wajib update untuk versi terbaru</span>
                <input
                  type="checkbox"
                  checked={updateConfig.forceUpdate}
                  onChange={(e) => onUpdateAppSettings({ forceUpdate: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
              </label>

              <div className="space-y-2 border-t border-slate-200/70 pt-3">
                <label className="flex cursor-pointer items-center justify-between gap-3 text-xs font-semibold text-slate-900">
                  <span className="inline-flex items-center gap-1.5">
                    <Wrench className="h-3.5 w-3.5 text-amber-700" />
                    Mode Pemeliharaan (Maintenance)
                  </span>
                  <input
                    type="checkbox"
                    checked={updateConfig.maintenanceMode}
                    onChange={(e) => onUpdateAppSettings({ maintenanceMode: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-amber-600"
                  />
                </label>
                <input
                  type="text"
                  value={updateConfig.maintenanceMessage}
                  onChange={(e) => onUpdateAppSettings({ maintenanceMessage: e.target.value })}
                  placeholder="Pesan untuk Owner, Kasir, Kurir & Customer"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="space-y-4">
            {/* Active Version Card */}
            <section className="rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-600">Status Versi Aplikasi</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    v{updateConfig.currentVersion}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Versi terbaru:{' '}
                    <span className="font-mono font-semibold text-teal-800">
                      v{updateConfig.latestVersion}
                    </span>{' '}
                    ({updateConfig.channel === 'beta' ? 'Beta' : 'Stabil'})
                  </p>
                </div>
                {hasPendingUpdate ? (
                  <button
                    type="button"
                    onClick={onApplyAppUpdate}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Terapkan v{updateConfig.latestVersion} Sekarang
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 px-3 py-2 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="h-4 w-4" />
                    Sudah versi terbaru
                  </span>
                )}
              </div>
              {updateConfig.releaseNotes && (
                <p className="mt-3 rounded-lg border border-slate-200 bg-white/80 px-3 py-2 text-xs text-slate-700">
                  {updateConfig.releaseNotes}
                </p>
              )}
            </section>

            {/* Release History */}
            <section className="overflow-hidden rounded-xl border border-white/40 bg-white/65 shadow-lg backdrop-blur-md">
              <div className="border-b border-slate-200/70 px-5 py-4">
                <h3 className="text-sm font-bold text-slate-900">Riwayat Rilis</h3>
              </div>
              <div className="divide-y divide-slate-200/60">
                {updateConfig.history.map((rel) => (
                  <div key={rel.id} className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-bold text-slate-900">
                          v{rel.version}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            rel.channel === 'beta'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-teal-100 text-teal-800'
                          }`}
                        >
                          {rel.channel === 'beta' ? 'Beta' : 'Stabil'}
                        </span>
                        {rel.forceUpdate && (
                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">
                            Wajib
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-slate-500">
                        {formatDateTime(rel.publishedAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-700">{rel.notes}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {activeTab === 'iot' && (
        <ServerIoTSettingsPanel
          state={state}
          cloudDevices={cloudDevices}
          onRefreshIoTNetwork={onRefreshIoTNetwork}
          onUpdateMachineToruId={onUpdateMachineToruId}
          onSaveToruConfig={onSaveToruConfig}
          onRemoteStart={onRemoteStart}
          onRemoteStop={onRemoteStop}
          onSimulateCoin={onSimulateCoin}
          onCompleteIoTScreenPayment={onCompleteIoTScreenPayment}
        />
      )}

      <p className="text-center text-[11px] text-white/85 drop-shadow-xs">
        Catatan: Data outlet, mesin, akun pengguna, dan pengaturan pembaruan tersimpan lokal di browser perangkat ini.
        Untuk sinkronisasi online antar perangkat cabang, gunakan database pusat.
      </p>
    </div>
  );
}
