import { useEffect } from 'react';
import { Award, CheckCircle2, Lock, Sparkles, X } from 'lucide-react';
import { SPOTTER_CATALOG } from '../lib/airlineData';
import { useAppStore } from '../store/useAppStore';
import type { SpotterEntry } from '../types/traffic';
import { glassPanelClass, subtleTextClass } from './HudGlass';

const RARITY_STYLES: Record<SpotterEntry['rarity'], string> = {
  COMMON: 'bg-slate-500/15 text-slate-500 border-slate-500/25',
  UNCOMMON: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30',
  RARE: 'bg-sky-500/15 text-sky-500 border-sky-500/30',
  LEGENDARY: 'bg-amber-500/20 text-amber-500 border-amber-500/35',
};

export function SpotterModal() {
  const isOpen = useAppStore((s) => s.isCollectionOpen);
  const setOpen = useAppStore((s) => s.setCollectionOpen);
  const unlockedIds = useAppStore((s) => s.unlockedSpotterIds);
  const recentToast = useAppStore((s) => s.recentToast);
  const dismissToast = useAppStore((s) => s.dismissToast);
  const isNight = useAppStore((s) => s.solar.isNightUi);

  useEffect(() => {
    if (!recentToast) return;
    const t = window.setTimeout(() => dismissToast(), 4200);
    return () => window.clearTimeout(t);
  }, [recentToast, dismissToast]);

  const glass = glassPanelClass(isNight);
  const muted = subtleTextClass(isNight);
  const unlockedSet = new Set(unlockedIds);
  const pct = Math.round((unlockedIds.length / SPOTTER_CATALOG.length) * 100);

  return (
    <>
      {/* Subtle Spotter Unlock Toast */}
      {recentToast && (
        <div className="pointer-events-auto fixed top-16 left-1/2 -translate-x-1/2 z-40">
          <div
            className={`flex items-center gap-3 rounded-2xl border px-4 py-2.5 shadow-lg transition-all ${glass}`}
          >
            <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
            <div className="text-xs">
              <span className="font-semibold">Spotter débloqué : {recentToast.label}</span>
              <span className={`ml-2 font-mono-num text-[10px] ${muted}`}>
                {recentToast.rarity}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Collection Modal */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-xs p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className={`w-full max-w-2xl rounded-3xl border p-5 sm:p-6 max-h-[84vh] flex flex-col ${glass}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500">
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold tracking-tight">
                    Carnet Spotter · LFPG
                  </h2>
                  <p className={`text-xs ${muted}`}>
                    Livrées et appareils rares observés sur la plateforme ({unlockedIds.length}/
                    {SPOTTER_CATALOG.length} · {pct}%)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-xl p-1.5 opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Completion bar */}
            <div
              className={`h-1.5 w-full rounded-full overflow-hidden mb-4 ${
                isNight ? 'bg-slate-800' : 'bg-slate-200'
              }`}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-amber-500 transition-all duration-500"
                style={{ width: `${pct}%` }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 overflow-y-auto pr-1">
              {SPOTTER_CATALOG.map((item) => {
                const unlocked = unlockedSet.has(item.id);
                return (
                  <div
                    key={item.id}
                    className={`flex items-center justify-between gap-3 rounded-2xl border p-3 transition-all ${
                      unlocked
                        ? isNight
                          ? 'bg-slate-900/70 border-slate-700/60'
                          : 'bg-white/90 border-slate-200'
                        : isNight
                          ? 'bg-slate-900/30 border-slate-800/60 opacity-50'
                          : 'bg-slate-100/70 border-slate-200/70 opacity-55'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-8 h-8 rounded-xl shrink-0 border border-white/20 relative overflow-hidden flex items-center justify-center"
                        style={{ backgroundColor: unlocked ? item.color : '#64748b' }}
                      >
                        {unlocked ? (
                          <>
                            <span
                              className="absolute inset-x-0 bottom-0 h-1.5"
                              style={{ backgroundColor: item.accent }}
                            />
                            <CheckCircle2 className="w-3.5 h-3.5 text-white" />
                          </>
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-white/80" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{item.label}</div>
                        <div className={`text-[10.5px] truncate ${muted}`}>{item.sublabel}</div>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono-num text-[9px] font-bold ${
                        RARITY_STYLES[item.rarity]
                      }`}
                    >
                      {item.rarity}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
