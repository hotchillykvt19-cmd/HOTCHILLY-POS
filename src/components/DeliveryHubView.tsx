import { useState } from 'react';
import { Bike, Globe, QrCode, MonitorSmartphone, Store, ArrowRight } from 'lucide-react';
import { fmtMoney } from '../services/api.ts';
import type { DeliveryPlatform, DeliveryStage, Order } from '../types/pos.ts';

interface DeliveryHubViewProps {
  currency: string;
  orders: Order[];
  onAdvanceDelivery: (orderId: string, stage: DeliveryStage) => Promise<void>;
  onOpenInRegister: (order: Order) => void;
}

const FLOW: DeliveryStage[] = ['Incoming', 'Accepted', 'Preparing', 'Out for Delivery', 'Delivered'];
const PLATFORMS: Array<'All' | DeliveryPlatform> = ['All', 'Direct', 'Website', 'UberEats', 'DoorDash', 'QR Table', 'Kiosk'];

export function DeliveryHubView({ currency, orders, onAdvanceDelivery, onOpenInRegister }: DeliveryHubViewProps) {
  const [platform, setPlatform] = useState<'All' | DeliveryPlatform>('All');

  const filtered = orders.filter(
    (o) => o.status !== 'Cancelled' && (platform === 'All' || o.platform === platform)
  );

  return (
    <div className="p-5 max-w-[1280px] mx-auto space-y-5">
      <div>
        <h2 className="font-display font-bold text-xl text-[#181A1F]">Unified Order &amp; Delivery Hub</h2>
        <p className="text-xs text-[#646B76] mt-0.5">
          Consolidate Dine-In, Takeaway, Website, UberEats, DoorDash, QR Table, and Kiosk orders in one queue.
        </p>
      </div>

      <div className="flex items-center gap-1 p-1 bg-[#E9ECEF] rounded-lg overflow-x-auto w-fit max-w-full">
        {PLATFORMS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setPlatform(p)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              platform === p ? 'bg-white text-[#181A1F] shadow-xs' : 'text-[#646B76]'
            }`}
          >
            {p}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filtered.map((ord) => {
          const currentStage: DeliveryStage = ord.deliveryStage || (ord.status === 'Paid' ? 'Delivered' : ord.kdsStage === 'To Cook' ? 'Incoming' : 'Preparing');
          const idx = FLOW.indexOf(currentStage);
          const nextStage = idx >= 0 && idx < FLOW.length - 1 ? FLOW[idx + 1] : null;
          const Icon =
            ord.platform === 'UberEats' || ord.platform === 'DoorDash'
              ? Bike
              : ord.platform === 'Website'
                ? Globe
                : ord.platform === 'QR Table'
                  ? QrCode
                  : ord.platform === 'Kiosk'
                    ? MonitorSmartphone
                    : Store;

          return (
            <div key={ord.id} className="bg-white border border-[#E2E5E9] rounded-xl p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Icon className="w-4 h-4 text-[#C81D25]" />
                    <span className="font-mono font-bold text-sm text-[#181A1F]">{ord.orderNumber}</span>
                    <span className="text-xs text-[#646B76]">· {ord.platform}</span>
                  </div>
                  <span className="text-xs font-semibold text-[#181A1F]">
                    {ord.deliveryStage || ord.kdsStage}
                  </span>
                </div>

                <div className="mt-2 text-xs text-[#4B5563]">
                  <strong>{ord.customerName || 'Guest'}</strong>
                  {ord.tableName ? ` · Table ${ord.tableName}` : ` · ${ord.type}`}
                </div>
                {ord.deliveryAddress && (
                  <div className="text-[11px] text-[#646B76] mt-0.5">{ord.deliveryAddress}</div>
                )}

                <div className="mt-3 pt-3 border-t border-[#EEF0F3] space-y-1 text-xs">
                  {ord.items.slice(0, 4).map((i) => (
                    <div key={i.id} className="flex justify-between gap-2">
                      <span className="truncate"><span className="font-mono">{i.qty}×</span> {i.name}</span>
                      <span className="font-mono tabular-nums text-[#646B76]">
                        {fmtMoney(i.qty * i.unitPrice, currency)}
                      </span>
                    </div>
                  ))}
                  {ord.items.length > 4 && (
                    <div className="text-[11px] text-[#646B76]">+{ord.items.length - 4} more items</div>
                  )}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[#EEF0F3] flex items-center justify-between gap-2">
                <div>
                  <div className="font-mono font-bold text-sm text-[#181A1F] tabular-nums">{fmtMoney(ord.total, currency)}</div>
                  <div className={`text-[10px] font-semibold ${ord.status === 'Paid' ? 'text-[#2F855A]' : 'text-[#D97706]'}`}>
                    {ord.status === 'Paid' ? 'Paid' : 'Payment Pending'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenInRegister(ord)}
                    className="h-8 px-2.5 rounded-lg border border-[#D4D8DF] hover:bg-[#F6F7F8] text-xs font-medium cursor-pointer"
                  >
                    Open
                  </button>
                  {ord.type === 'Delivery' && nextStage && (
                    <button
                      type="button"
                      onClick={() => onAdvanceDelivery(ord.id, nextStage)}
                      className="h-8 px-2.5 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      {nextStage} <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
