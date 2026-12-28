import { useState, useRef, type PointerEvent } from 'react';
import {
  Plus,
  Move,
  Save,
  ArrowRightLeft,
  Trash2,
  Users,
  ShoppingBag,
  Bike,
  Square,
  Circle,
  RectangleHorizontal,
} from 'lucide-react';
import { fmtMoney } from '../services/api.ts';
import type { FloorTable, FloorWall, FloorZone, Order, OrderType, TableShape } from '../types/pos.ts';

interface FloorPlanViewProps {
  branchId: string;
  currency: string;
  zones: FloorZone[];
  walls: FloorWall[];
  tables: FloorTable[];
  orders: Order[];
  onOpenTable: (table: FloorTable) => void;
  onStartQuickOrder: (type: OrderType) => void;
  onSaveLayout: (nextTables: FloorTable[], nextWalls: FloorWall[], nextZones: FloorZone[]) => Promise<void>;
  onTransferTable: (sourceTableId: string, targetTableId: string, mode: 'transfer' | 'merge') => Promise<void>;
}

const STATUS_STYLE: Record<FloorTable['status'], { bg: string; border: string; text: string; label: string }> = {
  Available: { bg: 'bg-white', border: 'border-[#CBD2D9]', text: 'text-[#2F855A]', label: 'Available' },
  Occupied: { bg: 'bg-[#FDF2F2]', border: 'border-[#C81D25]', text: 'text-[#A6171E]', label: 'Occupied' },
  Cooking: { bg: 'bg-[#FFFBEB]', border: 'border-[#D97706]', text: 'text-[#92400E]', label: 'Cooking' },
  Ready: { bg: 'bg-[#EBF8EE]', border: 'border-[#2F855A]', text: 'text-[#1E6040]', label: 'Ready' },
  Reserved: { bg: 'bg-[#EEF2FF]', border: 'border-[#4F46E5]', text: 'text-[#3730A3]', label: 'Reserved' },
};

