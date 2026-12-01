import { useCallback, useEffect, useState } from 'react';
import { CameraPresetsDock } from './components/CameraPresetsDock';
import { FlightInspector } from './components/FlightInspector';
import { RadarDrawer } from './components/RadarDrawer';
import { SpotterModal } from './components/SpotterModal';
import { TopBar } from './components/TopBar';
import { TvOverlay } from './components/TvOverlay';
import { buildTaxiwayGraph } from './lib/pathfinding';
import { DioramaCanvas3D } from './scene3d/DioramaCanvas3D';
import { useAppStore } from './store/useAppStore';
import type { AirportData } from './types/airport';
import type { TrackedAircraft } from './types/traffic';

function readTvRoute(): boolean {
  return window.location.pathname.replace(/\/+$/, '') === '/tv';
}

export function App() {
  const airport = useAppStore((s) => s.airport);
  const setAirport = useAppStore((s) => s.setAirport);
  const isNight = useAppStore((s) => s.solar.isNightUi);

  const [isTvMode, setIsTvMode] = useState<boolean>(readTvRoute);
  const [tvFocus, setTvFocus] = useState<TrackedAircraft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const onPopState = () => setIsTvMode(readTvRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const st = useAppStore.getState();
        st.setRadarListOpen(!st.isRadarListOpen);
      } else if (e.key === 'Escape') {
        const st = useAppStore.getState();
        if (st.isRadarListOpen) st.setRadarListOpen(false);
        else if (st.isCollectionOpen) st.setCollectionOpen(false);
        else if (st.isAtisOpen) st.setAtisOpen(false);
        else if (st.selectedHex || st.concordeSelected) st.selectAircraft(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch('/data/lfpg.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<AirportData>;
      })
      .then((data) => {
        if (cancelled) return;
        const graph = buildTaxiwayGraph(data);
        setAirport(data, graph);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [setAirport]);

  const navigateTv = useCallback((tv: boolean) => {
    const target = tv ? '/tv' : '/';
    if (window.location.pathname !== target) {
      window.history.pushState({}, '', target);
    }
    setIsTvMode(tv);
  }, []);

  if (loadError) {
    return (
      <div className="w-screen h-screen flex items-center justify-center bg-slate-950 text-slate-100 p-6">
        <div className="max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-5 text-center space-y-2">
          <h1 className="text-sm font-bold">Erreur chargement LFPG</h1>
          <p className="text-xs text-slate-400 font-mono-num">{loadError}</p>
        </div>
      </div>
    );
  }

  if (!airport) {
    return (
      <div
        className={`w-screen h-screen flex items-center justify-center transition-colors ${
          isNight ? 'bg-[#090f19] text-slate-200' : 'bg-[#d9e0d3] text-slate-800'
        }`}
      >
        <div className="flex items-center gap-3 rounded-2xl border border-current/10 px-5 py-3 backdrop-blur-md">
          <span className="h-2 w-2 rounded-full bg-sky-500 animate-ping" />
          <span className="font-mono-num text-xs font-semibold tracking-wider">
            CHARGEMENT PLATEFORME 3D LFPG…
          </span>
        </div>
      </div>
    );
  }

  return (
    <main className="relative w-screen h-screen overflow-hidden">
      <DioramaCanvas3D isTvMode={isTvMode} onTvFocusChange={setTvFocus} />

      {isTvMode ? (
        <TvOverlay focusedAircraft={tvFocus} onExitTv={() => navigateTv(false)} />
      ) : (
        <>
          <TopBar onEnterTv={() => navigateTv(true)} />
          <CameraPresetsDock />
          <FlightInspector />
          <RadarDrawer />
          <SpotterModal />
        </>
      )}
    </main>
  );
}

export default App;
