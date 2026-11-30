import type { AirportData } from '../types/airport';
import type {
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
// Keep tracked aircraft across brief ADS-B/MLAT blind spots on CDG aprons/taxiways
const STALE_GRACE_MS = 75_000;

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
    if (along >= -200 && along <= len + 200 && cross <= rwy.width * 0.9 + 30) {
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
    (typeof raw.alt_baro === 'number' && raw.alt_baro <= 430 && (raw.gs ?? 0) < 42);
  const altFt =
    raw.alt_baro === 'ground'
      ? 392
      : typeof raw.alt_baro === 'number'
        ? raw.alt_baro
        : 392;
  const aglFt = Math.max(0, altFt - 392);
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
      const trueHdg = raw.true_heading ?? raw.mag_heading;
      if (
        typeof trueHdg === 'number' &&
        typeof raw.track === 'number' &&
        angleDiff(trueHdg, raw.track) > 120
      ) {
        return 'PUSHBACK';
      }
    }
    if (prevTrack && (prevTrack.phase === 'LANDING' || prevTrack.phase === 'TAXI_IN')) {
      return 'TAXI_IN';
    }
    if (
      prevTrack &&
      (prevTrack.phase === 'LINEUP' ||
        prevTrack.phase === 'TAXI_OUT' ||
        prevTrack.phase === 'PUSHBACK')
    ) {
      return 'TAXI_OUT';
    }
    return Math.abs(y) > 950 ? 'TAXI_IN' : 'TAXI_OUT';
  }

  // High-altitude en-route traffic overflying the 25 NM circle
  if (aglFt > 14000 && Math.abs(vrate) < 500) {
    return 'OVERFLIGHT';
  }

  if (vrate > 350 || (aglFt > 50 && gs > 125 && prevTrack?.phase === 'TAKEOFF')) {
    if (aglFt < 1200 && rwyCheck.onRunway) return 'TAKEOFF';
    return 'CLIMB';
  }
  if (aglFt < 2400 && alignedWithRunway && Math.abs(x) < 15000 && Math.abs(y) < 4000) {
    return 'FINAL';
  }
  if (vrate < -250 || aglFt < 8500) {
    return 'APPROACH';
  }
  return vrate >= 0 ? 'CLIMB' : 'APPROACH';
}

export function ingestLiveSnapshot(
  rawList: RawAdsbAircraft[],
  existing: Map<string, TrackedAircraft>,
  airport: AirportData,
  graph: TaxiwayGraph,
  config: RunwayConfigMode,
): Map<string, TrackedAircraft> {
  const now = performance.now();
  const next = new Map<string, TrackedAircraft>();
  const seenInSnapshot = new Set<string>();

  for (const raw of rawList) {
    if (typeof raw.lat !== 'number' || typeof raw.lon !== 'number') continue;
    const isGroundReport =
      raw.alt_baro === 'ground' ||
      (typeof raw.alt_baro === 'number' && raw.alt_baro <= 430 && (raw.gs ?? 0) < 42);
    const maxSeenPos = isGroundReport ? 240 : 120;
    if ((raw.seen_pos ?? 0) > maxSeenPos) continue;

    const [rawX, rawY] = latLonToMeters(raw.lat, raw.lon, airport);
    if (Math.abs(rawX) > 48000 || Math.abs(rawY) > 42000) continue;
    // Exclude ground traffic at neighboring airports (e.g. Le Bourget LFPB ~10km, Orly LFPO ~34km)
    if (isGroundReport && Math.hypot(rawX, rawY) > 6800) continue;

    const hex = raw.hex.trim().toLowerCase();
    seenInSnapshot.add(hex);
    const prev = existing.get(hex);

    const callsign = (raw.flight ?? '').trim() || prev?.callsign || raw.r || hex.toUpperCase();
    const icaoType =
      (raw.t ?? '').trim().toUpperCase() ||
      (prev?.icaoType && prev.icaoType !== '—' ? prev.icaoType : '—');
    const registration =
      (raw.r ?? '').trim() ||
      (prev?.registration && prev.registration !== '—' ? prev.registration : '—');
    const typeDescription =
      (raw.desc ?? '').trim() ||
      (prev?.typeDescription && prev.typeDescription !== '—'
        ? prev.typeDescription
        : icaoType !== '—'
          ? icaoType
          : 'Appareil ADS-B');

    const category = classifyAircraftType(icaoType === '—' ? '' : icaoType, raw.category, callsign);
    const carrier = resolveCarrier(callsign, category, icaoType);

    const altFt =
      raw.alt_baro === 'ground'
        ? 392
        : typeof raw.alt_baro === 'number'
          ? raw.alt_baro
          : prev?.altitudeFt ?? 392;
    const gsKt = Math.max(0, raw.gs ?? prev?.groundSpeedKt ?? 0);
    const vrate = raw.baro_rate ?? raw.geom_rate ?? 0;

    let heading =
      raw.true_heading ??
      raw.mag_heading ??
      raw.track ??
      prev?.heading ??
      (config === 'WEST' ? 265 : 85);
    heading = normalizeAngle(heading);

    let targetX = rawX;
    let targetY = rawY;
    if (isGroundReport && gsKt < 45 && Math.abs(rawX) < 5500 && Math.abs(rawY) < 3000) {
      const snapped = snapPointToTaxiway(rawX, rawY, graph, 38);
      if (snapped) {
        targetX = rawX * 0.25 + snapped.x * 0.75;
        targetY = rawY * 0.25 + snapped.y * 0.75;
      }
    }

    const phase = inferFlightPhase(raw, targetX, targetY, heading, airport, config, prev);

    // Only compute ground path / runway assignment when genuinely operating on/for LFPG
    const isLocalCdgOp =
      phase !== 'OVERFLIGHT' &&
      (isGroundReport || (altFt < 7500 && Math.hypot(targetX, targetY) < 22000));

    const route = isLocalCdgOp && phase !== 'PARKED'
      ? predictGroundRoute(
          targetX,
          targetY,
          phase,
          carrier.terminalZone,
          airport,
          graph,
          config,
        )
      : { points: [], taxiwayNames: [], targetLabel: '', assignedRunway: '' };

    const trackCourse = typeof raw.track === 'number' ? raw.track : heading;
    const speedMps = gsKt * KNOTS_TO_MPS;
    const vx = Math.sin((trackCourse * Math.PI) / 180) * speedMps;
    const vy = -Math.cos((trackCourse * Math.PI) / 180) * speedMps;

    const justTouchedDown =
      prev &&
      !prev.onGround &&
      isGroundReport &&
      (prev.phase === 'FINAL' || phase === 'LANDING');

    const track: TrackedAircraft = {
      hex,
      callsign,
      registration,
      icaoType,
      typeDescription,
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
      onGround: isGroundReport,
      predictedPath: route.points,
      taxiwayRouteNames: route.taxiwayNames,
      routeTargetLabel: route.targetLabel,
      touchdownAtMs: justTouchedDown ? now : prev?.touchdownAtMs ?? 0,
      lastUpdatedMs: now,
      phaseSinceMs: prev && prev.phase === phase ? prev.phaseSinceMs : now,
      isDemo: false,
    };

    next.set(hex, track);
  }

  // Retain recently observed aircraft for STALE_GRACE_MS so brief ADS-B dropouts never vanish
  for (const [hex, prev] of existing.entries()) {
    if (seenInSnapshot.has(hex) || prev.isDemo) continue;
    if (now - prev.lastUpdatedMs <= STALE_GRACE_MS) {
      next.set(hex, prev);
    }
  }

  return next;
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
