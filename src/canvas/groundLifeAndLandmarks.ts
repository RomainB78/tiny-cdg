import { Circle, Container, Graphics } from 'pixi.js';
import type { AirportData } from '../types/airport';
import type { TrackedAircraft } from '../types/traffic';
import { findNearestGraphNode, findTaxiPath, type TaxiwayGraph } from '../lib/pathfinding';
import { lerpAngle, normalizeAngle } from '../lib/kinematics';

interface GroundVehicle {
  kind: 'followme' | 'deice';
  waypoints: [number, number][];
  wpIdx: number;
  x: number;
  y: number;
  heading: number;
  speedMps: number;
  graphic: Graphics;
}

interface SpotterAgent {
  x: number;
  y: number;
  heading: number;
  graphic: Graphics;
}

export class GroundLifeManager {
  public readonly container = new Container();
  private vehicles: GroundVehicle[] = [];
  private spotters: SpotterAgent[] = [];
  private concordeGroup = new Container();
  private concordeRing = new Graphics();
  private concordeX = 0;
  private concordeY = 0;
  private deiceVisible = false;

  constructor(
    airport: AirportData,
    graph: TaxiwayGraph,
    onSelectConcorde: () => void,
  ) {
    this.buildConcorde(airport, onSelectConcorde);
    this.buildSpotters(airport);
    this.buildVehicles(graph);
  }

  private buildConcorde(airport: AirportData, onSelectConcorde: () => void) {
    const c = airport.landmarks.concorde;
    this.concordeX = c.x;
    this.concordeY = c.y;
    this.concordeGroup.x = c.x;
    this.concordeGroup.y = c.y;
    this.concordeGroup.eventMode = 'static';
    this.concordeGroup.cursor = 'pointer';
    this.concordeGroup.hitArea = new Circle(0, 0, 46);
    this.concordeGroup.on('pointertap', (e) => {
      e.stopPropagation();
      onSelectConcorde();
    });

    // Plinth shadow & pedestal
    const plinth = new Graphics();
    plinth
      .circle(0, 0, 38)
      .fill({ color: 0xcbd5e1, alpha: 0.45 })
      .circle(0, 0, 32)
      .stroke({ color: 0x64748b, width: 1.5, alpha: 0.7 })
      .circle(0, 0, 12)
      .fill({ color: 0x94a3b8 });

    // Iconic ogival delta Concorde F-BVFF silhouette (length ~62m, span ~25.6m)
    const airframe = new Graphics();
    airframe.rotation = (38 * Math.PI) / 180;
    // Delta wing
    airframe
      .moveTo(0, -14)
      .lineTo(-14, 15)
      .lineTo(-13, 21)
      .lineTo(0, 19)
      .lineTo(13, 21)
      .lineTo(14, 15)
      .closePath()
      .fill({ color: 0xf8fafc })
      .stroke({ color: 0x334155, width: 0.9 });

    // Long slender supersonic fuselage + droop snoot nose
    airframe
      .moveTo(0, -32)
      .lineTo(2.4, -12)
      .lineTo(2.4, 24)
      .lineTo(0, 29)
      .lineTo(-2.4, 24)
      .lineTo(-2.4, -12)
      .closePath()
      .fill({ color: 0xffffff })
      .stroke({ color: 0x1e293b, width: 0.8 });

    // Air France tail stripe on Concorde F-BVFF
    airframe
      .rect(-0.8, 17, 1.6, 10)
      .fill({ color: 0x002157 })
      .rect(-0.8, 22, 1.6, 3)
      .fill({ color: 0xed2939 });

    // Selection ring
    this.concordeRing
      .circle(0, 0, 44)
      .stroke({ color: 0xf59e0b, width: 2.2, alpha: 0.9 });
    this.concordeRing.visible = false;

    this.concordeGroup.addChild(plinth, airframe, this.concordeRing);
    this.container.addChild(this.concordeGroup);
  }

  private buildSpotters(airport: AirportData) {
    for (const sp of airport.landmarks.spotters) {
      const g = new Graphics();
      // Small wooden/grass spotter platform + tiny tripod camera + spotter
      g.circle(0, 0, 16)
        .fill({ color: 0x9ca3af, alpha: 0.35 })
        .stroke({ color: 0x475569, width: 1, alpha: 0.6 })
        // Camera lens pointing North (-Y)
        .rect(-2, -13, 4, 9)
        .fill({ color: 0x0f172a })
        // Spotter jacket
        .circle(0, -1, 5.5)
        .fill({ color: 0xf97316 })
        .circle(0, -3, 3.2)
        .fill({ color: 0x1e293b });
      g.x = sp.x;
      g.y = sp.y;
      this.spotters.push({ x: sp.x, y: sp.y, heading: 200, graphic: g });
      this.container.addChild(g);
    }
  }

