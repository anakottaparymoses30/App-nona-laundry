import { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Building2,
  Coins,
  Plus,
  RotateCcw,
  Send,
  ShoppingCart,
} from 'lucide-react';
import {
  DEFAULT_COIN_PRICE_RP,
  DEFAULT_OUTLETS,
  DEFAULT_STAFF_ACCOUNTS,
} from '../data/seedData';
import type { AppState } from '../types/laundry';
import { formatDateTime, formatRupiah } from '../utils/format';

interface OwnerCoinSectionProps {
  state: AppState;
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
}

const COIN_PACK_PRESETS = [50, 100, 250, 500];

export function OwnerCoinSection({
  state,
  onRequestBuyCoin,
  onTransferCoinToStaff,
  onReturnCoinFromStaff,
}: OwnerCoinSectionProps) {
  const outlets = state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
  const staffAccounts =
    state.staffAccounts && state.staffAccounts.length > 0
      ? state.staffAccounts
      : DEFAULT_STAFF_ACCOUNTS;
  const employees = useMemo(
    () => staffAccounts.filter((s) => s.role === 'kasir' || s.role === 'kurir'),
    [staffAccounts]
  );
  const pricePerCoin = state.coinPricePerUnitRp || DEFAULT_COIN_PRICE_RP;
  const requests = state.coinPurchaseRequests || [];
  const transactions = state.coinTransactions || [];

  // Buy Coin from Pusat Server form
  const [buyOutletId, setBuyOutletId] = useState(outlets[0]?.id || 'out-1');
  const [buyAmount, setBuyAmount] = useState('100');
  const [buyNote, setBuyNote] = useState('');
  const [buyError, setBuyError] = useState('');

  // Transfer Coin Outlet -> Unified Karyawan Pool form
  const [sendOutletId, setSendOutletId] = useState(outlets[0]?.id || 'out-1');
  const [sendAmount, setSendAmount] = useState('10');
  const [sendError, setSendError] = useState('');

  const selectedSendOutlet = outlets.find((o) => o.id === sendOutletId) || outlets[0];
  const numericBuyAmount = Math.max(0, Math.round(Number(buyAmount) || 0));
  const totalBuyRp = numericBuyAmount * pricePerCoin;

  const totalOutletCoins = outlets.reduce((sum, o) => sum + (o.coinBalance ?? 0), 0);
  const totalEmployeeCoins = outlets.reduce((sum, o) => sum + (o.employeeCoinBalance ?? 0), 0);

  const handleBuySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRequestBuyCoin) return;
    const res = onRequestBuyCoin({
      outletId: buyOutletId || outlets[0]?.id || 'out-1',
      coinAmount: numericBuyAmount,
      paymentNote: buyNote.trim() || undefined,
    });
    if (!res.ok) {
      setBuyError(res.error || 'Gagal mengajukan pembelian coin.');
      return;
    }
    setBuyError('');
    setBuyNote('');
  };

  const handleTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onTransferCoinToStaff) return;
    const amt = Math.max(0, Math.round(Number(sendAmount) || 0));
    const res = onTransferCoinToStaff({
      outletId: sendOutletId || outlets[0]?.id || 'out-1',
      amount: amt,
    });
    if (!res.ok) {
      setSendError(res.error || 'Gagal mengirim coin ke karyawan.');
      return;
    }
    setSendError('');
  };

  return (
    <div className="space-y-6">
      {/* Top KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md">
          <p className="text-xs font-medium text-slate-600">Total Coin di Semua Outlet</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {totalOutletCoins.toLocaleString('id-ID')} Coin
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            Coin disimpan per outlet dan dipakai transaksi IoT mesin (-1/transaksi).
          </p>
        </div>

        <div className="rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md">
          <p className="text-xs font-medium text-slate-600">Coin Karyawan (Gabungan)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-teal-800 tabular-nums">
            {totalEmployeeCoins.toLocaleString('id-ID')} Coin
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            Menyatu untuk semua Kasir &amp; Kurir (-1 Coin/transaksi).
          </p>
        </div>

        <div className="rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md">
          <p className="text-xs font-medium text-slate-600">Harga Coin dari Pusat Server</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatRupiah(pricePerCoin)}{' '}
            <span className="text-xs font-normal text-slate-500">/ coin</span>
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            Pusat Server memiliki stok coin unlimited.
          </p>
        </div>
      </section>

      {/* Outlet Coin Balances */}
      <section className="overflow-hidden rounded-xl border border-white/40 bg-white/65 shadow-lg backdrop-blur-md">
        <div className="border-b border-slate-200/70 px-5 py-4">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Building2 className="h-4 w-4 text-teal-800" />
            Saldo Coin per Outlet
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {outlets.map((o) => {
            const bal = o.coinBalance ?? 0;
            return (
              <div
                key={o.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-white/85 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="font-mono text-[11px] font-semibold text-slate-500">{o.code}</p>
                  <p className="truncate text-sm font-bold text-slate-900">{o.name}</p>
                </div>
                <span
                  className={`shrink-0 rounded-lg px-2.5 py-1 font-mono text-sm font-bold tabular-nums ${
                    bal <= 5
                      ? 'bg-red-100 text-red-700'
                      : 'bg-teal-100 text-teal-900'
                  }`}
                >
                  {bal} Coin
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Buy Coin from Pusat Server & Send Coin to Karyawan */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Form 1: Owner Beli Coin dari Pusat Server */}
        <form
          onSubmit={handleBuySubmit}
          className="space-y-3.5 rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md"
        >
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
              <ShoppingCart className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Beli Coin dari Pusat Server</h3>
              <p className="text-[11px] text-slate-600">
                Ajukan pembelian coin ke Pusat Server untuk mengisi saldo Outlet.
              </p>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Outlet Tujuan</label>
            <select
              value={buyOutletId}
              onChange={(e) => setBuyOutletId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.code} · {o.name} (Saldo: {o.coinBalance ?? 0} Coin)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Pilih Paket / Jumlah Coin</label>
            <div className="mb-2 grid grid-cols-4 gap-1.5">
              {COIN_PACK_PRESETS.map((qty) => (
                <button
                  key={qty}
                  type="button"
                  onClick={() => {
                    setBuyAmount(String(qty));
                    setBuyError('');
                  }}
                  className={`rounded-lg border py-1.5 font-mono text-xs font-semibold transition ${
                    numericBuyAmount === qty
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  +{qty}
                </button>
              ))}
            </div>
            <input
              type="number"
              min={1}
              required
              value={buyAmount}
              onChange={(e) => {
                setBuyAmount(e.target.value);
                setBuyError('');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Catatan Pembayaran (Opsional)
            </label>
            <input
              type="text"
              value={buyNote}
              onChange={(e) => setBuyNote(e.target.value)}
              placeholder="Contoh: Transfer BCA a.n. Owner"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between rounded-lg bg-slate-900/5 px-3 py-2 text-xs">
            <span className="text-slate-700">Total Tagihan ({numericBuyAmount} Coin)</span>
            <span className="font-mono font-bold text-slate-900">{formatRupiah(totalBuyRp)}</span>
          </div>

          {buyError && <p className="text-xs font-medium text-red-700">{buyError}</p>}

          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Beli Coin dari Pusat Server
          </button>
        </form>

        {/* Form 2: Kirim Coin Outlet ke Karyawan */}
        <form
          onSubmit={handleTransferSubmit}
          className="space-y-3.5 rounded-xl border border-white/40 bg-white/65 p-5 shadow-lg backdrop-blur-md"
        >
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white">
              <Send className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Kirim Coin Outlet ke Karyawan</h3>
              <p className="text-[11px] text-slate-600">
                Saldo Coin Karyawan menyatu untuk seluruh Kasir &amp; Kurir (-1 Coin/transaksi).
              </p>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Outlet Tujuan</label>
            <select
              value={sendOutletId}
              onChange={(e) => {
                setSendOutletId(e.target.value);
                setSendError('');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
            >
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.code} · {o.name} (Outlet: {o.coinBalance ?? 0} · Karyawan: {o.employeeCoinBalance ?? 0} Coin)
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-lg border border-teal-200/80 bg-teal-50/70 px-3 py-2 text-[11px] text-teal-900">
            <p className="font-semibold">Saldo Coin Karyawan Saat Ini: {selectedSendOutlet?.employeeCoinBalance ?? 0} Coin</p>
            <p className="mt-0.5 text-teal-800">
              Dipakai bersama oleh semua akun Kasir &amp; Kurir di {selectedSendOutlet?.name || 'outlet ini'}.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Jumlah Coin</label>
            <input
              type="number"
              min={1}
              required
              value={sendAmount}
              onChange={(e) => {
                setSendAmount(e.target.value);
                setSendError('');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Saldo outlet sumber: {selectedSendOutlet?.coinBalance ?? 0} Coin
            </p>
          </div>

          {sendError && <p className="text-xs font-medium text-red-700">{sendError}</p>}

          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            Kirim ke Coin Karyawan
          </button>
        </form>
      </div>

      {/* Unified Employee Coin Balances + Purchase Requests */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="overflow-hidden rounded-xl border border-white/40 bg-white/65 shadow-lg backdrop-blur-md">
          <div className="border-b border-slate-200/70 px-5 py-4">
            <h3 className="text-sm font-bold text-slate-900">
              Coin Karyawan Gabungan (Kasir &amp; Kurir)
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-600">
              Tidak dipisah per akun; seluruh Kasir &amp; Kurir memakai saldo yang sama per outlet.
            </p>
          </div>
          <div className="divide-y divide-slate-200/60">
            {outlets.map((o) => {
              const empBal = o.employeeCoinBalance ?? 0;
              const outletStaff = employees.filter(
                (emp) => (emp.outletId || outlets[0]?.id) === o.id
              );
              return (
                <div key={o.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[10px] font-bold text-slate-500">{o.code}</p>
                      <p className="text-xs font-bold text-slate-900">{o.name}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold tabular-nums ${
                          empBal <= 0
                            ? 'bg-red-100 text-red-700'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {empBal} Coin
                      </span>
                      {empBal > 0 && onReturnCoinFromStaff && (
                        <button
                          type="button"
                          onClick={() => onReturnCoinFromStaff(o.id, empBal)}
                          title="Tarik kembali semua coin karyawan ke saldo outlet"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Tarik
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {outletStaff.length === 0 ? (
                      <span className="text-[11px] text-slate-500">
                        Belum ada akun Kasir/Kurir di outlet ini.
                      </span>
                    ) : (
                      outletStaff.map((emp) => (
                        <span
                          key={emp.id}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white/80 px-2 py-0.5 text-[11px] text-slate-700"
                        >
                          <span className="font-bold uppercase text-slate-900">{emp.role}</span>
                          <span>· {emp.name}</span>
                        </span>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="overflow-hidden rounded-xl border border-white/40 bg-white/65 shadow-lg backdrop-blur-md">
          <div className="border-b border-slate-200/70 px-5 py-4">
            <h3 className="text-sm font-bold text-slate-900">Status Pembelian Coin ke Pusat Server</h3>
          </div>
          <div className="divide-y divide-slate-200/60">
            {requests.length === 0 ? (
              <p className="p-5 text-center text-xs text-slate-600">
                Belum ada pengajuan pembelian coin ke Pusat Server.
              </p>
            ) : (
              requests.slice(0, 8).map((req) => (
                <div key={req.id} className="flex items-center justify-between gap-3 p-4 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">
                      +{req.coinAmount} Coin · {req.outletName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      {formatRupiah(req.totalPriceRp)} · {formatDateTime(req.createdAt)}
                      {req.paymentNote ? ` · ${req.paymentNote}` : ''}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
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
                      : 'Menunggu Server'}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Coin Ledger */}
      <section className="overflow-hidden rounded-xl border border-white/40 bg-white/65 shadow-lg backdrop-blur-md">
        <div className="border-b border-slate-200/70 px-5 py-4">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Coins className="h-4 w-4 text-amber-600" />
            Riwayat Mutasi Coin Outlet, Karyawan &amp; IoT Mesin
          </h3>
        </div>
        <div className="divide-y divide-slate-200/60">
          {transactions.length === 0 ? (
            <p className="p-5 text-center text-xs text-slate-600">Belum ada aktivitas mutasi coin.</p>
          ) : (
            transactions.slice(0, 15).map((tx) => (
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
  );
}
