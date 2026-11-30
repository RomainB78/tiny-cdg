import { useEffect, useRef } from 'react';
import { Application, Container, Graphics } from 'pixi.js';
import { useAppStore } from '../store/useAppStore';
import { AirportSceneLayers } from './airportLayers';
import { createAircraftNode, updateAircraftNode, type AircraftSpriteNode } from './aircraftRenderer';
import { GroundLifeManager } from './groundLifeAndLandmarks';
import { WeatherEffectsLayer } from './weatherOverlay';
import { interpolatePalette } from './palette';
import { DemoTrafficEngine } from '../lib/demoTraffic';
import { ingestLiveSnapshot, stepLiveKinematics } from '../lib/kinematics';
import { detectRunwayConfig, parseMetarAndAtis } from '../lib/atis';
import type { MetarData, RawAdsbAircraft, TrackedAircraft } from '../types/traffic';

interface MapCanvasProps {
  isTvMode: boolean;
  onTvFocusChange?: (track: TrackedAircraft | null) => void;
}

interface SmokePuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  bornMs: number;
}

interface LabelPoolItem {
  el: HTMLButtonElement;
  callsignSpan: HTMLSpanElement;
  metaSpan: HTMLSpanElement;
  dotSpan: HTMLSpanElement;
}

function getDefaultZoom(w: number, h: number): number {
  return Math.max(0.085, Math.min(0.22, Math.min(w / 7600, h / 4300)));
}

