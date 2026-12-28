import { useState, useMemo } from 'react';
import {
  Search,
  Send,
  CreditCard,
  Flame,
  UserPlus,
  PauseCircle,
  PlayCircle,
  Scale,
  Barcode,
  Sparkles,
  Trash2,
  ArrowLeft,
  MessageSquare,
} from 'lucide-react';
import { MenuItemImage } from './MenuItemImage.tsx';
import { PaymentModal } from './PaymentModal.tsx';
import { fmtMoney } from '../services/api.ts';
import type {
  Branch,
  CourseType,
  Customer,
  GiftCard,
  MenuItem,
  Order,
  OrderItem,
  OrderType,
  PaymentEntry,
  Pricelist,
} from '../types/pos.ts';

interface PosRegisterViewProps {
  branch: Branch;
  order: Order;
  menu: MenuItem[];
  customers: Customer[];
  giftCards: GiftCard[];
  pricelists: Pricelist[];
  onBackToFloor: () => void;
  onUpdateOrder: (next: Order) => void;
  onSaveOrder: (next: Order, sendToKitchen?: boolean) => Promise<Order>;
  onPayOrder: (
    orderId: string,
    payload: { payments: PaymentEntry[]; tipAmount: number; invoiceRequested: boolean; companyName?: string }
  ) => Promise<Order>;
}

const COURSES: CourseType[] = ['Appetizer', 'Main', 'Dessert', 'Drink'];
const ORDER_TYPES: OrderType[] = ['Dine-In', 'Takeaway', 'Delivery'];

