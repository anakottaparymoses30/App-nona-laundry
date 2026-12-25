import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  Minus,
  Package,
  Play,
  Plus,
  Printer,
  QrCode,
  Scale,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Thermometer,
  UserCheck,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import {
  ALL_WORKFLOW_STAGES,
  DEFAULT_OWNER_QRIS,
  MACHINE_PROGRAMS,
  OWNER_STATIC_REGISTER_QR,
  RETAIL_PRODUCTS,
  SERVICE_CATEGORY_LABELS,
} from '../data/seedData';
import type {
  AppState,
  Customer,
  KasirCustomerInput,
  MemberProduct,
  MemberProductType,
  OrderStatus,
  PaymentMethod,
  ServiceId,
} from '../types/laundry';
import {
  calculateTransactionPoints,
  formatCountdown,
  formatDateTime,
  formatRupiah,
  getDryerThermostatTemp,
  getLast4Digits,
  getMembershipLabel,
  getNextOrderStatus,
  normalizePhoneDigits,
} from '../utils/format';
import { CameraBarcodeScanner } from './CameraBarcodeScanner';
import { PaymentSuccessAnimation } from './PaymentSuccessAnimation';
import { QrMatrix, StaticQrisCard } from './QrMatrix';
import { TransactionDetailModal } from './TransactionDetailModal';

export type KasirTab = 'pos' | 'daftar';
export type KasirPosMode = 'self_service' | 'drop_off' | 'retail' | 'member';
export type KasirDropOffCategory =
  | 'drop_off_self_service'
  | 'drop_off_kiloan'
  | 'drop_off_satuan';

interface KasirViewProps {
  state: AppState;
  activeTab: KasirTab;
  pendingTriggerMachineIds: string[];
  pendingTriggerOrderIds: string[];
  onCreatePosOrder: (payload: {
    customer: KasirCustomerInput;
    serviceId: ServiceId | string;
    weightKg: number;
    qty?: number;
    machineId: string;
    paymentMethod: PaymentMethod;
    voucherId?: string;
    note?: string;
  }) => string | undefined;
  onCreateSelfServicePosOrder: (payload: {
    customer: KasirCustomerInput;
    serviceId?: string;
    machineId: string;
    programName: string;
    durationMinutes: number;
    regularPrice: number;
    memberPrice: number;
    paymentMethod: PaymentMethod;
    voucherId?: string;
  }) => string | undefined;
  onCreateRetailOrder: (payload: {
    customer: KasirCustomerInput;
    items: Array<{ productId: string; name: string; price: number; qty: number }>;
    paymentMethod: PaymentMethod;
  }) => string | undefined;
  onProcessMemberTopup: (payload: {
    existingCustomerId?: string;
    memberCode?: string;
    name: string;
    phone: string;
    address?: string;
    memberProduct: MemberProduct;
    paymentMethod: 'Tunai' | 'QRIS';
  }) => { customer: Customer; amountPaid: number; description: string } | null;
  onAdvanceOrderStatus: (orderId: string, nextStatus: OrderStatus) => void;
}

