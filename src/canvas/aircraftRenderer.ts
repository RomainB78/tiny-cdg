import { Circle, Container, Graphics, GraphicsContext } from 'pixi.js';
import { LIVERY_STYLES, type LiveryStyle } from '../lib/airlineData';
import type { AircraftCategory, TrackedAircraft } from '../types/traffic';

interface SilhouetteDims {
  length: number;
  span: number;
  fuselageWidth: number;
  engines: 2 | 4;
  wingSweep: number;
  tailSpan: number;
}

const CATEGORY_DIMS: Record<AircraftCategory, SilhouetteDims> = {
  A380: { length: 73, span: 80, fuselageWidth: 8.6, engines: 4, wingSweep: 22, tailSpan: 30 },
  WIDE_LONG: { length: 68, span: 64, fuselageWidth: 6.8, engines: 2, wingSweep: 20, tailSpan: 23 },
  WIDE_MED: { length: 58, span: 58, fuselageWidth: 6.2, engines: 2, wingSweep: 18, tailSpan: 20 },
  NARROW: { length: 39, span: 36, fuselageWidth: 4.3, engines: 2, wingSweep: 12, tailSpan: 13 },
  REGIONAL: { length: 29, span: 27, fuselageWidth: 3.3, engines: 2, wingSweep: 8, tailSpan: 10 },
  CARGO: { length: 66, span: 64, fuselageWidth: 6.8, engines: 2, wingSweep: 20, tailSpan: 23 },
};

const contextCache = new Map<string, GraphicsContext>();
const shadowContextCache = new Map<AircraftCategory, GraphicsContext>();

function buildAircraftBodyContext(
  cat: AircraftCategory,
  style: LiveryStyle,
  isQuadCargo: boolean,
): GraphicsContext {
  const dims = { ...CATEGORY_DIMS[cat] };
  if (isQuadCargo) {
    dims.engines = 4;
    dims.length = 74;
    dims.span = 68;
  }

  const L = dims.length;
  const W = dims.span;
  const fw = dims.fuselageWidth;
  const noseY = -L * 0.5;
  const tailY = L * 0.5;
  const halfSpan = W * 0.5;

  const ctx = new GraphicsContext();

  // Main wings (swept architectural silhouette, nose pointing North = -Y)
  const wingRootFront = -L * 0.14;
  const wingRootBack = L * 0.12;
  const wingTipFront = wingRootFront + dims.wingSweep;
  const wingTipBack = wingTipFront + L * 0.085;

  ctx
    .moveTo(-fw * 0.35, wingRootFront)
    .lineTo(-halfSpan, wingTipFront)
    .lineTo(-halfSpan, wingTipBack)
    .lineTo(-fw * 0.35, wingRootBack)
    .lineTo(fw * 0.35, wingRootBack)
    .lineTo(halfSpan, wingTipBack)
    .lineTo(halfSpan, wingTipFront)
    .lineTo(fw * 0.35, wingRootFront)
    .closePath()
    .fill({ color: style.wingColor })
    .stroke({ color: 0x334155, width: 0.7, alpha: 0.4 });

  // Wingtip accent / winglets
  ctx
    .rect(-halfSpan, wingTipFront, 2.2, wingTipBack - wingTipFront)
    .rect(halfSpan - 2.2, wingTipFront, 2.2, wingTipBack - wingTipFront)
    .fill({ color: style.accentColor });

  // Horizontal tailplane
  const hTailHalf = dims.tailSpan * 0.5;
  const hRootFront = tailY - L * 0.17;
  const hRootBack = tailY - L * 0.03;
  const hTipFront = tailY - L * 0.08;
  const hTipBack = tailY + L * 0.01;

  ctx
    .moveTo(-fw * 0.2, hRootFront)
    .lineTo(-hTailHalf, hTipFront)
    .lineTo(-hTailHalf, hTipBack)
    .lineTo(0, hRootBack)
    .lineTo(hTailHalf, hTipBack)
    .lineTo(hTailHalf, hTipFront)
    .lineTo(fw * 0.2, hRootFront)
    .closePath()
    .fill({ color: style.tailColor })
    .stroke({ color: 0x1e293b, width: 0.6, alpha: 0.4 });

  // Under-wing engines
  const enginePositions =
    dims.engines === 4
      ? [
          { x: halfSpan * 0.34, y: wingRootFront + dims.wingSweep * 0.25 },
          { x: halfSpan * 0.62, y: wingRootFront + dims.wingSweep * 0.58 },
        ]
      : [{ x: halfSpan * 0.37, y: wingRootFront + dims.wingSweep * 0.26 }];

  const engW = Math.max(2.6, fw * 0.46);
  const engH = Math.max(5.5, L * 0.11);
  for (const pos of enginePositions) {
    ctx
      .roundRect(-pos.x - engW * 0.5, pos.y - engH * 0.35, engW, engH, 1.3)
      .roundRect(pos.x - engW * 0.5, pos.y - engH * 0.35, engW, engH, 1.3)
      .fill({ color: 0x475569 })
      .roundRect(-pos.x - engW * 0.45, pos.y - engH * 0.35, engW * 0.9, engH * 0.35, 1)
      .roundRect(pos.x - engW * 0.45, pos.y - engH * 0.35, engW * 0.9, engH * 0.35, 1)
      .fill({ color: style.accentColor });
  }

  // Fuselage
  ctx
    .roundRect(-fw * 0.5, noseY, fw, L * 0.97, fw * 0.48)
    .fill({ color: style.fuselageColor })
    .stroke({ color: 0x1e293b, width: 0.85, alpha: 0.55 });

  // Tail livery rear fuselage wrap
  ctx
    .roundRect(-fw * 0.48, tailY - L * 0.22, fw * 0.96, L * 0.19, fw * 0.38)
    .fill({ color: style.tailColor });

  // Vertical stabilizer fin (crisp architectural center spine)
  ctx
    .roundRect(-fw * 0.14, tailY - L * 0.21, fw * 0.28, L * 0.22, 0.8)
    .fill({ color: style.accentColor });

  // Cockpit windshield visor
  ctx
    .arc(0, noseY + fw * 0.72, fw * 0.34, Math.PI * 1.12, Math.PI * 1.88)
    .fill({ color: 0x0f172a });

  return ctx;
}

