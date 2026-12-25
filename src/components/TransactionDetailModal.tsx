import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bluetooth,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  MapPin,
  Package,
  Printer,
  Receipt,
  Share2,
  Smartphone,
  Thermometer,
  User,
  X,
} from 'lucide-react';
import type {
  CourierJob,
  Customer,
  IoTLog,
  Machine,
  Order,
  OrderStatus,
  ServiceOption,
} from '../types/laundry';
import {
  formatDateTime,
  formatRupiah,
  getDryerThermostatTemp,
  getNextOrderStatus,
  getOrderEstimatedFinishAt,
} from '../utils/format';
import {
  buildRawbtDeepLink,
  disconnectBluetoothPrinter,
  downloadLabelPng,
  getConnectedPrinterName,
  isEmbeddedIframe,
  isWebBluetoothSupported,
  printViaBluetoothThermal,
  shareLabelToPrinterApp,
  type PrintableLabelPayload,
} from '../utils/mobilePrinter';
import { BarcodeSvg } from './BarcodeSvg';

interface TransactionDetailModalProps {
  order: Order | null;
  customer?: Customer | null;
  machine?: Machine | null;
  service?: ServiceOption | null;
  iotLog?: IoTLog | null;
  courierJob?: CourierJob | null;
  isPendingTrigger?: boolean;
  hideThermostat?: boolean;
  onClose: () => void;
  onAdvanceOrderStatus?: (orderId: string, nextStatus: OrderStatus) => void;
}

