import type { AirportData, RunwaySpec } from '../types/airport';
import type {
  FlightPhase,
  RunwayConfigMode,
  TrackedAircraft,
} from '../types/traffic';
import { classifyAircraftType, resolveCarrier } from './airlineData';
import { lerpAngle, normalizeAngle } from './kinematics';
import {
  findNearestGraphNode,
  findTaxiPath,
  predictGroundRoute,
  type TaxiwayGraph,
} from './pathfinding';

const KNOTS_TO_MPS = 0.514444;

interface DemoSlotConfig {
  hex: string;
  callsign: string;
  registration: string;
  icaoType: string;
  desc: string;
  doublet: 'north' | 'south';
  initialKind: 'ARRIVAL_FINAL' | 'ARRIVAL_APP' | 'TAXI_OUT' | 'TAXI_IN' | 'PUSHBACK' | 'TAKEOFF' | 'PARKED';
  progressHint: number;
}

const DEMO_FLEET: DemoSlotConfig[] = [
  { hex: 'demo-afr011', callsign: 'AFR011', registration: 'F-HTYA', icaoType: 'A359', desc: 'AIRBUS A350-900', doublet: 'south', initialKind: 'ARRIVAL_FINAL', progressHint: 0.45 },
  { hex: 'demo-uae73', callsign: 'UAE73', registration: 'A6-EEU', icaoType: 'A388', desc: 'AIRBUS A380-800', doublet: 'north', initialKind: 'ARRIVAL_FINAL', progressHint: 0.72 },
  { hex: 'demo-afr128', callsign: 'AFR128', registration: 'F-GZNP', icaoType: 'B77W', desc: 'BOEING 777-300ER', doublet: 'south', initialKind: 'TAXI_OUT', progressHint: 0.35 },
  { hex: 'demo-fdx5012', callsign: 'FDX5012', registration: 'N886FD', icaoType: 'B77F', desc: 'BOEING 777F CARGO', doublet: 'south', initialKind: 'TAXI_OUT', progressHint: 0.68 },
  { hex: 'demo-ezy4312', callsign: 'EZY4312', registration: 'OE-LQC', icaoType: 'A320', desc: 'AIRBUS A320-200', doublet: 'north', initialKind: 'TAXI_OUT', progressHint: 0.25 },
  { hex: 'demo-tvf3108', callsign: 'TVF3108', registration: 'F-HTVN', icaoType: 'B738', desc: 'BOEING 737-800', doublet: 'south', initialKind: 'ARRIVAL_APP', progressHint: 0.2 },
  { hex: 'demo-dlh1034', callsign: 'DLH1034', registration: 'D-AINC', icaoType: 'A20N', desc: 'AIRBUS A320NEO', doublet: 'north', initialKind: 'TAXI_IN', progressHint: 0.4 },
  { hex: 'demo-baw318', callsign: 'BAW318', registration: 'G-EUYV', icaoType: 'A320', desc: 'AIRBUS A320-200', doublet: 'north', initialKind: 'PUSHBACK', progressHint: 0.3 },
  { hex: 'demo-dal263', callsign: 'DAL263', registration: 'N812NW', icaoType: 'A333', desc: 'AIRBUS A330-300', doublet: 'south', initialKind: 'TAKEOFF', progressHint: 0.15 },
  { hex: 'demo-ual57', callsign: 'UAL57', registration: 'N27901', icaoType: 'B788', desc: 'BOEING 787-8', doublet: 'north', initialKind: 'TAXI_OUT', progressHint: 0.52 },
  { hex: 'demo-aal45', callsign: 'AAL45', registration: 'N734AR', icaoType: 'B772', desc: 'BOEING 777-200ER', doublet: 'south', initialKind: 'TAXI_IN', progressHint: 0.55 },
  { hex: 'demo-qtr41', callsign: 'QTR41', registration: 'A7-ALH', icaoType: 'A359', desc: 'AIRBUS A350-900', doublet: 'north', initialKind: 'ARRIVAL_APP', progressHint: 0.35 },
  { hex: 'demo-ana216', callsign: 'ANA216', registration: 'JA895A', icaoType: 'B789', desc: 'BOEING 787-9', doublet: 'north', initialKind: 'PARKED', progressHint: 0.1 },
  { hex: 'demo-bcs214', callsign: 'BCS214', registration: 'G-DHLG', icaoType: 'B76F', desc: 'BOEING 767-300F', doublet: 'south', initialKind: 'TAXI_OUT', progressHint: 0.15 },
  { hex: 'demo-fpo381', callsign: 'FPO381', registration: 'F-GIXT', icaoType: 'B737', desc: 'BOEING 737-700 QC', doublet: 'south', initialKind: 'PARKED', progressHint: 0.4 },
  { hex: 'demo-hop1042', callsign: 'HOP1042', registration: 'F-HBLQ', icaoType: 'E190', desc: 'EMBRAER E190', doublet: 'north', initialKind: 'TAKEOFF', progressHint: 0.58 },
];

