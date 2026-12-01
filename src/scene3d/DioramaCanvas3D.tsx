import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useAppStore } from '../store/useAppStore';
import { Airport3DScene } from './airportBuilder';
import {
  createAircraft3DNode,
  updateAircraft3DNode,
  type Aircraft3DNode,
} from './aircraftBuilder';
import { GroundLifeAndWeather3D } from './groundAndWeather3d';
import { detectRunwayConfig, parseMetarAndAtis } from '../lib/atis';
import {
  altitudeFtToWorldY,
  ingestLiveSnapshot,
  stepLiveKinematics,
} from '../lib/kinematics';
import { DemoTrafficEngine } from '../lib/demoTraffic';
import type { MetarData, RawAdsbAircraft, TrackedAircraft } from '../types/traffic';

interface DioramaCanvas3DProps {
  isTvMode: boolean;
  onTvFocusChange?: (track: TrackedAircraft | null) => void;
}

interface SmokePuff3D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  bornMs: number;
}

interface LabelPoolItem {
  el: HTMLButtonElement;
  callsignSpan: HTMLSpanElement;
  metaSpan: HTMLSpanElement;
  dotSpan: HTMLSpanElement;
}

function lerpColor3(dayHex: number, nightHex: number, t: number): THREE.Color {
  return new THREE.Color(dayHex).lerp(new THREE.Color(nightHex), Math.max(0, Math.min(1, t)));
}

