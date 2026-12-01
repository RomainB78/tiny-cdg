import { Crosshair, Eye, Lock, Navigation2, Plane, Route, Unlock, X } from 'lucide-react';
import { LIVERY_STYLES } from '../lib/airlineData';
import { useAppStore } from '../store/useAppStore';
import { getPhaseBadgeStyle, glassPanelClass, subtleTextClass } from './HudGlass';

export function FlightInspector() {
  const selectedHex = useAppStore((s) => s.selectedHex);
  const lockedHex = useAppStore((s) => s.lockedHex);
  const followMode = useAppStore((s) => s.followMode);
  const concordeSelected = useAppStore((s) => s.concordeSelected);
  const aircraftList = useAppStore((s) => s.aircraftList);
  const airport = useAppStore((s) => s.airport);
  const selectAircraft = useAppStore((s) => s.selectAircraft);
  const toggleLockAircraft = useAppStore((s) => s.toggleLockAircraft);
  const selectConcorde = useAppStore((s) => s.selectConcorde);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const isNight = useAppStore((s) => s.solar.isNightUi);

  const glass = glassPanelClass(isNight);
  const muted = subtleTextClass(isNight);

  if (concordeSelected && airport) {
    const c = airport.landmarks.concorde;
    return (
      <div className="pointer-events-auto fixed bottom-3.5 right-3.5 sm:bottom-4 sm:right-4 z-30 w-[330px] sm:w-[365px]">
        <div className={`rounded-2xl border p-4 transition-all ${glass}`}>
          <div className="flex items-start justify-between gap-2 mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#002157] to-[#ED2939] flex items-center justify-center text-white shadow-sm">
                <Plane className="w-4 h-4 -rotate-45" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono-num font-bold text-sm">F-BVFF</span>
                  <span className="rounded-md px-1.5 py-0.5 font-mono-num text-[9px] font-bold bg-amber-500/20 text-amber-500 border border-amber-500/30">
                    MONUMENT CDG
                  </span>
                </div>
                <p className={`text-xs ${muted}`}>Aérospatiale / BAC Concorde · MSN 215</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => selectConcorde(false)}
              className="rounded-lg p-1 opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs leading-relaxed mb-3 opacity-90">
            Exposé sur son pylône près de Roissypôle face aux terminaux, le Concorde F-BVFF
            d’Air France (série 215) rappelle l’ère supersonique Paris–New York à Mach 2,02
            en 3 h 30. Retiré du service en 2003, il veille aujourd’hui sur le trafic de LFPG.
          </p>

          <div
            className={`grid grid-cols-3 gap-2 rounded-xl border p-2.5 font-mono-num text-[11px] mb-3 ${
              isNight ? 'bg-slate-900/65 border-slate-800' : 'bg-slate-900/[0.04] border-slate-900/10'
            }`}
          >
            <div>
              <div className={`text-[9px] ${muted}`}>CROISIÈRE</div>
              <div className="font-semibold">M 2.02</div>
            </div>
            <div>
              <div className={`text-[9px] ${muted}`}>PLAFOND</div>
              <div className="font-semibold">60 000 ft</div>
            </div>
            <div>
              <div className={`text-[9px] ${muted}`}>ENVERGURE</div>
              <div className="font-semibold">25.6 m</div>
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              requestCameraFocus(c.x, c.y, { distance: 380, pitchDeg: 28, azimuthDeg: -35 })
            }
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white py-2 text-xs font-semibold transition-colors cursor-pointer"
          >
            <Crosshair className="w-3.5 h-3.5" />
            Zoomer 3D sur Concorde F-BVFF
          </button>
        </div>
      </div>
    );
  }

  const ac = selectedHex ? aircraftList.find((a) => a.hex === selectedHex) : null;
  if (!ac) return null;

  const livery = LIVERY_STYLES[ac.livery];
  const phaseBadge = getPhaseBadgeStyle(ac.phase, isNight);
  const isLocked = lockedHex === ac.hex;
  const isOrbitLock = isLocked && followMode === 'orbit';
  const isChaseLock = isLocked && followMode === 'chase';

  const altDisplay = ac.onGround
    ? 'SOL'
    : `${Math.round(ac.altitudeFt).toLocaleString('fr-FR')} ft`;
  const vrate = Math.round(ac.verticalRateFpm);
  const vrateStr = ac.onGround ? '0 fpm' : `${vrate > 0 ? '+' : ''}${vrate} fpm`;

  return (
    <div className="pointer-events-auto fixed bottom-3.5 right-3.5 sm:bottom-4 sm:right-4 z-30 w-[335px] sm:w-[375px]">
      <div className={`rounded-2xl border p-4 transition-all ${glass}`}>
        {/* Header */}
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border border-white/20 shadow-sm relative overflow-hidden"
              style={{ backgroundColor: livery.badgeHex }}
            >
              <span
                className="absolute inset-x-0 bottom-0 h-1.5"
                style={{ backgroundColor: `#${livery.accentColor.toString(16).padStart(6, '0')}` }}
              />
              <Plane className="w-4 h-4 text-white" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-mono-num font-bold text-sm tracking-tight">
                  {ac.callsign}
                </span>
                <span
                  className={`rounded-md border px-1.5 py-0.5 font-mono-num text-[9.5px] font-bold ${phaseBadge.cls}`}
                >
                  {phaseBadge.label}
                </span>
                {ac.sourceLabel && (
                  <span className={`font-mono-num text-[9px] opacity-65 ${muted}`}>
                    {ac.sourceLabel}
                  </span>
                )}
              </div>
              <div className={`text-xs truncate ${muted}`}>
                {ac.airlineName} · <span className="font-mono-num">{ac.registration}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => selectAircraft(null)}
            className="rounded-lg p-1 opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Aircraft model + flight route + runway */}
        <div className="flex items-center justify-between gap-2 mb-3 text-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`rounded-md px-1.5 py-0.5 font-mono-num text-[11px] font-bold ${
                isNight ? 'bg-slate-800 text-slate-100' : 'bg-slate-900/8 text-slate-800'
              }`}
            >
              {ac.icaoType}
            </span>
            <span className={`truncate text-[11px] ${muted}`}>
              {ac.originIata && ac.destIata
                ? `${ac.originIata} → ${ac.destIata}${ac.iataFlight ? ` · ${ac.iataFlight}` : ''}`
                : ac.typeDescription}
            </span>
          </div>
          {ac.assignedRunway ? (
            <span
              className={`shrink-0 rounded-md px-2 py-0.5 font-mono-num text-[10.5px] font-semibold ${
                isNight ? 'bg-sky-500/20 text-sky-300' : 'bg-sky-500/12 text-sky-700'
              }`}
            >
              RWY {ac.assignedRunway}
            </span>
          ) : null}
        </div>

        {/* Live Telemetry Grid */}
        <div
          className={`grid grid-cols-4 gap-2 rounded-xl border p-2.5 font-mono-num mb-3 ${
            isNight ? 'bg-slate-900/65 border-slate-800' : 'bg-slate-900/[0.04] border-slate-900/10'
          }`}
        >
          <div>
            <div className={`text-[9px] ${muted}`}>ALT</div>
            <div className="text-xs font-semibold">{altDisplay}</div>
          </div>
          <div>
            <div className={`text-[9px] ${muted}`}>GS</div>
            <div className="text-xs font-semibold">{Math.round(ac.groundSpeedKt)} kt</div>
          </div>
          <div>
            <div className={`text-[9px] ${muted}`}>CAP</div>
            <div className="text-xs font-semibold flex items-center gap-1">
              <Navigation2
                className="w-2.5 h-2.5 text-sky-500"
                style={{ transform: `rotate(${ac.heading}deg)` }}
              />
              {String(Math.round(ac.heading)).padStart(3, '0')}°
            </div>
          </div>
          <div>
            <div className={`text-[9px] ${muted}`}>VARIO</div>
            <div className="text-xs font-semibold truncate">{vrateStr}</div>
          </div>
        </div>

        {/* Predicted Ground / Taxiway Route */}
        {(ac.routeTargetLabel || ac.taxiwayRouteNames.length > 0) && (
          <div
            className={`flex items-start gap-2 rounded-xl border px-2.5 py-2 mb-3 text-[11px] ${
              isNight ? 'border-slate-800 bg-slate-900/40' : 'border-slate-900/8 bg-slate-900/[0.025]'
            }`}
          >
            <Route className="w-3.5 h-3.5 text-sky-500 shrink-0 mt-0.5" />
            <div className="min-w-0 flex flex-wrap items-center gap-1">
              <span className={`${muted} mr-0.5`}>
                {ac.routeTargetLabel || `Zone ${ac.terminalZone}`}
              </span>
              {ac.taxiwayRouteNames.map((tw, idx) => (
                <span key={`${tw}-${idx}`} className="inline-flex items-center gap-1">
                  {idx > 0 && <span className={`text-[9px] ${muted}`}>→</span>}
                  <span
                    className={`rounded px-1 py-0.5 font-mono-num text-[10px] font-semibold ${
                      isNight ? 'bg-sky-500/15 text-sky-300' : 'bg-sky-500/10 text-sky-700'
                    }`}
                  >
                    {tw}
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* 3D Camera Modes: Orbit Lock, Chase Cam, Focus */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => toggleLockAircraft(ac.hex, 'orbit')}
            className={`flex-1 flex items-center justify-center gap-1.5 rounded-xl py-2 text-[11.5px] font-semibold transition-colors cursor-pointer ${
              isOrbitLock
                ? 'bg-sky-600 text-white hover:bg-sky-500'
                : isNight
                  ? 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                  : 'bg-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            {isOrbitLock ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            {isOrbitLock ? 'Orbite active' : 'Suivre 3D'}
          </button>

          <button
            type="button"
            onClick={() => toggleLockAircraft(ac.hex, 'chase')}
            title="Caméra poursuite derrière l'appareil"
            className={`flex-1 flex items-center justify-center gap-1.5 rounded-xl py-2 text-[11.5px] font-semibold transition-colors cursor-pointer ${
              isChaseLock
                ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                : isNight
                  ? 'border border-slate-700 hover:bg-slate-800 text-slate-200'
                  : 'border border-slate-900/12 hover:bg-slate-900/5 text-slate-800'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            {isChaseLock ? 'Chase actif' : 'Vue Chase'}
          </button>

          <button
            type="button"
            onClick={() =>
              requestCameraFocus(ac.x, ac.y, {
                distance: ac.onGround ? 580 : 1150,
                pitchDeg: 38,
              })
            }
            title="Centrer sur cet avion"
            className={`rounded-xl px-2.5 py-2 border transition-colors cursor-pointer ${
              isNight
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-900/10 hover:bg-slate-900/5 text-slate-700'
            }`}
          >
            <Crosshair className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