  private buildVehicles(graph: TaxiwayGraph) {
    const loops: Array<{ kind: 'followme' | 'deice'; start: [number, number]; end: [number, number] }> = [
      { kind: 'followme', start: [-600, -450], end: [2100, -250] },
      { kind: 'followme', start: [650, 220], end: [2800, 180] },
      { kind: 'deice', start: [1450, 320], end: [1750, 450] },
      { kind: 'deice', start: [1200, -1080], end: [1480, -1080] },
    ];

    for (const cfg of loops) {
      const sNode = findNearestGraphNode(cfg.start[0], cfg.start[1], graph, true);
      const gNode = findNearestGraphNode(cfg.end[0], cfg.end[1], graph, true);
      const res = findTaxiPath(sNode, gNode, graph);
      const waypoints: [number, number][] =
        res.points.length >= 2
          ? [...res.points, ...[...res.points].reverse().slice(1)]
          : [cfg.start, cfg.end];

      const g = new Graphics();
      const bodyColor = cfg.kind === 'followme' ? 0xfacc15 : 0x38bdf8;
      g.roundRect(-2.6, -5.2, 5.2, 10.4, 1.3)
        .fill({ color: bodyColor })
        .stroke({ color: 0x0f172a, width: 0.7 })
        .rect(-2.1, -3.4, 4.2, 2.2)
        .fill({ color: 0x1e293b })
        .rect(-1.8, 0.2, 3.6, 1.8)
        .fill({ color: 0xf97316 });

      const p0 = waypoints[0];
      g.x = p0[0];
      g.y = p0[1];
      this.vehicles.push({
        kind: cfg.kind,
        waypoints,
        wpIdx: 1 % waypoints.length,
        x: p0[0],
        y: p0[1],
        heading: 90,
        speedMps: cfg.kind === 'followme' ? 9.5 : 4.8,
        graphic: g,
      });
      this.container.addChild(g);
    }
  }

  public update(
    dtSec: number,
    tempC: number,
    worldScale: number,
    concordeSelected: boolean,
    tracks: Map<string, TrackedAircraft>,
    nowMs: number,
  ) {
    this.deiceVisible = tempC <= 3;

    // Keep Concorde & spotters readable across zoom levels
    const landmarkScale = Math.min(2.2, Math.max(1, 10 / Math.max(0.04, worldScale * 40)));
    this.concordeGroup.scale.set(landmarkScale);
    this.concordeRing.visible = concordeSelected;
    if (concordeSelected) {
      this.concordeRing.scale.set(1 + Math.sin(nowMs * 0.005) * 0.05);
    }

    // Update Follow-Me and De-icing vehicles
    for (const v of this.vehicles) {
      v.graphic.visible = v.kind === 'followme' || this.deiceVisible;
      if (!v.graphic.visible) continue;

      const target = v.waypoints[v.wpIdx];
      const dx = target[0] - v.x;
      const dy = target[1] - v.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 10) {
        v.wpIdx = (v.wpIdx + 1) % v.waypoints.length;
      } else {
        const targetHdg = normalizeAngle((Math.atan2(dx, -dy) * 180) / Math.PI);
        v.heading = lerpAngle(v.heading, targetHdg, 1 - Math.exp(-dtSec * 4));
        v.x += (dx / dist) * v.speedMps * dtSec;
        v.y += (dy / dist) * v.speedMps * dtSec;
      }
      v.graphic.x = v.x;
      v.graphic.y = v.y;
      v.graphic.rotation = (v.heading * Math.PI) / 180;
      const vScale = Math.min(2.4, Math.max(1, 5 / Math.max(0.05, worldScale * 15)));
      v.graphic.scale.set(vScale);
    }

    // Pivot miniature planespotters toward the closest moving/heavy aircraft!
    for (const sp of this.spotters) {
      let bestScore = Infinity;
      let targetAngle = sp.heading;
      for (const ac of tracks.values()) {
        if (ac.phase === 'PARKED') continue;
        const d = Math.hypot(ac.x - sp.x, ac.y - sp.y);
        const weight = ac.category === 'A380' || ac.category === 'WIDE_LONG' ? 0.55 : 1.0;
        if (d * weight < bestScore) {
          bestScore = d * weight;
          targetAngle = normalizeAngle((Math.atan2(ac.x - sp.x, -(ac.y - sp.y)) * 180) / Math.PI);
        }
      }
      sp.heading = lerpAngle(sp.heading, targetAngle, 1 - Math.exp(-dtSec * 2.5));
      sp.graphic.rotation = (sp.heading * Math.PI) / 180;
      sp.graphic.scale.set(Math.min(2.2, Math.max(1, 0.28 / Math.max(0.04, worldScale))));
    }
  }

  public getConcordeWorldPos(): { x: number; y: number } {
    return { x: this.concordeX, y: this.concordeY };
  }
}
