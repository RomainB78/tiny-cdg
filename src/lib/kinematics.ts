import type { AirportData } from '../types/airport';
import type {
  ClearanceMessage,
  FlightPhase,
  RawAdsbAircraft,
  RunwayConfigMode,
  TrackedAircraft,
} from '../types/traffic';
import { classifyAircraftType, resolveCarrier } from './airlineData';
import {
  findTaxiPath,
  findNearestGraphNode,
  predictGroundRoute,
  snapPointToTaxiway,
  type TaxiwayGraph,
} from './pathfinding';

const KNOTS_TO_MPS = 0.514444;

export function latLonToMeters(
  lat: number,
  lon: number,
  airport: AirportData,
): [number, number] {
  const { origin, metersPerDegLat, metersPerDegLon } = airport.meta;
  const x = (lon - origin.lon) * metersPerDegLon;
  const y = -(lat - origin.lat) * metersPerDegLat;
  return [x, y];
}

export function normalizeAngle(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function lerpAngle(current: number, target: number, alpha: number): number {
  const diff = ((target - current + 540) % 360) - 180;
  return normalizeAngle(current + diff * alpha);
}

function angleDiff(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

function isNearRunwayAxis(
  x: number,
  y: number,
  airport: AirportData,
): { onRunway: boolean; role: 'landing' | 'takeoff' | null; designator: string } {
  for (const rwy of airport.runways) {
    const dx = rwy.end[0] - rwy.start[0];
    const dy = rwy.end[1] - rwy.start[1];
    const len = Math.hypot(dx, dy);
    if (len < 1) continue;
    const ux = dx / len;
    const uy = dy / len;
    const relX = x - rwy.start[0];
    const relY = y - rwy.start[1];
    const along = relX * ux + relY * uy;
    const cross = Math.abs(-relX * uy + relY * ux);
    if (along >= -150 && along <= len + 150 && cross <= rwy.width * 0.9 + 25) {
      return {
        onRunway: true,
        role: rwy.role,
        designator: rwy.eastDesignator,
      };
    }
  }
  return { onRunway: false, role: null, designator: '' };
}

export function inferFlightPhase(
  raw: RawAdsbAircraft,
  x: number,
  y: number,
  heading: number,
  airport: AirportData,
  config: RunwayConfigMode,
  prevTrack?: TrackedAircraft,
): FlightPhase {
  const onGround =
    raw.alt_baro === 'ground' ||
    (typeof raw.alt_baro === 'number' && raw.alt_baro <= 420 && (raw.gs ?? 0) < 42);
  const altFt = raw.alt_baro === 'ground' ? 390 : typeof raw.alt_baro === 'number' ? raw.alt_baro : 390;
  const aglFt = Math.max(0, altFt - 392); // LFPG elevation ~392 ft
  const gs = raw.gs ?? 0;
  const vrate = raw.baro_rate ?? raw.geom_rate ?? 0;
  const activeAxisHdg = config === 'WEST' ? 265 : 85;
  const alignedWithRunway = angleDiff(heading, activeAxisHdg) < 25;
  const rwyCheck = isNearRunwayAxis(x, y, airport);

  if (onGround) {
    if (gs < 1.5) return 'PARKED';
    if (rwyCheck.onRunway) {
      if (gs >= 38) {
        if (prevTrack?.phase === 'FINAL' || prevTrack?.phase === 'LANDING') return 'LANDING';
        return rwyCheck.role === 'landing' ? 'LANDING' : 'TAKEOFF';
      }
      if (alignedWithRunway && rwyCheck.role === 'takeoff') return 'LINEUP';
    }
    if (gs < 7 && prevTrack && (prevTrack.phase === 'PARKED' || prevTrack.phase === 'PUSHBACK')) {
      // Detect pushback if track opposite to true_heading
      const trueHdg = raw.true_heading ?? raw.mag_heading;
      if (typeof trueHdg === 'number' && typeof raw.track === 'number' && angleDiff(trueHdg, raw.track) > 120) {
        return 'PUSHBACK';
      }
    }
    if (
      prevTrack &&
      (prevTrack.phase === 'LANDING' || prevTrack.phase === 'TAXI_IN')
    ) {
      return 'TAXI_IN';
    }
    if (prevTrack && (prevTrack.phase === 'LINEUP' || prevTrack.phase === 'TAXI_OUT' || prevTrack.phase === 'PUSHBACK')) {
      return 'TAXI_OUT';
    }
    // Heuristic: on outer runway side heading toward terminal = TAXI_IN; else TAXI_OUT
    const movingTowardCenter = x * (x > 0 ? -1 : 1) !== 0 && Math.abs(y) > 950;
    return movingTowardCenter ? 'TAXI_IN' : 'TAXI_OUT';
  }

  // Airborne
  if (vrate > 350 || (aglFt > 50 && gs > 125 && prevTrack?.phase === 'TAKEOFF')) {
    if (aglFt < 1200 && rwyCheck.onRunway) return 'TAKEOFF';
    return 'CLIMB';
  }
  if (aglFt < 1800 && alignedWithRunway) {
    return 'FINAL';
  }
  if (vrate < -250 || aglFt < 6500) {
    return 'APPROACH';
  }
  return vrate >= 0 ? 'CLIMB' : 'APPROACH';
}

export function generateClearanceForTransition(
  track: TrackedAircraft,
  prevPhase: FlightPhase | undefined,
  parisTimeStr: string,
): ClearanceMessage | null {
  if (prevPhase === track.phase) return null;
  const rwy = track.assignedRunway || '26R';
  const via =
    track.taxiwayRouteNames.length > 0
      ? ` via ${track.taxiwayRouteNames.slice(0, 3).join(', ')}`
      : '';
  const hhmm = parisTimeStr.slice(0, 5);

  let station: 'SOL' | 'TWR' = 'SOL';
  let text = '';

  switch (track.phase) {
    case 'PUSHBACK':
      station = 'SOL';
      text = `${track.callsign}, pushback & start approved, face ${rwy.startsWith('2') ? 'West' : 'East'}`;
      break;
    case 'TAXI_OUT':
      station = 'SOL';
      text = `${track.callsign}, taxi holding point RWY ${rwy}${via}`;
      break;
    case 'LINEUP':
      station = 'TWR';
      text = `${track.callsign}, line up and wait RWY ${rwy}`;
      break;
    case 'TAKEOFF':
      station = 'TWR';
      text = `${track.callsign}, wind surface, RWY ${rwy} cleared for takeoff`;
      break;
    case 'FINAL':
      station = 'TWR';
      text = `${track.callsign}, cleared to land RWY ${rwy}`;
      break;
    case 'TAXI_IN':
      station = 'SOL';
      text = `${track.callsign}, vacate runway, taxi stand ${track.terminalZone}${via}`;
      break;
    default:
      return null;
  }

  return {
    id: `${track.hex}-${track.phase}-${Date.now()}`,
    timestamp: hhmm,
    callsign: track.callsign,
    hex: track.hex,
    station,
    text,
    phase: track.phase,
  };
}

export function ingestLiveSnapshot(
  rawList: RawAdsbAircraft[],
  existing: Map<string, TrackedAircraft>,
  airport: AirportData,
  graph: TaxiwayGraph,
  config: RunwayConfigMode,
  parisTimeStr: string,
): { tracks: Map<string, TrackedAircraft>; newClearances: ClearanceMessage[] } {
  const now = performance.now();
  const next = new Map<string, TrackedAircraft>();
  const newClearances: ClearanceMessage[] = [];

  for (const raw of rawList) {
    if (typeof raw.lat !== 'number' || typeof raw.lon !== 'number') continue;
    if ((raw.seen_pos ?? 0) > 45) continue;

    const [rawX, rawY] = latLonToMeters(raw.lat, raw.lon, airport);
    // Keep within ~18 km around LFPG
    if (Math.abs(rawX) > 16000 || Math.abs(rawY) > 12000) continue;

    const prev = existing.get(raw.hex);
    const callsign = (raw.flight ?? '').trim() || raw.r || raw.hex.toUpperCase();
    const icaoType = (raw.t ?? '').trim().toUpperCase() || 'A320';
    const category = classifyAircraftType(icaoType, raw.category, callsign);
    const carrier = resolveCarrier(callsign, category, icaoType);

    const onGround =
      raw.alt_baro === 'ground' ||
      (typeof raw.alt_baro === 'number' && raw.alt_baro <= 430 && (raw.gs ?? 0) < 42);
    const altFt =
      raw.alt_baro === 'ground'
        ? 392
        : typeof raw.alt_baro === 'number'
          ? raw.alt_baro
          : 392;
    const gsKt = Math.max(0, raw.gs ?? 0);
    const vrate = raw.baro_rate ?? raw.geom_rate ?? 0;

    let heading =
      raw.true_heading ??
      raw.mag_heading ??
      raw.track ??
      prev?.heading ??
      (config === 'WEST' ? 265 : 85);
    heading = normalizeAngle(heading);

    // Soft taxiway snap when on ground and below high-speed runway roll
    let targetX = rawX;
    let targetY = rawY;
    if (onGround && gsKt < 45) {
      const snapped = snapPointToTaxiway(rawX, rawY, graph, 38);
      if (snapped) {
        // Blend smoothly onto taxiway centerline
        targetX = rawX * 0.25 + snapped.x * 0.75;
        targetY = rawY * 0.25 + snapped.y * 0.75;
      }
    }

    const phase = inferFlightPhase(raw, targetX, targetY, heading, airport, config, prev);
    const route = predictGroundRoute(
      targetX,
      targetY,
      phase,
      carrier.terminalZone,
      airport,
      graph,
      config,
    );

    const trackCourse = typeof raw.track === 'number' ? raw.track : heading;
    const speedMps = gsKt * KNOTS_TO_MPS;
    const vx = Math.sin((trackCourse * Math.PI) / 180) * speedMps;
    const vy = -Math.cos((trackCourse * Math.PI) / 180) * speedMps;

    const justTouchedDown =
      prev &&
      !prev.onGround &&
      onGround &&
      (prev.phase === 'FINAL' || phase === 'LANDING');

    const track: TrackedAircraft = {
      hex: raw.hex,
      callsign,
      registration: (raw.r ?? '').trim() || '—',
      icaoType,
      typeDescription: raw.desc ?? icaoType,
      category,
      livery: carrier.livery,
      airlineName: carrier.airlineName,
      airlineIcao: carrier.airlineIcao,
      terminalZone: carrier.terminalZone,
      phase,
      assignedRunway: route.assignedRunway,
      x: prev ? prev.x : targetX,
      y: prev ? prev.y : targetY,
      targetX,
      targetY,
      vx,
      vy,
      heading: prev ? prev.heading : heading,
      targetHeading: heading,
      altitudeFt: prev ? prev.altitudeFt : altFt,
      targetAltitudeFt: altFt,
      groundSpeedKt: prev ? prev.groundSpeedKt : gsKt,
      targetGroundSpeedKt: gsKt,
      verticalRateFpm: vrate,
      onGround,
      predictedPath: route.points,
      taxiwayRouteNames: route.taxiwayNames,
      routeTargetLabel: route.targetLabel,
      touchdownAtMs: justTouchedDown ? now : prev?.touchdownAtMs ?? 0,
      lastUpdatedMs: now,
      phaseSinceMs: prev && prev.phase === phase ? prev.phaseSinceMs : now,
      isDemo: false,
    };

    if (prev && prev.phase !== track.phase) {
      const msg = generateClearanceForTransition(track, prev.phase, parisTimeStr);
      if (msg) newClearances.push(msg);
    }

    next.set(track.hex, track);
  }

  return { tracks: next, newClearances };
}

export function stepLiveKinematics(
  tracks: Map<string, TrackedAircraft>,
  dtSec: number,
  graph: TaxiwayGraph,
): void {
  const posAlpha = 1 - Math.exp(-dtSec * 3.8);
  const hdgAlpha = 1 - Math.exp(-dtSec * 4.5);
  const altAlpha = 1 - Math.exp(-dtSec * 3.0);

  for (const t of tracks.values()) {
    // Advance target gently via dead-reckoning capped at 4s since last snapshot
    const ageSec = Math.min(4.0, (performance.now() - t.lastUpdatedMs) / 1000);
    let drX = t.targetX + t.vx * dtSec;
    let drY = t.targetY + t.vy * dtSec;

    if (t.onGround && t.groundSpeedKt < 40 && t.groundSpeedKt > 1) {
      const snapped = snapPointToTaxiway(drX, drY, graph, 30);
      if (snapped) {
        drX = drX * 0.4 + snapped.x * 0.6;
        drY = drY * 0.4 + snapped.y * 0.6;
      }
    }

    if (ageSec < 3.8) {
      t.targetX = drX;
      t.targetY = drY;
    }

    t.x += (t.targetX - t.x) * posAlpha;
    t.y += (t.targetY - t.y) * posAlpha;
    t.heading = lerpAngle(t.heading, t.targetHeading, hdgAlpha);
    t.altitudeFt += (t.targetAltitudeFt - t.altitudeFt) * altAlpha;
    t.groundSpeedKt += (t.targetGroundSpeedKt - t.groundSpeedKt) * altAlpha;
  }
}

export { findTaxiPath, findNearestGraphNode };
