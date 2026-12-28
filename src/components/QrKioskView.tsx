import { useState, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { QrCode, MonitorSmartphone, ShoppingCart, Plus, Minus, CheckCircle2, ArrowLeft, Sparkles } from 'lucide-react';
import { LOGO_URL } from '../data/seedData.ts';
import { MenuItemImage } from './MenuItemImage.tsx';
import { fmtMoney, apiRequest } from '../services/api.ts';
import type { FloorTable, MenuItem } from '../types/pos.ts';

interface QrKioskViewProps {
  modeDefault?: 'hub' | 'qr' | 'kiosk';
  standalone?: boolean;
  onExitStandalone?: () => void;
  onOrderCreated?: () => Promise<void>;
}

interface CartLine {
  menuItemId: string;
  name: string;
  variantName: string;
  unitPrice: number;
  qty: number;
  spiceLevel: string;
  notes: string;
}

export function QrKioskView({
  modeDefault = 'hub',
  standalone = false,
  onExitStandalone,
  onOrderCreated,
}: QrKioskViewProps) {
  const [mode, setMode] = useState<'hub' | 'qr' | 'kiosk'>(modeDefault);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<Array<{ id: string; name: string; seats: number }>>([]);
  const [selectedTableId, setSelectedTableId] = useState('');
  const [guestName, setGuestName] = useState('');
  const [category, setCategory] = useState('All');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submittedOrderNo, setSubmittedOrderNo] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest<{ menu: MenuItem[]; tables: Array<{ id: string; name: string; seats: number }> }>('/api/public/menu')
      .then((res) => {
        setMenu(res.menu);
        setTables(res.tables);
        if (res.tables[0]) setSelectedTableId(res.tables[0].id);
      })
      .catch(() => {});
  }, []);

  const categories = ['All', ...Array.from(new Set(menu.map((m) => m.category)))];
  const visibleMenu = menu.filter((m) => category === 'All' || m.category === category);
  const cartTotal = cart.reduce((s, c) => s + c.unitPrice * c.qty, 0);
  const comboOffer = !cart.some((c) => menu.find((m) => m.id === c.menuItemId)?.isCombo)
    ? menu.find((m) => m.isCombo && !m.snoozed)
    : null;

  function addToCart(item: MenuItem) {
    if (item.snoozed) return;
    const v = item.variants[0];
    const variantName = v?.name || 'Standard';
    const unitPrice = item.price + (v?.priceDelta || 0);
    const existing = cart.find((c) => c.menuItemId === item.id && c.variantName === variantName);
    if (existing) {
      setCart(cart.map((c) => (c.menuItemId === item.id && c.variantName === variantName ? { ...c, qty: c.qty + 1 } : c)));
    } else {
      setCart([
        ...cart,
        { menuItemId: item.id, name: item.name, variantName, unitPrice, qty: 1, spiceLevel: item.spiceLevel, notes: '' },
      ]);
    }
  }

  function updateQty(menuItemId: string, delta: number) {
    setCart(
      cart
        .map((c) => (c.menuItemId === menuItemId ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0)
    );
  }

  async function submitSelfOrder() {
    if (cart.length === 0) return;
    setError('');
    setSubmitting(true);
    try {
      const orderType = mode === 'kiosk' ? 'Kiosk' : 'QR Table';
      const res = await apiRequest<{ order: { orderNumber: string } }>('/api/public/self-order', {
        method: 'POST',
        body: JSON.stringify({
          type: orderType,
          tableId: orderType === 'QR Table' ? selectedTableId : undefined,
          customerName: guestName.trim() || (orderType === 'Kiosk' ? 'Kiosk Guest' : `Table ${tables.find((t) => t.id === selectedTableId)?.name || ''} Guest`),
          items: cart,
        }),
      });
      setSubmittedOrderNo(res.order.orderNumber);
      setCart([]);
      setGuestName('');
      if (onOrderCreated) await onOrderCreated();
    } catch (err: any) {
      setError(err?.message || 'Could not submit order.');
    } finally {
      setSubmitting(false);
    }
  }

  // Hub View: Printable QR Cards + Launch Buttons
  if (mode === 'hub' && !standalone) {
    const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://hotchilly.local';
    return (
      <div className="p-5 max-w-[1280px] mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-xl text-[#181A1F]">QR Self-Ordering &amp; Kiosk</h2>
            <p className="text-xs text-[#646B76] mt-0.5">
              Snoozed dishes disappear automatically across QR menus and walk-in kiosks. Orders go straight to KDS.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setMode('qr')}
              className="h-10 px-4 rounded-lg border border-[#D4D8DF] bg-white hover:bg-[#F6F7F8] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <QrCode className="w-4 h-4 text-[#C81D25]" /> Preview Guest QR Menu
            </button>
            <button
              type="button"
              onClick={() => setMode('kiosk')}
              className="h-10 px-4 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <MonitorSmartphone className="w-4 h-4" /> Launch Walk-In Kiosk
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {tables.map((t: Pick<FloorTable, 'id' | 'name' | 'seats'>) => (
            <div key={t.id} className="bg-white border border-[#E2E5E9] rounded-xl p-5 flex flex-col items-center text-center">
              <div className="flex items-center gap-2 mb-3">
                <img src={LOGO_URL} alt="Hot Chilly" referrerPolicy="no-referrer" className="w-6 h-6 rounded-full object-contain" />
                <span className="font-display font-bold text-xs text-[#181A1F]">HOT CHILLY</span>
              </div>
              <div className="p-2.5 bg-white border border-[#E2E5E9] rounded-lg">
                <QRCodeSVG value={`${baseUrl}/?mode=qr&table=${t.id}`} size={118} />
              </div>
              <div className="font-display font-bold text-base text-[#181A1F] mt-3">Table {t.name}</div>
              <div className="text-[11px] text-[#646B76]">{t.seats} seats · Scan to Order</div>
              <button
                type="button"
                onClick={() => {
                  setSelectedTableId(t.id);
                  setMode('qr');
                }}
                className="mt-3 w-full h-8 rounded-lg border border-[#D4D8DF] hover:border-[#C81D25] text-xs font-semibold text-[#181A1F] cursor-pointer"
              >
                Open Table Menu
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Interactive Guest QR Menu or Walk-In Kiosk
  return (
    <div className={`${standalone ? 'min-h-screen' : 'h-[calc(100vh-56px)]'} bg-[#F6F7F8] flex flex-col`}>
      <header className="bg-white border-b border-[#E2E5E9] px-5 py-3 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (standalone && onExitStandalone) onExitStandalone();
              else setMode('hub');
            }}
            className="h-9 px-3 rounded-lg border border-[#D4D8DF] hover:bg-[#F6F7F8] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> {standalone ? 'Staff Login' : 'Back'}
          </button>
          <img src={LOGO_URL} alt="Hot Chilly Restaurant" referrerPolicy="no-referrer" className="w-9 h-9 rounded-full object-contain border border-[#E2E5E9]" />
          <div>
            <div className="font-display font-bold text-sm text-[#181A1F]">
              HOT CHILLY RESTAURANT · {mode === 'kiosk' ? 'Self-Order Kiosk' : 'Table QR Menu'}
            </div>
            <div className="text-[11px] text-[#646B76]">
              {mode === 'kiosk' ? 'Tap dishes to order for takeaway or counter pickup' : 'Order directly from your table straight to our kitchen'}
            </div>
          </div>
        </div>

        {mode === 'qr' && (
          <select
            value={selectedTableId}
            onChange={(e) => setSelectedTableId(e.target.value)}
            className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs font-semibold bg-white"
          >
            {tables.map((t) => (
              <option key={t.id} value={t.id}>Table {t.name}</option>
            ))}
          </select>
        )}
      </header>

      {submittedOrderNo ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="bg-white border border-[#E2E5E9] rounded-xl p-10 max-w-[420px] w-full text-center shadow-sm">
            <CheckCircle2 className="w-12 h-12 text-[#2F855A] mx-auto mb-3" />
            <h3 className="font-display font-bold text-2xl text-[#181A1F]">Order Sent!</h3>
            <p className="font-mono text-3xl font-bold text-[#C81D25] mt-2">{submittedOrderNo}</p>
            <p className="text-sm text-[#646B76] mt-3">
              Our kitchen and bar received your ticket immediately. We will have your dishes ready fresh and hot!
            </p>
            <button
              type="button"
              onClick={() => setSubmittedOrderNo(null)}
              className="mt-6 w-full h-11 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] text-white text-sm font-semibold cursor-pointer"
            >
              Start Another Order
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
          <div className="flex-1 overflow-auto p-5">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-3 mb-3">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                    category === cat ? 'bg-[#C81D25] text-white' : 'bg-white border border-[#E2E5E9] text-[#4B5563]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {visibleMenu.map((item) => (
                <div key={item.id} className={`bg-white border border-[#E2E5E9] rounded-xl overflow-hidden flex flex-col ${item.snoozed ? 'opacity-55' : ''}`}>
                  <MenuItemImage src={item.image} alt={item.name} category={item.category} className="h-36 w-full" />
                  <div className="p-3.5 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="font-semibold text-sm text-[#181A1F]">{item.name}</div>
                      <p className="text-xs text-[#646B76] mt-1 line-clamp-2">{item.description}</p>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-base text-[#C81D25] tabular-nums">{fmtMoney(item.price)}</span>
                      <button
                        type="button"
                        disabled={item.snoozed}
                        onClick={() => addToCart(item)}
                        className="h-9 px-3.5 rounded-lg bg-[#181A1F] hover:bg-[#2C303A] disabled:bg-[#9AA5B1] text-white text-xs font-semibold cursor-pointer"
                      >
                        {item.snoozed ? 'Sold Out' : 'Add'}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <aside className="w-full lg:w-[360px] bg-white border-t lg:border-t-0 lg:border-l border-[#E2E5E9] p-5 flex flex-col shrink-0">
            <div className="flex items-center gap-2 font-display font-bold text-base text-[#181A1F] pb-3 border-b border-[#EEF0F3]">
              <ShoppingCart className="w-4 h-4 text-[#C81D25]" /> Your Order ({cart.reduce((s, c) => s + c.qty, 0)})
            </div>

            {comboOffer && cart.length > 0 && (
              <div className="mt-3 p-3 bg-[#FDF2F2] border border-[#F5C2C4] rounded-lg text-xs">
                <div className="font-semibold text-[#A6171E] flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" /> Save with a Combo
                </div>
                <div className="text-[#4B5563] mt-0.5">{comboOffer.name} · {fmtMoney(comboOffer.price)}</div>
                <button
                  type="button"
                  onClick={() => addToCart(comboOffer)}
                  className="mt-2 px-3 py-1 rounded bg-[#C81D25] text-white font-semibold cursor-pointer"
                >
                  Add Combo
                </button>
              </div>
            )}

            <div className="flex-1 overflow-auto py-3 space-y-2.5">
              {cart.length === 0 ? (
                <p className="text-xs text-[#646B76] text-center py-8">Tap any dish to add it to your order.</p>
              ) : (
                cart.map((c) => (
                  <div key={c.menuItemId} className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#181A1F] truncate">{c.name}</div>
                      <div className="font-mono text-[#646B76] tabular-nums">{fmtMoney(c.unitPrice * c.qty)}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button type="button" onClick={() => updateQty(c.menuItemId, -1)} className="w-7 h-7 rounded border border-[#D4D8DF] flex items-center justify-center cursor-pointer">
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-5 text-center font-mono font-semibold">{c.qty}</span>
                      <button type="button" onClick={() => updateQty(c.menuItemId, 1)} className="w-7 h-7 rounded border border-[#D4D8DF] flex items-center justify-center cursor-pointer">
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="pt-3 border-t border-[#E2E5E9] space-y-3">
              <input
                type="text"
                placeholder="Your name (optional)"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#D4D8DF] text-xs"
              />
              {error && <p className="text-xs text-[#C81D25]">{error}</p>}
              <div className="flex justify-between text-base font-bold">
                <span>Est. Subtotal</span>
                <span className="font-mono tabular-nums">{fmtMoney(cartTotal)}</span>
              </div>
              <button
                type="button"
                disabled={submitting || cart.length === 0}
                onClick={submitSelfOrder}
                className="w-full h-11 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
              >
                {submitting ? 'Sending Order…' : 'Place Order to Kitchen'}
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
