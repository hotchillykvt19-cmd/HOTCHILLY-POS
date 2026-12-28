import { useState, useRef, useEffect } from 'react';
import {
  LayoutGrid,
  Grid2x2,
  CreditCard,
  ChefHat,
  CalendarClock,
  Bike,
  QrCode,
  Gift,
  BarChart3,
  ChevronDown,
  WifiOff,
  RefreshCw,
  KeyRound,
  LogOut,
  Clock,
} from 'lucide-react';
import { LOGO_URL } from '../data/seedData.ts';
import type { AppModule, Branch, StaffUser } from '../types/pos.ts';

interface TopBarProps {
  activeModule: AppModule;
  onSelectModule: (m: AppModule) => void;
  branches: Branch[];
  activeBranchId: string;
  onSelectBranch: (id: string) => void;
  user: StaffUser;
  isOnline: boolean;
  offlineCount: number;
  onSyncOffline: () => void;
  onOpenPinSwitch: () => void;
  onClockToggle: () => void;
  isClockedIn: boolean;
  onLogout: () => void;
  kdsPendingCount: number;
  deliveryPendingCount: number;
}

const MODULES: Array<{ id: AppModule; label: string; desc: string; icon: typeof Grid2x2 }> = [
  { id: 'floor', label: 'Floor Plan', desc: 'Visual tables & layout', icon: Grid2x2 },
  { id: 'register', label: 'POS Register', desc: 'Orders, combos & pay', icon: CreditCard },
  { id: 'kds', label: 'Kitchen Display', desc: 'KDS & bar routing', icon: ChefHat },
  { id: 'reservations', label: 'Reservations', desc: 'Bookings & seating', icon: CalendarClock },
  { id: 'delivery', label: 'Delivery Hub', desc: 'UberEats, web & QR', icon: Bike },
  { id: 'qr-kiosk', label: 'QR & Kiosk', desc: 'Self-order channels', icon: QrCode },
  { id: 'loyalty', label: 'Loyalty & CRM', desc: 'Points, cards & promos', icon: Gift },
  { id: 'backend', label: 'Back Office', desc: 'Stock, ledger, HR & AI', icon: BarChart3 },
];