interface DemoAgent {
  cfg: DemoSlotConfig;
  waypoints: [number, number][];
  waypointIdx: number;
  timerSec: number;
  runway: RunwaySpec;
  takeoffRunway: RunwaySpec;
  landingRunway: RunwaySpec;
  runwayDistM: number;
  track: TrackedAircraft;
}

export class DemoTrafficEngine {
  private agents: DemoAgent[] = [];
  private airport: AirportData;
  private graph: TaxiwayGraph;
  private config: RunwayConfigMode;

  constructor(airport: AirportData, graph: TaxiwayGraph, config: RunwayConfigMode) {
    this.airport = airport;
    this.graph = graph;
    this.config = config;
    this.initFleet();
  }

  public setRunwayConfig(config: RunwayConfigMode) {
    if (this.config !== config) {
      this.config = config;
      this.initFleet();
    }
  }

  private getRunway(doublet: 'north' | 'south', role: 'landing' | 'takeoff'): RunwaySpec {
    return (
      this.airport.runways.find((r) => r.doublet === doublet && r.role === role) ??
      this.airport.runways.find((r) => r.role === role) ??
      this.airport.runways[0]
    );
  }

  private getRunwayEndpoints(rwy: RunwaySpec): {
    entryX: number;
    entryY: number;
    exitX: number;
    exitY: number;
    heading: number;
  } {
    if (this.config === 'WEST') {
      const displaced = rwy.displacedEastM || 0;
      const dx = rwy.start[0] - rwy.end[0];
      const dy = rwy.start[1] - rwy.end[1];
      const len = Math.hypot(dx, dy) || 1;
      return {
        entryX: rwy.end[0] + (dx / len) * Math.min(180, displaced * 0.2),
        entryY: rwy.end[1] + (dy / len) * Math.min(180, displaced * 0.2),
        exitX: rwy.start[0],
        exitY: rwy.start[1],
        heading: rwy.bearingWest,
      };
    }
    return {
      entryX: rwy.start[0] + 80,
      entryY: rwy.start[1],
      exitX: rwy.end[0],
      exitY: rwy.end[1],
      heading: rwy.bearingEast,
    };
  }

  private getTerminalNode(zone: string, seedIdx: number): number {
    const anchors = this.graph.zoneAnchors[zone];
    if (anchors && anchors.length > 0) {
      return anchors[seedIdx % anchors.length];
    }
    return findNearestGraphNode(900, 0, this.graph, true);
  }

  private buildTaxiWaypoints(
    startX: number,
    startY: number,
    goalX: number,
    goalY: number,
  ): { points: [number, number][]; names: string[] } {
    const sNode = findNearestGraphNode(startX, startY, this.graph, true);
    const gNode = findNearestGraphNode(goalX, goalY, this.graph, true);
    const res = findTaxiPath(sNode, gNode, this.graph);
    if (res.points.length >= 2) {
      return { points: res.points, names: res.taxiwayNames };
    }
    return {
      points: [
        [startX, startY],
        [goalX, goalY],
      ],
      names: ['A'],
    };
  }

