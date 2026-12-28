import { useState, useEffect, useCallback } from 'react';
import { AuthGate } from './components/AuthGate.tsx';
import { TopBar } from './components/TopBar.tsx';
import { FloorPlanView } from './components/FloorPlanView.tsx';
import { PosRegisterView } from './components/PosRegisterView.tsx';
import { KdsView } from './components/KdsView.tsx';
import { ReservationsView } from './components/ReservationsView.tsx';
import { DeliveryHubView } from './components/DeliveryHubView.tsx';
import { QrKioskView } from './components/QrKioskView.tsx';
import { LoyaltyCrmView } from './components/LoyaltyCrmView.tsx';
import { BackendOpsView } from './components/BackendOpsView.tsx';
import { PinSwitchModal } from './components/PinSwitchModal.tsx';
import {
  apiRequest,
  enqueueOfflineOrder,
  getOfflineQueue,
  setAuthToken,
  syncOfflineOrders,
} from './services/api.ts';
import type {
  AppModule,
  CourseType,
  DeliveryStage,
  FloorTable,
  FloorWall,
  FloorZone,
  KdsStage,
  MenuItem,
  Order,
  OrderType,
  PaymentEntry,
  PosBootstrapData,
  Pricelist,
  PrinterRoute,
  Reservation,
  Role,
  StaffUser,
} from './types/pos.ts';

