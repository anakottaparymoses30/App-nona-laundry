import { useEffect, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowLeft,
  ArrowUpCircle,
  Camera,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Phone,
  QrCode,
  Save,
  Ticket,
  User,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import {
  APP_LOGO_URL,
  DEFAULT_OUTLETS,
  OWNER_STATIC_REGISTER_QR,
  REWARD_CATALOG,
} from '../data/seedData';
import type {
  ActivationMode,
  AppState,
  Customer,
  PaymentMethod,
  WalletTransaction,
} from '../types/laundry';
import {
  formatDateTime,
  formatRupiah,
  getMembershipLabel,
} from '../utils/format';
import { CameraBarcodeScanner } from './CameraBarcodeScanner';
import { PaymentSuccessAnimation } from './PaymentSuccessAnimation';
import { QrMatrix } from './QrMatrix';
import { TransactionDetailModal } from './TransactionDetailModal';

export type CustomerTab = 'riwayat' | 'profil';

interface CustomerViewProps {
  state: AppState;
  activeTab: CustomerTab;
  qrModalOpen: boolean;
  onSetQrModalOpen: (open: boolean) => void;
  onLogin: (username: string, password: string) => { ok: boolean; error?: string };
  onLogout: () => void;
  onRegisterMember: (payload: {
    name: string;
    username?: string;
    phone: string;
    email?: string;
    address?: string;
    password?: string;
  }) => { ok: boolean; error?: string; customer?: Customer };
  onUpdateProfile: (
    customerId: string,
    updates: { phone: string; password?: string }
  ) => { ok: boolean; error?: string };
  onRedeemReward: (customerId: string, rewardId: string) => void;
  onStartSelfService: (payload: {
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
  }) => void;
}

export function CustomerView({
  state,
  activeTab,
  qrModalOpen,
  onSetQrModalOpen,
  onLogin,
  onLogout,
  onRegisterMember,
  onUpdateProfile,
  onRedeemReward,
  onStartSelfService,
}: CustomerViewProps) {
  const customer = state.loggedInCustomerId
    ? state.customers.find((c) => c.id === state.loggedInCustomerId) || null
    : null;

  // Auth states (when logged out)
  const [authView, setAuthView] = useState<'login' | 'register'>('login');
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Registration form states
  const [regName, setRegName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regError, setRegError] = useState('');

  // Profile edit settings states
  const [editPhone, setEditPhone] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editConfirmPassword, setEditConfirmPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [showEditConfirmPassword, setShowEditConfirmPassword] = useState(false);
  const [profileNotice, setProfileNotice] = useState('');
  const [profileError, setProfileError] = useState('');

  // QR & detail modals
  const [historyFilter, setHistoryFilter] = useState<'semua' | 'saldo' | 'poin'>('semua');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [memberQrModalOpen, setMemberQrModalOpen] = useState(false);
  const [scanFeedback, setScanFeedback] = useState('');
  const [scanSuccessSummary, setScanSuccessSummary] = useState<{
    productName: string;
    amount: number;
    balanceAfter: number;
  } | null>(null);

  useEffect(() => {
    if (customer) {
      setEditPhone(customer.phone);
      setEditPassword('');
      setEditConfirmPassword('');
      setProfileError('');
    }
  }, [customer?.id, customer?.phone]);

  useEffect(() => {
    if (!qrModalOpen) {
      setScanFeedback('');
    }
  }, [qrModalOpen]);

  const handleSubmitLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    const result = onLogin(loginUsername, loginPassword);
    if (!result.ok) {
      setLoginError(result.error || 'Username atau password salah.');
      return;
    }
    setLoginPassword('');
  };

  const handleSubmitRegister = (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    const result = onRegisterMember({
      name: regName,
      username: regUsername || regName.toLowerCase().replace(/[^a-z0-9]+/g, ''),
      phone: regPhone,
      email: regEmail,
      address: regAddress,
      password: regPassword,
    });
    if (!result.ok) {
      setRegError(result.error || 'Gagal membuat akun. Periksa kembali data Anda.');
      return;
    }
    setRegName('');
    setRegUsername('');
    setRegPhone('');
    setRegEmail('');
    setRegAddress('');
    setRegPassword('');
    setAuthView('login');
  };

  // --- PRE-LOGIN SCREEN: Username + Password + Login + Buat Akun ---
  if (!customer) {
    return (
      <div className="mx-auto flex min-h-[72vh] max-w-md flex-col items-center justify-center py-4">
        <div className="mb-5 flex flex-col items-center text-center">
          <img
            src={APP_LOGO_URL}
            alt="Logo Nona Laundry"
            referrerPolicy="no-referrer"
            className="h-24 w-auto object-contain drop-shadow-md"
          />
        </div>

        <section className="w-full rounded-2xl border border-white/40 bg-white/45 p-6 shadow-2xl backdrop-blur-xl">
          {authView === 'login' ? (
            <form onSubmit={handleSubmitLogin} className="space-y-4">
              <div className="text-center">
                <h2 className="text-lg font-bold tracking-tight text-slate-900">
                  Masuk Akun Pelanggan
                </h2>
                <p className="mt-0.5 text-xs text-slate-700">
                  Masukkan username dan password untuk melihat sisa saldo, riwayat transaksi, dan profil Anda.
                </p>
              </div>

              {loginError && (
                <div className="rounded-lg border border-red-300 bg-red-50/85 px-3 py-2 text-xs font-medium text-red-700">
                  {loginError}
                </div>
              )}

              <div>
                <label
                  htmlFor="cust-login-username"
                  className="mb-1.5 block text-xs font-semibold text-slate-800"
                >
                  Username
                </label>
                <input
                  id="cust-login-username"
                  type="text"
                  required
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  placeholder="Masukkan username atau nama"
                  autoComplete="username"
                  className="w-full rounded-lg border border-white/50 bg-white/65 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 focus:border-fuchsia-700 focus:ring-1 focus:ring-fuchsia-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cust-login-password"
                  className="mb-1.5 block text-xs font-semibold text-slate-800"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="cust-login-password"
                    type={showLoginPassword ? 'text' : 'password'}
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Masukkan password"
                    autoComplete="current-password"
                    className="w-full rounded-lg border border-white/50 bg-white/65 py-2.5 pl-3 pr-10 text-sm text-slate-900 placeholder:text-slate-500 focus:border-fuchsia-700 focus:ring-1 focus:ring-fuchsia-700 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((prev) => !prev)}
                    aria-label={showLoginPassword ? 'Sembunyikan password' : 'Lihat password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-white/60 hover:text-slate-800"
                  >
                    {showLoginPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900/90 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-900"
              >
                <LogIn className="h-4 w-4" />
                Login
              </button>

              <div className="border-t border-white/35 pt-4 text-center">
                <p className="mb-2 text-xs text-slate-700">Belum punya akun member?</p>
                <button
                  type="button"
                  onClick={() => {
                    setLoginError('');
                    setRegError('');
                    setAuthView('register');
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-fuchsia-700/60 bg-fuchsia-50/75 px-4 py-2.5 text-xs font-semibold text-fuchsia-950 transition-colors hover:bg-fuchsia-100/90"
                >
                  <UserPlus className="h-4 w-4" />
                  Buat Akun
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSubmitRegister} className="space-y-3.5">
              <div className="flex items-center justify-between border-b border-white/35 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Buat Akun Pelanggan</h2>
                  <p className="text-xs text-slate-700">
                    Isi data pelanggan lengkap untuk membuat akun &amp; QR Member unik.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAuthView('login')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-800 hover:text-slate-900"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Login
                </button>
              </div>

              {regError && (
                <div className="rounded-lg border border-red-300 bg-red-50/85 px-3 py-2 text-xs font-medium text-red-700">
                  {regError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cust-reg-name"
                    className="mb-1 block text-xs font-semibold text-slate-800"
                  >
                    Nama Lengkap
                  </label>
                  <input
                    id="cust-reg-name"
                    type="text"
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Contoh: Nadia Kusuma"
                    className="w-full rounded-lg border border-white/50 bg-white/65 px-3 py-2 text-xs text-slate-900 focus:border-fuchsia-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="cust-reg-username"
                    className="mb-1 block text-xs font-semibold text-slate-800"
                  >
                    Username
                  </label>
                  <input
                    id="cust-reg-username"
                    type="text"
                    required
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                    placeholder="Contoh: nadia"
                    className="w-full rounded-lg border border-white/50 bg-white/65 px-3 py-2 text-xs text-slate-900 focus:border-fuchsia-700 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cust-reg-phone"
                    className="mb-1 block text-xs font-semibold text-slate-800"
                  >
                    Nomor Telepon
                  </label>
                  <input
                    id="cust-reg-phone"
                    type="tel"
                    required
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="08xxxxxxxxxx"
                    className="w-full rounded-lg border border-white/50 bg-white/65 px-3 py-2 font-mono text-xs text-slate-900 focus:border-fuchsia-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="cust-reg-email"
                    className="mb-1 block text-xs font-semibold text-slate-800"
                  >
                    Email
                  </label>
                  <input
                    id="cust-reg-email"
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="email@contoh.com"
                    className="w-full rounded-lg border border-white/50 bg-white/65 px-3 py-2 text-xs text-slate-900 focus:border-fuchsia-700 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="cust-reg-address"
                  className="mb-1 block text-xs font-semibold text-slate-800"
                >
                  Alamat
                </label>
                <textarea
                  id="cust-reg-address"
                  rows={2}
                  required
                  value={regAddress}
                  onChange={(e) => setRegAddress(e.target.value)}
                  placeholder="Alamat lengkap pelanggan"
                  className="w-full rounded-lg border border-white/50 bg-white/65 px-3 py-2 text-xs text-slate-900 focus:border-fuchsia-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cust-reg-password"
                  className="mb-1 block text-xs font-semibold text-slate-800"
                >
                  Password
                </label>
                <div className="relative">
                  <input
                    id="cust-reg-password"
                    type={showRegPassword ? 'text' : 'password'}
                    required
                    minLength={4}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Minimal 4 karakter"
                    className="w-full rounded-lg border border-white/50 bg-white/65 py-2 pl-3 pr-10 text-xs text-slate-900 focus:border-fuchsia-700 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword((prev) => !prev)}
                    aria-label={showRegPassword ? 'Sembunyikan password' : 'Lihat password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-white/60 hover:text-slate-800"
                  >
                    {showRegPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900/90 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-900"
              >
                <UserPlus className="h-4 w-4" />
                Simpan &amp; Buat Akun
              </button>
            </form>
          )}
        </section>
      </div>
    );
  }

  // --- LOGGED IN CUSTOMER STATE ---
  const activeVouchers = customer.vouchers.filter((v) => !v.used);
  const customerTx = state.walletTransactions.filter((t) => t.customerId === customer.id);
  const customerOrders = state.orders.filter((o) => o.customerId === customer.id);

  // Resolve remaining points after every point mutation (fallback for legacy localStorage rows)
  const resolvedPointsAfterMap = new Map<string, number>();
  let runningPoints = customer.points;
  for (const tx of customerTx) {
    if (tx.pointsDelta !== 0) {
      const ptsAfter =
        typeof tx.pointsAfter === 'number' ? tx.pointsAfter : runningPoints;
      resolvedPointsAfterMap.set(tx.id, ptsAfter);
      runningPoints = Math.max(0, ptsAfter - tx.pointsDelta);
    }
  }

  const pointTransactions = customerTx.filter((t) => t.pointsDelta !== 0);
  const totalPointsAdded = pointTransactions
    .filter((t) => t.pointsDelta > 0)
    .reduce((sum, t) => sum + t.pointsDelta, 0);
  const totalPointsDeducted = pointTransactions
    .filter((t) => t.pointsDelta < 0)
    .reduce((sum, t) => sum + Math.abs(t.pointsDelta), 0);
  const filteredTx =
    historyFilter === 'poin'
      ? pointTransactions
      : historyFilter === 'saldo'
      ? customerTx.filter(
          (t) => t.amount !== 0 || (t.quotaDeltaKg !== undefined && t.quotaDeltaKg !== 0)
        )
      : customerTx;

  const handleCameraDetected = (rawText: string) => {
    const trimmed = rawText.trim();
    const upper = trimmed.toUpperCase();

    if (upper === OWNER_STATIC_REGISTER_QR || upper.startsWith('KILOSYNC:REGISTER')) {
      setScanFeedback('');
      onSetQrModalOpen(false);
      setMemberQrModalOpen(true);
      return;
    }

    // Dynamic MEMBER QR from IoT Hardware Screen: KILOSYNC:IOT-PAY:{sessionId}:{machineId}:{productId}:{memberRate}
    if (upper.startsWith('KILOSYNC:IOT-PAY:')) {
      const parts = trimmed.split(':');
      const sessionId = parts[2] || '';
      const machineId = parts[3] || '';
      const productId = parts[4] || '';
      const machine = state.machines.find(
        (m) => m.id.toUpperCase() === machineId.toUpperCase()
      );
      const product = state.services.find(
        (s) => s.id.toUpperCase() === productId.toUpperCase()
      );

      if (!machine || !product) {
        setScanFeedback('QR pembayaran tidak valid atau produk tidak ditemukan.');
        return;
      }
      if (machine.status !== 'tersedia') {
        setScanFeedback('Layanan sedang sibuk atau sudah aktif.');
        return;
      }
      if (customer.balance < product.memberRate) {
        setScanFeedback(
          `Saldo Anda (${formatRupiah(customer.balance)}) tidak mencukupi untuk tarif ${formatRupiah(product.memberRate)}.`
        );
        return;
      }

      const nextBalance = Math.max(0, customer.balance - product.memberRate);
      onStartSelfService({
        customerId: customer.id,
        machineId: machine.id,
        serviceId: product.id,
        programName: product.name,
        durationMinutes: product.durationMinutes,
        regularPrice: product.regularRate,
        memberPrice: product.memberRate,
        activationMode: 'auto_run',
        paymentMethod: 'Dompet Saldo',
        iotSessionId: sessionId,
      });
      setScanFeedback('');
      onSetQrModalOpen(false);
      setScanSuccessSummary({
        productName: product.name,
        amount: product.memberRate,
        balanceAfter: nextBalance,
      });
      return;
    }

    setScanFeedback(
      'QR tidak dikenali. Arahkan kamera ke QR Pembayaran Member atau QRIS Tetap kasir.'
    );
  };

  const handleSaveProfileSettings = (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError('');
    setProfileNotice('');

    const cleanPhone = editPhone.trim();
    if (cleanPhone.length < 8) {
      setProfileError('Nomor telepon minimal 8 digit.');
      return;
    }
    if (editPassword && editPassword.length < 4) {
      setProfileError('Password baru minimal 4 karakter.');
      return;
    }
    if (editPassword && editPassword !== editConfirmPassword) {
      setProfileError('Konfirmasi password tidak sama.');
      return;
    }

    const res = onUpdateProfile(customer.id, {
      phone: cleanPhone,
      password: editPassword || undefined,
    });
    if (!res.ok) {
      setProfileError(res.error || 'Gagal menyimpan pengaturan.');
      return;
    }
    setEditPassword('');
    setEditConfirmPassword('');
    setProfileNotice('Nomor telepon dan pengaturan akun berhasil diperbarui.');
  };

  const renderWalletTransactionRows = (items: WalletTransaction[]) => (
    <ul className="mt-2 divide-y divide-slate-100">
      {items.map((tx) => {
        const matchInv = tx.description.match(/KS-\d{4}-\d{3}/);
        const linkedOrder = matchInv
          ? state.orders.find((o) => o.invoiceNo === matchInv[0])
          : undefined;
        const isTopUpSaldo = tx.type === 'topup' || tx.type === 'bonus_topup' || tx.amount > 0;
        const isDeductSaldo = tx.amount < 0;
        const isTopUpKiloan = tx.quotaDeltaKg !== undefined && tx.quotaDeltaKg > 0;
        const isDeductKiloan = tx.quotaDeltaKg !== undefined && tx.quotaDeltaKg < 0;
        const isPointAdd = tx.pointsDelta > 0;
        const isPointDeduct = tx.pointsDelta < 0 || tx.type === 'tukar_poin';
        const resolvedPtsAfter = resolvedPointsAfterMap.get(tx.id);

        const badgeLabel = isTopUpSaldo
          ? 'Top-Up Saldo (+)'
          : isDeductSaldo
          ? 'Pembayaran Saldo (-)'
          : isTopUpKiloan
          ? 'Top-Up Kiloan (+)'
          : isDeductKiloan
          ? 'Potong Kiloan (-)'
          : isPointDeduct
          ? 'Pengurangan Poin (-)'
          : isPointAdd
          ? 'Tambah Poin (+)'
          : 'Transaksi';

        return (
          <li key={tx.id}>
            <button
              type="button"
              disabled={!linkedOrder}
              onClick={() => linkedOrder && setSelectedOrderId(linkedOrder.id)}
              className={`flex w-full items-start justify-between gap-3 py-3.5 text-left text-xs ${
                linkedOrder
                  ? 'cursor-pointer rounded px-1 -mx-1 transition-colors hover:bg-teal-50/40'
                  : 'cursor-default'
              }`}
            >
              <div className="min-w-0 space-y-0.5">
                <p
                  className={`text-[11px] font-semibold ${
                    isTopUpSaldo || isTopUpKiloan || (isPointAdd && !isDeductSaldo && !isDeductKiloan)
                      ? 'text-emerald-700'
                      : isDeductSaldo || isDeductKiloan || isPointDeduct
                      ? 'text-red-700'
                      : 'text-slate-600'
                  }`}
                >
                  {badgeLabel}
                </p>
                <p
                  className={`font-medium ${
                    linkedOrder ? 'text-teal-900' : 'text-slate-900'
                  }`}
                >
                  {tx.description}
                </p>
                <p className="text-[11px] text-slate-500">{formatDateTime(tx.createdAt)}</p>
              </div>
              <div className="shrink-0 text-right font-mono tabular-nums space-y-0.5">
                {tx.amount !== 0 && (
                  <>
                    <p
                      className={
                        tx.amount > 0
                          ? 'text-sm font-bold text-emerald-700'
                          : 'text-sm font-bold text-red-600'
                      }
                    >
                      {tx.amount > 0
                        ? `+${formatRupiah(tx.amount)}`
                        : `-${formatRupiah(Math.abs(tx.amount))}`}
                    </p>
                    {typeof tx.balanceAfter === 'number' && (
                      <p className="text-[11px] font-medium text-slate-600">
                        Sisa Saldo: {formatRupiah(tx.balanceAfter)}
                      </p>
                    )}
                  </>
                )}
                {tx.quotaDeltaKg !== undefined && tx.quotaDeltaKg !== 0 && (
                  <>
                    <p
                      className={
                        tx.quotaDeltaKg > 0
                          ? 'text-sm font-bold text-emerald-700'
                          : 'text-sm font-bold text-red-600'
                      }
                    >
                      {tx.quotaDeltaKg > 0
                        ? `+${tx.quotaDeltaKg.toFixed(1)}`
                        : tx.quotaDeltaKg.toFixed(1)}{' '}
                      kg
                    </p>
                    {typeof tx.quotaAfterKg === 'number' && (
                      <p className="text-[11px] font-medium text-slate-600">
                        Sisa Kuota: {tx.quotaAfterKg.toFixed(1)} kg
                      </p>
                    )}
                  </>
                )}
                {tx.pointsDelta !== 0 && (
                  <>
                    <p
                      className={
                        tx.pointsDelta > 0
                          ? 'text-sm font-bold text-emerald-700'
                          : 'text-sm font-bold text-red-600'
                      }
                    >
                      {tx.pointsDelta > 0
                        ? `+${tx.pointsDelta.toLocaleString('id-ID')}`
                        : `-${Math.abs(tx.pointsDelta).toLocaleString('id-ID')}`}{' '}
                      poin
                    </p>
                    {typeof resolvedPtsAfter === 'number' && (
                      <p className="text-[11px] font-medium text-slate-600">
                        Sisa Poin: {resolvedPtsAfter.toLocaleString('id-ID')} poin
                      </p>
                    )}
                  </>
                )}
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );

  const primaryOutlet =
    (state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS)[0];

  return (
    <div className="space-y-6">
      {/* Customer Saldo & Account Summary Strip (No Machine Selector/Grid) */}
      <section className="flex flex-col gap-4 rounded-xl border border-white/40 bg-white/50 p-5 shadow-lg backdrop-blur-md lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="flex items-center gap-3">
            {primaryOutlet?.photoUrl && (
              <img
                src={primaryOutlet.photoUrl}
                alt={`Foto ${primaryOutlet.name}`}
                className="h-12 w-16 shrink-0 rounded-lg border border-white/60 object-cover shadow-xs"
              />
            )}
            <div>
              <p className="text-xs text-slate-500">
                {customer.name}{' '}
                <span className="font-mono font-medium text-slate-600">
                  (@{customer.username || 'member'})
                </span>{' '}
                ·{' '}
                <span className="font-mono font-semibold text-teal-700">{customer.memberCode}</span>
              </p>
              <p className="mt-0.5 text-sm font-semibold text-slate-900">
                {getMembershipLabel(customer.membershipCategory)}
                {primaryOutlet ? (
                  <span className="ml-2 text-xs font-normal text-slate-600">
                    · {primaryOutlet.name}
                  </span>
                ) : null}
              </p>
            </div>
          </div>

          <div className="hidden h-8 w-px bg-slate-200 sm:block" />

          <div>
            <p className="text-xs text-slate-500">Sisa Saldo</p>
            <p className="font-mono text-lg font-bold text-slate-900 tabular-nums">
              {formatRupiah(customer.balance)}
            </p>
          </div>

          <div className="hidden h-8 w-px bg-slate-200 sm:block" />

          <div>
            <p className="text-xs text-slate-500">Sisa Kuota Kiloan</p>
            <p className="font-mono text-lg font-bold text-teal-800 tabular-nums">
              {(customer.kiloanQuotaKg || 0).toFixed(1)} kg
            </p>
          </div>

          <div className="hidden h-8 w-px bg-slate-200 sm:block" />

          <div>
            <p className="text-xs text-slate-500">Poin Loyalitas</p>
            <p className="font-mono text-lg font-bold text-teal-700 tabular-nums">
              {customer.points.toLocaleString('id-ID')} poin
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMemberQrModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 whitespace-nowrap shrink-0"
          >
            <QrCode className="h-3.5 w-3.5" />
            QR Member
          </button>
          <button
            type="button"
            onClick={() => onSetQrModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Camera className="h-3.5 w-3.5" />
            Scan QR Bayar
          </button>
        </div>
      </section>

      <div className="rounded-xl border border-teal-200/70 bg-white/55 px-4 py-2.5 text-xs text-slate-700 shadow-xs backdrop-blur-md">
        Pengisian saldo member &amp; kuota kiloan hanya dapat dilakukan di <strong className="text-slate-900">Kasir</strong> melalui pilihan paket produk member dari outlet. Tunjukkan <strong className="text-teal-800">QR Member</strong> Anda saat melakukan pembelian di Kasir.
      </div>

      {/* TAB 1: RIWAYAT TRANSAKSI, SISA SALDO & POIN */}
      {activeTab === 'riwayat' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="rounded-xl border border-white/40 bg-white/50 p-6 shadow-lg backdrop-blur-md lg:col-span-7">
            <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Riwayat Transaksi, Saldo &amp; Poin
                </h2>
                <p className="mt-0.5 text-xs text-slate-700">
                  Menampilkan mutasi masuk (+), keluar (-), serta sisa saldo, kuota &amp; poin terbaru.
                </p>
              </div>
              <Wallet className="hidden h-4 w-4 text-slate-600 sm:block" />
            </div>

            <div className="mt-4 grid grid-cols-3 gap-1 rounded-lg bg-white/40 p-1">
              <button
                type="button"
                onClick={() => setHistoryFilter('semua')}
                className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ${
                  historyFilter === 'semua'
                    ? 'bg-white/85 text-slate-900 shadow-xs'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                Semua ({customerTx.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryFilter('saldo')}
                className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ${
                  historyFilter === 'saldo'
                    ? 'bg-white/85 text-slate-900 shadow-xs'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                Saldo &amp; Kiloan
              </button>
              <button
                type="button"
                onClick={() => setHistoryFilter('poin')}
                className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ${
                  historyFilter === 'poin'
                    ? 'bg-white/85 text-teal-800 shadow-xs'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                Poin (+/-) ({pointTransactions.length})
              </button>
            </div>

            {filteredTx.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-500">
                Belum ada riwayat pada kategori ini.
              </p>
            ) : (
              renderWalletTransactionRows(filteredTx)
            )}
          </section>

          <section className="space-y-6 lg:col-span-5">
            {/* Dedicated Riwayat Tambahan (+) & Pengurangan (-) Poin */}
            <div className="rounded-xl border border-white/40 bg-white/50 p-6 shadow-lg backdrop-blur-md">
              <div className="flex items-start justify-between border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Riwayat Tambah &amp; Kurang Poin
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-700">
                    Catatan jelas perolehan (+) dan penukaran (-) poin Anda.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-teal-800 tabular-nums">
                  <Gift className="h-3.5 w-3.5" />
                  {customer.points.toLocaleString('id-ID')} poin
                </span>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-emerald-300/60 bg-emerald-50/70 px-2.5 py-2">
                  <p className="text-[11px] font-medium text-emerald-900">Poin Masuk (+)</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-emerald-800 tabular-nums">
                    +{totalPointsAdded.toLocaleString('id-ID')}
                  </p>
                </div>
                <div className="rounded-lg border border-red-300/60 bg-red-50/70 px-2.5 py-2">
                  <p className="text-[11px] font-medium text-red-900">Poin Dipakai (-)</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-red-700 tabular-nums">
                    -{totalPointsDeducted.toLocaleString('id-ID')}
                  </p>
                </div>
                <div className="rounded-lg border border-white/50 bg-white/55 px-2.5 py-2">
                  <p className="text-[11px] font-medium text-slate-700">Sisa Poin</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {customer.points.toLocaleString('id-ID')}
                  </p>
                </div>
              </div>

              {pointTransactions.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  Belum ada riwayat penambahan atau pengurangan poin.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100">
                  {pointTransactions.map((tx) => {
                    const isAdd = tx.pointsDelta > 0;
                    const ptsAfter = resolvedPointsAfterMap.get(tx.id);
                    return (
                      <li
                        key={`pt-${tx.id}`}
                        className="flex items-start justify-between gap-3 py-3 text-xs"
                      >
                        <div className="flex min-w-0 items-start gap-2.5">
                          {isAdd ? (
                            <ArrowUpCircle className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                          ) : (
                            <ArrowDownCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                          )}
                          <div className="min-w-0">
                            <p
                              className={`text-[11px] font-semibold ${
                                isAdd ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {isAdd ? 'Tambahan Poin (+)' : 'Pengurangan Poin (-)'}
                            </p>
                            <p className="font-medium text-slate-900">{tx.description}</p>
                            <p className="text-[11px] text-slate-500">
                              {formatDateTime(tx.createdAt)}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0 text-right font-mono tabular-nums">
                          <p
                            className={`text-sm font-bold ${
                              isAdd ? 'text-emerald-700' : 'text-red-600'
                            }`}
                          >
                            {isAdd
                              ? `+${tx.pointsDelta.toLocaleString('id-ID')}`
                              : `-${Math.abs(tx.pointsDelta).toLocaleString('id-ID')}`}{' '}
                            poin
                          </p>
                          {typeof ptsAfter === 'number' && (
                            <p className="text-[11px] text-slate-600">
                              Sisa: {ptsAfter.toLocaleString('id-ID')} poin
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Customer's own laundry receipts (without machine availability view) */}
            <div className="rounded-xl border border-white/40 bg-white/50 p-6 shadow-lg backdrop-blur-md">
              <div className="border-b border-slate-100 pb-4">
                <h3 className="text-base font-semibold text-slate-900">Status Pesanan Saya</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Klik nota untuk melihat detail transaksi laundry Anda.
                </p>
              </div>

              {customerOrders.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  Belum ada nota transaksi tercatat.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100">
                  {customerOrders.slice(0, 6).map((ord) => (
                    <li key={ord.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedOrderId(ord.id)}
                        className="flex w-full items-center justify-between gap-3 py-3 text-left text-xs transition-colors hover:bg-slate-50 rounded px-1 -mx-1"
                      >
                        <div className="min-w-0">
                          <p className="font-mono font-semibold text-teal-800">{ord.invoiceNo}</p>
                          <p className="truncate font-medium text-slate-900">{ord.serviceName}</p>
                          <p className="text-[11px] text-slate-500">{ord.status}</p>
                        </div>
                        <div className="shrink-0 text-right font-mono tabular-nums">
                          <p className="font-semibold text-slate-900">
                            {ord.paymentMethod === 'Kuota Kiloan'
                              ? `-${(ord.quotaUsedKg || ord.weightKg).toFixed(1)} kg`
                              : formatRupiah(ord.total)}
                          </p>
                          <p className="text-[11px] text-slate-500">{ord.paymentMethod}</p>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Poin & Voucher Saya */}
            <div className="rounded-xl border border-white/40 bg-white/50 p-6 shadow-lg backdrop-blur-md">
              <div className="flex items-start justify-between border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">Tukar Poin &amp; Voucher</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    1.000 poin per Rp10.000 transaksi reguler.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-teal-700 tabular-nums">
                  <Gift className="h-3.5 w-3.5" />
                  {customer.points.toLocaleString('id-ID')} poin
                </span>
              </div>

              <div className="mt-3 divide-y divide-slate-100">
                {REWARD_CATALOG.map((reward) => {
                  const canRedeem = customer.points >= reward.pointsCost;
                  return (
                    <div
                      key={reward.id}
                      className="flex items-center justify-between gap-3 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">{reward.title}</p>
                        <p className="font-mono text-[11px] text-teal-700 tabular-nums">
                          {reward.pointsCost} poin · {formatRupiah(reward.discountAmount)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!canRedeem}
                        onClick={() => onRedeemReward(customer.id, reward.id)}
                        className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-900 hover:border-teal-700 hover:text-teal-700 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
                      >
                        {canRedeem ? 'Tukar' : 'Kurang'}
                      </button>
                    </div>
                  );
                })}
              </div>

              {activeVouchers.length > 0 && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <p className="mb-2 text-xs font-semibold text-slate-700">Voucher Aktif</p>
                  <ul className="space-y-1.5 text-xs">
                    {activeVouchers.map((v) => (
                      <li
                        key={v.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium text-slate-900">
                          <Ticket className="h-3.5 w-3.5 text-teal-700" />
                          {v.title}
                        </span>
                        <span className="font-mono text-[11px] text-teal-800">{v.code}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: PROFIL (Nama/Username, No Telp, Alamat, Email) + PENGATURAN (Edit No Telp & Password) + LOG OUT */}
      {activeTab === 'profil' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Profil Pelanggan */}
          <section className="rounded-xl border border-white/40 bg-white/50 p-6 shadow-lg backdrop-blur-md lg:col-span-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Profil Pelanggan</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Informasi identitas akun member Anda yang terdaftar di Nona Laundry.
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-teal-700">
                {customer.memberCode}
              </span>
            </div>

            <dl className="mt-5 divide-y divide-slate-100 text-sm">
              <div className="flex items-start gap-3 py-3.5">
                <User className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <div className="min-w-0 flex-1">
                  <dt className="text-xs text-slate-500">Nama (Username)</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {customer.name}{' '}
                    <span className="font-mono text-xs font-medium text-teal-700">
                      (@{customer.username || '-'})
                    </span>
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-3 py-3.5">
                <Phone className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <div className="min-w-0 flex-1">
                  <dt className="text-xs text-slate-500">Nomor Telepon</dt>
                  <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                    {customer.phone}
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-3 py-3.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <div className="min-w-0 flex-1">
                  <dt className="text-xs text-slate-500">Alamat</dt>
                  <dd className="mt-0.5 text-slate-900">
                    {customer.address || 'Belum diisi'}
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-3 py-3.5">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <div className="min-w-0 flex-1">
                  <dt className="text-xs text-slate-500">Email</dt>
                  <dd className="mt-0.5 text-slate-900">
                    {customer.email || 'Belum diisi'}
                  </dd>
                </div>
              </div>
            </dl>
          </section>

          {/* Pengaturan: Edit Nomor Telepon, Edit Password, & Log Out */}
          <section className="space-y-6 lg:col-span-6">
            <form
              onSubmit={handleSaveProfileSettings}
              className="rounded-xl border border-white/40 bg-white/50 p-6 shadow-lg backdrop-blur-md space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Pengaturan Akun</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Perbarui nomor telepon atau ubah password login akun Anda.
                  </p>
                </div>
                <KeyRound className="h-4 w-4 text-slate-400" />
              </div>

              {profileError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {profileError}
                </div>
              )}
              {profileNotice && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                  {profileNotice}
                </div>
              )}

              <div>
                <label
                  htmlFor="cust-edit-phone"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Nomor Telepon Baru
                </label>
                <input
                  id="cust-edit-phone"
                  type="tel"
                  required
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="08xxxxxxxxxx"
                  className="w-full rounded-lg border border-white/50 bg-white/65 px-3 py-2.5 font-mono text-sm text-slate-900 tabular-nums focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cust-edit-pass"
                    className="mb-1.5 block text-xs font-medium text-slate-800"
                  >
                    Password Baru (Opsional)
                  </label>
                  <div className="relative">
                    <input
                      id="cust-edit-pass"
                      type={showEditPassword ? 'text' : 'password'}
                      value={editPassword}
                      onChange={(e) => setEditPassword(e.target.value)}
                      placeholder="Kosongkan jika tetap"
                      className="w-full rounded-lg border border-white/50 bg-white/65 py-2.5 pl-3 pr-10 text-sm text-slate-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditPassword((prev) => !prev)}
                      aria-label={showEditPassword ? 'Sembunyikan password' : 'Lihat password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-white/60 hover:text-slate-800"
                    >
                      {showEditPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="cust-edit-pass-confirm"
                    className="mb-1.5 block text-xs font-medium text-slate-800"
                  >
                    Konfirmasi Password Baru
                  </label>
                  <div className="relative">
                    <input
                      id="cust-edit-pass-confirm"
                      type={showEditConfirmPassword ? 'text' : 'password'}
                      value={editConfirmPassword}
                      onChange={(e) => setEditConfirmPassword(e.target.value)}
                      placeholder="Ulangi password baru"
                      className="w-full rounded-lg border border-white/50 bg-white/65 py-2.5 pl-3 pr-10 text-sm text-slate-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditConfirmPassword((prev) => !prev)}
                      aria-label={showEditConfirmPassword ? 'Sembunyikan password' : 'Lihat password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-white/60 hover:text-slate-800"
                    >
                      {showEditConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Save className="h-4 w-4" />
                Simpan Pengaturan
              </button>
            </form>

            {/* Log Out Card */}
            <div className="rounded-xl border border-white/40 bg-white/50 p-5 shadow-lg backdrop-blur-md">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Keluar Akun</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Akhiri sesi login dan kembali ke halaman masuk pelanggan.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 whitespace-nowrap shrink-0"
                >
                  <LogOut className="h-4 w-4" />
                  Log Out
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Camera QR Payment Scanner Modal (No Machine Cards) */}
      {qrModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[1px]"
          onClick={() => onSetQrModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Kamera Scan QR Pembayaran Member
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Arahkan kamera HP ke QR Pembayaran Member untuk membayar langsung menggunakan saldo Anda.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSetQrModalOpen(false)}
                aria-label="Tutup kamera scan QR"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5">
              <CameraBarcodeScanner
                active={qrModalOpen}
                onDetected={handleCameraDetected}
                helperNotice={scanFeedback}
              />
            </div>
          </div>
        </div>
      )}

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
            machine={null}
            service={
              activeOrder
                ? state.services.find((s) => s.id === activeOrder.serviceId) || null
                : null
            }
            iotLog={null}
            courierJob={null}
            hideThermostat
            onClose={() => setSelectedOrderId(null)}
          />
        );
      })()}

      {/* Customer Permanent Unique Member QR Card Modal */}
      {memberQrModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setMemberQrModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">QRIS Unik Member Saya</h3>
                <p className="text-xs text-slate-500">
                  Tunjukkan ke kasir untuk scan otomatis saat Top-Up Saldo / Kiloan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMemberQrModalOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-3 bg-slate-50/70 p-6">
              <QrMatrix
                value={`KILOSYNC:MEMBER:${customer.memberCode}`}
                size={188}
                variant="scanner"
                headerText="KARTU MEMBER NONA LAUNDRY"
                label={customer.memberCode}
              />
              <div className="w-full rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                <p className="font-semibold text-slate-900">
                  {customer.name} (@{customer.username})
                </p>
                <p className="mt-0.5 font-mono text-slate-600 tabular-nums">{customer.phone}</p>
                {customer.address && <p className="mt-0.5 text-slate-500">{customer.address}</p>}
                <div className="mt-2.5 flex justify-between border-t border-slate-100 pt-2 font-mono tabular-nums">
                  <span className="text-slate-600">
                    Saldo: <strong className="text-slate-900">{formatRupiah(customer.balance)}</strong>
                  </span>
                  <span className="text-teal-700">
                    Kuota: <strong>{(customer.kiloanQuotaKg || 0).toFixed(1)} kg</strong>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Customer Camera Scan Payment Success Modal */}
      {scanSuccessSummary && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setScanSuccessSummary(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-xl"
          >
            <PaymentSuccessAnimation
              theme="light"
              title="Pembayaran Member Berhasil"
              amount={scanSuccessSummary.amount}
              subtitle={scanSuccessSummary.productName}
              methodLabel="Dompet Saldo"
              detailText={`Saldo terpotong. Sisa saldo: ${formatRupiah(scanSuccessSummary.balanceAfter)}`}
              onDoneNow={() => setScanSuccessSummary(null)}
              doneButtonLabel="Selesai"
            />
          </div>
        </div>
      )}
    </div>
  );
}
