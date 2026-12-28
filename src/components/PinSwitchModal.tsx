import { useState } from 'react';
import { X, Delete, KeyRound } from 'lucide-react';
import { apiRequest } from '../services/api.ts';
import type { StaffUser } from '../types/pos.ts';

interface PinSwitchModalProps {
  onClose: () => void;
  onSwitched: (token: string, user: StaffUser) => void;
  staff: StaffUser[];
}

export function PinSwitchModal({ onClose, onSwitched, staff }: PinSwitchModalProps) {
  const [pin, setPin] = useState('');
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submitPin(nextPin: string) {
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: StaffUser }>('/api/auth/pin', {
        method: 'POST',
        body: JSON.stringify({ pin: nextPin, staffId: selectedStaffId || undefined }),
      });
      onSwitched(res.token, res.user);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'PIN not recognized.');
      setPin('');
    } finally {
      setLoading(false);
    }
  }

  function pressDigit(d: string) {
    if (pin.length >= 4 || loading) return;
    const next = pin + d;
    setPin(next);
    if (next.length === 4) {
      void submitPin(next);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl border border-[#E2E5E9] shadow-xl w-full max-w-[360px] p-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#C81D25]" />
            <h3 className="font-display font-bold text-base text-[#181A1F]">Switch Staff via PIN</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-[#F1F3F6] flex items-center justify-center text-[#646B76] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <select
          value={selectedStaffId}
          onChange={(e) => setSelectedStaffId(e.target.value)}
          className="w-full h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm mb-4 bg-white"
        >
          <option value="">Any active staff member (auto-match PIN)</option>
          {staff.filter((s) => s.active && s.hasPin).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.role})
            </option>
          ))}
        </select>

        <div className="flex justify-center gap-3 mb-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className={`w-11 h-12 rounded-lg border flex items-center justify-center font-mono text-xl font-bold ${
                pin[i] ? 'border-[#C81D25] bg-[#FDF2F2] text-[#181A1F]' : 'border-[#D4D8DF] bg-[#F8F9FA]'
              }`}
            >
              {pin[i] ? '•' : ''}
            </div>
          ))}
        </div>

        {error && (
          <p className="text-xs text-[#C81D25] text-center mb-3">{error}</p>
        )}

        <div className="grid grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((key) => {
            if (!key) return <div key="blank" />;
            if (key === 'del') {
              return (
                <button
                  key="del"
                  type="button"
                  onClick={() => setPin((p) => p.slice(0, -1))}
                  className="h-12 rounded-lg border border-[#E2E5E9] hover:bg-[#F6F7F8] flex items-center justify-center text-[#181A1F] cursor-pointer"
                >
                  <Delete className="w-4 h-4" />
                </button>
              );
            }
            return (
              <button
                key={key}
                type="button"
                onClick={() => pressDigit(key)}
                className="h-12 rounded-lg border border-[#E2E5E9] hover:bg-[#F6F7F8] text-base font-semibold font-mono text-[#181A1F] cursor-pointer"
              >
                {key}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