export function MapCanvas({ isTvMode, onTvFocusChange }: MapCanvasProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const labelsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    const labelsHost = labelsRef.current;
    if (!host || !labelsHost) return;

    let destroyed = false;
    let app: Application | null = null;
    const tracksRef = { current: new Map<string, TrackedAircraft>() };
    const rawSnapshotsRef = { current: [] as RawAdsbAircraft[] };
    const lastMetarRef = { current: null as MetarData | null };
    const spriteNodes = new Map<string, AircraftSpriteNode>();
    const smokePuffs: SmokePuff[] = [];
    const seenTouchdowns = new Map<string, number>();
    const labelPool: LabelPoolItem[] = [];

    let demoEngine: DemoTrafficEngine | null = null;
    let sceneLayers: AirportSceneLayers | null = null;
    let groundLife: GroundLifeManager | null = null;
    let weatherLayer: WeatherEffectsLayer | null = null;
    let lastCameraNonce = 0;

    // TV director state
    let tvTargetHex: string | null = null;
    let tvLastSwitchMs = 0;

    const getLabelItem = (idx: number): LabelPoolItem => {
      if (idx < labelPool.length) return labelPool[idx];
      const el = document.createElement('button');
      el.type = 'button';
      el.className =
        'pointer-events-auto absolute top-0 left-0 flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] leading-none font-mono-num border shadow-sm transition-colors duration-150 cursor-pointer';
      const dotSpan = document.createElement('span');
      dotSpan.className = 'inline-block w-1.5 h-1.5 rounded-full shrink-0';
      const callsignSpan = document.createElement('span');
      callsignSpan.className = 'font-semibold tracking-tight';
      const metaSpan = document.createElement('span');
      metaSpan.className = 'opacity-70 text-[9px]';

      el.append(dotSpan, callsignSpan, metaSpan);
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (el.dataset.concorde === '1') {
          useAppStore.getState().selectConcorde(true);
          return;
        }
        const hex = el.dataset.hex;
        if (hex) {
          useAppStore.getState().selectAircraft(hex);
        }
      });
      labelsHost.appendChild(el);
      const item = { el, callsignSpan, metaSpan, dotSpan };
      labelPool.push(item);
      return item;
    };

    const boot = async () => {
      const state = useAppStore.getState();
      const airport = state.airport;
      const graph = state.graph;
      if (!airport || !graph) return;

      const pixiApp = new Application();
      await pixiApp.init({
        resizeTo: host,
        antialias: true,
        autoDensity: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        backgroundColor: 0xd9e0d3,
      });

      if (destroyed) {
        pixiApp.destroy(true, { children: true });
        return;
      }
      app = pixiApp;
      host.innerHTML = '';
      host.appendChild(pixiApp.canvas);

      const world = new Container();
      world.sortableChildren = true;
      pixiApp.stage.sortableChildren = true;
      pixiApp.stage.eventMode = 'static';
      pixiApp.stage.hitArea = pixiApp.screen;

      sceneLayers = new AirportSceneLayers(airport, state.runwayConfig);
      sceneLayers.container.zIndex = 0;

      const routeOverlayG = new Graphics();
      routeOverlayG.zIndex = 16;

      groundLife = new GroundLifeManager(airport, graph, () => {
        useAppStore.getState().selectConcorde(true);
      });
      groundLife.container.zIndex = 18;

      const smokeG = new Graphics();
      smokeG.zIndex = 19;

      const aircraftContainer = new Container();
      aircraftContainer.sortableChildren = true;
      aircraftContainer.zIndex = 20;

      weatherLayer = new WeatherEffectsLayer();
      weatherLayer.worldContainer.zIndex = 200;
      weatherLayer.screenContainer.zIndex = 300;

      world.addChild(
        sceneLayers.container,
        routeOverlayG,
        groundLife.container,
        smokeG,
        aircraftContainer,
        weatherLayer.worldContainer,
      );
      pixiApp.stage.addChild(world, weatherLayer.screenContainer);

      demoEngine = new DemoTrafficEngine(airport, graph, state.runwayConfig);

      // Camera state (world coords at screen center)
      const initZoom = getDefaultZoom(pixiApp.screen.width, pixiApp.screen.height);
      const cam = {
        x: 650,
        y: -40,
        zoom: initZoom,
        rot: 0,
        vx: 0,
        vy: 0,
        targetX: 650,
        targetY: -40,
        targetZoom: initZoom,
        animating: false,
      };

      const applyWorldTransform = () => {
        const w = pixiApp.screen.width;
        const h = pixiApp.screen.height;
        world.position.set(w * 0.5, h * 0.5);
        world.scale.set(cam.zoom);
        world.rotation = cam.rot;
        world.pivot.set(cam.x, cam.y);
      };
      applyWorldTransform();

      // Pointer pan / rotate / zoom / double-click
      let dragging = false;
      let rotating = false;
      let movedPx = 0;
      let lastPointerX = 0;
      let lastPointerY = 0;

      const screenDeltaToWorld = (dx: number, dy: number): [number, number] => {
        const c = Math.cos(-cam.rot);
        const s = Math.sin(-cam.rot);
        const wx = (dx * c - dy * s) / cam.zoom;
        const wy = (dx * s + dy * c) / cam.zoom;
        return [wx, wy];
      };

      const onPointerDown = (e: PointerEvent) => {
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        movedPx = 0;
        cam.animating = false;

        if ((e.button === 2 || e.shiftKey) && !useAppStore.getState().cameraRotationLocked) {
          rotating = true;
        } else if (e.button === 0) {
          dragging = true;
          cam.vx = 0;
          cam.vy = 0;
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!dragging && !rotating) return;
        const dx = e.clientX - lastPointerX;
        const dy = e.clientY - lastPointerY;
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        movedPx += Math.hypot(dx, dy);

        if (rotating) {
          cam.rot += dx * 0.005;
        } else if (dragging) {
          const [wx, wy] = screenDeltaToWorld(dx, dy);
          cam.x -= wx;
          cam.y -= wy;
          cam.vx = -wx * 0.85;
          cam.vy = -wy * 0.85;
          if (movedPx > 6 && useAppStore.getState().lockedHex) {
            useAppStore.getState().toggleLockAircraft(useAppStore.getState().lockedHex!);
          }
        }
      };

      const onPointerUp = () => {
        dragging = false;
        rotating = false;
      };

      const onDblClick = () => {
        if (isTvMode) return;
        const w = pixiApp.screen.width;
        const h = pixiApp.screen.height;
        cam.targetX = 650;
        cam.targetY = -40;
        cam.targetZoom = getDefaultZoom(w, h);
        cam.rot = 0;
        cam.animating = true;
      };

      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        if (isTvMode) return;
        const rect = pixiApp.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left - pixiApp.screen.width * 0.5;
        const sy = e.clientY - rect.top - pixiApp.screen.height * 0.5;
        const factor = Math.exp(-e.deltaY * 0.0011);
        const nextZoom = Math.max(0.045, Math.min(3.6, cam.zoom * factor));

        // Zoom anchored around cursor position
        const [wxBefore, wyBefore] = screenDeltaToWorld(sx, sy);
        cam.zoom = nextZoom;
        const [wxAfter, wyAfter] = screenDeltaToWorld(sx, sy);
        cam.x += wxBefore - wxAfter;
        cam.y += wyBefore - wyAfter;
        cam.animating = false;
      };

      const onContextMenu = (e: MouseEvent) => e.preventDefault();

      const canvasEl = pixiApp.canvas;
      const onCanvasClick = (e: MouseEvent) => {
        if (movedPx >= 6 || isTvMode) return;
        const rect = canvasEl.getBoundingClientRect();
        const sx = e.clientX - rect.left - pixiApp.screen.width * 0.5;
        const sy = e.clientY - rect.top - pixiApp.screen.height * 0.5;
        const [dx, dy] = screenDeltaToWorld(sx, sy);
        const wx = cam.x + dx;
        const wy = cam.y + dy;

        const hitRadiusAc = Math.max(48, 22 / cam.zoom);
        let bestAcHex: string | null = null;
        let bestAcDist = hitRadiusAc;
        for (const ac of tracksRef.current.values()) {
          const d = Math.hypot(ac.x - wx, ac.y - wy);
          if (d < bestAcDist) {
            bestAcDist = d;
            bestAcHex = ac.hex;
          }
        }
        if (bestAcHex) {
          useAppStore.getState().selectAircraft(bestAcHex);
          return;
        }

        const conc = airport.landmarks.concorde;
        const hitRadiusConcorde = Math.max(95, 26 / cam.zoom);
        if (Math.hypot(conc.x - wx, conc.y - wy) <= hitRadiusConcorde) {
          useAppStore.getState().selectConcorde(true);
          return;
        }

        useAppStore.getState().selectAircraft(null);
      };

      canvasEl.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      canvasEl.addEventListener('click', onCanvasClick);
      canvasEl.addEventListener('dblclick', onDblClick);
      canvasEl.addEventListener('wheel', onWheel, { passive: false });
      canvasEl.addEventListener('contextmenu', onContextMenu);

      let trafficAbort: AbortController | null = null;
      let metarAbort: AbortController | null = null;
      let trafficInFlight = false;
      let consecutiveTrafficErrors = 0;

      // Live traffic polling (every 2.5s) — merges adsb.fi + adsb.lol + OpenSky
      const pollTraffic = async () => {
        if (destroyed || trafficInFlight) return;
        const st = useAppStore.getState();
        if (st.trafficMode !== 'live') return;
        trafficInFlight = true;
        trafficAbort = new AbortController();
        try {
          const res = await fetch('/api/traffic', { signal: trafficAbort.signal });
          if (destroyed) return;
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as {
            now?: number;
            source?: string;
            ac?: RawAdsbAircraft[];
          };
          if (destroyed) return;
          if (!Array.isArray(data.ac)) throw new Error('Invalid ADS-B payload');
          consecutiveTrafficErrors = 0;
          rawSnapshotsRef.current = data.ac;
          st.setLiveFeedStatus(data.source || 'adsb.fi', null);

          const newConfig = detectRunwayConfig(st.weather, data.ac);
          if (newConfig !== st.runwayConfig) {
            if (lastMetarRef.current) {
              const updatedWeather = parseMetarAndAtis(lastMetarRef.current, newConfig);
              st.setWeatherAndConfig(updatedWeather, newConfig);
            } else {
              st.setWeatherAndConfig(st.weather, newConfig);
            }
            sceneLayers?.rebuildConfigLights(newConfig);
            demoEngine?.setRunwayConfig(newConfig);
          }

          tracksRef.current = ingestLiveSnapshot(
            data.ac,
            tracksRef.current,
            airport,
            graph,
            newConfig,
            typeof data.now === 'number' ? data.now : Date.now() / 1000,
          );
        } catch (err) {
          if (destroyed || (err instanceof DOMException && err.name === 'AbortError')) return;
          consecutiveTrafficErrors += 1;
          if (consecutiveTrafficErrors >= 3) {
            useAppStore
              .getState()
              .setLiveFeedStatus(st.liveFeedSource, 'Flux ADS-B temporairement indisponible — nouvel essai…');
          }
        } finally {
          trafficInFlight = false;
        }
      };

      // METAR polling (immediate + retry every 10s until loaded, then every 60s)
      const pollMetar = async () => {
        if (destroyed) return;
        metarAbort?.abort();
        metarAbort = new AbortController();
        try {
          const res = await fetch('/api/metar', { signal: metarAbort.signal });
          if (destroyed) return;
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as MetarData;
          if (destroyed) return;
          if (!data.rawOb) throw new Error('METAR brut absent');
          lastMetarRef.current = data;
          const st = useAppStore.getState();
          const tmpWeather = parseMetarAndAtis(data, st.runwayConfig);
          const cfg = detectRunwayConfig(tmpWeather, rawSnapshotsRef.current);
          const finalWeather = parseMetarAndAtis(data, cfg);
          st.setWeatherAndConfig(finalWeather, cfg);
          sceneLayers?.rebuildConfigLights(cfg);
          demoEngine?.setRunwayConfig(cfg);
        } catch (err) {
          if (destroyed || (err instanceof DOMException && err.name === 'AbortError')) return;
          useAppStore
            .getState()
            .setWeatherError(err instanceof Error ? err.message : 'Erreur METAR');
        }
      };

      void pollMetar();
      void pollTraffic();
      const trafficTimer = window.setInterval(pollTraffic, 2500);
      let lastMetarCheckMs = performance.now();
      const metarTimer = window.setInterval(() => {
        const now = performance.now();
        const loaded = useAppStore.getState().weather.loaded;
        const interval = loaded ? 60_000 : 10_000;
        if (now - lastMetarCheckMs >= interval) {
          lastMetarCheckMs = now;
          void pollMetar();
        }
      }, 5000);
      const solarTimer = window.setInterval(() => {
        useAppStore.getState().refreshSolar();
      }, 10000);

      let lastSyncMs = 0;
      let prevMode = useAppStore.getState().trafficMode;
      let displayedNightMix = useAppStore.getState().solar.nightMix;

      pixiApp.ticker.add((ticker) => {
        if (destroyed || !sceneLayers || !groundLife || !weatherLayer || !demoEngine) return;
        const dtSec = Math.min(0.05, ticker.deltaMS / 1000);
        const nowMs = performance.now();
        const st = useAppStore.getState();

        // Smooth visual transition for day/night toggle
        displayedNightMix +=
          (st.solar.nightMix - displayedNightMix) * (1 - Math.exp(-dtSec * 4.5));

        const pal = interpolatePalette(displayedNightMix);
        pixiApp.renderer.background.color = pal.bg;
        sceneLayers.rebuildConfigLights(st.runwayConfig);
        sceneLayers.updateLighting(displayedNightMix, st.solar.azimuthDeg, nowMs);

        // Mode switch handling
        if (st.trafficMode !== prevMode) {
          prevMode = st.trafficMode;
          if (st.trafficMode === 'demo') {
            demoEngine.setRunwayConfig(st.runwayConfig);
          } else {
            tracksRef.current.clear();
            void pollTraffic();
          }
        }

        // Advance simulation at 60 FPS
        if (st.trafficMode === 'demo') {
          demoEngine.setRunwayConfig(st.runwayConfig);
          tracksRef.current = demoEngine.step(dtSec);
        } else {
          stepLiveKinematics(tracksRef.current, dtSec, graph);
        }

        // Handle explicit camera requests (Recenter, ATC click, Concorde focus)
        if (st.cameraRequest && st.cameraRequest.nonce !== lastCameraNonce) {
          lastCameraNonce = st.cameraRequest.nonce;
          cam.targetX = st.cameraRequest.x;
          cam.targetY = st.cameraRequest.y;
          cam.targetZoom =
            st.cameraRequest.zoom ??
            getDefaultZoom(pixiApp.screen.width, pixiApp.screen.height);
          cam.rot = 0;
          cam.animating = true;
        }

        // TV Auto-Director camera orchestration
        if (isTvMode && tracksRef.current.size > 0) {
          if (
            !tvTargetHex ||
            !tracksRef.current.has(tvTargetHex) ||
            nowMs - tvLastSwitchMs > 13000
          ) {
            let best: TrackedAircraft | null = null;
            let bestScore = -1;
            for (const ac of tracksRef.current.values()) {
              let score = 1;
              if (ac.phase === 'FINAL') score = 95;
              else if (ac.phase === 'TAKEOFF') score = 88;
              else if (ac.phase === 'LANDING') score = 82;
              else if (ac.phase === 'LINEUP') score = 70;
              else if (ac.phase === 'TAXI_OUT' || ac.phase === 'TAXI_IN') score = 55;
              else if (ac.phase === 'PUSHBACK') score = 45;
              if (ac.category === 'A380') score += 25;
              else if (ac.category === 'WIDE_LONG') score += 10;
              if (ac.hex === tvTargetHex) score -= 35; // encourage variety on switch
              if (score > bestScore) {
                bestScore = score;
                best = ac;
              }
            }
            if (best) {
              tvTargetHex = best.hex;
              tvLastSwitchMs = nowMs;
              onTvFocusChange?.(best);
            }
          }
          const focusAc = tvTargetHex ? tracksRef.current.get(tvTargetHex) : null;
          if (focusAc) {
            onTvFocusChange?.(focusAc);
            const desiredZ = focusAc.onGround ? 0.56 : 0.34;
            cam.x += (focusAc.x - cam.x) * (1 - Math.exp(-dtSec * 2.2));
            cam.y += (focusAc.y - cam.y) * (1 - Math.exp(-dtSec * 2.2));
            cam.zoom += (desiredZ - cam.zoom) * (1 - Math.exp(-dtSec * 1.4));
          }
        } else if (st.lockedHex) {
          const lockedAc = tracksRef.current.get(st.lockedHex);
          if (lockedAc) {
            cam.x += (lockedAc.x - cam.x) * (1 - Math.exp(-dtSec * 5.0));
            cam.y += (lockedAc.y - cam.y) * (1 - Math.exp(-dtSec * 5.0));
          }
        } else if (cam.animating) {
          const alpha = 1 - Math.exp(-dtSec * 5.5);
          cam.x += (cam.targetX - cam.x) * alpha;
          cam.y += (cam.targetY - cam.y) * alpha;
          cam.zoom += (cam.targetZoom - cam.zoom) * alpha;
          if (
            Math.hypot(cam.targetX - cam.x, cam.targetY - cam.y) < 1 &&
            Math.abs(cam.targetZoom - cam.zoom) < 0.001
          ) {
            cam.animating = false;
          }
        } else if (!dragging) {
          // Inertial coasting after pan release
          if (Math.hypot(cam.vx, cam.vy) > 0.05) {
            cam.x += cam.vx;
            cam.y += cam.vy;
            const damp = Math.exp(-dtSec * 7.5);
            cam.vx *= damp;
            cam.vy *= damp;
          } else {
            cam.vx = 0;
            cam.vy = 0;
          }
        }

        // Clamp camera bounds gently around Paris / LFPG basin (covers 25 NM approaches)
        cam.x = Math.max(-24000, Math.min(24000, cam.x));
        cam.y = Math.max(-18000, Math.min(18000, cam.y));
        applyWorldTransform();

        // Sync aircraft sprites + touchdown smoke puffs
        const activeHexes = new Set<string>();
        for (const ac of tracksRef.current.values()) {
          activeHexes.add(ac.hex);
          let node = spriteNodes.get(ac.hex);
          if (!node) {
            node = createAircraftNode(ac, (hex) => {
              useAppStore.getState().selectAircraft(hex);
            });
            spriteNodes.set(ac.hex, node);
            aircraftContainer.addChild(node.root);
          }
          updateAircraftNode(
            node,
            ac,
            cam.zoom,
            displayedNightMix,
            st.solar.azimuthDeg,
            st.selectedHex === ac.hex || (isTvMode && tvTargetHex === ac.hex),
            nowMs,
          );

          // Spawn tire smoke puffs on touchdown
          if (ac.touchdownAtMs > 0 && seenTouchdowns.get(ac.hex) !== ac.touchdownAtMs) {
            seenTouchdowns.set(ac.hex, ac.touchdownAtMs);
            if (nowMs - ac.touchdownAtMs < 600) {
              for (let p = 0; p < 7; p++) {
                smokePuffs.push({
                  x: ac.x + (Math.random() - 0.5) * 14,
                  y: ac.y + (Math.random() - 0.5) * 14,
                  vx: (Math.random() - 0.5) * 26,
                  vy: (Math.random() - 0.5) * 26,
                  bornMs: nowMs + p * 35,
                });
              }
            }
          }
        }

        // Remove stale sprites
        for (const [hex, node] of spriteNodes.entries()) {
          if (!activeHexes.has(hex)) {
            aircraftContainer.removeChild(node.root);
            node.root.destroy({ children: true });
            spriteNodes.delete(hex);
          }
        }

        // Render tire smoke puffs
        smokeG.clear();
        for (let i = smokePuffs.length - 1; i >= 0; i--) {
          const sp = smokePuffs[i];
          const age = (nowMs - sp.bornMs) / 1400;
          if (age > 1) {
            smokePuffs.splice(i, 1);
            continue;
          }
          if (age < 0) continue;
          sp.x += sp.vx * dtSec;
          sp.y += sp.vy * dtSec;
          const r = 6 + age * 26;
          smokeG.circle(sp.x, sp.y, r).fill({
            color: displayedNightMix > 0.5 ? 0xcbd5e1 : 0xf8fafc,
            alpha: (1 - age) * 0.45,
          });
        }

        // Predicted taxiway path overlay for selected aircraft
        routeOverlayG.clear();
        const highlightAc = st.selectedHex
          ? tracksRef.current.get(st.selectedHex)
          : isTvMode && tvTargetHex
            ? tracksRef.current.get(tvTargetHex)
            : null;

        if (highlightAc && highlightAc.predictedPath.length >= 2) {
          const pts = highlightAc.predictedPath;
          // Draw dashed route from aircraft to target
          const routePts: [number, number][] = [[highlightAc.x, highlightAc.y], ...pts];
          let accum = 0;
          const dashLen = 18;
          const gapLen = 12;
          for (let i = 0; i < routePts.length - 1; i++) {
            const [x0, y0] = routePts[i];
            const [x1, y1] = routePts[i + 1];
            const seg = Math.hypot(x1 - x0, y1 - y0);
            if (seg < 1) continue;
            const ux = (x1 - x0) / seg;
            const uy = (y1 - y0) / seg;
            let d = 0;
            while (d < seg) {
              const cyclePos = accum % (dashLen + gapLen);
              const draw = cyclePos < dashLen;
              const rem = draw ? dashLen - cyclePos : dashLen + gapLen - cyclePos;
              const step = Math.min(rem, seg - d);
              if (draw) {
                routeOverlayG
                  .moveTo(x0 + ux * d, y0 + uy * d)
                  .lineTo(x0 + ux * (d + step), y0 + uy * (d + step))
                  .stroke({ color: 0x38bdf8, width: 4.5, cap: 'round', alpha: 0.9 });
              }
              d += step;
              accum += step;
            }
          }
          const last = pts[pts.length - 1];
          routeOverlayG
            .circle(last[0], last[1], 11)
            .fill({ color: 0x38bdf8, alpha: 0.28 })
            .circle(last[0], last[1], 5)
            .fill({ color: 0x38bdf8, alpha: 0.95 });
        }

        // Ground life (Follow-me, De-icing, Concorde, Spotters) & weather overlay
        groundLife.update(
          dtSec,
          st.weather.loaded && st.weather.tempC != null ? st.weather.tempC : 10,
          cam.zoom,
          st.concordeSelected,
          tracksRef.current,
          nowMs,
        );
        weatherLayer.update(
          dtSec,
          st.weather,
          displayedNightMix,
          pixiApp.screen.width,
          pixiApp.screen.height,
        );

        // Adaptive smart callsign labels with collision avoidance
        const w = pixiApp.screen.width;
        const h = pixiApp.screen.height;
        const cosR = Math.cos(cam.rot);
        const sinR = Math.sin(cam.rot);
        const isNight = displayedNightMix >= 0.48;

        const candidates = Array.from(tracksRef.current.values())
          .filter((ac) => {
            if (isTvMode) return ac.hex === tvTargetHex || !ac.onGround;
            if (st.selectedHex === ac.hex) return true;
            if (cam.zoom < 0.075 && ac.phase === 'PARKED') return false;
            return true;
          })
          .sort((a, b) => {
            const score = (x: TrackedAircraft) => {
              if (x.hex === st.selectedHex) return 1000;
              if (x.phase === 'FINAL' || x.phase === 'TAKEOFF' || x.phase === 'LANDING') return 500;
              if (x.category === 'A380') return 350;
              if (!x.onGround) return 220;
              if (x.phase !== 'PARKED') return 140;
              return 20;
            };
            return score(b) - score(a);
          });

        const occupied: Array<{ l: number; r: number; t: number; b: number }> = [];
        let usedLabels = 0;

        for (const ac of candidates) {
          const dx = (ac.x - cam.x) * cam.zoom;
          const dy = (ac.y - cam.y) * cam.zoom;
          const sx = w * 0.5 + (dx * cosR - dy * sinR);
          const sy = h * 0.5 + (dx * sinR + dy * cosR) - 30;

          const topSafe = isTvMode ? 52 : 68;
          const bottomSafe = isTvMode ? h - 70 : h - 42;
          if (sx < 46 || sx > w - 46 || sy < topSafe || sy > bottomSafe) continue;

          const hasType = ac.icaoType !== '' && ac.icaoType !== '—';
          const showMeta = hasType && (cam.zoom >= 0.25 || ac.hex === st.selectedHex);
          const pillW = showMeta ? 98 : 66;
          const pillH = 19;
          const l = sx - pillW * 0.5;
          const r = sx + pillW * 0.5;
          const t = sy - pillH * 0.5;
          const b = sy + pillH * 0.5;

          const collides =
            ac.hex !== st.selectedHex &&
            occupied.some((o) => !(r < o.l || l > o.r || b < o.t || t > o.b));
          if (collides) continue;
          occupied.push({ l: l - 3, r: r + 3, t: t - 3, b: b + 3 });

          const item = getLabelItem(usedLabels);
          usedLabels += 1;
          item.el.dataset.concorde = '0';
          item.el.dataset.hex = ac.hex;
          item.el.style.display = 'flex';
          item.el.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -50%)`;

          const isSel = ac.hex === st.selectedHex;
          if (isSel) {
            item.el.style.backgroundColor = '#0284c7';
            item.el.style.color = '#ffffff';
            item.el.style.borderColor = '#38bdf8';
          } else if (isNight) {
            item.el.style.backgroundColor = 'rgba(15, 23, 42, 0.82)';
            item.el.style.color = '#f1f5f9';
            item.el.style.borderColor = 'rgba(148, 163, 184, 0.28)';
          } else {
            item.el.style.backgroundColor = 'rgba(255, 255, 255, 0.88)';
            item.el.style.color = '#0f172a';
            item.el.style.borderColor = 'rgba(15, 23, 42, 0.14)';
          }

          item.dotSpan.style.backgroundColor = !ac.onGround
            ? '#0ea5e9'
            : ac.phase === 'TAKEOFF' || ac.phase === 'LINEUP'
              ? '#f59e0b'
              : ac.phase === 'PARKED'
                ? '#94a3b8'
                : '#22c55e';
          item.callsignSpan.textContent = ac.callsign;
          item.metaSpan.textContent = showMeta ? ac.icaoType : '';
          item.metaSpan.style.display = showMeta ? 'inline' : 'none';
        }

        // Subtle interactive landmark pill for Concorde F-BVFF
        if (!isTvMode && cam.zoom >= 0.11) {
          const conc = airport.landmarks.concorde;
          const dx = (conc.x - cam.x) * cam.zoom;
          const dy = (conc.y - cam.y) * cam.zoom;
          const sx = w * 0.5 + (dx * cosR - dy * sinR);
          const sy = h * 0.5 + (dx * sinR + dy * cosR) - 18;
          if (sx >= 56 && sx <= w - 56 && sy >= 68 && sy <= h - 42) {
            const l = sx - 42;
            const r = sx + 42;
            const t = sy - 10;
            const b = sy + 10;
            const collides = occupied.some((o) => !(r < o.l || l > o.r || b < o.t || t > o.b));
            if (!collides || st.concordeSelected) {
              const item = getLabelItem(usedLabels);
              usedLabels += 1;
              item.el.dataset.concorde = '1';
              item.el.dataset.hex = '';
              item.el.style.display = 'flex';
              item.el.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(sy)}px, 0) translate(-50%, -50%)`;
              if (st.concordeSelected) {
                item.el.style.backgroundColor = '#d97706';
                item.el.style.color = '#ffffff';
                item.el.style.borderColor = '#fbbf24';
              } else if (isNight) {
                item.el.style.backgroundColor = 'rgba(30, 41, 59, 0.82)';
                item.el.style.color = '#fde68a';
                item.el.style.borderColor = 'rgba(245, 158, 11, 0.35)';
              } else {
                item.el.style.backgroundColor = 'rgba(255, 251, 235, 0.9)';
                item.el.style.color = '#92400e';
                item.el.style.borderColor = 'rgba(217, 119, 6, 0.32)';
              }
              item.dotSpan.style.backgroundColor = '#f59e0b';
              item.callsignSpan.textContent = 'F-BVFF';
              item.metaSpan.textContent = 'CONCORDE';
              item.metaSpan.style.display = cam.zoom >= 0.2 ? 'inline' : 'none';
            }
          }
        }

        for (let i = usedLabels; i < labelPool.length; i++) {
          labelPool[i].el.style.display = 'none';
        }

        // Sync React HUD snapshot at ~4 Hz
        if (nowMs - lastSyncMs >= 250) {
          lastSyncMs = nowMs;
          st.syncTrafficSnapshot(Array.from(tracksRef.current.values()));
        }
      });

      return () => {
        trafficAbort?.abort();
        metarAbort?.abort();
        window.clearInterval(trafficTimer);
        window.clearInterval(metarTimer);
        window.clearInterval(solarTimer);
        canvasEl.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        canvasEl.removeEventListener('click', onCanvasClick);
        canvasEl.removeEventListener('dblclick', onDblClick);
        canvasEl.removeEventListener('wheel', onWheel);
        canvasEl.removeEventListener('contextmenu', onContextMenu);
      };
    };

    let cleanupListeners: (() => void) | undefined;
    void boot().then((fn) => {
      cleanupListeners = fn;
    });

    return () => {
      destroyed = true;
      cleanupListeners?.();
      for (const item of labelPool) {
        item.el.remove();
      }
      if (app) {
        app.destroy(true, { children: true });
      }
    };
  }, [isTvMode, onTvFocusChange]);

  return (
    <div className="relative w-screen h-screen overflow-hidden">
      <div ref={hostRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
      <div
        ref={labelsRef}
        className="pointer-events-none absolute inset-0 overflow-hidden z-10"
      />
    </div>
  );
}