  private initFleet() {
    this.agents = [];
    const now = performance.now();

    DEMO_FLEET.forEach((cfg, idx) => {
      const category = classifyAircraftType(cfg.icaoType, undefined, cfg.callsign);
      const carrier = resolveCarrier(cfg.callsign, category, cfg.icaoType);
      const landingRwy = this.getRunway(cfg.doublet, 'landing');
      const takeoffRwy = this.getRunway(cfg.doublet, 'takeoff');
      const landGeo = this.getRunwayEndpoints(landingRwy);
      const tkfGeo = this.getRunwayEndpoints(takeoffRwy);

      const termNodeIdx = this.getTerminalNode(carrier.terminalZone, idx);
      const termNode = this.graph.nodes[termNodeIdx] ?? { x: 800, y: 0 };

      let phase: FlightPhase = 'TAXI_OUT';
      let x = termNode.x;
      let y = termNode.y;
      let heading = tkfGeo.heading;
      let altFt = 392;
      let gsKt = 16;
      let vrate = 0;
      let onGround = true;
      let waypoints: [number, number][] = [];
      let waypointIdx = 0;
      let runwayDistM = 0;
      let assignedRwy =
        this.config === 'WEST' ? takeoffRwy.eastDesignator : takeoffRwy.westDesignator;

      if (cfg.initialKind === 'ARRIVAL_FINAL' || cfg.initialKind === 'ARRIVAL_APP') {
        phase = cfg.initialKind === 'ARRIVAL_FINAL' ? 'FINAL' : 'APPROACH';
        const distFromThresholdM =
          cfg.initialKind === 'ARRIVAL_FINAL'
            ? (1 - cfg.progressHint) * 4800 + 700
            : (1 - cfg.progressHint) * 6500 + 5200;
        const rad = (landGeo.heading * Math.PI) / 180;
        x = landGeo.entryX - Math.sin(rad) * distFromThresholdM;
        y = landGeo.entryY + Math.cos(rad) * distFromThresholdM;
        heading = landGeo.heading;
        altFt = Math.round(392 + distFromThresholdM * 0.172); // ~3 deg glideslope
        gsKt = cfg.initialKind === 'ARRIVAL_FINAL' ? 138 : 172;
        vrate = -720;
        onGround = false;
        assignedRwy =
          this.config === 'WEST' ? landingRwy.eastDesignator : landingRwy.westDesignator;
      } else if (cfg.initialKind === 'TAXI_OUT') {
        phase = 'TAXI_OUT';
        const res = this.buildTaxiWaypoints(
          termNode.x,
          termNode.y,
          tkfGeo.entryX,
          tkfGeo.entryY,
        );
        waypoints = res.points;
        waypointIdx = Math.min(
          Math.max(1, Math.floor(waypoints.length * cfg.progressHint)),
          Math.max(0, waypoints.length - 1),
        );
        const pt = waypoints[waypointIdx] ?? [termNode.x, termNode.y];
        const prevPt = waypoints[Math.max(0, waypointIdx - 1)] ?? pt;
        x = pt[0];
        y = pt[1];
        heading = normalizeAngle(
          (Math.atan2(pt[0] - prevPt[0], -(pt[1] - prevPt[1])) * 180) / Math.PI,
        );
        gsKt = 17;
      } else if (cfg.initialKind === 'TAXI_IN') {
        phase = 'TAXI_IN';
        assignedRwy =
          this.config === 'WEST' ? landingRwy.eastDesignator : landingRwy.westDesignator;
        const exitPointX = landGeo.entryX * 0.35 + landGeo.exitX * 0.65;
        const exitPointY = landGeo.entryY * 0.35 + landGeo.exitY * 0.65;
        const res = this.buildTaxiWaypoints(
          exitPointX,
          exitPointY,
          termNode.x,
          termNode.y,
        );
        waypoints = res.points;
        waypointIdx = Math.min(
          Math.max(1, Math.floor(waypoints.length * cfg.progressHint)),
          Math.max(0, waypoints.length - 1),
        );
        const pt = waypoints[waypointIdx] ?? [termNode.x, termNode.y];
        const prevPt = waypoints[Math.max(0, waypointIdx - 1)] ?? pt;
        x = pt[0];
        y = pt[1];
        heading = normalizeAngle(
          (Math.atan2(pt[0] - prevPt[0], -(pt[1] - prevPt[1])) * 180) / Math.PI,
        );
        gsKt = 16;
      } else if (cfg.initialKind === 'PUSHBACK') {
        phase = 'PUSHBACK';
        x = termNode.x;
        y = termNode.y;
        heading = tkfGeo.heading;
        gsKt = 3.5;
      } else if (cfg.initialKind === 'PARKED') {
        phase = 'PARKED';
        x = termNode.x;
        y = termNode.y;
        heading = idx % 2 === 0 ? 180 : 0;
        gsKt = 0;
      } else if (cfg.initialKind === 'TAKEOFF') {
        phase = 'TAKEOFF';
        runwayDistM = cfg.progressHint * 2400;
        const rad = (tkfGeo.heading * Math.PI) / 180;
        x = tkfGeo.entryX + Math.sin(rad) * runwayDistM;
        y = tkfGeo.entryY - Math.cos(rad) * runwayDistM;
        heading = tkfGeo.heading;
        gsKt = 45 + cfg.progressHint * 115;
        onGround = runwayDistM < 1900;
        altFt = onGround ? 392 : Math.round(392 + (runwayDistM - 1900) * 0.35);
        vrate = onGround ? 0 : 1900;
      }

      const route = predictGroundRoute(
        x,
        y,
        phase,
        carrier.terminalZone,
        this.airport,
        this.graph,
        this.config,
      );

      const track: TrackedAircraft = {
        hex: cfg.hex,
        callsign: cfg.callsign,
        registration: cfg.registration,
        icaoType: cfg.icaoType,
        typeDescription: cfg.desc,
        category,
        livery: carrier.livery,
        airlineName: carrier.airlineName,
        airlineIcao: carrier.airlineIcao,
        terminalZone: carrier.terminalZone,
        phase,
        assignedRunway: assignedRwy,
        x,
        y,
        targetX: x,
        targetY: y,
        vx: 0,
        vy: 0,
        heading,
        targetHeading: heading,
        rollDeg: 0,
        targetRollDeg: 0,
        pitchDeg: phase === 'FINAL' || phase === 'APPROACH' ? -3 : phase === 'TAKEOFF' ? 8 : 0,
        altitudeFt: altFt,
        targetAltitudeFt: altFt,
        groundSpeedKt: gsKt,
        targetGroundSpeedKt: gsKt,
        verticalRateFpm: vrate,
        onGround,
        predictedPath: waypoints.length > 0 ? waypoints.slice(waypointIdx) : route.points,
        taxiwayRouteNames: route.taxiwayNames,
        routeTargetLabel: route.targetLabel,
        trail: [[x, y, altFt]],
        sourceLabel: 'DEMO',
        touchdownAtMs: 0,
        lastUpdatedMs: now,
        lastReportTsSec: now / 1000,
        phaseSinceMs: now,
        isDemo: true,
      };

      this.agents.push({
        cfg,
        waypoints,
        waypointIdx,
        timerSec: idx * 2.3,
        runway: phase === 'FINAL' || phase === 'APPROACH' || phase === 'TAXI_IN' ? landingRwy : takeoffRwy,
        takeoffRunway: takeoffRwy,
        landingRunway: landingRwy,
        runwayDistM,
        track,
      });
    });
  }

