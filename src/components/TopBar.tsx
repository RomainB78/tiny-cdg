import {
  Award,
  Box,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Crosshair,
  Moon,
  Navigation,
  Radio,
  Search,
  Sun,
  SunMoon,
  Tv,
  Waypoints,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { SPOTTER_CATALOG } from '../lib/airlineData';
import type { ParsedWeather } from '../types/traffic';
import { glassPanelClass, subtleTextClass } from './HudGlass';

interface TopBarProps {
  onEnterTv: () => void;
}

function WeatherIcon({ condition }: { condition: ParsedWeather['condition'] }) {
  switch (condition) {
    case 'rain':
      return <CloudRain className="w-3.5 h-3.5 text-sky-500" />;
    case 'snow':
      return <CloudSnow className="w-3.5 h-3.5 text-cyan-400" />;
    case 'fog':
    case 'mist':
      return <CloudFog className="w-3.5 h-3.5 text-amber-500" />;
    case 'storm':
      return <CloudLightning className="w-3.5 h-3.5 text-amber-400" />;
    case 'clouds':
      return <Cloud className="w-3.5 h-3.5 text-slate-400" />;
    case 'clear':
      return <Sun className="w-3.5 h-3.5 text-amber-500" />;
    default:
      return <Cloud className="w-3.5 h-3.5 text-slate-400 opacity-70" />;
  }
}

export function TopBar({ onEnterTv }: TopBarProps) {
  const trafficMode = useAppStore((s) => s.trafficMode);
  const setTrafficMode = useAppStore((s) => s.setTrafficMode);
  const liveFeedError = useAppStore((s) => s.liveFeedError);
  const liveFeedSource = useAppStore((s) => s.liveFeedSource);
  const solar = useAppStore((s) => s.solar);
  const themeOverride = useAppStore((s) => s.themeOverride);
  const cycleThemeOverride = useAppStore((s) => s.cycleThemeOverride);
  const airCount = useAppStore((s) => s.airCount);
  const groundCount = useAppStore((s) => s.groundCount);
  const runwayConfig = useAppStore((s) => s.runwayConfig);
  const weather = useAppStore((s) => s.weather);
  const isAtisOpen = useAppStore((s) => s.isAtisOpen);
  const setAtisOpen = useAppStore((s) => s.setAtisOpen);
  const setCollectionOpen = useAppStore((s) => s.setCollectionOpen);
  const setRadarListOpen = useAppStore((s) => s.setRadarListOpen);
  const unlockedCount = useAppStore((s) => s.unlockedSpotterIds.length);
  const cameraViewMode = useAppStore((s) => s.cameraViewMode);
  const toggleCameraViewMode = useAppStore((s) => s.toggleCameraViewMode);
  const showTrails = useAppStore((s) => s.showTrails);
  const toggleShowTrails = useAppStore((s) => s.toggleShowTrails);
  const recenterAirport = useAppStore((s) => s.recenterAirport);

  const isNight = solar.isNightUi;
  const glass = glassPanelClass(isNight);
  const muted = subtleTextClass(isNight);

  const btnCls = isNight
    ? 'hover:bg-slate-800/80 text-slate-200 border-slate-700/40'
    : 'hover:bg-slate-900/5 text-slate-700 border-slate-900/10';

  const windArrowRot = weather.windDirDeg != null ? weather.windDirDeg + 180 : 0;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-30 flex items-start justify-between p-3.5 sm:p-4 gap-3">
      {/* Top-Left: Airport Status Badge */}
      <div className="pointer-events-auto flex flex-col gap-1.5">
        <div
          className={`flex items-center whitespace-nowrap gap-2 rounded-2xl border px-3 py-1.5 sm:px-3.5 sm:py-2 transition-colors duration-300 ${glass}`}
        >
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-semibold tracking-tight text-xs sm:text-sm whitespace-nowrap">
              TINY CDG <span className={`font-normal ${muted} hidden lg:inline`}>· LFPG</span>
            </span>
            <span
              title={liveFeedSource ? `Sources: ${liveFeedSource}` : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-mono-num font-semibold tracking-wide shrink-0 ${
                trafficMode === 'live'
                  ? isNight
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-emerald-500/15 text-emerald-700'
                  : isNight
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-amber-500/15 text-amber-700'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  trafficMode === 'live' ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                }`}
              />
              {trafficMode === 'live' ? 'LIVE' : 'DEMO'}
            </span>
          </div>

          <span className={`h-3.5 w-px shrink-0 ${isNight ? 'bg-slate-700' : 'bg-slate-300'}`} />

          <span className="font-mono-num text-[11px] font-medium whitespace-nowrap">
            {solar.parisTimeStr}{' '}
            <span className={`text-[10px] ${muted} hidden xl:inline`}>PAR</span>
          </span>

          <span
            className={`h-3.5 w-px hidden md:inline-block shrink-0 ${
              isNight ? 'bg-slate-700' : 'bg-slate-300'
            }`}
          />

          <button
            type="button"
            onClick={() => setRadarListOpen(true)}
            title="Ouvrir la liste des vols en direct (Ctrl+K)"
            className="hidden md:inline-flex items-center gap-1 font-mono-num text-[11px] font-medium whitespace-nowrap hover:opacity-80 cursor-pointer"
          >
            <span className="text-sky-500 font-semibold">{String(airCount).padStart(2, '0')}</span>{' '}
            <span className={muted}>AIR</span> ·{' '}
            <span className="text-emerald-500 font-semibold">
              {String(groundCount).padStart(2, '0')}
            </span>{' '}
            <span className={muted}>GND</span>
          </button>

          <span
            className={`rounded-lg px-2 py-0.5 font-mono-num text-[10px] font-semibold tracking-wider whitespace-nowrap shrink-0 ${
              isNight
                ? 'bg-slate-800/90 text-sky-300 border border-slate-700/60'
                : 'bg-slate-900/5 text-slate-700 border border-slate-900/10'
            }`}
          >
            {runwayConfig === 'WEST' ? 'WEST 26/27' : 'EAST 08/09'}
          </span>
        </div>

        {liveFeedError && trafficMode === 'live' && (
          <div className={`w-fit rounded-xl border px-3 py-1 text-[11px] text-amber-500 ${glass}`}>
            {liveFeedError}
          </div>
        )}
      </div>

      {/* Top-Right: Real METAR Pill & Icon Controls */}
      <div className="pointer-events-auto relative flex flex-col items-end gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAtisOpen(!isAtisOpen)}
            title="Ouvrir le METAR LFPG temps réel"
            className={`flex items-center whitespace-nowrap gap-2 rounded-2xl border px-3 py-1.5 sm:py-2 text-xs transition-all cursor-pointer ${glass} hover:scale-[1.01]`}
          >
            <WeatherIcon condition={weather.condition} />
            {weather.loaded ? (
              <>
                <div className="flex items-center gap-1 font-mono-num text-[11px] font-medium whitespace-nowrap">
                  {weather.windDirDeg != null && (
                    <Navigation
                      className="w-3 h-3 text-sky-500 transition-transform duration-500 shrink-0"
                      style={{ transform: `rotate(${windArrowRot}deg)` }}
                    />
                  )}
                  <span>
                    {weather.windSpeedKt == null
                      ? '—'
                      : weather.windVariable
                        ? `VRB/${weather.windSpeedKt}kt`
                        : `${String(weather.windDirDeg ?? 0).padStart(3, '0')}°/${weather.windSpeedKt}kt`}
                  </span>
                </div>
                {weather.tempC != null && (
                  <span className={`hidden lg:inline font-mono-num text-[11px] whitespace-nowrap ${muted}`}>
                    {weather.tempC}°C
                  </span>
                )}
                {weather.qnhHpa != null && (
                  <span className="hidden lg:inline font-mono-num text-[11px] font-semibold whitespace-nowrap">
                    {weather.qnhHpa}
                  </span>
                )}
                {weather.flightCategory && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono-num text-[9.5px] font-bold whitespace-nowrap shrink-0 ${
                      isNight ? 'bg-sky-500/20 text-sky-300' : 'bg-sky-500/12 text-sky-700'
                    }`}
                  >
                    {weather.flightCategory}
                  </span>
                )}
              </>
            ) : (
              <span className={`font-mono-num text-[11px] whitespace-nowrap ${muted}`}>
                {weather.error ? 'METAR indisponible' : 'METAR…'}
              </span>
            )}
          </button>

          {/* Discreet Action Bar */}
          <div
            className={`flex items-center gap-0.5 rounded-2xl border p-1 transition-colors duration-300 ${glass}`}
          >
            <button
              type="button"
              onClick={() => setRadarListOpen(true)}
              title="Rechercher un vol / Liste radar (Ctrl+K)"
              className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${btnCls}`}
            >
              <Search className="w-3.5 h-3.5 text-sky-500" />
            </button>

            <button
              type="button"
              onClick={toggleShowTrails}
              title={showTrails ? 'Masquer les trajectoires 3D' : 'Afficher les trajectoires 3D'}
              className={`hidden sm:flex items-center rounded-xl px-2 py-1.5 text-[11px] transition-colors cursor-pointer ${btnCls} ${
                showTrails ? 'text-sky-500' : 'opacity-60'
              }`}
            >
              <Waypoints className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={toggleCameraViewMode}
              title={`Basculer Vue 3D / Vue 2D (actuel: ${cameraViewMode.toUpperCase()})`}
              className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-mono-num font-semibold transition-colors cursor-pointer ${btnCls}`}
            >
              <Box className="w-3.5 h-3.5 text-sky-500" />
              <span className="hidden sm:inline uppercase">{cameraViewMode}</span>
            </button>

            <button
              type="button"
              onClick={() => setCollectionOpen(true)}
              title="Collection Spotter"
              className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-mono-num font-semibold transition-colors cursor-pointer ${btnCls}`}
            >
              <Award className="w-3.5 h-3.5 text-amber-500" />
              <span className="hidden md:inline">
                {unlockedCount}/{SPOTTER_CATALOG.length}
              </span>
            </button>

            <button
              type="button"
              onClick={onEnterTv}
              title="Mode TV (/tv)"
              className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${btnCls}`}
            >
              <Tv className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">TV</span>
            </button>

            <button
              type="button"
              onClick={cycleThemeOverride}
              title={`Cycle Jour/Nuit (actuel: ${themeOverride.toUpperCase()})`}
              className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-mono-num font-medium transition-colors cursor-pointer ${btnCls}`}
            >
              {themeOverride === 'auto' ? (
                <SunMoon className="w-3.5 h-3.5 text-sky-500" />
              ) : themeOverride === 'day' ? (
                <Sun className="w-3.5 h-3.5 text-amber-500" />
              ) : (
                <Moon className="w-3.5 h-3.5 text-indigo-400" />
              )}
              <span className="hidden xl:inline uppercase text-[10px]">{themeOverride}</span>
            </button>

            <button
              type="button"
              onClick={() => setTrafficMode(trafficMode === 'live' ? 'demo' : 'live')}
              title="Basculer Live ADS-B / Démo réaliste"
              className={`flex items-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-mono-num font-semibold transition-colors cursor-pointer ${btnCls}`}
            >
              <Radio
                className={`w-3.5 h-3.5 ${
                  trafficMode === 'live' ? 'text-emerald-500' : 'text-amber-500'
                }`}
              />
              <span className="hidden md:inline">
                {trafficMode === 'live' ? 'LIVE' : 'DEMO'}
              </span>
            </button>

            <button
              type="button"
              onClick={recenterAirport}
              title="Recentrer la vue 3D sur LFPG"
              className={`flex items-center rounded-xl p-1.5 transition-colors cursor-pointer ${btnCls}`}
            >
              <Crosshair className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Real METAR Popover */}
        {isAtisOpen && (
          <div className={`w-[340px] sm:w-[410px] rounded-2xl border p-4 transition-all ${glass}`}>
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold tracking-wider uppercase">
                  METAR LFPG · Temps réel
                </span>
                {weather.flightCategory && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono-num text-[10px] font-semibold ${
                      isNight ? 'bg-slate-800 text-sky-300' : 'bg-slate-900/5 text-slate-700'
                    }`}
                  >
                    {weather.flightCategory}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setAtisOpen(false)}
                className={`rounded-lg p-1 cursor-pointer ${btnCls}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {weather.loaded ? (
              <div
                className={`rounded-xl border p-3 font-mono-num text-[11px] leading-relaxed space-y-1 ${
                  isNight
                    ? 'bg-slate-900/75 border-slate-800 text-slate-200'
                    : 'bg-slate-900/[0.04] border-slate-900/10 text-slate-800'
                }`}
              >
                {weather.metarLines.map((line, i) => (
                  <div
                    key={i}
                    className={
                      i === weather.metarLines.length - 1
                        ? `pt-1.5 mt-1.5 border-t ${
                            isNight
                              ? 'border-slate-800 text-sky-300'
                              : 'border-slate-200 text-sky-800'
                          } break-words`
                        : ''
                    }
                  >
                    {line}
                  </div>
                ))}
              </div>
            ) : (
              <div className={`rounded-xl border p-3 font-mono-num text-[11px] ${muted}`}>
                {weather.error
                  ? `Impossible de récupérer le METAR LFPG (${weather.error}).`
                  : 'Récupération du METAR officiel LFPG en cours…'}
              </div>
            )}

            {weather.loaded && weather.tempC != null && weather.tempC <= 3 && (
              <div className="mt-2.5 text-[11px] text-sky-500 font-medium">
                Température ≤ 3°C : équipes de dégivrage actives sur les aires de trafic.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
