import { useEffect, useRef, useState } from 'react';
import {
  Coins,
  Eye,
  EyeOff,
  LayoutDashboard,
  LogOut,
  Menu,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import { CustomerView, type CustomerTab } from './components/CustomerView';
import { KasirView, type KasirTab } from './components/KasirView';
import { KurirView, type KurirTab } from './components/KurirView';
import { OwnerView, type OwnerTab } from './components/OwnerView';
import { PullToRefresh } from './components/PullToRefresh';
import {
  ServerCenterView,
  type AddMachinePayload,
  type ServerTab,
} from './components/ServerCenterView';
import { ToastBanner, type ToastMessage } from './components/ToastBanner';
import {
  APP_BACKGROUND_URL,
  APP_LOGO_URL,
  createInitialState,
  DEFAULT_APP_UPDATE_CONFIG,
  DEFAULT_COIN_PRICE_RP,
  DEFAULT_CUSTOMER_PASSWORD,
  DEFAULT_MACHINES,
  DEFAULT_MEMBER_PRODUCTS,
  DEFAULT_OUTLETS,
  DEFAULT_OWNERS,
  DEFAULT_OWNER_QRIS,
  DEFAULT_SERVER_ADMIN,
  DEFAULT_STAFF_ACCOUNTS,
  DEFAULT_TORU_CONFIG,
  REWARD_CATALOG,
  SERVICE_OPTIONS,
  STORAGE_KEY,
} from './data/seedData';
import type {
  ActivationMode,
  AppState,
  AppUpdateChannel,
  AppUpdateConfig,
  CoinPurchaseRequest,
  CoinTransaction,
  Customer,
  KasirCustomerInput,
  Machine,
  MemberProduct,
  MembershipCategory,
  Order,
  OrderStatus,
  Outlet,
  OwnerProfile,
  OwnerQrisConfig,
  PaymentMethod,
  Role,
  ServerAdminAccount,
  ServiceCategory,
  ServiceId,
  ServiceOption,
  StaffAccount,
  StaffRole,
  ToruConfig,
} from './types/laundry';
import {
  calculateTransactionPoints,
  computeEstimatedFinishIso,
  formatRupiah,
  generateId,
  getDryerThermostatTemp,
  getInitialOrderStatus,
  getTierFromPoints,
  normalizePhoneDigits,
  stepDryerThermostatTemp,
} from './utils/format';
import {
  fetchIoTSyncState,
  findPairedMachineByNumber,
  resolveIoTRouteMode,
  sendHybridIoTCommand,
  sendOutletIoTHeartbeatBatch,
  syncWasherNetworkToMatchingDryers,
  type CloudIoTDeviceStatus,
  type LanCoinOptions,
  type LanCommandAction,
} from './utils/lanHardware';
import { canCustomerUseOutlet } from './utils/ownerMembership';
import { convertToStaticQris, decodeQrFromImageSrc } from './utils/qris';

function migrateLegacyStatus(status: string): OrderStatus {
  if (status === 'Menunggu Jemput') return 'Menunggu Dijemput';
  if (status === 'Menunggu Timbang') return 'Menunggu Diproses';
  if (status === 'Diproses') return 'Dicuci';
  if (status === 'Siap Diambil' || status === 'Diantar') return 'Menunggu Diambil / Diantar';
  const valid: OrderStatus[] = [
    'Menunggu Dijemput',
    'Terjemput',
    'Menunggu Diproses',
    'Dicuci',
    'Dikeringkan',
    'Disetrika',
    'Menunggu Diambil / Diantar',
    'Selesai',
  ];
  return (valid as string[]).includes(status) ? (status as OrderStatus) : 'Menunggu Diproses';
}

function loadPersistedState(): AppState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (
      parsed &&
      Array.isArray(parsed.machines) &&
      Array.isArray(parsed.customers) &&
      Array.isArray(parsed.orders)
    ) {
      const rawMachines = parsed.machines.filter(
        (m): m is Machine => Boolean(m && typeof m === 'object' && typeof m.id === 'string')
      );
      const rawCustomers = parsed.customers.filter(
        (c): c is Customer => Boolean(c && typeof c === 'object')
      );
      const rawOrders = parsed.orders.filter(
        (o): o is Order => Boolean(o && typeof o === 'object')
      );

      const existingServices: ServiceOption[] =
        Array.isArray(parsed.services) && parsed.services.length > 0
          ? parsed.services
              .filter((s): s is ServiceOption => Boolean(s && typeof s === 'object' && typeof s.id === 'string'))
              .map((s) => {
                const seedMatch = SERVICE_OPTIONS.find((opt) => opt.id === s.id);
                const inferredCategory: ServiceCategory =
                  s.category ||
                  seedMatch?.category ||
                  (s.unit === 'siklus'
                    ? 'self_service'
                    : s.unit === 'pcs'
                    ? 'drop_off_satuan'
                    : 'drop_off_kiloan');
                const baseAllowed: string[] = Array.isArray(s.allowedMachineIds)
                  ? s.allowedMachineIds.filter((id): id is string => typeof id === 'string')
                  : seedMatch?.allowedMachineIds ||
                    rawMachines
                      .filter((m) => m.type === (s.defaultMachineType || 'washer'))
                      .map((m) => m.id);
                const newSeedIds = (seedMatch?.allowedMachineIds || []).filter(
                  (id) =>
                    (id === 'W-05' || id === 'W-06' || id === 'D-05' || id === 'D-06') &&
                    !baseAllowed.includes(id)
                );
                const inferredAllowed: string[] = [...baseAllowed, ...newSeedIds];
                return {
                  ...s,
                  category: inferredCategory,
                  allowedMachineIds: inferredAllowed,
                  showOnIoTScreen:
                    inferredCategory === 'self_service' ? s.showOnIoTScreen !== false : false,
                  workflowStages:
                    Array.isArray(s.workflowStages) && s.workflowStages.length > 0
                      ? s.workflowStages
                      : (['Menunggu Diproses', 'Selesai'] as OrderStatus[]),
                };
              })
          : SERVICE_OPTIONS.map((s) => ({
              ...s,
              allowedMachineIds: [...s.allowedMachineIds],
              workflowStages: [...s.workflowStages],
            }));

      // Ensure newly introduced default categories are available for existing sessions
      const missingDefaults = SERVICE_OPTIONS.filter(
        (seedSvc) => !existingServices.some((s) => s.id === seedSvc.id)
      ).map((s) => ({
        ...s,
        allowedMachineIds: [...s.allowedMachineIds],
        workflowStages: [...s.workflowStages],
      }));
      const services = [...existingServices, ...missingDefaults];

      const customers: Customer[] = rawCustomers.map((c, idx) => {
        const safeName = typeof c.name === 'string' && c.name.trim() ? c.name : `Pelanggan ${idx + 1}`;
        const membershipCategory: MembershipCategory =
          c.membershipCategory === 'kiloan'
            ? 'kiloan'
            : c.membershipCategory === 'reguler'
            ? 'reguler'
            : 'saldo';
        const fallbackUsername =
          safeName
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '')
            .slice(0, 16) || `user${idx + 1}`;
        return {
          ...c,
          id: c.id || `cust-legacy-${idx + 1}`,
          name: safeName,
          phone: typeof c.phone === 'string' ? c.phone : '',
          tier: c.tier === 'Gold' || c.tier === 'Silver' ? c.tier : 'Reguler',
          points: typeof c.points === 'number' && Number.isFinite(c.points) ? c.points : 0,
          balance:
            typeof c.balance === 'number' && Number.isFinite(c.balance)
              ? c.balance
              : 0,
          totalOrders:
            typeof c.totalOrders === 'number' && Number.isFinite(c.totalOrders)
              ? c.totalOrders
              : 0,
          vouchers: Array.isArray(c.vouchers) ? c.vouchers : [],
          memberCode: c.memberCode || `KSM-${8401 + idx}`,
          username: c.username || fallbackUsername,
          email: c.email || '',
          password: !c.password || c.password === '123456' ? DEFAULT_CUSTOMER_PASSWORD : c.password,
          address: c.address || '',
          membershipCategory,
          kiloanQuotaKg: typeof c.kiloanQuotaKg === 'number' ? c.kiloanQuotaKg : 0,
          ownerId: c.ownerId,
          registeredOutletId: c.registeredOutletId,
        };
      });

      const memberProducts: MemberProduct[] =
        Array.isArray(parsed.memberProducts) && parsed.memberProducts.length > 0
          ? parsed.memberProducts.filter((p): p is MemberProduct => Boolean(p && typeof p === 'object'))
          : DEFAULT_MEMBER_PRODUCTS.map((p) => ({ ...p }));

      const orders = rawOrders.map((o) => {
        const migratedStatus = migrateLegacyStatus(String(o.status || 'Menunggu Diproses'));
        const matchedSvc = services.find((s) => s.id === o.serviceId);
        const stages: OrderStatus[] =
          Array.isArray(o.workflowStages) && o.workflowStages.length > 0
            ? o.workflowStages.map((st) => migrateLegacyStatus(String(st)))
            : o.serviceId === 'retail'
            ? (['Selesai'] as OrderStatus[])
            : matchedSvc
            ? [...matchedSvc.workflowStages]
            : ([
                'Menunggu Diproses',
                'Dicuci',
                'Dikeringkan',
                'Menunggu Diambil / Diantar',
                'Selesai',
              ] as OrderStatus[]);
        const normalizedStages: OrderStatus[] = stages.includes(migratedStatus)
          ? stages
          : [...stages.filter((s) => s !== 'Selesai'), migratedStatus, 'Selesai'];
        return {
          ...o,
          status: migratedStatus,
          workflowStages: normalizedStages,
          statusHistory: Array.isArray(o.statusHistory) ? o.statusHistory : [],
        };
      });

      const existingMachines = rawMachines.map((m) => ({
        ...m,
        name: m.id === 'W-03' ? 'Washer 03' : m.name || m.id,
        status: 'tersedia' as const,
        relayState: 'OFF' as const,
        remainingSeconds: 0,
        armedSecondsLeft: undefined,
        selectedProgramName: undefined,
        currentOrderId: undefined,
        currentCustomerName: undefined,
        toruDeviceId: m.toruDeviceId || (m.id === 'W-03' ? '32c050007e7c407f' : m.id === 'W-06' ? '32c0500045600e26' : undefined),
        toruChannelIp: m.toruChannelIp || '11',
        toruMachineNumber: m.toruMachineNumber || (m.id === 'W-03' ? '03' : m.id === 'W-06' ? '06' : undefined),
        toruActive: m.toruActive !== undefined ? m.toruActive : (m.id === 'W-03' || m.id === 'W-06' ? true : undefined),
        ...(m.type === 'dryer' ? { thermostatTempC: 28 } : {}),
      }));

      const owners: OwnerProfile[] =
        Array.isArray(parsed.owners) && parsed.owners.length > 0
          ? parsed.owners
              .filter((ow): ow is OwnerProfile => Boolean(ow && typeof ow === 'object'))
              .map((ow) => ({
                ...ow,
                shareMemberAcrossOutlets: ow.shareMemberAcrossOutlets !== false,
              }))
          : DEFAULT_OWNERS.map((ow) => ({ ...ow }));
      const defaultOwnerId = owners[0]?.id || 'own-1';

      const rawOutlets =
        Array.isArray(parsed.outlets) && parsed.outlets.length > 0
          ? parsed.outlets.filter((o): o is Outlet => Boolean(o && typeof o === 'object'))
          : DEFAULT_OUTLETS.map((o) => ({ ...o }));
      const defaultOutletId = rawOutlets[0]?.id || 'out-1';

      const staffAccounts: StaffAccount[] =
        Array.isArray(parsed.staffAccounts) && parsed.staffAccounts.length > 0
          ? parsed.staffAccounts
              .filter((s): s is StaffAccount => Boolean(s && typeof s === 'object'))
              .map((s) => {
                const isBreachedDefault =
                  (s.role === 'owner' && s.username === 'owner' && s.password === 'owner123') ||
                  (s.role === 'kasir' && s.username === 'kasir' && s.password === 'kasir123') ||
                  (s.role === 'kurir' && s.username === 'kurir' && s.password === 'kurir123');
                const upgradedDefault = isBreachedDefault
                  ? DEFAULT_STAFF_ACCOUNTS.find((def) => def.role === s.role)
                  : undefined;
                return {
                  ...s,
                  username: upgradedDefault ? upgradedDefault.username : s.username || 'staff',
                  password: upgradedDefault ? upgradedDefault.password : s.password || '',
                  outletId: s.outletId || defaultOutletId,
                  ownerId: s.role === 'owner' ? s.ownerId || defaultOwnerId : s.ownerId,
                  coinBalance: 0,
                  status: s.status === 'nonaktif' ? 'nonaktif' : 'aktif',
                };
              })
          : migrateLegacyStaffAccounts(defaultOutletId);

      const legacyStaffList = Array.isArray(parsed.staffAccounts) ? parsed.staffAccounts : [];
      const outlets = rawOutlets.map((o, idx) => {
        const legacyEmployeeSum = legacyStaffList
          .filter(
            (s) =>
              s &&
              (s.role === 'kasir' || s.role === 'kurir') &&
              (s.outletId || defaultOutletId) === o.id
          )
          .reduce((sum, s) => sum + (typeof s.coinBalance === 'number' ? s.coinBalance : 0), 0);
        const migratedEmployeeBalance =
          typeof o.employeeCoinBalance === 'number'
            ? o.employeeCoinBalance
            : legacyStaffList.length > 0
            ? legacyEmployeeSum
            : idx === 0
            ? 20
            : 0;
        return {
          ...o,
          ownerId: o.ownerId || defaultOwnerId,
          coinBalance: typeof o.coinBalance === 'number' ? o.coinBalance : idx === 0 ? 50 : 0,
          employeeCoinBalance: migratedEmployeeBalance,
        };
      });

      const missingMachines = Array.isArray(parsed.outlets)
        ? []
        : DEFAULT_MACHINES.filter(
            (seedM) => !existingMachines.some((m) => m.id === seedM.id)
          ).map((seedM) => ({ ...seedM, outletId: defaultOutletId }));

      const machines = syncWasherNetworkToMatchingDryers(
        [...existingMachines, ...missingMachines]
          .map((m) => ({ ...m, outletId: m.outletId || defaultOutletId }))
          .sort((a, b) => {
            if (a.type !== b.type) return a.type === 'washer' ? -1 : 1;
            return a.id.localeCompare(b.id, undefined, { numeric: true });
          }),
        { fillMissingOnly: true }
      );

      const appUpdateConfig: AppUpdateConfig = parsed.appUpdateConfig
        ? {
            ...DEFAULT_APP_UPDATE_CONFIG,
            ...parsed.appUpdateConfig,
            history:
              Array.isArray(parsed.appUpdateConfig.history) &&
              parsed.appUpdateConfig.history.length > 0
                ? parsed.appUpdateConfig.history
                : DEFAULT_APP_UPDATE_CONFIG.history.map((h) => ({ ...h })),
          }
        : {
            ...DEFAULT_APP_UPDATE_CONFIG,
            history: DEFAULT_APP_UPDATE_CONFIG.history.map((h) => ({ ...h })),
          };

      return {
        activeCustomerId: parsed.activeCustomerId || customers[0]?.id || 'cust-1',
        loggedInCustomerId:
          parsed.loggedInCustomerId !== undefined ? parsed.loggedInCustomerId : null,
        machines,
        owners,
        outlets,
        staffAccounts,
        coinPricePerUnitRp:
          typeof parsed.coinPricePerUnitRp === 'number' && parsed.coinPricePerUnitRp > 0
            ? parsed.coinPricePerUnitRp
            : DEFAULT_COIN_PRICE_RP,
        coinPurchaseRequests: Array.isArray(parsed.coinPurchaseRequests)
          ? parsed.coinPurchaseRequests
          : [],
        coinTransactions: Array.isArray(parsed.coinTransactions) ? parsed.coinTransactions : [],
        appUpdateConfig,
        customers: customers.map((c) => ({
          ...c,
          ownerId: c.ownerId || defaultOwnerId,
          registeredOutletId: c.registeredOutletId || defaultOutletId,
        })),
        services,
        memberProducts,
        orders,
        iotLogs: Array.isArray(parsed.iotLogs) ? parsed.iotLogs : [],
        walletTransactions: Array.isArray(parsed.walletTransactions) ? parsed.walletTransactions : [],
        courierJobs: Array.isArray(parsed.courierJobs) ? parsed.courierJobs : [],
        ownerQrisConfig: parsed.ownerQrisConfig
          ? { ...DEFAULT_OWNER_QRIS, ...parsed.ownerQrisConfig }
          : { ...DEFAULT_OWNER_QRIS },
        toruConfig: (() => {
          const merged = parsed.toruConfig
            ? { ...DEFAULT_TORU_CONFIG, ...parsed.toruConfig }
            : { ...DEFAULT_TORU_CONFIG };
          const rawUrl = (merged.webhookUrl || '').trim();
          const isLegacyPlaceholder =
            !rawUrl || rawUrl === 'https://api.toru.id/v1/trigger';
          const upgradedWebhookUrl = isLegacyPlaceholder
            ? 'https://emqxsl.com'
            : rawUrl;
          if (
            isLegacyPlaceholder &&
            merged.toruDriver === 'cloud_relay' &&
            !merged.tunnelUrl &&
            !merged.routerGatewayUrl
          ) {
            return {
              ...merged,
              toruDriver: 'toru_webhook' as const,
              toruAuthType: 'basic' as const,
              webhookUrl: upgradedWebhookUrl,
            };
          }
          if (merged.toruDriver === 'toru_webhook') {
            return {
              ...merged,
              toruAuthType: merged.toruAuthType || ('basic' as const),
              webhookUrl: upgradedWebhookUrl,
            };
          }
          return {
            ...merged,
            webhookUrl: upgradedWebhookUrl,
          };
        })(),
        lastIoTPaymentEvent: parsed.lastIoTPaymentEvent,
      };
    }
    return createInitialState();
  } catch {
    return createInitialState();
  }
}

const ROLE_META: Array<{
  id: Role;
  label: string;
  subtitle: string;
  icon: typeof ShieldCheck;
}> = [
  { id: 'server', label: 'Pusat Server', subtitle: 'Pengelola Utama', icon: Server },
  { id: 'owner', label: 'Owner', subtitle: 'Di bawah Pusat Server', icon: ShieldCheck },
  { id: 'kasir', label: 'Kasir', subtitle: 'Karyawan · Pusat Server', icon: Receipt },
  { id: 'kurir', label: 'Kurir', subtitle: 'Karyawan · Pusat Server', icon: Truck },
  { id: 'customer', label: 'Customer', subtitle: 'Di bawah Pusat Server', icon: UserCheck },
];

const SESSION_ROLE_KEY = 'nona_laundry_session_role_v1';
const SESSION_STAFF_KEY = 'nona_laundry_session_staff_v1';
const LEGACY_ROLE_ACCOUNTS_KEY = 'nona_laundry_role_accounts_v1';
const SERVER_ADMIN_KEY = 'nona_laundry_server_admin_v2';
const LEGACY_SERVER_ADMIN_KEY = 'nona_laundry_server_admin_v1';

interface SessionStaffMeta {
  id?: string;
  name: string;
  outletId?: string;
}

function loadInitialSessionStaff(): SessionStaffMeta | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_STAFF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SessionStaffMeta>;
    if (parsed && parsed.name) {
      return { id: parsed.id, name: parsed.name, outletId: parsed.outletId };
    }
    return null;
  } catch {
    return null;
  }
}

function migrateLegacyStaffAccounts(defaultOutletId: string): StaffAccount[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_ROLE_ACCOUNTS_KEY);
    if (!raw) {
      return DEFAULT_STAFF_ACCOUNTS.map((s) => ({ ...s, outletId: defaultOutletId }));
    }
    const parsed = JSON.parse(raw) as Partial<
      Record<'owner' | 'kasir' | 'kurir', { username?: string; password?: string }>
    >;
    return DEFAULT_STAFF_ACCOUNTS.map((def) => {
      const legacy = parsed[def.role];
      const legacyUser = legacy?.username?.trim();
      const legacyPass = legacy?.password?.trim();
      const isLegacyBreached =
        !legacyPass || legacyPass === `${def.role}123`;
      return {
        ...def,
        outletId: defaultOutletId,
        username: isLegacyBreached ? def.username : legacyUser || def.username,
        password: isLegacyBreached ? def.password : legacyPass,
      };
    });
  } catch {
    return DEFAULT_STAFF_ACCOUNTS.map((s) => ({ ...s, outletId: defaultOutletId }));
  }
}

function loadServerAdmin(): ServerAdminAccount {
  try {
    // Clear legacy v1 key so the requested password update ("pusatnona") takes effect immediately
    window.localStorage.removeItem(LEGACY_SERVER_ADMIN_KEY);
    const raw = window.localStorage.getItem(SERVER_ADMIN_KEY);
    if (!raw) return DEFAULT_SERVER_ADMIN;
    const parsed = JSON.parse(raw) as Partial<ServerAdminAccount>;
    if (parsed.username?.trim() && parsed.password?.trim()) {
      return { username: parsed.username.trim(), password: parsed.password.trim() };
    }
    return DEFAULT_SERVER_ADMIN;
  } catch {
    return DEFAULT_SERVER_ADMIN;
  }
}

function getLockedRoleFromUrl(): Role | null {
  if (typeof window === 'undefined') return null;
  const param = new URLSearchParams(window.location.search).get('role')?.toLowerCase();
  if (
    param === 'server' ||
    param === 'owner' ||
    param === 'kasir' ||
    param === 'kurir' ||
    param === 'customer'
  ) {
    return param;
  }
  return null;
}

