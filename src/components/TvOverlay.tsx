import { ArrowLeft, Tv } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { TrackedAircraft } from '../types/traffic';
import { getPhaseBadgeStyle, glassPanelClass, subtleTextClass } from './HudGlass';

interface TvOverlayProps {
  focusedAircraft: TrackedAircraft | null;
  onExitTv: () => void;
}

export function TvOverlay({ focusedAircraft, onExitTv }: TvOverlayProps) {
  const solar = useAppStore((s) => s.solar);
  const runwayConfig = useAppStore((s) => s.runwayConfig);
  const weather = useAppStore((s) => s.weather);
  const trafficMode = useAppStore((s) => s.trafficMode);
  const isNight = solar.isNightUi;
  const glass = glassPanelClass(isNight);
  const muted = subtleTextClass(isNight);

  const badge = focusedAircraft ? getPhaseBadgeStyle(focusedAircraft.phase, isNight) : null;

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-5">
      {/* Subtle Top Corner */}
      <div className="flex items-center justify-between">
        <div className={`pointer-events-auto flex items-center gap-2.5 rounded-2xl border px-3.5 py-2 ${glass}`}>
          <Tv className="w-3.5 h-3.5 text-sky-500" />
          <span className="font-semibold text-xs tracking-tight">TINY CDG · TV</span>
          <span className="font-mono-num text-[11px] opacity-80">{solar.parisTimeStr}</span>
          <span
            className={`rounded px-1.5 py-0.5 font-mono-num text-[9.5px] font-bold ${
              trafficMode === 'live'
                ? 'bg-emerald-500/20 text-emerald-500'
                : 'bg-amber-500/20 text-amber-500'
            }`}
          >
            {trafficMode === 'live' ? 'LIVE' : 'DEMO'}
          </span>
        </div>

        <button
          type="button"
          onClick={onExitTv}
          className={`pointer-events-auto flex items-center gap-1.5 rounded-2xl border px-3.5 py-2 text-xs font-medium transition-opacity opacity-70 hover:opacity-100 cursor-pointer ${glass}`}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Quitter TV
        </button>
      </div>

      {/* Discreet Bottom Cinema Strip */}
      <div className="flex items-end justify-center">
        <div
          className={`flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-2.5 text-xs ${glass}`}
        >
          {focusedAircraft ? (
            <>
              <span className="font-mono-num font-bold text-sm">{focusedAircraft.callsign}</span>
              <span className={muted}>
                {focusedAircraft.airlineName}
                {focusedAircraft.icaoType !== '—' ? ` · ${focusedAircraft.icaoType}` : ''}
                {focusedAircraft.originIata && focusedAircraft.destIata
                  ? ` · ${focusedAircraft.originIata} → ${focusedAircraft.destIata}`
                  : ''}
              </span>
              {badge && (
                <span className={`rounded-md border px-1.5 py-0.5 font-mono-num text-[10px] font-bold ${badge.cls}`}>
                  {badge.label}
                </span>
              )}
              <span className="font-mono-num text-[11px]">
                {focusedAircraft.assignedRunway ? `RWY ${focusedAircraft.assignedRunway} · ` : ''}
                {focusedAircraft.onGround
                  ? 'SOL'
                  : `${Math.round(focusedAircraft.altitudeFt)} ft`}{' '}
                · {Math.round(focusedAircraft.groundSpeedKt)} kt
              </span>
            </>
          ) : (
            <span className={`font-mono-num text-xs ${muted}`}>
              LFPG {runwayConfig} OPS
              {weather.loaded && weather.windSpeedKt != null
                ? ` · ${weather.windDirDeg ?? 'VRB'}°/${weather.windSpeedKt}KT`
                : ''}
              {weather.loaded && weather.qnhHpa != null ? ` · QNH ${weather.qnhHpa}` : ''}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
