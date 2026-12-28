import { useState } from 'react';
import { X, Printer, CheckCircle2, Trash2, Plus, Split } from 'lucide-react';
import { LOGO_URL } from '../data/seedData.ts';
import { fmtMoney } from '../services/api.ts';
import type { Branch, Customer, GiftCard, Order, PaymentEntry, PaymentMethod } from '../types/pos.ts';

interface PaymentModalProps {
  order: Order;
  branch: Branch;
  customer?: Customer;
  giftCards: GiftCard[];
  onClose: () => void;
  onConfirmPay: (payload: {
    payments: PaymentEntry[];
    tipAmount: number;
    invoiceRequested: boolean;
    companyName?: string;
  }) => Promise<Order>;
}

const FX_RATES: Record<string, number> = { USD: 1, EUR: 0.92, GBP: 0.79, INR: 83.5 };
const METHODS: PaymentMethod[] = ['Cash', 'Card', 'External Terminal', 'eWallet', 'Gift Card', 'Check'];

export function PaymentModal({
  order,
  branch,
  customer,
  giftCards,
  onClose,
  onConfirmPay,
}: PaymentModalProps) {
  const [splitMode, setSplitMode] = useState<'full' | 'even' | 'seat' | 'item'>('full');
  const [splitWays, setSplitWays] = useState(2);
  const [tipPct, setTipPct] = useState<number>(10);
  const [customTip, setCustomTip] = useState('');
  const [currency, setCurrency] = useState(branch.currency || 'USD');
  const [invoiceRequested, setInvoiceRequested] = useState(Boolean(order.invoiceRequested));
  const [companyName, setCompanyName] = useState(order.companyName || customer?.company || '');
  const [giftCode, setGiftCode] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('Card');
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [selectedSeat, setSelectedSeat] = useState(1);

  const baseNet = Math.max(0, order.subtotal - order.discountTotal);
  const tipAmount = customTip !== '' ? Math.max(0, Number(customTip) || 0) : Number(((baseNet * tipPct) / 100).toFixed(2));
  const alreadyPaid = order.payments.reduce((s, p) => s + p.amount, 0);
  const grandTotal = Number((baseNet + order.serviceCharge + order.taxTotal + (order.deliveryFee || 0) + tipAmount).toFixed(2));
  const dueTotal = Number(Math.max(0, grandTotal - alreadyPaid).toFixed(2));

  const seats = Array.from(new Set(order.items.map((i) => i.seat))).sort((a, b) => a - b);

  function computeSplitTarget(): number {
    if (splitMode === 'even') return Number((dueTotal / Math.max(2, splitWays)).toFixed(2));
    if (splitMode === 'seat') {
      const sum = order.items
        .filter((i) => i.seat === selectedSeat)
        .reduce((s, i) => s + i.qty * i.unitPrice * (1 - i.discountPct / 100) * (1 + i.taxRate / 100), 0);
      return Number(Math.min(dueTotal, sum).toFixed(2));
    }
    if (splitMode === 'item') {
      const sum = order.items
        .filter((i) => selectedItemIds.includes(i.id))
        .reduce((s, i) => s + i.qty * i.unitPrice * (1 - i.discountPct / 100) * (1 + i.taxRate / 100), 0);
      return Number(Math.min(dueTotal, sum).toFixed(2));
    }
    return dueTotal;
  }

  const [pendingPayments, setPendingPayments] = useState<PaymentEntry[]>([]);
  const [entryAmount, setEntryAmount] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);

  const pendingTotal = pendingPayments.reduce((s, p) => s + p.amount, 0);
  const remaining = Number(Math.max(0, dueTotal - pendingTotal).toFixed(2));
  const targetAmount = entryAmount !== '' ? Math.max(0, Number(entryAmount) || 0) : splitMode === 'full' ? remaining : computeSplitTarget();
  const changeDue = pendingTotal > dueTotal ? Number((pendingTotal - dueTotal).toFixed(2)) : 0;

  function addPaymentLine() {
    setError('');
    const amt = Number(targetAmount.toFixed(2));
    if (amt <= 0) {
      setError('Enter a payment amount greater than zero.');
      return;
    }
    if (method === 'Gift Card') {
      const gc = giftCards.find((g) => g.code.toUpperCase() === giftCode.trim().toUpperCase() && g.active);
      if (!gc) {
        setError('Gift card code not found or inactive.');
        return;
      }
      if (gc.balance < amt) {
        setError(`Gift card balance is only ${fmtMoney(gc.balance, branch.currency)}.`);
        return;
      }
    }
    if (method === 'eWallet') {
      if (!customer) {
        setError('Select a customer on the order before paying with eWallet.');
        return;
      }
      if (customer.eWalletBalance < amt) {
        setError(`Customer eWallet balance is ${fmtMoney(customer.eWalletBalance, branch.currency)}.`);
        return;
      }
    }

    const entry: PaymentEntry = {
      id: `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      method,
      amount: amt,
      currency,
      fxRate: FX_RATES[currency] || 1,
      giftCardCode: method === 'Gift Card' ? giftCode.trim().toUpperCase() : undefined,
      reference: method === 'External Terminal' ? `TERM-${Math.floor(1000 + Math.random() * 8999)}` : undefined,
      timestamp: new Date().toISOString(),
    };
    setPendingPayments([...pendingPayments, entry]);
    setEntryAmount('');
  }

  async function finalizePayment() {
    setError('');
    const list =
      pendingPayments.length > 0
        ? pendingPayments
        : [
            {
              id: `tmp-${Date.now()}`,
              method,
              amount: Number((targetAmount || dueTotal).toFixed(2)),
              currency,
              fxRate: FX_RATES[currency] || 1,
              giftCardCode: method === 'Gift Card' ? giftCode.trim().toUpperCase() : undefined,
              timestamp: new Date().toISOString(),
            },
          ];

    setSubmitting(true);
    try {
      const updated = await onConfirmPay({
        payments: list,
        tipAmount,
        invoiceRequested,
        companyName: invoiceRequested ? companyName : undefined,
      });
      setReceiptOrder(updated);
    } catch (err: any) {
      setError(err?.message || 'Payment failed.');
    } finally {
      setSubmitting(false);
    }
  }

  if (receiptOrder) {
    return (
      <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
        <div className="bg-white rounded-xl border border-[#E2E5E9] shadow-2xl w-full max-w-[400px] overflow-hidden">
          <div id="printable-receipt" className="p-6 text-center">
            <img src={LOGO_URL} alt="Hot Chilly Restaurant" referrerPolicy="no-referrer" className="w-16 h-16 mx-auto object-contain rounded-full mb-2" />
            <h3 className="font-display font-bold text-base text-[#181A1F]">HOT CHILLY RESTAURANT</h3>
            <p className="text-[11px] text-[#646B76]">{branch.name} · {branch.address}</p>
            <p className="text-[11px] text-[#646B76] font-mono mt-1">
              Order {receiptOrder.orderNumber} · {new Date().toLocaleString()}
            </p>
            {receiptOrder.invoiceRequested && receiptOrder.companyName && (
              <p className="text-xs font-semibold text-[#181A1F] mt-2">
                Invoice: {receiptOrder.companyName}
              </p>
            )}
            <div className="border-t border-b border-dashed border-[#CBD2D9] my-4 py-3 text-left space-y-1.5 text-xs">
              {receiptOrder.items.map((item) => (
                <div key={item.id} className="flex justify-between gap-2">
                  <span className="text-[#181A1F]">
                    {item.qty}× {item.name}
                    {item.variantName ? ` (${item.variantName})` : ''}
                  </span>
                  <span className="font-mono tabular-nums">
                    {fmtMoney(item.qty * item.unitPrice * (1 - item.discountPct / 100), branch.currency)}
                  </span>
                </div>
              ))}
            </div>
            <div className="space-y-1 text-xs text-[#4B5563]">
              <div className="flex justify-between"><span>Subtotal</span><span className="font-mono tabular-nums">{fmtMoney(receiptOrder.subtotal, branch.currency)}</span></div>
              {receiptOrder.discountTotal > 0 && <div className="flex justify-between text-[#2F855A]"><span>Discount</span><span className="font-mono tabular-nums">-{fmtMoney(receiptOrder.discountTotal, branch.currency)}</span></div>}
              {receiptOrder.serviceCharge > 0 && <div className="flex justify-between"><span>Service Charge</span><span className="font-mono tabular-nums">{fmtMoney(receiptOrder.serviceCharge, branch.currency)}</span></div>}
              <div className="flex justify-between"><span>Tax ({branch.taxRate}%)</span><span className="font-mono tabular-nums">{fmtMoney(receiptOrder.taxTotal, branch.currency)}</span></div>
              {receiptOrder.tipAmount > 0 && <div className="flex justify-between"><span>Tip</span><span className="font-mono tabular-nums">{fmtMoney(receiptOrder.tipAmount, branch.currency)}</span></div>}
              <div className="flex justify-between font-bold text-sm text-[#181A1F] pt-2 border-t border-[#E2E5E9]">
                <span>Total</span>
                <span className="font-mono tabular-nums">{fmtMoney(receiptOrder.total, branch.currency)}</span>
              </div>
              {receiptOrder.payments.map((p) => (
                <div key={p.id} className="flex justify-between text-[11px] text-[#646B76]">
                  <span>Paid · {p.method}</span>
                  <span className="font-mono tabular-nums">{fmtMoney(p.amount, branch.currency)}</span>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-[#2F855A] mt-4">
              <CheckCircle2 className="w-4 h-4" />
              {receiptOrder.status === 'Paid' ? 'Paid in Full · Inventory Updated' : 'Partial Split Payment Recorded'}
            </div>
          </div>
          <div className="p-4 bg-[#F6F7F8] border-t border-[#E2E5E9] flex gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex-1 h-10 rounded-lg border border-[#D4D8DF] bg-white hover:bg-[#F1F3F6] text-xs font-semibold text-[#181A1F] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" /> Print Receipt
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-10 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] text-white text-xs font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-auto">
      <div className="bg-white rounded-xl border border-[#E2E5E9] shadow-2xl w-full max-w-[820px] grid grid-cols-1 md:grid-cols-12 overflow-hidden">
        {/* Left: Bill Split & Tip Controls */}
        <div className="md:col-span-5 bg-[#F8F9FA] p-5 border-b md:border-b-0 md:border-r border-[#E2E5E9] flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-[#181A1F]">
                Checkout · {order.orderNumber}
              </h3>
              <span className="text-xs text-[#646B76]">{order.tableName || order.type}</span>
            </div>

            <div>
              <div className="text-xs font-medium text-[#3F4652] mb-1.5 flex items-center gap-1.5">
                <Split className="w-3.5 h-3.5" /> Split Bill Mode
              </div>
              <div className="grid grid-cols-4 gap-1 p-1 bg-[#E9ECEF] rounded-lg text-[11px] font-semibold">
                {(['full', 'even', 'seat', 'item'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setSplitMode(mode)}
                    className={`py-1.5 rounded-md capitalize cursor-pointer ${splitMode === mode ? 'bg-white text-[#181A1F] shadow-xs' : 'text-[#646B76]'}`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
              {splitMode === 'even' && (
                <div className="flex items-center justify-between mt-2 text-xs">
                  <span className="text-[#646B76]">Split evenly between:</span>
                  <div className="flex items-center gap-1.5">
                    {[2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setSplitWays(n)}
                        className={`w-7 h-7 rounded border text-xs font-mono cursor-pointer ${splitWays === n ? 'bg-[#181A1F] text-white border-[#181A1F]' : 'bg-white border-[#D4D8DF]'}`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {splitMode === 'seat' && (
                <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                  {(seats.length ? seats : [1]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSelectedSeat(s)}
                      className={`px-2.5 py-1 rounded border text-xs cursor-pointer ${selectedSeat === s ? 'bg-[#181A1F] text-white border-[#181A1F]' : 'bg-white border-[#D4D8DF]'}`}
                    >
                      Seat {s}
                    </button>
                  ))}
                </div>
              )}
              {splitMode === 'item' && (
                <div className="mt-2 max-h-28 overflow-auto space-y-1 border border-[#E2E5E9] bg-white rounded-lg p-2">
                  {order.items.map((item) => (
                    <label key={item.id} className="flex items-center justify-between text-xs gap-2 cursor-pointer">
                      <span className="flex items-center gap-1.5 truncate">
                        <input
                          type="checkbox"
                          checked={selectedItemIds.includes(item.id)}
                          onChange={(e) => {
                            if (e.target.checked) setSelectedItemIds([...selectedItemIds, item.id]);
                            else setSelectedItemIds(selectedItemIds.filter((id) => id !== item.id));
                          }}
                        />
                        <span className="truncate">{item.qty}× {item.name}</span>
                      </span>
                      <span className="font-mono tabular-nums">{fmtMoney(item.qty * item.unitPrice, branch.currency)}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="text-xs font-medium text-[#3F4652] mb-1.5">Staff Tip</div>
              <div className="grid grid-cols-4 gap-1.5">
                {[0, 10, 15, 20].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => { setTipPct(pct); setCustomTip(''); }}
                    className={`h-8 rounded-lg border text-xs font-semibold cursor-pointer ${customTip === '' && tipPct === pct ? 'bg-[#181A1F] text-white border-[#181A1F]' : 'bg-white border-[#D4D8DF]'}`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
              <input
                type="number"
                min="0"
                step="0.5"
                placeholder="Or fixed tip amount…"
                value={customTip}
                onChange={(e) => setCustomTip(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[#D4D8DF] bg-white text-xs font-mono mt-2"
              />
            </div>

            <div className="pt-2 border-t border-[#E2E5E9] space-y-1">
              <label className="flex items-center gap-2 text-xs font-medium text-[#181A1F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={invoiceRequested}
                  onChange={(e) => setInvoiceRequested(e.target.checked)}
                />
                Generate Corporate Invoice
              </label>
              {invoiceRequested && (
                <input
                  type="text"
                  placeholder="Company / Tax Entity Name"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#D4D8DF] bg-white text-xs"
                />
              )}
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-[#E2E5E9] space-y-1 text-xs">
            <div className="flex justify-between"><span>Subtotal</span><span className="font-mono tabular-nums">{fmtMoney(order.subtotal, branch.currency)}</span></div>
            {order.discountTotal > 0 && <div className="flex justify-between text-[#2F855A]"><span>Discount</span><span className="font-mono tabular-nums">-{fmtMoney(order.discountTotal, branch.currency)}</span></div>}
            {order.serviceCharge > 0 && <div className="flex justify-between"><span>Service Charge ({branch.serviceChargeRate}%)</span><span className="font-mono tabular-nums">{fmtMoney(order.serviceCharge, branch.currency)}</span></div>}
            <div className="flex justify-between"><span>Tax ({branch.taxRate}%)</span><span className="font-mono tabular-nums">{fmtMoney(order.taxTotal, branch.currency)}</span></div>
            <div className="flex justify-between"><span>Tip</span><span className="font-mono tabular-nums">{fmtMoney(tipAmount, branch.currency)}</span></div>
            <div className="flex justify-between text-base font-bold text-[#181A1F] pt-2 border-t border-[#E2E5E9]">
              <span>Balance Due</span>
              <span className="font-mono tabular-nums text-[#C81D25]">{fmtMoney(dueTotal, branch.currency)}</span>
            </div>
            {currency !== branch.currency && (
              <div className="text-[11px] text-[#646B76] text-right font-mono">
                ≈ {(dueTotal * (FX_RATES[currency] || 1)).toFixed(2)} {currency}
              </div>
            )}
          </div>
        </div>

        {/* Right: Payment Methods & Mixed Payments */}
        <div className="md:col-span-7 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-[#646B76]">Currency:</span>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="h-8 px-2 rounded border border-[#D4D8DF] text-xs font-mono bg-white"
                >
                  {Object.keys(FX_RATES).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg hover:bg-[#F1F3F6] flex items-center justify-center cursor-pointer">
                <X className="w-4 h-4 text-[#646B76]" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 mb-4">
              {METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethod(m)}
                  className={`h-11 px-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    method === m ? 'border-[#C81D25] bg-[#FDF2F2] text-[#C81D25]' : 'border-[#D4D8DF] hover:bg-[#F6F7F8] text-[#181A1F]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            {method === 'Gift Card' && (
              <input
                type="text"
                placeholder="Enter Gift Card Code (e.g. CHILLY-50-AA)"
                value={giftCode}
                onChange={(e) => setGiftCode(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm font-mono uppercase mb-3"
              />
            )}
            {method === 'eWallet' && (
              <div className="text-xs text-[#4B5563] mb-3 px-3 py-2 bg-[#F8F9FA] rounded-lg border border-[#E2E5E9]">
                {customer ? `${customer.name} · eWallet Balance: ${fmtMoney(customer.eWalletBalance, branch.currency)}` : 'No customer attached to this order.'}
              </div>
            )}

            <div className="flex gap-2 mb-4">
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder={targetAmount.toFixed(2)}
                value={entryAmount}
                onChange={(e) => setEntryAmount(e.target.value)}
                className="flex-1 h-11 px-3.5 rounded-lg border border-[#D4D8DF] font-mono text-base font-semibold tabular-nums"
              />
              <button
                type="button"
                onClick={addPaymentLine}
                className="h-11 px-4 rounded-lg bg-[#181A1F] hover:bg-[#2C303A] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" /> Add Split
              </button>
            </div>

            {error && (
              <div className="mb-3 px-3 py-2 bg-[#FDF2F2] border border-[#F5C2C4] rounded-lg text-xs text-[#C81D25]">
                {error}
              </div>
            )}

            <div className="space-y-2 min-h-[120px]">
              <div className="text-xs font-medium text-[#646B76]">Tendered Payments</div>
              {pendingPayments.length === 0 ? (
                <div className="p-4 border border-dashed border-[#D4D8DF] rounded-lg text-center text-xs text-[#646B76]">
                  Click <strong>Validate &amp; Pay</strong> for a single {method} payment of {fmtMoney(targetAmount, branch.currency)}, or click <strong>Add Split</strong> to combine methods.
                </div>
              ) : (
                pendingPayments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between px-3 py-2 bg-[#F8F9FA] rounded-lg border border-[#E2E5E9] text-xs">
                    <span className="font-medium text-[#181A1F]">
                      {p.method}{p.giftCardCode ? ` (${p.giftCardCode})` : ''}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold tabular-nums">{fmtMoney(p.amount, branch.currency)}</span>
                      <button
                        type="button"
                        onClick={() => setPendingPayments(pendingPayments.filter((x) => x.id !== p.id))}
                        className="text-[#646B76] hover:text-[#C81D25] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="pt-4 mt-4 border-t border-[#E2E5E9]">
            <div className="flex items-center justify-between text-xs mb-3">
              <span className="text-[#646B76]">
                {changeDue > 0 ? 'Change to return:' : 'Remaining due:'}
              </span>
              <span className={`font-mono font-bold text-sm tabular-nums ${changeDue > 0 ? 'text-[#2F855A]' : 'text-[#181A1F]'}`}>
                {fmtMoney(changeDue > 0 ? changeDue : remaining, branch.currency)}
              </span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-11 px-4 rounded-lg border border-[#D4D8DF] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={finalizePayment}
                className="flex-1 h-11 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
              >
                {submitting ? 'Processing…' : 'Validate & Print Receipt'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