function loadInitialSessionRole(): Role | null {
  const locked = getLockedRoleFromUrl();
  try {
    const saved = window.sessionStorage.getItem(SESSION_ROLE_KEY) as Role | null;
    if (
      saved &&
      (saved === 'server' ||
        saved === 'owner' ||
        saved === 'kasir' ||
        saved === 'kurir' ||
        saved === 'customer')
    ) {
      if (locked && saved !== locked) return null;
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export default function App() {
  const [state, setState] = useState<AppState>(() => loadPersistedState());
  const lockedRole = getLockedRoleFromUrl();
  const [activeRole, setActiveRole] = useState<Role | null>(() => loadInitialSessionRole());
  const [serverAdmin, setServerAdmin] = useState<ServerAdminAccount>(() => loadServerAdmin());
  const [loginRole, setLoginRole] = useState<Role>(() => lockedRole || 'owner');
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [customerAuthMode, setCustomerAuthMode] = useState<'login' | 'register'>('login');
  const [regName, setRegName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const initialStaff = loadInitialSessionStaff();
  const [loggedInStaffId, setLoggedInStaffId] = useState<string | null>(initialStaff?.id || null);
  const [loggedInStaffName, setLoggedInStaffName] = useState<string | null>(
    initialStaff?.name || null
  );
  const [loggedInStaffOutletId, setLoggedInStaffOutletId] = useState<string | null>(
    initialStaff?.outletId || null
  );

  const role: Role = activeRole || 'owner';
  const [serverTab, setServerTab] = useState<ServerTab>('outlet');
  const [ownerTab, setOwnerTab] = useState<OwnerTab>('dashboard');
  const [kasirTab, setKasirTab] = useState<KasirTab>('pos');
  const [kurirTab, setKurirTab] = useState<KurirTab>('tugas');
  const [customerTab, setCustomerTab] = useState<CustomerTab>('riwayat');
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [pendingTriggers, setPendingTriggers] = useState<
    Array<{ orderId: string; machineId: string }>
  >([]);
  const [cloudDevices, setCloudDevices] = useState<CloudIoTDeviceStatus[]>([]);
  const toastTimerRef = useRef<number | null>(null);
  const triggerTimersRef = useRef<number[]>([]);
  const invoiceSeqRef = useRef<number>(state.orders.length + 11);
  const lastIotSyncCursorRef = useRef<string>('');
  const seenIotAckIdsRef = useRef<Set<string>>(new Set());
  const pendingCoinDeductionsRef = useRef<
    Map<
      string,
      {
        iotLogId: string;
        commandId?: string;
        machineId: string;
        deviceId: string;
        outletId: string;
        description: string;
        invoiceNo?: string;
      }
    >
  >(new Map());
  const toruConfigRef = useRef(state.toruConfig);
  const activeOutletIdRef = useRef<string>('out-1');
  const machinesRef = useRef(state.machines);

  useEffect(() => {
    toruConfigRef.current = state.toruConfig;
    machinesRef.current = state.machines;
    activeOutletIdRef.current =
      loggedInStaffOutletId || state.toruConfig?.outletId || state.outlets?.[0]?.id || 'out-1';
  }, [state.toruConfig, state.machines, state.outlets, loggedInStaffOutletId]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      triggerTimersRef.current.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  const refreshIoTNetworkStatus = async (): Promise<CloudIoTDeviceStatus[] | null> => {
    const cfg = toruConfigRef.current;
    if (cfg && cfg.enabled === false) return null;
    const res = await sendOutletIoTHeartbeatBatch(machinesRef.current, cfg, {
      outletId: activeOutletIdRef.current,
    });
    if (!res.ok || !res.online) {
      setCloudDevices((prev) => prev.map((d) => ({ ...d, online: false })));
      setState((prev) => {
        if (!prev.machines.some((m) => m.iotOnline)) return prev;
        return {
          ...prev,
          machines: prev.machines.map((m) => (m.iotOnline ? { ...m, iotOnline: false } : m)),
        };
      });
      return null;
    }

    const syncedDevices = res.devices;
    setCloudDevices(syncedDevices);
    setState((prev) => {
      let changed = false;
      const nextMachines = prev.machines.map((m) => {
        const regId = (m.toruDeviceId || '').trim().toLowerCase();
        const regMac = (m.macAddress || '').trim().toLowerCase();
        const regMachineId = m.id.trim().toLowerCase();
        const matchedDev = syncedDevices.find((d) => {
          const devId = d.deviceId.trim().toLowerCase();
          return (
            (regMac && devId === regMac) ||
            (regId && devId === regId) ||
            devId === regMachineId
          );
        });
        const nextOnline = Boolean(matchedDev?.online);
        if (Boolean(m.iotOnline) !== nextOnline) {
          changed = true;
          return { ...m, iotOnline: nextOnline };
        }
        return m;
      });
      return changed ? { ...prev, machines: nextMachines } : prev;
    });
    return syncedDevices;
  };

  // Automatic <= 60s internet check & heartbeat signal for outlet IoT hardware
  useEffect(() => {
    let active = true;
    const beat = async () => {
      if (!active) return;
      await refreshIoTNetworkStatus();
    };
    void beat();
    const timer = window.setInterval(() => {
      void beat();
    }, 45000);
    const onBrowserOnline = () => {
      void beat();
    };
    const onBrowserOffline = () => {
      setCloudDevices((prev) => prev.map((d) => ({ ...d, online: false })));
      setState((prev) => {
        if (!prev.machines.some((m) => m.iotOnline)) return prev;
        return {
          ...prev,
          machines: prev.machines.map((m) => (m.iotOnline ? { ...m, iotOnline: false } : m)),
        };
      });
    };
    window.addEventListener('online', onBrowserOnline);
    window.addEventListener('offline', onBrowserOffline);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('online', onBrowserOnline);
      window.removeEventListener('offline', onBrowserOffline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Two-way IoT Cloud Server sync: receives return ACK & live online/RSSI telemetry (IoT -> Router -> Cloud -> App)
  useEffect(() => {
    let active = true;
    const poll = async () => {
      if (!active) return;
      const cfg = toruConfigRef.current;
      if (cfg && cfg.enabled === false) return;
      const sync = await fetchIoTSyncState(
        cfg,
        activeOutletIdRef.current,
        lastIotSyncCursorRef.current || undefined
      );
      if (!active || !sync) return;
      lastIotSyncCursorRef.current = sync.serverTime;
      const syncedDevices = Array.isArray(sync.devices) ? sync.devices : [];
      const syncedEvents = Array.isArray(sync.events) ? sync.events : [];
      setCloudDevices(syncedDevices);

      const freshAcks = syncedEvents.filter((evt) => {
        if (evt.type !== 'device_ack') return false;
        if (seenIotAckIdsRef.current.has(evt.id)) return false;
        seenIotAckIdsRef.current.add(evt.id);
        return true;
      });

      const hasDevices = syncedDevices.length > 0;
      if (!hasDevices && freshAcks.length === 0) return;

      let ackDeductedCount = 0;
      let ackRejectedCount = 0;

      setState((prev) => {
        let changed = false;
        const nextMachines = prev.machines.map((m) => {
          const regId = (m.toruDeviceId || '').trim().toLowerCase();
          const regMac = (m.macAddress || '').trim().toLowerCase();
          const regMachineId = m.id.trim().toLowerCase();
          const matchedDev = syncedDevices.find((d) => {
            if (d.machineId && d.machineId.trim().toLowerCase() === regMachineId) {
              return true;
            }
            const devId = d.deviceId.trim().toLowerCase();
            return (
              (regMac && devId === regMac) ||
              (regId && devId === regId) ||
              devId === regMachineId
            );
          });
          if (!matchedDev) {
            if (m.iotOnline) {
              changed = true;
              return { ...m, iotOnline: false };
            }
            return m;
          }
          const nextOnline = Boolean(matchedDev.online);
          const nextRssi = matchedDev.rssi ?? m.iotRssi;
          const nextAck = matchedDev.lastAckAt || m.iotLastAckAt;
          const nextRoute = matchedDev.lastRoute || m.iotLastRoute;
          const serverReportedIp = matchedDev.localIp?.trim();
          // Preserve IP explicitly set by Server Admin; only auto-fill when empty
          const nextLanIp = m.lanIp?.trim() ? m.lanIp : serverReportedIp;
          const ipChanged = Boolean(!m.lanIp?.trim() && serverReportedIp);

          const devRelayState = matchedDev.relayState ? String(matchedDev.relayState).toUpperCase() : undefined;
          let nextRelayState = m.relayState;
          let nextStatus = m.status;
          let nextRemaining = m.remainingSeconds;

          if (devRelayState === 'ON' && m.relayState !== 'ON') {
            nextRelayState = 'ON';
            nextStatus = 'berjalan';
            if (nextRemaining <= 0) {
              nextRemaining = m.durationSeconds || 1800;
            }
          } else if (devRelayState === 'OFF' && m.relayState === 'ON') {
            nextRelayState = 'OFF';
            nextStatus = 'selesai';
            nextRemaining = 0;
          }

          if (
            m.iotOnline !== nextOnline ||
            m.iotRssi !== nextRssi ||
            m.iotLastAckAt !== nextAck ||
            m.iotLastRoute !== nextRoute ||
            ipChanged ||
            m.relayState !== nextRelayState ||
            m.status !== nextStatus ||
            m.remainingSeconds !== nextRemaining
          ) {
            changed = true;
            return {
              ...m,
              iotOnline: nextOnline,
              iotRssi: nextRssi,
              iotLastAckAt: nextAck,
              iotLastRoute: nextRoute,
              lanIp: nextLanIp,
              relayState: nextRelayState,
              status: nextStatus,
              remainingSeconds: nextRemaining,
            };
          }
          return m;
        });

        let workingOutlets = prev.outlets;
        let workingCoinTxs = prev.coinTransactions;
        let nextLogs = prev.iotLogs;

        if (freshAcks.length > 0) {
          changed = true;
          nextLogs = [...prev.iotLogs];
          for (const ackEvt of freshAcks) {
            const ackRelay =
              ackEvt.relay === 'washer' || ackEvt.relay === 'dryer' ? ackEvt.relay : undefined;
            const matchedMachine =
              prev.machines.find(
                (m) =>
                  ackEvt.machineId &&
                  m.id.trim().toLowerCase() === ackEvt.machineId.trim().toLowerCase()
              ) ||
              prev.machines.find((m) => {
                const dev = ackEvt.deviceId.trim().toLowerCase();
                const matchesId =
                  (m.toruDeviceId && m.toruDeviceId.trim().toLowerCase() === dev) ||
                  (m.macAddress && m.macAddress.trim().toLowerCase() === dev);
                return matchesId && (!ackRelay || m.type === ackRelay);
              }) ||
              prev.machines.find(
                (m) =>
                  m.toruDeviceId &&
                  m.toruDeviceId.trim().toLowerCase() === ackEvt.deviceId.trim().toLowerCase()
              );
            const targetMachineId = matchedMachine?.id || ackEvt.machineId;
            const pendingMap = pendingCoinDeductionsRef.current;
            let matchedPendingKey: string | undefined;
            for (const [key, entry] of pendingMap.entries()) {
              if (ackEvt.commandId && entry.commandId && entry.commandId === ackEvt.commandId) {
                matchedPendingKey = key;
                break;
              }
            }
            if (!matchedPendingKey) {
              for (const [key, entry] of pendingMap.entries()) {
                if (
                  entry.deviceId.trim().toLowerCase() === ackEvt.deviceId.trim().toLowerCase() &&
                  (!targetMachineId || entry.machineId === targetMachineId) &&
                  (!ackEvt.commandId || !entry.commandId)
                ) {
                  matchedPendingKey = key;
                  break;
                }
              }
            }

            let coinNote = '';
            if (matchedPendingKey) {
              const pending = pendingMap.get(matchedPendingKey);
              pendingMap.delete(matchedPendingKey);
              if (pending && ackEvt.ok) {
                const deduction = buildOutletIotCoinDeduction(
                  { ...prev, outlets: workingOutlets, coinTransactions: workingCoinTxs },
                  pending.outletId,
                  pending.machineId,
                  pending.description,
                  pending.invoiceNo
                );
                workingOutlets = deduction.outlets;
                workingCoinTxs = deduction.coinTransactions;
                ackDeductedCount += 1;
                coinNote = ' · Perintah dikonfirmasi hardware';
              } else if (pending) {
                ackRejectedCount += 1;
                coinNote = ' · Hardware menolak perintah';
              }
            }

            const pendingIdx = matchedPendingKey
              ? nextLogs.findIndex((l) => l.id === matchedPendingKey)
              : -1;
            const idx =
              pendingIdx >= 0
                ? pendingIdx
                : nextLogs.findIndex((l) => l.machineId === targetMachineId);
            const ackSuffix = `[ACK Balik IoT ID ${ackEvt.deviceId} → Cloud → App] ${ackEvt.message}${coinNote}`;
            if (idx >= 0) {
              const target = nextLogs[idx];
              nextLogs[idx] = {
                ...target,
                auditNote: target.auditNote ? `${target.auditNote} · ${ackSuffix}` : ackSuffix,
              };
            }
          }
        }

        return changed
          ? {
              ...prev,
              machines: nextMachines,
              iotLogs: nextLogs,
              outlets: workingOutlets,
              coinTransactions: workingCoinTxs,
            }
          : prev;
      });

      const latestAck = freshAcks[freshAcks.length - 1];
      if (latestAck) {
        if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
        const statusToastSuffix =
          ackDeductedCount > 0
            ? ' (Dikonfirmasi hardware)'
            : ackRejectedCount > 0
            ? ' (Ditolak hardware)'
            : '';
        setToast({
          id: Date.now(),
          text: `Sinyal balik IoT ${latestAck.machineId}: ${latestAck.message}${statusToastSuffix}`,
          tone: latestAck.ok ? 'success' : 'warning',
        });
        toastTimerRef.current = window.setTimeout(() => setToast(null), 4800);
      }
    };

    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 4000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  // Persist structural changes to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [state]);

  // Otomatis konversi foto QRIS Outlet yang sudah tersimpan menjadi QRIS Statis
  const attemptedQrisImagesRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const imgUrl = state.ownerQrisConfig?.qrisImageUrl?.trim();
    if (!imgUrl || attemptedQrisImagesRef.current.has(imgUrl)) return;
    attemptedQrisImagesRef.current.add(imgUrl);

    let cancelled = false;
    decodeQrFromImageSrc(imgUrl)
      .then((decoded) => {
        if (cancelled) return;
        const converted = convertToStaticQris(decoded);
        setState((prev) => {
          if (prev.ownerQrisConfig?.qrisImageUrl?.trim() !== imgUrl) return prev;
          return {
            ...prev,
            ownerQrisConfig: {
              merchantName:
                converted.merchantName ||
                prev.ownerQrisConfig?.merchantName ||
                'Nona Laundry Outlet',
              qrisPayload: converted.staticPayload,
              qrisImageUrl: undefined,
              updatedAt: new Date().toISOString(),
            },
          };
        });
        showToast('Foto QRIS Outlet otomatis dibentuk ke QRIS Statis.');
      })
      .catch(() => {
        // Biarkan foto tampil dengan opsi konversi/upload ulang di Owner jika belum terbaca
      });

    return () => {
      cancelled = true;
    };
  }, [state.ownerQrisConfig?.qrisImageUrl]);

  // Cross-tab sync so scanning dynamic Member QR from phone app triggers IoT screen success animation
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      setState(loadPersistedState());
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // Live 1-second timer for running IoT machines, ARMED unlock windows, and dryer thermostat sensor
  useEffect(() => {
    let tickCount = 0;
    const interval = window.setInterval(() => {
      tickCount += 1;
      setState((prev) => {
        let changed = false;
        const nextMachines = prev.machines.map((m) => {
          let updated = m;
          if (m.status === 'berjalan' && m.remainingSeconds > 0) {
            changed = true;
            const nextSec = m.remainingSeconds - 1;
            if (nextSec <= 0) {
              updated = {
                ...m,
                remainingSeconds: 0,
                status: 'tersedia' as const,
                relayState: 'OFF' as const,
                selectedProgramName: undefined,
                currentOrderId: undefined,
                currentCustomerName: undefined,
              };
            } else {
              updated = { ...m, remainingSeconds: nextSec };
            }
          } else if (m.status === 'siap_start' && typeof m.armedSecondsLeft === 'number') {
            changed = true;
            const nextArmed = m.armedSecondsLeft - 1;
            if (nextArmed <= 0) {
              updated = {
                ...m,
                status: 'tersedia' as const,
                relayState: 'OFF' as const,
                armedSecondsLeft: undefined,
                selectedProgramName: undefined,
                currentOrderId: undefined,
                currentCustomerName: undefined,
              };
            } else {
              updated = { ...m, armedSecondsLeft: nextArmed };
            }
          }

          if (updated.type === 'dryer') {
            const nextTemp = stepDryerThermostatTemp(updated, tickCount);
            if (nextTemp !== updated.thermostatTempC) {
              changed = true;
              updated = { ...updated, thermostatTempC: nextTemp };
            }
          }
          return updated;
        });
        return changed ? { ...prev, machines: nextMachines } : prev;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  const showToast = (text: string, tone: ToastMessage['tone'] = 'success') => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), text, tone });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200);
  };

  const dispatchMachineIoTCommand = (
    machine: Machine,
    action: LanCommandAction,
    iotLogId: string,
    coinOpts?: LanCoinOptions,
    toastToneOnOk: ToastMessage['tone'] = 'success',
    pendingCoin?: { outletId: string; description: string; invoiceNo?: string }
  ) => {
    const targetOutletId =
      machine.outletId ||
      loggedInStaffOutletId ||
      state.toruConfig?.outletId ||
      state.outlets?.[0]?.id ||
      'out-1';
    if (pendingCoin && machine.toruDeviceId?.trim()) {
      pendingCoinDeductionsRef.current.set(iotLogId, {
        iotLogId,
        machineId: machine.id,
        deviceId: machine.toruDeviceId.trim(),
        outletId: pendingCoin.outletId,
        description: pendingCoin.description,
        invoiceNo: pendingCoin.invoiceNo,
      });
    }
    void sendHybridIoTCommand(
      machine,
      action,
      state.toruConfig,
      targetOutletId,
      coinOpts,
      state.machines
    ).then((res) => {
      let coinOutcomeNote = '';
      let shouldDeductNow = false;
      const pending = pendingCoinDeductionsRef.current.get(iotLogId);

      if (pending) {
        if ((res.route === 'lan' || res.route === 'cloud') && res.ok && res.ackConfirmed) {
          pendingCoinDeductionsRef.current.delete(iotLogId);
          shouldDeductNow = true;
          coinOutcomeNote =
            res.route === 'lan'
              ? ' · Koin -1 dipotong setelah sinyal balik Wi-Fi LAN'
              : ' · Koin -1 dipotong setelah konfirmasi server IoT (ACK)';
        } else if (res.route === 'cloud' && res.ok) {
          if (res.commandId) {
            pendingCoinDeductionsRef.current.set(iotLogId, {
              ...pending,
              commandId: res.commandId,
            });
          }
          coinOutcomeNote = ' · Menunggu balasan status (ACK) perangkat';
        } else if (!res.ok) {
          pendingCoinDeductionsRef.current.delete(iotLogId);
          coinOutcomeNote = ' · Gagal menghubungi hardware';
        }
      }

      const isOfflineQueue = res.ok && res.route === 'cloud' && !res.ackConfirmed && res.deviceOnline === false;
      const offlineHint = isOfflineQueue
        ? ' · Hardware belum merespons: periksa koneksi internet perangkat di Pusat Server → Pengaturan IoT.'
        : '';

      setState((prev) => {
        const deductionPatch =
          shouldDeductNow && pending
            ? buildOutletIotCoinDeduction(
                prev,
                pending.outletId,
                pending.machineId,
                pending.description,
                pending.invoiceNo
              )
            : {};
        return {
          ...prev,
          ...deductionPatch,
          machines: res.route
            ? prev.machines.map((m) =>
                m.id === machine.id ? { ...m, iotLastRoute: res.route } : m
              )
            : prev.machines,
          iotLogs: prev.iotLogs.map((l) =>
            l.id === iotLogId
              ? { ...l, auditNote: `${l.auditNote} · ${res.note}${coinOutcomeNote}${offlineHint}` }
              : l
          ),
        };
      });
      showToast(
        `${res.note}${coinOutcomeNote}${offlineHint}`,
        !res.ok || isOfflineQueue ? 'warning' : toastToneOnOk
      );
    });
  };

  const nextInvoiceNo = () => {
    invoiceSeqRef.current += 1;
    return `KS-2026-${String(invoiceSeqRef.current).padStart(3, '0')}`;
  };

  const handleResetDemo = () => {
    const fresh = createInitialState();
    setState(fresh);
    invoiceSeqRef.current = fresh.orders.length + 11;
    showToast('Data simulasi dikembalikan ke kondisi awal.', 'info');
  };

  const handleRefreshApp = () => {
    setIsRefreshing(true);
    try {
      const latest = loadPersistedState();
      setServerAdmin(loadServerAdmin());
      setState((prev) => {
        const prevMachineMap = new Map(prev.machines.map((m) => [m.id, m]));
        const mergedMachines = latest.machines.map((lm) => {
          const existing = prevMachineMap.get(lm.id);
          if (
            existing &&
            (existing.status === 'berjalan' || existing.status === 'siap_start')
          ) {
            return {
              ...lm,
              status: existing.status,
              relayState: existing.relayState,
              remainingSeconds: existing.remainingSeconds,
              armedSecondsLeft: existing.armedSecondsLeft,
              selectedProgramName: existing.selectedProgramName,
              currentOrderId: existing.currentOrderId,
              currentCustomerName: existing.currentCustomerName,
              thermostatTempC: existing.thermostatTempC ?? lm.thermostatTempC,
            };
          }
          return lm;
        });
        return {
          ...latest,
          machines: mergedMachines,
          loggedInCustomerId: prev.loggedInCustomerId,
        };
      });
      showToast('Data aplikasi berhasil dimuat ulang.', 'info');
    } finally {
      window.setTimeout(() => setIsRefreshing(false), 550);
    }
  };

  // --- OWNER HANDLERS ---
  const handleResolveAudit = (
    logId: string,
    resolution: 'dikonfirmasi' | 'buat_nota',
    note?: string
  ) => {
    setState((prev) => {
      const log = prev.iotLogs.find((l) => l.id === logId);
      if (!log) return prev;

      if (resolution === 'buat_nota') {
        const invoiceNo = nextInvoiceNo();
        const orderId = generateId('ord');
        const nowIso = new Date().toISOString();
        const newOrder = {
          id: orderId,
          invoiceNo,
          customerId: prev.customers[0].id,
          customerName: 'Tamu Walk-in (Audit)',
          channel: 'POS Kasir' as const,
          serviceId: (log.machineType === 'washer' ? 'self_wash' : 'self_dry') as ServiceId,
          serviceName: log.machineType === 'washer' ? 'Self-Service Cuci' : 'Self-Service Kering',
          weightKg: 7.0,
          subtotal: log.expectedAmount,
          discount: 0,
          total: log.expectedAmount,
          paymentMethod: 'Tunai' as PaymentMethod,
          paid: true,
          pointsEarned: 0,
          machineId: log.machineId,
          status: 'Selesai' as OrderStatus,
          workflowStages: ['Menunggu Diproses', log.machineType === 'washer' ? 'Dicuci' : 'Dikeringkan', 'Selesai'] as OrderStatus[],
          statusHistory: [{ status: 'Selesai' as OrderStatus, timestamp: nowIso }],
          createdAt: nowIso,
          note: note || 'Nota susulan dari rekonsiliasi owner.',
        };
        return {
          ...prev,
          orders: [newOrder, ...prev.orders],
          iotLogs: prev.iotLogs.map((l) =>
            l.id === logId
              ? {
                  ...l,
                  orderId,
                  invoiceNo,
                  recordedAmount: l.expectedAmount,
                  auditStatus: 'cocok' as const,
                  auditNote: note || 'Nota susulan telah dibuat oleh Owner.',
                }
              : l
          ),
        };
      }

      return {
        ...prev,
        iotLogs: prev.iotLogs.map((l) =>
          l.id === logId
            ? {
                ...l,
                auditStatus: 'dikonfirmasi' as const,
                auditNote: note || 'Telah diperiksa dan dikonfirmasi oleh Owner.',
              }
            : l
        ),
      };
    });

    showToast(
      resolution === 'buat_nota'
        ? 'Nota susulan berhasil dibuat dan log audit kini cocok.'
        : 'Log audit ditandai sudah dikonfirmasi Owner.'
    );
  };

  const handleSimulateManualStart = () => {
    const candidate = state.machines.find((m) => m.status === 'tersedia');
    if (!candidate) {
      showToast('Tidak ada mesin kosong untuk disimulasikan.', 'warning');
      return;
    }
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      machines: prev.machines.map((m) =>
        m.id === candidate.id
          ? {
              ...m,
              status: 'berjalan',
              relayState: 'ON',
              activationMode: 'manual_start',
              remainingSeconds: m.durationSeconds,
              cyclesToday: m.cyclesToday + 1,
              currentCustomerName: 'Tidak tercatat di POS',
              lastTriggerSource: 'Manual Tanpa Nota',
            }
          : m
      ),
      iotLogs: [
        {
          id: generateId('iot'),
          machineId: candidate.id,
          machineName: candidate.name,
          machineType: candidate.type,
          source: 'Manual Tanpa Nota',
          expectedAmount: candidate.regularPrice,
          recordedAmount: 0,
          durationMinutes: Math.round(candidate.durationSeconds / 60),
          triggeredAt: now,
          auditStatus: 'selisih',
          auditNote: 'Terdeteksi sinyal relay lokal tanpa nota kasir atau pembayaran QR.',
        },
        ...prev.iotLogs,
      ],
    }));
    showToast(
      `Simulasi: ${candidate.id} menyala manual tanpa nota. Muncul sebagai Selisih Audit.`,
      'warning'
    );
  };

  const handleToggleMachineStatus = (
    machineId: string,
    action: 'reset' | 'maintenance'
  ) => {
    setState((prev) => ({
      ...prev,
      machines: prev.machines.map((m) => {
        if (m.id !== machineId) return m;
        if (action === 'reset') {
          return {
            ...m,
            status: 'tersedia',
            relayState: 'OFF',
            armedSecondsLeft: undefined,
            selectedProgramName: undefined,
            remainingSeconds: 0,
            currentOrderId: undefined,
            currentCustomerName: undefined,
          };
        }
        return {
          ...m,
          status: m.status === 'perawatan' ? 'tersedia' : 'perawatan',
          relayState: 'OFF',
          armedSecondsLeft: undefined,
          remainingSeconds: 0,
        };
      }),
    }));
    showToast(`Status mesin ${machineId} berhasil diperbarui.`);
  };

  // --- COIN HELPERS (Outlet -> Karyawan, -1 Coin per transaksi Kasir / Kurir / IoT Mesin) ---
  const resolveActingStaff = (targetRole: StaffRole): StaffAccount | undefined => {
    const list =
      state.staffAccounts && state.staffAccounts.length > 0
        ? state.staffAccounts
        : DEFAULT_STAFF_ACCOUNTS;
    return (
      (loggedInStaffId && list.find((s) => s.id === loggedInStaffId && s.role === targetRole)) ||
      list.find((s) => s.role === targetRole && s.status === 'aktif') ||
      list.find((s) => s.role === targetRole)
    );
  };

  const ensureStaffHasCoin = (targetRole: 'kasir' | 'kurir'): StaffAccount | null => {
    const staff = resolveActingStaff(targetRole);
    if (!staff) return null;
    const outletsList = state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
    const outlet =
      (staff.outletId && outletsList.find((o) => o.id === staff.outletId)) || outletsList[0];
    if (!outlet || (outlet.employeeCoinBalance ?? 0) < 1) {
      showToast(
        `Saldo Coin Karyawan (${outlet?.name || 'Outlet'}) habis (0 Coin). Minta Owner kirim Coin dari Outlet.`,
        'warning'
      );
      return null;
    }
    return staff;
  };

  const buildStaffCoinDeduction = (
    prev: AppState,
    staff: StaffAccount,
    type: 'tx_kasir' | 'tx_kurir',
    description: string,
    invoiceNo?: string
  ) => {
    const outletsList = prev.outlets && prev.outlets.length > 0 ? prev.outlets : DEFAULT_OUTLETS;
    const outlet =
      outletsList.find((o) => o.id === staff.outletId) || outletsList[0];
    const nextOutlets = outletsList.map((o) =>
      o.id === outlet.id
        ? { ...o, employeeCoinBalance: Math.max(0, (o.employeeCoinBalance ?? 0) - 1) }
        : o
    );
    const tx: CoinTransaction = {
      id: generateId('ctx'),
      type,
      outletId: outlet.id,
      outletName: outlet.name,
      staffId: staff.id,
      staffName: staff.name,
      invoiceNo,
      deltaCoin: -1,
      description,
      createdAt: new Date().toISOString(),
    };
    return {
      outlets: nextOutlets,
      coinTransactions: [tx, ...(prev.coinTransactions || [])],
    };
  };

  const ensureOutletHasCoinForIot = (machineId: string): Outlet | null => {
    const outletsList = state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
    const machine = state.machines.find((m) => m.id === machineId);
    const outlet =
      (machine?.outletId && outletsList.find((o) => o.id === machine.outletId)) || outletsList[0];
    if (!outlet || (outlet.coinBalance ?? 0) < 1) {
      showToast(
        `Saldo Coin ${outlet?.name || 'Outlet'} habis (0 Coin). Owner harus beli Coin dari Pusat Server untuk menjalankan IoT mesin.`,
        'warning'
      );
      return null;
    }
    return outlet;
  };

  const buildOutletIotCoinDeduction = (
    prev: AppState,
    outletId: string,
    machineId: string,
    description: string,
    invoiceNo?: string
  ) => {
    const outletsList = prev.outlets && prev.outlets.length > 0 ? prev.outlets : DEFAULT_OUTLETS;
    const outlet = outletsList.find((o) => o.id === outletId) || outletsList[0];
    const nextOutlets = outletsList.map((o) =>
      o.id === outlet.id ? { ...o, coinBalance: Math.max(0, (o.coinBalance ?? 0) - 1) } : o
    );
    const tx: CoinTransaction = {
      id: generateId('ctx'),
      type: 'tx_iot_mesin',
      outletId: outlet.id,
      outletName: outlet.name,
      machineId,
      invoiceNo,
      deltaCoin: -1,
      description,
      createdAt: new Date().toISOString(),
    };
    return {
      outlets: nextOutlets,
      coinTransactions: [tx, ...(prev.coinTransactions || [])],
    };
  };

  const handleRemoteStart = (payload: {
    machineId: string;
    programName: string;
    durationMinutes: number;
    activationMode: ActivationMode;
    expectedAmount: number;
    reason: string;
    actor: 'Owner';
  }) => {
    const machine = state.machines.find((m) => m.id === payload.machineId);
    if (!machine) return;
    if (machine.status !== 'tersedia' && machine.status !== 'selesai') {
      showToast(
        `${machine.id} sedang ${machine.status === 'berjalan' ? 'berjalan' : machine.status === 'perawatan' ? 'dalam perawatan' : 'siap start'}. Tekan Tes OFF/Matikan dulu untuk mengulang.`,
        'warning'
      );
      return;
    }
    const coinOutlet = ensureOutletHasCoinForIot(machine.id);
    if (!coinOutlet) return;
    const now = new Date().toISOString();
    const isAuto = payload.activationMode === 'auto_run';
    const relayLabel = machine.type === 'washer' ? 'Relay Washer' : 'Relay Dryer';
    const deviceIdLabel = machine.toruDeviceId || machine.qrCode;
    const targetDurationSeconds =
      machine.type === 'washer' ? machine.durationSeconds : payload.durationMinutes * 60;
    const targetDurationMinutes = Math.round(targetDurationSeconds / 60);
    const source = machine.toruDeviceId ? ('Remote Owner (Toru IoT)' as const) : ('Remote Owner' as const);
    const iotLogId = generateId('iot');
    const lanConfigured = Boolean(machine.lanIp?.trim());

    const routeMode = resolveIoTRouteMode(state.toruConfig);
    const hasRegisteredDeviceId = Boolean(machine.toruDeviceId?.trim());
    const willSendToHardware =
      hasRegisteredDeviceId && (lanConfigured || routeMode === 'cloud_relay');
    const coinDesc = `IoT Mesin ${machine.id} (Remote Owner · ${payload.reason})`;

    setState((prev) => ({
      ...prev,
      ...(!willSendToHardware
        ? buildOutletIotCoinDeduction(prev, coinOutlet.id, machine.id, coinDesc)
        : {}),
      machines: prev.machines.map((m) => {
        if (m.id !== payload.machineId) return m;
        const nextDurationSec =
          m.type === 'washer' ? m.durationSeconds : payload.durationMinutes * 60;
        return {
          ...m,
          status: isAuto ? 'berjalan' : 'siap_start',
          relayState: isAuto ? 'ON' : 'ARMED',
          activationMode: payload.activationMode,
          selectedProgramName: payload.programName,
          durationSeconds: nextDurationSec,
          remainingSeconds: nextDurationSec,
          armedSecondsLeft: isAuto ? undefined : 60,
          currentCustomerName: `${payload.actor} (${payload.reason})`,
          cyclesToday: isAuto ? m.cyclesToday + 1 : m.cyclesToday,
          lastTriggerSource: source,
        };
      }),
      iotLogs: [
        {
          id: iotLogId,
          machineId: machine.id,
          machineName: machine.name,
          machineType: machine.type,
          source,
          expectedAmount: payload.expectedAmount,
          recordedAmount: payload.reason === 'Otorisasi Nota Tunai' ? payload.expectedAmount : 0,
          durationMinutes: targetDurationMinutes,
          triggeredAt: now,
          auditStatus:
            payload.reason === 'Otorisasi Nota Tunai' ? 'cocok' : 'dikonfirmasi',
          auditNote: `${
            routeMode === 'lan_direct' ? `Wi-Fi LAN (${machine.lanIp || 'IP belum diatur'})` : 'Cloud Server → Modem'
          } → ID: ${deviceIdLabel} · ${relayLabel} ${
            isAuto ? 'START (ON)' : 'ARMED'
          } · ${payload.reason} (${
            machine.type === 'washer'
              ? `waktu realita mesin ${targetDurationMinutes} mnt`
              : `durasi produk ${targetDurationMinutes} mnt`
          })${willSendToHardware ? ' · Menunggu sinyal balik (ACK) sebelum potong koin' : ''}`,
        },
        ...prev.iotLogs,
      ],
    }));

    if (willSendToHardware) {
      const viaLabel =
        routeMode === 'lan_direct' ? `Wi-Fi LAN ${machine.lanIp}` : 'Operator/Cloud → Modem Wi-Fi';
      showToast(
        `Mengirim sinyal ${relayLabel} START ke ${machine.toruDeviceId} via ${viaLabel}...`,
        'info'
      );
      dispatchMachineIoTCommand(
        {
          ...machine,
          durationSeconds: targetDurationSeconds,
          remainingSeconds: targetDurationSeconds,
        },
        'ON',
        iotLogId,
        undefined,
        'success',
        {
          outletId: coinOutlet.id,
          description: coinDesc,
        }
      );
    } else if (!hasRegisteredDeviceId) {
      showToast(
        `[Simulasi] ${relayLabel} START ${machine.id} (${targetDurationMinutes} mnt). Daftarkan ID Perangkat di menu Koneksi IoT untuk mengirim ke hardware.`,
        'warning'
      );
    } else {
      showToast(
        isAuto
          ? `[Simulasi] ${relayLabel} START ${machine.id} (${targetDurationMinutes} mnt). Isi IP Wi-Fi LAN atau aktifkan Cloud Relay.`
          : `[Simulasi] ${relayLabel} ${machine.id} terbuka 60 dtk. Isi IP Wi-Fi LAN atau aktifkan Cloud Relay.`
      );
    }
  };

  const handleUpdateMachineToruId = (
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
  ): { ok: boolean; error?: string } => {
    const targetMachine = state.machines.find((m) => m.id === machineId);
    const pairedDryer =
      targetMachine?.type === 'washer'
        ? findPairedMachineByNumber(targetMachine, state.machines, 'dryer')
        : undefined;
    const trimmedDeviceId = toruDeviceId.trim();
    if (trimmedDeviceId) {
      const conflict = state.machines.find(
        (m) =>
          m.id !== machineId &&
          m.id !== pairedDryer?.id &&
          ((!targetMachine || m.type === targetMachine.type) ||
            (pairedDryer && m.type === 'dryer')) &&
          (m.toruDeviceId || '').trim().toLowerCase() === trimmedDeviceId.toLowerCase()
      );
      if (conflict) {
        const typeLabel = conflict.type === 'dryer' ? 'Dryer' : 'Washer';
        const errMsg = `ID Perangkat "${trimmedDeviceId}" sudah dipakai mesin ${typeLabel} lain (${conflict.id} · ${conflict.name}). 1 ID Perangkat hanya bisa dipakai bersama oleh 1 Washer + 1 Dryer.`;
        showToast(errMsg, 'warning');
        return { ok: false, error: errMsg };
      }
    }

    const explicitMacProvided = extra?.macAddress !== undefined;
    const trimmedMac = explicitMacProvided ? extra.macAddress!.trim() : undefined;
    if (trimmedMac) {
      const macConflict = state.machines.find(
        (m) =>
          m.id !== machineId &&
          m.id !== pairedDryer?.id &&
          ((!targetMachine || m.type === targetMachine.type) ||
            (pairedDryer && m.type === 'dryer')) &&
          (m.macAddress || '').trim().toLowerCase() === trimmedMac.toLowerCase()
      );
      if (macConflict) {
        const typeLabel = macConflict.type === 'dryer' ? 'Dryer' : 'Washer';
        const errMsg = `MAC Address "${trimmedMac}" sudah dipakai mesin ${typeLabel} lain (${macConflict.id} · ${macConflict.name}). 1 MAC Address hanya bisa dipakai bersama oleh 1 Washer + 1 Dryer.`;
        showToast(errMsg, 'warning');
        return { ok: false, error: errMsg };
      }
    }

    const matchingCloudDev = cloudDevices.find((d) => {
      const devId = d.deviceId.trim().toLowerCase();
      return (
        (trimmedMac && devId === trimmedMac.toLowerCase()) ||
        (trimmedDeviceId && devId === trimmedDeviceId.toLowerCase())
      );
    });
    const explicitLanIpProvided = extra?.lanIp !== undefined;
    const resolvedLanIp = explicitLanIpProvided
      ? extra.lanIp!.trim() || undefined
      : matchingCloudDev?.localIp?.trim() || undefined;

    const syncedWasherMac = explicitMacProvided
      ? trimmedMac || undefined
      : targetMachine?.macAddress;
    const syncedWasherIp = explicitLanIpProvided
      ? resolvedLanIp
      : (resolvedLanIp ?? targetMachine?.lanIp);
    const syncedWasherPort =
      extra?.lanPort !== undefined
        ? extra.lanPort.trim() || undefined
        : targetMachine?.lanPort;

    setState((prev) => ({
      ...prev,
      machines: prev.machines.map((m) => {
        if (m.id === machineId) {
          return {
            ...m,
            ...(extra?.name ? { name: extra.name } : {}),
            toruDeviceId: trimmedDeviceId || undefined,
            macAddress: explicitMacProvided ? trimmedMac || undefined : m.macAddress,
            toruChannelIp: extra?.channelIp ?? m.toruChannelIp ?? '11',
            toruMachineNumber: extra?.machineNumber ?? m.toruMachineNumber ?? '03',
            toruActive: extra?.active !== undefined ? extra.active : (m.toruActive ?? true),
            lanIp: explicitLanIpProvided ? resolvedLanIp : (resolvedLanIp ?? m.lanIp),
            lanPort: extra?.lanPort !== undefined ? extra.lanPort.trim() || undefined : m.lanPort,
            lanStartPath:
              extra?.lanStartPath !== undefined
                ? extra.lanStartPath.trim() || undefined
                : m.lanStartPath,
            lanStopPath:
              extra?.lanStopPath !== undefined
                ? extra.lanStopPath.trim() || undefined
                : m.lanStopPath,
            lanMethod: extra?.lanMethod ?? m.lanMethod ?? 'GET',
            lanCoinPath:
              extra?.lanCoinPath !== undefined
                ? extra.lanCoinPath.trim() || undefined
                : m.lanCoinPath,
            coinValueRp:
              extra?.coinValueRp !== undefined && Number.isFinite(extra.coinValueRp)
                ? Math.max(500, Math.round(extra.coinValueRp))
                : m.coinValueRp,
            coinPulseMs:
              extra?.coinPulseMs !== undefined && Number.isFinite(extra.coinPulseMs)
                ? Math.min(1000, Math.max(20, Math.round(extra.coinPulseMs)))
                : m.coinPulseMs,
            coinGapMs:
              extra?.coinGapMs !== undefined && Number.isFinite(extra.coinGapMs)
                ? Math.min(1000, Math.max(20, Math.round(extra.coinGapMs)))
                : m.coinGapMs,
            coinDefaultPulses:
              extra?.coinDefaultPulses !== undefined && Number.isFinite(extra.coinDefaultPulses)
                ? Math.min(20, Math.max(1, Math.round(extra.coinDefaultPulses)))
                : m.coinDefaultPulses,
          };
        }
        if (pairedDryer && m.id === pairedDryer.id) {
          return {
            ...m,
            toruDeviceId: trimmedDeviceId || undefined,
            macAddress: syncedWasherMac,
            lanIp: syncedWasherIp,
            lanPort: syncedWasherPort ?? m.lanPort,
            toruActive: extra?.active !== undefined ? extra.active : (m.toruActive ?? true),
          };
        }
        return m;
      }),
    }));
    const syncSuffix = pairedDryer ? ` & ${pairedDryer.id}` : '';
    showToast(
      explicitMacProvided && trimmedMac
        ? `ID & MAC Address ${trimmedMac} untuk ${machineId}${syncSuffix} tersimpan.`
        : explicitLanIpProvided
        ? resolvedLanIp
          ? `IP mesin ${machineId}${syncSuffix} disimpan: ${resolvedLanIp}${extra?.lanPort?.trim() ? `:${extra.lanPort.trim()}` : ''}.`
          : `IP mesin ${machineId}${syncSuffix} dikosongkan.`
        : trimmedDeviceId
        ? `ID Perangkat ${trimmedDeviceId} & koneksi ${machineId}${syncSuffix} tersimpan.`
        : `Konfigurasi ${machineId}${syncSuffix} berhasil diperbarui.`
    );
    return { ok: true };
  };

  const handleOwnerUpdateMachineName = (
    machineId: string,
    rawNumber: string
  ): { ok: boolean; error?: string } => {
    const target = state.machines.find((m) => m.id === machineId);
    if (!target) {
      return { ok: false, error: 'Mesin tidak ditemukan.' };
    }
    const digitsOnly = rawNumber.replace(/\D/g, '').slice(0, 3);
    if (!digitsOnly) {
      const errMsg = 'Masukkan nomor urut mesin berupa angka (contoh: 01, 02, 12).';
      showToast(errMsg, 'warning');
      return { ok: false, error: errMsg };
    }
    const formattedNumber = digitsOnly.length === 1 ? `0${digitsOnly}` : digitsOnly;
    const prefix = target.type === 'dryer' ? 'Dryer' : 'Washer';
    const nextName = `${prefix} No ${formattedNumber}`;

    setState((prev) => ({
      ...prev,
      machines: prev.machines.map((m) =>
        m.id === machineId ? { ...m, name: nextName } : m
      ),
    }));
    showToast(`Nomor urut nama mesin ${machineId} diperbarui menjadi "${nextName}".`);
    return { ok: true };
  };

  const handleSimulateCoin = (payload: {
    machineId: string;
    pulses: number;
    pulseMs?: number;
    gapMs?: number;
    reason?: string;
  }) => {
    const machine = state.machines.find((m) => m.id === payload.machineId);
    if (!machine || machine.status === 'perawatan') return;
    const coinOutlet = ensureOutletHasCoinForIot(machine.id);
    if (!coinOutlet) return;

    const pulses = Math.min(20, Math.max(1, Math.round(payload.pulses || machine.coinDefaultPulses || 1)));
    const pulseMs = Math.min(1000, Math.max(20, Math.round(payload.pulseMs ?? machine.coinPulseMs ?? 100)));
    const gapMs = Math.min(1000, Math.max(20, Math.round(payload.gapMs ?? machine.coinGapMs ?? 100)));
    const coinValueRp = machine.coinValueRp || 5000;
    const totalRp = pulses * coinValueRp;
    const relayLabel = machine.type === 'washer' ? 'Relay Koin Washer' : 'Relay Koin Dryer';
    const deviceIdLabel = machine.toruDeviceId || machine.qrCode;
    const now = new Date().toISOString();
    const iotLogId = generateId('iot');
    const wasIdle = machine.status === 'tersedia' || machine.status === 'selesai';
    const dryerAddedSec = !wasIdle && machine.type === 'dryer' ? pulses * 10 * 60 : 0;
    const targetDurationMinutes =
      machine.type === 'washer'
        ? Math.round(machine.durationSeconds / 60)
        : Math.round((wasIdle ? machine.durationSeconds : machine.remainingSeconds + dryerAddedSec) / 60);

    const routeMode = resolveIoTRouteMode(state.toruConfig);
    const willSendToHardware = Boolean(
      machine.toruDeviceId?.trim() && (machine.lanIp?.trim() || routeMode === 'cloud_relay')
    );
    const coinDesc = `IoT Mesin ${machine.id} (Pulsa Koin ${pulses}x → modul ${machine.type})`;

    setState((prev) => ({
      ...prev,
      ...(!willSendToHardware
        ? buildOutletIotCoinDeduction(prev, coinOutlet.id, machine.id, coinDesc)
        : {}),
      machines: prev.machines.map((m) => {
        if (m.id !== payload.machineId) return m;
        const nextPulsesToday = (m.coinPulsesToday || 0) + pulses;
        if (m.status === 'tersedia' || m.status === 'selesai') {
          return {
            ...m,
            status: 'berjalan',
            relayState: 'ON',
            activationMode: 'auto_run',
            selectedProgramName: `Simulasi Koin (${pulses} pulsa)`,
            remainingSeconds: m.durationSeconds,
            durationSeconds: m.durationSeconds,
            armedSecondsLeft: undefined,
            currentCustomerName: payload.reason || `Simulasi Koin (${pulses}x)`,
            cyclesToday: m.cyclesToday + 1,
            coinPulsesToday: nextPulsesToday,
            lastTriggerSource: 'Simulasi Koin IoT',
          };
        }
        if (m.type === 'dryer' && m.status === 'berjalan') {
          return {
            ...m,
            remainingSeconds: m.remainingSeconds + dryerAddedSec,
            durationSeconds: Math.max(m.durationSeconds, m.remainingSeconds + dryerAddedSec),
            coinPulsesToday: nextPulsesToday,
            lastTriggerSource: 'Simulasi Koin IoT',
          };
        }
        return {
          ...m,
          coinPulsesToday: nextPulsesToday,
          lastTriggerSource: 'Simulasi Koin IoT',
        };
      }),
      iotLogs: [
        {
          id: iotLogId,
          machineId: machine.id,
          machineName: machine.name,
          machineType: machine.type,
          source: 'Simulasi Koin IoT',
          expectedAmount: totalRp,
          recordedAmount: totalRp,
          durationMinutes: targetDurationMinutes,
          triggeredAt: now,
          auditStatus: 'cocok',
          auditNote: `${relayLabel} · ${pulses} pulsa (ON ${pulseMs} ms / jeda ${gapMs} ms) · Senilai Rp ${totalRp.toLocaleString('id-ID')} · ID: ${deviceIdLabel}${
            !wasIdle && machine.type === 'dryer'
              ? ` · tambah +${pulses * 10} mnt dryer`
              : machine.type === 'washer'
              ? ` · waktu realita mesin ${targetDurationMinutes} mnt`
              : ''
          }${willSendToHardware ? ' · Menunggu sinyal balik (ACK) sebelum potong koin' : ''}`,
        },
        ...prev.iotLogs,
      ],
    }));

    if (willSendToHardware) {
      const viaLabel =
        routeMode === 'lan_direct' ? `Wi-Fi LAN ${machine.lanIp}` : 'Operator/Cloud → Modem Wi-Fi';
      showToast(
        `Mengirim ${pulses} pulsa koin ke ID Perangkat ${machine.toruDeviceId} (${machine.type}) via ${viaLabel} (koin dipotong setelah ACK)...`,
        'info'
      );
      dispatchMachineIoTCommand(
        machine,
        'COIN',
        iotLogId,
        { pulses, pulseMs, gapMs },
        'success',
        { outletId: coinOutlet.id, description: coinDesc }
      );
    } else {
      showToast(
        `[Simulasi Koin] ${machine.id}: ${pulses} pulsa (${pulseMs} ms ON / ${gapMs} ms jeda · Rp ${totalRp.toLocaleString('id-ID')})${
          !wasIdle && machine.type === 'dryer' ? ` (+${pulses * 10} mnt)` : ''
        }${!machine.toruDeviceId?.trim() ? ' · ID Perangkat belum didaftarkan' : ''}.`
      );
    }
  };

  const handleUpdateToruConfig = (config: ToruConfig) => {
    setState((prev) => ({
      ...prev,
      toruConfig: {
        ...config,
        lastSyncedAt: new Date().toISOString(),
      },
    }));
    showToast('Pengaturan integrasi Toru IoT tersimpan.');
  };

  const handleRemoteStop = (payload: {
    machineId: string;
    reason: string;
    actor: 'Owner';
    resetToIdle: boolean;
  }) => {
    const machine = state.machines.find((m) => m.id === payload.machineId);
    const now = new Date().toISOString();
    const relayLabel = machine?.type === 'dryer' ? 'Relay Dryer' : 'Relay Washer';
    const deviceIdLabel = machine?.toruDeviceId || machine?.qrCode || payload.machineId;
    const source = machine?.toruDeviceId
      ? ('Remote Owner (Toru IoT)' as const)
      : ('Remote Owner' as const);

    const iotLogId = generateId('iot');
    const lanConfigured = Boolean(machine?.lanIp?.trim());

    setState((prev) => ({
      ...prev,
      machines: prev.machines.map((m) =>
        m.id === payload.machineId
          ? {
              ...m,
              status: payload.resetToIdle ? 'tersedia' : 'selesai',
              relayState: 'OFF',
              armedSecondsLeft: undefined,
              remainingSeconds: 0,
              ...(payload.resetToIdle
                ? {
                    selectedProgramName: undefined,
                    currentOrderId: undefined,
                    currentCustomerName: undefined,
                  }
                : {}),
            }
          : m
      ),
      iotLogs: machine
        ? [
            {
              id: iotLogId,
              machineId: machine.id,
              machineName: machine.name,
              machineType: machine.type,
              source,
              expectedAmount: 0,
              recordedAmount: 0,
              durationMinutes: 0,
              triggeredAt: now,
              auditStatus: 'dikonfirmasi',
              auditNote: `Wi-Fi LAN (${machine.lanIp || 'IP belum diatur'}) → ID: ${deviceIdLabel} · ${relayLabel} OFF · ${payload.reason}`,
            },
            ...prev.iotLogs,
          ]
        : prev.iotLogs,
    }));

    const routeMode = resolveIoTRouteMode(state.toruConfig);
    if (machine && machine.toruDeviceId?.trim() && (lanConfigured || routeMode === 'cloud_relay')) {
      const viaLabel =
        routeMode === 'lan_direct' ? `Wi-Fi LAN ${machine.lanIp}` : 'Cloud Server → Router';
      showToast(
        `Mengirim sinyal ${relayLabel} OFF ke ID Perangkat ${machine.toruDeviceId} via ${viaLabel}...`,
        'info'
      );
      dispatchMachineIoTCommand(machine, 'OFF', iotLogId, undefined, 'warning');
    } else {
      showToast(
        `[Simulasi] ${relayLabel} OFF ${payload.machineId} (ID: ${deviceIdLabel}) — ${payload.reason}.`,
        'warning'
      );
    }
  };

  const handlePressPhysicalStart = (machineId: string) => {
    const machine = state.machines.find((m) => m.id === machineId);
    if (!machine || machine.status !== 'siap_start') return;

    setState((prev) => ({
      ...prev,
      machines: prev.machines.map((m) =>
        m.id === machineId
          ? {
              ...m,
              status: 'berjalan',
              relayState: 'ON',
              armedSecondsLeft: undefined,
              remainingSeconds: m.durationSeconds,
              cyclesToday: m.cyclesToday + 1,
            }
          : m
      ),
    }));
    showToast(`Tombol START fisik ${machineId} ditekan. Mesin mulai berputar.`);
  };

  // --- KASIR HANDLERS ---
  const resolveKasirCustomer = (
    customers: Customer[],
    input: KasirCustomerInput,
    defaultMembership: MembershipCategory = 'reguler'
  ): { customer: Customer; isNew: boolean } | null => {
    if ('existingCustomerId' in input) {
      const existing = customers.find((c) => c.id === input.existingCustomerId);
      return existing ? { customer: existing, isNew: false } : null;
    }
    const cleanName = input.name.trim();
    const cleanPhone = input.phone.trim();
    const phoneDigits = normalizePhoneDigits(cleanPhone);
    if (!cleanName || phoneDigits.length < 8) return null;

    const existingByPhone = customers.find(
      (c) => normalizePhoneDigits(c.phone) === phoneDigits
    );
    if (existingByPhone) {
      return { customer: existingByPhone, isNew: false };
    }

    const uniqueSuffix = Math.random().toString(36).slice(2, 6).toUpperCase();
    const generatedUsername =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 14) || `member${uniqueSuffix.toLowerCase()}`;
    const activeOutlets = state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
    const activeOwners = state.owners && state.owners.length > 0 ? state.owners : DEFAULT_OWNERS;
    const regOutlet =
      (loggedInStaffOutletId && activeOutlets.find((o) => o.id === loggedInStaffOutletId)) ||
      activeOutlets[0];
    const newCustomer: Customer = {
      id: generateId('cust'),
      memberCode: `KSM-${uniqueSuffix}`,
      username: generatedUsername,
      email: '',
      password: DEFAULT_CUSTOMER_PASSWORD,
      name: cleanName,
      phone: cleanPhone,
      membershipCategory: defaultMembership,
      balance: 0,
      kiloanQuotaKg: 0,
      points: 0,
      tier: 'Reguler',
      vouchers: [],
      totalOrders: 0,
      ownerId: regOutlet?.ownerId || activeOwners[0]?.id || 'own-1',
      registeredOutletId: regOutlet?.id || 'out-1',
    };
    return { customer: newCustomer, isNew: true };
  };

  const handleSaveService = (service: ServiceOption, isNew: boolean) => {
    setState((prev) => ({
      ...prev,
      services: isNew
        ? [...prev.services, service]
        : prev.services.map((s) => (s.id === service.id ? service : s)),
    }));
    showToast(
      isNew
        ? `Produk "${service.name}" ditambahkan (${service.workflowStages.length} tahap alur).`
        : `Alur tahapan "${service.name}" berhasil diperbarui.`
    );
  };

  const handleDeleteService = (serviceId: string) => {
    const target = state.services.find((s) => s.id === serviceId);
    if (!target || state.services.length <= 1) return;
    setState((prev) => ({
      ...prev,
      services: prev.services.filter((s) => s.id !== serviceId),
    }));
    showToast(`Produk "${target.name}" dihapus dari daftar layanan.`, 'info');
  };

  const handleSaveMemberProduct = (product: MemberProduct, isNew: boolean) => {
    setState((prev) => ({
      ...prev,
      memberProducts: isNew
        ? [...prev.memberProducts, product]
        : prev.memberProducts.map((p) => (p.id === product.id ? product : p)),
    }));
    showToast(
      isNew
        ? `Produk Member "${product.name}" ditambahkan.`
        : `Produk Member "${product.name}" diperbarui.`
    );
  };

  const handleDeleteMemberProduct = (productId: string) => {
    const target = state.memberProducts.find((p) => p.id === productId);
    if (!target) return;
    setState((prev) => ({
      ...prev,
      memberProducts: prev.memberProducts.filter((p) => p.id !== productId),
    }));
    showToast(`Produk Member "${target.name}" dihapus.`, 'info');
  };

  const handleCustomerLogin = (
    username: string,
    password: string
  ): { ok: boolean; error?: string } => {
    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser || !password.trim()) {
      return { ok: false, error: 'Username dan password wajib diisi.' };
    }
    const cleanDigits = normalizePhoneDigits(username);
    const matched = state.customers.find(
      (c) =>
        (c.username && c.username.toLowerCase() === cleanUser) ||
        c.name.toLowerCase() === cleanUser ||
        (c.email && c.email.toLowerCase() === cleanUser) ||
        (cleanDigits.length >= 6 && normalizePhoneDigits(c.phone) === cleanDigits)
    );
    if (!matched || (matched.password || DEFAULT_CUSTOMER_PASSWORD) !== password) {
      return { ok: false, error: 'Username atau password tidak sesuai.' };
    }
    if (matched.status === 'nonaktif') {
      return { ok: false, error: 'Akun customer dinonaktifkan oleh Pusat Server.' };
    }
    setState((prev) => ({
      ...prev,
      loggedInCustomerId: matched.id,
      activeCustomerId: matched.id,
    }));
    setCustomerTab('riwayat');
    showToast(`Selamat datang, ${matched.name}!`);
    return { ok: true };
  };

  const handleCustomerLogout = () => {
    setState((prev) => ({
      ...prev,
      loggedInCustomerId: null,
    }));
    setCustomerTab('riwayat');
    setQrModalOpen(false);
    showToast('Anda telah keluar dari akun pelanggan.', 'info');
  };

  const handleRegisterMember = (payload: {
    name: string;
    username?: string;
    phone: string;
    email?: string;
    address?: string;
    password?: string;
  }): { ok: boolean; error?: string; customer?: Customer } => {
    const cleanName = payload.name.trim();
    const cleanPhone = payload.phone.trim();
    const cleanAddress = payload.address?.trim() || '';
    const cleanEmail = payload.email?.trim() || '';
    const rawUsername = (
      payload.username?.trim() ||
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 16)
    ).toLowerCase();
    const cleanPassword = payload.password?.trim() || DEFAULT_CUSTOMER_PASSWORD;
    const digits = normalizePhoneDigits(cleanPhone);

    if (!cleanName || digits.length < 8) {
      return { ok: false, error: 'Nama lengkap dan nomor telepon aktif wajib diisi.' };
    }

    if (
      rawUsername &&
      state.customers.some((c) => (c.username || '').toLowerCase() === rawUsername)
    ) {
      return { ok: false, error: 'Username sudah terdaftar. Gunakan username lain.' };
    }

    const existingPhone = state.customers.find(
      (c) => digits.length >= 8 && normalizePhoneDigits(c.phone) === digits
    );
    if (existingPhone) {
      return {
        ok: false,
        error: `Nomor telepon sudah terdaftar atas nama ${existingPhone.name}. Silakan login.`,
      };
    }

    const activeOutlets = state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
    const activeOwners = state.owners && state.owners.length > 0 ? state.owners : DEFAULT_OWNERS;
    const regOutlet =
      (loggedInStaffOutletId && activeOutlets.find((o) => o.id === loggedInStaffOutletId)) ||
      activeOutlets[0];
    const regOwnerId = regOutlet?.ownerId || activeOwners[0]?.id || 'own-1';

    const code = `KSM-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const newMember: Customer = {
      id: generateId('cust'),
      memberCode: code,
      username: rawUsername || `member${code.slice(-4).toLowerCase()}`,
      email: cleanEmail,
      password: cleanPassword,
      name: cleanName,
      phone: cleanPhone,
      address: cleanAddress,
      membershipCategory: 'reguler',
      balance: 0,
      kiloanQuotaKg: 0,
      points: 0,
      tier: 'Reguler',
      vouchers: [],
      totalOrders: 0,
      ownerId: regOwnerId,
      registeredOutletId: regOutlet?.id || 'out-1',
    };

    setState((prev) => ({
      ...prev,
      activeCustomerId: newMember.id,
      loggedInCustomerId: newMember.id,
      customers: [newMember, ...prev.customers],
    }));
    setCustomerTab('riwayat');
    showToast(`Akun berhasil dibuat (${code}) & otomatis masuk ke database Owner dan Kasir.`);
    return { ok: true, customer: newMember };
  };

  const handleUpdateCustomerProfile = (
    customerId: string,
    updates: { phone: string; password?: string }
  ): { ok: boolean; error?: string } => {
    const cleanPhone = updates.phone.trim();
    const digits = normalizePhoneDigits(cleanPhone);
    if (digits.length < 8) {
      return { ok: false, error: 'Nomor telepon minimal 8 digit angka.' };
    }
    const duplicate = state.customers.find(
      (c) => c.id !== customerId && normalizePhoneDigits(c.phone) === digits
    );
    if (duplicate) {
      return { ok: false, error: 'Nomor telepon sudah digunakan akun pelanggan lain.' };
    }
    const nextPassword = updates.password?.trim();
    if (nextPassword && nextPassword.length < 4) {
      return { ok: false, error: 'Password baru minimal 4 karakter.' };
    }

    setState((prev) => ({
      ...prev,
      customers: prev.customers.map((c) =>
        c.id === customerId
          ? {
              ...c,
              phone: cleanPhone,
              ...(nextPassword ? { password: nextPassword } : {}),
            }
          : c
      ),
    }));
    showToast('Pengaturan nomor telepon & password berhasil diperbarui.');
    return { ok: true };
  };

  const handleProcessKasirMemberTopup = (payload: {
    existingCustomerId?: string;
    memberCode?: string;
    name: string;
    phone: string;
    address?: string;
    memberProduct: MemberProduct;
    paymentMethod: 'Tunai' | 'QRIS';
  }): { customer: Customer; amountPaid: number; description: string } | null => {
    const cleanName = payload.name.trim();
    const cleanPhone = payload.phone.trim();
    const cleanAddress = payload.address?.trim() || '';
    const cleanCode = (payload.memberCode || '').trim().toUpperCase();
    const digits = normalizePhoneDigits(cleanPhone);

    const matched =
      (payload.existingCustomerId &&
        state.customers.find((c) => c.id === payload.existingCustomerId)) ||
      (cleanCode &&
        state.customers.find((c) => c.memberCode.toUpperCase() === cleanCode)) ||
      (digits.length >= 8 &&
        state.customers.find((c) => normalizePhoneDigits(c.phone) === digits)) ||
      null;

    if (!matched && (!cleanName || digits.length < 8)) return null;
    const pkg = state.memberProducts.find((p) => p.id === payload.memberProduct.id);
    if (!pkg) {
      showToast('Produk member tidak valid atau belum diatur Owner.', 'warning');
      return null;
    }
    const actingKasir = ensureStaffHasCoin('kasir');
    if (!actingKasir) return null;

    const now = new Date().toISOString();
    const isSaldo = pkg.memberType === 'member_saldo';
    const addedBalance = isSaldo
      ? pkg.balanceAmount ?? pkg.price + (pkg.bonusBalance || 0)
      : 0;
    const addedQuota = !isSaldo ? pkg.quotaKg || 0 : 0;

    const baseCustomer: Customer = matched || {
      id: generateId('cust'),
      memberCode: cleanCode || `KSM-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      username:
        cleanName
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
          .slice(0, 14) || `member${Date.now().toString().slice(-4)}`,
      email: '',
      password: DEFAULT_CUSTOMER_PASSWORD,
      name: cleanName,
      phone: cleanPhone,
      address: cleanAddress,
      membershipCategory: isSaldo ? 'saldo' : 'kiloan',
      balance: 0,
      kiloanQuotaKg: 0,
      points: 0,
      tier: 'Reguler',
      vouchers: [],
      totalOrders: 0,
    };

    const nextBalance = baseCustomer.balance + addedBalance;
    const nextQuota = Number(((baseCustomer.kiloanQuotaKg || 0) + addedQuota).toFixed(2));
    const updatedCustomer: Customer = {
      ...baseCustomer,
      name: cleanName || baseCustomer.name,
      phone: cleanPhone || baseCustomer.phone,
      address: cleanAddress || baseCustomer.address,
      membershipCategory: isSaldo
        ? baseCustomer.membershipCategory === 'kiloan'
          ? 'kiloan'
          : 'saldo'
        : 'kiloan',
      balance: nextBalance,
      kiloanQuotaKg: nextQuota,
    };

    const description = isSaldo
      ? `Top-Up Saldo (${pkg.name}) · ${payload.paymentMethod}`
      : `Top-Up Kuota Kiloan +${addedQuota} kg (${pkg.name}) · ${payload.paymentMethod}`;

    setState((prev) => {
      const existsInPrev = prev.customers.some((c) => c.id === updatedCustomer.id);
      return {
        ...prev,
        ...buildStaffCoinDeduction(
          prev,
          actingKasir,
          'tx_kasir',
          `Top-Up Member · ${updatedCustomer.name}`
        ),
        customers: existsInPrev
          ? prev.customers.map((c) => (c.id === updatedCustomer.id ? updatedCustomer : c))
          : [updatedCustomer, ...prev.customers],
        walletTransactions: [
          {
            id: generateId('wt'),
            customerId: updatedCustomer.id,
            customerName: updatedCustomer.name,
            type: isSaldo ? 'topup' : 'topup_kiloan',
            amount: isSaldo ? addedBalance : 0,
            balanceAfter: isSaldo ? nextBalance : undefined,
            quotaDeltaKg: !isSaldo ? addedQuota : undefined,
            quotaAfterKg: !isSaldo ? nextQuota : undefined,
            pointsDelta: 0,
            description,
            createdAt: now,
          },
          ...prev.walletTransactions,
        ],
      };
    });

    showToast(
      isSaldo
        ? `Top-Up ${updatedCustomer.name} berhasil (+${formatRupiah(addedBalance)}).`
        : `Top-Up Kuota ${updatedCustomer.name} berhasil (+${addedQuota} kg).`
    );

    return {
      customer: updatedCustomer,
      amountPaid: pkg.price,
      description,
    };
  };

  const handleCreatePosOrder = (payload: {
    customer: KasirCustomerInput;
    serviceId: ServiceId | string;
    weightKg: number;
    qty?: number;
    machineId: string;
    paymentMethod: PaymentMethod;
    voucherId?: string;
    note?: string;
  }): string | undefined => {
    const service = state.services.find((s) => s.id === payload.serviceId);
    if (!service) return undefined;
    const resolved = resolveKasirCustomer(state.customers, payload.customer, 'reguler');
    if (!resolved) return undefined;
    const actingKasir = ensureStaffHasCoin('kasir');
    if (!actingKasir) return undefined;
    const machine = payload.machineId
      ? state.machines.find((m) => m.id === payload.machineId) || null
      : null;
    const { customer, isNew } = resolved;
    const usesMemberBenefit =
      !isNew &&
      (payload.paymentMethod === 'Dompet Saldo' ||
        payload.paymentMethod === 'Kuota Kiloan' ||
        Boolean(payload.voucherId));
    if (usesMemberBenefit) {
      const outletsList =
        state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
      const currentOutlet =
        (actingKasir.outletId && outletsList.find((o) => o.id === actingKasir.outletId)) ||
        (loggedInStaffOutletId && outletsList.find((o) => o.id === loggedInStaffOutletId)) ||
        outletsList[0];
      if (currentOutlet) {
        const access = canCustomerUseOutlet(customer, currentOutlet, outletsList, state.owners);
        if (!access.allowed) {
          showToast(access.reason || 'Member tidak berlaku di cabang ini.', 'warning');
          return undefined;
        }
      }
    }
    const orderStages = [...service.workflowStages];
    const initialStatus = getInitialOrderStatus(orderStages, 'POS Kasir');

    const isKiloan = service.unit === 'kg';
    const unitQty = isKiloan ? payload.weightKg : Math.max(1, payload.qty ?? 1);
    const isQuotaPay = !isNew && payload.paymentMethod === 'Kuota Kiloan' && isKiloan;
    const isMemberRate = !isNew && payload.paymentMethod === 'Dompet Saldo';
    const baseSubtotal = Math.round(unitQty * service.regularRate);
    const memberDiscount = isMemberRate
      ? Math.round(unitQty * (service.regularRate - service.memberRate))
      : 0;
    const voucher =
      !isNew && !isQuotaPay && payload.voucherId
        ? customer.vouchers.find((v) => v.id === payload.voucherId && !v.used)
        : undefined;
    const voucherDiscount = voucher
      ? Math.min(baseSubtotal - memberDiscount, voucher.discountAmount)
      : 0;
    const total = isQuotaPay
      ? 0
      : Math.max(0, baseSubtotal - memberDiscount - voucherDiscount);
    const quotaUsedKg = isQuotaPay ? payload.weightKg : undefined;
    const effectivePayMethod: PaymentMethod = voucher ? 'Voucher' : payload.paymentMethod;
    const pointsEarned = calculateTransactionPoints(total, effectivePayMethod);
    const invoiceNo = nextInvoiceNo();
    const orderId = generateId('ord');
    const now = new Date().toISOString();
    const unitDesc = isKiloan
      ? `${payload.weightKg.toFixed(1)} kg`
      : `${unitQty} ${service.unit}`;

    const iotLogId = generateId('iot');
    const relayLabel = machine
      ? machine.type === 'washer'
        ? 'Relay Washer'
        : 'Relay Dryer'
      : '';
    const targetDurationSeconds = machine
      ? machine.type === 'washer'
        ? machine.durationSeconds
        : service.durationMinutes * 60
      : service.durationMinutes * 60;
    const targetDurationMinutes = Math.round(targetDurationSeconds / 60);

    // Step 1: Save nota (and new customer if needed) immediately
    setState((prev) => {
      const baseCustomers = isNew
        ? prev.customers.some((c) => c.id === customer.id)
          ? prev.customers
          : [customer, ...prev.customers]
        : prev.customers;
      const targetBefore = baseCustomers.find((c) => c.id === customer.id) || customer;
      const nextBalanceAfter =
        payload.paymentMethod === 'Dompet Saldo'
          ? Math.max(0, targetBefore.balance - total)
          : undefined;
      const nextQuotaAfter = isQuotaPay
        ? Math.max(0, Number(((targetBefore.kiloanQuotaKg || 0) - payload.weightKg).toFixed(2)))
        : undefined;
      const nextPointsAfter =
        pointsEarned !== 0 ? targetBefore.points + pointsEarned : undefined;
      return {
        ...prev,
        ...buildStaffCoinDeduction(
          prev,
          actingKasir,
          'tx_kasir',
          `Kasir POS · ${invoiceNo}`,
          invoiceNo
        ),
        orders: [
          {
            id: orderId,
            invoiceNo,
            customerId: customer.id,
            customerName: customer.name,
            channel: 'POS Kasir',
            serviceId: service.id,
            serviceName: isKiloan ? service.name : `${service.name} (${unitQty} ${service.unit})`,
            weightKg: isKiloan ? payload.weightKg : 0,
            quotaUsedKg,
            subtotal: baseSubtotal,
            discount: isQuotaPay ? baseSubtotal : memberDiscount + voucherDiscount,
            total,
            paymentMethod: payload.paymentMethod,
            paid: true,
            pointsEarned,
            machineId: machine?.id,
            voucherCode: voucher?.code,
            status: initialStatus,
            workflowStages: orderStages,
            statusHistory: [{ status: initialStatus, timestamp: now }],
            createdAt: now,
            estimatedFinishAt: computeEstimatedFinishIso(now, service),
            note: payload.note,
          },
          ...prev.orders,
        ],
        iotLogs: machine
          ? [
              {
                id: iotLogId,
                machineId: machine.id,
                machineName: machine.name,
                machineType: machine.type,
                source: 'POS Kasir',
                orderId,
                invoiceNo,
                expectedAmount: isQuotaPay ? baseSubtotal : total,
                recordedAmount: isQuotaPay ? baseSubtotal : total,
                durationMinutes: targetDurationMinutes,
                triggeredAt: now,
                auditStatus: 'menunggu',
                auditNote: `Nota tersimpan. Menunggu sinyal 1 detik ke ${relayLabel} START (${
                  machine.type === 'washer'
                    ? `waktu realita mesin ${targetDurationMinutes} mnt`
                    : `durasi produk ${targetDurationMinutes} mnt`
                }).`,
              },
              ...prev.iotLogs,
            ]
          : prev.iotLogs,
        customers: baseCustomers.map((c) => {
          if (c.id !== customer.id) return c;
          const nextBalance =
            payload.paymentMethod === 'Dompet Saldo' ? c.balance - total : c.balance;
          const nextQuota = isQuotaPay
            ? Math.max(0, Number(((c.kiloanQuotaKg || 0) - payload.weightKg).toFixed(2)))
            : c.kiloanQuotaKg || 0;
          const nextPoints = c.points + pointsEarned;
          return {
            ...c,
            balance: Math.max(0, nextBalance),
            kiloanQuotaKg: nextQuota,
            points: nextPoints,
            tier: getTierFromPoints(nextPoints),
            totalOrders: c.totalOrders + 1,
            vouchers: voucher
              ? c.vouchers.map((v) =>
                  v.id === voucher.id ? { ...v, used: true, usedAt: now } : v
                )
              : c.vouchers,
          };
        }),
        walletTransactions:
          payload.paymentMethod === 'Dompet Saldo' || isQuotaPay || pointsEarned > 0
            ? [
                {
                  id: generateId('wt'),
                  customerId: customer.id,
                  customerName: customer.name,
                  type: 'pembayaran',
                  amount: payload.paymentMethod === 'Dompet Saldo' ? -total : 0,
                  balanceAfter: nextBalanceAfter,
                  quotaDeltaKg: isQuotaPay ? -payload.weightKg : undefined,
                  quotaAfterKg: nextQuotaAfter,
                  pointsDelta: pointsEarned,
                  pointsAfter: nextPointsAfter,
                  description: `${
                    payload.paymentMethod === 'Dompet Saldo'
                      ? 'Pembayaran Saldo · '
                      : isQuotaPay
                      ? 'Potong Kuota Kiloan · '
                      : `Pembayaran ${effectivePayMethod} · `
                  }Nota ${invoiceNo} (${service.name} ${unitDesc})`,
                  createdAt: now,
                },
                ...prev.walletTransactions,
              ]
            : prev.walletTransactions,
      };
    });

    if (!machine) {
      showToast(
        `Nota ${invoiceNo} tersimpan${isNew ? ' & pelanggan baru ditambahkan ke Owner' : ''}${isQuotaPay ? ` (-${payload.weightKg.toFixed(1)} kg kuota)` : ''}${pointsEarned > 0 ? ` (+${pointsEarned.toLocaleString('id-ID')} poin)` : ''}.`
      );
      return orderId;
    }

    setPendingTriggers((prev) => [...prev, { orderId, machineId: machine.id }]);
    showToast(
      `Nota ${invoiceNo} tersimpan${isNew ? ' & pelanggan baru ditambahkan ke Owner' : ''}. Mengirim sinyal ${relayLabel} START ke ${machine.id} dalam 1 detik...`,
      'info'
    );

    // Step 2: Fire IoT relay START exactly 1 second after nota transaction succeeds
    const timerId = window.setTimeout(() => {
      triggerTimersRef.current = triggerTimersRef.current.filter((id) => id !== timerId);
      setPendingTriggers((prev) => prev.filter((item) => item.orderId !== orderId));

      setState((prev) => ({
        ...prev,
        machines: prev.machines.map((m) => {
          if (m.id !== machine.id || m.status !== 'tersedia') return m;
          const nextDurationSec =
            m.type === 'washer' ? m.durationSeconds : service.durationMinutes * 60;
          return {
            ...m,
            status: 'berjalan',
            relayState: 'ON',
            activationMode: 'auto_run',
            selectedProgramName: service.name,
            armedSecondsLeft: undefined,
            remainingSeconds: nextDurationSec,
            durationSeconds: nextDurationSec,
            currentOrderId: orderId,
            currentCustomerName: customer.name,
            cyclesToday: m.cyclesToday + 1,
            lastTriggerSource: 'POS Kasir',
          };
        }),
        iotLogs: prev.iotLogs.map((l) =>
          l.id === iotLogId
            ? {
                ...l,
                durationMinutes: targetDurationMinutes,
                auditStatus: 'cocok',
                auditNote: `${relayLabel} START terpicu 1 detik setelah nota ${invoiceNo} (${
                  machine.type === 'washer'
                    ? `waktu realita mesin ${targetDurationMinutes} mnt`
                    : `durasi kategori produk ${targetDurationMinutes} mnt`
                }).`,
              }
            : l
        ),
      }));

      if (
        machine.toruDeviceId?.trim() &&
        (machine.lanIp?.trim() || resolveIoTRouteMode(state.toruConfig) === 'cloud_relay')
      ) {
        dispatchMachineIoTCommand(machine, 'ON', iotLogId);
      } else {
        showToast(
          `${relayLabel} START aktif (simulasi): ${machine.id} menyala (${
            machine.type === 'washer'
              ? `waktu realita mesin ${targetDurationMinutes} mnt`
              : `durasi produk ${targetDurationMinutes} mnt`
          })${pointsEarned > 0 ? ` (+${pointsEarned.toLocaleString('id-ID')} poin)` : ''}.`
        );
      }
    }, 1000);

    triggerTimersRef.current.push(timerId);
    return orderId;
  };

  const handleCreateSelfServicePosOrder = (payload: {
    customer: KasirCustomerInput;
    serviceId?: string;
    machineId: string;
    programName: string;
    durationMinutes: number;
    regularPrice: number;
    memberPrice: number;
    paymentMethod: PaymentMethod;
    voucherId?: string;
  }): string | undefined => {
    const resolved = resolveKasirCustomer(state.customers, payload.customer, 'reguler');
    const machine = state.machines.find((m) => m.id === payload.machineId);
    if (!resolved || !machine || machine.status !== 'tersedia') return undefined;
    const actingKasir = ensureStaffHasCoin('kasir');
    if (!actingKasir) return undefined;
    const { customer, isNew } = resolved;

    const voucher =
      !isNew && payload.voucherId
        ? customer.vouchers.find((v) => v.id === payload.voucherId && !v.used)
        : undefined;
    const isMemberRate = !isNew && payload.paymentMethod === 'Dompet Saldo';
    const total = voucher
      ? Math.max(0, payload.regularPrice - voucher.discountAmount)
      : isMemberRate
      ? payload.memberPrice
      : payload.regularPrice;
    const discount = Math.max(0, payload.regularPrice - total);
    const effectivePayMethod: PaymentMethod = voucher ? 'Voucher' : payload.paymentMethod;
    const pointsEarned = calculateTransactionPoints(total, effectivePayMethod);
    const invoiceNo = nextInvoiceNo();
    const orderId = generateId('ord');
    const iotLogId = generateId('iot');
    const now = new Date().toISOString();

    const selfServiceDef = state.services.find(
      (s) =>
        (payload.serviceId && s.id === payload.serviceId) ||
        s.id === (machine.type === 'washer' ? 'self_wash' : 'self_dry')
    );
    const selfStages: OrderStatus[] = selfServiceDef
      ? [...selfServiceDef.workflowStages]
      : ['Menunggu Diproses', machine.type === 'washer' ? 'Dicuci' : 'Dikeringkan', 'Selesai'];
    const selfInitialStatus = getInitialOrderStatus(selfStages, 'POS Kasir');
    const relayLabel = machine.type === 'washer' ? 'Relay Washer' : 'Relay Dryer';
    const productDurationMinutes = selfServiceDef?.durationMinutes ?? payload.durationMinutes;
    const selfTargetDurationSeconds =
      machine.type === 'washer' ? machine.durationSeconds : productDurationMinutes * 60;
    const selfTargetDurationMinutes = Math.round(selfTargetDurationSeconds / 60);

    setState((prev) => {
      const baseCustomers = isNew
        ? prev.customers.some((c) => c.id === customer.id)
          ? prev.customers
          : [customer, ...prev.customers]
        : prev.customers;
      const targetBefore = baseCustomers.find((c) => c.id === customer.id) || customer;
      const isSaldoPay = payload.paymentMethod === 'Dompet Saldo' && !voucher;
      const nextBalanceAfter = isSaldoPay
        ? Math.max(0, targetBefore.balance - total)
        : undefined;
      const nextPointsAfter =
        pointsEarned !== 0 ? targetBefore.points + pointsEarned : undefined;
      return {
        ...prev,
        ...buildStaffCoinDeduction(
          prev,
          actingKasir,
          'tx_kasir',
          `Kasir Self-Service ${machine.id} · ${invoiceNo}`,
          invoiceNo
        ),
        orders: [
          {
            id: orderId,
            invoiceNo,
            customerId: customer.id,
            customerName: customer.name,
            channel: 'POS Kasir',
            serviceId: machine.type === 'washer' ? 'self_wash' : 'self_dry',
            serviceName: `Self Service · ${payload.programName}`,
            weightKg: machine.capacityKg,
            subtotal: payload.regularPrice,
            discount,
            total,
            paymentMethod: voucher ? 'Voucher' : payload.paymentMethod,
            paid: true,
            pointsEarned,
            machineId: machine.id,
            voucherCode: voucher?.code,
            status: selfInitialStatus,
            workflowStages: selfStages,
            statusHistory: [{ status: selfInitialStatus, timestamp: now }],
            createdAt: now,
            estimatedFinishAt: computeEstimatedFinishIso(
              now,
              prev.services.find(
                (s) => s.id === (machine.type === 'washer' ? 'self_wash' : 'self_dry')
              )
            ),
          },
          ...prev.orders,
        ],
        iotLogs: [
          {
            id: iotLogId,
            machineId: machine.id,
            machineName: machine.name,
            machineType: machine.type,
            source: 'POS Kasir',
            orderId,
            invoiceNo,
            expectedAmount: total,
            recordedAmount: total,
            durationMinutes: selfTargetDurationMinutes,
            triggeredAt: now,
            auditStatus: 'menunggu',
            auditNote: `Nota Self Service ${invoiceNo}. Menunggu sinyal 1 detik ke ${relayLabel} START (${
              machine.type === 'washer'
                ? `waktu realita mesin ${selfTargetDurationMinutes} mnt`
                : `durasi kategori produk ${selfTargetDurationMinutes} mnt`
            }).`,
          },
          ...prev.iotLogs,
        ],
        customers: baseCustomers.map((c) => {
          if (c.id !== customer.id) return c;
          const nextBalance = isSaldoPay ? c.balance - total : c.balance;
          const nextPoints = c.points + pointsEarned;
          return {
            ...c,
            balance: Math.max(0, nextBalance),
            points: nextPoints,
            tier: getTierFromPoints(nextPoints),
            totalOrders: c.totalOrders + 1,
            vouchers: voucher
              ? c.vouchers.map((v) =>
                  v.id === voucher.id ? { ...v, used: true, usedAt: now } : v
                )
              : c.vouchers,
          };
        }),
        walletTransactions:
          isSaldoPay || pointsEarned !== 0
            ? [
                {
                  id: generateId('wt'),
                  customerId: customer.id,
                  customerName: customer.name,
                  type: 'pembayaran',
                  amount: isSaldoPay ? -total : 0,
                  balanceAfter: nextBalanceAfter,
                  pointsDelta: pointsEarned,
                  pointsAfter: nextPointsAfter,
                  description: `${
                    isSaldoPay
                      ? 'Pembayaran Saldo · '
                      : `Pembayaran ${effectivePayMethod} · `
                  }Kasir Self Service ${machine.id} ${payload.programName} (${invoiceNo})`,
                  createdAt: now,
                },
                ...prev.walletTransactions,
              ]
            : prev.walletTransactions,
      };
    });

    setPendingTriggers((prev) => [...prev, { orderId, machineId: machine.id }]);
    showToast(
      `Nota ${invoiceNo} tersimpan${isNew ? ' & pelanggan baru ditambahkan ke Owner' : ''}. Mengirim sinyal ${relayLabel} START ke ${machine.id} dalam 1 detik...`,
      'info'
    );

    const timerId = window.setTimeout(() => {
      triggerTimersRef.current = triggerTimersRef.current.filter((id) => id !== timerId);
      setPendingTriggers((prev) => prev.filter((item) => item.orderId !== orderId));

      setState((prev) => ({
        ...prev,
        machines: prev.machines.map((m) => {
          if (m.id !== machine.id || m.status !== 'tersedia') return m;
          const nextDurationSec =
            m.type === 'washer' ? m.durationSeconds : productDurationMinutes * 60;
          return {
            ...m,
            status: 'berjalan',
            relayState: 'ON',
            activationMode: 'auto_run',
            selectedProgramName: payload.programName,
            armedSecondsLeft: undefined,
            remainingSeconds: nextDurationSec,
            durationSeconds: nextDurationSec,
            currentOrderId: orderId,
            currentCustomerName: customer.name,
            cyclesToday: m.cyclesToday + 1,
            lastTriggerSource: 'POS Kasir',
          };
        }),
        iotLogs: prev.iotLogs.map((l) =>
          l.id === iotLogId
            ? {
                ...l,
                durationMinutes: selfTargetDurationMinutes,
                auditStatus: 'cocok',
                auditNote: `${relayLabel} START terpicu 1 detik setelah nota Self Service ${invoiceNo} (${
                  machine.type === 'washer'
                    ? `waktu realita mesin ${selfTargetDurationMinutes} mnt`
                    : `durasi kategori produk ${selfTargetDurationMinutes} mnt`
                }).`,
              }
            : l
        ),
      }));

      if (
        machine.toruDeviceId?.trim() &&
        (machine.lanIp?.trim() || resolveIoTRouteMode(state.toruConfig) === 'cloud_relay')
      ) {
        dispatchMachineIoTCommand(machine, 'ON', iotLogId);
      } else {
        showToast(
          `${relayLabel} START aktif (simulasi): ${machine.id} menyala (${
            machine.type === 'washer'
              ? `waktu realita mesin ${selfTargetDurationMinutes} mnt`
              : `durasi produk ${selfTargetDurationMinutes} mnt`
          })${pointsEarned > 0 ? ` (+${pointsEarned.toLocaleString('id-ID')} poin)` : ''}.`
        );
      }
    }, 1000);

    triggerTimersRef.current.push(timerId);
    return orderId;
  };

  const handleCreateRetailOrder = (payload: {
    customer: KasirCustomerInput;
    items: Array<{ productId: string; name: string; price: number; qty: number }>;
    paymentMethod: PaymentMethod;
  }): string | undefined => {
    const resolved = resolveKasirCustomer(state.customers, payload.customer, 'reguler');
    if (!resolved || payload.items.length === 0) return undefined;
    const actingKasir = ensureStaffHasCoin('kasir');
    if (!actingKasir) return undefined;
    const { customer, isNew } = resolved;

    const total = payload.items.reduce((sum, item) => sum + item.price * item.qty, 0);
    const itemsSummary = payload.items.map((i) => `${i.name} ×${i.qty}`).join(', ');
    const pointsEarned = calculateTransactionPoints(total, payload.paymentMethod);
    const invoiceNo = nextInvoiceNo();
    const orderId = generateId('ord');
    const now = new Date().toISOString();

    setState((prev) => {
      const baseCustomers = isNew
        ? prev.customers.some((c) => c.id === customer.id)
          ? prev.customers
          : [customer, ...prev.customers]
        : prev.customers;
      const targetBefore = baseCustomers.find((c) => c.id === customer.id) || customer;
      const isSaldoPay = payload.paymentMethod === 'Dompet Saldo';
      const nextBalanceAfter = isSaldoPay
        ? Math.max(0, targetBefore.balance - total)
        : undefined;
      const nextPointsAfter =
        pointsEarned !== 0 ? targetBefore.points + pointsEarned : undefined;
      return {
        ...prev,
        ...buildStaffCoinDeduction(
          prev,
          actingKasir,
          'tx_kasir',
          `Kasir Retail · ${invoiceNo}`,
          invoiceNo
        ),
        orders: [
          {
            id: orderId,
            invoiceNo,
            customerId: customer.id,
            customerName: customer.name,
            channel: 'POS Kasir',
            serviceId: 'retail',
            serviceName: 'Penjualan Retail',
            weightKg: 0,
            subtotal: total,
            discount: 0,
            total,
            paymentMethod: payload.paymentMethod,
            paid: true,
            pointsEarned,
            status: 'Selesai',
            workflowStages: ['Selesai'],
            statusHistory: [{ status: 'Selesai', timestamp: now }],
            createdAt: now,
            itemsSummary,
          },
          ...prev.orders,
        ],
        customers: baseCustomers.map((c) => {
          if (c.id !== customer.id) return c;
          const nextBalance = isSaldoPay ? c.balance - total : c.balance;
          const nextPoints = c.points + pointsEarned;
          return {
            ...c,
            balance: Math.max(0, nextBalance),
            points: nextPoints,
            tier: getTierFromPoints(nextPoints),
            totalOrders: c.totalOrders + 1,
          };
        }),
        walletTransactions:
          isSaldoPay || pointsEarned !== 0
            ? [
                {
                  id: generateId('wt'),
                  customerId: customer.id,
                  customerName: customer.name,
                  type: 'pembayaran',
                  amount: isSaldoPay ? -total : 0,
                  balanceAfter: nextBalanceAfter,
                  pointsDelta: pointsEarned,
                  pointsAfter: nextPointsAfter,
                  description: `Retail ${invoiceNo} (${itemsSummary})`,
                  createdAt: now,
                },
                ...prev.walletTransactions,
              ]
            : prev.walletTransactions,
      };
    });

    showToast(
      `Nota retail ${invoiceNo} lunas ${formatRupiah(total)}${isNew ? ' · pelanggan baru tersimpan di Owner' : ''}${pointsEarned > 0 ? ` (+${pointsEarned.toLocaleString('id-ID')} poin)` : ''}.`
    );
    return orderId;
  };

  const handleAdvanceOrderStatus = (orderId: string, nextStatus: OrderStatus) => {
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) => {
        if (o.id !== orderId) return o;
        const prevHist = o.statusHistory || [];
        const hasEntry = prevHist.some((h) => h.status === nextStatus);
        return {
          ...o,
          status: nextStatus,
          statusHistory: hasEntry
            ? prevHist.map((h) => (h.status === nextStatus ? { status: nextStatus, timestamp: now } : h))
            : [...prevHist, { status: nextStatus, timestamp: now }],
        };
      }),
    }));
    showToast(`Status nota diperbarui menjadi ${nextStatus}.`);
  };

  // --- KURIR HANDLERS ---
  const handleCompleteCourierQris = (payload: {
    jobId: string;
    actualWeightKg: number;
    serviceId: string;
    useMemberDiscount: boolean;
  }) => {
    const job = state.courierJobs.find((j) => j.id === payload.jobId);
    const service = state.services.find((s) => s.id === payload.serviceId);
    if (!job || !service) return;
    const actingKurir = ensureStaffHasCoin('kurir');
    if (!actingKurir) return;

    const rate = payload.useMemberDiscount ? service.memberRate : service.regularRate;
    const subtotal = Math.round(payload.actualWeightKg * service.regularRate);
    const total = Math.round(payload.actualWeightKg * rate);
    const discount = Math.max(0, subtotal - total);
    const pointsEarned = calculateTransactionPoints(total, 'QRIS');
    const now = new Date().toISOString();
    const svcStages = [...service.workflowStages];
    const pickedUpStatus: OrderStatus = svcStages.includes('Terjemput')
      ? 'Terjemput'
      : svcStages.includes('Menunggu Diproses')
      ? 'Menunggu Diproses'
      : svcStages[0] || 'Menunggu Diproses';

    setState((prev) => {
      const existingOrder = prev.orders.some((o) => o.id === job.orderId);
      const nextOrders = existingOrder
        ? prev.orders.map((o) =>
            o.id === job.orderId
              ? {
                  ...o,
                  serviceId: service.id,
                  serviceName: service.name,
                  weightKg: payload.actualWeightKg,
                  subtotal,
                  discount,
                  total,
                  paymentMethod: 'QRIS' as PaymentMethod,
                  paid: true,
                  pointsEarned,
                  workflowStages: svcStages,
                  status: pickedUpStatus,
                  statusHistory: [
                    ...(o.statusHistory || []),
                    { status: pickedUpStatus, timestamp: now },
                  ],
                  estimatedFinishAt: o.estimatedFinishAt || computeEstimatedFinishIso(o.createdAt, service),
                }
              : o
          )
        : [
            {
              id: job.orderId,
              invoiceNo: job.invoiceNo,
              customerId: job.customerId,
              customerName: job.customerName,
              channel: 'Kurir' as const,
              serviceId: service.id,
              serviceName: service.name,
              weightKg: payload.actualWeightKg,
              subtotal,
              discount,
              total,
              paymentMethod: 'QRIS' as PaymentMethod,
              paid: true,
              pointsEarned,
              workflowStages: svcStages,
              status: pickedUpStatus,
              statusHistory: [{ status: pickedUpStatus, timestamp: now }],
              createdAt: now,
              estimatedFinishAt: computeEstimatedFinishIso(now, service),
            },
            ...prev.orders,
          ];

      const targetBefore = prev.customers.find((c) => c.id === job.customerId);
      const nextPointsAfter =
        targetBefore && pointsEarned !== 0 ? targetBefore.points + pointsEarned : undefined;

      return {
        ...prev,
        ...buildStaffCoinDeduction(
          prev,
          actingKurir,
          'tx_kurir',
          `Kurir QRIS · ${job.invoiceNo}`,
          job.invoiceNo
        ),
        courierJobs: prev.courierJobs.map((j) =>
          j.id === job.id
            ? {
                ...j,
                actualWeightKg: payload.actualWeightKg,
                serviceId: service.id,
                paidQris: true,
                totalAmount: total,
                stage: 'Siap Antar',
              }
            : j
        ),
        orders: nextOrders,
        customers: prev.customers.map((c) => {
          if (c.id !== job.customerId) return c;
          const nextPoints = c.points + pointsEarned;
          return {
            ...c,
            points: nextPoints,
            tier: getTierFromPoints(nextPoints),
            totalOrders: c.totalOrders + 1,
          };
        }),
        walletTransactions: [
          {
            id: generateId('wt'),
            customerId: job.customerId,
            customerName: job.customerName,
            type: 'pembayaran',
            amount: 0,
            pointsDelta: pointsEarned,
            pointsAfter: nextPointsAfter,
            description: `Pelunasan QRIS Kurir ${job.invoiceNo} (${payload.actualWeightKg.toFixed(1)} kg)`,
            createdAt: now,
          },
          ...prev.walletTransactions,
        ],
      };
    });

    showToast(
      `QRIS ${job.invoiceNo} lunas ${formatRupiah(total)}${pointsEarned > 0 ? ` (+${pointsEarned.toLocaleString('id-ID')} poin)` : ''}.`
    );
  };

  const handleMarkDelivered = (jobId: string) => {
    const job = state.courierJobs.find((j) => j.id === jobId);
    if (!job) return;
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      courierJobs: prev.courierJobs.map((j) =>
        j.id === jobId ? { ...j, stage: 'Selesai' } : j
      ),
      orders: prev.orders.map((o) =>
        o.id === job.orderId
          ? {
              ...o,
              status: 'Selesai',
              statusHistory: [...(o.statusHistory || []), { status: 'Selesai', timestamp: now }],
            }
          : o
      ),
    }));
    showToast(`Pengantaran ${job.invoiceNo} ditandai selesai.`);
  };

  // --- CUSTOMER HANDLERS ---
  const handleRedeemReward = (customerId: string, rewardId: string) => {
    const customer = state.customers.find((c) => c.id === customerId);
    const reward = REWARD_CATALOG.find((r) => r.id === rewardId);
    if (!customer || !reward || customer.points < reward.pointsCost) return;

    const codePrefix =
      reward.type === 'gratis_cuci'
        ? 'KS-CUCI'
        : reward.type === 'gratis_kering'
        ? 'KS-KERING'
        : 'KS-DISC';
    const voucherCode = `${codePrefix}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const now = new Date().toISOString();

    setState((prev) => {
      const targetBefore = prev.customers.find((c) => c.id === customerId) || customer;
      const nextPointsAfter = Math.max(0, targetBefore.points - reward.pointsCost);
      return {
        ...prev,
        customers: prev.customers.map((c) => {
          if (c.id !== customerId) return c;
          const nextPoints = Math.max(0, c.points - reward.pointsCost);
          return {
            ...c,
            points: nextPoints,
            tier: getTierFromPoints(nextPoints),
            vouchers: [
              {
                id: generateId('vc'),
                code: voucherCode,
                title: reward.title,
                type: reward.type,
                discountAmount: reward.discountAmount,
                used: false,
                createdAt: now,
              },
              ...c.vouchers,
            ],
          };
        }),
        walletTransactions: [
          {
            id: generateId('wt'),
            customerId,
            customerName: customer.name,
            type: 'tukar_poin',
            amount: 0,
            pointsDelta: -reward.pointsCost,
            pointsAfter: nextPointsAfter,
            description: `Tukar ${reward.title} (${voucherCode})`,
            createdAt: now,
          },
          ...prev.walletTransactions,
        ],
      };
    });

    showToast(`Berhasil ditukar: ${reward.title} (${voucherCode}).`);
  };

  const handleSaveOwnerQris = (config: OwnerQrisConfig) => {
    setState((prev) => ({
      ...prev,
      ownerQrisConfig: {
        ...config,
        updatedAt: new Date().toISOString(),
      },
    }));
    showToast('QRIS Outlet Owner berhasil diperbarui untuk layar perangkat keras IoT.');
  };

  const handleStartSelfService = (payload: {
    customerId: string;
    machineId: string;
    serviceId?: string;
    programName: string;
    durationMinutes: number;
    regularPrice: number;
    memberPrice: number;
    activationMode: ActivationMode;
    paymentMethod: PaymentMethod;
    voucherId?: string;
    iotSessionId?: string;
  }) => {
    const customer = state.customers.find((c) => c.id === payload.customerId);
    const machine = state.machines.find((m) => m.id === payload.machineId);
    if (!customer || !machine || machine.status !== 'tersedia') return;
    const coinOutlet = ensureOutletHasCoinForIot(machine.id);
    if (!coinOutlet) return;

    const isAuto = payload.activationMode === 'auto_run';
    const voucher = payload.voucherId
      ? customer.vouchers.find((v) => v.id === payload.voucherId && !v.used)
      : undefined;

    const amountPaid =
      payload.paymentMethod === 'Dompet Saldo'
        ? payload.memberPrice
        : payload.paymentMethod === 'Voucher' && voucher
        ? Math.max(0, payload.regularPrice - voucher.discountAmount)
        : payload.regularPrice;

    const discount = Math.max(0, payload.regularPrice - amountPaid);
    const pointsEarned = calculateTransactionPoints(amountPaid, payload.paymentMethod);
    const invoiceNo = nextInvoiceNo();
    const orderId = generateId('ord');
    const iotLogId = generateId('iot');
    const now = new Date().toISOString();
    const resolvedServiceId =
      payload.serviceId || (machine.type === 'washer' ? 'self_wash' : 'self_dry');
    const serviceDef = state.services.find((s) => s.id === resolvedServiceId);
    const productDurationMinutes = serviceDef?.durationMinutes ?? payload.durationMinutes;
    const relayLabel = machine.type === 'washer' ? 'Relay Washer' : 'Relay Dryer';
    const deviceIdLabel = machine.toruDeviceId || machine.qrCode;
    const targetDurationSeconds =
      machine.type === 'washer' ? machine.durationSeconds : productDurationMinutes * 60;
    const targetDurationMinutes = Math.round(targetDurationSeconds / 60);
    const isDelayedHardwareTrigger = Boolean(payload.iotSessionId);

    setState((prev) => {
      const targetBefore = prev.customers.find((c) => c.id === customer.id) || customer;
      const isSaldoPay = payload.paymentMethod === 'Dompet Saldo';
      const nextBalanceAfter = isSaldoPay
        ? Math.max(0, targetBefore.balance - amountPaid)
        : undefined;
      const nextPointsAfter =
        pointsEarned !== 0 ? targetBefore.points + pointsEarned : undefined;
      return {
        ...prev,
        ...buildOutletIotCoinDeduction(
          prev,
          coinOutlet.id,
          machine.id,
          `IoT Mesin ${machine.id} · ${invoiceNo}`,
          invoiceNo
        ),
        machines: isDelayedHardwareTrigger
          ? prev.machines
          : prev.machines.map((m) => {
              if (m.id !== machine.id) return m;
              const nextDurationSec =
                m.type === 'washer' ? m.durationSeconds : productDurationMinutes * 60;
              return {
                ...m,
                status: isAuto ? 'berjalan' : 'siap_start',
                relayState: isAuto ? 'ON' : 'ARMED',
                activationMode: payload.activationMode,
                selectedProgramName: payload.programName,
                durationSeconds: nextDurationSec,
                remainingSeconds: nextDurationSec,
                armedSecondsLeft: isAuto ? undefined : 60,
                currentOrderId: orderId,
                currentCustomerName: customer.name,
                cyclesToday: isAuto ? m.cyclesToday + 1 : m.cyclesToday,
                lastTriggerSource: 'Self-Service QR',
              };
            }),
        orders: [
          {
            id: orderId,
            invoiceNo,
            customerId: customer.id,
            customerName: customer.name,
            channel: 'Self-Service QR',
            serviceId: resolvedServiceId,
            serviceName: `${machine.type === 'washer' ? 'Cuci' : 'Kering'} · ${payload.programName}`,
            weightKg: machine.capacityKg,
            subtotal: payload.regularPrice,
            discount,
            total: amountPaid,
            paymentMethod: payload.paymentMethod,
            paid: true,
            pointsEarned,
            machineId: machine.id,
            voucherCode: voucher?.code,
            status: (machine.type === 'washer' ? 'Dicuci' : 'Dikeringkan') as OrderStatus,
            workflowStages: (
              serviceDef?.workflowStages || [
                'Menunggu Diproses',
                machine.type === 'washer' ? 'Dicuci' : 'Dikeringkan',
                'Selesai',
              ]
            ) as OrderStatus[],
            statusHistory: [
              {
                status: (machine.type === 'washer' ? 'Dicuci' : 'Dikeringkan') as OrderStatus,
                timestamp: now,
              },
            ],
            createdAt: now,
            estimatedFinishAt: computeEstimatedFinishIso(now, serviceDef),
          },
          ...prev.orders,
        ],
        iotLogs: [
          {
            id: iotLogId,
            machineId: machine.id,
            machineName: machine.name,
            machineType: machine.type,
            source: 'Self-Service QR',
            orderId,
            invoiceNo,
            expectedAmount: amountPaid,
            recordedAmount: amountPaid,
            durationMinutes: targetDurationMinutes,
            triggeredAt: now,
            auditStatus: isDelayedHardwareTrigger ? 'menunggu' : 'cocok',
            auditNote: isDelayedHardwareTrigger
              ? `Pembayaran ${payload.paymentMethod} berhasil. Menunggu sinyal 1 detik ke ${relayLabel} START (ID: ${deviceIdLabel}).`
              : `${payload.programName} · ${relayLabel} ${isAuto ? 'START' : 'ARMED'} (${
                  machine.type === 'washer'
                    ? `waktu realita mesin ${targetDurationMinutes} mnt`
                    : `durasi produk ${targetDurationMinutes} mnt`
                })`,
          },
          ...prev.iotLogs,
        ],
        customers: prev.customers.map((c) => {
          if (c.id !== customer.id) return c;
          const nextBalance = isSaldoPay ? c.balance - amountPaid : c.balance;
          const nextPoints = c.points + pointsEarned;
          return {
            ...c,
            balance: Math.max(0, nextBalance),
            points: nextPoints,
            tier: getTierFromPoints(nextPoints),
            totalOrders: c.totalOrders + 1,
            vouchers: voucher
              ? c.vouchers.map((v) =>
                  v.id === voucher.id ? { ...v, used: true, usedAt: now } : v
                )
              : c.vouchers,
          };
        }),
        walletTransactions:
          isSaldoPay || pointsEarned !== 0
            ? [
                {
                  id: generateId('wt'),
                  customerId: customer.id,
                  customerName: customer.name,
                  type: 'pembayaran',
                  amount: isSaldoPay ? -amountPaid : 0,
                  balanceAfter: nextBalanceAfter,
                  pointsDelta: pointsEarned,
                  pointsAfter: nextPointsAfter,
                  description: `${
                    isSaldoPay
                      ? 'Pembayaran Saldo · '
                      : `Pembayaran ${payload.paymentMethod} · `
                  }Self-Service ${machine.id} ${payload.programName} (${invoiceNo})`,
                  createdAt: now,
                },
                ...prev.walletTransactions,
              ]
            : prev.walletTransactions,
        lastIoTPaymentEvent: payload.iotSessionId
          ? {
              sessionId: payload.iotSessionId,
              machineId: machine.id,
              productName: payload.programName,
              amount: amountPaid,
              paymentMethod: payload.paymentMethod,
              customerName: customer.name,
              completedAt: now,
            }
          : prev.lastIoTPaymentEvent,
      };
    });

    const pointsSuffix =
      pointsEarned > 0 ? `, +${pointsEarned.toLocaleString('id-ID')} poin` : '';

    if (isDelayedHardwareTrigger) {
      setPendingTriggers((prev) => [...prev, { orderId, machineId: machine.id }]);
      showToast(
        `Pembayaran ${payload.paymentMethod} berhasil! Mengirim sinyal ${relayLabel} START ke ${machine.id} (ID: ${deviceIdLabel}) dalam 1 detik...`,
        'info'
      );

      const timerId = window.setTimeout(() => {
        triggerTimersRef.current = triggerTimersRef.current.filter((id) => id !== timerId);
        setPendingTriggers((prev) => prev.filter((item) => item.orderId !== orderId));

        setState((prev) => ({
          ...prev,
          machines: prev.machines.map((m) => {
            if (m.id !== machine.id || m.status !== 'tersedia') return m;
            const nextDurationSec =
              m.type === 'washer' ? m.durationSeconds : productDurationMinutes * 60;
            return {
              ...m,
              status: isAuto ? 'berjalan' : 'siap_start',
              relayState: isAuto ? 'ON' : 'ARMED',
              activationMode: payload.activationMode,
              selectedProgramName: payload.programName,
              durationSeconds: nextDurationSec,
              remainingSeconds: nextDurationSec,
              armedSecondsLeft: isAuto ? undefined : 60,
              currentOrderId: orderId,
              currentCustomerName: customer.name,
              cyclesToday: isAuto ? m.cyclesToday + 1 : m.cyclesToday,
              lastTriggerSource: 'Self-Service QR',
            };
          }),
          iotLogs: prev.iotLogs.map((l) =>
            l.id === iotLogId
              ? {
                  ...l,
                  durationMinutes: targetDurationMinutes,
                  auditStatus: 'cocok',
                  auditNote: `Wi-Fi LAN → ID: ${deviceIdLabel} · ${relayLabel} START terpicu 1 detik setelah bayar ${payload.paymentMethod} (${
                    machine.type === 'washer'
                      ? `waktu realita mesin ${targetDurationMinutes} mnt`
                      : `durasi kategori produk ${targetDurationMinutes} mnt`
                  }) [Simulasi Lokal]`,
                }
              : l
          ),
        }));

        if (
          machine.toruDeviceId?.trim() &&
          (machine.lanIp?.trim() || resolveIoTRouteMode(state.toruConfig) === 'cloud_relay')
        ) {
          dispatchMachineIoTCommand(machine, 'ON', iotLogId);
        } else {
          showToast(
            `[Simulasi] ${relayLabel} START aktif: ${machine.id} (ID: ${deviceIdLabel}) menyala ${targetDurationMinutes} mnt${pointsSuffix}.`
          );
        }
      }, 1000);

      triggerTimersRef.current.push(timerId);
      return;
    }

    showToast(
      isAuto
        ? `${machine.id} (${relayLabel}) otomatis menyala ${targetDurationMinutes} mnt (${payload.programName}${pointsSuffix}).`
        : `${machine.id} terbuka 60 dtk. Tekan tombol START di mesin${pointsSuffix ? ` (${pointsSuffix.slice(2)})` : ''}.`
    );
  };

  const handleCompleteIoTScreenPayment = (payload: {
    sessionId: string;
    machineId: string;
    product: ServiceOption;
    paymentChoice: 'member' | 'qris';
  }): boolean => {
    const machine = state.machines.find((m) => m.id === payload.machineId);
    if (!machine || machine.status !== 'tersedia') {
      showToast(`Mesin ${payload.machineId} sedang tidak tersedia.`, 'warning');
      return false;
    }
    if (!ensureOutletHasCoinForIot(machine.id)) {
      return false;
    }

    if (payload.paymentChoice === 'member') {
      const memberCustomer =
        state.customers.find(
          (c) => c.id === state.activeCustomerId && c.balance >= payload.product.memberRate
        ) ||
        state.customers.find((c) => c.balance >= payload.product.memberRate);
      if (!memberCustomer) {
        showToast('Saldo member tidak mencukupi. Top-up saldo terlebih dahulu.', 'warning');
        return false;
      }
      handleStartSelfService({
        customerId: memberCustomer.id,
        machineId: machine.id,
        serviceId: payload.product.id,
        programName: payload.product.name,
        durationMinutes: payload.product.durationMinutes,
        regularPrice: payload.product.regularRate,
        memberPrice: payload.product.memberRate,
        activationMode: 'auto_run',
        paymentMethod: 'Dompet Saldo',
        iotSessionId: payload.sessionId,
      });
      return true;
    }

    const qrisCustomer =
      state.customers.find((c) => c.id === state.activeCustomerId) || state.customers[0];
    if (qrisCustomer) {
      handleStartSelfService({
        customerId: qrisCustomer.id,
        machineId: machine.id,
        serviceId: payload.product.id,
        programName: payload.product.name,
        durationMinutes: payload.product.durationMinutes,
        regularPrice: payload.product.regularRate,
        memberPrice: payload.product.memberRate,
        activationMode: 'auto_run',
        paymentMethod: 'QRIS',
        iotSessionId: payload.sessionId,
      });
      return true;
    }
    return false;
  };

  // --- PUSAT SERVER HANDLERS ---
  const handleSaveOutlet = (
    payload: Omit<Outlet, 'id' | 'createdAt'> & { id?: string },
    isNew: boolean
  ) => {
    const now = new Date().toISOString();
    setState((prev) => {
      const current = prev.outlets && prev.outlets.length > 0 ? prev.outlets : DEFAULT_OUTLETS;
      const defaultOwnerId = (prev.owners && prev.owners[0]?.id) || DEFAULT_OWNERS[0].id;
      if (isNew) {
        const created: Outlet = {
          id: generateId('out'),
          code: payload.code,
          name: payload.name,
          address: payload.address,
          phone: payload.phone,
          wifiSsid: payload.wifiSsid,
          photoUrl: payload.photoUrl,
          ownerId: payload.ownerId || defaultOwnerId,
          status: payload.status,
          coinBalance: 0,
          employeeCoinBalance: 0,
          createdAt: now,
        };
        return { ...prev, outlets: [...current, created] };
      }
      return {
        ...prev,
        outlets: current.map((o) =>
          o.id === payload.id
            ? {
                ...o,
                code: payload.code,
                name: payload.name,
                address: payload.address,
                phone: payload.phone,
                wifiSsid: payload.wifiSsid,
                ownerId: payload.ownerId || o.ownerId || defaultOwnerId,
                photoUrl: payload.photoUrl !== undefined ? payload.photoUrl : o.photoUrl,
                status: payload.status,
              }
            : o
        ),
      };
    });
    showToast(
      isNew
        ? `Outlet "${payload.name}" berhasil ditambahkan.`
        : `Outlet "${payload.name}" berhasil diperbarui.`
    );
  };

  const handleSaveOwnerProfile = (
    payload: Omit<OwnerProfile, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
    isNew: boolean
  ) => {
    const now = new Date().toISOString();
    setState((prev) => {
      const current = prev.owners && prev.owners.length > 0 ? prev.owners : DEFAULT_OWNERS;
      if (isNew) {
        const created: OwnerProfile = {
          id: generateId('own'),
          code: payload.code,
          name: payload.name,
          brandName: payload.brandName,
          phone: payload.phone,
          email: payload.email,
          note: payload.note,
          shareMemberAcrossOutlets: payload.shareMemberAcrossOutlets !== false,
          createdAt: now,
          updatedAt: now,
        };
        return { ...prev, owners: [...current, created] };
      }
      return {
        ...prev,
        owners: current.map((ow) =>
          ow.id === payload.id
            ? {
                ...ow,
                code: payload.code,
                name: payload.name,
                brandName: payload.brandName,
                phone: payload.phone,
                email: payload.email,
                note: payload.note,
                shareMemberAcrossOutlets: payload.shareMemberAcrossOutlets !== false,
                updatedAt: now,
              }
            : ow
        ),
      };
    });
    showToast(
      isNew
        ? `Grup Owner "${payload.brandName}" berhasil ditambahkan.`
        : `Data Owner "${payload.name}" berhasil diperbarui.`
    );
  };

  const handleAssignOutletOwner = (outletId: string, ownerId: string) => {
    setState((prev) => {
      const currentOutlets = prev.outlets && prev.outlets.length > 0 ? prev.outlets : DEFAULT_OUTLETS;
      const currentOwners = prev.owners && prev.owners.length > 0 ? prev.owners : DEFAULT_OWNERS;
      const targetOwner = currentOwners.find((o) => o.id === ownerId);
      const targetOutlet = currentOutlets.find((o) => o.id === outletId);
      if (!targetOwner || !targetOutlet) return prev;
      showToast(
        `Outlet "${targetOutlet.name}" kini terhubung ke grup ${targetOwner.brandName}.`
      );
      return {
        ...prev,
        outlets: currentOutlets.map((o) => (o.id === outletId ? { ...o, ownerId } : o)),
      };
    });
  };

  const handleUpdateOutletPhoto = (outletId: string, photoUrl?: string) => {
    const cleanUrl = photoUrl?.trim() ? photoUrl.trim() : undefined;
    setState((prev) => {
      const current = prev.outlets && prev.outlets.length > 0 ? prev.outlets : DEFAULT_OUTLETS;
      return {
        ...prev,
        outlets: current.map((o) =>
          o.id === outletId ? { ...o, photoUrl: cleanUrl } : o
        ),
      };
    });
    showToast(
      cleanUrl ? 'Foto outlet berhasil disimpan.' : 'Foto outlet berhasil dihapus.',
      cleanUrl ? 'success' : 'info'
    );
  };

  const handleDeleteOutlet = (outletId: string) => {
    const current = state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
    if (current.length <= 1) return;
    const remaining = current.filter((o) => o.id !== outletId);
    const fallbackId = remaining[0].id;
    setState((prev) => ({
      ...prev,
      outlets: remaining,
      machines: prev.machines.map((m) =>
        m.outletId === outletId ? { ...m, outletId: fallbackId } : m
      ),
    }));
    showToast('Outlet dihapus. Mesin terkait dipindahkan ke outlet aktif pertama.', 'info');
  };

  const handleAddMachine = (payload: AddMachinePayload): { ok: boolean; error?: string } => {
    if (state.machines.some((m) => m.id.toUpperCase() === payload.id.toUpperCase())) {
      return { ok: false, error: `ID Mesin ${payload.id} sudah digunakan.` };
    }
    const cleanDevId = payload.toruDeviceId?.trim();
    if (cleanDevId) {
      const conflict = state.machines.find(
        (m) =>
          m.type === payload.type &&
          (m.toruDeviceId || '').trim().toLowerCase() === cleanDevId.toLowerCase()
      );
      if (conflict) {
        const typeLabel = payload.type === 'washer' ? 'Washer' : 'Dryer';
        return {
          ok: false,
          error: `ID Perangkat "${cleanDevId}" sudah dipakai mesin ${typeLabel} lain (${conflict.id} · ${conflict.name}).`,
        };
      }
    }
    const cleanMac = payload.macAddress?.trim();
    if (cleanMac) {
      const macConflict = state.machines.find(
        (m) =>
          m.type === payload.type &&
          (m.macAddress || '').trim().toLowerCase() === cleanMac.toLowerCase()
      );
      if (macConflict) {
        const typeLabel = payload.type === 'washer' ? 'Washer' : 'Dryer';
        return {
          ok: false,
          error: `MAC Address "${cleanMac}" sudah dipakai mesin ${typeLabel} lain (${macConflict.id} · ${macConflict.name}).`,
        };
      }
    }
    const pairedWasher =
      payload.type === 'dryer'
        ? findPairedMachineByNumber(
            {
              id: payload.id,
              name: payload.name,
              type: payload.type,
              outletId: payload.outletId,
            },
            state.machines,
            'washer'
          )
        : undefined;
    const finalDevId =
      cleanDevId ||
      (payload.type === 'dryer' ? pairedWasher?.toruDeviceId?.trim() || '' : '');
    const finalMac =
      cleanMac ||
      (payload.type === 'dryer' ? pairedWasher?.macAddress?.trim() || '' : '');
    const finalLanIp =
      payload.lanIp?.trim() ||
      (payload.type === 'dryer' ? pairedWasher?.lanIp?.trim() || undefined : undefined);

    const newMachine: Machine = {
      id: payload.id,
      name: payload.name,
      type: payload.type,
      outletId: payload.outletId,
      capacityKg: payload.capacityKg,
      qrCode: `QR-${payload.id}`,
      status: 'tersedia' as const,
      relayState: 'OFF' as const,
      activationMode: 'auto_run' as const,
      remainingSeconds: 0,
      durationSeconds: payload.durationMinutes * 60,
      regularPrice: payload.regularPrice,
      memberPrice: payload.memberPrice,
      cyclesToday: 0,
      kwhPerCycle: payload.type === 'washer' ? 0.6 : 1.8,
      ...(payload.type === 'dryer'
        ? { thermostatTempC: 28, lanPort: pairedWasher?.lanPort }
        : {}),
      toruDeviceId: finalDevId || undefined,
      macAddress: finalMac || undefined,
      lanIp: finalLanIp,
      lanMethod: 'GET' as const,
      coinValueRp: 5000,
      coinPulseMs: 100,
      coinGapMs: 100,
      coinDefaultPulses: 1,
      coinPulsesToday: 0,
    };

    const pairedDryerForNewWasher =
      payload.type === 'washer'
        ? findPairedMachineByNumber(newMachine, state.machines, 'dryer')
        : undefined;

    setState((prev) => ({
      ...prev,
      machines: prev.machines
        .map((m) =>
          pairedDryerForNewWasher &&
          m.id === pairedDryerForNewWasher.id &&
          (finalDevId || finalMac || finalLanIp)
            ? {
                ...m,
                toruDeviceId: finalDevId || m.toruDeviceId,
                macAddress: finalMac || m.macAddress,
                lanIp: finalLanIp || m.lanIp,
              }
            : m
        )
        .concat(newMachine)
        .sort((a, b) => {
          if (a.type !== b.type) return a.type === 'washer' ? -1 : 1;
          return a.id.localeCompare(b.id, undefined, { numeric: true });
        }),
    }));
    showToast(`Mesin ${payload.id} (${payload.name}) berhasil ditambahkan ke Armada & Kasir.`);
    return { ok: true };
  };

  const handleDeleteMachine = (machineId: string) => {
    setState((prev) => ({
      ...prev,
      machines: prev.machines.filter((m) => m.id !== machineId),
      services: prev.services.map((s) => ({
        ...s,
        allowedMachineIds: (s.allowedMachineIds || []).filter((id) => id !== machineId),
      })),
    }));
    showToast(`Mesin ${machineId} dihapus.`, 'info');
  };

  const handleAssignMachineOutlet = (machineId: string, outletId: string) => {
    setState((prev) => ({
      ...prev,
      machines: prev.machines.map((m) =>
        m.id === machineId ? { ...m, outletId } : m
      ),
    }));
    showToast(`Mesin ${machineId} dipindahkan ke outlet baru.`);
  };

  const handlePublishAppUpdate = (payload: {
    version: string;
    channel: AppUpdateChannel;
    forceUpdate: boolean;
    notes: string;
  }) => {
    const now = new Date().toISOString();
    setState((prev) => {
      const cfg = prev.appUpdateConfig || DEFAULT_APP_UPDATE_CONFIG;
      return {
        ...prev,
        appUpdateConfig: {
          ...cfg,
          latestVersion: payload.version,
          channel: payload.channel,
          forceUpdate: payload.forceUpdate,
          releaseNotes: payload.notes,
          lastPublishedAt: now,
          history: [
            {
              id: generateId('rel'),
              version: payload.version,
              channel: payload.channel,
              forceUpdate: payload.forceUpdate,
              notes: payload.notes,
              publishedAt: now,
            },
            ...cfg.history,
          ],
        },
      };
    });
    showToast(`Pembaruan versi v${payload.version} berhasil dipublikasikan.`);
  };

  const handleUpdateAppSettings = (
    patch: Partial<
      Pick<
        AppUpdateConfig,
        'autoUpdateEnabled' | 'forceUpdate' | 'maintenanceMode' | 'maintenanceMessage' | 'channel'
      >
    >
  ) => {
    setState((prev) => ({
      ...prev,
      appUpdateConfig: {
        ...(prev.appUpdateConfig || DEFAULT_APP_UPDATE_CONFIG),
        ...patch,
      },
    }));
  };

  const handleApplyAppUpdate = () => {
    setState((prev) => {
      const cfg = prev.appUpdateConfig || DEFAULT_APP_UPDATE_CONFIG;
      return {
        ...prev,
        appUpdateConfig: {
          ...cfg,
          currentVersion: cfg.latestVersion,
        },
      };
    });
    showToast('Aplikasi berhasil diperbarui ke versi terbaru.');
  };

  const handleSaveStaffAccount = (
    payload: Omit<StaffAccount, 'id' | 'createdAt'> & { id?: string },
    isNew: boolean
  ): { ok: boolean; error?: string } => {
    const cleanUser = payload.username.trim();
    const cleanPass = payload.password.trim();
    if (!payload.name.trim() || !cleanUser || cleanPass.length < 4) {
      return { ok: false, error: 'Nama, username wajib diisi dan password minimal 4 karakter.' };
    }
    const current =
      state.staffAccounts && state.staffAccounts.length > 0
        ? state.staffAccounts
        : DEFAULT_STAFF_ACCOUNTS;
    const duplicate = current.find(
      (s) =>
        s.id !== payload.id &&
        s.role === payload.role &&
        s.username.toLowerCase() === cleanUser.toLowerCase()
    );
    if (duplicate) {
      return { ok: false, error: `Username "${cleanUser}" sudah dipakai untuk peran ${payload.role}.` };
    }
    const now = new Date().toISOString();
    setState((prev) => {
      const list =
        prev.staffAccounts && prev.staffAccounts.length > 0
          ? prev.staffAccounts
          : DEFAULT_STAFF_ACCOUNTS;
      if (isNew) {
        const next: StaffAccount = {
          id: generateId('stf'),
          role: payload.role,
          name: payload.name.trim(),
          username: cleanUser,
          password: cleanPass,
          outletId: payload.outletId,
          ownerId:
            payload.role === 'owner'
              ? payload.ownerId || (prev.owners && prev.owners[0]?.id) || DEFAULT_OWNERS[0].id
              : payload.ownerId,
          coinBalance: 0,
          status: payload.status,
          createdAt: now,
        };
        return { ...prev, staffAccounts: [...list, next] };
      }
      return {
        ...prev,
        staffAccounts: list.map((s) =>
          s.id === payload.id
            ? {
                ...s,
                role: payload.role,
                name: payload.name.trim(),
                username: cleanUser,
                password: cleanPass,
                outletId: payload.outletId,
                ownerId:
                  payload.role === 'owner'
                    ? payload.ownerId || s.ownerId || (prev.owners && prev.owners[0]?.id) || DEFAULT_OWNERS[0].id
                    : s.ownerId,
                status: payload.status,
              }
            : s
        ),
      };
    });
    showToast(
      isNew
        ? `Akun ${payload.role} "${payload.name}" ditambahkan di bawah Pusat Server.`
        : `Akun "${payload.name}" berhasil diperbarui.`
    );
    return { ok: true };
  };

  const handleToggleStaffStatus = (staffId: string) => {
    const current =
      state.staffAccounts && state.staffAccounts.length > 0
        ? state.staffAccounts
        : DEFAULT_STAFF_ACCOUNTS;
    const target = current.find((s) => s.id === staffId);
    if (!target) return;
    if (target.role === 'owner' && target.status === 'aktif') {
      const activeOwners = current.filter((s) => s.role === 'owner' && s.status === 'aktif');
      if (activeOwners.length <= 1) {
        showToast('Minimal harus ada 1 akun Owner yang aktif.', 'warning');
        return;
      }
    }
    setState((prev) => ({
      ...prev,
      staffAccounts: (prev.staffAccounts && prev.staffAccounts.length > 0
        ? prev.staffAccounts
        : DEFAULT_STAFF_ACCOUNTS
      ).map((s) =>
        s.id === staffId ? { ...s, status: s.status === 'aktif' ? 'nonaktif' : 'aktif' } : s
      ),
    }));
    showToast(
      `Akun ${target.name} ${target.status === 'aktif' ? 'dinonaktifkan' : 'diaktifkan kembali'}.`,
      'info'
    );
  };

  const handleDeleteStaffAccount = (staffId: string) => {
    const current =
      state.staffAccounts && state.staffAccounts.length > 0
        ? state.staffAccounts
        : DEFAULT_STAFF_ACCOUNTS;
    const target = current.find((s) => s.id === staffId);
    if (!target) return;
    if (target.role === 'owner') {
      const owners = current.filter((s) => s.role === 'owner');
      if (owners.length <= 1) {
        showToast('Minimal harus ada 1 akun Owner terdaftar.', 'warning');
        return;
      }
    }
    setState((prev) => ({
      ...prev,
      staffAccounts: (prev.staffAccounts && prev.staffAccounts.length > 0
        ? prev.staffAccounts
        : DEFAULT_STAFF_ACCOUNTS
      ).filter((s) => s.id !== staffId),
    }));
    showToast(`Akun "${target.name}" dihapus dari Pusat Server.`, 'info');
  };

  const handleToggleCustomerStatus = (customerId: string) => {
    const target = state.customers.find((c) => c.id === customerId);
    if (!target) return;
    const nextStatus = target.status === 'nonaktif' ? 'aktif' : 'nonaktif';
    setState((prev) => ({
      ...prev,
      loggedInCustomerId:
        nextStatus === 'nonaktif' && prev.loggedInCustomerId === customerId
          ? null
          : prev.loggedInCustomerId,
      customers: prev.customers.map((c) =>
        c.id === customerId ? { ...c, status: nextStatus } : c
      ),
    }));
    showToast(
      `Customer ${target.name} ${nextStatus === 'aktif' ? 'diaktifkan' : 'dinonaktifkan'} oleh Pusat Server.`,
      'info'
    );
  };

  const handleResetCustomerPassword = (
    customerId: string,
    newPassword: string
  ): { ok: boolean; error?: string } => {
    const clean = newPassword.trim();
    if (clean.length < 4) {
      return { ok: false, error: 'Password minimal 4 karakter.' };
    }
    setState((prev) => ({
      ...prev,
      customers: prev.customers.map((c) =>
        c.id === customerId ? { ...c, password: clean } : c
      ),
    }));
    showToast('Password customer berhasil direset.');
    return { ok: true };
  };

  const handleSaveServerAdmin = (next: ServerAdminAccount): { ok: boolean; error?: string } => {
    if (!next.username.trim() || next.password.trim().length < 4) {
      return { ok: false, error: 'Username wajib diisi dan password minimal 4 karakter.' };
    }
    const cleaned = { username: next.username.trim(), password: next.password.trim() };
    setServerAdmin(cleaned);
    try {
      window.localStorage.setItem(SERVER_ADMIN_KEY, JSON.stringify(cleaned));
    } catch {
      // Ignore storage errors
    }
    showToast('Kredensial utama Pusat Server berhasil diperbarui.');
    return { ok: true };
  };

  // --- COIN ECONOMY HANDLERS (Pusat Server -> Outlet -> Karyawan) ---
  const handleSetCoinPrice = (priceRp: number) => {
    const clean = Math.max(100, Math.round(priceRp));
    setState((prev) => ({
      ...prev,
      coinPricePerUnitRp: clean,
    }));
    showToast(`Harga jual 1 Coin dari Pusat Server diatur ke ${formatRupiah(clean)}.`);
  };

  const handleDirectSendOutletCoin = (
    outletId: string,
    amount: number,
    note?: string
  ): { ok: boolean; error?: string } => {
    const cleanAmount = Math.round(amount);
    if (!Number.isFinite(cleanAmount) || cleanAmount < 1) {
      return { ok: false, error: 'Jumlah Coin minimal 1.' };
    }
    const outletsList =
      state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
    const outlet = outletsList.find((o) => o.id === outletId);
    if (!outlet) {
      return { ok: false, error: 'Outlet tidak ditemukan.' };
    }
    const now = new Date().toISOString();
    const tx: CoinTransaction = {
      id: generateId('ctx'),
      type: 'server_topup_outlet',
      outletId: outlet.id,
      outletName: outlet.name,
      deltaCoin: cleanAmount,
      description: note?.trim()
        ? `Pusat Server kirim Coin ke ${outlet.name} (${note.trim()})`
        : `Pusat Server kirim Coin ke ${outlet.name}`,
      createdAt: now,
    };
    setState((prev) => {
      const prevOutlets =
        prev.outlets && prev.outlets.length > 0 ? prev.outlets : DEFAULT_OUTLETS;
      return {
        ...prev,
        outlets: prevOutlets.map((o) =>
          o.id === outlet.id
            ? { ...o, coinBalance: (o.coinBalance ?? 0) + cleanAmount }
            : o
        ),
        coinTransactions: [tx, ...(prev.coinTransactions || [])],
      };
    });
    showToast(
      `+${cleanAmount.toLocaleString('id-ID')} Coin berhasil dikirim ke ${outlet.name} (Pusat Server ∞ Unlimited).`
    );
    return { ok: true };
  };

  const handleResolveCoinPurchaseRequest = (
    requestId: string,
    decision: 'disetujui' | 'ditolak'
  ) => {
    const req = (state.coinPurchaseRequests || []).find((r) => r.id === requestId);
    if (!req || req.status !== 'menunggu') return;
    const now = new Date().toISOString();

    setState((prev) => {
      const prevOutlets =
        prev.outlets && prev.outlets.length > 0 ? prev.outlets : DEFAULT_OUTLETS;
      const nextRequests = (prev.coinPurchaseRequests || []).map((r) =>
        r.id === requestId ? { ...r, status: decision, resolvedAt: now } : r
      );
      if (decision === 'ditolak') {
        return {
          ...prev,
          coinPurchaseRequests: nextRequests,
        };
      }
      const tx: CoinTransaction = {
        id: generateId('ctx'),
        type: 'server_topup_outlet',
        outletId: req.outletId,
        outletName: req.outletName,
        deltaCoin: req.coinAmount,
        description: `Pembelian Coin Owner disetujui Pusat Server · ${req.outletName} (${formatRupiah(req.totalPriceRp)})`,
        createdAt: now,
      };
      return {
        ...prev,
        outlets: prevOutlets.map((o) =>
          o.id === req.outletId
            ? { ...o, coinBalance: (o.coinBalance ?? 0) + req.coinAmount }
            : o
        ),
        coinPurchaseRequests: nextRequests,
        coinTransactions: [tx, ...(prev.coinTransactions || [])],
      };
    });

    showToast(
      decision === 'disetujui'
        ? `Permintaan +${req.coinAmount.toLocaleString('id-ID')} Coin untuk ${req.outletName} disetujui.`
        : `Permintaan Coin untuk ${req.outletName} ditolak.`,
      decision === 'disetujui' ? 'success' : 'warning'
    );
  };

  const handleRequestBuyCoin = (payload: {
    outletId: string;
    coinAmount: number;
    paymentNote?: string;
  }): { ok: boolean; error?: string } => {
    const cleanAmount = Math.round(payload.coinAmount);
    if (!Number.isFinite(cleanAmount) || cleanAmount < 1) {
      return { ok: false, error: 'Jumlah pembelian minimal 1 Coin.' };
    }
    const outletsList =
      state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
    const outlet = outletsList.find((o) => o.id === payload.outletId);
    if (!outlet) {
      return { ok: false, error: 'Outlet tujuan tidak ditemukan.' };
    }
    const pricePerCoin = state.coinPricePerUnitRp ?? DEFAULT_COIN_PRICE_RP;
    const newReq: CoinPurchaseRequest = {
      id: generateId('creq'),
      outletId: outlet.id,
      outletName: outlet.name,
      requestedBy: loggedInStaffName || 'Owner Outlet',
      coinAmount: cleanAmount,
      pricePerCoinRp: pricePerCoin,
      totalPriceRp: cleanAmount * pricePerCoin,
      paymentNote: payload.paymentNote?.trim() || undefined,
      status: 'menunggu',
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      coinPurchaseRequests: [newReq, ...(prev.coinPurchaseRequests || [])],
    }));
    showToast(
      `Permintaan beli ${cleanAmount.toLocaleString('id-ID')} Coin untuk ${outlet.name} dikirim ke Pusat Server.`
    );
    return { ok: true };
  };

  const handleTransferCoinToStaff = (payload: {
    outletId: string;
    amount: number;
  }): { ok: boolean; error?: string } => {
    const cleanAmount = Math.round(payload.amount);
    if (!Number.isFinite(cleanAmount) || cleanAmount < 1) {
      return { ok: false, error: 'Jumlah kirim Coin minimal 1.' };
    }
    const outletsList =
      state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
    const outlet = outletsList.find((o) => o.id === payload.outletId);
    if (!outlet) {
      return { ok: false, error: 'Outlet sumber tidak ditemukan.' };
    }
    if ((outlet.coinBalance ?? 0) < cleanAmount) {
      return {
        ok: false,
        error: `Saldo Coin ${outlet.name} tidak mencukupi (tersedia ${outlet.coinBalance ?? 0} Coin).`,
      };
    }

    const now = new Date().toISOString();
    const tx: CoinTransaction = {
      id: generateId('ctx'),
      type: 'outlet_to_staff',
      outletId: outlet.id,
      outletName: outlet.name,
      deltaCoin: cleanAmount,
      description: `Owner kirim ${cleanAmount} Coin dari ${outlet.name} ke Coin Karyawan (Kasir & Kurir)`,
      createdAt: now,
    };

    setState((prev) => {
      const prevOutlets =
        prev.outlets && prev.outlets.length > 0 ? prev.outlets : DEFAULT_OUTLETS;
      return {
        ...prev,
        outlets: prevOutlets.map((o) =>
          o.id === outlet.id
            ? {
                ...o,
                coinBalance: Math.max(0, (o.coinBalance ?? 0) - cleanAmount),
                employeeCoinBalance: (o.employeeCoinBalance ?? 0) + cleanAmount,
              }
            : o
        ),
        coinTransactions: [tx, ...(prev.coinTransactions || [])],
      };
    });

    showToast(`${cleanAmount} Coin dikirim ke Coin Karyawan ${outlet.name}.`);
    return { ok: true };
  };

  const handleReturnCoinFromStaff = (
    outletId: string,
    amount: number
  ): { ok: boolean; error?: string } => {
    const cleanAmount = Math.round(amount);
    if (!Number.isFinite(cleanAmount) || cleanAmount < 1) {
      return { ok: false, error: 'Jumlah tarik Coin minimal 1.' };
    }
    const outletsList =
      state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
    const outlet = outletsList.find((o) => o.id === outletId);
    if (!outlet) {
      return { ok: false, error: 'Outlet tujuan tidak ditemukan.' };
    }
    if ((outlet.employeeCoinBalance ?? 0) < cleanAmount) {
      return {
        ok: false,
        error: `Saldo Coin Karyawan ${outlet.name} hanya ${outlet.employeeCoinBalance ?? 0} Coin.`,
      };
    }

    const now = new Date().toISOString();
    const tx: CoinTransaction = {
      id: generateId('ctx'),
      type: 'staff_to_outlet',
      outletId: outlet.id,
      outletName: outlet.name,
      deltaCoin: cleanAmount,
      description: `Owner tarik ${cleanAmount} Coin Karyawan kembali ke ${outlet.name}`,
      createdAt: now,
    };

    setState((prev) => {
      const prevOutlets =
        prev.outlets && prev.outlets.length > 0 ? prev.outlets : DEFAULT_OUTLETS;
      return {
        ...prev,
        outlets: prevOutlets.map((o) =>
          o.id === outlet.id
            ? {
                ...o,
                coinBalance: (o.coinBalance ?? 0) + cleanAmount,
                employeeCoinBalance: Math.max(0, (o.employeeCoinBalance ?? 0) - cleanAmount),
              }
            : o
        ),
        coinTransactions: [tx, ...(prev.coinTransactions || [])],
      };
    });

    showToast(`${cleanAmount} Coin Karyawan ditarik kembali ke ${outlet.name}.`, 'info');
    return { ok: true };
  };

  // --- SUB-NAVIGATION CONFIG ---
  const subNavItems: Array<{ id: string; label: string }> =
    role === 'server'
      ? [
          { id: 'outlet', label: 'Outlet' },
          { id: 'mesin', label: 'Mesin' },
          { id: 'iot', label: 'Pengaturan IoT' },
          { id: 'coin', label: 'Coin Outlet' },
          { id: 'pengguna', label: 'Pengguna & Akses' },
          { id: 'update', label: 'Pembaruan Aplikasi' },
        ]
      : role === 'owner'
      ? [
          { id: 'dashboard', label: 'Dashboard' },
          { id: 'owner', label: 'Data Owner' },
          { id: 'audit', label: 'Audit IoT' },
          { id: 'armada', label: 'Armada Mesin' },
          { id: 'coin', label: 'Coin Outlet' },
          { id: 'produk', label: 'Produk & Alur' },
          { id: 'pelanggan', label: 'Pelanggan' },
          { id: 'member', label: 'Member' },
          { id: 'laporan', label: 'Laporan & Saldo' },
        ]
      : role === 'kasir'
      ? [
          { id: 'pos', label: 'Buat Nota' },
          { id: 'daftar', label: 'Daftar Nota' },
        ]
      : role === 'kurir'
      ? [
          { id: 'tugas', label: 'Tugas Lapangan' },
          { id: 'riwayat', label: 'Riwayat Antar' },
        ]
      : state.loggedInCustomerId
      ? [
          { id: 'riwayat', label: 'Saldo & Riwayat' },
          { id: 'profil', label: 'Profil & Pengaturan' },
        ]
      : [];

  const activeSubTab =
    role === 'server'
      ? serverTab
      : role === 'owner'
      ? ownerTab
      : role === 'kasir'
      ? kasirTab
      : role === 'kurir'
      ? kurirTab
      : customerTab;

  const setActiveSubTab = (id: string) => {
    if (role === 'server') setServerTab(id as ServerTab);
    else if (role === 'owner') setOwnerTab(id as OwnerTab);
    else if (role === 'kasir') setKasirTab(id as KasirTab);
    else if (role === 'kurir') setKurirTab(id as KurirTab);
    else setCustomerTab(id as CustomerTab);
    setMobileNavOpen(false);
  };

  const activeSubLabel =
    role === 'customer' && !state.loggedInCustomerId
      ? 'Masuk / Buat Akun'
      : subNavItems.find((item) => item.id === activeSubTab)?.label || '';
  const activeRoleMeta = ROLE_META.find((r) => r.id === role) || ROLE_META[1];
  const activeRoleLabel = activeRoleMeta.label;
  const ActiveRoleIcon = activeRoleMeta.icon;
  const discrepancyCount = state.iotLogs.filter((l) => l.auditStatus === 'selisih').length;
  const currentOutletObj = (() => {
    const outlets = state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
    return (
      (loggedInStaffOutletId && outlets.find((o) => o.id === loggedInStaffOutletId)) ||
      outlets[0]
    );
  })();
  const currentOutletName = currentOutletObj?.name || 'Pusat';
  const actingStaffCoinBalance = (() => {
    if (role !== 'kasir' && role !== 'kurir') return null;
    const staff = resolveActingStaff(role);
    const outletsList =
      state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
    const outlet =
      (staff?.outletId && outletsList.find((o) => o.id === staff.outletId)) ||
      (loggedInStaffOutletId && outletsList.find((o) => o.id === loggedInStaffOutletId)) ||
      outletsList[0];
    return outlet?.employeeCoinBalance ?? 0;
  })();
  const totalOutletCoins = (
    state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS
  ).reduce((sum, o) => sum + (o.coinBalance ?? 0), 0);

  const enterRole = (target: Role, staffMeta?: SessionStaffMeta) => {
    setActiveRole(target);
    setLoggedInStaffId(staffMeta?.id || null);
    setLoggedInStaffName(staffMeta?.name || null);
    setLoggedInStaffOutletId(staffMeta?.outletId || null);
    setLoginUsername('');
    setLoginPassword('');
    setShowLoginPassword(false);
    setShowRegPassword(false);
    setLoginError('');
    setMobileNavOpen(false);
    try {
      window.sessionStorage.setItem(SESSION_ROLE_KEY, target);
      if (staffMeta) {
        window.sessionStorage.setItem(SESSION_STAFF_KEY, JSON.stringify(staffMeta));
      } else {
        window.sessionStorage.removeItem(SESSION_STAFF_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  };

  const handleRoleLogout = () => {
    if (activeRole === 'customer') {
      setState((prev) => ({ ...prev, loggedInCustomerId: null }));
      setQrModalOpen(false);
    }
    setActiveRole(null);
    setLoggedInStaffId(null);
    setLoggedInStaffName(null);
    setLoggedInStaffOutletId(null);
    setLoginRole(lockedRole || 'owner');
    setOwnerTab('dashboard');
    setLoginUsername('');
    setLoginPassword('');
    setShowLoginPassword(false);
    setShowRegPassword(false);
    setLoginError('');
    setCustomerAuthMode('login');
    setMobileNavOpen(false);
    try {
      window.sessionStorage.removeItem(SESSION_ROLE_KEY);
      window.sessionStorage.removeItem(SESSION_STAFF_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const handleUnifiedLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetRole = lockedRole || loginRole;
    const cleanUser = loginUsername.trim();
    const cleanPass = loginPassword.trim();

    if (targetRole === 'server') {
      if (
        cleanUser.toLowerCase() === serverAdmin.username.toLowerCase() &&
        cleanPass === serverAdmin.password
      ) {
        enterRole('server', { name: 'Admin Pusat Server' });
        showToast('Berhasil login ke Pusat Server.');
      } else {
        setLoginError('Username atau password Pusat Server salah.');
      }
      return;
    }

    if (targetRole === 'customer') {
      const res = handleCustomerLogin(cleanUser, cleanPass);
      if (!res.ok) {
        setLoginError(res.error || 'Login gagal. Periksa username/No. HP dan password.');
        return;
      }
      enterRole('customer');
      return;
    }

    const accounts =
      state.staffAccounts && state.staffAccounts.length > 0
        ? state.staffAccounts
        : DEFAULT_STAFF_ACCOUNTS;
    const matched = accounts.find(
      (s) =>
        s.role === targetRole &&
        s.username.toLowerCase() === cleanUser.toLowerCase() &&
        s.password === cleanPass
    );
    if (!matched) {
      setLoginError(
        `Username atau password ${ROLE_META.find((r) => r.id === targetRole)?.label} salah.`
      );
      return;
    }
    if (matched.status === 'nonaktif') {
      setLoginError('Akun ini dinonaktifkan oleh Pusat Server.');
      return;
    }
    enterRole(targetRole, { id: matched.id, name: matched.name, outletId: matched.outletId });
    showToast(`Berhasil login sebagai ${matched.name}.`);
  };

  const handleUnifiedCustomerRegister = (e: React.FormEvent) => {
    e.preventDefault();
    const res = handleRegisterMember({
      name: regName,
      username: regUsername,
      phone: regPhone,
      password: regPassword,
    });
    if (!res.ok) {
      setLoginError(res.error || 'Pendaftaran gagal.');
      return;
    }
    setRegName('');
    setRegUsername('');
    setRegPhone('');
    setRegPassword('');
    setCustomerAuthMode('login');
    enterRole('customer');
  };

  const renderRolePortal = () => {
    const effectiveRole: Role = lockedRole || loginRole;
    const isCustomer = effectiveRole === 'customer';
    const isServer = effectiveRole === 'server';
    const effectiveMeta = ROLE_META.find((r) => r.id === effectiveRole) || ROLE_META[1];
    const subordinateRoles = ROLE_META.filter((r) => r.id !== 'server');
    const defaultStaffAccount = !isServer && !isCustomer
      ? DEFAULT_STAFF_ACCOUNTS.find((s) => s.role === effectiveRole)
      : undefined;
    const isServerDefault =
      serverAdmin.username.toLowerCase() === DEFAULT_SERVER_ADMIN.username.toLowerCase() &&
      serverAdmin.password === DEFAULT_SERVER_ADMIN.password;
    const defaultCreds = isServer
      ? isServerDefault
        ? DEFAULT_SERVER_ADMIN
        : null
      : defaultStaffAccount
      ? { username: defaultStaffAccount.username, password: defaultStaffAccount.password }
      : null;

    return (
      <div
        style={{ backgroundImage: `url(${APP_BACKGROUND_URL})` }}
        className="flex min-h-screen items-center justify-center bg-[#260947] bg-cover bg-center bg-fixed p-4 text-slate-900"
      >
        <div className="w-full max-w-md overflow-hidden rounded-2xl border border-white/45 bg-white/75 shadow-2xl backdrop-blur-xl">
          <div className="flex flex-col items-center border-b border-white/40 px-6 py-6 text-center">
            <img
              src={APP_LOGO_URL}
              alt="Logo Nona Laundry"
              referrerPolicy="no-referrer"
              className="h-14 w-14 rounded-2xl object-cover shadow-md"
            />
            <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-900">
              Nona Laundry
            </h1>
            <p className="mt-0.5 text-xs text-slate-700">
              {lockedRole
                ? `Login khusus ${effectiveMeta.label}`
                : 'Owner, Karyawan & Customer di bawah naungan Pusat Server'}
            </p>
          </div>

          <div className="space-y-4 p-6">
            {/* Hierarchy Selector: Pusat Server on top, Owner/Kasir/Kurir/Customer underneath */}
            {!lockedRole && (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-800">
                  Login sebagai
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setLoginRole('server');
                    setLoginError('');
                    setCustomerAuthMode('login');
                  }}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-bold transition ${
                    effectiveRole === 'server'
                      ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                      : 'border-slate-300/80 bg-white/65 text-slate-900 hover:bg-white'
                  }`}
                >
                  <Server className="h-3.5 w-3.5" />
                  Pusat Server (Pengelola Utama)
                </button>

                <div className="pt-1">
                  <p className="mb-1 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                    Di bawah naungan Pusat Server
                  </p>
                  <div className="grid grid-cols-4 gap-1 rounded-xl border border-white/60 bg-slate-900/5 p-1">
                    {subordinateRoles.map((item) => {
                      const selected = effectiveRole === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setLoginRole(item.id);
                            setLoginError('');
                            setCustomerAuthMode('login');
                          }}
                          className={`rounded-lg py-2 text-xs font-semibold transition ${
                            selected
                              ? 'bg-teal-700 text-white shadow-xs'
                              : 'text-slate-700 hover:bg-white/70'
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Customer Login / Register toggle */}
            {isCustomer && (
              <div className="flex gap-2 border-b border-slate-200/80 pb-2">
                <button
                  type="button"
                  onClick={() => {
                    setCustomerAuthMode('login');
                    setLoginError('');
                  }}
                  className={`flex-1 rounded-lg py-1.5 text-xs font-semibold ${
                    customerAuthMode === 'login'
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-700 hover:bg-white/70'
                  }`}
                >
                  Masuk Customer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomerAuthMode('register');
                    setLoginError('');
                  }}
                  className={`flex-1 rounded-lg py-1.5 text-xs font-semibold ${
                    customerAuthMode === 'register'
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-700 hover:bg-white/70'
                  }`}
                >
                  Daftar Baru
                </button>
              </div>
            )}

            {isCustomer && customerAuthMode === 'register' ? (
              <form onSubmit={handleUnifiedCustomerRegister} className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-800">
                    Nama Lengkap
                  </label>
                  <input
                    type="text"
                    required
                    value={regName}
                    onChange={(e) => {
                      setRegName(e.target.value);
                      setLoginError('');
                    }}
                    placeholder="Contoh: Budi Santoso"
                    className="w-full rounded-xl border border-slate-300 bg-white/95 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-800">
                    Username
                  </label>
                  <input
                    type="text"
                    value={regUsername}
                    onChange={(e) => {
                      setRegUsername(e.target.value);
                      setLoginError('');
                    }}
                    placeholder="Contoh: budi"
                    className="w-full rounded-xl border border-slate-300 bg-white/95 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-800">
                    Nomor HP / WhatsApp
                  </label>
                  <input
                    type="tel"
                    required
                    value={regPhone}
                    onChange={(e) => {
                      setRegPhone(e.target.value);
                      setLoginError('');
                    }}
                    placeholder="0812xxxxxxxx"
                    className="w-full rounded-xl border border-slate-300 bg-white/95 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-800">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showRegPassword ? 'text' : 'password'}
                      required
                      minLength={4}
                      value={regPassword}
                      onChange={(e) => {
                        setRegPassword(e.target.value);
                        setLoginError('');
                      }}
                      placeholder="Minimal 4 karakter"
                      className="w-full rounded-xl border border-slate-300 bg-white/95 py-2.5 pl-3.5 pr-10 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPassword((prev) => !prev)}
                      aria-label={showRegPassword ? 'Sembunyikan password' : 'Lihat password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    >
                      {showRegPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                {loginError && (
                  <p className="text-xs font-medium text-red-700">{loginError}</p>
                )}
                <button
                  type="submit"
                  className="w-full rounded-xl bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 shadow-sm"
                >
                  Daftar &amp; Masuk Customer
                </button>
              </form>
            ) : (
              <form onSubmit={handleUnifiedLoginSubmit} className="space-y-3.5">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-800">
                    {isCustomer ? 'Username / Email / No. HP' : 'Username'}
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={loginUsername}
                    onChange={(e) => {
                      setLoginUsername(e.target.value);
                      setLoginError('');
                    }}
                    placeholder={
                      isCustomer
                        ? 'Masukkan username, email, atau No. HP'
                        : `Username ${effectiveMeta.label.toLowerCase()}`
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white/95 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-800">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      required
                      value={loginPassword}
                      onChange={(e) => {
                        setLoginPassword(e.target.value);
                        setLoginError('');
                      }}
                      placeholder="Masukkan password"
                      className="w-full rounded-xl border border-slate-300 bg-white/95 py-2.5 pl-3.5 pr-10 text-sm text-slate-900 focus:border-teal-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      aria-label={showLoginPassword ? 'Sembunyikan password' : 'Lihat password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    >
                      {showLoginPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {loginError && (
                  <p className="text-xs font-medium text-red-700">{loginError}</p>
                )}

                <button
                  type="submit"
                  className={`w-full rounded-xl py-2.5 text-sm font-semibold text-white shadow-sm ${
                    isServer ? 'bg-slate-900 hover:bg-slate-800' : 'bg-teal-700 hover:bg-teal-800'
                  }`}
                >
                  Masuk sebagai {effectiveMeta.label}
                </button>

                {!isCustomer && defaultCreds && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5 text-center text-[11px] text-slate-600">
                    <span>
                      Akun awal {effectiveMeta.label}:{' '}
                      <span className="font-mono font-semibold text-slate-800">
                        {defaultCreds.username}
                      </span>{' '}
                      /{' '}
                      <span className="font-mono font-semibold text-slate-800">
                        {defaultCreds.password}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginUsername(defaultCreds.username);
                        setLoginPassword(defaultCreds.password);
                        setShowLoginPassword(true);
                        setLoginError('');
                      }}
                      className="rounded border border-slate-300 bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800 hover:bg-white"
                    >
                      Isi &amp; Lihat
                    </button>
                  </div>
                )}
              </form>
            )}
          </div>
        </div>
        <PullToRefresh onRefresh={handleRefreshApp} />
        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      </div>
    );
  };

  if (!activeRole) {
    return renderRolePortal();
  }

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between">
      <div>
        {/* Brand / Outlet Logo (Owner Upload) & Outlet Name (Registered in Pusat Server) */}
        <div className="flex h-16 items-center justify-between gap-2 border-b border-white/35 px-4">
          <button
            type="button"
            onClick={() => {
              if (role === 'server') setServerTab('outlet');
              else if (role === 'owner') setOwnerTab('dashboard');
              else if (role === 'kasir') setKasirTab('pos');
              else if (role === 'kurir') setKurirTab('tugas');
              else setCustomerTab('riwayat');
              setMobileNavOpen(false);
            }}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <img
              src={currentOutletObj?.photoUrl || APP_LOGO_URL}
              alt={currentOutletObj?.name ? `Logo ${currentOutletObj.name}` : 'Logo Outlet'}
              referrerPolicy="no-referrer"
              className="h-9 w-9 shrink-0 rounded-lg border border-white/60 object-cover shadow-xs"
            />
            <div className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold tracking-tight text-slate-900">
                {currentOutletObj?.name || 'Nona Laundry'}
              </span>
              {currentOutletObj?.code && (
                <span className="block truncate font-mono text-[10px] font-semibold text-teal-800">
                  {currentOutletObj.code}
                </span>
              )}
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Tutup menu"
            className="rounded p-1 text-slate-700 hover:bg-white/40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Active Role Badge (Strict Role Isolation - no cross-role switcher) */}
        <div className="px-3 pt-5">
          <div className="flex items-center justify-between rounded-xl bg-slate-900/90 px-3 py-2.5 text-white shadow-sm">
            <span className="flex items-center gap-2.5 min-w-0">
              <ActiveRoleIcon className="h-4 w-4 shrink-0" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold leading-tight truncate">
                  {loggedInStaffName || activeRoleMeta.label}
                </span>
                <span className="block text-[11px] leading-tight text-slate-300 truncate">
                  {role === 'server'
                    ? 'Pengelola Utama Sistem'
                    : role === 'customer'
                    ? 'Di bawah Pusat Server'
                    : `Pusat Server · ${currentOutletName}`}
                </span>
              </span>
            </span>
            {role === 'owner' && discrepancyCount > 0 && (
              <span className="font-mono text-xs font-semibold tabular-nums text-amber-300">
                {discrepancyCount}
              </span>
            )}
          </div>
        </div>

        {/* Active Role Sub-Nav */}
        {subNavItems.length > 0 && (
          <div className="mt-5 border-t border-white/30 px-3 pt-5">
            <p className="px-2 pb-2 text-[11px] font-semibold tracking-wide text-slate-700">
              Menu {activeRoleLabel}
            </p>
            <div className="space-y-1">
              {subNavItems.map((sub) => {
                const isCurrent = activeSubTab === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setActiveSubTab(sub.id)}
                    className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold transition-colors whitespace-nowrap ${
                      isCurrent
                        ? 'bg-white/75 text-teal-900 shadow-xs'
                        : 'text-slate-800 hover:bg-white/45 hover:text-slate-900'
                    }`}
                  >
                    <LayoutDashboard className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    {sub.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Footer Utility: Reset Data Simulasi only for Pusat Server */}
      <div className="space-y-2 border-t border-white/30 p-4">
        {role === 'server' && (
          <button
            type="button"
            onClick={handleResetDemo}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/45 bg-white/50 px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-white/75 hover:text-slate-900 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Data Simulasi
          </button>
        )}
        <button
          type="button"
          onClick={handleRoleLogout}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-200/80 bg-white/65 px-3 py-2 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 whitespace-nowrap"
        >
          <LogOut className="h-3.5 w-3.5" />
          Keluar {activeRoleLabel}
        </button>
      </div>
    </div>
  );

  return (
    <div
      style={{ backgroundImage: `url(${APP_BACKGROUND_URL})` }}
      className="relative flex min-h-screen bg-[#260947] bg-cover bg-center bg-fixed text-slate-900"
    >
      {/* Slide-out Side Drawer (Mobile & Desktop) */}
      <div
        className={`fixed inset-0 z-50 transition-opacity duration-300 ${
          mobileNavOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
        aria-hidden={!mobileNavOpen}
      >
        <div
          className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
          onClick={() => setMobileNavOpen(false)}
        />
        <aside
          className={`fixed inset-y-0 left-0 z-10 w-[268px] max-w-[85vw] overflow-y-auto border-r border-white/45 bg-white/85 shadow-2xl backdrop-blur-xl transition-transform duration-300 ease-out ${
            mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {renderSidebarContent()}
        </aside>
      </div>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col bg-transparent">
        {/* Top Bar Contract: Menu drawer toggle + Logo + Breadcrumb on left + primary actions on right */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-white/35 bg-white/45 px-4 backdrop-blur-lg sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Buka menu navigasi"
              className="rounded-lg border border-white/50 bg-white/60 p-2 text-slate-800 hover:bg-white/85 transition-colors"
            >
              <Menu className="h-4 w-4" />
            </button>
            <img
              src={APP_LOGO_URL}
              alt="Logo Nona Laundry"
              referrerPolicy="no-referrer"
              className="h-9 w-9 shrink-0 rounded-lg object-cover shadow-xs"
            />
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden font-bold text-slate-900 whitespace-nowrap sm:inline">
                Nona Laundry
              </span>
              <span className="hidden text-slate-600 sm:inline">/</span>
              <span className="font-medium text-slate-800 whitespace-nowrap">
                {activeRoleLabel}
              </span>
              <span className="text-slate-600">/</span>
              <h1 className="truncate font-bold text-slate-900">{activeSubLabel}</h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {role === 'server' && (
              <button
                type="button"
                onClick={() => setServerTab('coin')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300/80 bg-amber-50/90 px-3 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-100 whitespace-nowrap shrink-0"
              >
                <Coins className="h-3.5 w-3.5 text-amber-700" />
                ∞ Unlimited
              </button>
            )}
            {role === 'owner' && (
              <button
                type="button"
                onClick={() => setOwnerTab('coin')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 ${
                  totalOutletCoins < 1
                    ? 'border-red-300 bg-red-50/95 text-red-800 hover:bg-red-100'
                    : 'border-amber-300/80 bg-amber-50/90 text-amber-950 hover:bg-amber-100'
                }`}
              >
                <Coins className="h-3.5 w-3.5" />
                {totalOutletCoins.toLocaleString('id-ID')} Coin
              </button>
            )}
            {(role === 'kasir' || role === 'kurir') && actingStaffCoinBalance !== null && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 ${
                  actingStaffCoinBalance < 1
                    ? 'border-red-300 bg-red-50/95 text-red-800'
                    : 'border-amber-300/80 bg-amber-50/90 text-amber-950'
                }`}
              >
                <Coins className="h-3.5 w-3.5" />
                Coin: {actingStaffCoinBalance.toLocaleString('id-ID')}
              </span>
            )}
            {role === 'customer' && state.loggedInCustomerId && (
              <button
                type="button"
                onClick={() => {
                  setCustomerTab('riwayat');
                  setQrModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
              >
                <QrCode className="h-3.5 w-3.5" />
                Scan QR Bayar
              </button>
            )}
            <button
              type="button"
              onClick={handleRefreshApp}
              disabled={isRefreshing}
              aria-label="Muat ulang aplikasi"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/50 bg-white/60 px-3.5 py-2 text-xs font-semibold text-slate-900 hover:bg-white/85 disabled:opacity-70 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-teal-700' : ''}`} />
              Refresh
            </button>
          </div>
        </header>

        {/* Workspace Viewport - Transparent over global background */}
        <main className="mx-auto w-full max-w-[1320px] flex-1 p-3 sm:p-5 lg:p-7">
          {(role === 'kasir' || role === 'kurir') &&
            actingStaffCoinBalance !== null &&
            actingStaffCoinBalance < 1 && (
              <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-red-300 bg-red-50/95 px-4 py-3 text-xs text-red-900 shadow-sm">
                <Coins className="h-4 w-4 shrink-0 text-red-700" />
                <div>
                  <p className="font-bold">Saldo Coin Karyawan Habis (0 Coin)</p>
                  <p className="mt-0.5">
                    Coin Karyawan (Kasir &amp; Kurir) outlet Anda sedang 0. Minta Owner mengirim Coin dari saldo Outlet.
                  </p>
                </div>
              </div>
            )}
          {(() => {
            const cfg = state.appUpdateConfig || DEFAULT_APP_UPDATE_CONFIG;
            const hasUpdate = cfg.latestVersion !== cfg.currentVersion;
            if (role !== 'server' && cfg.maintenanceMode) {
              return (
                <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50/95 px-4 py-3 text-xs text-amber-950 shadow-sm">
                  <p className="font-bold">Mode Pemeliharaan Pusat Server Aktif</p>
                  <p className="mt-0.5">{cfg.maintenanceMessage}</p>
                </div>
              );
            }
            if (role !== 'server' && hasUpdate && (cfg.forceUpdate || cfg.autoUpdateEnabled)) {
              return (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-300 bg-teal-50/95 px-4 py-2.5 text-xs text-teal-950 shadow-sm">
                  <span>
                    Pembaruan dari Pusat Server: <span className="font-mono font-bold">v{cfg.latestVersion}</span> — {cfg.releaseNotes}
                  </span>
                  <button
                    type="button"
                    onClick={handleApplyAppUpdate}
                    className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                  >
                    Perbarui Sekarang
                  </button>
                </div>
              );
            }
            return null;
          })()}

          {role === 'server' && (
            <ServerCenterView
              state={state}
              activeTab={serverTab}
              serverAdmin={serverAdmin}
              onSaveOutlet={handleSaveOutlet}
              onDeleteOutlet={handleDeleteOutlet}
              onAddMachine={handleAddMachine}
              onDeleteMachine={handleDeleteMachine}
              onAssignMachineOutlet={handleAssignMachineOutlet}
              onSaveStaffAccount={handleSaveStaffAccount}
              onToggleStaffStatus={handleToggleStaffStatus}
              onDeleteStaffAccount={handleDeleteStaffAccount}
              onToggleCustomerStatus={handleToggleCustomerStatus}
              onResetCustomerPassword={handleResetCustomerPassword}
              onSaveServerAdmin={handleSaveServerAdmin}
              onSetCoinPrice={handleSetCoinPrice}
              onDirectSendOutletCoin={handleDirectSendOutletCoin}
              onResolveCoinPurchaseRequest={handleResolveCoinPurchaseRequest}
              onPublishAppUpdate={handlePublishAppUpdate}
              onUpdateAppSettings={handleUpdateAppSettings}
              onApplyAppUpdate={handleApplyAppUpdate}
              cloudDevices={cloudDevices}
              onRefreshIoTNetwork={refreshIoTNetworkStatus}
              onUpdateMachineToruId={handleUpdateMachineToruId}
              onSaveToruConfig={handleUpdateToruConfig}
              onRemoteStart={handleRemoteStart}
              onRemoteStop={handleRemoteStop}
              onSimulateCoin={handleSimulateCoin}
              onCompleteIoTScreenPayment={handleCompleteIoTScreenPayment}
            />
          )}

          {role === 'owner' && (
            <OwnerView
              state={state}
              activeTab={ownerTab}
              onResolveAudit={handleResolveAudit}
              onSimulateManualStart={handleSimulateManualStart}
              onToggleMachineStatus={handleToggleMachineStatus}
              onUpdateMachineName={handleOwnerUpdateMachineName}
              onRemoteStart={handleRemoteStart}
              onRemoteStop={handleRemoteStop}
              onPressPhysicalStart={handlePressPhysicalStart}
              onSaveService={handleSaveService}
              onDeleteService={handleDeleteService}
              onSaveMemberProduct={handleSaveMemberProduct}
              onDeleteMemberProduct={handleDeleteMemberProduct}
              onAdvanceOrderStatus={handleAdvanceOrderStatus}
              onSaveOwnerQris={handleSaveOwnerQris}
              onSimulateCoin={handleSimulateCoin}
              onRequestBuyCoin={handleRequestBuyCoin}
              onTransferCoinToStaff={handleTransferCoinToStaff}
              onReturnCoinFromStaff={handleReturnCoinFromStaff}
              onUpdateOutletPhoto={handleUpdateOutletPhoto}
              currentOwnerId={(() => {
                const staffList =
                  state.staffAccounts && state.staffAccounts.length > 0
                    ? state.staffAccounts
                    : DEFAULT_STAFF_ACCOUNTS;
                const activeStaff =
                  loggedInStaffId && staffList.find((s) => s.id === loggedInStaffId);
                if (activeStaff && activeStaff.ownerId) return activeStaff.ownerId;
                const outletsList =
                  state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
                const activeOut =
                  (loggedInStaffOutletId &&
                    outletsList.find((o) => o.id === loggedInStaffOutletId)) ||
                  outletsList[0];
                return (
                  activeOut?.ownerId ||
                  (state.owners && state.owners[0]?.id) ||
                  DEFAULT_OWNERS[0].id
                );
              })()}
              onSaveOwnerProfile={handleSaveOwnerProfile}
              onAssignOutletOwner={handleAssignOutletOwner}
            />
          )}

          {role === 'kasir' && (
            <KasirView
              state={state}
              activeTab={kasirTab}
              pendingTriggerMachineIds={pendingTriggers.map((t) => t.machineId)}
              pendingTriggerOrderIds={pendingTriggers.map((t) => t.orderId)}
              onCreatePosOrder={handleCreatePosOrder}
              onCreateSelfServicePosOrder={handleCreateSelfServicePosOrder}
              onCreateRetailOrder={handleCreateRetailOrder}
              onProcessMemberTopup={handleProcessKasirMemberTopup}
              onAdvanceOrderStatus={handleAdvanceOrderStatus}
            />
          )}

          {role === 'kurir' && (
            <KurirView
              state={state}
              activeTab={kurirTab}
              onCompleteCourierQris={handleCompleteCourierQris}
              onMarkDelivered={handleMarkDelivered}
            />
          )}

          {role === 'customer' && (
            <CustomerView
              state={state}
              activeTab={customerTab}
              qrModalOpen={qrModalOpen}
              onSetQrModalOpen={setQrModalOpen}
              onLogin={handleCustomerLogin}
              onLogout={handleCustomerLogout}
              onRegisterMember={handleRegisterMember}
              onUpdateProfile={handleUpdateCustomerProfile}
              onRedeemReward={handleRedeemReward}
              onStartSelfService={handleStartSelfService}
            />
          )}
        </main>
      </div>

      <PullToRefresh onRefresh={handleRefreshApp} disabled={mobileNavOpen} />
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
