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
// Retain observed aircraft across brief ADS-B/surface-radar blind spots
const STALE_GRACE_MS = 90_000;
const MAX_TRAIL_POINTS = 64;

export function altitudeFtToWorldY(altFt: number): number {
  const aglM = Math.max(0, altFt - 392) * 0.3048;
  if (aglM <= 760) return aglM;
  return 760 + Math.pow(aglM - 760, 0.78) * 1.35;
}

function computeTargetPitchDeg(
  phase: FlightPhase,
  onGround: boolean,
  gsKt: number,
  altFt: number,
  vrateFpm: number,
): number {
  if (onGround) {
    if (phase === 'TAKEOFF' && gsKt > 132) return 7.5;
    return 0;
  }
  const aglFt = Math.max(0, altFt - 392);
  if (phase === 'TAKEOFF') return 11;
  if (phase === 'CLIMB') return Math.max(4, Math.min(11, vrateFpm / 280));
  if (phase === 'FINAL') return aglFt < 120 ? 3.0 : -3.0;
  if (phase === 'APPROACH') return Math.max(-4.5, Math.min(2.5, vrateFpm / 360));
  return Math.max(-3, Math.min(4, vrateFpm / 450));
}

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
  payloadNowSec = Date.now() / 1000,
  qnhHpa: number | null = null,
): Map<string, TrackedAircraft> {
  const now = performance.now();
  const next = new Map<string, TrackedAircraft>();
  const seenInSnapshot = new Set<string>();

  for (const raw of rawList) {
    if (typeof raw.lat !== 'number' || typeof raw.lon !== 'number') continue;
    const isGroundReport =
      raw.alt_baro === 'ground' ||
      (typeof raw.alt_baro === 'number' && raw.alt_baro <= 430 && (raw.gs ?? 0) < 42);
    const maxSeenPos = isGroundReport ? 300 : 120;
    if ((raw.seen_pos ?? 0) > maxSeenPos) continue;

    const [rawX, rawY] = latLonToMeters(raw.lat, raw.lon, airport);
    if (Math.abs(rawX) > 48000 || Math.abs(rawY) > 42000) continue;
    // Exclude ground traffic at neighboring airports (Le Bourget ~10km, Orly ~34km)
    if (isGroundReport && Math.hypot(rawX, rawY) > 6200) continue;

    const hex = raw.hex.trim().toLowerCase();
    seenInSnapshot.add(hex);
    const prev = existing.get(hex);

    const incomingTsSec =
      raw.reportTsSec ?? payloadNowSec - (raw.seen_pos ?? raw.seen ?? 0);

    const callsign =
      (raw.flight ?? '').trim() ||
      (prev?.callsign && prev.callsign !== hex.toUpperCase() ? prev.callsign : '') ||
      raw.r ||
      hex.toUpperCase();
    const icaoType =
      (raw.t ?? '').trim().toUpperCase() ||
      (prev?.icaoType && prev.icaoType !== '—' ? prev.icaoType : '—');
    const registration =
      (raw.r ?? '').trim() ||
      (prev?.registration && prev.registration !== '—' ? prev.registration : '—');
    const typeDescription =
      (raw.desc ?? '').trim() ||
      (prev?.typeDescription &&
      prev.typeDescription !== '—' &&
      prev.typeDescription !== 'Appareil ADS-B'
        ? prev.typeDescription
        : icaoType !== '—'
          ? icaoType
          : 'Appareil ADS-B');
    const originIata = raw.origin || prev?.originIata;
    const destIata = raw.dest || prev?.destIata;
    const iataFlight = raw.iataFlight || prev?.iataFlight;

    const category = classifyAircraftType(
      icaoType === '—' ? '' : icaoType,
      raw.category,
      callsign,
      raw.airlineIcao,
    );
    const carrier = resolveCarrier(callsign, category, icaoType, raw.airlineIcao);

    // If report timestamp is NOT strictly newer than what we already hold, do not rewind position!
    if (prev && incomingTsSec <= prev.lastReportTsSec + 0.05) {
      next.set(hex, {
        ...prev,
        callsign,
        icaoType,
        registration,
        typeDescription,
        originIata,
        destIata,
        iataFlight,
        category,
        livery: carrier.livery !== 'neutral' ? carrier.livery : prev.livery,
        airlineName:
          carrier.livery !== 'neutral' || !prev.airlineName.startsWith('Indicatif')
            ? carrier.airlineName
            : prev.airlineName,
        lastUpdatedMs: Math.max(prev.lastUpdatedMs, now),
      });
      continue;
    }

    const rawAltBaro = typeof raw.alt_baro === 'number' ? raw.alt_baro : null;
    // Apply real QNH pressure-altitude correction below Transition Altitude (5000 ft)
    const qnhOffsetFt =
      qnhHpa != null && rawAltBaro != null && rawAltBaro < 5500
        ? Math.round((qnhHpa - 1013.25) * 27.3)
        : 0;
    const correctedAltFt =
      raw.alt_baro === 'ground'
        ? 392
        : rawAltBaro !== null
          ? Math.max(392, rawAltBaro + qnhOffsetFt)
          : prev?.altitudeFt ?? 392;
    const altFt = isGroundReport ? 392 : correctedAltFt;
    const gsKt = Math.max(0, raw.gs ?? prev?.groundSpeedKt ?? 0);
    const vrate = raw.baro_rate ?? raw.geom_rate ?? 0;

    let heading =
      raw.true_heading ??
      raw.mag_heading ??
      raw.track ??
      prev?.heading ??
      (config === 'WEST' ? 265 : 85);
    heading = normalizeAngle(heading);

    let candidateX = rawX;
    let candidateY = rawY;
    if (isGroundReport && gsKt < 38 && Math.abs(rawX) < 5500 && Math.abs(rawY) < 3000) {
      const snapped = snapPointToTaxiway(rawX, rawY, graph, 26);
      if (snapped) {
        // Apply gentle perpendicular alignment only so position never snaps backward along taxiway
        candidateX = rawX * 0.45 + snapped.x * 0.55;
        candidateY = rawY * 0.45 + snapped.y * 0.55;
      }
    }

    const phase = inferFlightPhase(raw, candidateX, candidateY, heading, airport, config, prev);

    const trackCourse = typeof raw.track === 'number' ? raw.track : heading;
    const speedMps = gsKt * KNOTS_TO_MPS;
    let vx = Math.sin((trackCourse * Math.PI) / 180) * speedMps;
    let vy = -Math.cos((trackCourse * Math.PI) / 180) * speedMps;

    let targetX = candidateX;
    let targetY = candidateY;

    // Monotonic forward-only guard: if dead-reckoning slightly overshot a newly received point
    // (or source switched between FR24 4-decimal grid and ADS-B), NEVER fly the plane backward!
    if (prev && prev.groundSpeedKt > 5 && phase !== 'PUSHBACK') {
      const hdgRad = (prev.heading * Math.PI) / 180;
      const ux = Math.sin(hdgRad);
      const uy = -Math.cos(hdgRad);
      const dx = candidateX - prev.x;
      const dy = candidateY - prev.y;
      const along = dx * ux + dy * uy;
      const cross = -dx * uy + dy * ux;

      if (along < -3 && along > -550) {
        // Hold forward longitudinal position at prev, allow gentle lateral alignment only
        targetX = prev.x - uy * cross * 0.45;
        targetY = prev.y + ux * cross * 0.45;
        vx *= 0.25;
        vy *= 0.25;
      }
    }

    const isLocalCdgOp =
      phase !== 'OVERFLIGHT' &&
      (isGroundReport || (altFt < 7500 && Math.hypot(targetX, targetY) < 22000));

    const route =
      isLocalCdgOp && phase !== 'PARKED'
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

    const justTouchedDown =
      prev &&
      !prev.onGround &&
      isGroundReport &&
      (prev.phase === 'FINAL' || phase === 'LANDING');

    let targetRollDeg = 0;
    if (!isGroundReport) {
      if (typeof raw.roll === 'number') {
        targetRollDeg = Math.max(-32, Math.min(32, raw.roll));
      } else if (prev) {
        const dtTs = Math.max(0.5, incomingTsSec - prev.lastReportTsSec);
        const dHdg = ((heading - prev.targetHeading + 540) % 360) - 180;
        targetRollDeg = Math.max(-25, Math.min(25, (dHdg / dtTs) * 2.1));
      }
    }
    const pitchDeg = computeTargetPitchDeg(phase, isGroundReport, gsKt, altFt, vrate);

    const trail: Array<[number, number, number]> = prev ? [...prev.trail] : [];
    const lastPt = trail[trail.length - 1];
    if (!lastPt || Math.hypot(targetX - lastPt[0], targetY - lastPt[1]) >= 26) {
      trail.push([targetX, targetY, altFt]);
      if (trail.length > MAX_TRAIL_POINTS) trail.shift();
    }

    const track: TrackedAircraft = {
      hex,
      callsign,
      iataFlight,
      originIata,
      destIata,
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
      rollDeg: prev ? prev.rollDeg : targetRollDeg,
      targetRollDeg,
      pitchDeg: prev ? prev.pitchDeg : pitchDeg,
      altitudeFt: prev ? prev.altitudeFt : altFt,
      targetAltitudeFt: altFt,
      groundSpeedKt: prev ? prev.groundSpeedKt : gsKt,
      targetGroundSpeedKt: gsKt,
      verticalRateFpm: vrate,
      onGround: isGroundReport,
      predictedPath: route.points,
      taxiwayRouteNames: route.taxiwayNames,
      routeTargetLabel: route.targetLabel,
      trail,
      squawk: raw.squawk || prev?.squawk,
      sourceLabel: (raw.source || prev?.sourceLabel || '').toUpperCase() || undefined,
      touchdownAtMs: justTouchedDown ? now : prev?.touchdownAtMs ?? 0,
      lastUpdatedMs: now,
      lastReportTsSec: incomingTsSec,
      phaseSinceMs: prev && prev.phase === phase ? prev.phaseSinceMs : now,
      isDemo: false,
    };

    next.set(hex, track);
  }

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
  _graph: TaxiwayGraph,
): void {
  const posAlpha = 1 - Math.exp(-dtSec * 3.4);
  const hdgAlpha = 1 - Math.exp(-dtSec * 4.5);
  const altAlpha = 1 - Math.exp(-dtSec * 3.0);
  const nowMs = performance.now();

  for (const t of tracks.values()) {
    const ageSec = (nowMs - t.lastUpdatedMs) / 1000;
    // Gently taper dead-reckoning after 0.9s so slow surface reports never overshoot & wait
    const drScale = ageSec < 0.9 ? 1 : Math.max(0, 1 - (ageSec - 0.9) / 1.4);
    if (drScale > 0 && t.groundSpeedKt > 1.5) {
      t.targetX += t.vx * drScale * dtSec;
      t.targetY += t.vy * drScale * dtSec;
    }

    const stepX = (t.targetX - t.x) * posAlpha;
    const stepY = (t.targetY - t.y) * posAlpha;

    // Never allow a non-pushback moving aircraft to step backward relative to its heading
    if (t.groundSpeedKt > 3 && t.phase !== 'PUSHBACK') {
      const rad = (t.heading * Math.PI) / 180;
      const ux = Math.sin(rad);
      const uy = -Math.cos(rad);
      const along = stepX * ux + stepY * uy;
      if (along < -0.05) {
        // Apply lateral component only
        t.x += stepX - along * ux;
        t.y += stepY - along * uy;
      } else {
        t.x += stepX;
        t.y += stepY;
      }
    } else {
      t.x += stepX;
      t.y += stepY;
    }

    t.heading = lerpAngle(t.heading, t.targetHeading, hdgAlpha);
    t.rollDeg += (t.targetRollDeg - t.rollDeg) * (1 - Math.exp(-dtSec * 2.8));
    const desiredPitch = computeTargetPitchDeg(
      t.phase,
      t.onGround,
      t.groundSpeedKt,
      t.altitudeFt,
      t.verticalRateFpm,
    );
    t.pitchDeg += (desiredPitch - t.pitchDeg) * (1 - Math.exp(-dtSec * 3.0));
    t.altitudeFt += (t.targetAltitudeFt - t.altitudeFt) * altAlpha;
    t.groundSpeedKt += (t.targetGroundSpeedKt - t.groundSpeedKt) * altAlpha;
  }
}

export { findTaxiPath, findNearestGraphNode };