  private transitionAgent(
    agent: DemoAgent,
    newPhase: FlightPhase,
  ) {
    const prev = agent.track.phase;
    if (prev === newPhase) return;
    agent.track.phase = newPhase;
    agent.track.phaseSinceMs = performance.now();
    agent.timerSec = 0;

    const route = predictGroundRoute(
      agent.track.x,
      agent.track.y,
      newPhase,
      agent.track.terminalZone,
      this.airport,
      this.graph,
      this.config,
    );
    agent.track.taxiwayRouteNames = route.taxiwayNames;
    agent.track.routeTargetLabel = route.targetLabel;
    if (newPhase === 'TAXI_OUT' || newPhase === 'TAXI_IN') {
      agent.track.predictedPath = agent.waypoints.slice(agent.waypointIdx);
    } else {
      agent.track.predictedPath = route.points;
    }
  }

  public step(
    dtSec: number,
  ): Map<string, TrackedAircraft> {
    const out = new Map<string, TrackedAircraft>();
    const now = performance.now();

    for (const agent of this.agents) {
      const t = agent.track;
      agent.timerSec += dtSec;

      const landGeo = this.getRunwayEndpoints(agent.landingRunway);
      const tkfGeo = this.getRunwayEndpoints(agent.takeoffRunway);

      switch (t.phase) {
        case 'PARKED': {
          t.groundSpeedKt = 0;
          t.onGround = true;
          t.altitudeFt = 392;
          if (agent.timerSec > 10) {
            this.transitionAgent(agent, 'PUSHBACK');
          }
          break;
        }

        case 'PUSHBACK': {
          t.groundSpeedKt = 3.5;
          t.onGround = true;
          const backRad = ((t.heading + 180) * Math.PI) / 180;
          t.x += Math.sin(backRad) * (3.5 * KNOTS_TO_MPS) * dtSec;
          t.y -= Math.cos(backRad) * (3.5 * KNOTS_TO_MPS) * dtSec;
          if (agent.timerSec > 7.5) {
            const res = this.buildTaxiWaypoints(t.x, t.y, tkfGeo.entryX, tkfGeo.entryY);
            agent.waypoints = res.points;
            agent.waypointIdx = 0;
            t.assignedRunway =
              this.config === 'WEST'
                ? agent.takeoffRunway.eastDesignator
                : agent.takeoffRunway.westDesignator;
            this.transitionAgent(agent, 'TAXI_OUT');
          }
          break;
        }

        case 'TAXI_OUT':
        case 'TAXI_IN': {
          t.onGround = true;
          t.altitudeFt = 392;
          t.groundSpeedKt = 17;
          const speedMps = 17 * KNOTS_TO_MPS;
          const pts = agent.waypoints;
          if (agent.waypointIdx < pts.length) {
            const target = pts[agent.waypointIdx];
            const dx = target[0] - t.x;
            const dy = target[1] - t.y;
            const dist = Math.hypot(dx, dy);
            if (dist < 14) {
              agent.waypointIdx += 1;
              t.predictedPath = pts.slice(agent.waypointIdx);
            } else {
              const targetHdg = normalizeAngle((Math.atan2(dx, -dy) * 180) / Math.PI);
              t.heading = lerpAngle(t.heading, targetHdg, 1 - Math.exp(-dtSec * 4.5));
              t.x += (dx / dist) * speedMps * dtSec;
              t.y += (dy / dist) * speedMps * dtSec;
            }
          } else if (t.phase === 'TAXI_OUT') {
            t.x = tkfGeo.entryX;
            t.y = tkfGeo.entryY;
            this.transitionAgent(agent, 'LINEUP');
          } else {
            this.transitionAgent(agent, 'PARKED');
          }
          break;
        }

        case 'LINEUP': {
          t.onGround = true;
          t.groundSpeedKt = 4;
          t.heading = lerpAngle(t.heading, tkfGeo.heading, 1 - Math.exp(-dtSec * 3.5));
          t.x += (tkfGeo.entryX - t.x) * (1 - Math.exp(-dtSec * 2));
          t.y += (tkfGeo.entryY - t.y) * (1 - Math.exp(-dtSec * 2));
          if (agent.timerSec > 4.2) {
            agent.runwayDistM = 0;
            this.transitionAgent(agent, 'TAKEOFF');
          }
          break;
        }

        case 'TAKEOFF': {
          t.heading = lerpAngle(t.heading, tkfGeo.heading, 1 - Math.exp(-dtSec * 5));
          const accelKtPerSec = 10.5;
          t.groundSpeedKt = Math.min(168, t.groundSpeedKt + accelKtPerSec * dtSec);
          const speedMps = t.groundSpeedKt * KNOTS_TO_MPS;
          const rad = (tkfGeo.heading * Math.PI) / 180;
          t.x += Math.sin(rad) * speedMps * dtSec;
          t.y -= Math.cos(rad) * speedMps * dtSec;
          agent.runwayDistM += speedMps * dtSec;
          if (t.groundSpeedKt > 142) {
            t.onGround = false;
            t.verticalRateFpm = 2200;
            t.altitudeFt += (2200 / 60) * dtSec;
          }
          if (t.altitudeFt > 1100) {
            this.transitionAgent(agent, 'CLIMB');
          }
          break;
        }

        case 'CLIMB': {
          t.onGround = false;
          t.groundSpeedKt = Math.min(245, t.groundSpeedKt + 8 * dtSec);
          t.verticalRateFpm = 2400;
          t.altitudeFt += (2400 / 60) * dtSec;
          const turnOffset = t.altitudeFt > 2200 ? (agent.cfg.doublet === 'north' ? 22 : -22) : 0;
          t.heading = lerpAngle(t.heading, tkfGeo.heading + turnOffset, 1 - Math.exp(-dtSec * 0.6));
          const rad = (t.heading * Math.PI) / 180;
          const speedMps = t.groundSpeedKt * KNOTS_TO_MPS;
          t.x += Math.sin(rad) * speedMps * dtSec;
          t.y -= Math.cos(rad) * speedMps * dtSec;
          if (Math.hypot(t.x, t.y) > 9500) {
            const arrRad = (landGeo.heading * Math.PI) / 180;
            const spawnDist = 8800;
            t.x = landGeo.entryX - Math.sin(arrRad) * spawnDist;
            t.y = landGeo.entryY + Math.cos(arrRad) * spawnDist;
            t.heading = landGeo.heading;
            t.altitudeFt = 2250;
            t.groundSpeedKt = 178;
            t.verticalRateFpm = -750;
            t.assignedRunway =
              this.config === 'WEST'
                ? agent.landingRunway.eastDesignator
                : agent.landingRunway.westDesignator;
            this.transitionAgent(agent, 'APPROACH');
          }
          break;
        }

        case 'APPROACH':
        case 'FINAL': {
          t.onGround = false;
          const dxThr = landGeo.entryX - t.x;
          const dyThr = landGeo.entryY - t.y;
          const distToThr = Math.hypot(dxThr, dyThr);
          const targetHdg = normalizeAngle((Math.atan2(dxThr, -dyThr) * 180) / Math.PI);
          t.heading = lerpAngle(t.heading, targetHdg, 1 - Math.exp(-dtSec * 3.0));
          t.groundSpeedKt = distToThr < 2500 ? 136 : 162;
          const speedMps = t.groundSpeedKt * KNOTS_TO_MPS;
          t.x += (dxThr / (distToThr || 1)) * speedMps * dtSec;
          t.y += (dyThr / (distToThr || 1)) * speedMps * dtSec;
          const desiredAlt = 392 + distToThr * 0.172;
          t.altitudeFt += (desiredAlt - t.altitudeFt) * (1 - Math.exp(-dtSec * 3));
          t.verticalRateFpm = -720;

          if (t.phase === 'APPROACH' && distToThr < 4200) {
            this.transitionAgent(agent, 'FINAL');
          }
          if (distToThr < 320) {
            t.touchdownAtMs = now;
            t.onGround = true;
            t.altitudeFt = 392;
            t.verticalRateFpm = 0;
            agent.runwayDistM = 0;
            this.transitionAgent(agent, 'LANDING');
          }
          break;
        }

        case 'LANDING': {
          t.onGround = true;
          t.altitudeFt = 392;
          t.verticalRateFpm = 0;
          t.heading = lerpAngle(t.heading, landGeo.heading, 1 - Math.exp(-dtSec * 5));
          t.groundSpeedKt = Math.max(22, t.groundSpeedKt - 18 * dtSec);
          const speedMps = t.groundSpeedKt * KNOTS_TO_MPS;
          const rad = (landGeo.heading * Math.PI) / 180;
          t.x += Math.sin(rad) * speedMps * dtSec;
          t.y -= Math.cos(rad) * speedMps * dtSec;
          agent.runwayDistM += speedMps * dtSec;
          if (t.groundSpeedKt <= 26 || agent.runwayDistM > 1650) {
            const termIdx = this.getTerminalNode(t.terminalZone, Math.floor(Math.random() * 6));
            const termNode = this.graph.nodes[termIdx] ?? { x: 800, y: 0 };
            const res = this.buildTaxiWaypoints(t.x, t.y, termNode.x, termNode.y);
            agent.waypoints = res.points;
            agent.waypointIdx = 0;
            this.transitionAgent(agent, 'TAXI_IN');
          }
          break;
        }
      }

      t.targetX = t.x;
      t.targetY = t.y;
      t.targetHeading = t.heading;
      t.targetAltitudeFt = t.altitudeFt;
      t.targetGroundSpeedKt = t.groundSpeedKt;
      t.pitchDeg =
        t.phase === 'TAKEOFF' && !t.onGround
          ? 11
          : t.phase === 'CLIMB'
            ? 8.5
            : t.phase === 'FINAL' || t.phase === 'APPROACH'
              ? -3
              : 0;
      t.rollDeg = t.phase === 'CLIMB' && t.altitudeFt > 2200 ? (agent.cfg.doublet === 'north' ? 16 : -16) : 0;
      const lastTrail = t.trail[t.trail.length - 1];
      if (!lastTrail || Math.hypot(t.x - lastTrail[0], t.y - lastTrail[1]) >= 45) {
        t.trail.push([t.x, t.y, t.altitudeFt]);
        if (t.trail.length > 64) t.trail.shift();
      }
      t.lastUpdatedMs = now;
      out.set(t.hex, t);
    }

    return out;
  }
}