function buildShadowContext(cat: AircraftCategory): GraphicsContext {
  const dims = CATEGORY_DIMS[cat];
  const L = dims.length;
  const W = dims.span;
  const fw = dims.fuselageWidth;
  const halfSpan = W * 0.5;
  const wingRootFront = -L * 0.14;
  const wingRootBack = L * 0.12;
  const wingTipFront = wingRootFront + dims.wingSweep;
  const wingTipBack = wingTipFront + L * 0.085;

  const ctx = new GraphicsContext();
  ctx
    .moveTo(-fw * 0.35, wingRootFront)
    .lineTo(-halfSpan, wingTipFront)
    .lineTo(-halfSpan, wingTipBack)
    .lineTo(-fw * 0.35, wingRootBack)
    .lineTo(fw * 0.35, wingRootBack)
    .lineTo(halfSpan, wingTipBack)
    .lineTo(halfSpan, wingTipFront)
    .lineTo(fw * 0.35, wingRootFront)
    .closePath()
    .roundRect(-fw * 0.5, -L * 0.5, fw, L * 0.96, fw * 0.45)
    .fill({ color: 0x090d14, alpha: 1 });
  return ctx;
}

function getAircraftBodyContext(track: TrackedAircraft): GraphicsContext {
  const isQuadCargo = track.icaoType.startsWith('B74');
  const key = `${track.category}:${track.livery}:${isQuadCargo ? '4' : '2'}`;
  let ctx = contextCache.get(key);
  if (!ctx) {
    ctx = buildAircraftBodyContext(track.category, LIVERY_STYLES[track.livery], isQuadCargo);
    contextCache.set(key, ctx);
  }
  return ctx;
}