export function KasirView({
  state,
  activeTab,
  pendingTriggerMachineIds = [],
  pendingTriggerOrderIds = [],
  onCreatePosOrder,
  onCreateSelfServicePosOrder,
  onCreateRetailOrder,
  onProcessMemberTopup,
  onAdvanceOrderStatus,
}: KasirViewProps) {
  const [posMode, setPosMode] = useState<KasirPosMode | null>(null);

  // Shared transaction state
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [customerNameInput, setCustomerNameInput] = useState('');
  const [customerPhoneInput, setCustomerPhoneInput] = useState('');
  const [dismissedMatchKey, setDismissedMatchKey] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('QRIS');
  const [selectedVoucherId, setSelectedVoucherId] = useState('');
  const [orderNote, setOrderNote] = useState('');

  // Drop Off state
  const [dropOffCategory, setDropOffCategory] = useState<KasirDropOffCategory>('drop_off_kiloan');
  const [serviceId, setServiceId] = useState<string>('cuci_kering_lipat');
  const [weightKg, setWeightKg] = useState('4.5');
  const [dropOffQty, setDropOffQty] = useState(1);

  // Self Service state
  const [selfServiceId, setSelfServiceId] = useState<string>('self_wash');
  const [selectedProgramId, setSelectedProgramId] = useState('');
  const [selfVisibleByService, setSelfVisibleByService] = useState<Record<string, string[]>>({});
  const [selfMachinePopupOpen, setSelfMachinePopupOpen] = useState(false);
  const [selfPopupSelection, setSelfPopupSelection] = useState<string[]>([]);

  // Retail cart state
  const [cart, setCart] = useState<Record<string, number>>({});

  // Member & Top-up POS state
  const [memberStep, setMemberStep] = useState<'entry' | 'topup_form' | 'payment' | 'success'>('entry');
  const [memberCodeInput, setMemberCodeInput] = useState('');
  const [memberNameInput, setMemberNameInput] = useState('');
  const [memberPhoneInput, setMemberPhoneInput] = useState('');
  const [memberAddressInput, setMemberAddressInput] = useState('');
  const [memberMatchedCustomerId, setMemberMatchedCustomerId] = useState<string | null>(null);
  const [selectedMemberProductId, setSelectedMemberProductId] = useState('');
  const [memberPackagePopupOpen, setMemberPackagePopupOpen] = useState(false);
  const [memberPackageTab, setMemberPackageTab] = useState<MemberProductType>('member_saldo');
  const [memberPaymentChoice, setMemberPaymentChoice] = useState<'Tunai' | 'QRIS'>('Tunai');
  const [memberScannerOpen, setMemberScannerOpen] = useState(false);
  const [memberScanNotice, setMemberScanNotice] = useState('');
  const [memberSuccessSummary, setMemberSuccessSummary] = useState<{
    amountPaid: number;
    customerName: string;
    description: string;
  } | null>(null);
  const memberSuccessTimerRef = useRef<number | null>(null);

  // Order list filters, post-submit shortcut & detail modal
  const [orderQuery, setOrderQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'semua' | OrderStatus>('semua');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [lastCreatedOrderId, setLastCreatedOrderId] = useState<string | null>(null);

  const lastCreatedOrder = lastCreatedOrderId
    ? state.orders.find((o) => o.id === lastCreatedOrderId) || null
    : null;

  useEffect(() => {
    return () => {
      if (memberSuccessTimerRef.current !== null) {
        window.clearTimeout(memberSuccessTimerRef.current);
      }
    };
  }, []);

  const selectedMemberProduct =
    state.memberProducts.find((p) => p.id === selectedMemberProductId) || null;
  const memberPhoneDigits = normalizePhoneDigits(memberPhoneInput);
  const memberNameQuery = memberNameInput.trim().toLowerCase();
  const memberCodeQuery = memberCodeInput.trim().toLowerCase();
  const memberMatches = useMemo(() => {
    if (memberMatchedCustomerId) return [];
    if (!memberNameQuery && memberPhoneDigits.length < 2 && memberCodeQuery.length < 2) {
      return [];
    }
    return state.customers.filter((c) => {
      const matchName = memberNameQuery.length >= 1 && c.name.toLowerCase().includes(memberNameQuery);
      const matchUsername =
        memberNameQuery.length >= 2 && (c.username || '').toLowerCase().includes(memberNameQuery);
      const normPhone = normalizePhoneDigits(c.phone);
      const matchPhone =
        memberPhoneDigits.length >= 2 &&
        (normPhone === memberPhoneDigits ||
          normPhone.includes(memberPhoneDigits) ||
          getLast4Digits(c.phone) === memberPhoneDigits);
      const matchCode =
        memberCodeQuery.length >= 2 && (c.memberCode || '').toLowerCase().includes(memberCodeQuery);
      return matchName || matchUsername || matchPhone || matchCode;
    });
  }, [memberMatchedCustomerId, memberNameQuery, memberPhoneDigits, memberCodeQuery, state.customers]);
  const isMemberFormValid =
    Boolean(selectedMemberProduct) &&
    (Boolean(memberMatchedCustomerId) ||
      (memberNameInput.trim().length >= 2 && memberPhoneDigits.length >= 8));

  const fillMemberFromCustomer = (c: Customer) => {
    setMemberMatchedCustomerId(c.id);
    setMemberCodeInput(c.memberCode || '');
    setMemberNameInput(c.name);
    setMemberPhoneInput(c.phone);
    setMemberAddressInput(c.address || '');
  };

  const handleMemberCodeChange = (raw: string) => {
    setMemberCodeInput(raw);
    const cleaned = raw.trim().replace(/^(?:kilosync|nonalaundry):member:/i, '').toUpperCase();
    const match = state.customers.find(
      (c) => (c.memberCode || '').toUpperCase() === cleaned
    );
    if (match) {
      fillMemberFromCustomer(match);
      setMemberScanNotice(`Member ditemukan: ${match.name} (${match.memberCode})`);
    } else if (memberMatchedCustomerId) {
      setMemberMatchedCustomerId(null);
      setMemberScanNotice('');
    }
  };

  const handleMemberCameraDetected = (rawCode: string) => {
    const trimmed = rawCode.trim();
    const extracted = trimmed.replace(/^(?:kilosync|nonalaundry):member:/i, '').trim().toUpperCase();
    setMemberScannerOpen(false);
    setMemberCodeInput(extracted);
    const match = state.customers.find(
      (c) => (c.memberCode || '').toUpperCase() === extracted
    );
    if (match) {
      fillMemberFromCustomer(match);
      setMemberScanNotice(`QR Member terbaca: ${match.name} (${match.memberCode})`);
    } else {
      setMemberMatchedCustomerId(null);
      setMemberScanNotice(
        `Kode Member ${extracted} terbaca. Lengkapi Nama, No. Telp & Alamat pelanggan.`
      );
    }
  };

  const completeMemberPayment = (method: 'Tunai' | 'QRIS') => {
    if (!selectedMemberProduct || !isMemberFormValid) return;
    const result = onProcessMemberTopup({
      existingCustomerId: memberMatchedCustomerId || undefined,
      memberCode: memberCodeInput.trim().toUpperCase() || undefined,
      name: memberNameInput.trim(),
      phone: memberPhoneInput.trim(),
      address: memberAddressInput.trim(),
      memberProduct: selectedMemberProduct,
      paymentMethod: method,
    });
    if (!result) return;
    setMemberSuccessSummary({
      amountPaid: result.amountPaid,
      customerName: result.customer.name,
      description: result.description,
    });
    setMemberStep('success');
    if (memberSuccessTimerRef.current !== null) {
      window.clearTimeout(memberSuccessTimerRef.current);
    }
    memberSuccessTimerRef.current = window.setTimeout(() => {
      setPosMode(null);
      setMemberStep('entry');
      setMemberSuccessSummary(null);
    }, 2800);
  };

  const availableMachines = useMemo(
    () =>
      state.machines.filter(
        (m) => m.status === 'tersedia' && !pendingTriggerMachineIds.includes(m.id)
      ),
    [state.machines, pendingTriggerMachineIds]
  );

  // --- Services by category ---
  const selfServices = state.services.filter((s) => s.category === 'self_service');
  const activeSelfService =
    selfServices.find((s) => s.id === selfServiceId) || selfServices[0] || null;

  const dropOffServices = state.services.filter((s) => s.category === dropOffCategory);
  const dropOffService =
    dropOffServices.find((s) => s.id === serviceId) || dropOffServices[0] || state.services[0];

  const selfCategoryMachines = useMemo(() => {
    if (!activeSelfService) return state.machines;
    if (activeSelfService.allowedMachineIds && activeSelfService.allowedMachineIds.length > 0) {
      return state.machines.filter((m) => activeSelfService.allowedMachineIds.includes(m.id));
    }
    return state.machines.filter((m) => m.type === activeSelfService.defaultMachineType);
  }, [activeSelfService, state.machines]);

  const selfDisplayedMachineIds = useMemo(() => {
    if (!activeSelfService) return selfCategoryMachines.map((m) => m.id);
    const custom = selfVisibleByService[activeSelfService.id];
    if (custom !== undefined) return custom;
    return selfCategoryMachines.map((m) => m.id);
  }, [activeSelfService, selfVisibleByService, selfCategoryMachines]);

  const selfDisplayedMachines = useMemo(
    () => selfCategoryMachines.filter((m) => selfDisplayedMachineIds.includes(m.id)),
    [selfCategoryMachines, selfDisplayedMachineIds]
  );

  const selfAvailableMachines = useMemo(
    () =>
      selfDisplayedMachines.filter(
        (m) => m.status === 'tersedia' && !pendingTriggerMachineIds.includes(m.id)
      ),
    [selfDisplayedMachines, pendingTriggerMachineIds]
  );

  const dropOffAvailableMachines = useMemo(() => {
    if (!dropOffService) return availableMachines;
    if (dropOffService.allowedMachineIds && dropOffService.allowedMachineIds.length > 0) {
      return availableMachines.filter((m) => dropOffService.allowedMachineIds.includes(m.id));
    }
    return [];
  }, [dropOffService, availableMachines]);

  const activeModeMachines =
    posMode === 'self_service' ? selfAvailableMachines : dropOffAvailableMachines;

  const [selectedMachineId, setSelectedMachineId] = useState(
    () => state.machines.find((m) => m.status === 'tersedia')?.id || ''
  );

  const effectiveMachineId = activeModeMachines.some((m) => m.id === selectedMachineId)
    ? selectedMachineId
    : activeModeMachines[0]?.id || '';
  const selectedMachine = activeModeMachines.find((m) => m.id === effectiveMachineId) || null;

  const customer = selectedCustomerId
    ? state.customers.find((c) => c.id === selectedCustomerId) || null
    : null;
  const nameQuery = customerNameInput.trim().toLowerCase();
  const phoneDigits = normalizePhoneDigits(customerPhoneInput);
  const phoneMatches = useMemo(() => {
    if (customer) return [];
    const qName = nameQuery;
    const qPhone = phoneDigits;
    if (!qName && qPhone.length < 2) return [];
    return state.customers.filter((c) => {
      const matchName = qName.length >= 1 && c.name.toLowerCase().includes(qName);
      const matchUsername = qName.length >= 2 && (c.username || '').toLowerCase().includes(qName);
      const matchCode = qName.length >= 2 && (c.memberCode || '').toLowerCase().includes(qName);
      const normPhone = normalizePhoneDigits(c.phone);
      const matchPhone =
        qPhone.length >= 2 &&
        (normPhone === qPhone || normPhone.includes(qPhone) || getLast4Digits(c.phone) === qPhone);
      return matchName || matchUsername || matchCode || matchPhone;
    });
  }, [customer, nameQuery, phoneDigits, state.customers]);

  const isNewCustomerValid =
    !customer && customerNameInput.trim().length >= 2 && phoneDigits.length >= 8;
  const isCustomerReady = Boolean(customer) || isNewCustomerValid;
  const displayCustomerName = customer ? customer.name : customerNameInput.trim() || '-';
  const displayCustomerPhone = customer ? customer.phone : customerPhoneInput.trim() || '-';

  // Eligibility rules for dual membership categories:
  // - Dompet Saldo: usable for self_service & drop_off_self_service
  // - Kuota Kiloan: usable for drop_off_kiloan
  const canUseDompetSaldo =
    posMode === 'self_service' ||
    (posMode === 'drop_off' && dropOffCategory === 'drop_off_self_service');
  const canUseKuotaKiloan =
    posMode === 'drop_off' && dropOffCategory === 'drop_off_kiloan';

  const effectivePaymentMethod: PaymentMethod = (() => {
    if (paymentMethod === 'Dompet Saldo' && (!customer || !canUseDompetSaldo)) return 'QRIS';
    if (paymentMethod === 'Kuota Kiloan' && (!customer || !canUseKuotaKiloan)) return 'QRIS';
    return paymentMethod;
  })();

  const usableVouchers = customer ? customer.vouchers.filter((v) => !v.used) : [];
  const isMemberRate = Boolean(customer) && effectivePaymentMethod === 'Dompet Saldo';

  // --- Drop Off calculations ---
  const isKiloanUnit = dropOffService?.unit === 'kg';
  const numericWeight = Math.max(0.5, Number.parseFloat(weightKg) || 0);
  const effectiveQty = isKiloanUnit ? numericWeight : Math.max(1, dropOffQty);
  const dropOffVoucher =
    effectivePaymentMethod === 'Kuota Kiloan'
      ? undefined
      : usableVouchers.find((v) => v.id === selectedVoucherId);
  const dropOffSubtotal = Math.round(effectiveQty * (dropOffService?.regularRate || 0));
  const dropOffMemberDiscount =
    isMemberRate && dropOffService
      ? Math.round(effectiveQty * (dropOffService.regularRate - dropOffService.memberRate))
      : 0;
  const dropOffVoucherDiscount = dropOffVoucher
    ? Math.min(dropOffSubtotal - dropOffMemberDiscount, dropOffVoucher.discountAmount)
    : 0;
  const dropOffTotal =
    effectivePaymentMethod === 'Kuota Kiloan'
      ? 0
      : Math.max(0, dropOffSubtotal - dropOffMemberDiscount - dropOffVoucherDiscount);
  const dropOffEffectiveMethod: PaymentMethod = dropOffVoucher
    ? 'Voucher'
    : effectivePaymentMethod;
  const dropOffPoints = calculateTransactionPoints(dropOffTotal, dropOffEffectiveMethod);
  const dropOffInsufficient =
    effectivePaymentMethod === 'Dompet Saldo' && customer
      ? customer.balance < dropOffTotal
      : effectivePaymentMethod === 'Kuota Kiloan' && customer
      ? (customer.kiloanQuotaKg || 0) < numericWeight
      : false;

  // --- Self Service calculations ---
  const machinePrograms = selectedMachine
    ? MACHINE_PROGRAMS.filter((p) => p.machineType === selectedMachine.type)
    : [];
  const activeProgram =
    machinePrograms.find((p) => p.id === selectedProgramId) ||
    machinePrograms[1] ||
    machinePrograms[0] ||
    null;
  const selfEligibleVouchers = selectedMachine
    ? usableVouchers.filter((v) =>
        selectedMachine.type === 'washer'
          ? v.type === 'gratis_cuci' || v.type === 'diskon_nominal'
          : v.type === 'gratis_kering' || v.type === 'diskon_nominal'
      )
    : [];
  const selfVoucher = selfEligibleVouchers.find((v) => v.id === selectedVoucherId);
  const selfBaseRegular = activeProgram?.regularPrice ?? activeSelfService?.regularRate ?? 0;
  const selfBaseMember = activeProgram?.memberPrice ?? activeSelfService?.memberRate ?? 0;
  const selfDiscount = selfVoucher
    ? Math.min(selfBaseRegular, selfVoucher.discountAmount)
    : isMemberRate
    ? Math.max(0, selfBaseRegular - selfBaseMember)
    : 0;
  const selfTotal = Math.max(0, selfBaseRegular - selfDiscount);
  const selfEffectiveMethod: PaymentMethod = selfVoucher ? 'Voucher' : effectivePaymentMethod;
  const selfPoints = calculateTransactionPoints(selfTotal, selfEffectiveMethod);
  const selfInsufficient =
    effectivePaymentMethod === 'Dompet Saldo' && customer ? customer.balance < selfTotal : false;

  // --- Retail calculations ---
  const cartItems = useMemo(() => {
    return RETAIL_PRODUCTS.filter((p) => (cart[p.id] || 0) > 0).map((p) => ({
      productId: p.id,
      name: p.name,
      price: p.price,
      qty: cart[p.id] || 0,
      lineTotal: p.price * (cart[p.id] || 0),
    }));
  }, [cart]);
  const retailTotal = cartItems.reduce((sum, item) => sum + item.lineTotal, 0);
  const retailQtyTotal = cartItems.reduce((sum, item) => sum + item.qty, 0);
  const retailPoints = calculateTransactionPoints(retailTotal, effectivePaymentMethod);
  const retailInsufficient = false;

  const updateCartQty = (productId: string, delta: number, maxStock: number) => {
    setCart((prev) => {
      const next = Math.min(maxStock, Math.max(0, (prev[productId] || 0) + delta));
      return { ...prev, [productId]: next };
    });
  };

  const selectExistingCustomer = (c: Customer) => {
    setSelectedCustomerId(c.id);
    setCustomerNameInput(c.name);
    setCustomerPhoneInput(c.phone);
    setDismissedMatchKey('');
    setSelectedVoucherId('');
    if (posMode === 'drop_off' && dropOffCategory === 'drop_off_kiloan' && c.membershipCategory === 'kiloan') {
      setPaymentMethod('Kuota Kiloan');
    } else if (
      (posMode === 'self_service' || (posMode === 'drop_off' && dropOffCategory === 'drop_off_self_service')) &&
      c.membershipCategory === 'saldo'
    ) {
      setPaymentMethod('Dompet Saldo');
    }
  };

  const clearCustomer = (keepInputs = false) => {
    if (keepInputs && phoneDigits.length >= 4) {
      setDismissedMatchKey(phoneDigits);
    } else {
      setDismissedMatchKey('');
    }
    setSelectedCustomerId(null);
    setSelectedVoucherId('');
    if (!keepInputs) {
      setCustomerNameInput('');
      setCustomerPhoneInput('');
    }
    if (paymentMethod === 'Dompet Saldo' || paymentMethod === 'Kuota Kiloan') {
      setPaymentMethod('QRIS');
    }
  };

  const handleCustomerNameChange = (value: string) => {
    setCustomerNameInput(value);
    if (selectedCustomerId) {
      setSelectedCustomerId(null);
      setSelectedVoucherId('');
      if (paymentMethod === 'Dompet Saldo') setPaymentMethod('QRIS');
    }
  };

  const handleCustomerPhoneChange = (value: string) => {
    setCustomerPhoneInput(value);
    if (selectedCustomerId) {
      setSelectedCustomerId(null);
      setSelectedVoucherId('');
      if (paymentMethod === 'Dompet Saldo') setPaymentMethod('QRIS');
    }

    const digits = normalizePhoneDigits(value);
    if (digits.length < 4) {
      setDismissedMatchKey('');
      return;
    }

    if (digits.length === 4 && !digits.startsWith('08') && dismissedMatchKey !== digits) {
      const exactLast4 = state.customers.filter((c) => getLast4Digits(c.phone) === digits);
      if (exactLast4.length === 1) {
        selectExistingCustomer(exactLast4[0]);
      }
      return;
    }

    if (digits.length >= 10) {
      const exactFull = state.customers.find((c) => normalizePhoneDigits(c.phone) === digits);
      if (exactFull) {
        selectExistingCustomer(exactFull);
      }
    }
  };

  const buildCustomerPayload = (): KasirCustomerInput | null => {
    if (customer) {
      return { existingCustomerId: customer.id };
    }
    if (isNewCustomerValid) {
      return {
        name: customerNameInput.trim(),
        phone: customerPhoneInput.trim(),
      };
    }
    return null;
  };

  const resetAfterSubmit = () => {
    setSelectedVoucherId('');
    setOrderNote('');
    clearCustomer(false);
    setPosMode(null);
  };

  const openMode = (mode: KasirPosMode) => {
    if (memberSuccessTimerRef.current !== null) {
      window.clearTimeout(memberSuccessTimerRef.current);
      memberSuccessTimerRef.current = null;
    }
    setPosMode(mode);
    setSelectedVoucherId('');
    setOrderNote('');
    if (mode === 'member') {
      setMemberStep('entry');
      setMemberCodeInput('');
      setMemberNameInput('');
      setMemberPhoneInput('');
      setMemberAddressInput('');
      setMemberMatchedCustomerId(null);
      setSelectedMemberProductId('');
      setMemberPackagePopupOpen(false);
      setMemberPackageTab('member_saldo');
      setMemberPaymentChoice('Tunai');
      setMemberScannerOpen(false);
      setMemberScanNotice('');
      setMemberSuccessSummary(null);
    }
  };

  const openSelfMachinePopup = () => {
    setSelfPopupSelection([...selfDisplayedMachineIds]);
    setSelfMachinePopupOpen(true);
  };

  const toggleSelfPopupMachine = (machineId: string) => {
    setSelfPopupSelection((prev) =>
      prev.includes(machineId) ? prev.filter((id) => id !== machineId) : [...prev, machineId]
    );
  };

  const applySelfMachinePopup = () => {
    if (activeSelfService) {
      setSelfVisibleByService((prev) => ({
        ...prev,
        [activeSelfService.id]: [...selfPopupSelection],
      }));
    }
    setSelfMachinePopupOpen(false);
  };

  const pickSelfMachineFromPopup = (machineId: string) => {
    if (activeSelfService) {
      setSelfVisibleByService((prev) => {
        const current = prev[activeSelfService.id] ?? selfDisplayedMachineIds;
        const next = current.includes(machineId) ? current : [...current, machineId];
        return { ...prev, [activeSelfService.id]: next };
      });
    }
    setSelectedMachineId(machineId);
    setSelectedProgramId('');
    setSelectedVoucherId('');
    setSelfMachinePopupOpen(false);
  };

  const handleSubmitDropOff = (e: React.FormEvent) => {
    e.preventDefault();
    const customerPayload = buildCustomerPayload();
    if (!customerPayload || !dropOffService || dropOffInsufficient) return;
    if (dropOffService.allowedMachineIds.length > 0 && !effectiveMachineId) return;
    const createdId = onCreatePosOrder({
      customer: customerPayload,
      serviceId: dropOffService.id,
      weightKg: isKiloanUnit ? numericWeight : 0,
      qty: isKiloanUnit ? undefined : effectiveQty,
      machineId: effectiveMachineId,
      paymentMethod: effectivePaymentMethod,
      voucherId: dropOffVoucher?.id,
      note: orderNote.trim() || undefined,
    });
    if (!createdId) return;
    setLastCreatedOrderId(createdId);
    setDropOffQty(1);
    resetAfterSubmit();
  };

  const handleSubmitSelfService = (e: React.FormEvent) => {
    e.preventDefault();
    const customerPayload = buildCustomerPayload();
    if (!customerPayload || !selectedMachine || !activeProgram || selfInsufficient) return;
    const createdId = onCreateSelfServicePosOrder({
      customer: customerPayload,
      serviceId: activeSelfService?.id,
      machineId: selectedMachine.id,
      programName: activeProgram.name,
      durationMinutes: activeProgram.durationMinutes,
      regularPrice: selfBaseRegular,
      memberPrice: selfBaseMember,
      paymentMethod: selfVoucher ? 'Voucher' : effectivePaymentMethod,
      voucherId: selfVoucher?.id,
    });
    if (!createdId) return;
    setLastCreatedOrderId(createdId);
    resetAfterSubmit();
  };

  const handleSubmitRetail = (e: React.FormEvent) => {
    e.preventDefault();
    const customerPayload = buildCustomerPayload();
    if (!customerPayload || cartItems.length === 0 || retailInsufficient) return;
    const createdId = onCreateRetailOrder({
      customer: customerPayload,
      items: cartItems.map((i) => ({
        productId: i.productId,
        name: i.name,
        price: i.price,
        qty: i.qty,
      })),
      paymentMethod: effectivePaymentMethod,
    });
    if (!createdId) return;
    setLastCreatedOrderId(createdId);
    setCart({});
    resetAfterSubmit();
  };

  const filteredOrders = useMemo(() => {
    const raw = orderQuery.trim().toLowerCase();
    const q = raw.replace(/^(?:kilosync|nonalaundry):(prd:|cst:)?/i, '');
    return state.orders.filter((order) => {
      if (statusFilter !== 'semua' && order.status !== statusFilter) return false;
      if (!q) return true;
      return (
        order.invoiceNo.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        (order.machineId || '').toLowerCase().includes(q) ||
        (order.itemsSummary || '').toLowerCase().includes(q)
      );
    });
  }, [state.orders, orderQuery, statusFilter]);

  const barcodeExactMatch = useMemo(() => {
    const cleaned = orderQuery
      .trim()
      .replace(/^(?:kilosync|nonalaundry):(prd:|cst:)?/i, '')
      .toUpperCase();
    if (!cleaned) return null;
    return state.orders.find((o) => o.invoiceNo.toUpperCase() === cleaned) || null;
  }, [orderQuery, state.orders]);

  const renderNotaPrinterButton = () => (
    <button
      type="button"
      disabled={!lastCreatedOrder}
      onClick={() => {
        if (lastCreatedOrder) setSelectedOrderId(lastCreatedOrder.id);
      }}
      title={
        lastCreatedOrder
          ? `Lihat detail & cetak barcode untuk ${lastCreatedOrder.invoiceNo}`
          : 'Buat transaksi terlebih dahulu untuk mencetak nota & barcode'
      }
      aria-label="Cetak detail nota dan barcode"
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
        lastCreatedOrder
          ? 'border-teal-700 bg-teal-50 text-teal-800 hover:bg-teal-100 cursor-pointer'
          : 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
      }`}
    >
      <Printer className="h-4 w-4" />
      {lastCreatedOrder && <span className="font-mono text-[11px]">{lastCreatedOrder.invoiceNo}</span>}
    </button>
  );

  const renderLastOrderBanner = () => {
    if (!lastCreatedOrder) return null;
    return (
      <div className="mt-4 flex items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2.5 text-xs text-teal-950">
        <div className="min-w-0">
          <p className="font-semibold truncate">
            Nota {lastCreatedOrder.invoiceNo} berhasil dibuat
          </p>
          <p className="text-[11px] text-teal-800">
            Tekan ikon printer untuk detail &amp; cetak barcode Produk / Customer.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSelectedOrderId(lastCreatedOrder.id)}
          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800"
        >
          <Printer className="h-3.5 w-3.5" />
          Detail &amp; Cetak
        </button>
      </div>
    );
  };

  const renderCustomerPicker = () => (
    <div className="space-y-2.5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="pos-customer-name"
            className="mb-1.5 block text-xs font-medium text-slate-700"
          >
            Nama Pelanggan
          </label>
          <input
            id="pos-customer-name"
            type="text"
            value={customerNameInput}
            onChange={(e) => handleCustomerNameChange(e.target.value)}
            placeholder="Ketik nama pelanggan..."
            autoComplete="off"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="pos-customer-phone"
            className="mb-1.5 block text-xs font-medium text-slate-700"
          >
            Nomor HP (atau 4 digit terakhir)
          </label>
          <div className="relative">
            <input
              id="pos-customer-phone"
              type="tel"
              value={customerPhoneInput}
              onChange={(e) => handleCustomerPhoneChange(e.target.value)}
              placeholder="Contoh: 1920 atau 0812..."
              autoComplete="off"
              className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pr-9 pl-3 font-mono text-sm text-slate-900 tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
            />
            {(customerNameInput || customerPhoneInput) && (
              <button
                type="button"
                onClick={() => clearCustomer(false)}
                aria-label="Hapus data pelanggan"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {customer ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-teal-800">
          <p className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
            <UserCheck className="h-3.5 w-3.5 shrink-0 text-teal-700" />
            <span className="font-medium">{getMembershipLabel(customer.membershipCategory)}</span>
            <span className="text-slate-400">·</span>
            <span className="text-slate-600">
              Saldo{' '}
              <span className="font-mono font-medium text-slate-900">
                {formatRupiah(customer.balance)}
              </span>{' '}
              · Kuota{' '}
              <span className="font-mono font-semibold text-teal-800">
                {(customer.kiloanQuotaKg || 0).toFixed(1)} kg
              </span>{' '}
              · {customer.points.toLocaleString('id-ID')} poin
            </span>
          </p>
          <button
            type="button"
            onClick={() => clearCustomer(false)}
            className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline whitespace-nowrap"
          >
            Ganti / Pelanggan Baru
          </button>
        </div>
      ) : phoneMatches.length > 0 ? (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-teal-200 bg-teal-50/40">
          <p className="px-3 py-1.5 text-[11px] font-medium text-teal-800">
            Cocok dengan database pelanggan Owner (klik untuk pilih):
          </p>
          {phoneMatches.map((match) => (
            <button
              key={match.id}
              type="button"
              onClick={() => selectExistingCustomer(match)}
              className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors hover:bg-teal-50"
            >
              <span className="min-w-0">
                <span className="font-semibold text-slate-900">{match.name}</span>
                {match.memberCode && (
                  <span className="ml-1.5 font-mono text-[11px] text-teal-700">{match.memberCode}</span>
                )}
                <span className="ml-2 font-mono text-slate-600 tabular-nums">{match.phone}</span>
              </span>
              <span className="shrink-0 font-mono text-[11px] text-teal-700 tabular-nums">
                {match.membershipCategory === 'kiloan'
                  ? `Kuota ${(match.kiloanQuotaKg || 0).toFixed(1)} kg`
                  : match.membershipCategory === 'saldo'
                  ? `Saldo ${formatRupiah(match.balance)}`
                  : 'Reguler'}{' '}
                · {match.points.toLocaleString('id-ID')} poin
              </span>
            </button>
          ))}
        </div>
      ) : isNewCustomerValid ? (
        <p className="inline-flex items-center gap-1.5 text-xs text-slate-600">
          <UserPlus className="h-3.5 w-3.5 shrink-0 text-teal-700" />
          Pelanggan baru — data nama &amp; nomor otomatis tersimpan di akun Owner setelah nota dibuat.
        </p>
      ) : (
        <p className="text-xs text-slate-500">
          Pelanggan lama: cukup ketik 4 digit terakhir nomor HP. Pelanggan baru: isi nama &amp; nomor HP lengkap.
        </p>
      )}
    </div>
  );

  const renderPaymentSelector = (insufficient: boolean) => {
    const methods: PaymentMethod[] = canUseKuotaKiloan
      ? ['Kuota Kiloan', 'QRIS', 'Tunai']
      : canUseDompetSaldo
      ? ['Dompet Saldo', 'QRIS', 'Tunai']
      : ['QRIS', 'Tunai'];
    return (
      <div>
        <span className="mb-1.5 block text-xs font-medium text-slate-700">
          Metode Pembayaran
        </span>
        <div className={`grid gap-2 ${methods.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {methods.map((method) => {
            const disabled =
              (method === 'Dompet Saldo' && (!customer || !canUseDompetSaldo)) ||
              (method === 'Kuota Kiloan' && (!customer || !canUseKuotaKiloan));
            const active = effectivePaymentMethod === method;
            return (
              <button
                key={method}
                type="button"
                disabled={disabled}
                onClick={() => setPaymentMethod(method)}
                className={`rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : disabled
                    ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {method}
              </button>
            );
          })}
        </div>
        {!customer && canUseDompetSaldo && (
          <p className="mt-1.5 text-xs text-slate-500">
            Dompet Saldo tersedia khusus member Top-Up Saldo untuk Self Service &amp; Drop Off Self Service.
          </p>
        )}
        {!customer && canUseKuotaKiloan && (
          <p className="mt-1.5 text-xs text-slate-500">
            Kuota Kiloan tersedia khusus Member Kiloan terdaftar (paket kg).
          </p>
        )}
        {customer && effectivePaymentMethod === 'Dompet Saldo' && (
          <p className="mt-1.5 text-xs text-teal-700">
            Tarif hemat member aktif otomatis saat membayar dengan Dompet Saldo.
          </p>
        )}
        {customer && effectivePaymentMethod === 'Kuota Kiloan' && !insufficient && (
          <p className="mt-1.5 text-xs text-teal-700 tabular-nums">
            Transaksi ini memotong {numericWeight.toFixed(1)} kg dari kuota member (sisa{' '}
            {((customer.kiloanQuotaKg || 0) - numericWeight).toFixed(1)} kg).
          </p>
        )}
        {insufficient && (
          <p className="mt-1.5 text-xs font-medium text-red-700">
            {effectivePaymentMethod === 'Kuota Kiloan'
              ? `Kuota kiloan tidak mencukupi (sisa ${(customer?.kiloanQuotaKg || 0).toFixed(1)} kg). Pilih QRIS/Tunai atau isi paket kuota.`
              : 'Saldo member tidak mencukupi. Gunakan QRIS/Tunai atau minta customer top-up.'}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {activeTab === 'pos' && posMode === null && (
        <section className="space-y-5">
          <div className="rounded-xl border border-white/40 bg-white/50 px-5 py-4 shadow-md backdrop-blur-md">
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              Pilih Jenis Transaksi
            </h2>
            <p className="mt-1 text-sm text-slate-700">
              Pilih kategori layanan untuk mulai membuat nota di kasir.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <button
              type="button"
              onClick={() => openMode('self_service')}
              className="group flex flex-col justify-between rounded-xl border border-white/40 bg-white/52 p-6 text-left shadow-lg backdrop-blur-md transition-colors hover:border-teal-600/70 hover:bg-white/70"
            >
              <div>
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/50 bg-white/60 text-slate-800 transition-colors group-hover:border-teal-300 group-hover:bg-teal-50/80 group-hover:text-teal-700">
                  <QrCode className="h-5 w-5" />
                </div>
                <h3 className="mt-5 text-lg font-semibold text-slate-900">Self Service</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                  Transaksi cuci atau kering mandiri per siklus. Pilih mesin dan program, mesin menyala otomatis 1 detik setelah nota dibuat.
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between border-t border-white/35 pt-4 text-xs">
                <span className="font-mono font-medium text-teal-800 tabular-nums">
                  {availableMachines.length} mesin tersedia
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-slate-900 group-hover:text-teal-800">
                  Pilih
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => openMode('drop_off')}
              className="group flex flex-col justify-between rounded-xl border border-white/40 bg-white/52 p-6 text-left shadow-lg backdrop-blur-md transition-colors hover:border-teal-600/70 hover:bg-white/70"
            >
              <div>
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/50 bg-white/60 text-slate-800 transition-colors group-hover:border-teal-300 group-hover:bg-teal-50/80 group-hover:text-teal-700">
                  <Scale className="h-5 w-5" />
                </div>
                <h3 className="mt-5 text-lg font-semibold text-slate-900">Drop Off</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                  Laundry titip dengan 3 pilihan: Drop Off Self Service, Kiloan (bisa potong kuota member), dan Satuan per pcs.
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between border-t border-white/35 pt-4 text-xs">
                <span className="font-mono font-medium text-slate-800 tabular-nums">
                  Mulai Rp6.000/kg
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-slate-900 group-hover:text-teal-800">
                  Pilih
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => openMode('retail')}
              className="group flex flex-col justify-between rounded-xl border border-white/40 bg-white/52 p-6 text-left shadow-lg backdrop-blur-md transition-colors hover:border-teal-600/70 hover:bg-white/70"
            >
              <div>
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/50 bg-white/60 text-slate-800 transition-colors group-hover:border-teal-300 group-hover:bg-teal-50/80 group-hover:text-teal-700">
                  <ShoppingBag className="h-5 w-5" />
                </div>
                <h3 className="mt-5 text-lg font-semibold text-slate-900">Retail</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                  Penjualan deterjen, pewangi, penghilang noda, dan tas laundry langsung di meja kasir tanpa memicu mesin.
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between border-t border-white/35 pt-4 text-xs">
                <span className="font-mono font-medium text-slate-800 tabular-nums">
                  {RETAIL_PRODUCTS.length} produk siap jual
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-slate-900 group-hover:text-teal-800">
                  Pilih
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => openMode('member')}
              className="group flex flex-col justify-between rounded-xl border border-white/40 bg-white/52 p-6 text-left shadow-lg backdrop-blur-md transition-colors hover:border-teal-600/70 hover:bg-white/70"
            >
              <div>
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/50 bg-white/60 text-slate-800 transition-colors group-hover:border-teal-300 group-hover:bg-teal-50/80 group-hover:text-teal-700">
                  <CreditCard className="h-5 w-5" />
                </div>
                <h3 className="mt-5 text-lg font-semibold text-slate-900">Member</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                  QRIS Tetap pendaftaran awal member baru &amp; top-up paket Member Saldo maupun Member Kiloan.
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between border-t border-white/35 pt-4 text-xs">
                <span className="font-mono font-medium text-teal-800 tabular-nums">
                  {state.memberProducts.length} paket member
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-slate-900 group-hover:text-teal-800">
                  Pilih
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </div>
            </button>
          </div>
        </section>
      )}

      {/* --- SELF SERVICE POS FORM --- */}
      {activeTab === 'pos' && posMode === 'self_service' && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setPosMode(null)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/45 bg-white/55 px-3 py-1.5 text-xs font-semibold text-slate-900 backdrop-blur-md transition-colors hover:bg-white/80"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Ganti Jenis Transaksi
          </button>

          <form
            onSubmit={handleSubmitSelfService}
            className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start"
          >
            <section className="rounded-xl border border-white/40 bg-white/52 p-6 shadow-lg backdrop-blur-md lg:col-span-7">
              <div className="border-b border-white/35 pb-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Transaksi Self Service
                </h2>
                <p className="mt-0.5 text-xs text-slate-700">
                  Pilih mesin tersedia dan program siklus. Mesin otomatis menyala 1 detik setelah nota dibuat.
                </p>
              </div>

              <div className="mt-5 space-y-5">
                {renderCustomerPicker()}

                {selfServices.length > 0 && (
                  <div>
                    <span className="mb-1.5 block text-xs font-medium text-slate-700">
                      Pilih Kategori Self Service
                    </span>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {selfServices.map((svc) => {
                        const active = activeSelfService?.id === svc.id;
                        return (
                          <button
                            key={svc.id}
                            type="button"
                            onClick={() => {
                              setSelfServiceId(svc.id);
                              setSelectedProgramId('');
                              setSelectedVoucherId('');
                            }}
                            className={`rounded-lg border px-3 py-2.5 text-left text-xs transition-colors ${
                              active
                                ? 'border-teal-700 bg-teal-50/70 text-teal-950'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <p className="font-semibold">{svc.name}</p>
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                              {svc.defaultMachineType === 'washer' ? 'Washer' : 'Dryer'}:{' '}
                              {svc.allowedMachineIds.length > 0
                                ? svc.allowedMachineIds.join(', ')
                                : 'Semua'}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="ss-machine"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Pilih Mesin Kosong ({selfDisplayedMachines.length} dari{' '}
                      {selfCategoryMachines.length} mesin ditampilkan)
                    </label>
                    <button
                      type="button"
                      onClick={openSelfMachinePopup}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 bg-white px-2.5 py-1 text-xs font-semibold text-teal-700 hover:bg-teal-50 whitespace-nowrap"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Pilih Mesin Tampil (Popup)
                    </button>
                  </div>

                  <select
                    id="ss-machine"
                    value={effectiveMachineId}
                    onChange={(e) => {
                      setSelectedMachineId(e.target.value);
                      setSelectedProgramId('');
                      setSelectedVoucherId('');
                    }}
                    disabled={selfAvailableMachines.length === 0}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    {selfAvailableMachines.length === 0 ? (
                      <option value="">
                        {selfDisplayedMachines.length === 0
                          ? 'Belum ada mesin ditampilkan — buka popup untuk memilih'
                          : 'Semua mesin yang ditampilkan sedang terpakai'}
                      </option>
                    ) : (
                      selfAvailableMachines.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id} — {m.name} ({m.capacityKg} kg
                          {m.type === 'dryer' ? ` · ${getDryerThermostatTemp(m)}°C` : ''})
                        </option>
                      ))
                    )}
                  </select>

                  {selfDisplayedMachines.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selfDisplayedMachines.map((m) => {
                        const isPending = pendingTriggerMachineIds.includes(m.id);
                        const isIdle = m.status === 'tersedia' && !isPending;
                        const active = effectiveMachineId === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            disabled={!isIdle}
                            onClick={() => {
                              setSelectedMachineId(m.id);
                              setSelectedProgramId('');
                              setSelectedVoucherId('');
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-[11px] transition-colors tabular-nums ${
                              active
                                ? 'border-teal-700 bg-teal-700 font-semibold text-white'
                                : isIdle
                                ? 'border-slate-200 bg-white text-slate-800 hover:border-teal-600 hover:bg-teal-50/40'
                                : 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                            }`}
                          >
                            <span>{m.id}</span>
                            {m.type === 'dryer' && (
                              <span className={active ? 'text-teal-100' : 'text-amber-700'}>
                                {getDryerThermostatTemp(m)}°C
                              </span>
                            )}
                            <span className="text-[10px]">
                              {isIdle
                                ? 'Kosong'
                                : isPending
                                ? '1 dtk...'
                                : m.status === 'berjalan'
                                ? formatCountdown(m.remainingSeconds)
                                : m.status}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {machinePrograms.length > 0 && (
                  <div>
                    <span className="mb-1.5 block text-xs font-medium text-slate-700">
                      Pilih Program &amp; Durasi
                    </span>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {machinePrograms.map((prog) => {
                        const active = activeProgram?.id === prog.id;
                        return (
                          <button
                            key={prog.id}
                            type="button"
                            onClick={() => setSelectedProgramId(prog.id)}
                            className={`rounded-lg border px-3 py-3 text-left transition-colors ${
                              active
                                ? 'border-teal-700 bg-teal-50/70 text-teal-950'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <p className="text-xs font-semibold">{prog.name}</p>
                            <p className="mt-1 font-mono text-xs text-slate-600 tabular-nums">
                              {prog.durationMinutes} mnt ·{' '}
                              {formatRupiah(isMemberRate ? prog.memberPrice : prog.regularPrice)}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {renderPaymentSelector(selfInsufficient)}

                {selfEligibleVouchers.length > 0 && (
                  <div>
                    <label
                      htmlFor="ss-voucher"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Pakai Voucher Member (Opsional)
                    </label>
                    <select
                      id="ss-voucher"
                      value={selectedVoucherId}
                      onChange={(e) => setSelectedVoucherId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                    >
                      <option value="">Tanpa voucher</option>
                      {selfEligibleVouchers.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.code} — {v.title} (-{formatRupiah(v.discountAmount)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </section>

            <aside className="rounded-xl border border-white/40 bg-white/52 p-6 shadow-lg backdrop-blur-md lg:col-span-5">
              <div className="flex items-center justify-between border-b border-dashed border-white/45 pb-4">
                <div>
                  <p className="text-sm font-bold tracking-tight text-slate-900">Nona Laundry</p>
                  <p className="mt-0.5 text-xs text-slate-700">Nota Self Service</p>
                </div>
                {renderNotaPrinterButton()}
              </div>
              {renderLastOrderBanner()}

              <dl className="mt-4 space-y-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Pelanggan</dt>
                  <dd className="text-right font-medium text-slate-900">
                    {displayCustomerName}
                    {isNewCustomerValid && (
                      <span className="ml-1.5 text-[11px] font-normal text-teal-700">(Baru)</span>
                    )}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Nomor HP</dt>
                  <dd className="font-mono text-slate-700 tabular-nums">{displayCustomerPhone}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Mesin</dt>
                  <dd className="font-mono font-semibold text-teal-700">
                    {selectedMachine
                      ? `${selectedMachine.id} (${selectedMachine.capacityKg} kg${
                          selectedMachine.type === 'dryer'
                            ? ` · ${getDryerThermostatTemp(selectedMachine)}°C`
                            : ''
                        })`
                      : '-'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Program / Durasi</dt>
                  <dd className="text-right font-medium text-slate-900">
                    {activeProgram && selectedMachine
                      ? selectedMachine.type === 'washer'
                        ? `${activeProgram.name} · ${Math.round(selectedMachine.durationSeconds / 60)} mnt (realita mesin)`
                        : `${activeProgram.name} · ${activeSelfService?.durationMinutes ?? activeProgram.durationMinutes} mnt (durasi produk)`
                      : activeProgram
                      ? `${activeProgram.name} · ${activeProgram.durationMinutes} mnt`
                      : '-'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Metode Bayar</dt>
                  <dd className="text-slate-900">
                    {selfVoucher ? 'Voucher' : effectivePaymentMethod}
                  </dd>
                </div>
              </dl>

              <div className="my-4 border-t border-dashed border-slate-200 pt-4 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Tarif Siklus</span>
                  <span className="font-mono text-slate-700 tabular-nums">
                    {formatRupiah(selfBaseRegular)}
                  </span>
                </div>
                {selfDiscount > 0 && (
                  <div className="flex justify-between text-teal-700">
                    <span>{selfVoucher ? `Voucher (${selfVoucher.code})` : 'Hemat Tarif Member'}</span>
                    <span className="font-mono tabular-nums">-{formatRupiah(selfDiscount)}</span>
                  </div>
                )}
                <div className="flex items-baseline justify-between border-t border-slate-100 pt-3">
                  <span className="text-sm font-semibold text-slate-900">Total Tagihan</span>
                  <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {formatRupiah(selfTotal)}
                  </span>
                </div>
                <p className="text-right text-xs text-teal-700 tabular-nums">
                  {selfPoints > 0
                    ? `Estimasi poin: +${selfPoints.toLocaleString('id-ID')} poin (Rp10.000 = 1.000 poin)`
                    : selfEffectiveMethod === 'Dompet Saldo' || selfEffectiveMethod === 'Voucher'
                    ? '0 poin (transaksi Member Saldo / Voucher tidak dapat poin)'
                    : '0 poin (min. Rp10.000 untuk dapat poin)'}
                </p>
              </div>

              <button
                type="submit"
                disabled={!isCustomerReady || !selectedMachine || !activeProgram || selfInsufficient}
                className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                <Play className="h-4 w-4" />
                Buat Nota · Picu {effectiveMachineId || 'Mesin'} (1 dtk)
              </button>

              {pendingTriggerMachineIds.length > 0 ? (
                <p className="mt-3 flex items-center justify-center gap-1.5 text-center font-mono text-[11px] font-medium text-amber-700">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  Mengirim sinyal ke {pendingTriggerMachineIds.join(', ')} (1 detik)...
                </p>
              ) : (
                <p className="mt-3 text-center text-[11px] text-slate-500">
                  Mesin menyala otomatis 1 detik setelah nota tersimpan.
                </p>
              )}
            </aside>
          </form>
        </div>
      )}

      {/* --- DROP OFF POS FORM --- */}
      {activeTab === 'pos' && posMode === 'drop_off' && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setPosMode(null)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/45 bg-white/55 px-3 py-1.5 text-xs font-semibold text-slate-900 backdrop-blur-md transition-colors hover:bg-white/80"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Ganti Jenis Transaksi
          </button>

          <form
            onSubmit={handleSubmitDropOff}
            className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start"
          >
            <section className="rounded-xl border border-white/40 bg-white/52 p-6 shadow-lg backdrop-blur-md lg:col-span-7">
              <div className="border-b border-white/35 pb-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Transaksi Drop Off
                </h2>
                <p className="mt-0.5 text-xs text-slate-700">
                  Pilih subkategori Drop Off Self Service (titip), Kiloan, atau Satuan. Mesin terpilih otomatis menyala 1 detik setelah nota dibuat.
                </p>
              </div>

              <div className="mt-5 space-y-5">
                {/* Drop Off Subcategory Selector */}
                <div className="grid grid-cols-1 gap-1 rounded-lg bg-white/40 p-1 sm:grid-cols-3">
                  {(
                    [
                      { id: 'drop_off_self_service', label: 'Self Service (Titip)' },
                      { id: 'drop_off_kiloan', label: 'Kiloan (kg)' },
                      { id: 'drop_off_satuan', label: 'Satuan (pcs)' },
                    ] as const
                  ).map((cat) => {
                    const active = dropOffCategory === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setDropOffCategory(cat.id);
                          const firstSvc = state.services.find((s) => s.category === cat.id);
                          if (firstSvc) setServiceId(firstSvc.id);
                          setSelectedVoucherId('');
                          setDropOffQty(1);
                          if (cat.id === 'drop_off_kiloan' && paymentMethod === 'Dompet Saldo') {
                            setPaymentMethod(
                              customer?.membershipCategory === 'kiloan' ? 'Kuota Kiloan' : 'QRIS'
                            );
                          } else if (
                            cat.id === 'drop_off_self_service' &&
                            paymentMethod === 'Kuota Kiloan'
                          ) {
                            setPaymentMethod(
                              customer?.membershipCategory === 'saldo' ? 'Dompet Saldo' : 'QRIS'
                            );
                          } else if (cat.id === 'drop_off_satuan') {
                            setPaymentMethod('QRIS');
                          }
                        }}
                        className={`rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>

                {renderCustomerPicker()}

                <div>
                  <span className="mb-1.5 block text-xs font-medium text-slate-700">
                    Pilih Produk ({SERVICE_CATEGORY_LABELS[dropOffCategory]})
                  </span>
                  {dropOffServices.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                      Belum ada produk pada kategori ini. Tambahkan di menu Owner → Produk &amp; Alur.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {dropOffServices.map((opt) => {
                        const active = opt.id === dropOffService?.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setServiceId(opt.id)}
                            className={`rounded-lg border px-3 py-3 text-left transition-colors ${
                              active
                                ? 'border-teal-700 bg-teal-50/70 text-teal-950'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <p className="text-xs font-semibold">{opt.name}</p>
                            <p className="mt-1 font-mono text-xs text-slate-600 tabular-nums">
                              {formatRupiah(isMemberRate ? opt.memberRate : opt.regularRate)}/{opt.unit}
                            </p>
                            <p className="mt-1 text-[11px] text-slate-500">
                              {opt.workflowStages.length} tahap ·{' '}
                              {opt.allowedMachineIds.length > 0
                                ? opt.allowedMachineIds.length + ' mesin'
                                : 'Tanpa mesin'}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {isKiloanUnit ? (
                    <div>
                      <label
                        htmlFor="pos-weight"
                        className="mb-1.5 block text-xs font-medium text-slate-700"
                      >
                        Berat Timbangan (kg)
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="pos-weight"
                          type="number"
                          step="0.5"
                          min="0.5"
                          max="40"
                          value={weightKg}
                          onChange={(e) => setWeightKg(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 px-3 py-2.5 font-mono text-sm font-medium text-slate-900 tabular-nums focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setWeightKg((prev) => Math.max(0.5, (parseFloat(prev) || 0) + 1).toFixed(1))
                          }
                          className="rounded-lg border border-slate-200 px-3 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                        >
                          +1 kg
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <span className="mb-1.5 block text-xs font-medium text-slate-700">
                        Jumlah ({dropOffService?.unit || 'pcs'})
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setDropOffQty((q) => Math.max(1, q - 1))}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <span className="w-12 text-center font-mono text-sm font-bold text-slate-900 tabular-nums">
                          {dropOffQty}
                        </span>
                        <button
                          type="button"
                          onClick={() => setDropOffQty((q) => q + 1)}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  <div>
                    {(() => {
                      const washers = dropOffAvailableMachines.filter((m) => m.type === 'washer');
                      const dryers = dropOffAvailableMachines.filter((m) => m.type === 'dryer');
                      const hasBoth = washers.length > 0 && dryers.length > 0;
                      const typeLabel = hasBoth
                        ? 'Washer & Dryer'
                        : washers.length > 0
                        ? 'Washer'
                        : dryers.length > 0
                        ? 'Dryer'
                        : dropOffService?.defaultMachineType === 'dryer'
                        ? 'Dryer'
                        : 'Washer';
                      return (
                        <>
                          <label
                            htmlFor="pos-machine"
                            className="mb-1.5 block text-xs font-medium text-slate-700"
                          >
                            Pilih Mesin Tujuan ({typeLabel})
                          </label>
                          <select
                            id="pos-machine"
                            value={effectiveMachineId}
                            onChange={(e) => setSelectedMachineId(e.target.value)}
                            disabled={dropOffAvailableMachines.length === 0}
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                          >
                            {dropOffAvailableMachines.length === 0 ? (
                              <option value="">
                                {dropOffService?.allowedMachineIds.length
                                  ? 'Mesin produk sedang dipakai'
                                  : 'Tidak ada mesin ditautkan'}
                              </option>
                            ) : hasBoth ? (
                              <>
                                <optgroup label="Washer (Mesin Cuci)">
                                  {washers.map((m) => (
                                    <option key={m.id} value={m.id}>
                                      {m.id} — {m.name} ({m.capacityKg} kg)
                                    </option>
                                  ))}
                                </optgroup>
                                <optgroup label="Dryer (Pengering)">
                                  {dryers.map((m) => (
                                    <option key={m.id} value={m.id}>
                                      {m.id} — {m.name} ({m.capacityKg} kg · {getDryerThermostatTemp(m)}°C)
                                    </option>
                                  ))}
                                </optgroup>
                              </>
                            ) : (
                              dropOffAvailableMachines.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.id} — {m.name} ({m.capacityKg} kg
                                  {m.type === 'dryer' ? ` · ${getDryerThermostatTemp(m)}°C` : ''})
                                </option>
                              ))
                            )}
                          </select>
                        </>
                      );
                    })()}
                  </div>
                </div>

                {renderPaymentSelector(dropOffInsufficient)}

                {usableVouchers.length > 0 && effectivePaymentMethod !== 'Kuota Kiloan' && (
                  <div>
                    <label
                      htmlFor="pos-voucher"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Pakai Voucher Member (Opsional)
                    </label>
                    <select
                      id="pos-voucher"
                      value={selectedVoucherId}
                      onChange={(e) => setSelectedVoucherId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                    >
                      <option value="">Tanpa voucher</option>
                      {usableVouchers.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.code} — {v.title} (-{formatRupiah(v.discountAmount)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="pos-note"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Catatan Khusus (Opsional)
                  </label>
                  <input
                    id="pos-note"
                    type="text"
                    value={orderNote}
                    onChange={(e) => setOrderNote(e.target.value)}
                    placeholder="Misal: tanpa pewangi, pisahkan pakaian luntur..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                  />
                </div>
              </div>
            </section>

            <aside className="rounded-xl border border-white/40 bg-white/52 p-6 shadow-lg backdrop-blur-md lg:col-span-5">
              <div className="flex items-center justify-between border-b border-dashed border-white/45 pb-4">
                <div>
                  <p className="text-sm font-bold tracking-tight text-slate-900">Nona Laundry</p>
                  <p className="mt-0.5 text-xs text-slate-700">
                    Nota {SERVICE_CATEGORY_LABELS[dropOffCategory]}
                  </p>
                </div>
                {renderNotaPrinterButton()}
              </div>
              {renderLastOrderBanner()}

              <dl className="mt-4 space-y-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Pelanggan</dt>
                  <dd className="text-right font-medium text-slate-900">
                    {displayCustomerName}
                    {isNewCustomerValid && (
                      <span className="ml-1.5 text-[11px] font-normal text-teal-700">(Baru)</span>
                    )}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Nomor HP</dt>
                  <dd className="font-mono text-slate-700 tabular-nums">{displayCustomerPhone}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Layanan</dt>
                  <dd className="font-medium text-slate-900">{dropOffService?.name || '-'}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">{isKiloanUnit ? 'Berat' : 'Jumlah'}</dt>
                  <dd className="font-mono text-slate-900 tabular-nums">
                    {isKiloanUnit ? `${numericWeight.toFixed(1)} kg` : `${effectiveQty} ${dropOffService?.unit || 'pcs'}`} ×{' '}
                    {formatRupiah(dropOffService?.regularRate || 0)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Mesin</dt>
                  <dd className="font-mono font-semibold text-teal-700">
                    {effectiveMachineId || 'Tanpa pemicu'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Metode Bayar</dt>
                  <dd className="text-slate-900">{effectivePaymentMethod}</dd>
                </div>
              </dl>

              <div className="my-4 border-t border-dashed border-slate-200 pt-4 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Subtotal Reguler</span>
                  <span className="font-mono text-slate-700 tabular-nums">
                    {formatRupiah(dropOffSubtotal)}
                  </span>
                </div>
                {effectivePaymentMethod === 'Kuota Kiloan' && (
                  <div className="flex justify-between font-medium text-teal-700">
                    <span>Potong Kuota Kiloan</span>
                    <span className="font-mono tabular-nums">-{numericWeight.toFixed(1)} kg</span>
                  </div>
                )}
                {dropOffMemberDiscount > 0 && effectivePaymentMethod !== 'Kuota Kiloan' && (
                  <div className="flex justify-between text-teal-700">
                    <span>Hemat Tarif Member</span>
                    <span className="font-mono tabular-nums">
                      -{formatRupiah(dropOffMemberDiscount)}
                    </span>
                  </div>
                )}
                {dropOffVoucherDiscount > 0 && (
                  <div className="flex justify-between text-teal-700">
                    <span>Voucher ({dropOffVoucher?.code})</span>
                    <span className="font-mono tabular-nums">
                      -{formatRupiah(dropOffVoucherDiscount)}
                    </span>
                  </div>
                )}
                <div className="flex items-baseline justify-between border-t border-slate-100 pt-3">
                  <span className="text-sm font-semibold text-slate-900">Total Tagihan</span>
                  <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {effectivePaymentMethod === 'Kuota Kiloan'
                      ? 'Rp0 (Kuota)'
                      : formatRupiah(dropOffTotal)}
                  </span>
                </div>
                <p className="text-right text-xs text-teal-700 tabular-nums">
                  {dropOffPoints > 0
                    ? `Estimasi poin: +${dropOffPoints.toLocaleString('id-ID')} poin (Rp10.000 = 1.000 poin)`
                    : dropOffEffectiveMethod === 'Dompet Saldo' ||
                      dropOffEffectiveMethod === 'Kuota Kiloan' ||
                      dropOffEffectiveMethod === 'Voucher'
                    ? '0 poin (Member Saldo / Kiloan tidak dapat poin)'
                    : '0 poin (min. Rp10.000 untuk dapat poin)'}
                </p>
              </div>

              <button
                type="submit"
                disabled={
                  !isCustomerReady ||
                  !dropOffService ||
                  dropOffInsufficient ||
                  (dropOffService.allowedMachineIds.length > 0 && !effectiveMachineId)
                }
                className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                <Play className="h-4 w-4" />
                {effectiveMachineId
                  ? `Buat Nota · Picu ${effectiveMachineId} (1 dtk)`
                  : 'Buat Nota Drop Off'}
              </button>

              {pendingTriggerMachineIds.length > 0 ? (
                <p className="mt-3 flex items-center justify-center gap-1.5 text-center font-mono text-[11px] font-medium text-amber-700">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  Mengirim sinyal ke {pendingTriggerMachineIds.join(', ')} (1 detik)...
                </p>
              ) : (
                <p className="mt-3 text-center text-[11px] text-slate-500">
                  {effectiveMachineId
                    ? 'Mesin menyala otomatis 1 detik setelah nota tersimpan. Kontrol manual nyala/mati hanya dari Owner.'
                    : 'Produk tanpa mesin aktif akan tersimpan langsung ke antrean nota.'}
                </p>
              )}
            </aside>
          </form>
        </div>
      )}

      {/* --- RETAIL POS FORM --- */}
      {activeTab === 'pos' && posMode === 'retail' && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => setPosMode(null)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/45 bg-white/55 px-3 py-1.5 text-xs font-semibold text-slate-900 backdrop-blur-md transition-colors hover:bg-white/80"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Ganti Jenis Transaksi
          </button>

          <form
            onSubmit={handleSubmitRetail}
            className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start"
          >
            <section className="rounded-xl border border-white/40 bg-white/52 p-6 shadow-lg backdrop-blur-md lg:col-span-7">
              <div className="border-b border-white/35 pb-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Transaksi Retail Produk
                </h2>
                <p className="mt-0.5 text-xs text-slate-700">
                  Tambahkan deterjen, pewangi, atau kemasan ke keranjang penjualan kasir.
                </p>
              </div>

              <div className="mt-5 space-y-5">
                {renderCustomerPicker()}

                <div className="divide-y divide-slate-100 border-t border-b border-slate-100">
                  {RETAIL_PRODUCTS.map((product) => {
                    const qty = cart[product.id] || 0;
                    return (
                      <div
                        key={product.id}
                        className="flex items-center justify-between gap-4 py-3.5"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900">{product.name}</p>
                          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                            {product.category} · {product.unitLabel} · Stok {product.stock}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-4">
                          <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                            {formatRupiah(product.price)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => updateCartQty(product.id, -1, product.stock)}
                              disabled={qty === 0}
                              aria-label={`Kurangi ${product.name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-6 text-center font-mono text-xs font-semibold text-slate-900 tabular-nums">
                              {qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(product.id, 1, product.stock)}
                              disabled={qty >= product.stock}
                              aria-label={`Tambah ${product.name}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {renderPaymentSelector(retailInsufficient)}
              </div>
            </section>

            <aside className="rounded-xl border border-white/40 bg-white/52 p-6 shadow-lg backdrop-blur-md lg:col-span-5">
              <div className="flex items-center justify-between border-b border-dashed border-white/45 pb-4">
                <div>
                  <p className="text-sm font-bold tracking-tight text-slate-900">Nona Laundry</p>
                  <p className="mt-0.5 text-xs text-slate-700">Nota Penjualan Retail</p>
                </div>
                {renderNotaPrinterButton()}
              </div>
              {renderLastOrderBanner()}

              <dl className="mt-4 space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Pelanggan</dt>
                  <dd className="text-right font-medium text-slate-900">
                    {displayCustomerName}
                    {isNewCustomerValid && (
                      <span className="ml-1.5 text-[11px] font-normal text-teal-700">(Baru)</span>
                    )}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Nomor HP</dt>
                  <dd className="font-mono text-slate-700 tabular-nums">{displayCustomerPhone}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-500">Metode Bayar</dt>
                  <dd className="text-slate-900">{effectivePaymentMethod}</dd>
                </div>
              </dl>

              <div className="my-4 border-t border-dashed border-slate-200 pt-4">
                {cartItems.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-400">
                    Belum ada produk dipilih.
                  </p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {cartItems.map((item) => (
                      <li key={item.productId} className="flex justify-between gap-2">
                        <span className="text-slate-700">
                          {item.name} ×{item.qty}
                        </span>
                        <span className="font-mono text-slate-900 tabular-nums shrink-0">
                          {formatRupiah(item.lineTotal)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-4 flex items-baseline justify-between border-t border-slate-100 pt-3">
                  <span className="text-sm font-semibold text-slate-900">
                    Total ({retailQtyTotal} item)
                  </span>
                  <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {formatRupiah(retailTotal)}
                  </span>
                </div>
                {retailTotal > 0 && (
                  <p className="mt-1 text-right text-xs text-teal-700 tabular-nums">
                    {retailPoints > 0
                      ? `Estimasi poin: +${retailPoints.toLocaleString('id-ID')} poin (Rp10.000 = 1.000 poin)`
                      : effectivePaymentMethod === 'Dompet Saldo'
                      ? '0 poin (Member Saldo tidak dapat poin)'
                      : '0 poin (min. Rp10.000 untuk dapat poin)'}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={!isCustomerReady || cartItems.length === 0 || retailInsufficient}
                className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                <ShoppingBag className="h-4 w-4" />
                Buat Nota Retail
              </button>
            </aside>
          </form>
        </div>
      )}

      {/* --- MEMBER & TOPUP POS FLOW --- */}
      {activeTab === 'pos' && posMode === 'member' && (
        <div className="space-y-4">
          {memberStep !== 'success' && (
            <button
              type="button"
              onClick={() => {
                if (memberStep === 'payment') {
                  setMemberStep('topup_form');
                } else if (memberStep === 'topup_form') {
                  setMemberStep('entry');
                } else {
                  setPosMode(null);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/45 bg-white/55 px-3 py-1.5 text-xs font-semibold text-slate-900 backdrop-blur-md transition-colors hover:bg-white/80"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {memberStep === 'payment'
                ? 'Kembali ke Form Top-Up'
                : memberStep === 'topup_form'
                ? 'Kembali ke QRIS Tetap'
                : 'Ganti Jenis Transaksi'}
            </button>
          )}

          {/* Step 1: QRIS TETAP pendaftaran + tombol Topup di bawahnya */}
          {memberStep === 'entry' && (
            <section className="mx-auto max-w-md rounded-2xl border border-white/40 bg-white/52 p-6 text-center shadow-lg backdrop-blur-md">
              <h2 className="text-lg font-bold tracking-tight text-slate-900">
                QRIS Tetap Pendaftaran Member
              </h2>
              <p className="mt-1 text-xs text-slate-700">
                Minta customer memindai QRIS ini dari menu Scan QR di aplikasi Customer untuk pendaftaran awal &amp; mendapatkan QRIS Member unik.
              </p>

              <div className="mt-5 flex justify-center">
                <QrMatrix
                  value={OWNER_STATIC_REGISTER_QR}
                  size={200}
                  variant="scanner"
                  headerText="QRIS TETAP · PENDAFTARAN MEMBER"
                />
              </div>

              <div className="mt-6 border-t border-slate-100 pt-5">
                <button
                  type="button"
                  onClick={() => setMemberStep('topup_form')}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800"
                >
                  <Wallet className="h-4 w-4" />
                  Topup
                </button>
                <p className="mt-2 text-[11px] text-slate-500">
                  Klik Topup setelah customer terdaftar atau untuk mengisi paket Member Saldo / Member Kiloan.
                </p>
              </div>
            </section>
          )}

          {/* Step 2: Form Informasi Pelanggan & Pilihan Paket Member */}
          {memberStep === 'topup_form' && (
            <section className="mx-auto max-w-2xl rounded-2xl border border-white/40 bg-white/52 p-6 shadow-lg backdrop-blur-md">
              <div className="border-b border-white/35 pb-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Form Informasi Pelanggan &amp; Top-Up Member
                </h2>
                <p className="mt-0.5 text-xs text-slate-700">
                  Scan QRIS Member unik dari HP customer atau isi manual, lalu pilih paket Member Saldo / Member Kiloan.
                </p>
              </div>

              <div className="mt-5 space-y-4">
                {/* 1. Kolom Kode Member + Tombol Scan Kamera */}
                <div>
                  <label
                    htmlFor="kasir-member-code"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Kode Member (QRIS Unik Customer)
                  </label>
                  <div className="flex items-stretch gap-2">
                    <input
                      id="kasir-member-code"
                      type="text"
                      value={memberCodeInput}
                      onChange={(e) => handleMemberCodeChange(e.target.value)}
                      placeholder="Contoh: KSM-8401 atau tekan Scan di samping"
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm text-slate-900 uppercase placeholder:font-sans placeholder:normal-case placeholder:text-slate-400 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setMemberScannerOpen(true)}
                      aria-label="Scan QR Member dari HP Customer"
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-teal-700 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 whitespace-nowrap"
                    >
                      <Camera className="h-4 w-4" />
                      Scan QR
                    </button>
                  </div>
                  {memberScanNotice && (
                    <p className="mt-1.5 text-xs font-medium text-teal-700">{memberScanNotice}</p>
                  )}
                </div>

                {/* 2. Kolom Nomor Telepon & 3. Kolom Nama */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="kasir-member-phone"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Nomor Telepon
                    </label>
                    <input
                      id="kasir-member-phone"
                      type="tel"
                      value={memberPhoneInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        setMemberPhoneInput(val);
                        const d = normalizePhoneDigits(val);
                        if (d.length >= 10) {
                          const found = state.customers.find(
                            (c) => normalizePhoneDigits(c.phone) === d
                          );
                          if (found) fillMemberFromCustomer(found);
                        }
                      }}
                      placeholder="08xxxxxxxxxx"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm text-slate-900 tabular-nums placeholder:font-sans placeholder:text-slate-400 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="kasir-member-name"
                      className="mb-1.5 block text-xs font-medium text-slate-700"
                    >
                      Nama Pelanggan
                    </label>
                    <input
                      id="kasir-member-name"
                      type="text"
                      value={memberNameInput}
                      onChange={(e) => {
                        setMemberNameInput(e.target.value);
                        if (memberMatchedCustomerId) setMemberMatchedCustomerId(null);
                      }}
                      placeholder="Ketik nama pelanggan..."
                      autoComplete="off"
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                    />
                  </div>
                </div>

                {memberMatches.length > 0 && (
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-teal-200 bg-teal-50/40">
                    <p className="px-3 py-1.5 text-[11px] font-medium text-teal-800">
                      Cocok dengan database pelanggan (klik untuk pilih):
                    </p>
                    {memberMatches.map((match) => (
                      <button
                        key={match.id}
                        type="button"
                        onClick={() => {
                          fillMemberFromCustomer(match);
                          setMemberScanNotice(`Pelanggan dipilih: ${match.name} (${match.memberCode || '-'})`);
                        }}
                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors hover:bg-teal-50"
                      >
                        <span className="min-w-0">
                          <span className="font-semibold text-slate-900">{match.name}</span>
                          {match.memberCode && (
                            <span className="ml-1.5 font-mono text-[11px] text-teal-700">{match.memberCode}</span>
                          )}
                          <span className="ml-2 font-mono text-slate-600 tabular-nums">{match.phone}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-600 tabular-nums">
                          {getMembershipLabel(match.membershipCategory)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* 4. Kolom Alamat */}
                <div>
                  <label
                    htmlFor="kasir-member-address"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Alamat
                  </label>
                  <input
                    id="kasir-member-address"
                    type="text"
                    value={memberAddressInput}
                    onChange={(e) => setMemberAddressInput(e.target.value)}
                    placeholder="Alamat lengkap pelanggan"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                  />
                </div>

                {/* 5. Pop-up Pilihan Paket Member (Member Saldo & Member Kiloan) */}
                <div>
                  <span className="mb-1.5 block text-xs font-medium text-slate-700">
                    Pilihan Paket Member (dari Owner)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedMemberProduct) {
                        setMemberPackageTab(selectedMemberProduct.memberType);
                      }
                      setMemberPackagePopupOpen(true);
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition-colors ${
                      selectedMemberProduct
                        ? 'border-teal-700 bg-teal-50/60 text-teal-950'
                        : 'border-slate-300 bg-slate-50/70 text-slate-700 hover:border-teal-700 hover:bg-teal-50/30'
                    }`}
                  >
                    <div className="min-w-0">
                      {selectedMemberProduct ? (
                        <>
                          <p className="text-xs font-semibold text-teal-800">
                            {selectedMemberProduct.memberType === 'member_saldo'
                              ? 'Member Saldo'
                              : 'Member Kiloan'}
                          </p>
                          <p className="mt-0.5 text-sm font-bold text-slate-900">
                            {selectedMemberProduct.name}
                          </p>
                          <p className="mt-0.5 font-mono text-xs text-slate-600 tabular-nums">
                            {selectedMemberProduct.memberType === 'member_saldo'
                              ? `Saldo masuk ${formatRupiah(
                                  selectedMemberProduct.balanceAmount ??
                                    selectedMemberProduct.price + (selectedMemberProduct.bonusBalance || 0)
                                )}`
                              : `Kuota +${(selectedMemberProduct.quotaKg || 0).toFixed(1)} kg`}
                            {' · '}Harga {formatRupiah(selectedMemberProduct.price)}
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="text-sm font-semibold text-slate-900">
                            Pilih Paket Member
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Klik untuk membuka kategori Member Saldo dan Member Kiloan
                          </p>
                        </>
                      )}
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-teal-700 bg-white px-3 py-1.5 text-xs font-semibold text-teal-700 whitespace-nowrap">
                      <Package className="h-3.5 w-3.5" />
                      {selectedMemberProduct ? 'Ganti Paket' : 'Buka Paket'}
                    </span>
                  </button>
                </div>

                {/* 6. Tombol Lanjut Paling Bawah */}
                <div className="border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    disabled={!isMemberFormValid}
                    onClick={() => setMemberStep('payment')}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-300"
                  >
                    Lanjut ke Pembayaran
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Step 3: Form Pembayaran Tunai atau QRIS Owner */}
          {memberStep === 'payment' && selectedMemberProduct && (
            <section className="mx-auto max-w-lg rounded-2xl border border-white/40 bg-white/52 p-6 shadow-lg backdrop-blur-md">
              <div className="border-b border-white/35 pb-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Pembayaran Top-Up Member
                </h2>
                <p className="mt-0.5 text-xs text-slate-700">
                  Pilih Tunai atau QRIS Outlet untuk menyelesaikan transaksi paket member.
                </p>
              </div>

              <dl className="mt-4 space-y-2 rounded-lg border border-white/40 bg-white/45 p-4 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Pelanggan</dt>
                  <dd className="font-semibold text-slate-900">{memberNameInput}</dd>
                </div>
                {memberCodeInput && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Kode Member</dt>
                    <dd className="font-mono font-semibold text-teal-700">{memberCodeInput}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Nomor Telepon</dt>
                  <dd className="font-mono text-slate-700 tabular-nums">{memberPhoneInput}</dd>
                </div>
                {memberAddressInput && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Alamat</dt>
                    <dd className="text-right text-slate-700">{memberAddressInput}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-2 border-t border-slate-200 pt-2">
                  <dt className="text-slate-500">Paket Dipilih</dt>
                  <dd className="font-semibold text-slate-900">{selectedMemberProduct.name}</dd>
                </div>
                <div className="flex items-baseline justify-between pt-1">
                  <dt className="text-sm font-semibold text-slate-900">Total Bayar</dt>
                  <dd className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {formatRupiah(selectedMemberProduct.price)}
                  </dd>
                </div>
              </dl>

              <div className="mt-5">
                <span className="mb-2 block text-xs font-medium text-slate-700">
                  Pilih Metode Pembayaran
                </span>
                <div className="grid grid-cols-2 gap-3">
                  {(['Tunai', 'QRIS'] as const).map((method) => {
                    const active = memberPaymentChoice === method;
                    return (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setMemberPaymentChoice(method)}
                        className={`rounded-lg border px-4 py-3 text-sm font-semibold transition-colors ${
                          active
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {method}
                      </button>
                    );
                  })}
                </div>
              </div>

              {memberPaymentChoice === 'Tunai' ? (
                <div className="mt-6">
                  <button
                    type="button"
                    onClick={() => completeMemberPayment('Tunai')}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Terima Tunai &amp; Selesaikan
                  </button>
                </div>
              ) : (
                <div className="mt-5 space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5 text-center">
                  <div>
                    <p className="text-xs font-semibold text-slate-900">
                      {(state.ownerQrisConfig || DEFAULT_OWNER_QRIS).merchantName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Tampilkan QRIS Outlet ini kepada customer untuk pembayaran
                    </p>
                  </div>

                  <div className="flex justify-center">
                    {state.ownerQrisConfig?.qrisImageUrl ? (
                      <div className="rounded-xl border border-teal-200 bg-white p-3 shadow-xs">
                        <img
                          src={state.ownerQrisConfig.qrisImageUrl}
                          alt="QRIS Outlet Owner"
                          referrerPolicy="no-referrer"
                          className="h-52 w-52 object-contain"
                        />
                      </div>
                    ) : (
                      <StaticQrisCard
                        payload={
                          state.ownerQrisConfig?.qrisPayload || DEFAULT_OWNER_QRIS.qrisPayload
                        }
                        merchantName={
                          (state.ownerQrisConfig || DEFAULT_OWNER_QRIS).merchantName
                        }
                        size={180}
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => completeMemberPayment('QRIS')}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Pembayaran QRIS Berhasil
                  </button>
                </div>
              )}
            </section>
          )}

          {/* Step 4: Animasi Pembayaran Berhasil lalu kembali ke layar utama kasir */}
          {memberStep === 'success' && memberSuccessSummary && (
            <section className="mx-auto max-w-md rounded-2xl border border-white/40 bg-white/55 p-8 shadow-lg backdrop-blur-md">
              <PaymentSuccessAnimation
                theme="light"
                title="Pembayaran Berhasil!"
                subtitle={`${memberSuccessSummary.customerName} · ${memberSuccessSummary.description}`}
                amount={memberSuccessSummary.amountPaid}
                detailText="Kembali ke tampilan utama kasir secara otomatis..."
                onDoneNow={() => {
                  if (memberSuccessTimerRef.current !== null) {
                    window.clearTimeout(memberSuccessTimerRef.current);
                    memberSuccessTimerRef.current = null;
                  }
                  setPosMode(null);
                  setMemberStep('entry');
                  setMemberSuccessSummary(null);
                }}
              />
            </section>
          )}
        </div>
      )}

      {/* --- DAFTAR NOTA TAB --- */}
      {activeTab === 'daftar' && (
        <section className="overflow-hidden rounded-xl border border-white/40 bg-white/52 shadow-lg backdrop-blur-md">
          <div className="flex flex-col gap-3 border-b border-white/35 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Daftar Nota Transaksi</h2>
              <p className="mt-0.5 text-xs text-slate-700">
                Semua pesanan Self Service, Drop Off, Retail, dan Kurir tersinkron. Scan atau tempel barcode nota untuk langsung membuka detail.
              </p>
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <div className="relative flex-1 sm:w-72">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={orderQuery}
                  onChange={(e) => setOrderQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && barcodeExactMatch) {
                      e.preventDefault();
                      setSelectedOrderId(barcodeExactMatch.id);
                    }
                  }}
                  placeholder="Cari nota / scan barcode (KILOSYNC:PRD:...)"
                  className="w-full rounded-lg border border-white/50 bg-white/65 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-500 focus:border-teal-600 focus:ring-1 focus:ring-teal-600 focus:outline-none"
                />
              </div>
              {barcodeExactMatch && (
                <button
                  type="button"
                  onClick={() => setSelectedOrderId(barcodeExactMatch.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  Buka {barcodeExactMatch.invoiceNo}
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/30 bg-white/30 px-5 py-2.5">
            <label className="inline-flex items-center gap-2 text-xs text-slate-800">
              <span className="font-medium">Filter Tahap:</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'semua' | OrderStatus)}
                className="rounded-md border border-white/50 bg-white/65 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                <option value="semua">Semua Tahapan</option>
                {ALL_WORKFLOW_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </label>
            <span className="font-mono text-[11px] text-slate-700 tabular-nums">
              {filteredOrders.length} transaksi ditampilkan
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/35 bg-white/30 text-xs font-semibold text-slate-700">
                  <th className="px-5 py-3">No. Nota</th>
                  <th className="px-4 py-3">Pelanggan</th>
                  <th className="px-4 py-3">Layanan &amp; Kanal</th>
                  <th className="px-4 py-3">Mesin</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.map((order) => (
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
                    <td className="px-5 py-3 whitespace-nowrap">
                      <p className="font-mono text-xs font-semibold text-teal-800 tabular-nums hover:underline">
                        {order.invoiceNo}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatDateTime(order.createdAt)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-900 whitespace-nowrap">
                      {order.customerName}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {order.serviceId === 'retail'
                        ? `${order.itemsSummary || 'Produk Retail'} · ${order.channel}`
                        : `${order.serviceName} · ${order.weightKg.toFixed(1)} kg · ${order.channel}`}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {pendingTriggerOrderIds.includes(order.id) ? (
                        <span className="inline-flex items-center gap-1 text-amber-700">
                          <Clock className="h-3 w-3 shrink-0" />
                          {order.machineId} (1 dtk...)
                        </span>
                      ) : (
                        order.machineId || '-'
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {order.paymentMethod === 'Kuota Kiloan'
                          ? `-${(order.quotaUsedKg || order.weightKg).toFixed(1)} kg`
                          : formatRupiah(order.total)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {order.paymentMethod} · {order.paid ? 'Lunas' : 'Belum'}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium whitespace-nowrap">
                      {order.status === 'Selesai' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Selesai
                        </span>
                      ) : order.status === 'Menunggu Diambil / Diantar' ? (
                        <span className="text-teal-700">Menunggu Diambil / Diantar</span>
                      ) : (
                        <span className="text-amber-700">{order.status}</span>
                      )}
                    </td>
                    <td
                      className="px-5 py-3 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {(() => {
                        const nextStage = getNextOrderStatus(order);
                        if (nextStage) {
                          return (
                            <button
                              type="button"
                              onClick={() => onAdvanceOrderStatus(order.id, nextStage)}
                              className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                            >
                              Lanjut: {nextStage}
                            </button>
                          );
                        }
                        return (
                          <button
                            type="button"
                            onClick={() => setSelectedOrderId(order.id)}
                            className="text-xs font-medium text-slate-500 hover:text-slate-900 hover:underline whitespace-nowrap"
                          >
                            Detail
                          </button>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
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
            isPendingTrigger={
              activeOrder ? pendingTriggerOrderIds.includes(activeOrder.id) : false
            }
            onClose={() => setSelectedOrderId(null)}
            onAdvanceOrderStatus={onAdvanceOrderStatus}
          />
        );
      })()}

      {/* Popup Pilih Mesin yang Ditampilkan di Self Service Kasir */}
      {selfMachinePopupOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="kasir-ss-machine-popup"
          onClick={() => setSelfMachinePopupOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div>
                <h3 id="kasir-ss-machine-popup" className="text-sm font-semibold text-slate-900">
                  Pilih Mesin Self Service yang Ditampilkan
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Centang mesin mana saja yang ingin ditampilkan di Kasir untuk layanan{' '}
                  <span className="font-medium text-slate-700">
                    {activeSelfService?.name || 'Self Service'}
                  </span>
                  , atau klik Pilih pada unit kosong.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelfMachinePopupOpen(false)}
                aria-label="Tutup popup mesin"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5 text-xs">
              <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                {selfPopupSelection.length} dari {selfCategoryMachines.length} mesin dipilih
              </span>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSelfPopupSelection(selfCategoryMachines.map((m) => m.id))}
                  className="font-medium text-teal-700 hover:underline"
                >
                  Tampilkan Semua
                </button>
                <span className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={() =>
                    setSelfPopupSelection(
                      selfCategoryMachines
                        .filter(
                          (m) =>
                            m.status === 'tersedia' && !pendingTriggerMachineIds.includes(m.id)
                        )
                        .map((m) => m.id)
                    )
                  }
                  className="font-medium text-teal-700 hover:underline"
                >
                  Hanya Mesin Kosong
                </button>
                <span className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={() => setSelfPopupSelection([])}
                  className="font-medium text-slate-500 hover:text-slate-800 hover:underline"
                >
                  Kosongkan
                </button>
              </div>
            </div>

            <div className="overflow-y-auto px-5 py-4 space-y-2">
              {selfCategoryMachines.map((m) => {
                const checked = selfPopupSelection.includes(m.id);
                const isPending = pendingTriggerMachineIds.includes(m.id);
                const isIdle = m.status === 'tersedia' && !isPending;
                return (
                  <div
                    key={m.id}
                    className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs transition-colors ${
                      checked
                        ? 'border-teal-700 bg-teal-50/40 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelfPopupMachine(m.id)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                      />
                      <div className="min-w-0">
                        <p className="font-mono font-semibold text-slate-900">
                          {m.id} — {m.name}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 tabular-nums">
                          <span>{m.capacityKg} kg</span>
                          {m.type === 'dryer' && (
                            <span className="inline-flex items-center gap-0.5 font-mono font-medium text-amber-700">
                              <Thermometer className="h-3 w-3" />
                              {getDryerThermostatTemp(m)}°C
                            </span>
                          )}
                          <span>·</span>
                          <span
                            className={
                              isIdle
                                ? 'font-medium text-emerald-700'
                                : isPending
                                ? 'font-medium text-amber-700'
                                : 'text-slate-500'
                            }
                          >
                            {isIdle
                              ? 'Tersedia'
                              : isPending
                              ? 'Memicu 1 dtk...'
                              : m.status === 'berjalan'
                              ? `Berjalan ${formatCountdown(m.remainingSeconds)}`
                              : m.status === 'siap_start'
                              ? 'Siap Start'
                              : m.status === 'selesai'
                              ? 'Selesai'
                              : 'Perawatan'}
                          </span>
                        </p>
                      </div>
                    </label>
                    {isIdle && (
                      <button
                        type="button"
                        onClick={() => pickSelfMachineFromPopup(m.id)}
                        className="shrink-0 rounded-md border border-teal-700 bg-white px-2.5 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-700 hover:text-white"
                      >
                        Pilih Mesin
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/70 px-5 py-3">
              <button
                type="button"
                onClick={() => setSelfMachinePopupOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={applySelfMachinePopup}
                className="rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                Terapkan Tampilan
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Pop-up Pilihan Paket Member (Member Saldo & Member Kiloan) */}
      {memberPackagePopupOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setMemberPackagePopupOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Pilih Paket Member
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Pilih kategori Member Saldo atau Member Kiloan untuk melihat produknya.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMemberPackagePopupOpen(false)}
                aria-label="Tutup popup paket"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 border-b border-slate-100 bg-slate-50/70 p-4">
              <button
                type="button"
                onClick={() => setMemberPackageTab('member_saldo')}
                className={`rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors ${
                  memberPackageTab === 'member_saldo'
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                Member Saldo
              </button>
              <button
                type="button"
                onClick={() => setMemberPackageTab('member_kiloan')}
                className={`rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors ${
                  memberPackageTab === 'member_kiloan'
                    ? 'border-teal-700 bg-teal-700 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                Member Kiloan
              </button>
            </div>

            <div className="overflow-y-auto p-4 space-y-2">
              {state.memberProducts
                .filter((p) => p.memberType === memberPackageTab)
                .map((pkg) => {
                  const selected = selectedMemberProductId === pkg.id;
                  const saldoTotal = pkg.balanceAmount ?? pkg.price + (pkg.bonusBalance || 0);
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => {
                        setSelectedMemberProductId(pkg.id);
                        setMemberPackagePopupOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition-colors ${
                        selected
                          ? 'border-teal-700 bg-teal-50/70 text-teal-950'
                          : 'border-slate-200 bg-white text-slate-800 hover:border-teal-600 hover:bg-teal-50/30'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900">{pkg.name}</p>
                        <p className="mt-0.5 text-[11px] text-slate-600 tabular-nums">
                          {pkg.memberType === 'member_saldo'
                            ? `Saldo diterima ${formatRupiah(saldoTotal)}${
                                pkg.bonusBalance ? ` (bonus +${formatRupiah(pkg.bonusBalance)})` : ''
                              }`
                            : `Tambah kuota +${(pkg.quotaKg || 0).toFixed(1)} kg`}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-bold text-teal-800 tabular-nums">
                        {formatRupiah(pkg.price)}
                      </span>
                    </button>
                  );
                })}
              {state.memberProducts.filter((p) => p.memberType === memberPackageTab).length === 0 && (
                <p className="py-6 text-center text-xs text-slate-500">
                  Belum ada produk pada kategori ini. Tambahkan di Owner → Produk &amp; Alur.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Kamera Scan QRIS Member Customer */}
      {memberScannerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setMemberScannerOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Scan QRIS Unik Member Customer
                </h3>
                <p className="text-xs text-slate-500">
                  Arahkan kamera kasir ke QRIS Member di HP customer.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMemberScannerOpen(false)}
                aria-label="Tutup kamera"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4">
              <CameraBarcodeScanner
                active={memberScannerOpen}
                onDetected={handleMemberCameraDetected}
                helperNotice="Posisikan kode QR Member dari aplikasi Customer tepat di dalam frame kamera."
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
