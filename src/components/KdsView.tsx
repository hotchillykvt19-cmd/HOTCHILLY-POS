import { useState } from 'react';
import { ChefHat, Wine, Flame, Clock, Check, Printer, AlertTriangle, PauseCircle } from 'lucide-react';
import type { CourseType, KdsStage, Order, PrinterRoute } from '../types/pos.ts';

interface KdsViewProps {
  orders: Order[];
  onAdvanceKds: (orderId: string, stage: KdsStage, route: PrinterRoute | 'All', fireCourse?: CourseType) => Promise<void>;
}

const STAGES: KdsStage[] = ['To Cook', 'Preparing', 'Ready', 'Completed'];

export function KdsView({ orders, onAdvanceKds }: KdsViewProps) {
  const [routeFilter, setRouteFilter] = useState<'All' | PrinterRoute>('All');
  const [stageFilter, setStageFilter] = useState<'Active' | 'Completed'>('Active');
  const [printTicket, setPrintTicket] = useState<Order | null>(null);

  const relevantOrders = orders.filter((o) => {
    if (o.status === 'Cancelled' || o.status === 'Open') return false;
    const hasRouteItems = routeFilter === 'All' || o.items.some((i) => i.printerRoute === routeFilter);
    if (!hasRouteItems) return false;
    if (stageFilter === 'Active') return o.kdsStage !== 'Completed';
    return o.kdsStage === 'Completed';
  });

  function minutesSince(iso: string): number {
    return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  }

  return (
    <div className="flex flex-col h-[calc(100vh-56px)] bg-[#F6F7F8]">
      {/* Header Bar */}
      <div className="bg-white border-b border-[#E2E5E9] px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <h2 className="font-display font-bold text-base text-[#181A1F]">Kitchen &amp; Bar Display</h2>
          <div className="flex items-center gap-1 p-1 bg-[#F1F3F6] rounded-lg">
            {(['All', 'Kitchen', 'Bar'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRouteFilter(r)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  routeFilter === r ? 'bg-white text-[#181A1F] shadow-xs' : 'text-[#646B76]'
                }`}
              >
                {r === 'Kitchen' && <ChefHat className="w-3.5 h-3.5" />}
                {r === 'Bar' && <Wine className="w-3.5 h-3.5" />}
                {r === 'All' ? 'All Stations' : `${r} Screen`}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F1F3F6] rounded-lg">
          <button
            type="button"
            onClick={() => setStageFilter('Active')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${stageFilter === 'Active' ? 'bg-white text-[#181A1F] shadow-xs' : 'text-[#646B76]'}`}
          >
            Active Tickets
          </button>
          <button
            type="button"
            onClick={() => setStageFilter('Completed')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${stageFilter === 'Completed' ? 'bg-white text-[#181A1F] shadow-xs' : 'text-[#646B76]'}`}
          >
            Completed
          </button>
        </div>
      </div>

      {/* Kanban / Stage Grid */}
      <div className="flex-1 overflow-auto p-5">
        {stageFilter === 'Completed' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {relevantOrders.length === 0 ? (
              <div className="col-span-full py-16 text-center text-sm text-[#646B76]">No completed tickets yet.</div>
            ) : (
              relevantOrders.map((ord) => (
                <div key={ord.id} className="bg-white border border-[#E2E5E9] rounded-xl p-4">
                  <div className="flex justify-between items-center mb-2">
                    <span className="font-mono font-bold text-sm text-[#181A1F]">{ord.orderNumber}</span>
                    <span className="text-xs text-[#2F855A] font-semibold">Completed</span>
                  </div>
                  <div className="text-xs text-[#646B76] mb-3">{ord.tableName || ord.type} · {ord.platform}</div>
                  <div className="space-y-1 text-xs">
                    {ord.items.map((i) => (
                      <div key={i.id}><span className="font-mono font-semibold">{i.qty}×</span> {i.name}</div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
            {STAGES.slice(0, 3).map((stage) => {
              const list = relevantOrders.filter((o) => o.kdsStage === stage);
              const headerTone =
                stage === 'To Cook'
                  ? 'border-[#C81D25]/30 text-[#A6171E] bg-[#FDF2F2]'
                  : stage === 'Preparing'
                    ? 'border-[#D97706]/30 text-[#92400E] bg-[#FFFBEB]'
                    : 'border-[#2F855A]/30 text-[#1E6040] bg-[#EBF8EE]';

              const nextStage: KdsStage = stage === 'To Cook' ? 'Preparing' : stage === 'Preparing' ? 'Ready' : 'Completed';

              return (
                <div key={stage} className="space-y-3">
                  <div className={`px-3.5 py-2.5 rounded-xl border ${headerTone} flex items-center justify-between`}>
                    <span className="font-display font-bold text-sm">{stage}</span>
                    <span className="font-mono text-xs font-bold tabular-nums">{list.length}</span>
                  </div>

                  {list.length === 0 ? (
                    <div className="bg-white border border-dashed border-[#D4D8DF] rounded-xl p-8 text-center text-xs text-[#8C95A2]">
                      No orders in {stage}
                    </div>
                  ) : (
                    list.map((ord) => {
                      const mins = minutesSince(ord.createdAt);
                      const items = routeFilter === 'All' ? ord.items : ord.items.filter((i) => i.printerRoute === routeFilter);
                      const heldCourses = Array.from(new Set(items.filter((i) => i.courseHeld).map((i) => i.course)));
                      return (
                        <div key={ord.id} className="bg-white border border-[#E2E5E9] rounded-xl overflow-hidden shadow-xs">
                          <div className="px-4 py-3 border-b border-[#EEF0F3] flex items-center justify-between gap-2">
                            <div>
                              <div className="font-display font-bold text-sm text-[#181A1F] flex items-center gap-2">
                                <span className="font-mono">{ord.orderNumber}</span>
                                <span>· {ord.tableName ? `Table ${ord.tableName}` : ord.type}</span>
                              </div>
                              <div className="text-[11px] text-[#646B76] mt-0.5">
                                {ord.platform} · {ord.cashierName}
                              </div>
                            </div>
                            <div className={`flex items-center gap-1 text-xs font-mono font-semibold tabular-nums ${mins >= 18 ? 'text-[#C81D25]' : 'text-[#4B5563]'}`}>
                              <Clock className="w-3.5 h-3.5" />
                              {mins}m
                            </div>
                          </div>

                          <div className="p-4 space-y-2.5">
                            {items.map((item) => (
                              <div key={item.id} className="text-xs">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="font-semibold text-[#181A1F]">
                                    <span className="font-mono text-[#C81D25] mr-1.5 tabular-nums">{item.qty}×</span>
                                    {item.name}
                                  </div>
                                  <span className="text-[10px] text-[#646B76] shrink-0">
                                    {item.printerRoute} · {item.course}
                                  </span>
                                </div>
                                {item.variantName && (
                                  <div className="text-[11px] text-[#646B76] pl-5">{item.variantName}</div>
                                )}
                                {item.courseHeld && (
                                  <div className="pl-5 mt-0.5 text-[11px] font-semibold text-[#D97706] flex items-center gap-1">
                                    <PauseCircle className="w-3 h-3" /> Held — awaiting fire signal
                                  </div>
                                )}
                                {item.allergies && (
                                  <div className="pl-5 mt-0.5 text-[11px] font-semibold text-[#C81D25] flex items-center gap-1">
                                    <AlertTriangle className="w-3 h-3" /> Allergy: {item.allergies}
                                  </div>
                                )}
                                {(item.notes || (item.spiceLevel && item.spiceLevel !== 'None')) && (
                                  <div className="pl-5 mt-0.5 text-[11px] text-[#4B5563] flex items-center gap-1">
                                    <Flame className="w-3 h-3 text-[#D97706]" />
                                    <span>{item.spiceLevel && item.spiceLevel !== 'None' ? `${item.spiceLevel} spice` : ''}</span>
                                    {item.notes && <span>· {item.notes}</span>}
                                  </div>
                                )}
                              </div>
                            ))}

                            {heldCourses.length > 0 && (
                              <div className="pt-2 border-t border-[#EEF0F3] flex flex-wrap gap-1.5">
                                {heldCourses.map((course) => (
                                  <button
                                    key={course}
                                    type="button"
                                    onClick={() => onAdvanceKds(ord.id, stage, routeFilter, course)}
                                    className="px-2.5 py-1 rounded-md border border-[#D97706] bg-[#FFFBEB] text-[#92400E] text-[11px] font-semibold cursor-pointer hover:bg-[#FEF3C7]"
                                  >
                                    Fire {course}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="px-3 py-2.5 bg-[#F8F9FA] border-t border-[#EEF0F3] flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPrintTicket(ord)}
                              className="h-9 px-2.5 rounded-lg border border-[#D4D8DF] bg-white hover:bg-[#F1F3F6] text-[#4B5563] cursor-pointer"
                              title="Preview Kitchen/Bar Ticket"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onAdvanceKds(ord.id, nextStage, routeFilter)}
                              className={`flex-1 h-9 rounded-lg text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer ${
                                stage === 'To Cook'
                                  ? 'bg-[#D97706] hover:bg-[#B45309]'
                                  : stage === 'Preparing'
                                    ? 'bg-[#2F855A] hover:bg-[#246A46]'
                                    : 'bg-[#181A1F] hover:bg-[#2C303A]'
                              }`}
                            >
                              <Check className="w-3.5 h-3.5" />
                              Mark {nextStage}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Category Printer Slip Preview */}
      {printTicket && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#E2E5E9] shadow-xl w-full max-w-[340px] p-5 font-mono text-xs">
            <div className="text-center border-b border-dashed border-[#CBD2D9] pb-3 mb-3">
              <div className="font-bold text-sm">{routeFilter === 'All' ? 'KITCHEN & BAR' : routeFilter.toUpperCase()} TICKET</div>
              <div>HOT CHILLY RESTAURANT</div>
              <div className="mt-1">{printTicket.orderNumber} · {printTicket.tableName || printTicket.type}</div>
            </div>
            <div className="space-y-2 mb-4">
              {printTicket.items
                .filter((i) => routeFilter === 'All' || i.printerRoute === routeFilter)
                .map((i) => (
                  <div key={i.id} className="border-b border-[#EEF0F3] pb-1.5">
                    <div className="font-bold">{i.qty}× {i.name}</div>
                    <div className="text-[10px] text-[#646B76]">{i.printerRoute} · {i.course} · S{i.seat}</div>
                    {i.notes && <div>NOTE: {i.notes}</div>}
                    {i.allergies && <div className="font-bold">ALLERGY: {i.allergies}</div>}
                  </div>
                ))}
            </div>
            <button type="button" onClick={() => setPrintTicket(null)} className="w-full h-9 rounded-lg bg-[#181A1F] text-white font-sans font-semibold cursor-pointer">
              Close Ticket Preview
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
