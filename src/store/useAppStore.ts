import { create } from 'zustand';
import type { AirportData } from '../types/airport';
import type {
  ClearanceMessage,
  ParsedWeather,
  RunwayConfigMode,
  SpotterEntry,
  ThemeOverride,
  TrackedAircraft,
} from '../types/traffic';
import { SPOTTER_CATALOG } from '../lib/airlineData';
import { parseMetarAndAtis } from '../lib/atis';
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
    // Ignore storage errors in private browsing
  }
}

export interface CameraTargetRequest {
  x: number;
  y: number;
  zoom?: number;
  nonce: number;
}

interface AppState {
  airport: AirportData | null;
  graph: TaxiwayGraph | null;
  trafficMode: 'live' | 'demo';
  liveFallbackReason: string | null;
  liveFeedSource: string;
  themeOverride: ThemeOverride;
  solar: SolarState;
  runwayConfig: RunwayConfigMode;
  weather: ParsedWeather;

  // Snapshot synced ~4Hz for HUD & inspector (canvas reads mutable ref at 60 FPS)
  aircraftList: TrackedAircraft[];
  airCount: number;
  groundCount: number;

  selectedHex: string | null;
  lockedHex: string | null;
  concordeSelected: boolean;

  clearances: ClearanceMessage[];
  isAtcCollapsed: boolean;
  isAtisOpen: boolean;
  isCollectionOpen: boolean;
  cameraRotationLocked: boolean;
  cameraRequest: CameraTargetRequest | null;

  unlockedSpotterIds: string[];
  recentToast: SpotterEntry | null;

  setAirport: (airport: AirportData, graph: TaxiwayGraph) => void;
  setTrafficMode: (mode: 'live' | 'demo', fallbackReason?: string | null) => void;
  setLiveFeedSource: (source: string) => void;
  cycleThemeOverride: () => void;
  refreshSolar: () => void;
  setWeatherAndConfig: (weather: ParsedWeather, config: RunwayConfigMode) => void;
  syncTrafficSnapshot: (list: TrackedAircraft[]) => void;

  selectAircraft: (hex: string | null) => void;
  toggleLockAircraft: (hex: string) => void;
  selectConcorde: (open: boolean) => void;
  addClearances: (msgs: ClearanceMessage[]) => void;
  toggleAtcCollapsed: () => void;
  setAtisOpen: (open: boolean) => void;
  setCollectionOpen: (open: boolean) => void;
  toggleRotationLock: () => void;
  requestCameraFocus: (x: number, y: number, zoom?: number) => void;
  recenterAirport: () => void;
  dismissToast: () => void;
}

const INITIAL_CONFIG: RunwayConfigMode = 'WEST';
const INITIAL_WEATHER = parseMetarAndAtis(null, INITIAL_CONFIG);

export const useAppStore = create<AppState>((set, get) => ({
  airport: null,
  graph: null,
  trafficMode: 'live',
  liveFallbackReason: null,
  liveFeedSource: 'adsb.fi',
  themeOverride: 'auto',
  solar: computeSolarState(new Date(), 'auto'),
  runwayConfig: INITIAL_CONFIG,
  weather: INITIAL_WEATHER,

  aircraftList: [],
  airCount: 0,
  groundCount: 0,

  selectedHex: null,
  lockedHex: null,
  concordeSelected: false,

  clearances: [],
  isAtcCollapsed: false,
  isAtisOpen: false,
  isCollectionOpen: false,
  cameraRotationLocked: true,
  cameraRequest: null,

  unlockedSpotterIds: loadUnlockedIds(),
  recentToast: null,

  setAirport: (airport, graph) => set({ airport, graph }),

  setTrafficMode: (mode, fallbackReason = null) =>
    set({ trafficMode: mode, liveFallbackReason: fallbackReason }),

  setLiveFeedSource: (liveFeedSource) => set({ liveFeedSource }),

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

  toggleLockAircraft: (hex) =>
    set((s) => ({
      selectedHex: hex,
      lockedHex: s.lockedHex === hex ? null : hex,
    })),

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

  addClearances: (msgs) => {
    if (msgs.length === 0) return;
    set((s) => ({
      clearances: [...msgs, ...s.clearances].slice(0, 28),
    }));
  },

  toggleAtcCollapsed: () => set((s) => ({ isAtcCollapsed: !s.isAtcCollapsed })),
  setAtisOpen: (open) => set({ isAtisOpen: open, isCollectionOpen: false }),
  setCollectionOpen: (open) => set({ isCollectionOpen: open, isAtisOpen: false }),
  toggleRotationLock: () =>
    set((s) => ({ cameraRotationLocked: !s.cameraRotationLocked })),

  requestCameraFocus: (x, y, zoom) =>
    set({
      lockedHex: null,
      cameraRequest: { x, y, zoom, nonce: Date.now() + Math.random() },
    }),

  recenterAirport: () =>
    set({
      lockedHex: null,
      cameraRequest: { x: 650, y: -40, nonce: Date.now() + Math.random() },
    }),

  dismissToast: () => set({ recentToast: null }),
}));