export function TransactionDetailModal({
  order,
  customer,
  machine,
  service,
  iotLog,
  courierJob,
  isPendingTrigger = false,
  hideThermostat = false,
  onClose,
  onAdvanceOrderStatus,
}: TransactionDetailModalProps) {
  const [printTarget, setPrintTarget] = useState<'produk' | 'customer' | null>(null);
  const [printerPanelOpen, setPrinterPanelOpen] = useState(false);
  const [printingBusy, setPrintingBusy] = useState(false);
  const [connectedPrinterName, setConnectedPrinterName] = useState<string | null>(() =>
    getConnectedPrinterName()
  );
  const [printFeedback, setPrintFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [btBlockedByPolicy, setBtBlockedByPolicy] = useState<boolean>(() => isEmbeddedIframe());
  const [linkCopied, setLinkCopied] = useState(false);
  const printerPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (printerPanelOpen && printerPanelRef.current) {
      printerPanelRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [printerPanelOpen]);

  useEffect(() => {
    setPrintTarget(null);
    setPrinterPanelOpen(false);
    setPrintFeedback(null);
    setConnectedPrinterName(getConnectedPrinterName());
  }, [order?.id]);

  useEffect(() => {
    if (!order) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (printTarget) {
          setPrintTarget(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [order, printTarget, onClose]);

  if (!order) return null;

  const productBarcodeValue = `KILOSYNC:PRD:${order.invoiceNo}`;
  const customerBarcodeValue = `KILOSYNC:CST:${order.invoiceNo}`;
  const dateInText = formatDateTime(order.createdAt);
  const estimatedFinishIso = getOrderEstimatedFinishAt(order, service);
  const dateOutText = formatDateTime(estimatedFinishIso);

  const isRetail = order.serviceId === 'retail';
  const retailLines =
    isRetail && order.itemsSummary
      ? order.itemsSummary
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean)
      : [];

  const stages: OrderStatus[] =
    order.workflowStages && order.workflowStages.length > 0
      ? order.workflowStages
      : [order.status];
  const currentStageIndex = Math.max(0, stages.indexOf(order.status));
  const nextStatus = getNextOrderStatus(order);

  const getHistoryTime = (st: OrderStatus) => {
    const entry = order.statusHistory?.find((h) => h.status === st);
    return entry ? formatDateTime(entry.timestamp) : null;
  };

  const buildPrintPayload = (target: 'produk' | 'customer'): PrintableLabelPayload => {
    const machineText = order.machineId
      ? `${order.machineId}${
          !hideThermostat && machine?.type === 'dryer'
            ? ` (${getDryerThermostatTemp(machine)}°C)`
            : ''
        }`
      : '-';

    if (target === 'produk') {
      const rows: PrintableLabelPayload['rows'] = [
        { label: 'Pelanggan', value: order.customerName, bold: true },
        { label: 'No. HP', value: customer?.phone || courierJob?.phone || '-' },
        {
          label: 'Produk',
          value: isRetail ? order.itemsSummary || order.serviceName : order.serviceName,
          bold: true,
        },
        ...(order.weightKg > 0
          ? [{ label: 'Berat', value: `${order.weightKg.toFixed(1)} kg`, bold: true }]
          : []),
        { label: 'Mesin', value: machineText, bold: true },
        { label: 'Alur', value: stages.join(' -> ') },
      ];
      return {
        kind: 'produk',
        brandTitle: 'KiloSync Laundry',
        subtitle: 'Label Tag Produk',
        invoiceNo: order.invoiceNo,
        dateTime: dateInText,
        dateIn: dateInText,
        dateOut: dateOutText,
        channel: order.channel,
        rows,
        note: order.note || courierJob?.notes,
        barcodeValue: productBarcodeValue,
        footerText: 'Tempel pada keranjang / kantong cucian untuk scan barcode.',
      };
    }

    const rows: PrintableLabelPayload['rows'] = [
      { label: 'Customer', value: order.customerName, bold: true },
      { label: 'Status', value: order.status },
      {
        label: 'Item',
        value: isRetail ? order.itemsSummary || order.serviceName : order.serviceName,
      },
      ...(order.weightKg > 0 ? [{ label: 'Berat', value: `${order.weightKg.toFixed(1)} kg` }] : []),
      ...(order.machineId ? [{ label: 'Mesin', value: machineText }] : []),
      { label: 'Subtotal', value: formatRupiah(order.subtotal) },
      ...(order.discount > 0 && order.paymentMethod !== 'Kuota Kiloan'
        ? [{ label: 'Diskon', value: `-${formatRupiah(order.discount)}` }]
        : []),
      ...(order.quotaUsedKg && order.quotaUsedKg > 0
        ? [{ label: 'Kuota', value: `-${order.quotaUsedKg.toFixed(1)} kg` }]
        : []),
      {
        label: 'Status Bayar',
        value: `${order.paid ? 'Lunas' : 'Belum'} | +${order.pointsEarned.toLocaleString('id-ID')} pts`,
      },
    ];
    return {
      kind: 'customer',
      brandTitle: 'KiloSync Laundry',
      subtitle: 'Struk Nota Customer',
      invoiceNo: order.invoiceNo,
      dateTime: dateInText,
      dateIn: dateInText,
      dateOut: dateOutText,
      channel: order.channel,
      rows,
      totalLabel: `Total (${order.paymentMethod})`,
      totalValue: order.paymentMethod === 'Kuota Kiloan' ? 'Rp0 (Kuota)' : formatRupiah(order.total),
      barcodeValue: customerBarcodeValue,
      footerText: 'Scan barcode ini dari aplikasi untuk cek progres & pengambilan.',
    };
  };

  const activePayload = printTarget ? buildPrintPayload(printTarget) : null;
  const rawbtHref = activePayload ? buildRawbtDeepLink(activePayload) : '';
  const btSupported = isWebBluetoothSupported();

  const handleBluetoothPrint = async (forceReconnect = false) => {
    if (!activePayload) return;
    setPrintingBusy(true);
    setPrintFeedback(null);
    const res = await printViaBluetoothThermal(activePayload, { forceReconnect });
    setPrintingBusy(false);
    if (res.ok) {
      setBtBlockedByPolicy(false);
      setConnectedPrinterName(res.printerName || 'Printer Bluetooth');
      setPrintFeedback({
        ok: true,
        text: `Berhasil mengirim ${
          activePayload.kind === 'produk' ? 'Label Produk' : 'Struk Customer'
        } ke ${res.printerName || 'Printer Bluetooth'}.`,
      });
    } else {
      if (res.blockedByPolicy) {
        setBtBlockedByPolicy(true);
      }
      setPrintFeedback({
        ok: false,
        text: res.error || 'Gagal mencetak lewat Bluetooth.',
      });
    }
  };

  const appDirectUrl = typeof window !== 'undefined' ? window.location.href : '';

  const handleCopyAppLink = () => {
    if (!appDirectUrl) return;
    navigator.clipboard?.writeText(appDirectUrl).catch(() => {});
    setLinkCopied(true);
    window.setTimeout(() => setLinkCopied(false), 2000);
  };

  const handleShareToPrinterApp = async () => {
    if (!activePayload) return;
    setPrintingBusy(true);
    setPrintFeedback(null);
    const res = await shareLabelToPrinterApp(activePayload);
    setPrintingBusy(false);
    if (res.ok) {
      setPrintFeedback({
        ok: true,
        text:
          res.method === 'share'
            ? 'Pilih aplikasi printer di HP Anda dari menu Bagikan untuk langsung mencetak.'
            : 'Gambar label PNG tersimpan. Buka lewat aplikasi printer di HP Anda untuk mencetak.',
      });
    } else if (res.error) {
      setPrintFeedback({ ok: false, text: res.error });
    }
  };

  const handleDownloadPng = async () => {
    if (!activePayload) return;
    setPrintingBusy(true);
    const ok = await downloadLabelPng(activePayload);
    setPrintingBusy(false);
    setPrintFeedback({
      ok,
      text: ok
        ? `Gambar ${activePayload.kind === 'produk' ? 'label' : 'struk'} PNG diunduh.`
        : 'Gagal membuat file PNG.',
    });
  };

  const renderOrderStatus = () => {
    if (order.status === 'Selesai') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          Selesai
        </span>
      );
    }
    if (order.status === 'Menunggu Diambil / Diantar') {
      return (
        <span className="text-xs font-semibold text-teal-700">
          Menunggu Diambil / Diantar
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
        <Clock className="h-3.5 w-3.5 shrink-0" />
        {order.status}
      </span>
    );
  };

  const renderAuditBadge = (log: IoTLog) => {
    if (log.auditStatus === 'cocok') {
      return <span className="font-medium text-emerald-700">Cocok</span>;
    }
    if (log.auditStatus === 'dikonfirmasi') {
      return <span className="font-medium text-teal-700">Dikonfirmasi</span>;
    }
    if (log.auditStatus === 'selisih') {
      return (
        <span className="inline-flex items-center gap-1 font-semibold text-red-700">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          Selisih Audit
        </span>
      );
    }
    return <span className="font-medium text-amber-700">Menunggu Log</span>;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-detail-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h3
                id="tx-detail-title"
                className="inline-flex items-center gap-1.5 font-mono text-base font-bold text-slate-900 tabular-nums"
              >
                <Receipt className="h-4 w-4 shrink-0 text-teal-700" />
                {order.invoiceNo}
              </h3>
              <span className="text-slate-300">·</span>
              {renderOrderStatus()}
            </div>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
              Masuk: {dateInText} · <span className="font-semibold text-teal-700">Selesai: {dateOutText}</span> · {order.channel}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail transaksi"
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto px-6 py-5 space-y-5">
          {printTarget ? (
            <div className="space-y-4">
              <div className="no-print flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setPrintTarget(null)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Kembali ke Detail Transaksi
                </button>
                <div className="flex items-center gap-1.5 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setPrintTarget('produk')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      printTarget === 'produk'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Package className="h-3.5 w-3.5" />
                    Untuk Produk
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintTarget('customer')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      printTarget === 'customer'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <User className="h-3.5 w-3.5" />
                    Untuk Customer
                  </button>
                </div>
              </div>

              {printTarget === 'produk' ? (
                <div className="print-slip-target mx-auto max-w-md rounded-lg border border-dashed border-slate-300 bg-slate-50/40 p-5 text-slate-900">
                  <div className="border-b border-dashed border-slate-300 pb-3 text-center">
                    <p className="text-[11px] font-semibold tracking-widest text-teal-800 uppercase">
                      Label Tag Produk · KiloSync
                    </p>
                    <p className="mt-1 font-mono text-base font-bold text-slate-900 tabular-nums">
                      {order.invoiceNo}
                    </p>
                    <div className="mt-1 space-y-0.5 font-mono text-[11px] tabular-nums">
                      <p className="text-slate-600">Masuk: {dateInText}</p>
                      <p className="font-semibold text-slate-900">Selesai: {dateOutText}</p>
                      <p className="text-slate-500">{order.channel}</p>
                    </div>
                  </div>

                  <dl className="mt-3 space-y-1.5 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Pelanggan</dt>
                      <dd className="text-right font-semibold text-slate-900">
                        {order.customerName}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">No. HP</dt>
                      <dd className="font-mono text-slate-800 tabular-nums">
                        {customer?.phone || courierJob?.phone || '-'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Produk / Layanan</dt>
                      <dd className="text-right font-semibold text-slate-900">
                        {isRetail ? order.itemsSummary || order.serviceName : order.serviceName}
                      </dd>
                    </div>
                    {order.weightKg > 0 && (
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Berat / Kapasitas</dt>
                        <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                          {order.weightKg.toFixed(1)} kg
                        </dd>
                      </div>
                    )}
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Mesin</dt>
                      <dd className="font-mono font-semibold text-teal-800">
                        {order.machineId || '-'}
                        {!hideThermostat && machine?.type === 'dryer'
                          ? ` (${getDryerThermostatTemp(machine)}°C)`
                          : ''}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Alur Proses</dt>
                      <dd className="max-w-[230px] text-right text-[11px] text-slate-700">
                        {stages.join(' → ')}
                      </dd>
                    </div>
                  </dl>

                  {(order.note || courierJob?.notes) && (
                    <div className="mt-3 rounded border border-slate-200 bg-white px-2.5 py-2 text-[11px] text-slate-800">
                      <span className="font-semibold">Catatan: </span>
                      {order.note || courierJob?.notes}
                    </div>
                  )}

                  <div className="mt-4 flex flex-col items-center gap-2.5 border-t border-dashed border-slate-300 pt-4">
                    <BarcodeSvg
                      value={productBarcodeValue}
                      height={54}
                      label={productBarcodeValue}
                    />
                    <p className="text-center text-[11px] text-slate-500">
                      Tempel pada keranjang / kantong cucian untuk pemindaian barcode batang dari aplikasi.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="print-slip-target mx-auto max-w-md rounded-lg border border-dashed border-slate-300 bg-slate-50/40 p-5 text-slate-900">
                  <div className="border-b border-dashed border-slate-300 pb-3 text-center">
                    <p className="text-sm font-bold tracking-tight text-slate-900">
                      KiloSync Laundry
                    </p>
                    <p className="text-[11px] font-semibold tracking-wider text-teal-800 uppercase">
                      Struk Nota Customer
                    </p>
                    <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {order.invoiceNo}
                    </p>
                    <div className="mt-1 space-y-0.5 font-mono text-[11px] tabular-nums">
                      <p className="text-slate-600">Masuk: {dateInText}</p>
                      <p className="font-semibold text-slate-900">Selesai: {dateOutText}</p>
                      <p className="text-slate-500">{order.channel}</p>
                    </div>
                  </div>

                  <dl className="mt-3 space-y-1.5 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Customer</dt>
                      <dd className="text-right font-semibold text-slate-900">
                        {order.customerName}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Status</dt>
                      <dd className="font-medium text-teal-800">{order.status}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Item / Layanan</dt>
                      <dd className="max-w-[220px] text-right font-medium text-slate-900">
                        {isRetail ? order.itemsSummary || order.serviceName : order.serviceName}
                      </dd>
                    </div>
                    {order.weightKg > 0 && (
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Berat / Kapasitas</dt>
                        <dd className="font-mono text-slate-800 tabular-nums">
                          {order.weightKg.toFixed(1)} kg
                        </dd>
                      </div>
                    )}
                    {order.machineId && (
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Mesin</dt>
                        <dd className="font-mono text-slate-800">
                          {order.machineId}
                          {!hideThermostat && machine?.type === 'dryer'
                            ? ` (${getDryerThermostatTemp(machine)}°C)`
                            : ''}
                        </dd>
                      </div>
                    )}
                  </dl>

                  <div className="mt-3 space-y-1.5 border-t border-dashed border-slate-300 pt-3 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Subtotal</span>
                      <span className="font-mono text-slate-800 tabular-nums">
                        {formatRupiah(order.subtotal)}
                      </span>
                    </div>
                    {order.discount > 0 && order.paymentMethod !== 'Kuota Kiloan' && (
                      <div className="flex justify-between text-teal-700">
                        <span>Diskon / Hemat</span>
                        <span className="font-mono tabular-nums">
                          -{formatRupiah(order.discount)}
                        </span>
                      </div>
                    )}
                    {order.quotaUsedKg && order.quotaUsedKg > 0 && (
                      <div className="flex justify-between font-medium text-teal-700">
                        <span>Kuota Terpakai</span>
                        <span className="font-mono tabular-nums">
                          -{order.quotaUsedKg.toFixed(1)} kg
                        </span>
                      </div>
                    )}
                    <div className="flex items-baseline justify-between border-t border-slate-200 pt-2">
                      <span className="font-semibold text-slate-900">
                        Total ({order.paymentMethod})
                      </span>
                      <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                        {order.paymentMethod === 'Kuota Kiloan'
                          ? 'Rp0 (Kuota)'
                          : formatRupiah(order.total)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[11px] text-teal-700 tabular-nums">
                      <span>Status Bayar: {order.paid ? 'Lunas' : 'Belum'}</span>
                      <span>Poin: +{order.pointsEarned.toLocaleString('id-ID')} pts</span>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-col items-center gap-2.5 border-t border-dashed border-slate-300 pt-4">
                    <BarcodeSvg
                      value={customerBarcodeValue}
                      height={54}
                      label={customerBarcodeValue}
                    />
                    <p className="text-center text-[11px] text-slate-500">
                      Tunjukkan atau scan barcode batang ini dari aplikasi untuk cek progres &amp; pengambilan.
                    </p>
                  </div>
                </div>
              )}

              {/* Panel Koneksi Printer HP / Bluetooth / Aplikasi Printer */}
              {printerPanelOpen && activePayload && (
                <div
                  ref={printerPanelRef}
                  className="no-print mx-auto max-w-md rounded-xl border border-teal-200 bg-teal-50/70 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-white">
                        <Smartphone className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-slate-900">
                          Hubungkan HP ke Printer
                        </p>
                        <p className="text-[11px] text-slate-600">
                          Pilih metode cetak untuk{' '}
                          {printTarget === 'produk' ? 'Label Produk' : 'Struk Customer'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPrinterPanelOpen(false)}
                      aria-label="Tutup panel printer"
                      className="rounded p-1 text-slate-500 hover:bg-white/80 hover:text-slate-800 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {connectedPrinterName && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] text-emerald-900">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <Bluetooth className="h-3.5 w-3.5 text-emerald-700" />
                        Terhubung: {connectedPrinterName}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          disconnectBluetoothPrinter();
                          setConnectedPrinterName(null);
                          setPrintFeedback({
                            ok: true,
                            text: 'Koneksi printer Bluetooth diputus.',
                          });
                        }}
                        className="text-[10px] font-semibold text-emerald-800 underline hover:text-emerald-950 cursor-pointer"
                      >
                        Ganti
                      </button>
                    </div>
                  )}

                  {btBlockedByPolicy && (
                    <div className="rounded-lg border border-amber-300/90 bg-amber-50 p-3 space-y-2">
                      <p className="text-[11px] leading-relaxed text-amber-950">
                        <strong>Preview membatasi akses Bluetooth langsung.</strong> Gunakan{' '}
                        <strong>Bagikan ke Aplikasi Printer HP</strong> atau <strong>RawBT</strong>{' '}
                        di bawah, atau buka link aplikasi langsung di <strong>Chrome Android</strong>{' '}
                        agar Printer Bluetooth bisa langsung terhubung.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {appDirectUrl && (
                          <a
                            href={appDirectUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-md bg-amber-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800"
                          >
                            <ExternalLink className="h-3 w-3" />
                            Buka di Tab Chrome
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={handleCopyAppLink}
                          className="inline-flex items-center gap-1.5 rounded-md border border-amber-400 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-950 hover:bg-amber-100 cursor-pointer"
                        >
                          {linkCopied ? (
                            <>
                              <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                              Link Tersalin
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Salin Link
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      disabled={printingBusy}
                      onClick={() => void handleShareToPrinterApp()}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-3.5 py-2.5 text-left text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer ${
                        btBlockedByPolicy || !btSupported
                          ? 'bg-teal-700 text-white hover:bg-teal-800'
                          : 'border border-teal-300 bg-white text-teal-900 hover:bg-teal-50'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Share2
                          className={`h-4 w-4 shrink-0 ${
                            btBlockedByPolicy || !btSupported ? 'text-white' : 'text-teal-700'
                          }`}
                        />
                        Bagikan ke Aplikasi Printer HP (Thermal / Epson / dll.)
                      </span>
                      <ArrowRight
                        className={`h-3.5 w-3.5 shrink-0 ${
                          btBlockedByPolicy || !btSupported ? 'opacity-80' : 'text-teal-700'
                        }`}
                      />
                    </button>

                    <a
                      href={rawbtHref}
                      onClick={() => {
                        setPrintFeedback({
                          ok: true,
                          text: 'Membuka aplikasi RawBT di HP untuk mencetak. Jika belum terpasang, gunakan tombol Bagikan di atas.',
                        });
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-left text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Smartphone className="h-4 w-4 shrink-0 text-slate-600" />
                        Buka Langsung di Aplikasi RawBT (Android)
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    </a>

                    <button
                      type="button"
                      disabled={printingBusy}
                      onClick={() => void handleBluetoothPrint(false)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-3.5 py-2.5 text-left text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer ${
                        btBlockedByPolicy || !btSupported
                          ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          : 'bg-teal-700 text-white hover:bg-teal-800'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Bluetooth
                          className={`h-4 w-4 shrink-0 ${
                            btBlockedByPolicy || !btSupported ? 'text-slate-500' : 'text-white'
                          }`}
                        />
                        {printingBusy
                          ? 'Menghubungkan...'
                          : connectedPrinterName
                          ? `Cetak ke ${connectedPrinterName}`
                          : btBlockedByPolicy
                          ? 'Coba Bluetooth Langsung (di Tab Chrome)'
                          : 'Hubungkan Printer Bluetooth (58/80mm)'}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    </button>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPrintFeedback({
                            ok: true,
                            text: 'Membuka dialog cetak sistem (Wi-Fi / AirPrint / Browser)...',
                          });
                          window.print();
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
                      >
                        <Printer className="h-3.5 w-3.5 text-slate-600" />
                        Cetak Sistem
                      </button>
                      <button
                        type="button"
                        disabled={printingBusy}
                        onClick={() => void handleDownloadPng()}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5 text-slate-600" />
                        Unduh PNG
                      </button>
                    </div>
                  </div>

                  {!btSupported && !btBlockedByPolicy && (
                    <p className="text-[11px] leading-relaxed text-amber-800">
                      Catatan: Browser ini tidak mendukung Web Bluetooth langsung. Gunakan{' '}
                      <strong>Bagikan ke Aplikasi Printer HP</strong> atau <strong>RawBT</strong>.
                    </p>
                  )}

                  {printFeedback && (
                    <div
                      className={`rounded-lg border px-3 py-2 text-[11px] font-medium ${
                        printFeedback.ok
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          : 'border-amber-200 bg-amber-50 text-amber-900'
                      }`}
                    >
                      {printFeedback.text}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
          {/* Dynamic Workflow Progress Tracker */}
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                Alur Tahapan Produk ({currentStageIndex + 1}/{stages.length})
              </p>
              {onAdvanceOrderStatus && (
                <span className="text-[11px] text-slate-400">
                  Klik tahap untuk memperbarui status
                </span>
              )}
            </div>
            <ol className="divide-y divide-slate-100 border-t border-b border-slate-100">
              {stages.map((stage, idx) => {
                const isDone = idx < currentStageIndex || order.status === 'Selesai';
                const isCurrent = idx === currentStageIndex && order.status !== 'Selesai';
                const timestamp = getHistoryTime(stage);
                const clickable = Boolean(onAdvanceOrderStatus) && stage !== order.status;

                return (
                  <li key={stage}>
                    <button
                      type="button"
                      disabled={!clickable}
                      onClick={() => onAdvanceOrderStatus?.(order.id, stage)}
                      className={`flex w-full items-center justify-between gap-3 py-2 text-left text-xs transition-colors ${
                        clickable ? 'cursor-pointer hover:bg-slate-50' : 'cursor-default'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-mono font-semibold ${
                            isDone
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : isCurrent
                              ? 'border-teal-700 bg-teal-50 text-teal-800'
                              : 'border-slate-300 bg-white text-slate-400'
                          }`}
                        >
                          {isDone ? <Check className="h-3 w-3" /> : idx + 1}
                        </span>
                        <span
                          className={
                            isDone
                              ? 'font-medium text-emerald-800'
                              : isCurrent
                              ? 'font-semibold text-teal-900'
                              : 'text-slate-500'
                          }
                        >
                          {stage}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums">
                        {isCurrent ? (
                          <span className="font-semibold text-teal-700">Saat ini</span>
                        ) : timestamp ? (
                          <span className="text-slate-400">{timestamp}</span>
                        ) : isDone ? (
                          <span className="text-emerald-700">Selesai</span>
                        ) : (
                          <span className="text-slate-300">Menunggu</span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>

          {/* Customer */}
          <div>
            <p className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
              <User className="h-3.5 w-3.5" />
              Pelanggan
            </p>
            <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
              <div className="flex justify-between gap-2 sm:block">
                <dt className="text-slate-500">Nama</dt>
                <dd className="font-semibold text-slate-900">{order.customerName}</dd>
              </div>
              <div className="flex justify-between gap-2 sm:block">
                <dt className="text-slate-500">Nomor HP</dt>
                <dd className="font-mono text-slate-800 tabular-nums">
                  {customer?.phone || courierJob?.phone || '-'}
                </dd>
              </div>
              <div className="flex justify-between gap-2 sm:block">
                <dt className="text-slate-500">Tier Member</dt>
                <dd className="text-slate-800">{customer?.tier || 'Reguler'}</dd>
              </div>
              {customer && (
                <div className="flex justify-between gap-2 sm:block">
                  <dt className="text-slate-500">Kategori Pelanggan</dt>
                  <dd className="font-medium text-teal-800">
                    {customer.membershipCategory === 'kiloan'
                      ? 'Member Kiloan'
                      : customer.membershipCategory === 'saldo'
                      ? 'Member Top-Up Saldo'
                      : 'Reguler (Non-Member)'}
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-2 sm:block">
                <dt className="text-slate-500">Poin dari Nota Ini</dt>
                <dd className="font-mono font-semibold text-teal-700 tabular-nums">
                  +{order.pointsEarned.toLocaleString('id-ID')} poin
                </dd>
              </div>
            </dl>
          </div>

          {/* Service / Items */}
          <div className="border-t border-slate-100 pt-4">
            <p className="mb-2 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
              {isRetail ? 'Daftar Produk Retail' : 'Rincian Layanan'}
            </p>
            {isRetail ? (
              retailLines.length > 0 ? (
                <ul className="divide-y divide-slate-100 text-xs">
                  {retailLines.map((line, idx) => (
                    <li key={`${line}-${idx}`} className="py-1.5 font-medium text-slate-800">
                      {line}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-700">{order.serviceName}</p>
              )
            ) : (
              <dl className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                <div className="flex justify-between gap-2 sm:block">
                  <dt className="text-slate-500">Layanan / Program</dt>
                  <dd className="font-medium text-slate-900">{order.serviceName}</dd>
                </div>
                <div className="flex justify-between gap-2 sm:block">
                  <dt className="text-slate-500">Berat / Kapasitas</dt>
                  <dd className="font-mono text-slate-900 tabular-nums">
                    {order.weightKg > 0 ? `${order.weightKg.toFixed(1)} kg` : '-'}
                  </dd>
                </div>
                {order.machineId && (
                  <div className="flex justify-between gap-2 sm:block">
                    <dt className="text-slate-500">Mesin Terhubung</dt>
                    <dd className="font-mono font-semibold text-teal-700">
                      {order.machineId}
                      {machine ? ` — ${machine.name}` : ''}
                    </dd>
                  </div>
                )}
                {isPendingTrigger && (
                  <div className="flex justify-between gap-2 sm:block">
                    <dt className="text-slate-500">Status Pemicu</dt>
                    <dd className="font-mono font-medium text-amber-700">
                      Mengirim sinyal (1 dtk)...
                    </dd>
                  </div>
                )}
                {order.voucherCode && (
                  <div className="flex justify-between gap-2 sm:block">
                    <dt className="text-slate-500">Voucher Digunakan</dt>
                    <dd className="font-mono font-medium text-teal-700">{order.voucherCode}</dd>
                  </div>
                )}
              </dl>
            )}

            {(order.note || courierJob?.notes) && (
              <div className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <span className="font-medium text-slate-500">Catatan: </span>
                {order.note || courierJob?.notes}
              </div>
            )}
          </div>

          {/* Courier details if applicable */}
          {courierJob && (
            <div className="border-t border-slate-100 pt-4">
              <p className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                <MapPin className="h-3.5 w-3.5" />
                Pengantaran Kurir
              </p>
              <p className="text-xs text-slate-800">{courierJob.address}</p>
              <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                Jarak {courierJob.distanceKm.toFixed(1)} km · Jadwal {courierJob.scheduledTime} ·
                Estimasi awal {courierJob.estimatedWeightKg.toFixed(1)} kg
              </p>
            </div>
          )}

          {/* IoT Sync Log if applicable */}
          {iotLog && (
            <div className="border-t border-slate-100 pt-4">
              <p className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                <Cpu className="h-3.5 w-3.5" />
                Log Sinkronisasi Mesin IoT
              </p>
              <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                <div className="flex justify-between gap-2 sm:block">
                  <dt className="text-slate-500">Sumber Pemicu</dt>
                  <dd className="text-slate-900">{iotLog.source}</dd>
                </div>
                <div className="flex justify-between gap-2 sm:block">
                  <dt className="text-slate-500">Status Audit</dt>
                  <dd>{renderAuditBadge(iotLog)}</dd>
                </div>
                <div className="flex justify-between gap-2 sm:block">
                  <dt className="text-slate-500">Waktu Pemicu</dt>
                  <dd className="font-mono text-slate-800 tabular-nums">
                    {formatDateTime(iotLog.triggeredAt)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2 sm:block">
                  <dt className="text-slate-500">Durasi Siklus</dt>
                  <dd className="font-mono text-slate-800 tabular-nums">
                    {iotLog.durationMinutes} menit
                  </dd>
                </div>
                {!hideThermostat && machine?.type === 'dryer' && (
                  <div className="flex justify-between gap-2 sm:block">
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
              {iotLog.auditNote && (
                <p className="mt-2 text-xs text-slate-600">{iotLog.auditNote}</p>
              )}
            </div>
          )}

          {/* Payment Breakdown */}
          <div className="space-y-2 border-t border-dashed border-slate-300 pt-4 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Subtotal Reguler</span>
              <span className="font-mono text-slate-800 tabular-nums">
                {formatRupiah(order.subtotal)}
              </span>
            </div>
            {order.discount > 0 && order.paymentMethod !== 'Kuota Kiloan' && (
              <div className="flex justify-between text-teal-700">
                <span>
                  Diskon / Hemat{order.voucherCode ? ` (${order.voucherCode})` : ' Member'}
                </span>
                <span className="font-mono tabular-nums">-{formatRupiah(order.discount)}</span>
              </div>
            )}
            {order.quotaUsedKg && order.quotaUsedKg > 0 && (
              <div className="flex justify-between text-teal-700 font-medium">
                <span>Kuota Kiloan Terpakai</span>
                <span className="font-mono tabular-nums">-{order.quotaUsedKg.toFixed(1)} kg</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-slate-500">Metode Pembayaran</span>
              <span className="font-medium text-slate-900">
                {order.paymentMethod} ·{' '}
                <span className={order.paid ? 'text-emerald-700' : 'text-amber-700'}>
                  {order.paid ? 'Lunas' : 'Belum Lunas'}
                </span>
              </span>
            </div>
            <div className="flex items-baseline justify-between border-t border-slate-200 pt-3">
              <span className="text-sm font-semibold text-slate-900">Total Pembayaran</span>
              <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                {order.paymentMethod === 'Kuota Kiloan'
                  ? 'Rp0 (Kuota)'
                  : formatRupiah(order.total)}
              </span>
            </div>
          </div>

          {/* Cetak Pilihan untuk Produk & Customer + Barcode */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <p className="text-xs font-semibold text-slate-900">
              Cetak Nota &amp; Label Barcode Aplikasi
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Pilih jenis cetakan yang dibutuhkan. Keduanya dilengkapi barcode batang untuk memudahkan pemindaian dari aplikasi.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setPrintTarget('produk')}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 hover:border-teal-700 hover:bg-teal-50/50 hover:text-teal-900"
              >
                <Package className="h-4 w-4 text-teal-700" />
                Cetak untuk Produk
              </button>
              <button
                type="button"
                onClick={() => setPrintTarget('customer')}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 hover:border-teal-700 hover:bg-teal-50/50 hover:text-teal-900"
              >
                <Printer className="h-4 w-4 text-teal-700" />
                Cetak untuk Customer
              </button>
            </div>
          </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/70 px-6 py-3.5">
          {printTarget ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setPrintTarget(null);
                  setPrinterPanelOpen(false);
                  setPrintFeedback(null);
                }}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Kembali
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (connectedPrinterName && !printerPanelOpen) {
                      setPrinterPanelOpen(true);
                      void handleBluetoothPrint(false);
                    } else {
                      setPrinterPanelOpen((prev) => !prev);
                      setPrintFeedback(null);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Cetak {printTarget === 'produk' ? 'Label Produk' : 'Struk Customer'}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </>
          ) : (
            <div className="flex w-full flex-wrap items-center justify-end gap-2">
              {onAdvanceOrderStatus && nextStatus && (
                <button
                  type="button"
                  onClick={() => onAdvanceOrderStatus(order.id, nextStatus)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  Lanjut: {nextStatus}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Tutup
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
