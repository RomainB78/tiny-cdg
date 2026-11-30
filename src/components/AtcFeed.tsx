import { ChevronDown, ChevronUp, Radio } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { glassPanelClass, subtleTextClass } from './HudGlass';

export function AtcFeed() {
  const clearances = useAppStore((s) => s.clearances);
  const isCollapsed = useAppStore((s) => s.isAtcCollapsed);
  const toggleCollapsed = useAppStore((s) => s.toggleAtcCollapsed);
  const aircraftList = useAppStore((s) => s.aircraftList);
  const selectAircraft = useAppStore((s) => s.selectAircraft);
  const requestCameraFocus = useAppStore((s) => s.requestCameraFocus);
  const isNight = useAppStore((s) => s.solar.isNightUi);

  const glass = glassPanelClass(isNight);
  const muted = subtleTextClass(isNight);
  const visibleLines = clearances.slice(0, 4);

  const handleRowClick = (hex: string) => {
    const target = aircraftList.find((a) => a.hex === hex);
    selectAircraft(hex);
    if (target) {
      requestCameraFocus(target.x, target.y, target.onGround ? 0.55 : 0.34);
    }
  };

  return (
    <div className="pointer-events-auto fixed bottom-3.5 left-3.5 sm:bottom-4 sm:left-4 z-20 max-w-[360px] sm:max-w-[430px]">
      <div className={`rounded-2xl border transition-all duration-300 overflow-hidden ${glass}`}>
        <button
          type="button"
          onClick={toggleCollapsed}
          className="w-full flex items-center justify-between gap-3 px-3.5 py-2 text-left cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <Radio className="w-3.5 h-3.5 text-emerald-500" />
            <span className="font-mono-num text-[10px] font-bold tracking-wider uppercase">
              CDG SOL / TOUR · PROCÉDURAL
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className={`font-mono-num text-[10px] ${muted}`}>
              {clearances.length}
            </span>
            {isCollapsed ? (
              <ChevronUp className="w-3.5 h-3.5 opacity-70" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 opacity-70" />
            )}
          </div>
        </button>

        {!isCollapsed && (
          <div
            className={`px-3 pb-2.5 pt-0.5 space-y-1 border-t ${
              isNight ? 'border-slate-800/70' : 'border-slate-900/5'
            }`}
          >
            {visibleLines.length === 0 ? (
              <div className={`px-1 py-1.5 font-mono-num text-[10px] ${muted}`}>
                En attente de transitions roulage / piste…
              </div>
            ) : (
              visibleLines.map((msg) => (
                <button
                  key={msg.id}
                  type="button"
                  onClick={() => handleRowClick(msg.hex)}
                  className={`w-full flex items-baseline gap-2 rounded-lg px-1.5 py-1 text-left font-mono-num text-[10.5px] leading-snug transition-colors cursor-pointer ${
                    isNight ? 'hover:bg-slate-800/70' : 'hover:bg-slate-900/5'
                  }`}
                >
                  <span className={`shrink-0 text-[9.5px] ${muted}`}>{msg.timestamp}</span>
                  <span
                    className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-bold ${
                      msg.station === 'TWR'
                        ? isNight
                          ? 'bg-sky-500/20 text-sky-300'
                          : 'bg-sky-500/12 text-sky-700'
                        : isNight
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-amber-500/15 text-amber-700'
                    }`}
                  >
                    {msg.station}
                  </span>
                  <span className="truncate">{msg.text}</span>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