function getShadowContext(cat: AircraftCategory): GraphicsContext {
  let ctx = shadowContextCache.get(cat);
  if (!ctx) {
    ctx = buildShadowContext(cat);
    shadowContextCache.set(cat, ctx);
  }
  return ctx;
}

export interface AircraftSpriteNode {
  root: Container;
  shadow: Graphics;
  headlight: Graphics;
  body: Graphics;
  lights: Graphics;
  tug: Graphics;
  selectionRing: Graphics;
  lastKey: string;
}

export function createAircraftNode(
  track: TrackedAircraft,
  onSelect: (hex: string) => void,
): AircraftSpriteNode {
  const root = new Container();
  root.eventMode = 'static';
  root.cursor = 'pointer';
  root.on('pointertap', (e) => {
    e.stopPropagation();
    onSelect(track.hex);
  });

  const shadow = new Graphics(getShadowContext(track.category));
  const headlight = new Graphics();
  const body = new Graphics(getAircraftBodyContext(track));
  const lights = new Graphics();
  const tug = new Graphics();
  const selectionRing = new Graphics();

  // Draw reusable pushback tractor
  tug
    .roundRect(-3.8, -11, 7.6, 12, 2)
    .fill({ color: 0xf59e0b })
    .stroke({ color: 0x78350f, width: 0.7 })
    .rect(-2.8, -9.5, 5.6, 3.2)
    .fill({ color: 0x1e293b })
    .rect(-1.2, 1, 2.4, 7)
    .fill({ color: 0x64748b });
  tug.visible = false;

  // Draw crisp landing light cone (points North = -Y)
  headlight
    .moveTo(-2.5, -24)
    .lineTo(-32, -230)
    .lineTo(32, -230)
    .lineTo(2.5, -24)
    .closePath()
    .fill({ color: 0xfef3c7, alpha: 0.22 });
  headlight.visible = false;

  const dims = CATEGORY_DIMS[track.category];
  const r = Math.max(dims.length, dims.span) * 0.62;
  root.hitArea = new Circle(0, 0, r * 1.15);
  selectionRing
    .circle(0, 0, r)
    .stroke({ color: 0x38bdf8, width: 2.5, alpha: 0.95 })
    .circle(0, 0, r + 6)
    .stroke({ color: 0x38bdf8, width: 1, alpha: 0.35 });
  selectionRing.visible = false;

  root.addChild(shadow, headlight, tug, body, lights, selectionRing);

  return {
    root,
    shadow,
    headlight,
    body,
    lights,
    tug,
    selectionRing,
    lastKey: `${track.category}:${track.livery}:${track.icaoType.startsWith('B74') ? '4' : '2'}`,
  };
}

