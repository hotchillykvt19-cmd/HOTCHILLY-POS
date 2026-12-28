import { useState, useMemo, type FormEvent } from 'react';
import {
  BarChart3,
  Package,
  UtensilsCrossed,
  BookOpenCheck,
  UserCog,
  Building2,
  Sparkles,
  Plus,
  AlertTriangle,
  Check,
  Search,
  Send,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { apiRequest, fmtMoney } from '../services/api.ts';
import type {
  AccountingEntry,
  BackendTab,
  Branch,
  CashMovement,
  CashSession,
  MenuItem,
  Order,
  PurchaseOrder,
  RawIngredient,
  Role,
  StaffShift,
  StaffUser,
} from '../types/pos.ts';

interface BackendOpsViewProps {
  branch: Branch;
  branches: Branch[];
  menu: MenuItem[];
  orders: Order[];
  ingredients: RawIngredient[];
  purchaseOrders: PurchaseOrder[];
  cashSessions: CashSession[];
  cashMovements: CashMovement[];
  accountingEntries: AccountingEntry[];
  shifts: StaffShift[];
  staff: StaffUser[];
  isManager: boolean;
  onSnoozeMenuItem: (id: string, snoozed: boolean) => Promise<void>;
  onCreateMenuItem: (payload: Partial<MenuItem>) => Promise<void>;
  onCreatePO: (ingredientId: string, qty: number) => Promise<void>;
  onReceivePO: (poId: string) => Promise<void>;
  onCashMovement: (type: 'In' | 'Out', amount: number, reason: string) => Promise<void>;
  onCloseCashSession: (countedCash: number, nextOpeningFloat: number) => Promise<void>;
  onCreateStaff: (payload: { loginId: string; name: string; password: string; pin: string; role: Role; hourlyRate: number }) => Promise<void>;
  onResetStaffPassword: (staffId: string, password: string, pin?: string) => Promise<void>;
  onCreateShift: (payload: { staffId: string; date: string; scheduledStart: string; scheduledEnd: string }) => Promise<void>;
  onCreateBranch: (payload: { name: string; code: string; address: string; phone: string }) => Promise<void>;
  onSelectBranch: (id: string) => void;
}

export function BackendOpsView({
  branch,
  branches,
  menu,
  orders,
  ingredients,
  purchaseOrders,
  cashSessions,
  cashMovements,
  accountingEntries,
  shifts,
  staff,
  isManager,
  onSnoozeMenuItem,
  onCreateMenuItem,
  onCreatePO,
  onReceivePO,
  onCashMovement,
  onCloseCashSession,
  onCreateStaff,
  onResetStaffPassword,
  onCreateShift,
  onCreateBranch,
  onSelectBranch,
}: BackendOpsViewProps) {
  const [tab, setTab] = useState<BackendTab>('reporting');

  // AI Analyst State
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  // Order history search
  const [orderSearch, setOrderSearch] = useState('');

  // New Menu Item
  const [mName, setMName] = useState('');
  const [mCategory, setMCategory] = useState('Signature Mains');
  const [mPrice, setMPrice] = useState(14.5);
  const [mRoute, setMRoute] = useState<'Kitchen' | 'Bar'>('Kitchen');

  // Cash Drawer
  const [cashType, setCashType] = useState<'In' | 'Out'>('Out');
  const [cashAmt, setCashAmt] = useState(20);
  const [cashReason, setCashReason] = useState('');
  const [countedCash, setCountedCash] = useState('');

  // Staff Creation Form (Login ID + Password + PIN)
  const [sLogin, setSLogin] = useState('');
  const [sName, setSName] = useState('');
  const [sPassword, setSPassword] = useState('');
  const [sPin, setSPin] = useState('');
  const [sRole, setSRole] = useState<Role>('Cashier');
  const [sRate, setSRate] = useState(18);
  const [staffError, setStaffError] = useState('');
  const [staffMsg, setStaffMsg] = useState('');

  // Reset Password inline
  const [resetId, setResetId] = useState<string | null>(null);
  const [resetPw, setResetPw] = useState('');
  const [resetPin, setResetPin] = useState('');

  // New Branch
  const [bName, setBName] = useState('');
  const [bCode, setBCode] = useState('');
  const [bAddr, setBAddr] = useState('');
  const [bPhone, setBPhone] = useState('');

  const paidOrders = orders.filter((o) => o.status === 'Paid');
  const totalRevenue = paidOrders.reduce((s, o) => s + o.total, 0);
  const totalTips = paidOrders.reduce((s, o) => s + o.tipAmount, 0);
  const totalTax = paidOrders.reduce((s, o) => s + o.taxTotal, 0);
  const lowStock = ingredients.filter((i) => i.stockQty <= i.reorderLevel);
  const openSession = cashSessions.find((s) => s.status === 'Open' && s.branchId === branch.id);

  const revenueByCategory = useMemo(() => {
    const map: Record<string, { category: string; sales: number; cost: number }> = {};
    for (const o of orders) {
      if (o.status === 'Cancelled') continue;
      for (const item of o.items) {
        const m = menu.find((x) => x.id === item.menuItemId);
        const cat = m?.category || 'Other';
        if (!map[cat]) map[cat] = { category: cat, sales: 0, cost: 0 };
        map[cat].sales += item.qty * item.unitPrice;
        map[cat].cost += item.qty * (m?.cost || item.unitPrice * 0.32);
      }
    }
    return Object.values(map).map((r) => ({
      ...r,
      sales: Number(r.sales.toFixed(2)),
      margin: Number((r.sales - r.cost).toFixed(2)),
    }));
  }, [orders, menu]);

  const paymentBreakdown = useMemo(() => {
    const map: Record<string, number> = {};
    for (const o of paidOrders) {
      for (const p of o.payments) {
        map[p.method] = (map[p.method] || 0) + p.amount;
      }
    }
    return Object.entries(map).map(([method, amount]) => ({ method, amount: Number(amount.toFixed(2)) }));
  }, [paidOrders]);

  async function askAi(e?: FormEvent, preset?: string) {
    if (e) e.preventDefault();
    const q = (preset ?? aiQuestion).trim();
    if (!q) return;
    setAiQuestion(q);
    setAiLoading(true);
    setAiError('');
    try {
      const res = await apiRequest<{ answer: string }>('/api/ai/insights', {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      setAiAnswer(res.answer);
    } catch (err: any) {
      setAiError(err?.message || 'AI insights request failed.');
    } finally {
      setAiLoading(false);
    }
  }

  async function handleAddStaff(e: FormEvent) {
    e.preventDefault();
    setStaffError('');
    setStaffMsg('');
    try {
      await onCreateStaff({ loginId: sLogin.trim(), name: sName.trim(), password: sPassword, pin: sPin.trim(), role: sRole, hourlyRate: sRate });
      setStaffMsg(`Created login "${sLogin.trim()}" successfully.`);
      setSLogin(''); setSName(''); setSPassword(''); setSPin('');
    } catch (err: any) {
      setStaffError(err?.message || 'Could not add staff.');
    }
  }

  const filteredHistory = orders.filter((o) => {
    const q = orderSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      o.orderNumber.toLowerCase().includes(q) ||
      (o.customerName || '').toLowerCase().includes(q) ||
      (o.cashierName || '').toLowerCase().includes(q) ||
      o.items.some((i) => i.name.toLowerCase().includes(q))
    );
  });

  const TABS: Array<{ id: BackendTab; label: string; icon: typeof BarChart3 }> = [
    { id: 'reporting', label: 'Reports & AI', icon: BarChart3 },
    { id: 'inventory', label: `Inventory${lowStock.length ? ` (${lowStock.length})` : ''}`, icon: Package },
    { id: 'menu', label: 'Menu & Snooze', icon: UtensilsCrossed },
    { id: 'accounting', label: 'Cash & Ledger', icon: BookOpenCheck },
    { id: 'hr', label: 'Staff & HR', icon: UserCog },
    { id: 'branches', label: 'Branches', icon: Building2 },
  ];

  return (
    <div className="p-5 max-w-[1320px] mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-xl text-[#181A1F]">Back Office Operations</h2>
          <p className="text-xs text-[#646B76] mt-0.5">{branch.name} · Connected Inventory, Accounting, Staff Logins, Multi-Branch &amp; AI Insights</p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#E9ECEF] rounded-lg overflow-x-auto max-w-full">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  tab === t.id ? 'bg-white text-[#181A1F] shadow-xs' : 'text-[#646B76]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* REPORTS & AI INSIGHTS */}
      {tab === 'reporting' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Paid Revenue', value: fmtMoney(totalRevenue, branch.currency), sub: `${paidOrders.length} settled orders` },
              { label: 'Collected Tax', value: fmtMoney(totalTax, branch.currency), sub: `${branch.taxRate}% branch rate` },
              { label: 'Staff Tips', value: fmtMoney(totalTips, branch.currency), sub: 'Tracked for payroll' },
              { label: 'Low Stock Alerts', value: String(lowStock.length), sub: lowStock.length ? 'Action needed' : 'All stocked' },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-white border border-[#E2E5E9] rounded-xl p-4">
                <div className="text-xs text-[#646B76]">{kpi.label}</div>
                <div className="font-mono font-bold text-2xl text-[#181A1F] mt-1 tabular-nums">{kpi.value}</div>
                <div className="text-[11px] text-[#8C95A2] mt-0.5">{kpi.sub}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white border border-[#E2E5E9] rounded-xl p-5">
              <h3 className="font-display font-bold text-sm text-[#181A1F] mb-4">Sales &amp; Gross Margin by Category</h3>
              <div className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={revenueByCategory}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EEF0F3" />
                    <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#646B76' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#646B76' }} />
                    <Tooltip />
                    <Bar dataKey="sales" name="Revenue" fill="#C81D25" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="margin" name="Gross Margin" fill="#2F855A" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-[#E2E5E9] rounded-xl p-5 flex flex-col">
              <h3 className="font-display font-bold text-sm text-[#181A1F] mb-4">Sales by Payment Type</h3>
              <div className="space-y-3 flex-1">
                {paymentBreakdown.length === 0 ? (
                  <p className="text-xs text-[#646B76]">No settled payments yet.</p>
                ) : (
                  paymentBreakdown.map((p) => {
                    const pct = totalRevenue > 0 ? Math.round((p.amount / totalRevenue) * 100) : 0;
                    return (
                      <div key={p.method}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="font-medium text-[#181A1F]">{p.method}</span>
                          <span className="font-mono tabular-nums text-[#4B5563]">
                            {fmtMoney(p.amount, branch.currency)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 bg-[#EEF0F3] rounded-full overflow-hidden">
                          <div className="h-full bg-[#C81D25] rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Gemini AI Operations Analyst */}
          <div className="bg-white border border-[#E2E5E9] rounded-xl p-5">
            <div className="flex items-center gap-2 mb-1">
              <Sparkles className="w-4 h-4 text-[#C81D25]" />
              <h3 className="font-display font-bold text-sm text-[#181A1F]">AI Operations Insights</h3>
            </div>
            <p className="text-xs text-[#646B76] mb-3">
              Ask natural-language questions about tonight&apos;s bookings, revenue, top dishes, or low-stock ingredients.
            </p>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {[
                'Summarize tonight’s reservations and peak rush.',
                'Which dishes generate the highest revenue?',
                'Which ingredients should we reorder today?',
              ].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => askAi(undefined, q)}
                  className="px-2.5 py-1 rounded-md border border-[#D4D8DF] hover:border-[#C81D25] text-[11px] font-medium text-[#3F4652] cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
            <form onSubmit={askAi} className="flex gap-2">
              <input
                type="text"
                placeholder="Ask about tonight's bookings, revenue, margins, or stock…"
                value={aiQuestion}
                onChange={(e) => setAiQuestion(e.target.value)}
                className="flex-1 h-10 px-3.5 rounded-lg border border-[#D4D8DF] text-sm"
              />
              <button
                type="submit"
                disabled={aiLoading}
                className="h-10 px-4 rounded-lg bg-[#181A1F] hover:bg-[#2C303A] disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" /> {aiLoading ? 'Analyzing…' : 'Ask'}
              </button>
            </form>
            {aiError && <div className="mt-3 text-xs text-[#C81D25]">{aiError}</div>}
            {aiAnswer && (
              <div className="mt-3 p-4 rounded-lg bg-[#F8F9FA] border border-[#E2E5E9] text-sm text-[#181A1F] whitespace-pre-wrap leading-relaxed">
                {aiAnswer}
              </div>
            )}
          </div>
        </div>
      )}

      {/* INVENTORY & RECIPES */}
      {tab === 'inventory' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#E2E5E9] rounded-xl overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#EEF0F3] font-display font-bold text-sm">Raw Ingredients &amp; Auto-Deduct Stock</div>
            <table className="w-full text-left border-collapse min-w-[740px]">
              <thead>
                <tr className="border-b border-[#E2E5E9] bg-[#FAFAFB] text-[11px] font-semibold text-[#646B76] uppercase tracking-wider">
                  <th className="py-2.5 px-4">Ingredient</th>
                  <th className="py-2.5 px-4">Supplier</th>
                  <th className="py-2.5 px-4 text-right">On Hand</th>
                  <th className="py-2.5 px-4 text-right">Reorder At</th>
                  <th className="py-2.5 px-4 text-right">Unit Cost</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Purchase Order</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0F3] text-xs">
                {ingredients.map((ing) => {
                  const low = ing.stockQty <= ing.reorderLevel;
                  return (
                    <tr key={ing.id} className="hover:bg-[#FAFAFB]">
                      <td className="py-2.5 px-4 font-semibold text-[#181A1F]">{ing.name} <span className="font-normal text-[#8C95A2] font-mono">({ing.sku})</span></td>
                      <td className="py-2.5 px-4 text-[#4B5563]">{ing.supplier}</td>
                      <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">{ing.stockQty} {ing.unit}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#646B76]">{ing.reorderLevel} {ing.unit}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{fmtMoney(ing.unitCost, branch.currency)}</td>
                      <td className="py-2.5 px-4">
                        {low ? (
                          <span className="inline-flex items-center gap-1 text-[#C81D25] font-semibold"><AlertTriangle className="w-3.5 h-3.5" /> Low Stock</span>
                        ) : (
                          <span className="text-[#2F855A] font-medium">Healthy</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onCreatePO(ing.id, Math.max(10, ing.reorderLevel * 2))}
                          className="h-7 px-2.5 rounded border border-[#D4D8DF] hover:border-[#C81D25] font-medium cursor-pointer"
                        >
                          Order +{Math.max(10, ing.reorderLevel * 2)}{ing.unit}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-[#E2E5E9] rounded-xl overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#EEF0F3] font-display font-bold text-sm">Supplier Purchase Orders</div>
            <table className="w-full text-left border-collapse min-w-[680px]">
              <tbody className="divide-y divide-[#EEF0F3] text-xs">
                {purchaseOrders.map((po) => (
                  <tr key={po.id}>
                    <td className="py-3 px-4 font-mono font-semibold">{po.poNumber}</td>
                    <td className="py-3 px-4">{po.ingredientName} · {po.qty} {po.unit}</td>
                    <td className="py-3 px-4 text-[#646B76]">{po.supplier}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{fmtMoney(po.totalCost, branch.currency)}</td>
                    <td className="py-3 px-4 text-right">
                      {po.status === 'Ordered' ? (
                        <button
                          type="button"
                          onClick={() => onReceivePO(po.id)}
                          className="h-7 px-2.5 rounded bg-[#2F855A] text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3 h-3" /> Receive Stock
                        </button>
                      ) : (
                        <span className="text-[#2F855A] font-semibold">Received</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MENU & ONE-TAP SNOOZE */}
      {tab === 'menu' && (
        <div className="space-y-4">
          {isManager && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!mName.trim()) return;
                await onCreateMenuItem({ name: mName.trim(), category: mCategory, price: mPrice, printerRoute: mRoute });
                setMName('');
              }}
              className="bg-white border border-[#E2E5E9] rounded-xl p-4 grid grid-cols-1 md:grid-cols-5 gap-2.5"
            >
              <input required placeholder="New Dish / Drink Name" value={mName} onChange={(e) => setMName(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
              <input placeholder="Category" value={mCategory} onChange={(e) => setMCategory(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
              <input type="number" step="0.1" min="0.5" value={mPrice} onChange={(e) => setMPrice(Number(e.target.value))} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs font-mono" />
              <select value={mRoute} onChange={(e) => setMRoute(e.target.value as 'Kitchen' | 'Bar')} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs bg-white">
                <option value="Kitchen">Kitchen Printer / KDS</option>
                <option value="Bar">Bar Printer / KDS</option>
              </select>
              <button type="submit" className="h-9 rounded-lg bg-[#C81D25] text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> Add Dish
              </button>
            </form>
          )}

          <div className="bg-white border border-[#E2E5E9] rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-[#E2E5E9] bg-[#FAFAFB] text-[11px] font-semibold text-[#646B76] uppercase tracking-wider">
                  <th className="py-2.5 px-4">Item</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Printer Route</th>
                  <th className="py-2.5 px-4 text-right">Price</th>
                  <th className="py-2.5 px-4 text-right">Cost / Margin</th>
                  <th className="py-2.5 px-4 text-right">Availability (All Channels)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0F3] text-xs">
                {menu.map((item) => (
                  <tr key={item.id} className="hover:bg-[#FAFAFB]">
                    <td className="py-2.5 px-4 font-semibold text-[#181A1F]">{item.name} <span className="font-mono font-normal text-[#8C95A2]">{item.barcode}</span></td>
                    <td className="py-2.5 px-4 text-[#4B5563]">{item.category}</td>
                    <td className="py-2.5 px-4 text-[#4B5563]">{item.printerRoute}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">{fmtMoney(item.price, branch.currency)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#646B76]">
                      {fmtMoney(item.cost, branch.currency)} ({Math.round(((item.price - item.cost) / item.price) * 100)}%)
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onSnoozeMenuItem(item.id, !item.snoozed)}
                        className={`h-7 px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
                          item.snoozed
                            ? 'border-[#C81D25] bg-[#FDF2F2] text-[#C81D25]'
                            : 'border-[#2F855A] bg-[#EBF8EE] text-[#1E6040]'
                        }`}
                      >
                        {item.snoozed ? 'Snoozed (Tap to Restore)' : 'Available (Tap to Snooze)'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ACCOUNTING & CASH CONTROL */}
      {tab === 'accounting' && (
        <div className="space-y-5">
          {openSession && (
            <div className="bg-white border border-[#E2E5E9] rounded-xl p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 space-y-2 text-xs">
                <div className="font-display font-bold text-base text-[#181A1F]">Active Cash Drawer Session</div>
                <div className="flex justify-between"><span>Opening Float</span><span className="font-mono tabular-nums">{fmtMoney(openSession.openingFloat, branch.currency)}</span></div>
                <div className="flex justify-between"><span>Cash Sales</span><span className="font-mono tabular-nums">{fmtMoney(openSession.cashSales, branch.currency)}</span></div>
                <div className="flex justify-between"><span>Card Sales</span><span className="font-mono tabular-nums">{fmtMoney(openSession.cardSales, branch.currency)}</span></div>
                <div className="flex justify-between"><span>Other (eWallet/Gift/Term.)</span><span className="font-mono tabular-nums">{fmtMoney(openSession.otherSales, branch.currency)}</span></div>
                <div className="flex justify-between font-bold text-sm text-[#181A1F] pt-2 border-t border-[#E2E5E9]">
                  <span>Expected Cash in Drawer</span>
                  <span className="font-mono tabular-nums text-[#C81D25]">{fmtMoney(openSession.expectedCash, branch.currency)}</span>
                </div>
              </div>

              <div className="lg:col-span-7 space-y-3">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await onCashMovement(cashType, cashAmt, cashReason || (cashType === 'In' ? 'Cash drop in' : 'Vendor payout'));
                    setCashReason('');
                  }}
                  className="flex flex-wrap gap-2"
                >
                  <select value={cashType} onChange={(e) => setCashType(e.target.value as 'In' | 'Out')} className="h-9 px-2.5 rounded-lg border border-[#D4D8DF] text-xs bg-white">
                    <option value="In">Cash In</option>
                    <option value="Out">Cash Out</option>
                  </select>
                  <input type="number" min="0.5" step="0.5" value={cashAmt} onChange={(e) => setCashAmt(Number(e.target.value))} className="w-24 h-9 px-2.5 rounded-lg border border-[#D4D8DF] text-xs font-mono" />
                  <input placeholder="Reason (e.g. ice delivery)" value={cashReason} onChange={(e) => setCashReason(e.target.value)} className="flex-1 min-w-[140px] h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
                  <button type="submit" className="h-9 px-3.5 rounded-lg bg-[#181A1F] text-white text-xs font-semibold cursor-pointer">Log Cash Flow</button>
                </form>

                <div className="pt-2 border-t border-[#EEF0F3] flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    step="0.01"
                    placeholder={`Counted cash (${openSession.expectedCash.toFixed(2)})`}
                    value={countedCash}
                    onChange={(e) => setCountedCash(e.target.value)}
                    className="flex-1 min-w-[160px] h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const val = countedCash === '' ? openSession.expectedCash : Number(countedCash);
                      await onCloseCashSession(val, 250);
                      setCountedCash('');
                    }}
                    className="h-9 px-4 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] text-white text-xs font-semibold cursor-pointer"
                  >
                    Close Day &amp; Reconcile
                  </button>
                </div>

                <div className="text-[11px] text-[#646B76] max-h-24 overflow-auto space-y-1">
                  {cashMovements.slice(0, 6).map((m) => (
                    <div key={m.id} className="flex justify-between">
                      <span>{m.type === 'In' ? '+' : '−'} {m.reason} ({m.staffName})</span>
                      <span className="font-mono tabular-nums">{fmtMoney(m.amount, branch.currency)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Accounting Ledger */}
          <div className="bg-white border border-[#E2E5E9] rounded-xl overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#EEF0F3] font-display font-bold text-sm">General Ledger Entries</div>
            <table className="w-full text-left border-collapse min-w-[740px]">
              <thead>
                <tr className="border-b border-[#E2E5E9] bg-[#FAFAFB] text-[11px] font-semibold text-[#646B76] uppercase">
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Ref</th>
                  <th className="py-2.5 px-4">Account</th>
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-4 text-right">Debit</th>
                  <th className="py-2.5 px-4 text-right">Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0F3] text-xs">
                {accountingEntries.slice(0, 20).map((e) => (
                  <tr key={e.id}>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-[#646B76]">{e.date}</td>
                    <td className="py-2.5 px-4 font-mono font-semibold">{e.reference}</td>
                    <td className="py-2.5 px-4 text-[#181A1F]">{e.account}</td>
                    <td className="py-2.5 px-4 text-[#4B5563]">{e.description}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{e.debit > 0 ? fmtMoney(e.debit, branch.currency) : '—'}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#2F855A]">{e.credit > 0 ? fmtMoney(e.credit, branch.currency) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Searchable Order History */}
          <div className="bg-white border border-[#E2E5E9] rounded-xl overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#EEF0F3] flex flex-wrap items-center justify-between gap-2">
              <span className="font-display font-bold text-sm">Order History &amp; Invoices</span>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#8C95A2] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  placeholder="Search order #, customer, dish, cashier…"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  className="h-8 pl-8 pr-3 rounded-lg border border-[#D4D8DF] text-xs w-64"
                />
              </div>
            </div>
            <table className="w-full text-left border-collapse min-w-[700px]">
              <tbody className="divide-y divide-[#EEF0F3] text-xs">
                {filteredHistory.slice(0, 15).map((o) => (
                  <tr key={o.id} className="hover:bg-[#FAFAFB]">
                    <td className="py-2.5 px-4 font-mono font-bold">{o.orderNumber}</td>
                    <td className="py-2.5 px-4">{o.customerName || 'Guest'} · {o.type}</td>
                    <td className="py-2.5 px-4 text-[#646B76]">{o.cashierName}</td>
                    <td className="py-2.5 px-4 font-semibold">{o.status}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">{fmtMoney(o.total, branch.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* HR, STAFF LOGIN IDs & PAYROLL */}
      {tab === 'hr' && (
        <div className="space-y-5">
          {isManager ? (
            <form onSubmit={handleAddStaff} className="bg-white border border-[#E2E5E9] rounded-xl p-5 space-y-3">
              <div>
                <h3 className="font-display font-bold text-sm text-[#181A1F]">Add Staff Login Account</h3>
                <p className="text-xs text-[#646B76]">Create easy Login ID &amp; Password access (no Gmail needed) plus a 4-digit PIN for fast terminal switching.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                <input required placeholder="Login ID (e.g. rahul)" value={sLogin} onChange={(e) => setSLogin(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
                <input required placeholder="Full Name" value={sName} onChange={(e) => setSName(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
                <input required type="password" minLength={6} placeholder="Password (6+ chars)" value={sPassword} onChange={(e) => setSPassword(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
                <input maxLength={4} placeholder="4-Digit PIN" value={sPin} onChange={(e) => setSPin(e.target.value.replace(/\D/g, '').slice(0, 4))} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs font-mono" />
                <select value={sRole} onChange={(e) => setSRole(e.target.value as Role)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs bg-white">
                  {(['Cashier', 'Waiter', 'Kitchen', 'Bar', 'Manager'] as Role[]).map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
                <input type="number" min="0" value={sRate} onChange={(e) => setSRate(Number(e.target.value))} placeholder="$/hr" className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs font-mono" />
              </div>
              {staffError && <div className="text-xs text-[#C81D25]">{staffError}</div>}
              {staffMsg && <div className="text-xs text-[#2F855A] font-medium">{staffMsg}</div>}
              <button type="submit" className="h-9 px-4 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] text-white text-xs font-semibold cursor-pointer">
                Create Staff Account
              </button>
            </form>
          ) : (
            <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-4 text-xs text-[#92400E]">
              Only Managers can create staff accounts or reset passwords.
            </div>
          )}

          <div className="bg-white border border-[#E2E5E9] rounded-xl overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#EEF0F3] font-display font-bold text-sm">Staff Directory, Access Roles &amp; Hourly Payroll</div>
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-[#E2E5E9] bg-[#FAFAFB] text-[11px] font-semibold text-[#646B76] uppercase">
                  <th className="py-2.5 px-4">Staff Member</th>
                  <th className="py-2.5 px-4">Login ID</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">PIN Status</th>
                  <th className="py-2.5 px-4 text-right">Hourly Rate</th>
                  <th className="py-2.5 px-4 text-right">Hours / Est. Pay</th>
                  <th className="py-2.5 px-4 text-right">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0F3] text-xs">
                {staff.map((st) => {
                  const hrs = shifts.filter((sh) => sh.staffId === st.id).reduce((s, sh) => s + sh.hoursWorked, 0);
                  return (
                    <tr key={st.id} className="hover:bg-[#FAFAFB]">
                      <td className="py-3 px-4 font-semibold text-[#181A1F]">{st.name}</td>
                      <td className="py-3 px-4 font-mono text-[#4B5563]">{st.loginId}</td>
                      <td className="py-3 px-4">{st.role}</td>
                      <td className="py-3 px-4">{st.hasPin ? 'PIN Set' : 'No PIN'}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{fmtMoney(st.hourlyRate, branch.currency)}/hr</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{hrs.toFixed(1)}h · {fmtMoney(hrs * st.hourlyRate, branch.currency)}</td>
                      <td className="py-3 px-4 text-right">
                        {isManager && (
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => onCreateShift({ staffId: st.id, date: new Date().toISOString().slice(0, 10), scheduledStart: '11:00', scheduledEnd: '19:00' })}
                              className="h-7 px-2 rounded border border-[#D4D8DF] hover:bg-[#F1F3F6] cursor-pointer"
                            >
                              +Shift
                            </button>
                            <button
                              type="button"
                              onClick={() => { setResetId(st.id); setResetPw(''); setResetPin(''); }}
                              className="h-7 px-2 rounded border border-[#D4D8DF] hover:bg-[#FDF2F2] cursor-pointer"
                            >
                              Reset Password
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {shifts.length > 0 && (
            <div className="bg-white border border-[#E2E5E9] rounded-xl overflow-x-auto">
              <div className="px-4 py-3 border-b border-[#EEF0F3] font-display font-bold text-sm">Shifts &amp; Attendance</div>
              <table className="w-full text-left border-collapse min-w-[600px]">
                <tbody className="divide-y divide-[#EEF0F3] text-xs">
                  {shifts.slice(0, 12).map((sh) => (
                    <tr key={sh.id}>
                      <td className="py-2.5 px-4 font-semibold">{sh.staffName} · {sh.role}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums">{sh.date} · {sh.scheduledStart}–{sh.scheduledEnd}</td>
                      <td className="py-2.5 px-4">{sh.status}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{sh.hoursWorked.toFixed(2)} hrs</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {resetId && (
            <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
              <div className="bg-white rounded-xl border border-[#E2E5E9] shadow-xl w-full max-w-[360px] p-5 space-y-3">
                <h3 className="font-display font-bold text-base">Reset Staff Password / PIN</h3>
                <input type="password" minLength={6} placeholder="New Password (6+ chars)" value={resetPw} onChange={(e) => setResetPw(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm" />
                <input maxLength={4} placeholder="New 4-Digit PIN (optional)" value={resetPin} onChange={(e) => setResetPin(e.target.value.replace(/\D/g, '').slice(0, 4))} className="w-full h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm font-mono" />
                <div className="flex gap-2 pt-1">
                  <button type="button" onClick={() => setResetId(null)} className="flex-1 h-9 rounded-lg border border-[#D4D8DF] text-xs font-medium cursor-pointer">Cancel</button>
                  <button
                    type="button"
                    disabled={resetPw.length < 6}
                    onClick={async () => {
                      await onResetStaffPassword(resetId, resetPw, resetPin || undefined);
                      setResetId(null);
                    }}
                    className="flex-1 h-9 rounded-lg bg-[#C81D25] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MULTI-BRANCH */}
      {tab === 'branches' && (
        <div className="space-y-5">
          {isManager && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!bName.trim()) return;
                await onCreateBranch({ name: bName.trim(), code: bCode.trim(), address: bAddr.trim(), phone: bPhone.trim() });
                setBName(''); setBCode(''); setBAddr(''); setBPhone('');
              }}
              className="bg-white border border-[#E2E5E9] rounded-xl p-4 grid grid-cols-1 md:grid-cols-5 gap-2.5"
            >
              <input required placeholder="Branch Name" value={bName} onChange={(e) => setBName(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
              <input placeholder="Code (e.g. HCR-03)" value={bCode} onChange={(e) => setBCode(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs font-mono" />
              <input placeholder="Address" value={bAddr} onChange={(e) => setBAddr(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
              <input placeholder="Phone" value={bPhone} onChange={(e) => setBPhone(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
              <button type="submit" className="h-9 rounded-lg bg-[#C81D25] text-white text-xs font-semibold cursor-pointer">Add Branch</button>
            </form>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {branches.map((b) => {
              const active = b.id === branch.id;
              const bRev = orders.filter((o) => o.branchId === b.id && o.status === 'Paid').reduce((s, o) => s + o.total, 0);
              return (
                <div key={b.id} className={`bg-white border rounded-xl p-5 ${active ? 'border-[#C81D25]' : 'border-[#E2E5E9]'}`}>
                  <div className="flex justify-between items-start">
                    <div>
                      <div className="font-display font-bold text-base text-[#181A1F]">{b.name}</div>
                      <div className="font-mono text-xs text-[#646B76]">{b.code}</div>
                    </div>
                    {active && <span className="text-[11px] font-semibold text-[#C81D25]">Active</span>}
                  </div>
                  <div className="text-xs text-[#4B5563] mt-3">{b.address}</div>
                  <div className="text-xs text-[#646B76]">{b.phone}</div>
                  <div className="mt-4 pt-3 border-t border-[#EEF0F3] flex justify-between items-center">
                    <span className="font-mono font-bold text-sm tabular-nums">{fmtMoney(bRev, b.currency)} sales</span>
                    {!active && (
                      <button type="button" onClick={() => onSelectBranch(b.id)} className="h-8 px-3 rounded-lg border border-[#D4D8DF] hover:border-[#C81D25] text-xs font-semibold cursor-pointer">
                        Switch Here
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
