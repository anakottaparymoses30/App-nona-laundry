export type Role = 'server' | 'owner' | 'kasir' | 'kurir' | 'customer';

export type StaffRole = 'owner' | 'kasir' | 'kurir';

export interface OwnerProfile {
  id: string;
  code: string;
  name: string;
  brandName: string;
  phone?: string;
  email?: string;
  note?: string;
  shareMemberAcrossOutlets: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface StaffAccount {
  id: string;
  role: StaffRole;
  name: string;
  username: string;
  password: string;
  outletId?: string;
  ownerId?: string;
  coinBalance?: number;
  status: 'aktif' | 'nonaktif';
  createdAt: string;
}

export interface ServerAdminAccount {
  username: string;
  password: string;
}

export type MachineType = 'washer' | 'dryer';
export type MachineStatus = 'tersedia' | 'siap_start' | 'berjalan' | 'selesai' | 'perawatan';
export type RelayState = 'OFF' | 'ARMED' | 'ON';
export type ActivationMode = 'auto_run' | 'manual_start';

export interface MachineProgram {
  id: string;
  machineType: MachineType;
  name: string;
  durationMinutes: number;
  regularPrice: number;
  memberPrice: number;
  description: string;
}

export interface Machine {
  id: string;
  name: string;
  type: MachineType;
  outletId?: string;
  capacityKg: number;
  qrCode: string;
  status: MachineStatus;
  relayState: RelayState;
  activationMode: ActivationMode;
  selectedProgramName?: string;
  armedSecondsLeft?: number;
  remainingSeconds: number;
  durationSeconds: number;
  regularPrice: number;
  memberPrice: number;
  currentOrderId?: string;
  currentCustomerName?: string;
  cyclesToday: number;
  lastTriggerSource?: TriggerSource;
  kwhPerCycle: number;
  thermostatTempC?: number;
  nonaDeviceId?: string;
  toruDeviceId?: string;
  macAddress?: string;
  nonaChannelIp?: string;
  toruChannelIp?: string;
  nonaMachineNumber?: string;
  toruMachineNumber?: string;
  nonaActive?: boolean;
  toruActive?: boolean;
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
  coinPulsesToday?: number;
  iotOnline?: boolean;
  iotRssi?: number;
  iotLastAckAt?: string;
  iotLastRoute?: 'lan' | 'cloud';
}

export type IotConnectionMode = 'auto' | 'lan_direct' | 'cloud_relay';
export type NonaIoTDriverMode =
  | 'cloud_relay'
  | 'static_port_forward'
  | 'nona_webhook'
  | 'toru_webhook';
export type ToruDriverMode = NonaIoTDriverMode;
export type NonaIoTAuthType = 'bearer' | 'x_api_key' | 'basic' | 'none';
export type ToruAuthType = NonaIoTAuthType;

export interface NonaIoTConfig {
  enabled: boolean;
  nonaDriver?: NonaIoTDriverMode;
  toruDriver?: NonaIoTDriverMode;
  nonaAuthType?: NonaIoTAuthType;
  toruAuthType?: ToruAuthType;
  apiKey?: string;
  apiSecret?: string;
  outletId?: string;
  webhookUrl?: string;
  connectionMode?: IotConnectionMode;
  wifiSsid?: string;
  cloudServerUrl?: string;
  routerGatewayUrl?: string;
  tunnelUrl?: string;
  staticPublicIp?: string;
  staticForwardPort?: string;
  staticProtocol?: 'http' | 'https';
  cloudToken?: string;
  status: 'connected' | 'standby';
  lastSyncedAt?: string;
}

export type ToruConfig = NonaIoTConfig;

export type TriggerSource =
  | 'POS Kasir'
  | 'Self-Service QR'
  | 'Remote Owner'
  | 'Remote Owner (Toru IoT)'
  | 'Simulasi Koin IoT'
  | 'Manual Tanpa Nota'
  | 'Kurir';

export type PaymentMethod = 'Dompet Saldo' | 'Kuota Kiloan' | 'QRIS' | 'Tunai' | 'Voucher';

export type ServiceCategory =
  | 'self_service'
  | 'drop_off_self_service'
  | 'drop_off_kiloan'
  | 'drop_off_satuan';

export type ServiceUnit = 'kg' | 'siklus' | 'pcs';

export type MembershipCategory = 'reguler' | 'saldo' | 'kiloan';

export type ServiceId =
  | 'cuci_kering_lipat'
  | 'cuci_setrika'
  | 'express_3jam'
  | 'self_wash'
  | 'self_dry'
  | 'drop_self_wash'
  | 'drop_self_dry'
  | 'satuan_bedcover'
  | 'retail';

export interface RetailProduct {
  id: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  unitLabel: string;
}

export type OrderStatus =
  | 'Menunggu Dijemput'
  | 'Terjemput'
  | 'Menunggu Diproses'
  | 'Dicuci'
  | 'Dikeringkan'
  | 'Disetrika'
  | 'Menunggu Diambil / Diantar'
  | 'Selesai';

export interface StatusHistoryEntry {
  status: OrderStatus;
  timestamp: string;
}

export type MemberProductType = 'member_saldo' | 'member_kiloan';

export interface MemberProduct {
  id: string;
  name: string;
  memberType: MemberProductType;
  price: number;
  balanceAmount?: number;
  bonusBalance?: number;
  quotaKg?: number;
  description?: string;
}

export interface ServiceOption {
  id: ServiceId | string;
  name: string;
  category: ServiceCategory;
  unit: ServiceUnit;
  regularRate: number;
  memberRate: number;
  durationMinutes: number;
  processingDurationValue?: number;
  processingDurationUnit?: 'jam' | 'hari';
  defaultMachineType: MachineType;
  allowedMachineIds: string[];
  showOnIoTScreen?: boolean;
  pointsPerUnit: number;
  workflowStages: OrderStatus[];
}

export interface Voucher {
  id: string;
  code: string;
  title: string;
  type: 'gratis_cuci' | 'gratis_kering' | 'diskon_nominal';
  discountAmount: number;
  used: boolean;
  usedAt?: string;
  createdAt: string;
}

export interface RewardItem {
  id: string;
  title: string;
  description: string;
  type: 'gratis_cuci' | 'gratis_kering' | 'diskon_nominal';
  pointsCost: number;
  discountAmount: number;
}

export interface Customer {
  id: string;
  memberCode: string;
  username?: string;
  name: string;
  phone: string;
  address?: string;
  email?: string;
  password?: string;
  membershipCategory: MembershipCategory;
  balance: number;
  kiloanQuotaKg: number;
  points: number;
  tier: 'Reguler' | 'Silver' | 'Gold';
  vouchers: Voucher[];
  totalOrders: number;
  status?: 'aktif' | 'nonaktif';
  ownerId?: string;
  registeredOutletId?: string;
}

export type KasirCustomerInput =
  | { existingCustomerId: string }
  | { name: string; phone: string };

export type OrderChannel = 'POS Kasir' | 'Kurir' | 'Self-Service QR';

export interface Order {
  id: string;
  invoiceNo: string;
  customerId: string;
  customerName: string;
  channel: OrderChannel;
  serviceId: ServiceId | string;
  serviceName: string;
  weightKg: number;
  quotaUsedKg?: number;
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod: PaymentMethod;
  paid: boolean;
  pointsEarned: number;
  machineId?: string;
  voucherCode?: string;
  status: OrderStatus;
  workflowStages: OrderStatus[];
  statusHistory?: StatusHistoryEntry[];
  createdAt: string;
  estimatedFinishAt?: string;
  note?: string;
  itemsSummary?: string;
}

export type AuditStatus = 'cocok' | 'selisih' | 'menunggu' | 'dikonfirmasi';

export interface IoTLog {
  id: string;
  machineId: string;
  machineName: string;
  machineType: MachineType;
  source: TriggerSource;
  orderId?: string;
  invoiceNo?: string;
  expectedAmount: number;
  recordedAmount: number;
  durationMinutes: number;
  triggeredAt: string;
  auditStatus: AuditStatus;
  auditNote?: string;
}

export interface WalletTransaction {
  id: string;
  customerId: string;
  customerName: string;
  type: 'topup' | 'topup_kiloan' | 'pembayaran' | 'bonus_topup' | 'tukar_poin';
  amount: number;
  balanceAfter?: number;
  quotaDeltaKg?: number;
  quotaAfterKg?: number;
  pointsDelta: number;
  pointsAfter?: number;
  description: string;
  createdAt: string;
}

export interface CourierJob {
  id: string;
  orderId: string;
  invoiceNo: string;
  customerId: string;
  customerName: string;
  phone: string;
  address: string;
  distanceKm: number;
  estimatedWeightKg: number;
  actualWeightKg?: number;
  serviceId: ServiceId | string;
  stage: 'Jemput' | 'Timbang & Bayar' | 'Siap Antar' | 'Selesai';
  scheduledTime: string;
  paidQris: boolean;
  totalAmount?: number;
  notes?: string;
}

export interface OwnerQrisConfig {
  merchantName: string;
  qrisPayload: string;
  qrisImageUrl?: string;
  updatedAt?: string;
}

export interface IoTPaymentEvent {
  sessionId: string;
  machineId: string;
  productName: string;
  amount: number;
  paymentMethod: PaymentMethod;
  customerName: string;
  completedAt: string;
}

export interface Outlet {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  wifiSsid?: string;
  photoUrl?: string;
  ownerId?: string;
  coinBalance?: number;
  employeeCoinBalance?: number;
  status: 'aktif' | 'nonaktif';
  createdAt: string;
}

export interface CoinPurchaseRequest {
  id: string;
  outletId: string;
  outletName: string;
  requestedBy: string;
  coinAmount: number;
  pricePerCoinRp: number;
  totalPriceRp: number;
  paymentNote?: string;
  status: 'menunggu' | 'disetujui' | 'ditolak';
  createdAt: string;
  resolvedAt?: string;
}

export type CoinTransactionType =
  | 'server_topup_outlet'
  | 'outlet_to_staff'
  | 'staff_to_outlet'
  | 'tx_kasir'
  | 'tx_kurir'
  | 'tx_iot_mesin';

export interface CoinTransaction {
  id: string;
  type: CoinTransactionType;
  outletId: string;
  outletName: string;
  staffId?: string;
  staffName?: string;
  machineId?: string;
  invoiceNo?: string;
  deltaCoin: number;
  description: string;
  createdAt: string;
}

export type AppUpdateChannel = 'stable' | 'beta';

export interface AppReleaseEntry {
  id: string;
  version: string;
  channel: AppUpdateChannel;
  forceUpdate: boolean;
  notes: string;
  publishedAt: string;
}

export interface AppUpdateConfig {
  currentVersion: string;
  latestVersion: string;
  channel: AppUpdateChannel;
  forceUpdate: boolean;
  autoUpdateEnabled: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  releaseNotes: string;
  lastPublishedAt?: string;
  history: AppReleaseEntry[];
}

export interface AppState {
  machines: Machine[];
  owners?: OwnerProfile[];
  outlets?: Outlet[];
  appUpdateConfig?: AppUpdateConfig;
  staffAccounts?: StaffAccount[];
  coinPricePerUnitRp?: number;
  coinPurchaseRequests?: CoinPurchaseRequest[];
  coinTransactions?: CoinTransaction[];
  customers: Customer[];
  activeCustomerId: string;
  loggedInCustomerId: string | null;
  services: ServiceOption[];
  memberProducts: MemberProduct[];
  orders: Order[];
  iotLogs: IoTLog[];
  walletTransactions: WalletTransaction[];
  courierJobs: CourierJob[];
  ownerQrisConfig?: OwnerQrisConfig;
  nonaConfig?: NonaIoTConfig;
  toruConfig?: ToruConfig;
  lastIoTPaymentEvent?: IoTPaymentEvent;
}
