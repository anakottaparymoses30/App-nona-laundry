import { useState } from 'react';
import { Lock, Play, Power, Thermometer, Unlock, X } from 'lucide-react';
import {
  MACHINE_PROGRAMS,
  REMOTE_START_REASONS,
  REMOTE_STOP_REASONS,
} from '../data/seedData';
import type { ActivationMode, Machine } from '../types/laundry';
import { formatCountdown, formatRupiah, getDryerThermostatTemp } from '../utils/format';

export type IoTControlModalMode = 'start' | 'stop';

interface IoTControlModalProps {
  machine: Machine | null;
  mode: IoTControlModalMode;
  actor: 'Owner';
  onClose: () => void;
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
}

export function IoTControlModal({
  machine,
  mode,
  actor,
  onClose,
  onRemoteStart,
  onRemoteStop,
  onPressPhysicalStart,
}: IoTControlModalProps) {
  const programs = machine
    ? MACHINE_PROGRAMS.filter((p) => p.machineType === machine.type)
    : [];

  const [selectedProgramId, setSelectedProgramId] = useState(
    programs[1]?.id || programs[0]?.id || ''
  );
  const [activationMode, setActivationMode] = useState<ActivationMode>('auto_run');
  const [startReason, setStartReason] = useState(REMOTE_START_REASONS[0]);
  const [stopReason, setStopReason] = useState(REMOTE_STOP_REASONS[0]);
  const [resetToIdle, setResetToIdle] = useState(true);

  if (!machine) return null;

  const activeProgram =
    programs.find((p) => p.id === selectedProgramId) || programs[1] || programs[0];

  const isArmed = machine.status === 'siap_start';

  const handleConfirmStart = () => {
    if (!activeProgram) return;
    onRemoteStart({
      machineId: machine.id,
      programName: activeProgram.name,
      durationMinutes: activeProgram.durationMinutes,
      activationMode,
      expectedAmount: activeProgram.regularPrice,
      reason: startReason,
      actor,
    });
    onClose();
  };

  const handleConfirmStop = () => {
    onRemoteStop({
      machineId: machine.id,
      reason: stopReason,
      actor,
      resetToIdle,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <p className="font-mono text-xs text-slate-500">
              Modul IoT {machine.qrCode} · Relay {machine.relayState}
            </p>
            <h3 className="mt-0.5 text-base font-semibold text-slate-900">
              {mode === 'start'
                ? `Nyalakan ${machine.id} (${machine.name})`
                : `Matikan ${machine.id} (${machine.name})`}
            </h3>
            {machine.toruDeviceId && (() => {
              const isNonaPath = Boolean(
                machine.lanStartPath?.includes('/relay/') ||
                  machine.lanStartPath?.includes('/cm?cmnd=')
              );
              return (
                <div className="mt-2.5 rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-white shadow-xs">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="flex items-center gap-1.5 font-semibold text-teal-300">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          isNonaPath ? 'bg-teal-400' : 'bg-amber-400'
                        }`}
                      />
                      {isNonaPath
                        ? 'Relay IoT (LAN Lokal)'
                        : 'Relay IoT (Cloud / LAN)'}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        machine.iotOnline
                          ? 'bg-emerald-950/90 text-emerald-300'
                          : 'bg-rose-950/90 text-rose-300'
                      }`}
                    >
                      {machine.iotOnline ? 'Online' : 'Offline'} · {isNonaPath ? 'LAN' : 'IoT'}
                    </span>
                  </div>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5 border-t border-slate-800/80 pt-1.5 font-mono text-[11px]">
                    <div>
                      <span className="block text-[10px] text-slate-400">ID Perangkat</span>
                      <span className="break-all font-semibold text-white">
                        {machine.toruDeviceId}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-400">MAC Address</span>
                      <span className="break-all font-semibold text-emerald-300">
                        {machine.macAddress || '-'}
                      </span>
                    </div>
                    {machine.lanIp && (
                      <div className="col-span-2">
                        <span className="block text-[10px] text-slate-400">IP Wi-Fi LAN</span>
                        <span className="break-all text-cyan-300">
                          {machine.lanIp}
                          {machine.lanPort ? `:${machine.lanPort}` : ''}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup kontrol mesin"
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode === 'start' ? (
          <div className="mt-5 space-y-4">
            {/* Program Selector */}
            <div>
              <span className="mb-2 block text-xs font-medium text-slate-700">
                1. Pilih Program &amp; Durasi Siklus
              </span>
              <div className="space-y-1.5">
                {programs.map((prog) => {
                  const active = activeProgram?.id === prog.id;
                  return (
                    <button
                      key={prog.id}
                      type="button"
                      onClick={() => setSelectedProgramId(prog.id)}
                      className={`flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-left transition-colors ${
                        active
                          ? 'border-teal-700 bg-teal-50/70 text-teal-950'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div>
                        <p className="text-xs font-semibold">{prog.name}</p>
                        <p className="text-[11px] text-slate-500">{prog.description}</p>
                      </div>
                      <div className="shrink-0 pl-3 text-right font-mono tabular-nums">
                        <p className="text-xs font-semibold text-slate-900">
                          {prog.durationMinutes} mnt
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatRupiah(prog.regularPrice)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Activation Mode */}
            <div>
              <span className="mb-2 block text-xs font-medium text-slate-700">
                2. Mode Aktivasi Relay
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setActivationMode('auto_run')}
                  className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    activationMode === 'auto_run'
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <p className="flex items-center gap-1.5 text-xs font-semibold">
                    <Play className="h-3.5 w-3.5" />
                    Auto-Run
                  </p>
                  <p
                    className={`mt-1 text-[11px] leading-tight ${
                      activationMode === 'auto_run' ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    Mesin langsung berputar otomatis.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setActivationMode('manual_start')}
                  className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    activationMode === 'manual_start'
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <p className="flex items-center gap-1.5 text-xs font-semibold">
                    <Unlock className="h-3.5 w-3.5" />
                    Izin Start
                  </p>
                  <p
                    className={`mt-1 text-[11px] leading-tight ${
                      activationMode === 'manual_start' ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    Buka kunci, lalu tekan START di mesin.
                  </p>
                </button>
              </div>
            </div>

            {/* Audit Reason */}
            <div>
              <label
                htmlFor="remote-start-reason"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                3. Alasan Otorisasi ({actor})
              </label>
              <select
                id="remote-start-reason"
                value={startReason}
                onChange={(e) => setStartReason(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
              >
                {REMOTE_START_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmStart}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Power className="h-3.5 w-3.5" />
                {activationMode === 'auto_run'
                  ? 'Kirim Sinyal Auto-Run'
                  : 'Buka Kunci Relay'}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
              <dl className="space-y-2">
                <div className="flex justify-between">
                  <dt className="text-slate-500">Status Saat Ini</dt>
                  <dd className="font-mono font-semibold text-amber-700">
                    {isArmed
                      ? `Siap Start · Relay ARMED`
                      : `Berjalan · Sisa ${formatCountdown(machine.remainingSeconds)}`}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Program Aktif</dt>
                  <dd className="font-medium text-slate-900">
                    {machine.selectedProgramName || 'Standar'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Pengguna / Sumber</dt>
                  <dd className="text-slate-900">
                    {machine.currentCustomerName || machine.lastTriggerSource || '-'}
                  </dd>
                </div>
                {machine.type === 'dryer' && (
                  <div className="flex justify-between">
                    <dt className="inline-flex items-center gap-1 text-slate-500">
                      <Thermometer className="h-3.5 w-3.5" />
                      Sensor Thermostat
                    </dt>
                    <dd className="font-mono font-semibold text-amber-700 tabular-nums">
                      {getDryerThermostatTemp(machine)}°C
                    </dd>
                  </div>
                )}
              </dl>
            </div>

            {isArmed && (
              <button
                type="button"
                onClick={() => {
                  onPressPhysicalStart(machine.id);
                  onClose();
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Play className="h-3.5 w-3.5" />
                Simulasi Tekan Tombol START di Mesin Fisik
              </button>
            )}

            <div>
              <label
                htmlFor="remote-stop-reason"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Alasan Mematikan Mesin ({actor})
              </label>
              <select
                id="remote-stop-reason"
                value={stopReason}
                onChange={(e) => setStopReason(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-red-600 focus:ring-1 focus:ring-red-600 focus:outline-none"
              >
                {REMOTE_STOP_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={resetToIdle}
                onChange={(e) => setResetToIdle(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              Langsung kunci &amp; reset status menjadi Tersedia
            </label>

            <p className="text-[11px] leading-relaxed text-slate-500">
              Dalam kondisi normal, mesin mati otomatis saat timer mencapai 00:00. Penghentian jarak jauh akan memutus daya relay seketika dan tercatat di log audit.
            </p>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmStop}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800"
              >
                <Lock className="h-3.5 w-3.5" />
                Putus Relay &amp; Matikan
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
