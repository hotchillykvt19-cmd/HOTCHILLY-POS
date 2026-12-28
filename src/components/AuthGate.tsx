import { useState, type FormEvent } from 'react';
import { Lock, User, KeyRound, Eye, EyeOff, QrCode, MonitorSmartphone, ArrowRight } from 'lucide-react';
import { LOGO_URL } from '../data/seedData.ts';
import { apiRequest } from '../services/api.ts';
import type { StaffUser } from '../types/pos.ts';

interface AuthGateProps {
  needsSetup: boolean;
  envAdminConfigured: boolean;
  onAuthenticated: (token: string, user: StaffUser) => void;
  onOpenPublicMode: (mode: 'qr' | 'kiosk') => void;
}

export function AuthGate({
  needsSetup,
  envAdminConfigured,
  onAuthenticated,
  onOpenPublicMode,
}: AuthGateProps) {
  const [loginId, setLoginId] = useState(needsSetup ? 'admin' : '');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('1234');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (needsSetup) {
        const res = await apiRequest<{ token: string; user: StaffUser }>('/api/auth/bootstrap', {
          method: 'POST',
          body: JSON.stringify({ loginId: loginId.trim(), name: name.trim(), password, pin: pin.trim() }),
        });
        onAuthenticated(res.token, res.user);
      } else {
        const res = await apiRequest<{ token: string; user: StaffUser }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ loginId: loginId.trim(), password }),
        });
        onAuthenticated(res.token, res.user);
      }
    } catch (err: any) {
      setError(err?.message || 'Could not sign in. Please verify your credentials.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F6F7F8] flex flex-col">
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-[920px] grid grid-cols-1 lg:grid-cols-12 bg-white border border-[#E2E5E9] rounded-xl overflow-hidden shadow-sm">
          {/* Left Restaurant Identity Panel */}
          <div className="lg:col-span-5 bg-[#181A1F] text-white p-8 lg:p-10 flex flex-col justify-between">
            <div>
              <div className="bg-white rounded-full w-24 h-24 p-1.5 flex items-center justify-center mb-6 shadow-sm">
                <img
                  src={LOGO_URL}
                  alt="Hot Chilly Restaurant Logo"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain rounded-full"
                />
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                HOT CHILLY RESTAURANT
              </h1>
              <p className="text-sm text-[#B8BEC8] mt-3 leading-relaxed">
                Unified Point of Sale, live dining floor plan, kitchen &amp; bar display, QR self-ordering, loyalty, inventory recipes, accounting, and staff shifts.
              </p>
            </div>

            <div className="mt-10 pt-6 border-t border-white/10 space-y-2.5 text-xs text-[#B8BEC8]">
              <div className="flex items-center justify-between">
                <span>Staff Sign-In</span>
                <span className="text-white font-medium">Login ID &amp; Password</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Shared Terminal Switch</span>
                <span className="text-white font-medium">4-Digit Staff PIN</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Self-Order Channels</span>
                <span className="text-white font-medium">Table QR &amp; Kiosk</span>
              </div>
            </div>
          </div>

          {/* Right Form Panel */}
          <div className="lg:col-span-7 p-8 lg:p-10 flex flex-col justify-center">
            <div className="mb-6">
              <h2 className="font-display text-xl font-bold text-[#181A1F]">
                {needsSetup ? 'Create Manager Login' : 'Staff Sign In'}
              </h2>
              <p className="text-sm text-[#646B76] mt-1">
                {needsSetup
                  ? 'First-time setup: choose your manager Login ID, password, and optional 4-digit PIN. No email address is required.'
                  : 'Enter your assigned Staff Login ID and password to open your register or dashboard.'}
              </p>
            </div>

            {error && (
              <div className="mb-4 px-3.5 py-2.5 bg-[#FDF2F2] border border-[#F5C2C4] rounded-lg text-sm text-[#A6171E]">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#3F4652] mb-1.5" htmlFor="loginId">
                  Staff Login ID
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#8C95A2] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="loginId"
                    type="text"
                    required
                    autoComplete="username"
                    placeholder="e.g. admin, cashier1, chef_raj"
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-[#D4D8DF] text-sm text-[#181A1F] bg-white focus:outline-none focus:ring-2 focus:ring-[#C81D25]/25 focus:border-[#C81D25]"
                  />
                </div>
              </div>

              {needsSetup && (
                <div>
                  <label className="block text-xs font-medium text-[#3F4652] mb-1.5" htmlFor="managerName">
                    Manager Display Name
                  </label>
                  <input
                    id="managerName"
                    type="text"
                    required
                    placeholder="e.g. Vikram Sharma"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-lg border border-[#D4D8DF] text-sm text-[#181A1F] bg-white focus:outline-none focus:ring-2 focus:ring-[#C81D25]/25 focus:border-[#C81D25]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#3F4652] mb-1.5" htmlFor="password">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#8C95A2] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="password"
                    type={showPw ? 'text' : 'password'}
                    required
                    minLength={needsSetup ? 6 : 1}
                    autoComplete={needsSetup ? 'new-password' : 'current-password'}
                    placeholder={needsSetup ? 'At least 6 characters' : 'Enter password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-11 pl-10 pr-10 rounded-lg border border-[#D4D8DF] text-sm text-[#181A1F] bg-white focus:outline-none focus:ring-2 focus:ring-[#C81D25]/25 focus:border-[#C81D25]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#646B76] hover:text-[#181A1F]"
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {needsSetup && (
                <div>
                  <label className="block text-xs font-medium text-[#3F4652] mb-1.5" htmlFor="pin">
                    4-Digit Quick Terminal PIN (Optional)
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#8C95A2] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="pin"
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      placeholder="1234"
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-[#D4D8DF] text-sm font-mono tabular-nums text-[#181A1F] bg-white focus:outline-none focus:ring-2 focus:ring-[#C81D25]/25 focus:border-[#C81D25]"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 bg-[#C81D25] hover:bg-[#A6171E] disabled:opacity-60 text-white font-semibold text-sm rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {loading
                  ? 'Signing in…'
                  : needsSetup
                    ? 'Save Manager Account & Open POS'
                    : 'Open POS Workspace'}
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>

            {envAdminConfigured && !needsSetup && (
              <p className="text-xs text-[#646B76] mt-3">
                Server owner override is enabled via environment configuration.
              </p>
            )}

            <div className="mt-8 pt-5 border-t border-[#E2E5E9]">
              <p className="text-xs text-[#646B76] mb-3">
                Guest-facing self-ordering screens (no staff login required)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onOpenPublicMode('qr')}
                  className="h-10 px-3 rounded-lg border border-[#D4D8DF] hover:border-[#181A1F] text-xs font-medium text-[#181A1F] flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4 text-[#C81D25]" />
                  Guest QR Table Menu
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPublicMode('kiosk')}
                  className="h-10 px-3 rounded-lg border border-[#D4D8DF] hover:border-[#181A1F] text-xs font-medium text-[#181A1F] flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <MonitorSmartphone className="w-4 h-4 text-[#2F855A]" />
                  Walk-In Kiosk Mode
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
