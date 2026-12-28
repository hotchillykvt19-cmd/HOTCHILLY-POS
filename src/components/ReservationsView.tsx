import { useState, type FormEvent } from 'react';
import { CalendarClock, Plus, Users, Globe, Phone, MapPin, Check, Armchair } from 'lucide-react';
import type { FloorTable, Reservation } from '../types/pos.ts';

interface ReservationsViewProps {
  branchId: string;
  reservations: Reservation[];
  tables: FloorTable[];
  onCreateReservation: (payload: Omit<Reservation, 'id' | 'createdAt' | 'status'>) => Promise<void>;
  onUpdateStatus: (id: string, status: Reservation['status'], tableId?: string | null) => Promise<void>;
  onSeatAndOpen: (reservation: Reservation) => void;
}

export function ReservationsView({
  branchId,
  reservations,
  tables,
  onCreateReservation,
  onUpdateStatus,
  onSeatAndOpen,
}: ReservationsViewProps) {
  const [sourceFilter, setSourceFilter] = useState<'All' | Reservation['source']>('All');
  const [showForm, setShowForm] = useState(false);

  const [guestName, setGuestName] = useState('');
  const [phone, setPhone] = useState('');
  const [partySize, setPartySize] = useState(2);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [time, setTime] = useState('19:30');
  const [source, setSource] = useState<Reservation['source']>('Google Maps');
  const [tableId, setTableId] = useState('');
  const [notes, setNotes] = useState('');

  const branchTables = tables.filter((t) => t.branchId === branchId);
  const branchReservations = reservations.filter(
    (r) => r.branchId === branchId && (sourceFilter === 'All' || r.source === sourceFilter)
  );

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!guestName.trim()) return;
    await onCreateReservation({
      branchId,
      guestName: guestName.trim(),
      phone: phone.trim(),
      partySize,
      date,
      time,
      source,
      tableId: tableId || null,
      notes: notes.trim(),
    });
    setGuestName('');
    setPhone('');
    setNotes('');
    setTableId('');
    setShowForm(false);
  }

  const totalCovers = branchReservations.filter((r) => r.status !== 'No-Show').reduce((s, r) => s + r.partySize, 0);

  return (
    <div className="p-5 max-w-[1280px] mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-xl text-[#181A1F]">Table Reservations</h2>
          <p className="text-xs text-[#646B76] mt-0.5">
            {branchReservations.length} bookings · {totalCovers} total covers across Website, Reserve with Google, and Phone
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="h-10 px-4 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" /> New Booking
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center gap-1 p-1 bg-[#E9ECEF] rounded-lg w-fit">
        {(['All', 'Google Maps', 'Website', 'Phone', 'Walk-In'] as const).map((src) => (
          <button
            key={src}
            type="button"
            onClick={() => setSourceFilter(src)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              sourceFilter === src ? 'bg-white text-[#181A1F] shadow-xs' : 'text-[#646B76]'
            }`}
          >
            {src === 'Google Maps' ? 'Reserve with Google' : src}
          </button>
        ))}
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="bg-white border border-[#E2E5E9] rounded-xl p-5 grid grid-cols-1 md:grid-cols-4 gap-3">
          <input required placeholder="Guest Name" value={guestName} onChange={(e) => setGuestName(e.target.value)} className="h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm" />
          <input placeholder="Phone Number" value={phone} onChange={(e) => setPhone(e.target.value)} className="h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm" />
          <input type="number" min="1" max="24" value={partySize} onChange={(e) => setPartySize(Number(e.target.value))} className="h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm" />
          <select value={source} onChange={(e) => setSource(e.target.value as Reservation['source'])} className="h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm bg-white">
            <option value="Google Maps">Reserve with Google (Maps)</option>
            <option value="Website">Website Booking</option>
            <option value="Phone">Phone</option>
            <option value="Walk-In">Walk-In Waitlist</option>
          </select>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm" />
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm" />
          <select value={tableId} onChange={(e) => setTableId(e.target.value)} className="h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm bg-white">
            <option value="">Assign table later</option>
            {branchTables.map((t) => (
              <option key={t.id} value={t.id}>{t.name} ({t.seats} seats · {t.status})</option>
            ))}
          </select>
          <input placeholder="Special request / notes" value={notes} onChange={(e) => setNotes(e.target.value)} className="h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm" />
          <div className="md:col-span-4 flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setShowForm(false)} className="h-9 px-4 rounded-lg border border-[#D4D8DF] text-xs font-medium cursor-pointer">Cancel</button>
            <button type="submit" className="h-9 px-4 rounded-lg bg-[#181A1F] text-white text-xs font-semibold cursor-pointer">Save Reservation</button>
          </div>
        </form>
      )}

      {/* Table */}
      <div className="bg-white border border-[#E2E5E9] rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[780px]">
          <thead>
            <tr className="border-b border-[#E2E5E9] bg-[#FAFAFB] text-[11px] font-semibold text-[#646B76] uppercase tracking-wider">
              <th className="py-3 px-4">Guest</th>
              <th className="py-3 px-4">Date &amp; Time</th>
              <th className="py-3 px-4 text-right">Party</th>
              <th className="py-3 px-4">Channel</th>
              <th className="py-3 px-4">Table</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EEF0F3] text-xs">
            {branchReservations.map((r) => {
              const tbl = branchTables.find((t) => t.id === r.tableId);
              return (
                <tr key={r.id} className="hover:bg-[#FAFAFB]">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#181A1F]">{r.guestName}</div>
                    <div className="text-[11px] text-[#646B76]">{r.phone || r.notes || '—'}</div>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-[#181A1F]">
                    {r.date} · {r.time}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1"><Users className="w-3.5 h-3.5 text-[#646B76]" />{r.partySize}</span>
                  </td>
                  <td className="py-3 px-4 text-[#4B5563]">
                    <span className="inline-flex items-center gap-1">
                      {r.source === 'Google Maps' && <MapPin className="w-3.5 h-3.5 text-[#2F855A]" />}
                      {r.source === 'Website' && <Globe className="w-3.5 h-3.5 text-[#4F46E5]" />}
                      {r.source === 'Phone' && <Phone className="w-3.5 h-3.5 text-[#646B76]" />}
                      {r.source === 'Walk-In' && <CalendarClock className="w-3.5 h-3.5 text-[#D97706]" />}
                      {r.source}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={r.tableId || ''}
                      onChange={(e) => onUpdateStatus(r.id, r.status, e.target.value || null)}
                      className="h-8 px-2 rounded border border-[#D4D8DF] text-xs bg-white"
                    >
                      <option value="">Unassigned</option>
                      {branchTables.map((t) => (
                        <option key={t.id} value={t.id}>{t.name} ({t.seats})</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3 px-4 font-semibold">
                    <span className={
                      r.status === 'Seated' ? 'text-[#2F855A]' :
                      r.status === 'Confirmed' ? 'text-[#181A1F]' :
                      r.status === 'Pending' ? 'text-[#D97706]' : 'text-[#646B76]'
                    }>
                      {r.status}
                    </span>
                    {tbl && r.notes && <div className="text-[10px] font-normal text-[#646B76] truncate max-w-[140px]">{r.notes}</div>}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {r.status === 'Pending' && (
                        <button
                          type="button"
                          onClick={() => onUpdateStatus(r.id, 'Confirmed', r.tableId)}
                          className="h-7 px-2.5 rounded border border-[#D4D8DF] hover:bg-[#F1F3F6] font-medium cursor-pointer flex items-center gap-1"
                        >
                          <Check className="w-3 h-3" /> Confirm
                        </button>
                      )}
                      {(r.status === 'Confirmed' || r.status === 'Pending') && (
                        <button
                          type="button"
                          onClick={() => onSeatAndOpen(r)}
                          className="h-7 px-2.5 rounded bg-[#C81D25] hover:bg-[#A6171E] text-white font-semibold cursor-pointer flex items-center gap-1"
                        >
                          <Armchair className="w-3 h-3" /> Seat &amp; Open
                        </button>
                      )}
                      {r.status === 'Seated' && (
                        <button
                          type="button"
                          onClick={() => onUpdateStatus(r.id, 'Completed', r.tableId)}
                          className="h-7 px-2.5 rounded border border-[#2F855A] text-[#2F855A] font-semibold cursor-pointer"
                        >
                          Complete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
