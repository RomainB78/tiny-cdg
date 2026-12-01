import { create } from 'zustand';
import type { AirportData } from '../types/airport';
import type {
  ParsedWeather,
  RunwayConfigMode,
  SpotterEntry,
  ThemeOverride,
  TrackedAircraft,
} from '../types/traffic';
import { SPOTTER_CATALOG } from '../lib/airlineData';
import { createInitialWeatherState } from '../lib/atis';
import { computeSolarState, type SolarState } from '../lib/astro';
import type { TaxiwayGraph } from '../lib/pathfinding';

const SPOTTER_STORAGE_KEY = 'tiny-cdg-spotter-v1';

function loadUnlockedIds(): string[] {
  try {
    const raw = localStorage.getItem(SPOTTER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveUnlockedIds(ids: string[]) {
  try {
    localStorage.setItem(SPOTTER_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage errors
  }
}

export interface CameraTargetRequest {
  x: number;
  y: number;
  distance?: number;
  pitchDeg?: number;
  azimuthDeg?: number;
  nonce: number;
}

export type CameraViewMode = '3d' | '2d';
export type CameraFollowMode = 'orbit' | 'chase';

interface AppState {
  airport: AirportData | null;
  graph: TaxiwayGraph | null;
  trafficMode: 'live' | 'demo';
  liveFeedError: string | null;
  liveFeedSource: string;
  themeOverride: ThemeOverride;
  solar: SolarState;
  runwayConfig: RunwayConfigMode;
  weather: ParsedWeather;

  aircraftList: TrackedAircraft[];
  airCount: number;
  groundCount: number;

  selectedHex: string | null;
  lockedHex: string | null;
  followMode: CameraFollowMode;
  concordeSelected: boolean;

  cameraViewMode: CameraViewMode;
  showTrails: boolean;
  isAtisOpen: boolean;
  isCollectionOpen: boolean;
  isRadarListOpen: boolean;
  cameraRequest: CameraTargetRequest | null;

  unlockedSpotterIds: string[];
  recentToast: SpotterEntry | null;

  setAirport: (airport: AirportData, graph: TaxiwayGraph) => void;
  setTrafficMode: (mode: 'live' | 'demo') => void;
  setLiveFeedStatus: (source: string, error?: string | null) => void;
  cycleThemeOverride: () => void;
  refreshSolar: () => void;
  setWeatherAndConfig: (weather: ParsedWeather, config: RunwayConfigMode) => void;
  setWeatherError: (err: string) => void;
  syncTrafficSnapshot: (list: TrackedAircraft[]) => void;

  selectAircraft: (hex: string | null) => void;
  toggleLockAircraft: (hex: string, mode?: CameraFollowMode) => void;
  setFollowMode: (mode: CameraFollowMode) => void;
  selectConcorde: (open: boolean) => void;
  setAtisOpen: (open: boolean) => void;
  setCollectionOpen: (open: boolean) => void;
  setRadarListOpen: (open: boolean) => void;
  toggleCameraViewMode: () => void;
  toggleShowTrails: () => void;
  requestCameraFocus: (
    x: number,
    y: number,
    opts?: { distance?: number; pitchDeg?: number; azimuthDeg?: number },
  ) => void;
  recenterAirport: () => void;
  dismissToast: () => void;
}

const INITIAL_CONFIG: RunwayConfigMode = 'WEST';
const INITIAL_WEATHER = createInitialWeatherState();

export const useAppStore = create<AppState>((set, get) => ({
  airport: null,
  graph: null,
  trafficMode: 'live',
  liveFeedError: null,
  liveFeedSource: '',
  themeOverride: 'auto',
  solar: computeSolarState(new Date(), 'auto'),
  runwayConfig: INITIAL_CONFIG,
  weather: INITIAL_WEATHER,

  aircraftList: [],
  airCount: 0,
  groundCount: 0,

  selectedHex: null,
  lockedHex: null,
  followMode: 'orbit',
  concordeSelected: false,

  cameraViewMode: '3d',
  showTrails: true,
  isAtisOpen: false,
  isCollectionOpen: false,
  isRadarListOpen: false,
  cameraRequest: null,

  unlockedSpotterIds: loadUnlockedIds(),
  recentToast: null,

  setAirport: (airport, graph) => set({ airport, graph }),

  setTrafficMode: (mode) => set({ trafficMode: mode, liveFeedError: null }),

  setLiveFeedStatus: (liveFeedSource, liveFeedError = null) =>
    set({ liveFeedSource, liveFeedError }),

  cycleThemeOverride: () => {
    const order: ThemeOverride[] = ['auto', 'day', 'night'];
    const cur = get().themeOverride;
    const next = order[(order.indexOf(cur) + 1) % order.length];
    set({
      themeOverride: next,
      solar: computeSolarState(new Date(), next),
    });
  },

  refreshSolar: () => {
    const { themeOverride } = get();
    set({ solar: computeSolarState(new Date(), themeOverride) });
  },

  setWeatherAndConfig: (weather, runwayConfig) => set({ weather, runwayConfig }),

  setWeatherError: (err) =>
    set((s) => ({
      weather: s.weather.loaded ? { ...s.weather, error: err } : createInitialWeatherState(err),
    })),

  syncTrafficSnapshot: (list) => {
    let air = 0;
    let gnd = 0;
    const currentUnlocked = new Set(get().unlockedSpotterIds);
    let newlyUnlocked: SpotterEntry | null = null;

    for (const ac of list) {
      if (ac.onGround) gnd += 1;
      else air += 1;

      const liveryKey = `livery:${ac.livery}`;
      const typeKey = `type:${ac.category}`;
      for (const key of [liveryKey, typeKey]) {
        if (!currentUnlocked.has(key)) {
          const entry = SPOTTER_CATALOG.find((e) => e.id === key);
          if (entry) {
            currentUnlocked.add(key);
            if (!newlyUnlocked) newlyUnlocked = entry;
          }
        }
      }
    }

    const updatedIds = Array.from(currentUnlocked);
    if (updatedIds.length !== get().unlockedSpotterIds.length) {
      saveUnlockedIds(updatedIds);
    }

    set((s) => ({
      aircraftList: list,
      airCount: air,
      groundCount: gnd,
      unlockedSpotterIds: updatedIds,
      recentToast: newlyUnlocked ?? s.recentToast,
    }));
  },

  selectAircraft: (hex) =>
    set({
      selectedHex: hex,
      concordeSelected: false,
      lockedHex: hex === null ? null : get().lockedHex === hex ? hex : null,
    }),

  toggleLockAircraft: (hex, mode) =>
    set((s) => {
      if (mode && s.lockedHex === hex && s.followMode !== mode) {
        return { selectedHex: hex, followMode: mode };
      }
      return {
        selectedHex: hex,
        lockedHex: s.lockedHex === hex ? null : hex,
        followMode: mode ?? s.followMode,
      };
    }),

  setFollowMode: (followMode) => set({ followMode }),

  selectConcorde: (open) => {
    const currentUnlocked = new Set(get().unlockedSpotterIds);
    let toast: SpotterEntry | null = null;
    if (open && !currentUnlocked.has('landmark:concorde')) {
      currentUnlocked.add('landmark:concorde');
      const ids = Array.from(currentUnlocked);
      saveUnlockedIds(ids);
      toast = SPOTTER_CATALOG.find((e) => e.id === 'landmark:concorde') ?? null;
    }
    set((s) => ({
      concordeSelected: open,
      selectedHex: open ? null : s.selectedHex,
      lockedHex: open ? null : s.lockedHex,
      unlockedSpotterIds: Array.from(currentUnlocked),
      recentToast: toast ?? s.recentToast,
    }));
  },

  setAtisOpen: (open) => set({ isAtisOpen: open, isCollectionOpen: false, isRadarListOpen: false }),
  setCollectionOpen: (open) =>
    set({ isCollectionOpen: open, isAtisOpen: false, isRadarListOpen: false }),
  setRadarListOpen: (open) =>
    set({ isRadarListOpen: open, isAtisOpen: false, isCollectionOpen: false }),

  toggleCameraViewMode: () =>
    set((s) => {
      const next: CameraViewMode = s.cameraViewMode === '3d' ? '2d' : '3d';
      return {
        cameraViewMode: next,
        cameraRequest: {
          x: 650,
          y: -40,
          pitchDeg: next === '3d' ? 46 : 89,
          azimuthDeg: 0,
          nonce: Date.now() + Math.random(),
        },
      };
    }),

  toggleShowTrails: () => set((s) => ({ showTrails: !s.showTrails })),

  requestCameraFocus: (x, y, opts) =>
    set({
      lockedHex: null,
      cameraRequest: {
        x,
        y,
        distance: opts?.distance,
        pitchDeg: opts?.pitchDeg,
        azimuthDeg: opts?.azimuthDeg,
        nonce: Date.now() + Math.random(),
      },
    }),

  recenterAirport: () =>
    set((s) => ({
      lockedHex: null,
      cameraRequest: {
        x: 650,
        y: -40,
        distance: 5800,
        pitchDeg: s.cameraViewMode === '3d' ? 46 : 89,
        azimuthDeg: 0,
        nonce: Date.now() + Math.random(),
      },
    })),

  dismissToast: () => set({ recentToast: null }),
}));