export function DioramaCanvas3D({ isTvMode, onTvFocusChange }: DioramaCanvas3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const labelsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    const labelsHost = labelsRef.current;
    if (!host || !labelsHost) return;

    const state0 = useAppStore.getState();
    const airport = state0.airport;
    const graph = state0.graph;
    if (!airport || !graph) return;

    let destroyed = false;
    const tracksRef = { current: new Map<string, TrackedAircraft>() };
    const rawSnapshotsRef = { current: [] as RawAdsbAircraft[] };
    const lastMetarRef = { current: null as MetarData | null };
    const aircraftNodes = new Map<string, Aircraft3DNode>();
    const trailLines = new Map<string, THREE.Line>();
    const smokePuffs: SmokePuff3D[] = [];
    const seenTouchdowns = new Map<string, number>();
    const labelPool: LabelPoolItem[] = [];

    // Three.js Renderer, Scene & Camera
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const bgCol = new THREE.Color(0xcfdce8);
    scene.background = bgCol;
    const fog = new THREE.FogExp2(0xcfdce8, 0.00003);
    scene.fog = fog;

    const camera = new THREE.PerspectiveCamera(
      42,
      host.clientWidth / Math.max(1, host.clientHeight),
      20,
      70000,
    );

    // Lighting rig (astronomical directional sun + hemisphere sky/ground + subtle fill)
    const hemiLight = new THREE.HemisphereLight(0xf0f7ff, 0x7b8778, 0.9);
    const sunLight = new THREE.DirectionalLight(0xfff8eb, 1.45);
    sunLight.position.set(-2200, 3200, 1800);
    sunLight.target.position.set(700, 0, 0);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 200;
    sunLight.shadow.camera.far = 12000;
    sunLight.shadow.camera.left = -4500;
    sunLight.shadow.camera.right = 4500;
    sunLight.shadow.camera.top = 3600;
    sunLight.shadow.camera.bottom = -3600;
    sunLight.shadow.bias = -0.0004;

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.35);
    fillLight.position.set(2500, 1400, -2400);

    scene.add(hemiLight, sunLight, sunLight.target, fillLight);

    // Scene subsystems
    const airport3D = new Airport3DScene(airport, state0.runwayConfig);
    const groundAndWeather = new GroundLifeAndWeather3D(airport, graph);
    const aircraftGroup = new THREE.Group();
    const trailsGroup = new THREE.Group();
    const routeGroup = new THREE.Group();

    const smokeMax = 120;
    const smokePositions = new Float32Array(smokeMax * 3);
    const smokeGeo = new THREE.BufferGeometry();
    smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePositions, 3));
    const smokeMat = new THREE.PointsMaterial({
      color: 0xf8fafc,
      size: 28,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const smokePoints = new THREE.Points(smokeGeo, smokeMat);

    scene.add(
      airport3D.group,
      groundAndWeather.group,
      trailsGroup,
      routeGroup,
      aircraftGroup,
      smokePoints,
    );

    const demoEngine = new DemoTrafficEngine(airport, graph, state0.runwayConfig);

    // 3D Spherical Orbit Camera State
    const cam = {
      targetX: 650,
      targetY: 0,
      targetZ: -40,
      distance: 5400,
      pitchDeg: state0.cameraViewMode === '3d' ? 46 : 86,
      azimuthDeg: 0,
      vx: 0,
      vz: 0,
      goalX: 650,
      goalY: 0,
      goalZ: -40,
      goalDist: 5400,
      goalPitch: 46,
      goalAz: 0,
      animating: false,
    };

    const applyCameraTransform = () => {
      const pitchRad = (Math.max(15, Math.min(87, cam.pitchDeg)) * Math.PI) / 180;
      const azRad = (cam.azimuthDeg * Math.PI) / 180;
      const horiz = cam.distance * Math.cos(pitchRad);
      camera.position.set(
        cam.targetX + horiz * Math.sin(azRad),
        cam.targetY + cam.distance * Math.sin(pitchRad),
        cam.targetZ + horiz * Math.cos(azRad),
      );
      camera.up.set(0, 1, 0);
      camera.lookAt(cam.targetX, cam.targetY, cam.targetZ);
    };
    applyCameraTransform();

    // Label pool helper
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

    // Raycaster on ground plane for smooth cursor zoom + 3D click selection
    const raycaster = new THREE.Raycaster();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const ndcVec = new THREE.Vector2();
    const intersectPt = new THREE.Vector3();

    const getGroundPointAtClient = (clientX: number, clientY: number): THREE.Vector3 | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      ndcVec.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndcVec.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndcVec, camera);
      const hit = raycaster.ray.intersectPlane(groundPlane, intersectPt);
      return hit ? hit.clone() : null;
    };

    let dragging = false;
    let orbiting = false;
    let movedPx = 0;
    let lastX = 0;
    let lastY = 0;

    const canvasEl = renderer.domElement;

    const onPointerDown = (e: PointerEvent) => {
      lastX = e.clientX;
      lastY = e.clientY;
      movedPx = 0;
      cam.animating = false;

      if (e.button === 2 || e.shiftKey || e.ctrlKey) {
        orbiting = true;
      } else if (e.button === 0) {
        dragging = true;
        cam.vx = 0;
        cam.vz = 0;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragging && !orbiting) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      movedPx += Math.hypot(dx, dy);

      if (orbiting) {
        cam.azimuthDeg = ((cam.azimuthDeg - dx * 0.28 + 540) % 360) - 180;
        cam.pitchDeg = Math.max(16, Math.min(86, cam.pitchDeg + dy * 0.25));
      } else if (dragging) {
        // Pan proportional to distance & aligned with camera azimuth
        const panScale = (cam.distance * 0.00125) / Math.max(0.35, Math.sin((cam.pitchDeg * Math.PI) / 180));
        const az = (cam.azimuthDeg * Math.PI) / 180;
        const cosA = Math.cos(az);
        const sinA = Math.sin(az);
        const worldDx = (-dx * cosA - dy * sinA) * panScale;
        const worldDz = (dx * sinA - dy * cosA) * panScale;
        cam.targetX += worldDx;
        cam.targetZ += worldDz;
        cam.vx = worldDx * 0.85;
        cam.vz = worldDz * 0.85;

        if (movedPx > 6 && useAppStore.getState().lockedHex) {
          useAppStore.getState().toggleLockAircraft(useAppStore.getState().lockedHex!);
        }
      }
    };

    const onPointerUp = () => {
      dragging = false;
      orbiting = false;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (isTvMode) return;
      const beforePt = getGroundPointAtClient(e.clientX, e.clientY);
      const factor = Math.exp(e.deltaY * 0.0011);
      const nextDist = Math.max(220, Math.min(26000, cam.distance * factor));
      const ratio = nextDist / cam.distance;
      cam.distance = nextDist;
      cam.animating = false;
      if (beforePt && !useAppStore.getState().lockedHex) {
        cam.targetX = beforePt.x + (cam.targetX - beforePt.x) * ratio;
        cam.targetZ = beforePt.z + (cam.targetZ - beforePt.z) * ratio;
      }
    };

    const onDblClick = () => {
      if (isTvMode) return;
      useAppStore.getState().recenterAirport();
    };

    const onCanvasClick = (e: MouseEvent) => {
      if (movedPx >= 6 || isTvMode) return;
      const rect = canvasEl.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;

      // Screen-space projected proximity check works cleanly at ALL 3D altitudes & tilt angles
      const proj = new THREE.Vector3();
      let bestHex: string | null = null;
      let bestDistPx = 32;
      for (const ac of tracksRef.current.values()) {
        const wy = ac.onGround ? 1 : altitudeFtToWorldY(ac.altitudeFt);
        proj.set(ac.x, wy + 4, ac.y).project(camera);
        if (proj.z > 1) continue;
        const sx = (proj.x * 0.5 + 0.5) * rect.width;
        const sy = (-proj.y * 0.5 + 0.5) * rect.height;
        const d = Math.hypot(sx - clickX, sy - clickY);
        if (d < bestDistPx) {
          bestDistPx = d;
          bestHex = ac.hex;
        }
      }
      if (bestHex) {
        useAppStore.getState().selectAircraft(bestHex);
        return;
      }

      const conc = airport.landmarks.concorde;
      proj.set(conc.x, 18, conc.y).project(camera);
      if (proj.z <= 1) {
        const sx = (proj.x * 0.5 + 0.5) * rect.width;
        const sy = (-proj.y * 0.5 + 0.5) * rect.height;
        if (Math.hypot(sx - clickX, sy - clickY) < 34) {
          useAppStore.getState().selectConcorde(true);
          return;
        }
      }

      useAppStore.getState().selectAircraft(null);
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onResize = () => {
      if (!host || destroyed) return;
      const w = host.clientWidth;
      const h = Math.max(1, host.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    canvasEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    canvasEl.addEventListener('wheel', onWheel, { passive: false });
    canvasEl.addEventListener('dblclick', onDblClick);
    canvasEl.addEventListener('click', onCanvasClick);
    canvasEl.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('resize', onResize);

    // Chained non-overlapping polling for Traffic (2.5s) and METAR (10s retry -> 60s)
    let trafficTimeout: number | undefined;
    let metarTimeout: number | undefined;
    let trafficAbort: AbortController | null = null;
    let metarAbort: AbortController | null = null;
    let consecutiveTrafficErrors = 0;

    const pollTrafficLoop = async () => {
      if (destroyed) return;
      const st = useAppStore.getState();
      if (st.trafficMode === 'live') {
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
          st.setLiveFeedStatus(data.source || 'fr24 + adsb', null);

          const newConfig = detectRunwayConfig(st.weather, data.ac);
          if (newConfig !== st.runwayConfig) {
            if (lastMetarRef.current) {
              st.setWeatherAndConfig(parseMetarAndAtis(lastMetarRef.current, newConfig), newConfig);
            } else {
              st.setWeatherAndConfig(st.weather, newConfig);
            }
            airport3D.rebuildConfigLights(newConfig);
            demoEngine.setRunwayConfig(newConfig);
          }

          tracksRef.current = ingestLiveSnapshot(
            data.ac,
            tracksRef.current,
            airport,
            graph,
            newConfig,
            typeof data.now === 'number' ? data.now : Date.now() / 1000,
            st.weather.loaded ? st.weather.qnhHpa : null,
          );
        } catch (err) {
          if (!destroyed && !(err instanceof DOMException && err.name === 'AbortError')) {
            consecutiveTrafficErrors += 1;
            if (consecutiveTrafficErrors >= 3) {
              useAppStore
                .getState()
                .setLiveFeedStatus(st.liveFeedSource, 'Reconnexion flux ADS-B…');
            }
          }
        }
      }
      if (!destroyed) {
        trafficTimeout = window.setTimeout(pollTrafficLoop, 2500);
      }
    };

    const pollMetarLoop = async () => {
      if (destroyed) return;
      metarAbort = new AbortController();
      let ok = false;
      try {
        const res = await fetch('/api/metar', { signal: metarAbort.signal });
        if (destroyed) return;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as MetarData;
        if (destroyed) return;
        if (!data.rawOb) throw new Error('METAR brut absent');
        lastMetarRef.current = data;
        const st = useAppStore.getState();
        const tmpW = parseMetarAndAtis(data, st.runwayConfig);
        const cfg = detectRunwayConfig(tmpW, rawSnapshotsRef.current);
        st.setWeatherAndConfig(parseMetarAndAtis(data, cfg), cfg);
        airport3D.rebuildConfigLights(cfg);
        demoEngine.setRunwayConfig(cfg);
        ok = true;
      } catch (err) {
        if (!destroyed && !(err instanceof DOMException && err.name === 'AbortError')) {
          useAppStore
            .getState()
            .setWeatherError(err instanceof Error ? err.message : 'Erreur METAR');
        }
      }
      if (!destroyed) {
        metarTimeout = window.setTimeout(pollMetarLoop, ok ? 60_000 : 10_000);
      }
    };

    void pollMetarLoop();
    void pollTrafficLoop();
    const solarTimer = window.setInterval(() => {
      useAppStore.getState().refreshSolar();
    }, 10_000);

    // Reusable buffers for 3D trails & route guide
    let routeLineObj: THREE.Line | null = null;
    let routeMarkerObj: THREE.Mesh | null = null;

    let lastFrameMs = performance.now();
    let lastSyncMs = 0;
    let lastCameraNonce = 0;
    let prevMode = state0.trafficMode;
    let displayedNightMix = state0.solar.nightMix;
    let tvTargetHex: string | null = null;
    let tvLastSwitchMs = 0;
    let rafId = 0;

    const projVec = new THREE.Vector3();

    const animate = () => {
      if (destroyed) return;
      rafId = requestAnimationFrame(animate);

      const nowMs = performance.now();
      const dtSec = Math.min(0.05, (nowMs - lastFrameMs) / 1000);
      lastFrameMs = nowMs;
      const st = useAppStore.getState();

      // Smooth astronomical theme & 3D sky/sun lighting
      displayedNightMix += (st.solar.nightMix - displayedNightMix) * (1 - Math.exp(-dtSec * 4.2));
      const skyColor = lerpColor3(0xcfdce8, 0x070d18, displayedNightMix);
      scene.background = skyColor;
      fog.color.copy(skyColor);
      const visM = st.weather.visibilityM ?? 10000;
      const baseFog = visM < 1500 ? 0.00014 : visM < 4500 ? 0.000065 : 0.000024;
      fog.density += (baseFog - fog.density) * (1 - Math.exp(-dtSec * 2));

      // Orbit sun light smoothly by real azimuth & elevation
      const sunAz = (st.solar.azimuthDeg * Math.PI) / 180;
      const sunElev = Math.max(12, Math.abs(st.solar.elevationDeg)) * (Math.PI / 180);
      const sunR = 4500;
      sunLight.position.set(
        650 + Math.sin(sunAz) * Math.cos(sunElev) * sunR,
        Math.sin(sunElev) * sunR,
        -Math.cos(sunAz) * Math.cos(sunElev) * sunR,
      );
      sunLight.intensity = 1.55 * (1 - displayedNightMix * 0.85) + 0.16;
      sunLight.color.copy(lerpColor3(0xfff8eb, 0x64748b, displayedNightMix));
      hemiLight.intensity = 0.95 * (1 - displayedNightMix * 0.65) + 0.25;
      hemiLight.color.copy(lerpColor3(0xf0f7ff, 0x1e293b, displayedNightMix));

      airport3D.rebuildConfigLights(st.runwayConfig);
      airport3D.updateLighting(displayedNightMix, nowMs, cam.distance);

      // Mode switch handling
      if (st.trafficMode !== prevMode) {
        prevMode = st.trafficMode;
        if (st.trafficMode === 'demo') {
          demoEngine.setRunwayConfig(st.runwayConfig);
        } else {
          tracksRef.current.clear();
          void pollTrafficLoop();
        }
      }

      // Advance simulation at 60 FPS
      if (st.trafficMode === 'demo') {
        demoEngine.setRunwayConfig(st.runwayConfig);
        tracksRef.current = demoEngine.step(dtSec);
      } else {
        stepLiveKinematics(tracksRef.current, dtSec, graph);
      }

      // Camera target requests (Recenter, Presets, Finder jump)
      if (st.cameraRequest && st.cameraRequest.nonce !== lastCameraNonce) {
        lastCameraNonce = st.cameraRequest.nonce;
        cam.goalX = st.cameraRequest.x;
        cam.goalY = 0;
        cam.goalZ = st.cameraRequest.y;
        cam.goalDist = st.cameraRequest.distance ?? cam.distance;
        cam.goalPitch = st.cameraRequest.pitchDeg ?? cam.pitchDeg;
        cam.goalAz = st.cameraRequest.azimuthDeg ?? cam.azimuthDeg;
        cam.animating = true;
      }

      // Camera Update: TV Auto-Director, Lock/Chase, Preset Animation, or Inertial Coasting
      if (isTvMode && tracksRef.current.size > 0) {
        if (
          !tvTargetHex ||
          !tracksRef.current.has(tvTargetHex) ||
          nowMs - tvLastSwitchMs > 14000
        ) {
          let best: TrackedAircraft | null = null;
          let bestScore = -1;
          for (const ac of tracksRef.current.values()) {
            let score = 1;
            if (ac.phase === 'FINAL') score = 95;
            else if (ac.phase === 'TAKEOFF') score = 90;
            else if (ac.phase === 'LANDING') score = 84;
            else if (ac.phase === 'LINEUP') score = 72;
            else if (ac.phase === 'TAXI_OUT' || ac.phase === 'TAXI_IN') score = 56;
            else if (ac.phase === 'PUSHBACK') score = 46;
            if (ac.category === 'A380') score += 25;
            else if (ac.category === 'WIDE_LONG') score += 12;
            if (ac.hex === tvTargetHex) score -= 35;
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
          const acAltY = focusAc.onGround ? 2 : altitudeFtToWorldY(focusAc.altitudeFt);
          const alpha = 1 - Math.exp(-dtSec * 2.5);
          cam.targetX += (focusAc.x - cam.targetX) * alpha;
          cam.targetY += (acAltY - cam.targetY) * alpha;
          cam.targetZ += (focusAc.y - cam.targetZ) * alpha;
          const desiredDist = focusAc.onGround ? 560 : 880;
          cam.distance += (desiredDist - cam.distance) * (1 - Math.exp(-dtSec * 1.6));
          cam.pitchDeg += (32 - cam.pitchDeg) * (1 - Math.exp(-dtSec * 1.6));
          cam.azimuthDeg = ((cam.azimuthDeg + dtSec * 8 + 540) % 360) - 180;
        }
      } else if (st.lockedHex) {
        const lockedAc = tracksRef.current.get(st.lockedHex);
        if (lockedAc) {
          const acAltY = lockedAc.onGround ? 3 : altitudeFtToWorldY(lockedAc.altitudeFt);
          const alpha = 1 - Math.exp(-dtSec * 5.0);
          cam.targetX += (lockedAc.x - cam.targetX) * alpha;
          cam.targetY += (acAltY - cam.targetY) * alpha;
          cam.targetZ += (lockedAc.y - cam.targetZ) * alpha;

          if (st.followMode === 'chase') {
            // Chase cam smoothly positioned behind the tail looking forward along aircraft heading
            const desiredAz = ((-lockedAc.heading + 540) % 360) - 180;
            const dAz = ((desiredAz - cam.azimuthDeg + 540) % 360) - 180;
            cam.azimuthDeg = ((cam.azimuthDeg + dAz * (1 - Math.exp(-dtSec * 3.2)) + 540) % 360) - 180;
            cam.pitchDeg += (19 - cam.pitchDeg) * (1 - Math.exp(-dtSec * 3.2));
            cam.distance += (320 - cam.distance) * (1 - Math.exp(-dtSec * 3.2));
          }
        }
      } else if (cam.animating) {
        const alpha = 1 - Math.exp(-dtSec * 5.5);
        cam.targetX += (cam.goalX - cam.targetX) * alpha;
        cam.targetY += (cam.goalY - cam.targetY) * alpha;
        cam.targetZ += (cam.goalZ - cam.targetZ) * alpha;
        cam.distance += (cam.goalDist - cam.distance) * alpha;
        cam.pitchDeg += (cam.goalPitch - cam.pitchDeg) * alpha;
        const dAz = ((cam.goalAz - cam.azimuthDeg + 540) % 360) - 180;
        cam.azimuthDeg += dAz * alpha;
        if (
          Math.hypot(cam.goalX - cam.targetX, cam.goalZ - cam.targetZ) < 2 &&
          Math.abs(cam.goalDist - cam.distance) < 4 &&
          Math.abs(cam.goalPitch - cam.pitchDeg) < 0.2
        ) {
          cam.animating = false;
        }
      } else if (!dragging) {
        if (Math.hypot(cam.vx, cam.vz) > 0.1) {
          cam.targetX += cam.vx;
          cam.targetZ += cam.vz;
          const damp = Math.exp(-dtSec * 7.5);
          cam.vx *= damp;
          cam.vz *= damp;
        } else {
          cam.vx = 0;
          cam.vz = 0;
        }
        cam.targetY += (0 - cam.targetY) * (1 - Math.exp(-dtSec * 4));
      }

      cam.targetX = Math.max(-24000, Math.min(24000, cam.targetX));
      cam.targetZ = Math.max(-18000, Math.min(18000, cam.targetZ));
      applyCameraTransform();

      // Sync 3D aircraft & 3D trails
      const activeHexes = new Set<string>();
      for (const ac of tracksRef.current.values()) {
        activeHexes.add(ac.hex);
        let node = aircraftNodes.get(ac.hex);
        if (!node) {
          node = createAircraft3DNode(ac);
          aircraftNodes.set(ac.hex, node);
          aircraftGroup.add(node.container);
        }
        const isSel = st.selectedHex === ac.hex || (isTvMode && tvTargetHex === ac.hex);
        updateAircraft3DNode(node, ac, cam.distance, displayedNightMix, isSel, nowMs);

        // Tire touchdown smoke puffs
        if (ac.touchdownAtMs > 0 && seenTouchdowns.get(ac.hex) !== ac.touchdownAtMs) {
          seenTouchdowns.set(ac.hex, ac.touchdownAtMs);
          if (nowMs - ac.touchdownAtMs < 600) {
            for (let p = 0; p < 8; p++) {
              smokePuffs.push({
                x: ac.x + (Math.random() - 0.5) * 14,
                y: 2,
                z: ac.y + (Math.random() - 0.5) * 14,
                vx: (Math.random() - 0.5) * 26,
                vy: 6 + Math.random() * 14,
                vz: (Math.random() - 0.5) * 26,
                bornMs: nowMs + p * 30,
              });
            }
          }
        }

        // 3D Flight Trail Ribbon
        const shouldDrawTrail = st.showTrails && (!ac.onGround || isSel) && ac.trail.length >= 2;
        let line = trailLines.get(ac.hex);
        if (shouldDrawTrail) {
          const pts: THREE.Vector3[] = ac.trail.map(
            ([tx, tz, altFt]) => new THREE.Vector3(tx, altitudeFtToWorldY(altFt) + 2, tz),
          );
          pts.push(new THREE.Vector3(ac.x, ac.onGround ? 2 : altitudeFtToWorldY(ac.altitudeFt) + 2, ac.y));
          if (!line) {
            const g = new THREE.BufferGeometry().setFromPoints(pts);
            const m = new THREE.LineBasicMaterial({
              color: isSel ? 0x38bdf8 : 0x7dd3fc,
              transparent: true,
              opacity: isSel ? 0.85 : 0.25,
              depthWrite: false,
            });
            line = new THREE.Line(g, m);
            trailLines.set(ac.hex, line);
            trailsGroup.add(line);
          } else {
            line.geometry.dispose();
            line.geometry = new THREE.BufferGeometry().setFromPoints(pts);
            const m = line.material as THREE.LineBasicMaterial;
            m.color.setHex(isSel ? 0x38bdf8 : 0x7dd3fc);
            m.opacity = isSel ? 0.88 : 0.24;
          }
        } else if (line) {
          trailsGroup.remove(line);
          line.geometry.dispose();
          (line.material as THREE.Material).dispose();
          trailLines.delete(ac.hex);
        }
      }

      // Remove stale aircraft nodes & trails
      for (const [hex, node] of aircraftNodes.entries()) {
        if (!activeHexes.has(hex)) {
          aircraftGroup.remove(node.container);
          aircraftNodes.delete(hex);
        }
      }
      for (const [hex, line] of trailLines.entries()) {
        if (!activeHexes.has(hex)) {
          trailsGroup.remove(line);
          line.geometry.dispose();
          (line.material as THREE.Material).dispose();
          trailLines.delete(hex);
        }
      }

      // Update 3D smoke particles
      let sCount = 0;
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
        sp.z += sp.vz * dtSec;
        if (sCount < smokeMax) {
          smokePositions[sCount * 3] = sp.x;
          smokePositions[sCount * 3 + 1] = sp.y;
          smokePositions[sCount * 3 + 2] = sp.z;
          sCount += 1;
        }
      }
      for (let i = sCount; i < smokeMax; i++) {
        smokePositions[i * 3 + 1] = -9999;
      }
      smokeGeo.attributes.position.needsUpdate = true;

      // Update predicted taxiway guide line for selected ground aircraft
      if (routeLineObj) {
        routeGroup.remove(routeLineObj);
        routeLineObj.geometry.dispose();
        (routeLineObj.material as THREE.Material).dispose();
        routeLineObj = null;
      }
      if (routeMarkerObj) {
        routeGroup.remove(routeMarkerObj);
        routeMarkerObj.geometry.dispose();
        (routeMarkerObj.material as THREE.Material).dispose();
        routeMarkerObj = null;
      }

      const highlightAc = st.selectedHex
        ? tracksRef.current.get(st.selectedHex)
        : isTvMode && tvTargetHex
          ? tracksRef.current.get(tvTargetHex)
          : null;
      if (highlightAc && highlightAc.predictedPath.length >= 2) {
        const pts: THREE.Vector3[] = [
          new THREE.Vector3(highlightAc.x, 1.8, highlightAc.y),
          ...highlightAc.predictedPath.map(([px, pz]) => new THREE.Vector3(px, 1.8, pz)),
        ];
        const rGeo = new THREE.BufferGeometry().setFromPoints(pts);
        const rMat = new THREE.LineDashedMaterial({
          color: 0x38bdf8,
          dashSize: 22,
          gapSize: 12,
          transparent: true,
          opacity: 0.92,
        });
        routeLineObj = new THREE.Line(rGeo, rMat);
        routeLineObj.computeLineDistances();
        routeGroup.add(routeLineObj);

        const last = highlightAc.predictedPath[highlightAc.predictedPath.length - 1];
        const mGeo = new THREE.RingGeometry(10, 16, 24);
        mGeo.rotateX(-Math.PI / 2);
        const mMat = new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.9,
        });
        routeMarkerObj = new THREE.Mesh(mGeo, mMat);
        routeMarkerObj.position.set(last[0], 2.0, last[1]);
        routeGroup.add(routeMarkerObj);
      }

      // Ground life & 3D weather
      groundAndWeather.update(
        dtSec,
        st.weather,
        displayedNightMix,
        cam.distance,
        st.concordeSelected,
        tracksRef.current,
        nowMs,
      );

      // Render 3D Frame
      renderer.render(scene, camera);

      // 3D-Projected Smart Callsign Labels with 2D Collision Avoidance
      const w = host.clientWidth;
      const h = host.clientHeight;
      const isNight = displayedNightMix >= 0.48;
      const candidates = Array.from(tracksRef.current.values())
        .filter((ac) => {
          if (isTvMode) return ac.hex === tvTargetHex || !ac.onGround;
          if (st.selectedHex === ac.hex) return true;
          if (cam.distance > 14000 && ac.phase === 'PARKED') return false;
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
        const wy = ac.onGround ? 18 : altitudeFtToWorldY(ac.altitudeFt) + 24;
        projVec.set(ac.x, wy, ac.y).project(camera);
        if (projVec.z > 1 || projVec.z < -1) continue;
        const sx = (projVec.x * 0.5 + 0.5) * w;
        const sy = (-projVec.y * 0.5 + 0.5) * h - 18;

        const topSafe = isTvMode ? 52 : 70;
        const bottomSafe = isTvMode ? h - 72 : h - 58;
        if (sx < 46 || sx > w - 46 || sy < topSafe || sy > bottomSafe) continue;

        const hasType = ac.icaoType !== '' && ac.icaoType !== '—';
        const showMeta = hasType && (cam.distance < 3600 || ac.hex === st.selectedHex);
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
          item.el.style.backgroundColor = 'rgba(15, 23, 42, 0.84)';
          item.el.style.color = '#f1f5f9';
          item.el.style.borderColor = 'rgba(148, 163, 184, 0.3)';
        } else {
          item.el.style.backgroundColor = 'rgba(255, 255, 255, 0.9)';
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

      // Concorde F-BVFF 3D landmark pill
      if (!isTvMode && cam.distance < 11000) {
        const conc = airport.landmarks.concorde;
        projVec.set(conc.x, 38, conc.y).project(camera);
        if (projVec.z <= 1 && projVec.z >= -1) {
          const sx = (projVec.x * 0.5 + 0.5) * w;
          const sy = (-projVec.y * 0.5 + 0.5) * h - 16;
          if (sx >= 56 && sx <= w - 56 && sy >= 70 && sy <= h - 58) {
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
                item.el.style.backgroundColor = 'rgba(30, 41, 59, 0.84)';
                item.el.style.color = '#fde68a';
                item.el.style.borderColor = 'rgba(245, 158, 11, 0.35)';
              } else {
                item.el.style.backgroundColor = 'rgba(255, 251, 235, 0.92)';
                item.el.style.color = '#92400e';
                item.el.style.borderColor = 'rgba(217, 119, 6, 0.35)';
              }
              item.dotSpan.style.backgroundColor = '#f59e0b';
              item.callsignSpan.textContent = 'F-BVFF';
              item.metaSpan.textContent = 'CONCORDE';
              item.metaSpan.style.display = cam.distance < 4200 ? 'inline' : 'none';
            }
          }
        }
      }

      for (let i = usedLabels; i < labelPool.length; i++) {
        labelPool[i].el.style.display = 'none';
      }

      if (nowMs - lastSyncMs >= 250) {
        lastSyncMs = nowMs;
        st.syncTrafficSnapshot(Array.from(tracksRef.current.values()));
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      destroyed = true;
      cancelAnimationFrame(rafId);
      if (trafficTimeout !== undefined) window.clearTimeout(trafficTimeout);
      if (metarTimeout !== undefined) window.clearTimeout(metarTimeout);
      window.clearInterval(solarTimer);
      trafficAbort?.abort();
      metarAbort?.abort();
      canvasEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      canvasEl.removeEventListener('wheel', onWheel);
      canvasEl.removeEventListener('dblclick', onDblClick);
      canvasEl.removeEventListener('click', onCanvasClick);
      canvasEl.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('resize', onResize);
      for (const item of labelPool) item.el.remove();
      renderer.dispose();
    };
  }, [isTvMode, onTvFocusChange]);

  return (
    <div className="relative w-screen h-screen overflow-hidden">
      <div ref={hostRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
      <div ref={labelsRef} className="pointer-events-none absolute inset-0 overflow-hidden z-10" />
    </div>
  );
}
