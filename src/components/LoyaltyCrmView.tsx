import { useState, type FormEvent } from 'react';
import { Users, Gift, Tag, Megaphone, Plus, Wallet } from 'lucide-react';
import { fmtMoney } from '../services/api.ts';
import type { Customer, GiftCard, MarketingCampaign, Pricelist } from '../types/pos.ts';

interface LoyaltyCrmViewProps {
  currency: string;
  isManager: boolean;
  customers: Customer[];
  giftCards: GiftCard[];
  pricelists: Pricelist[];
  campaigns: MarketingCampaign[];
  onCreateCustomer: (payload: { name: string; phone: string; email: string; company?: string; eWalletBalance?: number }) => Promise<void>;
  onAdjustWallet: (id: string, eWalletDelta: number, pointsDelta: number) => Promise<void>;
  onIssueGiftCard: (payload: { amount: number; customerName?: string; expiresAt: string }) => Promise<void>;
  onTogglePricelist: (id: string) => Promise<void>;
  onCreatePricelist: (payload: { name: string; orderType: Pricelist['orderType']; discountPct: number; happyHourWindow?: string }) => Promise<void>;
  onSendCampaign: (payload: { name: string; channel: 'Email' | 'SMS'; tag: string; message: string }) => Promise<void>;
}

export function LoyaltyCrmView({
  currency,
  isManager,
  customers,
  giftCards,
  pricelists,
  campaigns,
  onCreateCustomer,
  onAdjustWallet,
  onIssueGiftCard,
  onTogglePricelist,
  onCreatePricelist,
  onSendCampaign,
}: LoyaltyCrmViewProps) {
  const [tab, setTab] = useState<'customers' | 'giftcards' | 'pricelists' | 'campaigns'>('customers');

  // Forms
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cCompany, setCCompany] = useState('');

  const [gcAmount, setGcAmount] = useState(50);
  const [gcOwner, setGcOwner] = useState('');
  const [gcExpiry, setGcExpiry] = useState('2027-12-31');

  const [plName, setPlName] = useState('');
  const [plType, setPlType] = useState<Pricelist['orderType']>('All');
  const [plDisc, setPlDisc] = useState(15);
  const [plWindow, setPlWindow] = useState('');

  const [cmpName, setCmpName] = useState('');
  const [cmpChannel, setCmpChannel] = useState<'Email' | 'SMS'>('SMS');
  const [cmpTag, setCmpTag] = useState('All');
  const [cmpMsg, setCmpMsg] = useState('');

  async function submitCustomer(e: FormEvent) {
    e.preventDefault();
    if (!cName.trim()) return;
    await onCreateCustomer({ name: cName.trim(), phone: cPhone.trim(), email: cEmail.trim(), company: cCompany.trim() || undefined });
    setCName(''); setCPhone(''); setCEmail(''); setCCompany('');
  }

  return (
    <div className="p-5 max-w-[1280px] mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-xl text-[#181A1F]">Loyalty, eWallet &amp; CRM</h2>
          <p className="text-xs text-[#646B76] mt-0.5">
            {customers.length} customers · {giftCards.filter((g) => g.active).length} active gift cards · 1 loyalty point earned per $2 spent
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#E9ECEF] rounded-lg">
          {[
            { id: 'customers' as const, label: 'CRM & eWallet', icon: Users },
            { id: 'giftcards' as const, label: 'Gift Cards', icon: Gift },
            { id: 'pricelists' as const, label: 'Pricelists', icon: Tag },
            { id: 'campaigns' as const, label: 'Campaigns', icon: Megaphone },
          ].map((t) => {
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

      {tab === 'customers' && (
        <div className="space-y-4">
          <form onSubmit={submitCustomer} className="bg-white border border-[#E2E5E9] rounded-xl p-4 grid grid-cols-1 md:grid-cols-5 gap-2.5">
            <input required placeholder="Full Name" value={cName} onChange={(e) => setCName(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
            <input placeholder="Phone" value={cPhone} onChange={(e) => setCPhone(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
            <input type="email" placeholder="Email" value={cEmail} onChange={(e) => setCEmail(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
            <input placeholder="Company (optional)" value={cCompany} onChange={(e) => setCCompany(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
            <button type="submit" className="h-9 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> Add Customer
            </button>
          </form>

          <div className="bg-white border border-[#E2E5E9] rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-[#E2E5E9] bg-[#FAFAFB] text-[11px] font-semibold text-[#646B76] uppercase tracking-wider">
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4 text-right">Points</th>
                  <th className="py-3 px-4 text-right">eWallet</th>
                  <th className="py-3 px-4 text-right">Lifetime Spend</th>
                  <th className="py-3 px-4 text-right">Quick Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF0F3] text-xs">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-[#FAFAFB]">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#181A1F]">{c.name}</div>
                      <div className="text-[11px] text-[#646B76]">{c.company || c.tags.join(' · ')}</div>
                    </td>
                    <td className="py-3 px-4 text-[#4B5563]">{c.phone || '—'} · {c.email || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#C81D25]">{c.loyaltyPoints} pts</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-[#2F855A]">{fmtMoney(c.eWalletBalance, currency)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{fmtMoney(c.totalSpent, currency)} ({c.visits} visits)</td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => onAdjustWallet(c.id, 10, 0)}
                          className="h-7 px-2 rounded border border-[#D4D8DF] hover:bg-[#F1F3F6] font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Wallet className="w-3 h-3 text-[#2F855A]" /> +$10 Wallet
                        </button>
                        <button
                          type="button"
                          disabled={c.loyaltyPoints < 50}
                          onClick={() => onAdjustWallet(c.id, 5, -50)}
                          className="h-7 px-2 rounded border border-[#D4D8DF] disabled:opacity-40 hover:bg-[#FDF2F2] font-medium cursor-pointer"
                        >
                          Redeem 50pt → $5
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'giftcards' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await onIssueGiftCard({ amount: gcAmount, customerName: gcOwner || undefined, expiresAt: gcExpiry });
              setGcOwner('');
            }}
            className="bg-white border border-[#E2E5E9] rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3"
          >
            <input type="number" min="5" value={gcAmount} onChange={(e) => setGcAmount(Number(e.target.value))} placeholder="Amount" className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs font-mono" />
            <input placeholder="Recipient Name (optional)" value={gcOwner} onChange={(e) => setGcOwner(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
            <input type="date" value={gcExpiry} onChange={(e) => setGcExpiry(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
            <button type="submit" className="h-9 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] text-white text-xs font-semibold cursor-pointer">
              Issue Gift Card
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {giftCards.map((g) => (
              <div key={g.id} className="bg-white border border-[#E2E5E9] rounded-xl p-4">
                <div className="flex justify-between items-center">
                  <span className="font-mono font-bold text-sm text-[#181A1F]">{g.code}</span>
                  <span className={`text-[11px] font-semibold ${g.balance > 0 ? 'text-[#2F855A]' : 'text-[#646B76]'}`}>
                    {g.balance > 0 ? 'Active' : 'Depleted'}
                  </span>
                </div>
                <div className="font-mono text-2xl font-bold text-[#C81D25] mt-2 tabular-nums">
                  {fmtMoney(g.balance, currency)}
                </div>
                <div className="text-[11px] text-[#646B76] mt-1">
                  Issued {fmtMoney(g.initialAmount, currency)} · {g.customerName || 'Bearer'} · Expires {g.expiresAt}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'pricelists' && (
        <div className="space-y-4">
          {isManager && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!plName.trim()) return;
                await onCreatePricelist({ name: plName.trim(), orderType: plType, discountPct: plDisc, happyHourWindow: plWindow || undefined });
                setPlName(''); setPlWindow('');
              }}
              className="bg-white border border-[#E2E5E9] rounded-xl p-4 grid grid-cols-1 md:grid-cols-5 gap-2.5"
            >
              <input required placeholder="Rule Name (e.g. Lunch Special)" value={plName} onChange={(e) => setPlName(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
              <select value={plType} onChange={(e) => setPlType(e.target.value as Pricelist['orderType'])} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs bg-white">
                <option value="All">All Order Types</option>
                <option value="Dine-In">Dine-In</option>
                <option value="Takeaway">Takeaway</option>
                <option value="Delivery">Delivery</option>
              </select>
              <input type="number" min="1" max="80" value={plDisc} onChange={(e) => setPlDisc(Number(e.target.value))} placeholder="Discount %" className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs font-mono" />
              <input placeholder="Window (e.g. 15:00 – 18:00)" value={plWindow} onChange={(e) => setPlWindow(e.target.value)} className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
              <button type="submit" className="h-9 rounded-lg bg-[#181A1F] text-white text-xs font-semibold cursor-pointer">Add Pricelist Rule</button>
            </form>
          )}

          <div className="bg-white border border-[#E2E5E9] rounded-xl divide-y divide-[#EEF0F3]">
            {pricelists.map((pl) => (
              <div key={pl.id} className="p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="font-semibold text-sm text-[#181A1F]">{pl.name}</div>
                  <div className="text-xs text-[#646B76] mt-0.5">
                    Applies to: {pl.orderType} · {pl.discountPct}% off
                    {pl.happyHourWindow ? ` · Window: ${pl.happyHourWindow}` : ''}
                    {pl.minQty ? ` · Min Qty: ${pl.minQty}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!isManager}
                  onClick={() => onTogglePricelist(pl.id)}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold border cursor-pointer disabled:opacity-60 ${
                    pl.active ? 'border-[#2F855A] bg-[#EBF8EE] text-[#1E6040]' : 'border-[#D4D8DF] bg-[#F6F7F8] text-[#646B76]'
                  }`}
                >
                  {pl.active ? 'Active' : 'Paused'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'campaigns' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!cmpName.trim() || !cmpMsg.trim()) return;
              await onSendCampaign({ name: cmpName.trim(), channel: cmpChannel, tag: cmpTag, message: cmpMsg.trim() });
              setCmpName(''); setCmpMsg('');
            }}
            className="lg:col-span-5 bg-white border border-[#E2E5E9] rounded-xl p-5 space-y-3 h-fit"
          >
            <h3 className="font-display font-bold text-sm text-[#181A1F]">New Targeted Campaign</h3>
            <input required placeholder="Campaign Name" value={cmpName} onChange={(e) => setCmpName(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-[#D4D8DF] text-xs" />
            <div className="grid grid-cols-2 gap-2">
              <select value={cmpChannel} onChange={(e) => setCmpChannel(e.target.value as 'Email' | 'SMS')} className="h-10 px-3 rounded-lg border border-[#D4D8DF] text-xs bg-white">
                <option value="SMS">SMS Broadcast</option>
                <option value="Email">Email Newsletter</option>
              </select>
              <select value={cmpTag} onChange={(e) => setCmpTag(e.target.value)} className="h-10 px-3 rounded-lg border border-[#D4D8DF] text-xs bg-white">
                <option value="All">All Customers</option>
                <option value="VIP">VIP Only</option>
                <option value="Corporate">Corporate Accounts</option>
                <option value="Takeaway">Takeaway Regulars</option>
              </select>
            </div>
            <textarea required rows={3} placeholder="Write promotional offer message…" value={cmpMsg} onChange={(e) => setCmpMsg(e.target.value)} className="w-full p-3 rounded-lg border border-[#D4D8DF] text-xs" />
            <button type="submit" disabled={!isManager} className="w-full h-10 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer">
              {isManager ? 'Log & Dispatch Campaign' : 'Manager Role Required'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {campaigns.map((c) => (
              <div key={c.id} className="bg-white border border-[#E2E5E9] rounded-xl p-4">
                <div className="flex justify-between items-center">
                  <div className="font-semibold text-sm text-[#181A1F]">{c.name}</div>
                  <span className="text-xs text-[#646B76]">{c.channel} · {c.recipients} recipients</span>
                </div>
                <p className="text-xs text-[#4B5563] mt-2">{c.message}</p>
                <div className="text-[11px] text-[#8C95A2] mt-2">
                  Audience: {c.audience} · Sent {new Date(c.sentAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