export function TopBar({
  activeModule,
  onSelectModule,
  branches,
  activeBranchId,
  onSelectBranch,
  user,
  isOnline,
  offlineCount,
  onSyncOffline,
  onOpenPinSwitch,
  onClockToggle,
  isClockedIn,
  onLogout,
  kdsPendingCount,
  deliveryPendingCount,
}: TopBarProps) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) setSwitcherOpen(false);
      if (userRef.current && !userRef.current.contains(e.target as Node)) setUserMenuOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const currentMod = MODULES.find((m) => m.id === activeModule) || MODULES[0];

  return (
    <header className="h-14 bg-white border-b border-[#E2E5E9] px-4 flex items-center justify-between gap-4 shrink-0 sticky top-0 z-30">
      {/* Left: App Switcher + Brand */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="relative" ref={switcherRef}>
          <button
            type="button"
            onClick={() => setSwitcherOpen((v) => !v)}
            className="h-9 px-2.5 rounded-lg hover:bg-[#F1F3F6] flex items-center gap-1.5 text-sm font-semibold text-[#181A1F] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            aria-label="Open module switcher"
          >
            <LayoutGrid className="w-4 h-4 text-[#C81D25]" />
            <span className="hidden sm:inline">{currentMod.label}</span>
            <ChevronDown className="w-3.5 h-3.5 text-[#646B76]" />
          </button>
          {switcherOpen && (
            <div className="absolute left-0 top-11 w-[340px] bg-white border border-[#E2E5E9] rounded-xl shadow-lg p-2 grid grid-cols-2 gap-1 z-50">
              {MODULES.map((m) => {
                const Icon = m.icon;
                const active = m.id === activeModule;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onSelectModule(m.id);
                      setSwitcherOpen(false);
                    }}
                    className={`flex items-start gap-2.5 p-2.5 rounded-lg text-left transition-colors cursor-pointer ${
                      active ? 'bg-[#FDF2F2] text-[#C81D25]' : 'hover:bg-[#F6F7F8] text-[#181A1F]'
                    }`}
                  >
                    <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${active ? 'text-[#C81D25]' : 'text-[#646B76]'}`} />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{m.label}</div>
                      <div className="text-[11px] text-[#646B76] truncate">{m.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => onSelectModule('floor')}
          className="flex items-center gap-2 shrink-0 cursor-pointer"
        >
          <img
            src={LOGO_URL}
            alt="Hot Chilly Restaurant"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-full object-contain border border-[#E2E5E9] bg-white"
          />
          <span className="font-display font-bold text-sm tracking-tight text-[#181A1F] whitespace-nowrap shrink-0">
            HOT CHILLY
          </span>
        </button>

        {/* Quick primary workspace tabs (desktop) */}
        <nav className="hidden xl:flex items-center gap-1 ml-3 pl-3 border-l border-[#E2E5E9]">
          {[
            { id: 'floor' as AppModule, label: 'Floor' },
            { id: 'register' as AppModule, label: 'Register' },
            { id: 'kds' as AppModule, label: kdsPendingCount > 0 ? `Kitchen (${kdsPendingCount})` : 'Kitchen' },
            { id: 'reservations' as AppModule, label: 'Bookings' },
            { id: 'delivery' as AppModule, label: deliveryPendingCount > 0 ? `Delivery (${deliveryPendingCount})` : 'Delivery' },
            { id: 'qr-kiosk' as AppModule, label: 'QR & Kiosk' },
            { id: 'loyalty' as AppModule, label: 'Loyalty' },
            { id: 'backend' as AppModule, label: 'Back Office' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectModule(tab.id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeModule === tab.id
                  ? 'bg-[#C81D25] text-white'
                  : 'text-[#4B5563] hover:text-[#181A1F] hover:bg-[#F1F3F6]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Right: Branch, Offline Queue, Staff Account */}
      <div className="flex items-center gap-2 shrink-0">
        {!isOnline && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 bg-[#FEF3C7] text-[#92400E] rounded-md text-xs font-medium whitespace-nowrap">
            <WifiOff className="w-3.5 h-3.5" />
            Offline{offlineCount > 0 ? ` · ${offlineCount} queued` : ''}
          </div>
        )}
        {isOnline && offlineCount > 0 && (
          <button
            type="button"
            onClick={onSyncOffline}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-[#EBF8EE] text-[#2F855A] rounded-md text-xs font-medium hover:bg-[#DCF2E1] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync {offlineCount}
          </button>
        )}

        <select
          aria-label="Active branch"
          value={activeBranchId}
          onChange={(e) => onSelectBranch(e.target.value)}
          className="hidden md:block h-8 px-2.5 rounded-lg border border-[#D4D8DF] text-xs font-medium text-[#181A1F] bg-white focus:outline-none focus:border-[#C81D25] cursor-pointer"
        >
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>

        <div className="relative" ref={userRef}>
          <button
            type="button"
            onClick={() => setUserMenuOpen((v) => !v)}
            className="h-9 px-2.5 rounded-lg border border-[#E2E5E9] hover:border-[#C81D25]/40 bg-white flex items-center gap-2 text-xs font-medium text-[#181A1F] cursor-pointer whitespace-nowrap shrink-0"
          >
            <span className="w-6 h-6 rounded-full bg-[#181A1F] text-white flex items-center justify-center text-[11px] font-semibold">
              {user.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="hidden sm:inline max-w-[110px] truncate">{user.name}</span>
            <span className="hidden md:inline text-[#646B76]">· {user.role}</span>
            <ChevronDown className="w-3.5 h-3.5 text-[#646B76]" />
          </button>

          {userMenuOpen && (
            <div className="absolute right-0 top-11 w-60 bg-white border border-[#E2E5E9] rounded-xl shadow-lg p-1.5 z-50">
              <div className="px-3 py-2 border-b border-[#EEF0F3] mb-1">
                <div className="text-xs font-semibold text-[#181A1F] truncate">{user.name}</div>
                <div className="text-[11px] text-[#646B76] font-mono">ID: {user.loginId} · {user.role}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClockToggle();
                  setUserMenuOpen(false);
                }}
                className="w-full px-3 py-2 text-left text-xs text-[#181A1F] hover:bg-[#F6F7F8] rounded-lg flex items-center gap-2 cursor-pointer"
              >
                <Clock className={`w-3.5 h-3.5 ${isClockedIn ? 'text-[#2F855A]' : 'text-[#646B76]'}`} />
                {isClockedIn ? 'Clock Out Shift' : 'Clock In Shift'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenPinSwitch();
                  setUserMenuOpen(false);
                }}
                className="w-full px-3 py-2 text-left text-xs text-[#181A1F] hover:bg-[#F6F7F8] rounded-lg flex items-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 text-[#646B76]" />
                Switch Cashier (4-Digit PIN)
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen(false);
                  onLogout();
                }}
                className="w-full px-3 py-2 text-left text-xs text-[#C81D25] hover:bg-[#FDF2F2] rounded-lg flex items-center gap-2 cursor-pointer mt-1 border-t border-[#EEF0F3] pt-2"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
