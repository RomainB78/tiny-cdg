import { useMemo, useState } from 'react';
import { Plane, Search, X } from 'lucide-react';
import { LIVERY_STYLES } from '../lib/airlineData';
import { useAppStore } from '../store/useAppStore';
import type { TrackedAircraft } from '../types/traffic';
import { getPhaseBadgeStyle, glassPanelClass, subtleTextClass } from './HudGlass';

type FilterTab = 'ALL' | 'GND' | 'CDG_AIR' | 'OVERFLIGHT';

export function RadarDrawer() {
  const isOpen = useAppStore((s) => s.isRadarListOpen);
  const setOpen = useAppStore((s) => s.setRadarListOpen);
  const aircraftList = useAppStore((s) => s.aircraftList);
  const selectAircraft = useAppStore((s) => s.selectAircraft);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const isNight = useAppStore((s) => s.solar.isNightUi);

  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<FilterTab>('ALL');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = aircraftList.filter((ac) => {
      if (tab === 'GND' && !ac.onGround) return false;
      if (tab === 'CDG_AIR' && (ac.onGround || ac.phase === 'OVERFLIGHT')) return false;
      if (tab === 'OVERFLIGHT' && ac.phase !== 'OVERFLIGHT') return false;
      if (!q) return true;
      return (
        ac.callsign.toLowerCase().includes(q) ||
        ac.airlineName.toLowerCase().includes(q) ||
        ac.icaoType.toLowerCase().includes(q) ||
        ac.registration.toLowerCase().includes(q) ||
        (ac.originIata?.toLowerCase().includes(q) ?? false) ||
        (ac.destIata?.toLowerCase().includes(q) ?? false)
      );
    });

    const rank = (x: TrackedAircraft) => {
      if (x.phase === 'FINAL' || x.phase === 'TAKEOFF' || x.phase === 'LANDING') return 0;
      if (!x.onGround && x.phase !== 'OVERFLIGHT') return 1;
      if (x.onGround && x.phase !== 'PARKED') return 2;
      if (x.phase === 'PARKED') return 3;
      return 4;
    };

    return [...list].sort((a, b) => rank(a) - rank(b) || a.callsign.localeCompare(b.callsign));
  }, [aircraftList, query, tab]);

  if (!isOpen) return null;

  const glass = glassPanelClass(isNight);
  const muted = subtleTextClass(isNight);

  const handleJump = (ac: TrackedAircraft) => {
    selectAircraft(ac.hex);
    requestCameraFocus(ac.x, ac.y, {
      distance: ac.onGround ? 650 : 1250,
      pitchDeg: 42,
    });
    setOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-end p-4 pt-16 sm:p-6 sm:pt-20 bg-slate-950/25 backdrop-blur-[2px]"
      onClick={() => setOpen(false)}
    >
      <div
        className={`w-full max-w-md rounded-3xl border p-4 sm:p-5 max-h-[78vh] flex flex-col ${glass}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="text-sm font-bold tracking-tight">Trafic LFPG en direct</h2>
            <p className={`text-[11px] font-mono-num ${muted}`}>
              {filtered.length} appareil{filtered.length > 1 ? 's' : ''} affiché
              {filtered.length > 1 ? 's' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-xl p-1.5 opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search input */}
        <div
          className={`flex items-center gap-2 rounded-xl border px-3 py-2 mb-3 ${
            isNight ? 'bg-slate-900/75 border-slate-700/60' : 'bg-slate-900/[0.04] border-slate-900/10'
          }`}
        >
          <Search className="w-3.5 h-3.5 opacity-60 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Indicatif, type (A359), immat, CDG..."
            autoFocus
            className="w-full bg-transparent text-xs outline-none placeholder:opacity-50 font-mono-num"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-[10px] opacity-60 hover:opacity-100 cursor-pointer"
            >
              Effacer
            </button>
          )}
        </div>

        {/* Filter pills */}
        <div className="flex items-center gap-1.5 mb-3">
          {(
            [
              ['ALL', 'Tous'],
              ['GND', 'Sol'],
              ['CDG_AIR', 'Approche / Départ'],
              ['OVERFLIGHT', 'Survol'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-lg px-2.5 py-1 text-[10.5px] font-semibold transition-colors cursor-pointer ${
                tab === id
                  ? 'bg-sky-600 text-white'
                  : isNight
                    ? 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                    : 'bg-slate-900/5 text-slate-700 hover:bg-slate-900/10'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Aircraft rows */}
        <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
          {filtered.length === 0 ? (
            <div className={`py-8 text-center text-xs font-mono-num ${muted}`}>
              Aucun appareil correspondant.
            </div>
          ) : (
            filtered.map((ac) => {
              const livery = LIVERY_STYLES[ac.livery];
              const badge = getPhaseBadgeStyle(ac.phase, isNight);
              return (
                <button
                  key={ac.hex}
                  type="button"
                  onClick={() => handleJump(ac)}
                  className={`w-full flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                    isNight
                      ? 'border-slate-800/80 bg-slate-900/50 hover:bg-slate-800/80'
                      : 'border-slate-900/8 bg-white/75 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-7 h-7 rounded-xl flex items-center justify-center shrink-0 border border-white/20"
                      style={{ backgroundColor: livery.badgeHex }}
                    >
                      <Plane className="w-3.5 h-3.5 text-white" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono-num font-bold text-xs">{ac.callsign}</span>
                        {ac.icaoType !== '—' && (
                          <span className={`font-mono-num text-[10px] ${muted}`}>{ac.icaoType}</span>
                        )}
                        {ac.originIata && ac.destIata && (
                          <span className="font-mono-num text-[10px] text-sky-500 font-semibold">
                            {ac.originIata}→{ac.destIata}
                          </span>
                        )}
                      </div>
                      <div className={`text-[10.5px] truncate ${muted}`}>
                        {ac.airlineName}
                        {ac.registration !== '—' ? ` · ${ac.registration}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-0.5 shrink-0">
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono-num text-[9px] font-bold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                    <span className={`font-mono-num text-[10px] ${muted}`}>
                      {ac.onGround ? 'SOL' : `${Math.round(ac.altitudeFt)} ft`} ·{' '}
                      {Math.round(ac.groundSpeedKt)} kt
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