export function FloorPlanView({
  branchId,
  currency,
  zones,
  walls,
  tables,
  orders,
  onOpenTable,
  onStartQuickOrder,
  onSaveLayout,
  onTransferTable,
}: FloorPlanViewProps) {
  const branchZones = zones.filter((z) => z.branchId === branchId);
  const [selectedZoneId, setSelectedZoneId] = useState(branchZones[0]?.id || '');
  const activeZoneId = branchZones.some((z) => z.id === selectedZoneId)
    ? selectedZoneId
    : branchZones[0]?.id || '';

  const [editMode, setEditMode] = useState(false);
  const [draftTables, setDraftTables] = useState<FloorTable[] | null>(null);
  const [draftWalls, setDraftWalls] = useState<FloorWall[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [transferOpen, setTransferOpen] = useState(false);
  const [srcTableId, setSrcTableId] = useState('');
  const [dstTableId, setDstTableId] = useState('');
  const [transferMode, setTransferMode] = useState<'transfer' | 'merge'>('transfer');

  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    kind: 'table' | 'wall';
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const liveTables = draftTables ?? tables;
  const liveWalls = draftWalls ?? walls;
  const zoneTables = liveTables.filter((t) => t.zoneId === activeZoneId);
  const zoneWalls = liveWalls.filter((w) => w.zoneId === activeZoneId);
  const activeZone = branchZones.find((z) => z.id === activeZoneId);

  function enterEditMode() {
    setDraftTables(tables.map((t) => ({ ...t })));
    setDraftWalls(walls.map((w) => ({ ...w })));
    setEditMode(true);
  }

  async function commitLayout() {
    if (!draftTables || !draftWalls) return;
    setSaving(true);
    try {
      await onSaveLayout(draftTables, draftWalls, zones);
      setEditMode(false);
      setDraftTables(null);
      setDraftWalls(null);
      setSelectedId(null);
    } finally {
      setSaving(false);
    }
  }

  function addTable(shape: TableShape) {
    if (!draftTables) return;
    const count = draftTables.filter((t) => t.zoneId === activeZoneId).length + 1;
    const newTable: FloorTable = {
      id: `t-${Date.now().toString(36)}`,
      branchId,
      zoneId: activeZoneId,
      name: `${activeZone?.name.slice(0, 1).toUpperCase() || 'T'}${count}`,
      seats: shape === 'rect' ? 6 : shape === 'round' ? 2 : 4,
      shape,
      x: 40 + (count % 5) * 35,
      y: 40 + (count % 4) * 35,
      w: shape === 'rect' ? 150 : shape === 'round' ? 88 : 100,
      h: shape === 'rect' ? 92 : shape === 'round' ? 88 : 90,
      status: 'Available',
    };
    setDraftTables([...draftTables, newTable]);
    setSelectedId(newTable.id);
  }

  function addWall() {
    if (!draftWalls) return;
    const newWall: FloorWall = {
      id: `w-${Date.now().toString(36)}`,
      zoneId: activeZoneId,
      x: 200,
      y: 160,
      w: 160,
      h: 16,
      label: 'Wall / Counter',
    };
    setDraftWalls([...draftWalls, newWall]);
    setSelectedId(newWall.id);
  }

  function removeSelected() {
    if (!selectedId) return;
    if (draftTables?.some((t) => t.id === selectedId)) {
      setDraftTables(draftTables.filter((t) => t.id !== selectedId));
    } else if (draftWalls?.some((w) => w.id === selectedId)) {
      setDraftWalls(draftWalls.filter((w) => w.id !== selectedId));
    }
    setSelectedId(null);
  }

  function handlePointerDown(e: PointerEvent, kind: 'table' | 'wall', id: string, origX: number, origY: number) {
    if (!editMode) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setSelectedId(id);
    dragRef.current = { kind, id, startX: e.clientX, startY: e.clientY, origX, origY };
  }

  function handlePointerMove(e: PointerEvent) {
    if (!dragRef.current || !editMode) return;
    const d = dragRef.current;
    const nx = Math.max(8, Math.round((d.origX + (e.clientX - d.startX)) / 5) * 5);
    const ny = Math.max(8, Math.round((d.origY + (e.clientY - d.startY)) / 5) * 5);
    if (d.kind === 'table' && draftTables) {
      setDraftTables(draftTables.map((t) => (t.id === d.id ? { ...t, x: Math.min(820, nx), y: Math.min(430, ny) } : t)));
    } else if (d.kind === 'wall' && draftWalls) {
      setDraftWalls(draftWalls.map((w) => (w.id === d.id ? { ...w, x: Math.min(820, nx), y: Math.min(460, ny) } : w)));
    }
  }

  function handlePointerUp() {
    dragRef.current = null;
  }

  const branchTables = tables.filter((t) => t.branchId === branchId);
  const occupiedCount = branchTables.filter((t) => t.status !== 'Available').length;

  return (
    <div className="flex flex-col h-[calc(100vh-56px)] bg-[#F6F7F8]">
      {/* Toolbar */}
      <div className="bg-white border-b border-[#E2E5E9] px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-1 p-1 bg-[#F1F3F6] rounded-lg">
            {branchZones.map((zone) => (
              <button
                key={zone.id}
                type="button"
                onClick={() => setSelectedZoneId(zone.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  zone.id === activeZoneId ? 'bg-white text-[#181A1F] shadow-sm' : 'text-[#646B76] hover:text-[#181A1F]'
                }`}
              >
                {zone.name}
              </button>
            ))}
          </div>
          <div className="text-xs text-[#646B76] tabular-nums hidden sm:block">
            {occupiedCount} of {branchTables.length} tables active
            <span className="mx-2" aria-hidden="true">·</span>
            Click any table to open register
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!editMode ? (
            <>
              <button
                type="button"
                onClick={() => onStartQuickOrder('Takeaway')}
                className="h-9 px-3 rounded-lg border border-[#D4D8DF] hover:bg-[#F6F7F8] text-xs font-medium text-[#181A1F] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <ShoppingBag className="w-3.5 h-3.5 text-[#646B76]" />
                Takeaway
              </button>
              <button
                type="button"
                onClick={() => onStartQuickOrder('Delivery')}
                className="h-9 px-3 rounded-lg border border-[#D4D8DF] hover:bg-[#F6F7F8] text-xs font-medium text-[#181A1F] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Bike className="w-3.5 h-3.5 text-[#646B76]" />
                Delivery
              </button>
              <button
                type="button"
                onClick={() => {
                  setSrcTableId(branchTables.find((t) => t.activeOrderId)?.id || '');
                  setDstTableId('');
                  setTransferOpen(true);
                }}
                className="h-9 px-3 rounded-lg border border-[#D4D8DF] hover:bg-[#F6F7F8] text-xs font-medium text-[#181A1F] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <ArrowRightLeft className="w-3.5 h-3.5 text-[#646B76]" />
                Transfer / Merge
              </button>
              <button
                type="button"
                onClick={enterEditMode}
                className="h-9 px-3 rounded-lg bg-[#181A1F] hover:bg-[#2C303A] text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Move className="w-3.5 h-3.5" />
                Edit Layout
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => addTable('square')}
                className="h-9 px-2.5 rounded-lg border border-[#D4D8DF] bg-white hover:bg-[#F6F7F8] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" /> +4-Top
              </button>
              <button
                type="button"
                onClick={() => addTable('round')}
                className="h-9 px-2.5 rounded-lg border border-[#D4D8DF] bg-white hover:bg-[#F6F7F8] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Circle className="w-3.5 h-3.5" /> +Round
              </button>
              <button
                type="button"
                onClick={() => addTable('rect')}
                className="h-9 px-2.5 rounded-lg border border-[#D4D8DF] bg-white hover:bg-[#F6F7F8] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <RectangleHorizontal className="w-3.5 h-3.5" /> +6-Top
              </button>
              <button
                type="button"
                onClick={addWall}
                className="h-9 px-2.5 rounded-lg border border-[#D4D8DF] bg-white hover:bg-[#F6F7F8] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Wall
              </button>
              {selectedId && (
                <button
                  type="button"
                  onClick={removeSelected}
                  className="h-9 px-2.5 rounded-lg border border-[#F5C2C4] bg-[#FDF2F2] text-[#C81D25] text-xs font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setEditMode(false);
                  setDraftTables(null);
                  setDraftWalls(null);
                  setSelectedId(null);
                }}
                className="h-9 px-3 rounded-lg border border-[#D4D8DF] text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={commitLayout}
                className="h-9 px-3.5 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving…' : 'Save Layout'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Floor Canvas */}
      <div className="flex-1 overflow-auto p-5">
        <div
          ref={canvasRef}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onClick={() => editMode && setSelectedId(null)}
          style={{
            backgroundColor: activeZone?.bgTone || '#F8F9FA',
            backgroundImage: editMode
              ? 'radial-gradient(#CBD2D9 1px, transparent 1px)'
              : 'radial-gradient(#E2E5E9 0.75px, transparent 0.75px)',
            backgroundSize: '20px 20px',
          }}
          className="relative w-full min-w-[900px] h-[520px] rounded-xl border border-[#DCE0E5] shadow-xs overflow-hidden select-none"
        >
          {/* Architectural Walls / Counters */}
          {zoneWalls.map((wall) => (
            <div
              key={wall.id}
              onPointerDown={(e) => handlePointerDown(e, 'wall', wall.id, wall.x, wall.y)}
              style={{ left: wall.x, top: wall.y, width: wall.w, height: wall.h }}
              className={`absolute bg-[#3F4652] rounded-sm flex items-center justify-center text-[10px] text-white/85 font-medium ${
                editMode ? 'cursor-grab active:cursor-grabbing' : ''
              } ${selectedId === wall.id ? 'ring-2 ring-[#C81D25]' : ''}`}
            >
              {wall.w > 70 ? wall.label : ''}
            </div>
          ))}

          {/* Tables */}
          {zoneTables.map((table) => {
            const st = STATUS_STYLE[table.status];
            const ord = table.activeOrderId ? orders.find((o) => o.id === table.activeOrderId) : undefined;
            const roundClass = table.shape === 'round' ? 'rounded-full' : 'rounded-xl';
            return (
              <div
                key={table.id}
                role="button"
                tabIndex={0}
                onPointerDown={(e) => handlePointerDown(e, 'table', table.id, table.x, table.y)}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!editMode) onOpenTable(table);
                  else setSelectedId(table.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !editMode) onOpenTable(table);
                }}
                style={{ left: table.x, top: table.y, width: table.w, height: table.h }}
                className={`absolute ${roundClass} ${st.bg} border-2 ${st.border} shadow-xs flex flex-col items-center justify-center p-1.5 transition-shadow ${
                  editMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer hover:shadow-md'
                } ${selectedId === table.id ? 'ring-2 ring-[#181A1F] ring-offset-2' : ''}`}
              >
                <div className="font-display font-bold text-sm text-[#181A1F] leading-none">{table.name}</div>
                <div className={`text-[11px] font-semibold mt-1 ${st.text}`}>{st.label}</div>
                <div className="flex items-center gap-1 text-[10px] text-[#646B76] mt-0.5 tabular-nums">
                  <Users className="w-3 h-3" />
                  <span>{table.seats}</span>
                  {ord && (
                    <>
                      <span>·</span>
                      <span className="font-mono font-semibold text-[#181A1F]">
                        {fmtMoney(ord.total, currency)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Clean Unboxed Status Legend */}
        <div className="mt-4 flex flex-wrap items-center gap-5 text-xs text-[#646B76]">
          {(Object.keys(STATUS_STYLE) as FloorTable['status'][]).map((key) => (
            <div key={key} className="flex items-center gap-1.5">
              <span className={`w-3 h-3 rounded-sm border-2 ${STATUS_STYLE[key].bg} ${STATUS_STYLE[key].border}`} />
              <span>{STATUS_STYLE[key].label}</span>
            </div>
          ))}
          {editMode && (
            <span className="ml-auto text-[#C81D25] font-medium">
              Drag tables or walls to match your room, then click Save Layout.
            </span>
          )}
        </div>
      </div>

      {/* Transfer / Merge Modal */}
      {transferOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#E2E5E9] shadow-xl w-full max-w-[420px] p-6">
            <h3 className="font-display font-bold text-base text-[#181A1F]">Transfer or Merge Table Order</h3>
            <p className="text-xs text-[#646B76] mt-1 mb-4">
              Move an open check to an empty table or merge items with another active table.
            </p>
            <div className="space-y-3">
              <div className="flex gap-1 p-1 bg-[#F1F3F6] rounded-lg">
                <button
                  type="button"
                  onClick={() => setTransferMode('transfer')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${transferMode === 'transfer' ? 'bg-white text-[#181A1F] shadow-sm' : 'text-[#646B76]'}`}
                >
                  Move Table
                </button>
                <button
                  type="button"
                  onClick={() => setTransferMode('merge')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${transferMode === 'merge' ? 'bg-white text-[#181A1F] shadow-sm' : 'text-[#646B76]'}`}
                >
                  Merge Checks
                </button>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3F4652] mb-1">From Occupied Table</label>
                <select
                  value={srcTableId}
                  onChange={(e) => setSrcTableId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm bg-white"
                >
                  <option value="">Select source table…</option>
                  {branchTables.filter((t) => t.activeOrderId).map((t) => (
                    <option key={t.id} value={t.id}>{t.name} ({t.status})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3F4652] mb-1">To Table</label>
                <select
                  value={dstTableId}
                  onChange={(e) => setDstTableId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#D4D8DF] text-sm bg-white"
                >
                  <option value="">Select target table…</option>
                  {branchTables.filter((t) => t.id !== srcTableId).map((t) => (
                    <option key={t.id} value={t.id}>{t.name} ({t.status})</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button
                type="button"
                onClick={() => setTransferOpen(false)}
                className="h-9 px-4 rounded-lg border border-[#D4D8DF] text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!srcTableId || !dstTableId}
                onClick={async () => {
                  await onTransferTable(srcTableId, dstTableId, transferMode);
                  setTransferOpen(false);
                }}
                className="h-9 px-4 rounded-lg bg-[#C81D25] hover:bg-[#A6171E] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm {transferMode === 'merge' ? 'Merge' : 'Transfer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
