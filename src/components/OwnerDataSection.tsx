import { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Link2,
  Pencil,
  Plus,
  Store,
  Users,
} from 'lucide-react';
import { DEFAULT_OUTLETS, DEFAULT_OWNERS } from '../data/seedData';
import type { AppState, OwnerProfile } from '../types/laundry';
import { formatRupiah, getMembershipLabel } from '../utils/format';
import {
  getCustomersForOwner,
  getDefaultOwnerId,
  getOutletsForOwner,
  getOwnersList,
} from '../utils/ownerMembership';

interface OwnerDataSectionProps {
  state: AppState;
  activeOwnerId?: string;
  onSaveOwnerProfile?: (
    payload: Omit<OwnerProfile, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
    isNew: boolean
  ) => void;
  onAssignOutletOwner?: (outletId: string, ownerId: string) => void;
}

export function OwnerDataSection({
  state,
  activeOwnerId,
  onSaveOwnerProfile,
  onAssignOutletOwner,
}: OwnerDataSectionProps) {
  const owners = getOwnersList(state.owners);
  const outlets = state.outlets && state.outlets.length > 0 ? state.outlets : DEFAULT_OUTLETS;
  const defaultOwnerId = getDefaultOwnerId(state.owners);

  const [selectedOwnerId, setSelectedOwnerId] = useState<string>(
    activeOwnerId && owners.some((o) => o.id === activeOwnerId)
      ? activeOwnerId
      : owners[0]?.id || DEFAULT_OWNERS[0].id
  );
  const activeOwner =
    owners.find((o) => o.id === selectedOwnerId) || owners[0] || DEFAULT_OWNERS[0];

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [fCode, setFCode] = useState('');
  const [fName, setFName] = useState('');
  const [fBrandName, setFBrandName] = useState('');
  const [fPhone, setFPhone] = useState('');
  const [fEmail, setFEmail] = useState('');
  const [fNote, setFNote] = useState('');
  const [fShareMembers, setFShareMembers] = useState(true);
  const [savedNotice, setSavedNotice] = useState('');

  const ownedOutlets = useMemo(
    () => getOutletsForOwner(outlets, activeOwner.id, owners),
    [outlets, activeOwner.id, owners]
  );

  const ownerCustomers = useMemo(
    () => getCustomersForOwner(state.customers, activeOwner.id, owners),
    [state.customers, activeOwner.id, owners]
  );

  const memberCustomers = useMemo(
    () =>
      ownerCustomers.filter(
        (c) => c.membershipCategory === 'saldo' || c.membershipCategory === 'kiloan'
      ),
    [ownerCustomers]
  );

  const totalSharedBalance = useMemo(
    () => memberCustomers.reduce((sum, c) => sum + c.balance, 0),
    [memberCustomers]
  );

  const totalSharedQuota = useMemo(
    () => memberCustomers.reduce((sum, c) => sum + c.kiloanQuotaKg, 0),
    [memberCustomers]
  );

  const openEditOwner = (owner: OwnerProfile) => {
    setEditingId(owner.id);
    setFCode(owner.code);
    setFName(owner.name);
    setFBrandName(owner.brandName);
    setFPhone(owner.phone || '');
    setFEmail(owner.email || '');
    setFNote(owner.note || '');
    setFShareMembers(owner.shareMemberAcrossOutlets !== false);
    setFormOpen(true);
  };

  const openNewOwner = () => {
    setEditingId(null);
    setFCode(`OWN-${String(owners.length + 1).padStart(2, '0')}`);
    setFName('');
    setFBrandName('');
    setFPhone('');
    setFEmail('');
    setFNote('');
    setFShareMembers(true);
    setFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fName.trim() || !fBrandName.trim()) return;
    onSaveOwnerProfile?.(
      {
        id: editingId || undefined,
        code: fCode.trim().toUpperCase() || `OWN-${String(owners.length + 1).padStart(2, '0')}`,
        name: fName.trim(),
        brandName: fBrandName.trim(),
        phone: fPhone.trim() || undefined,
        email: fEmail.trim() || undefined,
        note: fNote.trim() || undefined,
        shareMemberAcrossOutlets: fShareMembers,
      },
      !editingId
    );
    setFormOpen(false);
    setSavedNotice(
      editingId
        ? `Data Owner "${fName.trim()}" berhasil diperbarui.`
        : `Grup Owner "${fBrandName.trim()}" berhasil ditambahkan.`
    );
    window.setTimeout(() => setSavedNotice(''), 3000);
  };

  const handleToggleShareAcrossOutlets = () => {
    onSaveOwnerProfile?.(
      {
        id: activeOwner.id,
        code: activeOwner.code,
        name: activeOwner.name,
        brandName: activeOwner.brandName,
        phone: activeOwner.phone,
        email: activeOwner.email,
        note: activeOwner.note,
        shareMemberAcrossOutlets: activeOwner.shareMemberAcrossOutlets === false,
      },
      false
    );
    setSavedNotice(
      activeOwner.shareMemberAcrossOutlets === false
        ? `Member grup ${activeOwner.brandName} kini aktif di semua cabang.`
        : `Member grup ${activeOwner.brandName} dibatasi ke cabang asal saja.`
    );
    window.setTimeout(() => setSavedNotice(''), 3000);
  };

  return (
    <div className="space-y-6">
      {/* Header & Pemilih Grup Owner */}
      <section className="rounded-xl border border-white/40 bg-white/55 p-5 shadow-lg backdrop-blur-md space-y-4">
        <div className="flex flex-col gap-3 border-b border-white/35 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Data Owner &amp; Kepemilikan Outlet
            </h2>
            <p className="mt-0.5 text-xs text-slate-700">
              Hubungkan beberapa cabang ke satu grup Owner agar saldo deposit, kuota kiloan, dan poin member otomatis berlaku di semua cabang milik Owner yang sama.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openEditOwner(activeOwner)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white/85 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-white cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit Data Owner
            </button>
            <button
              type="button"
              onClick={openNewOwner}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Grup Owner
            </button>
          </div>
        </div>

        {savedNotice && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/90 px-3.5 py-2 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            {savedNotice}
          </div>
        )}

        {/* Pilihan Grup Owner (jika ada lebih dari 1) */}
        {owners.length > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            {owners.map((owner) => {
              const count = getOutletsForOwner(outlets, owner.id, owners).length;
              const selected = owner.id === activeOwner.id;
              return (
                <button
                  key={owner.id}
                  type="button"
                  onClick={() => setSelectedOwnerId(owner.id)}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                    selected
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-white/60 bg-white/65 text-slate-800 hover:bg-white'
                  }`}
                >
                  <span className="font-mono text-[10px] opacity-85">{owner.code}</span>
                  <span>{owner.brandName}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                      selected ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {count} cabang
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Profil Ringkas Owner Aktif */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="rounded-xl border border-white/60 bg-white/65 p-4 lg:col-span-7 space-y-2.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[10px] font-semibold text-white">
                    {activeOwner.code}
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">{activeOwner.brandName}</h3>
                </div>
                <p className="mt-1 text-xs font-medium text-slate-700">
                  Pemilik: {activeOwner.name}
                </p>
              </div>
              <button
                type="button"
                onClick={handleToggleShareAcrossOutlets}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition cursor-pointer ${
                  activeOwner.shareMemberAcrossOutlets !== false
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                }`}
              >
                <Link2 className="h-3.5 w-3.5" />
                {activeOwner.shareMemberAcrossOutlets !== false
                  ? 'Member Lintas Cabang: Aktif'
                  : 'Member Lintas Cabang: Nonaktif'}
              </button>
            </div>
            <p className="text-xs text-slate-600">
              {[activeOwner.phone, activeOwner.email].filter(Boolean).join(' · ') || 'Kontak belum diisi'}
            </p>
            {activeOwner.note && (
              <p className="text-xs leading-relaxed text-slate-600">{activeOwner.note}</p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2.5 lg:col-span-5">
            <div className="rounded-xl border border-white/60 bg-white/65 p-3.5">
              <p className="text-[11px] font-medium text-slate-600">Outlet Dimiliki</p>
              <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {ownedOutlets.length}
              </p>
              <p className="mt-0.5 text-[10px] text-slate-600">
                {ownedOutlets.length > 1 ? 'Satu grup member' : 'Siap tambah cabang'}
              </p>
            </div>
            <div className="rounded-xl border border-white/60 bg-white/65 p-3.5">
              <p className="text-[11px] font-medium text-slate-600">Member Aktif</p>
              <p className="mt-1 font-mono text-2xl font-bold text-teal-800 tabular-nums">
                {memberCustomers.length}
              </p>
              <p className="mt-0.5 text-[10px] text-slate-600">
                {activeOwner.shareMemberAcrossOutlets !== false
                  ? 'Semua cabang'
                  : 'Cabang asal'}
              </p>
            </div>
            <div className="rounded-xl border border-white/60 bg-white/65 p-3.5">
              <p className="text-[11px] font-medium text-slate-600">Saldo Bersama</p>
              <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums leading-tight">
                {formatRupiah(totalSharedBalance)}
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-slate-600 tabular-nums">
                {totalSharedQuota.toFixed(1)} kg kuota
              </p>
            </div>
          </div>
        </div>

        {/* Form Tambah / Edit Data Owner */}
        {formOpen && (
          <form
            onSubmit={handleSubmit}
            className="rounded-xl border border-teal-200 bg-white/85 p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">
                {editingId ? 'Edit Data Owner' : 'Tambah Grup Owner Baru'}
              </h4>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Batal
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Kode Owner</label>
                <input
                  type="text"
                  value={fCode}
                  onChange={(e) => setFCode(e.target.value)}
                  placeholder="OWN-01"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Nama Owner</label>
                <input
                  type="text"
                  required
                  value={fName}
                  onChange={(e) => setFName(e.target.value)}
                  placeholder="Nama lengkap pemilik"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Nama Grup / Brand
                </label>
                <input
                  type="text"
                  required
                  value={fBrandName}
                  onChange={(e) => setFBrandName(e.target.value)}
                  placeholder="Contoh: Nona Laundry Group"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">No. HP / WhatsApp</label>
                <input
                  type="text"
                  value={fPhone}
                  onChange={(e) => setFPhone(e.target.value)}
                  placeholder="0812-xxxx-xxxx"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Email</label>
                <input
                  type="email"
                  value={fEmail}
                  onChange={(e) => setFEmail(e.target.value)}
                  placeholder="owner@brandanda.id"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Catatan Kepemilikan</label>
              <input
                type="text"
                value={fNote}
                onChange={(e) => setFNote(e.target.value)}
                placeholder="Mis. Semua cabang area Jakarta menggunakan saldo & kuota member bersama"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={fShareMembers}
                onChange={(e) => setFShareMembers(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-teal-700"
              />
              Aktifkan member lintas cabang (saldo, kuota &amp; poin member berlaku di semua outlet milik owner ini)
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                Simpan Data Owner
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Daftar Kepemilikan Outlet */}
      <section className="overflow-hidden rounded-xl border border-white/40 bg-white/55 shadow-lg backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/35 px-5 py-4">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-teal-800" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Kepemilikan Outlet ({outlets.length} Cabang Terdaftar)
              </h3>
              <p className="text-[11px] text-slate-600">
                Pilih grup Owner untuk tiap outlet agar sistem mengenali cabang mana saja yang berbagi data member.
              </p>
            </div>
          </div>
        </div>

        <div className="divide-y divide-white/40">
          {outlets.map((outlet) => {
            const currentOutletOwnerId = outlet.ownerId || defaultOwnerId;
            const currentOutletOwner =
              owners.find((o) => o.id === currentOutletOwnerId) || owners[0];
            const isOwnedByActive = currentOutletOwnerId === activeOwner.id;
            const machineCount = state.machines.filter(
              (m) => (m.outletId || outlets[0]?.id || 'out-1') === outlet.id
            ).length;

            return (
              <div
                key={outlet.id}
                className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white/80">
                    {outlet.photoUrl ? (
                      <img
                        src={outlet.photoUrl}
                        alt={outlet.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Store className="h-5 w-5 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                        {outlet.code}
                      </span>
                      <p className="text-sm font-semibold text-slate-900 truncate">{outlet.name}</p>
                      {isOwnedByActive && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                          Milik {activeOwner.code}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600 truncate">
                      {outlet.address} · {machineCount} mesin ·{' '}
                      {(outlet.coinBalance ?? 0).toLocaleString('id-ID')} Coin
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  <select
                    value={currentOutletOwnerId}
                    onChange={(e) => onAssignOutletOwner?.(outlet.id, e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-teal-700 focus:outline-none"
                    title="Tentukan grup owner pemilik outlet ini"
                  >
                    {owners.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.code} · {o.brandName}
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px] font-medium text-slate-600">
                    {currentOutletOwner?.shareMemberAcrossOutlets !== false
                      ? 'Member bersama'
                      : 'Cabang terpisah'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Ringkasan Member Lintas Cabang untuk Owner Aktif */}
      <section className="overflow-hidden rounded-xl border border-white/40 bg-white/55 shadow-lg backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/35 px-5 py-4">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-teal-800" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Member dalam Grup {activeOwner.brandName} ({ownerCustomers.length})
              </h3>
              <p className="text-[11px] text-slate-600">
                {activeOwner.shareMemberAcrossOutlets !== false
                  ? `Dapat digunakan di ${ownedOutlets.length} cabang: ${ownedOutlets.map((o) => o.name).join(', ') || '-'}.`
                  : 'Mode lintas cabang dimatikan — member hanya berlaku di cabang asal pendaftaran.'}
              </p>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead>
              <tr className="border-b border-white/35 bg-white/45 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                <th className="px-5 py-3">Member</th>
                <th className="px-4 py-3">Jenis</th>
                <th className="px-4 py-3">Saldo / Kuota</th>
                <th className="px-4 py-3">Cabang Asal</th>
                <th className="px-5 py-3">Berlaku di Cabang</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/35">
              {ownerCustomers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-slate-500">
                    Belum ada member terdaftar untuk grup owner ini.
                  </td>
                </tr>
              ) : (
                ownerCustomers.map((c) => {
                  const origin =
                    outlets.find((o) => o.id === c.registeredOutletId) || ownedOutlets[0] || outlets[0];
                  const sharedText =
                    activeOwner.shareMemberAcrossOutlets !== false
                      ? `Semua cabang ${activeOwner.brandName} (${ownedOutlets.length})`
                      : `Hanya ${origin?.name || 'Cabang asal'}`;
                  return (
                    <tr key={c.id} className="bg-white/35 hover:bg-white/55">
                      <td className="px-5 py-3">
                        <p className="font-semibold text-slate-900">{c.name}</p>
                        <p className="font-mono text-[11px] text-slate-600">{c.memberCode}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {getMembershipLabel(c.membershipCategory)}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-900 tabular-nums">
                        {c.membershipCategory === 'kiloan'
                          ? `${c.kiloanQuotaKg.toFixed(1)} kg`
                          : formatRupiah(c.balance)}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{origin?.name || '-'}</td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            activeOwner.shareMemberAcrossOutlets !== false
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {sharedText}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