export function PosRegisterView({
  branch,
  order,
  menu,
  customers,
  giftCards,
  pricelists,
  onBackToFloor,
  onUpdateOrder,
  onSaveOrder,
  onPayOrder,
}: PosRegisterViewProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [selectedLineId, setSelectedLineId] = useState<string | null>(order.items[0]?.id || null);
  const [numpadMode, setNumpadMode] = useState<'qty' | 'disc' | 'price'>('qty');
  const [activeSeat, setActiveSeat] = useState(1);

  const [variantItem, setVariantItem] = useState<MenuItem | null>(null);
  const [weightItem, setWeightItem] = useState<MenuItem | null>(null);
  const [weightKg, setWeightKg] = useState('0.50');
  const [noteItemId, setNoteItemId] = useState<string | null>(null);
  const [noteText, setNoteText] = useState('');
  const [noteAllergy, setNoteAllergy] = useState('');
  const [noteSpice, setNoteSpice] = useState('Medium');
  const [payOpen, setPayOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(menu.map((m) => m.category)))],
    [menu]
  );

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menu.filter((m) => {
      if (category !== 'All' && m.category !== category) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.sku.toLowerCase().includes(q) ||
        m.barcode.toLowerCase().includes(q) ||
        m.subCategory.toLowerCase().includes(q)
      );
    });
  }, [menu, category, search]);

  const activePricelist = pricelists.find(
    (p) => p.active && (p.id === order.pricelistId || p.orderType === order.type)
  );

  const comboSuggestion = useMemo(() => {
    const hasCombo = order.items.some((i) => menu.find((m) => m.id === i.menuItemId)?.isCombo);
    if (hasCombo) return null;
    for (const line of order.items) {
      const m = menu.find((x) => x.id === line.menuItemId);
      if (m?.comboSuggestId) {
        const combo = menu.find((c) => c.id === m.comboSuggestId && !c.snoozed);
        if (combo) return { sourceLine: line, combo };
      }
    }
    return null;
  }, [order.items, menu]);

  function recalc(items: OrderItem[], type: OrderType = order.type, pricelistId = order.pricelistId): Order {
    let subtotal = 0;
    let discountTotal = 0;
    let taxTotal = 0;
    for (const it of items) {
      const gross = it.qty * it.unitPrice;
      const disc = gross * (it.discountPct / 100);
      subtotal += gross;
      discountTotal += disc;
      taxTotal += (gross - disc) * (it.taxRate / 100);
    }
    const net = subtotal - discountTotal;
    const serviceCharge = type === 'Dine-In' ? net * (branch.serviceChargeRate / 100) : 0;
    return {
      ...order,
      type,
      pricelistId,
      items,
      subtotal: Number(subtotal.toFixed(2)),
      discountTotal: Number(discountTotal.toFixed(2)),
      serviceCharge: Number(serviceCharge.toFixed(2)),
      taxTotal: Number(taxTotal.toFixed(2)),
      total: Number((net + serviceCharge + taxTotal + (order.deliveryFee || 0) + order.tipAmount).toFixed(2)),
    };
  }

  function addItemToOrder(item: MenuItem, variantName?: string, priceDelta = 0, qtyOverride = 1) {
    if (item.snoozed) return;
    const defaultDisc = activePricelist && !item.isCombo ? activePricelist.discountPct : 0;
    const existing = order.items.find(
      (l) => l.menuItemId === item.id && l.variantName === (variantName || item.variants[0]?.name) && !l.sentToKitchen && l.seat === activeSeat
    );
    let nextItems: OrderItem[];
    if (existing && !item.soldByWeight) {
      nextItems = order.items.map((l) => (l.id === existing.id ? { ...l, qty: l.qty + qtyOverride } : l));
      setSelectedLineId(existing.id);
    } else {
      const newLine: OrderItem = {
        id: `oi-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        menuItemId: item.id,
        name: item.name,
        variantName: variantName || item.variants[0]?.name,
        printerRoute: item.printerRoute,
        course: item.courseDefault,
        seat: activeSeat,
        qty: qtyOverride,
        unitPrice: Number((item.price + priceDelta).toFixed(2)),
        discountPct: defaultDisc,
        taxRate: item.taxRate,
        notes: '',
        spiceLevel: item.spiceLevel,
        courseHeld: item.courseDefault === 'Main' || item.courseDefault === 'Dessert',
        kdsStage: 'To Cook',
        sentToKitchen: false,
      };
      nextItems = [...order.items, newLine];
      setSelectedLineId(newLine.id);
    }
    onUpdateOrder(recalc(nextItems));
  }

  function handleMenuClick(item: MenuItem) {
    if (item.snoozed) return;
    if (item.soldByWeight) {
      setWeightItem(item);
      setWeightKg('0.50');
      return;
    }
    if (item.variants.length > 1) {
      setVariantItem(item);
      return;
    }
    addItemToOrder(item, item.variants[0]?.name, item.variants[0]?.priceDelta || 0, 1);
  }

  function handleBarcodeEnter() {
    const code = search.trim();
    const matched = menu.find((m) => m.barcode === code || m.sku.toLowerCase() === code.toLowerCase());
    if (matched) {
      handleMenuClick(matched);
      setSearch('');
      setFeedback(`Added ${matched.name}`);
      setTimeout(() => setFeedback(''), 2000);
    }
  }

  function applyNumpad(val: string) {
    if (!selectedLineId) return;
    const line = order.items.find((l) => l.id === selectedLineId);
    if (!line) return;
    if (val === 'DEL') {
      const next = order.items.filter((l) => l.id !== selectedLineId);
      onUpdateOrder(recalc(next));
      setSelectedLineId(next[0]?.id || null);
      return;
    }
    if (val === '+') {
      const next = order.items.map((l) =>
        l.id === selectedLineId
          ? numpadMode === 'qty'
            ? { ...l, qty: Number((l.qty + 1).toFixed(2)) }
            : numpadMode === 'disc'
              ? { ...l, discountPct: Math.min(100, l.discountPct + 5) }
              : { ...l, unitPrice: Number((l.unitPrice + 1).toFixed(2)) }
          : l
      );
      onUpdateOrder(recalc(next));
      return;
    }
    if (val === '-') {
      const next = order.items.map((l) =>
        l.id === selectedLineId
          ? numpadMode === 'qty'
            ? { ...l, qty: Math.max(0.25, Number((l.qty - 1).toFixed(2))) }
            : numpadMode === 'disc'
              ? { ...l, discountPct: Math.max(0, l.discountPct - 5) }
              : { ...l, unitPrice: Math.max(0, Number((l.unitPrice - 1).toFixed(2))) }
          : l
      );
      onUpdateOrder(recalc(next));
      return;
    }
    const digit = Number(val);
    if (!Number.isNaN(digit)) {
      const next = order.items.map((l) =>
        l.id === selectedLineId
          ? numpadMode === 'qty'
            ? { ...l, qty: digit === 0 ? 1 : digit }
            : numpadMode === 'disc'
              ? { ...l, discountPct: digit === 0 ? 0 : digit * 5 }
              : { ...l, unitPrice: l.unitPrice }
          : l
      );
      onUpdateOrder(recalc(next));
    }
  }

  function changeOrderType(nextType: OrderType) {
    const autoPl = pricelists.find((p) => p.active && p.orderType === nextType);
    const nextItems = order.items.map((it) => ({ ...it, discountPct: autoPl ? autoPl.discountPct : 0 }));
    onUpdateOrder(recalc(nextItems, nextType, autoPl?.id));
  }

  function toggleHoldCourse(course: CourseType) {
    const courseLines = order.items.filter((i) => i.course === course);
    if (!courseLines.length) return;
    const anyHeld = courseLines.some((i) => i.courseHeld);
    const next = order.items.map((i) => (i.course === course ? { ...i, courseHeld: !anyHeld } : i));
    onUpdateOrder(recalc(next));
  }

  async function sendToKitchen() {
    if (order.items.length === 0) return;
    setSaving(true);
    try {
      const nextItems = order.items.map((i) => (i.courseHeld ? i : { ...i, sentToKitchen: true }));
      const saved = await onSaveOrder({ ...order, items: nextItems, status: 'Sent' }, true);
      onUpdateOrder(saved);
      setFeedback('Sent to Kitchen & Bar screens');
      setTimeout(() => setFeedback(''), 2500);
    } finally {
      setSaving(false);
    }
  }

  async function openPayment() {
    if (order.items.length === 0) return;
    setSaving(true);
    try {
      const saved = await onSaveOrder(order, order.status === 'Sent');
      onUpdateOrder(saved);
      setPayOpen(true);
    } finally {
      setSaving(false);
    }
  }

  const attachedCustomer = customers.find((c) => c.id === order.customerId);
  const noteTarget = noteItemId ? order.items.find((l) => l.id === noteItemId) : null;

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100vh-56px)] bg-[#F6F7F8] overflow-hidden">
      {/* LEFT: Order Ticket & Controls */}
      <div className="w-full lg:w-[410px] xl:w-[440px] bg-white border-r border-[#E2E5E9] flex flex-col shrink-0 h-[48%] lg:h-full">
        {/* Ticket Header */}
        <div className="px-4 py-3 border-b border-[#E2E5E9] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackToFloor}
              className="w-8 h-8 rounded-lg hover:bg-[#F1F3F6] flex items-center justify-center text-[#4B5563] cursor-pointer"
              title="Back to Floor Plan"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm text-[#181A1F] truncate">
                {order.tableName ? `Table ${order.tableName}` : order.type} · {order.orderNumber}
              </div>
              <div className="text-[11px] text-[#646B76] truncate">
                {activePricelist ? `${activePricelist.name}` : 'Standard Pricing'} · Seat {activeSeat}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 p-0.5 bg-[#F1F3F6] rounded-lg">
            {ORDER_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => changeOrderType(t)}
                className={`px-2 py-1 text-[11px] font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                  order.type === t ? 'bg-white text-[#C81D25] shadow-xs' : 'text-[#646B76]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        {/* Customer & Seat Bar */}
        <div className="px-4 py-2 border-b border-[#EEF0F3] flex items-center gap-2 bg-[#FAFAFB] shrink-0">
          <UserPlus className="w-3.5 h-3.5 text-[#646B76] shrink-0" />
          <select
            aria-label="Select customer"
            value={order.customerId || ''}
            onChange={(e) => {
              const c = customers.find((x) => x.id === e.target.value);
              onUpdateOrder({ ...order, customerId: c?.id || null, customerName: c?.name || (order.tableName ? `Table ${order.tableName}` : 'Walk-in Guest') });
            }}
            className="flex-1 h-8 px-2 rounded border border-[#E2E5E9] text-xs bg-white truncate"
          >
            <option value="">Walk-in / Anonymous Guest</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.loyaltyPoints} pts · {fmtMoney(c.eWalletBalance, branch.currency)})
              </option>
            ))}
          </select>
          <select
            aria-label="Seat number"
            value={activeSeat}
            onChange={(e) => setActiveSeat(Number(e.target.value))}
            className="h-8 px-2 rounded border border-[#E2E5E9] text-xs font-mono bg-white"
          >
            {[1, 2, 3, 4, 5, 6].map((s) => (
              <option key={s} value={s}>S{s}</option>
            ))}
          </select>
        </div>

        {/* Automated Combo Upsell Banner */}
        {comboSuggestion && (
          <div className="mx-3 mt-2.5 px-3 py-2 bg-[#FDF2F2] border border-[#F5C2C4] rounded-lg flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-start gap-2 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-[#C81D25] mt-0.5 shrink-0" />
              <div className="text-[11px] text-[#7A1015] truncate">
                Upgrade to <strong>{comboSuggestion.combo.name}</strong> ({fmtMoney(comboSuggestion.combo.price, branch.currency)})
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const remaining = order.items.filter((i) => i.id !== comboSuggestion.sourceLine.id);
                const comboLine: OrderItem = {
                  id: `oi-${Date.now()}`,
                  menuItemId: comboSuggestion.combo.id,
                  name: comboSuggestion.combo.name,
                  variantName: comboSuggestion.combo.variants[0]?.name,
                  printerRoute: comboSuggestion.combo.printerRoute,
                  course: comboSuggestion.combo.courseDefault,
                  seat: comboSuggestion.sourceLine.seat,
                  qty: 1,
                  unitPrice: comboSuggestion.combo.price,
                  discountPct: 0,
                  taxRate: comboSuggestion.combo.taxRate,
                  notes: 'Upgraded combo bundle',
                  courseHeld: false,
                  kdsStage: 'To Cook',
                  sentToKitchen: false,
                };
                onUpdateOrder(recalc([...remaining, comboLine]));
              }}
              className="px-2 py-1 rounded bg-[#C81D25] text-white text-[10px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              Upgrade
            </button>
          </div>
        )}

        {/* Order Lines */}
        <div className="flex-1 overflow-auto divide-y divide-[#EEF0F3]">
          {order.items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 text-[#8C95A2]">
              <Flame className="w-8 h-8 mb-2 opacity-40" />
              <p className="text-sm font-medium text-[#4B5563]">Start adding dishes</p>
              <p className="text-xs mt-1">Tap any menu item on the right or scan a barcode.</p>
            </div>
          ) : (
            order.items.map((line) => {
              const selected = line.id === selectedLineId;
              const lineTotal = line.qty * line.unitPrice * (1 - line.discountPct / 100);
              return (
                <div
                  key={line.id}
                  onClick={() => setSelectedLineId(line.id)}
                  className={`px-4 py-2.5 cursor-pointer transition-colors ${selected ? 'bg-[#FDF2F2]/70' : 'hover:bg-[#FAFAFB]'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#181A1F] truncate">
                        <span className="font-mono text-[#C81D25] mr-1.5 tabular-nums">{line.qty}×</span>
                        {line.name}
                      </div>
                      <div className="text-[11px] text-[#646B76] mt-0.5 flex flex-wrap items-center gap-1.5">
                        {line.variantName && <span>{line.variantName}</span>}
                        <span>· {line.course}</span>
                        <span>· S{line.seat}</span>
                        <span>· {line.printerRoute}</span>
                        {line.courseHeld && <span className="text-[#D97706] font-semibold">· Held</span>}
                        {line.sentToKitchen && !line.courseHeld && <span className="text-[#2F855A] font-medium">· Sent</span>}
                      </div>
                      {(line.notes || line.allergies) && (
                        <div className="text-[11px] text-[#92400E] mt-0.5">
                          {line.allergies ? `Allergy: ${line.allergies} · ` : ''}
                          {line.notes}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-xs font-semibold text-[#181A1F] tabular-nums">
                        {fmtMoney(lineTotal, branch.currency)}
                      </div>
                      {line.discountPct > 0 && (
                        <div className="text-[10px] text-[#2F855A] font-mono">-{line.discountPct}%</div>
                      )}
                    </div>
                  </div>
                  {selected && (
                    <div className="mt-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setNoteItemId(line.id);
                          setNoteText(line.notes);
                          setNoteAllergy(line.allergies || '');
                          setNoteSpice(line.spiceLevel || 'Medium');
                        }}
                        className="px-2 py-1 rounded border border-[#D4D8DF] bg-white text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <MessageSquare className="w-3 h-3" /> Kitchen Note
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const next = order.items.map((l) => (l.id === line.id ? { ...l, courseHeld: !l.courseHeld } : l));
                          onUpdateOrder(recalc(next));
                        }}
                        className="px-2 py-1 rounded border border-[#D4D8DF] bg-white text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                      >
                        {line.courseHeld ? <PlayCircle className="w-3 h-3 text-[#2F855A]" /> : <PauseCircle className="w-3 h-3 text-[#D97706]" />}
                        {line.courseHeld ? 'Fire Course' : 'Hold'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Course Fire Strip */}
        {order.items.length > 0 && (
          <div className="px-3 py-1.5 border-t border-[#EEF0F3] bg-[#FAFAFB] flex items-center gap-1 overflow-x-auto shrink-0">
            <span className="text-[10px] text-[#646B76] font-medium mr-1">Course:</span>
            {COURSES.map((c) => {
              const items = order.items.filter((i) => i.course === c);
              if (!items.length) return null;
              const held = items.some((i) => i.courseHeld);
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => toggleHoldCourse(c)}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer whitespace-nowrap ${
                    held ? 'border-[#D97706] bg-[#FFFBEB] text-[#92400E]' : 'border-[#2F855A] bg-[#EBF8EE] text-[#1E6040]'
                  }`}
                >
                  {c} · {held ? 'Held' : 'Fired'}
                </button>
              );
            })}
          </div>
        )}

        {/* Totals */}
        <div className="px-4 py-2.5 border-t border-[#E2E5E9] bg-white text-xs space-y-0.5 shrink-0">
          <div className="flex justify-between text-[#646B76]">
            <span>Subtotal {order.discountTotal > 0 ? `(−${fmtMoney(order.discountTotal, branch.currency)} disc)` : ''}</span>
            <span className="font-mono tabular-nums">{fmtMoney(order.subtotal - order.discountTotal, branch.currency)}</span>
          </div>
          <div className="flex justify-between text-[#646B76]">
            <span>Tax ({branch.taxRate}%){order.serviceCharge > 0 ? ` + Service (${branch.serviceChargeRate}%)` : ''}</span>
            <span className="font-mono tabular-nums">{fmtMoney(order.taxTotal + order.serviceCharge, branch.currency)}</span>
          </div>
          <div className="flex justify-between text-base font-bold text-[#181A1F] pt-1">
            <span>Total</span>
            <span className="font-mono tabular-nums">{fmtMoney(order.total, branch.currency)}</span>
          </div>
        </div>

        {/* Action Buttons + Compact Numpad */}
        <div className="p-3 border-t border-[#E2E5E9] bg-[#F8F9FA] shrink-0 space-y-2">
          {feedback && <div className="text-center text-[11px] font-semibold text-[#2F855A]">{feedback}</div>}
          <div className="grid grid-cols-6 gap-1">
            {(['qty', 'disc', 'price'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setNumpadMode(m)}
                className={`col-span-2 h-7 rounded text-[11px] font-semibold capitalize cursor-pointer ${
                  numpadMode === m ? 'bg-[#181A1F] text-white' : 'bg-white border border-[#D4D8DF] text-[#4B5563]'
                }`}
              >
                {m === 'qty' ? 'Qty' : m === 'disc' ? 'Disc %' : 'Price'}
              </button>
            ))}
            {['-', '+', '1', '2', '3', 'DEL'].map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => applyNumpad(k)}
                className={`h-8 rounded border text-xs font-mono font-semibold cursor-pointer flex items-center justify-center ${
                  k === 'DEL' ? 'border-[#F5C2C4] bg-[#FDF2F2] text-[#C81D25]' : 'border-[#D4D8DF] bg-white hover:bg-[#F1F3F6] text-[#181A1F]'
                }`}
              >
                {k === 'DEL' ? <Trash2 className="w-3.5 h-3.5" /> : k}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={saving || order.items.length === 0}
              onClick={sendToKitchen}
              className="h-11 rounded-lg bg-[#181A1F] hover:bg-[#2C303A] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Send className="w-4 h-4" /> Send to Kitchen
            </button>
            <button
              type="button"
              disabled={saving || order.items.length === 0}
              onClick={openPayment}
              className="h-11 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <CreditCard className="w-4 h-4" /> Payment
            </button>
          </div>
        </div>
      </div>

      {/* RIGHT: Search, Categories & Product Grid */}
      <div className="flex-1 flex flex-col min-w-0 h-[52%] lg:h-full">
        {/* Search & Category Tabs */}
        <div className="bg-white border-b border-[#E2E5E9] p-3.5 space-y-2.5 shrink-0">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#8C95A2] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search dish, SKU, or scan barcode (Enter to add)…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleBarcodeEnter();
                }}
                className="w-full h-10 pl-9 pr-3 rounded-lg border border-[#D4D8DF] text-sm focus:outline-none focus:border-[#C81D25]"
              />
            </div>
            <div className="hidden sm:flex items-center gap-1 text-xs text-[#646B76] px-2">
              <Barcode className="w-4 h-4" /> Barcode ready
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  cat === category ? 'bg-[#C81D25] text-white' : 'bg-[#F1F3F6] text-[#4B5563] hover:bg-[#E5E8EC]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Product Grid */}
        <div className="flex-1 overflow-auto p-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
            {filteredMenu.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={item.snoozed}
                onClick={() => handleMenuClick(item)}
                className={`bg-white border rounded-xl overflow-hidden text-left transition-all flex flex-col ${
                  item.snoozed
                    ? 'border-[#E2E5E9] opacity-55 cursor-not-allowed'
                    : 'border-[#E2E5E9] hover:border-[#C81D25] hover:shadow-sm cursor-pointer'
                }`}
              >
                <div className="relative">
                  <MenuItemImage src={item.image} alt={item.name} category={item.category} className="h-28 w-full" />
                  {item.snoozed && (
                    <div className="absolute inset-0 bg-black/55 flex items-center justify-center text-white text-xs font-bold">
                      Snoozed / Sold Out
                    </div>
                  )}
                </div>
                <div className="p-2.5 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-semibold text-[#181A1F] leading-snug line-clamp-2">{item.name}</div>
                    <div className="text-[11px] text-[#646B76] mt-0.5 flex items-center gap-1">
                      <span>{item.spiceLevel !== 'None' ? item.spiceLevel : item.subCategory}</span>
                      {item.soldByWeight && (
                        <span className="inline-flex items-center gap-0.5 text-[#181A1F]">
                          · <Scale className="w-3 h-3" /> Scale
                        </span>
                      )}
                      {item.variants.length > 1 && <span>· {item.variants.length} sizes</span>}
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="font-mono text-sm font-bold text-[#C81D25] tabular-nums">
                      {fmtMoney(item.price, branch.currency)}
                      {item.soldByWeight ? '/kg' : ''}
                    </span>
                    <span className="text-[10px] text-[#646B76]">{item.printerRoute}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Variant Picker Modal */}
      {variantItem && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#E2E5E9] shadow-xl w-full max-w-[380px] p-5">
            <h3 className="font-display font-bold text-base text-[#181A1F]">{variantItem.name}</h3>
            <p className="text-xs text-[#646B76] mt-1 mb-4">Select size or variant</p>
            <div className="space-y-2">
              {variantItem.variants.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    addItemToOrder(variantItem, v.name, v.priceDelta, 1);
                    setVariantItem(null);
                  }}
                  className="w-full px-4 py-3 rounded-lg border border-[#D4D8DF] hover:border-[#C81D25] hover:bg-[#FDF2F2] flex items-center justify-between text-sm cursor-pointer"
                >
                  <span className="font-medium text-[#181A1F]">{v.name}</span>
                  <span className="font-mono font-bold text-[#C81D25] tabular-nums">
                    {fmtMoney(variantItem.price + v.priceDelta, branch.currency)}
                  </span>
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setVariantItem(null)} className="mt-4 w-full h-9 rounded-lg border border-[#D4D8DF] text-xs font-medium cursor-pointer">
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Weighing Scale Modal */}
      {weightItem && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#E2E5E9] shadow-xl w-full max-w-[360px] p-5">
            <div className="flex items-center gap-2 mb-1">
              <Scale className="w-4 h-4 text-[#C81D25]" />
              <h3 className="font-display font-bold text-base text-[#181A1F]">Digital Scale Weight</h3>
            </div>
            <p className="text-xs text-[#646B76] mb-4">{weightItem.name} — {fmtMoney(weightItem.price, branch.currency)} per kg</p>
            <input
              type="number"
              min="0.1"
              step="0.05"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              className="w-full h-12 px-4 rounded-lg border border-[#D4D8DF] font-mono text-xl font-bold text-center tabular-nums"
            />
            <div className="flex gap-1.5 mt-3">
              {['0.25', '0.50', '0.75', '1.00'].map((w) => (
                <button key={w} type="button" onClick={() => setWeightKg(w)} className="flex-1 h-8 rounded border border-[#D4D8DF] text-xs font-mono cursor-pointer hover:bg-[#F6F7F8]">
                  {w} kg
                </button>
              ))}
            </div>
            <div className="flex justify-between text-sm font-bold mt-4 pt-3 border-t border-[#E2E5E9]">
              <span>Calculated Price</span>
              <span className="font-mono text-[#C81D25] tabular-nums">
                {fmtMoney(weightItem.price * (Number(weightKg) || 0), branch.currency)}
              </span>
            </div>
            <div className="flex gap-2 mt-4">
              <button type="button" onClick={() => setWeightItem(null)} className="flex-1 h-10 rounded-lg border border-[#D4D8DF] text-xs font-medium cursor-pointer">Cancel</button>
              <button
                type="button"
                onClick={() => {
                  const qty = Math.max(0.05, Number(weightKg) || 0.5);
                  addItemToOrder(weightItem, `${qty} kg`, 0, qty);
                  setWeightItem(null);
                }}
                className="flex-1 h-10 rounded-lg bg-[#C81D25] text-white text-xs font-semibold cursor-pointer"
              >
                Add to Order
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Kitchen Notes / Allergy Modal */}
      {noteTarget && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#E2E5E9] shadow-xl w-full max-w-[400px] p-5">
            <h3 className="font-display font-bold text-base text-[#181A1F]">Kitchen Note &amp; Modifiers</h3>
            <p className="text-xs text-[#646B76] mt-0.5 mb-4">{noteTarget.name}</p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#3F4652] mb-1">Spice Level</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {['Mild', 'Medium', 'Hot', 'Fiery'].map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => setNoteSpice(sp)}
                      className={`h-8 rounded border text-xs font-semibold cursor-pointer ${noteSpice === sp ? 'bg-[#C81D25] text-white border-[#C81D25]' : 'border-[#D4D8DF]'}`}
                    >
                      {sp}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3F4652] mb-1">Allergy Alert</label>
                <input
                  type="text"
                  placeholder="e.g. No peanuts, gluten-free, dairy-free"
                  value={noteAllergy}
                  onChange={(e) => setNoteAllergy(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3F4652] mb-1">Preparation Note</label>
                <textarea
                  rows={2}
                  placeholder="e.g. Sauce on side, crispy extra well done"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  className="w-full p-3 rounded-lg border border-[#D4D8DF] text-sm"
                />
              </div>
            </div>
            <div className="flex gap-2 mt-4">
              <button type="button" onClick={() => setNoteItemId(null)} className="flex-1 h-10 rounded-lg border border-[#D4D8DF] text-xs font-medium cursor-pointer">Cancel</button>
              <button
                type="button"
                onClick={() => {
                  const next = order.items.map((l) =>
                    l.id === noteTarget.id ? { ...l, notes: noteText, allergies: noteAllergy, spiceLevel: noteSpice } : l
                  );
                  onUpdateOrder(recalc(next));
                  setNoteItemId(null);
                }}
                className="flex-1 h-10 rounded-lg bg-[#C81D25] text-white text-xs font-semibold cursor-pointer"
              >
                Save Note
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {payOpen && (
        <PaymentModal
          order={order}
          branch={branch}
          customer={attachedCustomer}
          giftCards={giftCards}
          onClose={() => setPayOpen(false)}
          onConfirmPay={(payload) => onPayOrder(order.id, payload)}
        />
      )}
    </div>
  );
}