export default function App() {
  const [authStatus, setAuthStatus] = useState<{ needsSetup: boolean; envAdminConfigured: boolean } | null>(null);
  const [user, setUser] = useState<StaffUser | null>(null);
  const [publicMode, setPublicMode] = useState<'qr' | 'kiosk' | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const m = params.get('mode');
    return m === 'qr' ? 'qr' : m === 'kiosk' ? 'kiosk' : null;
  });

  const [data, setData] = useState<PosBootstrapData | null>(null);
  const [activeBranchId, setActiveBranchId] = useState('br-main');
  const [activeModule, setActiveModule] = useState<AppModule>('floor');
  const [activeOrder, setActiveOrder] = useState<Order | null>(null);
  const [pinModalOpen, setPinModalOpen] = useState(false);

  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [offlineCount, setOfflineCount] = useState(() => getOfflineQueue().length);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  useEffect(() => {
    apiRequest<{ needsSetup: boolean; envAdminConfigured: boolean }>('/api/auth/status')
      .then((res) => setAuthStatus({ needsSetup: res.needsSetup, envAdminConfigured: res.envAdminConfigured }))
      .catch(() => setAuthStatus({ needsSetup: false, envAdminConfigured: false }));
  }, []);

  const loadBootstrap = useCallback(async () => {
    const res = await apiRequest<PosBootstrapData>('/api/bootstrap');
    setData(res);
    setActiveBranchId((cur) => (res.branches.some((b) => b.id === cur) ? cur : res.branches[0]?.id || 'br-main'));
  }, []);

  useEffect(() => {
    const onOnline = async () => {
      setIsOnline(true);
      const count = await syncOfflineOrders();
      setOfflineCount(getOfflineQueue().length);
      if (count > 0) {
        notify(`Synced ${count} offline order(s) to server`);
        void loadBootstrap();
      }
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [loadBootstrap, notify]);

  async function handleAuthenticated(token: string, nextUser: StaffUser) {
    setAuthToken(token);
    setUser(nextUser);
    setPublicMode(null);
    await loadBootstrap();
    if (nextUser.role === 'Kitchen' || nextUser.role === 'Bar') {
      setActiveModule('kds');
    } else {
      setActiveModule('floor');
    }
  }

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {}
    setAuthToken(null);
    setUser(null);
    setData(null);
    setActiveOrder(null);
    const st = await apiRequest<{ needsSetup: boolean; envAdminConfigured: boolean }>('/api/auth/status').catch(() => null);
    if (st) setAuthStatus({ needsSetup: st.needsSetup, envAdminConfigured: st.envAdminConfigured });
  }

  // Standalone Guest QR Menu or Walk-In Kiosk Mode
  if (publicMode) {
    return (
      <QrKioskView
        standalone
        modeDefault={publicMode}
        onExitStandalone={() => setPublicMode(null)}
      />
    );
  }

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-[#F6F7F8] flex items-center justify-center text-sm text-[#646B76]">
        Loading HOT CHILLY RESTAURANT POS…
      </div>
    );
  }

  if (!user) {
    return (
      <AuthGate
        needsSetup={authStatus.needsSetup}
        envAdminConfigured={authStatus.envAdminConfigured}
        onAuthenticated={handleAuthenticated}
        onOpenPublicMode={(mode) => setPublicMode(mode)}
      />
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-[#F6F7F8] flex items-center justify-center text-sm text-[#646B76]">
        Loading restaurant floor plan &amp; menu…
      </div>
    );
  }

  const branch = data.branches.find((b) => b.id === activeBranchId) || data.branches[0];
  const isManager = user.role === 'Manager';
  const isClockedIn = data.shifts.some((s) => s.staffId === user.id && s.status === 'Clocked In');
  const kdsPendingCount = data.orders.filter((o) => o.status !== 'Cancelled' && o.status !== 'Open' && o.kdsStage !== 'Completed').length;
  const deliveryPendingCount = data.orders.filter((o) => o.type === 'Delivery' && o.deliveryStage !== 'Delivered').length;

  function makeDraftOrder(type: OrderType, table?: FloorTable): Order {
    return {
      id: `draft-${Date.now()}`,
      orderNumber: 'NEW',
      branchId: branch.id,
      type,
      platform: 'Direct',
      tableId: table?.id || null,
      tableName: table?.name,
      customerName: table ? `Table ${table.name}` : 'Walk-in Guest',
      cashierId: user!.id,
      cashierName: user!.name,
      guestCount: table?.seats || 1,
      items: [],
      subtotal: 0,
      discountTotal: 0,
      serviceCharge: 0,
      taxTotal: 0,
      tipAmount: 0,
      total: 0,
      payments: [],
      status: 'Open',
      kdsStage: 'To Cook',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }

  function handleOpenTable(table: FloorTable) {
    const existing = table.activeOrderId ? data!.orders.find((o) => o.id === table.activeOrderId) : undefined;
    setActiveOrder(existing ? { ...existing } : makeDraftOrder('Dine-In', table));
    setActiveModule('register');
  }

  function handleStartQuickOrder(type: OrderType) {
    setActiveOrder(makeDraftOrder(type));
    setActiveModule('register');
  }

  async function handleSaveOrder(order: Order, sendToKitchen = false): Promise<Order> {
    if (!navigator.onLine) {
      enqueueOfflineOrder({ ...order, status: sendToKitchen ? 'Sent' : 'Open' });
      setOfflineCount(getOfflineQueue().length);
      notify('Offline mode: order queued locally & will auto-sync.');
      return order;
    }

    const existsOnServer = !order.id.startsWith('draft-');
    if (existsOnServer) {
      const res = await apiRequest<{ order: Order; tables: FloorTable[] }>(`/api/orders/${order.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...order, status: sendToKitchen ? 'Sent' : order.status }),
      });
      setData((prev) =>
        prev
          ? {
              ...prev,
              tables: res.tables,
              orders: prev.orders.map((o) => (o.id === res.order.id ? res.order : o)),
            }
          : prev
      );
      return res.order;
    }

    const res = await apiRequest<{ order: Order; tables: FloorTable[] }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ ...order, sentToKitchen: sendToKitchen }),
    });
    setData((prev) => (prev ? { ...prev, tables: res.tables, orders: [res.order, ...prev.orders] } : prev));
    return res.order;
  }

  async function handlePayOrder(
    orderId: string,
    payload: { payments: PaymentEntry[]; tipAmount: number; invoiceRequested: boolean; companyName?: string }
  ): Promise<Order> {
    const res = await apiRequest<{
      order: Order;
      tables: FloorTable[];
      ingredients: PosBootstrapData['ingredients'];
      customers: PosBootstrapData['customers'];
      giftCards: PosBootstrapData['giftCards'];
      cashSessions: PosBootstrapData['cashSessions'];
      accountingEntries: PosBootstrapData['accountingEntries'];
    }>(`/api/orders/${orderId}/pay`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    setData((prev) =>
      prev
        ? {
            ...prev,
            tables: res.tables,
            ingredients: res.ingredients,
            customers: res.customers,
            giftCards: res.giftCards,
            cashSessions: res.cashSessions,
            accountingEntries: res.accountingEntries,
            orders: prev.orders.some((o) => o.id === res.order.id)
              ? prev.orders.map((o) => (o.id === res.order.id ? res.order : o))
              : [res.order, ...prev.orders],
          }
        : prev
    );
    setActiveOrder(res.order);
    notify(`Order ${res.order.orderNumber} paid — stock & ledger updated.`);
    return res.order;
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F8]">
      <TopBar
        activeModule={activeModule}
        onSelectModule={(m) => {
          if (m === 'register' && !activeOrder) {
            setActiveOrder(makeDraftOrder('Takeaway'));
          }
          setActiveModule(m);
        }}
        branches={data.branches}
        activeBranchId={branch.id}
        onSelectBranch={setActiveBranchId}
        user={user}
        isOnline={isOnline}
        offlineCount={offlineCount}
        onSyncOffline={async () => {
          const n = await syncOfflineOrders();
          setOfflineCount(getOfflineQueue().length);
          notify(`Synced ${n} queued order(s).`);
          await loadBootstrap();
        }}
        onOpenPinSwitch={() => setPinModalOpen(true)}
        onClockToggle={async () => {
          const res = await apiRequest<{ shifts: PosBootstrapData['shifts'] }>('/api/shifts/clock', { method: 'POST' });
          setData((prev) => (prev ? { ...prev, shifts: res.shifts } : prev));
          notify(isClockedIn ? 'Shift clocked out.' : 'Shift clocked in.');
        }}
        isClockedIn={isClockedIn}
        onLogout={handleLogout}
        kdsPendingCount={kdsPendingCount}
        deliveryPendingCount={deliveryPendingCount}
      />

      <main className="flex-1">
        {activeModule === 'floor' && (
          <FloorPlanView
            branchId={branch.id}
            currency={branch.currency}
            zones={data.zones}
            walls={data.walls}
            tables={data.tables}
            orders={data.orders}
            onOpenTable={handleOpenTable}
            onStartQuickOrder={handleStartQuickOrder}
            onSaveLayout={async (tables: FloorTable[], walls: FloorWall[], zones: FloorZone[]) => {
              const res = await apiRequest<{ tables: FloorTable[]; walls: FloorWall[]; zones: FloorZone[] }>('/api/tables/layout', {
                method: 'POST',
                body: JSON.stringify({ tables, walls, zones }),
              });
              setData((prev) => (prev ? { ...prev, ...res } : prev));
              notify('Floor plan layout saved.');
            }}
            onTransferTable={async (sourceTableId, targetTableId, mode) => {
              const res = await apiRequest<{ orders: Order[]; tables: FloorTable[] }>('/api/tables/transfer', {
                method: 'POST',
                body: JSON.stringify({ sourceTableId, targetTableId, mode }),
              });
              setData((prev) => (prev ? { ...prev, ...res } : prev));
              notify(mode === 'merge' ? 'Tables merged successfully.' : 'Order transferred to new table.');
            }}
          />
        )}

        {activeModule === 'register' && activeOrder && (
          <PosRegisterView
            branch={branch}
            order={activeOrder}
            menu={data.menu}
            customers={data.customers}
            giftCards={data.giftCards}
            pricelists={data.pricelists}
            onBackToFloor={() => setActiveModule('floor')}
            onUpdateOrder={setActiveOrder}
            onSaveOrder={handleSaveOrder}
            onPayOrder={handlePayOrder}
          />
        )}

        {activeModule === 'kds' && (
          <KdsView
            orders={data.orders}
            onAdvanceKds={async (orderId: string, stage: KdsStage, route: PrinterRoute | 'All', fireCourse?: CourseType) => {
              const res = await apiRequest<{ order: Order; tables: FloorTable[] }>(`/api/orders/${orderId}/kds`, {
                method: 'POST',
                body: JSON.stringify({ stage, route, fireCourse }),
              });
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      tables: res.tables,
                      orders: prev.orders.map((o) => (o.id === res.order.id ? res.order : o)),
                    }
                  : prev
              );
              notify(fireCourse ? `Fired ${fireCourse} course on ${res.order.orderNumber}.` : `${res.order.orderNumber} → ${res.order.kdsStage}`);
            }}
          />
        )}

        {activeModule === 'reservations' && (
          <ReservationsView
            branchId={branch.id}
            reservations={data.reservations}
            tables={data.tables}
            onCreateReservation={async (payload) => {
              const res = await apiRequest<{ reservation: Reservation; tables: FloorTable[] }>('/api/reservations', {
                method: 'POST',
                body: JSON.stringify(payload),
              });
              setData((prev) => (prev ? { ...prev, tables: res.tables, reservations: [res.reservation, ...prev.reservations] } : prev));
              notify(`Booked ${res.reservation.guestName} for ${res.reservation.time}.`);
            }}
            onUpdateStatus={async (id, status, tableId) => {
              const res = await apiRequest<{ reservation: Reservation; tables: FloorTable[] }>(`/api/reservations/${id}`, {
                method: 'PATCH',
                body: JSON.stringify({ status, tableId }),
              });
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      tables: res.tables,
                      reservations: prev.reservations.map((r) => (r.id === res.reservation.id ? res.reservation : r)),
                    }
                  : prev
              );
            }}
            onSeatAndOpen={async (r) => {
              const res = await apiRequest<{ reservation: Reservation; tables: FloorTable[] }>(`/api/reservations/${r.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ status: 'Seated', tableId: r.tableId }),
              });
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      tables: res.tables,
                      reservations: prev.reservations.map((x) => (x.id === res.reservation.id ? res.reservation : x)),
                    }
                  : prev
              );
              const tbl = res.tables.find((t) => t.id === r.tableId);
              setActiveOrder({ ...makeDraftOrder('Dine-In', tbl), customerName: r.guestName, guestCount: r.partySize });
              setActiveModule('register');
            }}
          />
        )}

        {activeModule === 'delivery' && (
          <DeliveryHubView
            currency={branch.currency}
            orders={data.orders}
            onAdvanceDelivery={async (orderId: string, deliveryStage: DeliveryStage) => {
              const res = await apiRequest<{ order: Order }>(`/api/delivery/${orderId}/status`, {
                method: 'POST',
                body: JSON.stringify({ deliveryStage }),
              });
              setData((prev) => (prev ? { ...prev, orders: prev.orders.map((o) => (o.id === res.order.id ? res.order : o)) } : prev));
              notify(`${res.order.orderNumber} → ${deliveryStage}`);
            }}
            onOpenInRegister={(ord) => {
              setActiveOrder({ ...ord });
              setActiveModule('register');
            }}
          />
        )}

        {activeModule === 'qr-kiosk' && (
          <QrKioskView onOrderCreated={loadBootstrap} />
        )}

        {activeModule === 'loyalty' && (
          <LoyaltyCrmView
            currency={branch.currency}
            isManager={isManager}
            customers={data.customers}
            giftCards={data.giftCards}
            pricelists={data.pricelists}
            campaigns={data.campaigns}
            onCreateCustomer={async (payload) => {
              const res = await apiRequest<{ customer: PosBootstrapData['customers'][0] }>('/api/customers', {
                method: 'POST',
                body: JSON.stringify(payload),
              });
              setData((prev) => (prev ? { ...prev, customers: [res.customer, ...prev.customers] } : prev));
              notify(`Added ${res.customer.name} to CRM.`);
            }}
            onAdjustWallet={async (id, eWalletDelta, pointsDelta) => {
              const res = await apiRequest<{ customer: PosBootstrapData['customers'][0] }>(`/api/customers/${id}/wallet`, {
                method: 'POST',
                body: JSON.stringify({ eWalletDelta, pointsDelta }),
              });
              setData((prev) => (prev ? { ...prev, customers: prev.customers.map((c) => (c.id === id ? res.customer : c)) } : prev));
              notify(`Updated balance for ${res.customer.name}.`);
            }}
            onIssueGiftCard={async (payload) => {
              const res = await apiRequest<{ giftCard: PosBootstrapData['giftCards'][0] }>('/api/giftcards', {
                method: 'POST',
                body: JSON.stringify(payload),
              });
              setData((prev) => (prev ? { ...prev, giftCards: [res.giftCard, ...prev.giftCards] } : prev));
              notify(`Issued gift card ${res.giftCard.code}.`);
            }}
            onTogglePricelist={async (id) => {
              const res = await apiRequest<{ pricelists: Pricelist[] }>(`/api/pricelists/${id}`, { method: 'PATCH', body: JSON.stringify({}) });
              setData((prev) => (prev ? { ...prev, pricelists: res.pricelists } : prev));
            }}
            onCreatePricelist={async (payload) => {
              const res = await apiRequest<{ pricelists: Pricelist[] }>('/api/pricelists', { method: 'POST', body: JSON.stringify(payload) });
              setData((prev) => (prev ? { ...prev, pricelists: res.pricelists } : prev));
              notify('Pricelist rule added.');
            }}
            onSendCampaign={async (payload) => {
              const res = await apiRequest<{ campaign: PosBootstrapData['campaigns'][0] }>('/api/campaigns', { method: 'POST', body: JSON.stringify(payload) });
              setData((prev) => (prev ? { ...prev, campaigns: [res.campaign, ...prev.campaigns] } : prev));
              notify(`Campaign logged for ${res.campaign.recipients} recipients.`);
            }}
          />
        )}

        {activeModule === 'backend' && (
          <BackendOpsView
            branch={branch}
            branches={data.branches}
            menu={data.menu}
            orders={data.orders}
            ingredients={data.ingredients}
            purchaseOrders={data.purchaseOrders}
            cashSessions={data.cashSessions}
            cashMovements={data.cashMovements}
            accountingEntries={data.accountingEntries}
            shifts={data.shifts}
            staff={data.staff}
            isManager={isManager}
            onSnoozeMenuItem={async (id, snoozed) => {
              const res = await apiRequest<{ item: MenuItem }>(`/api/menu/${id}/snooze`, {
                method: 'PATCH',
                body: JSON.stringify({ snoozed }),
              });
              setData((prev) => (prev ? { ...prev, menu: prev.menu.map((m) => (m.id === id ? res.item : m)) } : prev));
              notify(snoozed ? `${res.item.name} snoozed across POS, QR & Kiosk.` : `${res.item.name} restored.`);
            }}
            onCreateMenuItem={async (payload) => {
              const res = await apiRequest<{ menu: MenuItem[] }>('/api/menu', { method: 'POST', body: JSON.stringify(payload) });
              setData((prev) => (prev ? { ...prev, menu: res.menu } : prev));
              notify('Menu item created.');
            }}
            onCreatePO={async (ingredientId, qty) => {
              const res = await apiRequest<{ purchaseOrder: PosBootstrapData['purchaseOrders'][0] }>('/api/inventory/po', {
                method: 'POST',
                body: JSON.stringify({ ingredientId, qty }),
              });
              setData((prev) => (prev ? { ...prev, purchaseOrders: [res.purchaseOrder, ...prev.purchaseOrders] } : prev));
              notify(`Created ${res.purchaseOrder.poNumber}.`);
            }}
            onReceivePO={async (poId) => {
              const res = await apiRequest<{
                purchaseOrders: PosBootstrapData['purchaseOrders'];
                ingredients: PosBootstrapData['ingredients'];
                accountingEntries: PosBootstrapData['accountingEntries'];
              }>(`/api/inventory/po/${poId}/receive`, { method: 'POST' });
              setData((prev) => (prev ? { ...prev, ...res } : prev));
              notify('Stock received & accounting entry posted.');
            }}
            onCashMovement={async (type, amount, reason) => {
              const res = await apiRequest<{ movement: PosBootstrapData['cashMovements'][0]; session: PosBootstrapData['cashSessions'][0] }>(
                '/api/cash/movement',
                { method: 'POST', body: JSON.stringify({ branchId: branch.id, type, amount, reason }) }
              );
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      cashMovements: [res.movement, ...prev.cashMovements],
                      cashSessions: prev.cashSessions.map((s) => (s.id === res.session.id ? res.session : s)),
                    }
                  : prev
              );
              notify(`Cash ${type} recorded.`);
            }}
            onCloseCashSession={async (countedCash, nextOpeningFloat) => {
              const res = await apiRequest<{ cashSessions: PosBootstrapData['cashSessions']; cashMovements: PosBootstrapData['cashMovements'] }>(
                '/api/cash/close',
                { method: 'POST', body: JSON.stringify({ branchId: branch.id, countedCash, nextOpeningFloat }) }
              );
              setData((prev) => (prev ? { ...prev, ...res } : prev));
              notify('Day closed & new cash session opened.');
            }}
            onCreateStaff={async (payload) => {
              const res = await apiRequest<{ staff: StaffUser[] }>('/api/staff', { method: 'POST', body: JSON.stringify({ ...payload, branchId: branch.id }) });
              setData((prev) => (prev ? { ...prev, staff: res.staff } : prev));
            }}
            onResetStaffPassword={async (staffId, password, pin) => {
              const res = await apiRequest<{ staff: StaffUser[] }>(`/api/staff/${staffId}`, {
                method: 'PATCH',
                body: JSON.stringify({ password, pin }),
              });
              setData((prev) => (prev ? { ...prev, staff: res.staff } : prev));
              notify('Staff credentials updated.');
            }}
            onCreateShift={async (payload) => {
              const res = await apiRequest<{ shifts: PosBootstrapData['shifts'] }>('/api/shifts', { method: 'POST', body: JSON.stringify(payload) });
              setData((prev) => (prev ? { ...prev, shifts: res.shifts } : prev));
              notify('Shift scheduled.');
            }}
            onCreateBranch={async (payload) => {
              const res = await apiRequest<{ branches: PosBootstrapData['branches']; zones: FloorZone[]; tables: FloorTable[] }>(
                '/api/branches',
                { method: 'POST', body: JSON.stringify(payload) }
              );
              setData((prev) => (prev ? { ...prev, ...res } : prev));
              notify('New branch created.');
            }}
            onSelectBranch={setActiveBranchId}
          />
        )}
      </main>

      {pinModalOpen && (
        <PinSwitchModal
          staff={data.staff}
          onClose={() => setPinModalOpen(false)}
          onSwitched={async (token, nextUser) => {
            setAuthToken(token);
            setUser(nextUser);
            notify(`Switched terminal user to ${nextUser.name}.`);
            await loadBootstrap();
          }}
        />
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#181A1F] text-white text-xs font-medium px-4 py-2.5 rounded-lg shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