export function updateAircraftNode(
  node: AircraftSpriteNode,
  track: TrackedAircraft,
  worldScale: number,
  nightMix: number,
  sunAzimuthDeg: number,
  isSelected: boolean,
  nowMs: number,
): void {
  const dims = CATEGORY_DIMS[track.category];
  const desiredKey = `${track.category}:${track.livery}:${track.icaoType.startsWith('B74') ? '4' : '2'}`;
  if (node.lastKey !== desiredKey) {
    node.body.context = getAircraftBodyContext(track);
    node.shadow.context = getShadowContext(track.category);
    node.lastKey = desiredKey;
  }

  // Keep aircraft prominent and crisp across overview and zoomed-in views
  const targetScreenSpan = dims.span > 70 ? 44 : dims.span > 50 ? 36 : 29;
  const minVisualScale = Math.max(
    1.2,
    targetScreenSpan / (dims.span * Math.max(0.03, worldScale)),
  );
  const clampedScale = Math.min(5.2, minVisualScale);

  node.root.x = track.x;
  node.root.y = track.y;
  node.root.scale.set(clampedScale);
  node.root.zIndex = track.onGround ? 20 : 120 + Math.min(800, track.altitudeFt * 0.05);

  const hdgRad = (track.heading * Math.PI) / 180;
  node.body.rotation = hdgRad;
  node.lights.rotation = hdgRad;
  node.headlight.rotation = hdgRad;

  // Altitude-based shadow offset (converges to aircraft during landing flare)
  const aglFt = track.onGround ? 0 : Math.max(0, track.altitudeFt - 392);
  const shadowDist = track.onGround ? 4 : Math.min(220, 6 + aglFt * 0.085);
  const shadowDirRad = (((sunAzimuthDeg + 180) % 360) * Math.PI) / 180;
  node.shadow.x = Math.sin(shadowDirRad) * shadowDist;
  node.shadow.y = -Math.cos(shadowDirRad) * shadowDist;
  node.shadow.rotation = hdgRad;
  node.shadow.alpha = track.onGround
    ? 0.24 * (1 - nightMix * 0.55)
    : Math.max(0.06, 0.22 - aglFt / 12000) * (1 - nightMix * 0.6);

  // Pushback tug positioned right ahead of aircraft nose
  if (track.phase === 'PUSHBACK') {
    node.tug.visible = true;
    const noseOffset = dims.length * 0.5 + 8;
    node.tug.x = Math.sin(hdgRad) * noseOffset;
    node.tug.y = -Math.cos(hdgRad) * noseOffset;
    node.tug.rotation = hdgRad;
  } else {
    node.tug.visible = false;
  }

  // Landing/taxi light cones at twilight/night
  const lightsNeeded =
    nightMix > 0.2 &&
    track.phase !== 'PARKED' &&
    (track.phase === 'FINAL' ||
      track.phase === 'LANDING' ||
      track.phase === 'TAKEOFF' ||
      track.phase === 'LINEUP' ||
      track.phase === 'TAXI_OUT' ||
      track.phase === 'TAXI_IN');
  node.headlight.visible = lightsNeeded;
  if (lightsNeeded) {
    const isLandingBeam = track.phase === 'FINAL' || track.phase === 'TAKEOFF' || track.phase === 'LANDING';
    node.headlight.alpha = nightMix * (isLandingBeam ? 0.95 : 0.42);
    node.headlight.scale.set(isLandingBeam ? 1.1 : 0.65, isLandingBeam ? 1.0 : 0.45);
  }

  // Navigation + beacon + strobe lights
  const g = node.lights;
  g.clear();
  if (track.phase !== 'PARKED') {
    const halfSpan = dims.span * 0.5;
    const wingTipY = -dims.length * 0.14 + dims.wingSweep + dims.length * 0.04;
    // Port (red) and Starboard (green) nav lights
    g.circle(-halfSpan, wingTipY, 1.8).fill({ color: 0xef4444, alpha: 0.75 + nightMix * 0.25 });
    g.circle(halfSpan, wingTipY, 1.8).fill({ color: 0x22c55e, alpha: 0.75 + nightMix * 0.25 });

    // Red anti-collision beacon (~1.2 Hz pulse)
    const beaconPhase = ((nowMs + track.hex.charCodeAt(0) * 137) % 900) / 900;
    if (beaconPhase < 0.22) {
      g.circle(0, 0, 2.5 + nightMix * 1.4).fill({ color: 0xff2a2a, alpha: 0.92 });
    }

    // White wingtip double-strobes on runway / airborne
    if (!track.onGround || track.phase === 'TAKEOFF' || track.phase === 'LANDING' || track.phase === 'LINEUP') {
      const strobeCycle = ((nowMs + track.hex.charCodeAt(1 % track.hex.length) * 97) % 1300) / 1300;
      if (strobeCycle < 0.07 || (strobeCycle > 0.13 && strobeCycle < 0.2)) {
        g.circle(-halfSpan, wingTipY + 1, 2.8 + nightMix * 1.8).fill({ color: 0xffffff, alpha: 0.95 });
        g.circle(halfSpan, wingTipY + 1, 2.8 + nightMix * 1.8).fill({ color: 0xffffff, alpha: 0.95 });
      }
    }
  }

  // Selection ring
  node.selectionRing.visible = isSelected;
  if (isSelected) {
    const pulse = 1 + Math.sin(nowMs * 0.005) * 0.04;
    node.selectionRing.scale.set(pulse);
  }
}
