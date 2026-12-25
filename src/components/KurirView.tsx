import { useMemo, useState } from 'react';
import { CheckCircle2, MapPin, Minus, Plus, Scale, Smartphone } from 'lucide-react';
import { LINENS_IMAGE_URL } from '../data/seedData';
import type { AppState } from '../types/laundry';
import { calculateTransactionPoints, formatRupiah } from '../utils/format';
import { QrMatrix } from './QrMatrix';
import { TransactionDetailModal } from './TransactionDetailModal';

export type KurirTab = 'tugas' | 'riwayat';

interface KurirViewProps {
  state: AppState;
  activeTab: KurirTab;
  onCompleteCourierQris: (payload: {
    jobId: string;
    actualWeightKg: number;
    serviceId: string;
    useMemberDiscount: boolean;
  }) => void;
  onMarkDelivered: (jobId: string) => void;
}

export function KurirView({
  state,
  activeTab,
  onCompleteCourierQris,
  onMarkDelivered,
}: KurirViewProps) {
  const activeJobs = useMemo(
    () => state.courierJobs.filter((j) => j.stage !== 'Selesai'),
    [state.courierJobs]
  );
  const completedJobs = useMemo(
    () => state.courierJobs.filter((j) => j.stage === 'Selesai'),
    [state.courierJobs]
  );

  const [selectedJobId, setSelectedJobId] = useState(activeJobs[0]?.id || '');
  const selectedJob =
    activeJobs.find((j) => j.id === selectedJobId) || activeJobs[0] || null;

  const [actualWeight, setActualWeight] = useState<number>(
    selectedJob?.actualWeightKg ?? selectedJob?.estimatedWeightKg ?? 4.0
  );
  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    selectedJob?.serviceId || 'cuci_kering_lipat'
  );
  const [useMemberRate, setUseMemberRate] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const handleSelectJob = (jobId: string) => {
    setSelectedJobId(jobId);
    const job = activeJobs.find((j) => j.id === jobId);
    if (job) {
      setActualWeight(job.actualWeightKg ?? job.estimatedWeightKg);
      setSelectedServiceId(job.serviceId);
      setUseMemberRate(false);
    }
  };

  const kgServices = state.services.filter((s) => s.unit === 'kg');
  const service =
    kgServices.find((s) => s.id === selectedServiceId) || kgServices[0] || state.services[0];

  const customer = selectedJob
    ? state.customers.find((c) => c.id === selectedJob.customerId)
    : undefined;

  const appliedRate = useMemberRate ? service.memberRate : service.regularRate;
  const totalBill = Math.round(actualWeight * appliedRate);
  const weightDelta = selectedJob ? actualWeight - selectedJob.estimatedWeightKg : 0;
  const pointsEstimate = calculateTransactionPoints(totalBill, 'QRIS');

  const qrisPayload = selectedJob
    ? `ID.KILOSYNC.QRIS|${selectedJob.invoiceNo}|${totalBill}|${actualWeight.toFixed(1)}KG`
    : 'ID.KILOSYNC.QRIS';

  return (
    <div className="space-y-6">
      {activeTab === 'tugas' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* Job List */}
          <section className="overflow-hidden rounded-xl border border-white/40 bg-white/52 shadow-lg backdrop-blur-md lg:col-span-5">
            <div className="border-b border-white/35 p-5">
              <h2 className="text-base font-semibold text-slate-900">
                Antrean Penjemputan &amp; Timbang
              </h2>
              <p className="mt-0.5 text-xs text-slate-700">
                Pilih lokasi untuk menimbang di tempat dan menampilkan QRIS dinamis sesuai berat aktual.
              </p>
            </div>

            {activeJobs.length === 0 ? (
              <div className="p-8 text-center">
                <div className="mx-auto mb-4 h-28 w-44 overflow-hidden rounded-lg bg-white/40">
                  <img
                    src={LINENS_IMAGE_URL}
                    alt="Tumpukan pakaian bersih siap antar"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
                <p className="text-sm font-medium text-slate-900">Semua tugas lapangan selesai</p>
                <p className="mt-1 text-xs text-slate-700">
                  Tidak ada antrean penjemputan atau pelunasan QRIS saat ini.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-white/35">
                {activeJobs.map((job) => {
                  const isSelected = selectedJob?.id === job.id;
                  return (
                    <li key={job.id}>
                      <button
                        type="button"
                        onClick={() => handleSelectJob(job.id)}
                        className={`w-full px-5 py-4 text-left transition-colors ${
                          isSelected ? 'bg-teal-50/75' : 'hover:bg-white/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold text-slate-900">
                              {job.customerName}
                            </p>
                            <p className="mt-0.5 font-mono text-xs text-slate-700 tabular-nums">
                              {job.invoiceNo} · {job.scheduledTime}
                            </p>
                          </div>
                          <span
                            className={`text-xs font-semibold whitespace-nowrap ${
                              job.paidQris ? 'text-emerald-800' : 'text-amber-800'
                            }`}
                          >
                            {job.stage}
                          </span>
                        </div>
                        <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-800">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-600" />
                          <span>
                            {job.address} ({job.distanceKm.toFixed(1)} km)
                          </span>
                        </p>
                        <p className="mt-1.5 text-xs text-slate-700 tabular-nums">
                          Estimasi awal: {job.estimatedWeightKg.toFixed(1)} kg
                          {job.paidQris ? ' · Lunas QRIS' : ' · Menunggu timbang & bayar'}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Weighing + QRIS Panel */}
          <section className="rounded-xl border border-white/40 bg-white/52 p-6 shadow-lg backdrop-blur-md lg:col-span-7">
            {!selectedJob ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Pilih salah satu tugas kurir di sebelah kiri untuk memulai penimbangan.
              </div>
            ) : selectedJob.paidQris ? (
              <div className="space-y-5">
                <div className="flex items-start justify-between border-b border-slate-100 pb-4">
                  <div>
                    <p className="text-xs font-medium text-emerald-700 inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4" />
                      Pembayaran QRIS Lunas
                    </p>
                    <h3 className="mt-1 text-lg font-semibold text-slate-900">
                      {selectedJob.customerName}
                    </h3>
                    <p className="text-xs text-slate-500">{selectedJob.address}</p>
                  </div>
                  <p className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                    {formatRupiah(selectedJob.totalAmount || totalBill)}
                  </p>
                </div>

                <dl className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-3">
                  <div>
                    <dt className="text-slate-500">No. Nota</dt>
                    <dd className="mt-1 font-mono font-semibold text-slate-900">
                      {selectedJob.invoiceNo}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Berat Aktual</dt>
                    <dd className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                      {(selectedJob.actualWeightKg || actualWeight).toFixed(1)} kg
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Status</dt>
                    <dd className="mt-1 font-medium text-teal-700">Siap Antar ke Outlet</dd>
                  </div>
                </dl>

                <button
                  type="button"
                  onClick={() => onMarkDelivered(selectedJob.id)}
                  className="inline-flex w-full items-center justify-center rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  Selesaikan Pengantaran &amp; Serahkan Cucian
                </button>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="border-b border-slate-100 pb-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-base font-semibold text-slate-900">
                      Timbang di Tempat — {selectedJob.customerName}
                    </h3>
                    <span className="font-mono text-xs text-slate-500">
                      {selectedJob.invoiceNo}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {selectedJob.address} · {selectedJob.phone}
                  </p>
                  {selectedJob.notes && (
                    <p className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-700">
                      Catatan pelanggan: {selectedJob.notes}
                    </p>
                  )}
                </div>

                {/* Weight Stepper */}
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:items-center">
                  <div className="space-y-4">
                    <div>
                      <span className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-700">
                        <Scale className="h-3.5 w-3.5 text-slate-500" />
                        Berat Aktual Timbangan Portable
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setActualWeight((w) => Math.max(0.5, Number((w - 0.5).toFixed(1))))
                          }
                          aria-label="Kurangi setengah kilogram"
                          className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <input
                          type="number"
                          step="0.1"
                          min="0.5"
                          max="40"
                          value={actualWeight}
                          onChange={(e) =>
                            setActualWeight(Math.max(0.5, Number.parseFloat(e.target.value) || 0.5))
                          }
                          aria-label="Berat aktual dalam kilogram"
                          className="h-11 w-full rounded-lg border border-slate-200 px-3 text-center font-mono text-xl font-bold text-slate-900 tabular-nums focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setActualWeight((w) => Math.min(40, Number((w + 0.5).toFixed(1))))
                          }
                          aria-label="Tambah setengah kilogram"
                          className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
                        Estimasi awal {selectedJob.estimatedWeightKg.toFixed(1)} kg · Selisih{' '}
                        <span
                          className={
                            weightDelta > 0
                              ? 'font-mono font-medium text-amber-700'
                              : 'font-mono font-medium text-slate-700'
                          }
                        >
                          {weightDelta >= 0 ? `+${weightDelta.toFixed(1)}` : weightDelta.toFixed(1)}{' '}
                          kg
                        </span>
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="kurir-service"
                        className="mb-1.5 block text-xs font-medium text-slate-700"
                      >
                        Paket Layanan
                      </label>
                      <select
                        id="kurir-service"
                        value={service?.id || ''}
                        onChange={(e) => setSelectedServiceId(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                      >
                        {kgServices.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} — {formatRupiah(useMemberRate ? s.memberRate : s.regularRate)}/kg
                          </option>
                        ))}
                      </select>
                    </div>

                    <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={useMemberRate}
                        onChange={(e) => setUseMemberRate(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                      />
                      Terapkan tarif hemat member ({customer?.tier || 'Reguler'})
                    </label>

                    <div className="border-t border-slate-100 pt-3">
                      <div className="flex items-baseline justify-between">
                        <span className="text-xs font-medium text-slate-500">
                          Tagihan QRIS Dinamis
                        </span>
                        <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                          {formatRupiah(totalBill)}
                        </span>
                      </div>
                      <p className="mt-1 text-right text-xs text-teal-700 tabular-nums">
                        {pointsEstimate > 0
                          ? `Customer mendapat +${pointsEstimate.toLocaleString('id-ID')} poin (Rp10.000 = 1.000 poin)`
                          : '0 poin (min. transaksi Rp10.000 untuk dapat poin)'}
                      </p>
                    </div>
                  </div>

                  {/* Dynamic QRIS Box */}
                  <div className="flex flex-col items-center justify-center rounded-xl border border-white/45 bg-white/45 p-5 text-center backdrop-blur-sm">
                    <p className="text-xs font-semibold tracking-wide text-slate-900">
                      QRIS Dinamis · Nona Laundry
                    </p>
                    <div className="mt-3">
                      <QrMatrix
                        value={qrisPayload}
                        size={156}
                        label={`${selectedJob.invoiceNo} · ${formatRupiah(totalBill)}`}
                      />
                    </div>
                    <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-slate-700">
                      <Smartphone className="h-3.5 w-3.5" />
                      Tunjukkan ke pelanggan untuk scan bayar langsung
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        onCompleteCourierQris({
                          jobId: selectedJob.id,
                          actualWeightKg: actualWeight,
                          serviceId: selectedServiceId,
                          useMemberDiscount: useMemberRate,
                        })
                      }
                      className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Konfirmasi Lunas QRIS
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'riwayat' && (
        <section className="overflow-hidden rounded-xl border border-white/40 bg-white/52 shadow-lg backdrop-blur-md">
          <div className="border-b border-white/35 p-5">
            <h2 className="text-base font-semibold text-slate-900">
              Riwayat Penjemputan &amp; Pelunasan QRIS
            </h2>
            <p className="mt-0.5 text-xs text-slate-700">
              Seluruh penimbangan lapangan dan pelunasan QRIS otomatis masuk ke laporan Owner.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/35 bg-white/30 text-xs font-semibold text-slate-700">
                  <th className="px-5 py-3">No. Nota</th>
                  <th className="px-4 py-3">Pelanggan</th>
                  <th className="px-4 py-3">Alamat</th>
                  <th className="px-4 py-3 text-right">Berat Aktual</th>
                  <th className="px-4 py-3 text-right">Total QRIS</th>
                  <th className="px-5 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {completedJobs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-xs text-slate-500">
                      Belum ada riwayat pengantaran selesai hari ini.
                    </td>
                  </tr>
                ) : (
                  completedJobs.map((job) => (
                    <tr
                      key={job.id}
                      tabIndex={0}
                      role="button"
                      onClick={() => setSelectedOrderId(job.orderId)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedOrderId(job.orderId);
                        }
                      }}
                      className="cursor-pointer transition-colors hover:bg-teal-50/40 focus:bg-teal-50/40 focus:outline-none"
                    >
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-teal-800 whitespace-nowrap hover:underline">
                        {job.invoiceNo}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-900 whitespace-nowrap">
                        {job.customerName}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{job.address}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                        {(job.actualWeightKg || job.estimatedWeightKg).toFixed(1)} kg
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                        {formatRupiah(job.totalAmount || 0)}
                      </td>
                      <td className="px-5 py-3 text-right text-xs font-medium text-emerald-700 whitespace-nowrap">
                        Selesai · Lunas
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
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
            service={
              activeOrder
                ? state.services.find((s) => s.id === activeOrder.serviceId) || null
                : null
            }
            courierJob={
              activeOrder
                ? state.courierJobs.find((j) => j.orderId === activeOrder.id) || null
                : null
            }
            onClose={() => setSelectedOrderId(null)}
          />
        );
      })()}
    </div>
  );
}
