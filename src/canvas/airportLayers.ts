import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { AirportData, BuildingPoly, RunwaySpec } from '../types/airport';
import type { RunwayConfigMode } from '../types/traffic';
import { interpolatePalette } from './palette';

function flattenPoints(pts: [number, number][]): number[] {
  const out: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    out.push(pts[i][0], pts[i][1]);
  }
  return out;
}

function drawPolyWithHoles(
  g: Graphics,
  pts: [number, number][],
  holes: [number, number][][],
  fillColor = 0xffffff,
  alpha = 1,
) {
  if (pts.length < 3) return;
  g.poly(flattenPoints(pts)).fill({ color: fillColor, alpha });
  if (holes && holes.length > 0) {
    for (const h of holes) {
      if (h.length >= 3) {
        g.poly(flattenPoints(h)).cut();
      }
    }
  }
}

export class AirportSceneLayers {
  public readonly container = new Container();

  private grassG = new Graphics();
  private waterG = new Graphics();
  private motorwayG = new Graphics();
  private motorwayTunnelG = new Graphics();
  private apronG = new Graphics();
  private apronBorderG = new Graphics();
  private taxiwayG = new Graphics();
  private taxiwayLineG = new Graphics();
  private bridgeShadowG = new Graphics();
  private bridgeDeckG = new Graphics();
  private runwayShoulderG = new Graphics();
  private runwayG = new Graphics();
  private runwayMarkingsG = new Graphics();
  private runwayTextContainer = new Container();

  private buildingShadowG = new Graphics();
  private buildingSideG = new Graphics();
  private buildingRoofG = new Graphics();
  private terminalSideG = new Graphics();
  private terminalRoofG = new Graphics();
  private terminalGlassG = new Graphics();
  private cargoSideG = new Graphics();
  private cargoRoofG = new Graphics();
  private towerBaseG = new Graphics();
  private towerGlassG = new Graphics();

  // Dynamic night/config lighting layers
  private staticLightsG = new Graphics();
  private dynamicBeaconsG = new Graphics();
  private zoneLabelsContainer = new Container();

  private airport: AirportData;
  private builtConfig: RunwayConfigMode | null = null;
  private lastNightMix = -1;

  constructor(airport: AirportData, initialConfig: RunwayConfigMode) {
    this.airport = airport;
    this.container.sortableChildren = true;

    this.grassG.zIndex = 1;
    this.waterG.zIndex = 1.5;
    this.motorwayG.zIndex = 2;
    this.motorwayTunnelG.zIndex = 2.2;
    this.apronG.zIndex = 3;
    this.apronBorderG.zIndex = 3.1;
    this.taxiwayG.zIndex = 4;
    this.taxiwayLineG.zIndex = 4.2;
    this.bridgeShadowG.zIndex = 4.4;
    this.bridgeDeckG.zIndex = 4.6;
    this.runwayShoulderG.zIndex = 5;
    this.runwayG.zIndex = 5.2;
    this.runwayMarkingsG.zIndex = 5.4;
    this.runwayTextContainer.zIndex = 5.5;
    this.staticLightsG.zIndex = 6;
    this.dynamicBeaconsG.zIndex = 6.2;

    this.buildingShadowG.zIndex = 10;
    this.buildingSideG.zIndex = 11;
    this.buildingRoofG.zIndex = 11.2;
    this.cargoSideG.zIndex = 11.4;
    this.cargoRoofG.zIndex = 11.6;
    this.terminalSideG.zIndex = 12;
    this.terminalRoofG.zIndex = 12.2;
    this.terminalGlassG.zIndex = 12.4;
    this.towerBaseG.zIndex = 13;
    this.towerGlassG.zIndex = 13.2;
    this.zoneLabelsContainer.zIndex = 14;

    this.container.addChild(
      this.grassG,
      this.waterG,
      this.motorwayG,
      this.motorwayTunnelG,
      this.apronG,
      this.apronBorderG,
      this.taxiwayG,
      this.taxiwayLineG,
      this.bridgeShadowG,
      this.bridgeDeckG,
      this.runwayShoulderG,
      this.runwayG,
      this.runwayMarkingsG,
      this.runwayTextContainer,
      this.staticLightsG,
      this.dynamicBeaconsG,
      this.buildingShadowG,
      this.buildingSideG,
      this.buildingRoofG,
      this.cargoSideG,
      this.cargoRoofG,
      this.terminalSideG,
      this.terminalRoofG,
      this.terminalGlassG,
      this.towerBaseG,
      this.towerGlassG,
      this.zoneLabelsContainer,
    );

    this.bakeStaticGeometry();
    this.rebuildConfigLights(initialConfig);
    this.updateLighting(0.2, 200);
  }

  private bakeStaticGeometry() {
    const a = this.airport;

    // 1. Airfield grass & water basins
    for (const p of a.grass) {
      if (p.points.length >= 3) {
        this.grassG.poly(flattenPoints(p.points)).fill({ color: 0xffffff });
      }
    }
    for (const w of a.water) {
      if (w.points.length >= 3) {
        this.waterG.poly(flattenPoints(w.points)).fill({ color: 0xffffff });
      }
    }

    // 2. Autoroute A1 & access motorways (rendered beneath taxiways & aircraft bridges)
    for (const m of a.motorways) {
      if (m.points.length < 2) continue;
      const w = m.kind === 'motorway' ? 18 : 10;
      const targetG = m.tunnel ? this.motorwayTunnelG : this.motorwayG;
      targetG.moveTo(m.points[0][0], m.points[0][1]);
      for (let i = 1; i < m.points.length; i++) {
        targetG.lineTo(m.points[i][0], m.points[i][1]);
      }
      targetG.stroke({
        color: 0xffffff,
        width: w,
        cap: 'round',
        join: 'round',
        alpha: m.tunnel ? 0.45 : 0.85,
      });

      // Subtle bridge deck footprint above sunken A1 tunnels
      if (m.tunnel && m.kind === 'motorway') {
        const p0 = m.points[0];
        const p1 = m.points[m.points.length - 1];
        const mx = (p0[0] + p1[0]) * 0.5;
        const my = (p0[1] + p1[1]) * 0.5;
        this.bridgeShadowG
          .rect(mx - 28, my - 22, 56, 44)
          .fill({ color: 0xffffff, alpha: 0.25 });
      }
    }

    // 3. Aprons
    for (const ap of a.aprons) {
      drawPolyWithHoles(this.apronG, ap.points, ap.holes, 0xffffff, 1);
      if (ap.points.length >= 3) {
        this.apronBorderG
          .poly(flattenPoints(ap.points))
          .stroke({ color: 0xffffff, width: 2.2, alpha: 0.8 });
      }
    }

    // 4. Taxiways & yellow centerlines
    for (const tw of a.taxiways) {
      if (tw.points.length < 2) continue;
      const gTarget = tw.bridge ? this.bridgeDeckG : this.taxiwayG;
      gTarget.moveTo(tw.points[0][0], tw.points[0][1]);
      for (let i = 1; i < tw.points.length; i++) {
        gTarget.lineTo(tw.points[i][0], tw.points[i][1]);
      }
      gTarget.stroke({
        color: 0xffffff,
        width: tw.width,
        cap: 'round',
        join: 'round',
      });

      if (tw.bridge) {
        this.bridgeShadowG.moveTo(tw.points[0][0] + 4, tw.points[0][1] + 5);
        for (let i = 1; i < tw.points.length; i++) {
          this.bridgeShadowG.lineTo(tw.points[i][0] + 4, tw.points[i][1] + 5);
        }
        this.bridgeShadowG.stroke({
          color: 0xffffff,
          width: tw.width + 8,
          cap: 'butt',
          alpha: 0.45,
        });
      }

      // Centerline
      this.taxiwayLineG.moveTo(tw.points[0][0], tw.points[0][1]);
      for (let i = 1; i < tw.points.length; i++) {
        this.taxiwayLineG.lineTo(tw.points[i][0], tw.points[i][1]);
      }
      this.taxiwayLineG.stroke({
        color: 0xffffff,
        width: tw.kind === 'taxiway' ? 1.6 : 1.0,
        alpha: tw.kind === 'taxiway' ? 0.82 : 0.48,
      });
    }

    // 5. Runways & authentic LFPG markings
    for (const rwy of a.runways) {
      this.drawRunway(rwy);
    }

    // 6. Buildings (2.5D architectural extrusion + drop shadow)
    for (const b of a.buildings) {
      this.drawBuilding(b);
    }

    // 7. Subtle architectural terminal labels
    this.buildTerminalLabels();
  }

  private drawRunway(rwy: RunwaySpec) {
    const dx = rwy.end[0] - rwy.start[0];
    const dy = rwy.end[1] - rwy.start[1];
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;

    // Runway shoulder & main asphalt
    this.runwayShoulderG
      .moveTo(rwy.start[0] - ux * 20, rwy.start[1] - uy * 20)
      .lineTo(rwy.end[0] + ux * 20, rwy.end[1] + uy * 20)
      .stroke({ color: 0xffffff, width: rwy.width + 12, cap: 'butt' });

    this.runwayG
      .moveTo(rwy.start[0], rwy.start[1])
      .lineTo(rwy.end[0], rwy.end[1])
      .stroke({ color: 0xffffff, width: rwy.width, cap: 'butt' });

    const m = this.runwayMarkingsG;
    const halfW = rwy.width * 0.5;

    // Edge stripes
    for (const side of [-1, 1]) {
      const ox = nx * (halfW - 1.8) * side;
      const oy = ny * (halfW - 1.8) * side;
      m.moveTo(rwy.start[0] + ox, rwy.start[1] + oy)
        .lineTo(rwy.end[0] + ox, rwy.end[1] + oy)
        .stroke({ color: 0xf8fafc, width: 1.2, alpha: 0.78 });
    }

    // Displaced threshold markings (East end of 27L & 26R)
    const dispE = rwy.displacedEastM || 0;
    const thrEastDistFromStart = len - dispE;
    if (dispE > 50) {
      // Chevrons/arrows along displaced portion
      for (let d = thrEastDistFromStart + 90; d < len - 40; d += 120) {
        const ax = rwy.start[0] + ux * d;
        const ay = rwy.start[1] + uy * d;
        m.moveTo(ax - ux * 22, ay - uy * 22)
          .lineTo(ax - ux * 4, ay - uy * 4)
          .stroke({ color: 0xf8fafc, width: 2.2, alpha: 0.8 })
          .moveTo(ax - ux * 12 + nx * 7, ay - uy * 12 + ny * 7)
          .lineTo(ax - ux * 2, ay - uy * 2)
          .lineTo(ax - ux * 12 - nx * 7, ay - uy * 12 - ny * 7)
          .stroke({ color: 0xf8fafc, width: 2.0, alpha: 0.8 });
      }
    }

    // Threshold piano keys (West threshold & East threshold)
    const drawThresholdKeys = (distAlong: number, dirSign: number) => {
      const barCount = rwy.width >= 55 ? 12 : 8;
      const span = rwy.width - 10;
      for (let i = 0; i < barCount; i++) {
        const frac = (i + 0.5) / barCount - 0.5;
        if (Math.abs(frac) < 0.06) continue;
        const offset = frac * span;
        const bx = rwy.start[0] + ux * (distAlong + dirSign * 14) + nx * offset;
        const by = rwy.start[1] + uy * (distAlong + dirSign * 14) + ny * offset;
        m.moveTo(bx, by)
          .lineTo(bx + ux * dirSign * 30, by + uy * dirSign * 30)
          .stroke({ color: 0xf8fafc, width: 2.1, alpha: 0.9 });
      }
      // Threshold bar
      m.moveTo(
        rwy.start[0] + ux * distAlong - nx * (halfW - 2),
        rwy.start[1] + uy * distAlong - ny * (halfW - 2),
      )
        .lineTo(
          rwy.start[0] + ux * distAlong + nx * (halfW - 2),
          rwy.start[1] + uy * distAlong + ny * (halfW - 2),
        )
        .stroke({ color: 0xf8fafc, width: 2.5, alpha: 0.92 });
    };

    drawThresholdKeys(18, 1);
    drawThresholdKeys(thrEastDistFromStart - 18, -1);

    // Aiming point markers (300m after threshold)
    const drawAimingPoints = (distAlong: number) => {
      const px = rwy.start[0] + ux * distAlong;
      const py = rwy.start[1] + uy * distAlong;
      for (const side of [-1, 1]) {
        const ox = nx * (rwy.width * 0.24) * side;
        const oy = ny * (rwy.width * 0.24) * side;
        m.moveTo(px + ox, py + oy)
          .lineTo(px + ox + ux * 46, py + oy + uy * 46)
          .stroke({ color: 0xf8fafc, width: 6.5, alpha: 0.85 });
      }
    };
    drawAimingPoints(310);
    drawAimingPoints(thrEastDistFromStart - 356);

    // Dashed centerline
    for (let d = 140; d < thrEastDistFromStart - 120; d += 55) {
      m.moveTo(rwy.start[0] + ux * d, rwy.start[1] + uy * d)
        .lineTo(rwy.start[0] + ux * (d + 28), rwy.start[1] + uy * (d + 28))
        .stroke({ color: 0xf8fafc, width: 1.8, alpha: 0.85 });
    }

    // Runway numbers (09L / 27R etc.)
    const numStyle = new TextStyle({
      fontFamily: 'JetBrains Mono, monospace',
      fontSize: 22,
      fontWeight: '700',
      fill: 0xf8fafc,
      letterSpacing: 1,
    });

    const tWest = new Text({ text: rwy.westDesignator, style: numStyle });
    tWest.anchor.set(0.5);
    tWest.x = rwy.start[0] + ux * 85;
    tWest.y = rwy.start[1] + uy * 85;
    tWest.rotation = (rwy.bearingEast * Math.PI) / 180;
    tWest.alpha = 0.88;

    const tEast = new Text({ text: rwy.eastDesignator, style: numStyle });
    tEast.anchor.set(0.5);
    tEast.x = rwy.start[0] + ux * (thrEastDistFromStart - 85);
    tEast.y = rwy.start[1] + uy * (thrEastDistFromStart - 85);
    tEast.rotation = (rwy.bearingWest * Math.PI) / 180;
    tEast.alpha = 0.88;

    this.runwayTextContainer.addChild(tWest, tEast);
  }

  private drawBuilding(b: BuildingPoly) {
    if (b.points.length < 3) return;
    const ext = Math.max(4, b.height * 0.55);

    // Shadow footprint (shifted globally at runtime by sun angle)
    drawPolyWithHoles(this.buildingShadowG, b.points, b.holes, 0x0f172a, 1);

    // 2.5D architectural side extrusion (+ext downward-right)
    const sidePts: [number, number][] = b.points.map(([x, y]) => [x + ext * 0.45, y + ext * 0.85]);

    if (b.category === 't1' || b.category === 't1_sat' || b.category === 't2' || b.category === 't3') {
      drawPolyWithHoles(this.terminalSideG, sidePts, b.holes, 0xffffff, 1);
      drawPolyWithHoles(this.terminalRoofG, b.points, b.holes, 0xffffff, 1);
      // Warm/cool architectural glass concourse outline
      this.terminalGlassG
        .poly(flattenPoints(b.points))
        .stroke({ color: 0xffffff, width: 2.2, alpha: 0.72 });
      for (const h of b.holes) {
        if (h.length >= 3) {
          this.terminalGlassG
            .poly(flattenPoints(h))
            .stroke({ color: 0xffffff, width: 1.8, alpha: 0.6 });
        }
      }
    } else if (b.category === 'tower') {
      drawPolyWithHoles(this.towerBaseG, sidePts, b.holes, 0xffffff, 1);
      drawPolyWithHoles(this.towerGlassG, b.points, b.holes, 0xffffff, 1);
      this.towerGlassG
        .poly(flattenPoints(b.points))
        .stroke({ color: 0xffffff, width: 2.5, alpha: 0.95 });
    } else if (b.category === 'cargo') {
      drawPolyWithHoles(this.cargoSideG, sidePts, b.holes, 0xffffff, 1);
      drawPolyWithHoles(this.cargoRoofG, b.points, b.holes, 0xffffff, 1);
    } else {
      drawPolyWithHoles(this.buildingSideG, sidePts, b.holes, 0xffffff, 1);
      drawPolyWithHoles(this.buildingRoofG, b.points, b.holes, 0xffffff, 1);
    }
  }

  private buildTerminalLabels() {
    const labels: Array<{ text: string; x: number; y: number }> = [
      { text: 'TERMINAL 1', x: -805, y: -495 },
      { text: 'TERMINAL 3', x: 105, y: -510 },
      { text: '2A', x: 640, y: 180 },
      { text: '2B', x: 640, y: -90 },
      { text: '2C', x: 1120, y: 180 },
      { text: '2D', x: 1120, y: -90 },
      { text: '2E · K/L/M', x: 1920, y: 210 },
      { text: '2F', x: 1860, y: -110 },
      { text: '2G', x: 3180, y: 85 },
      { text: 'CARGO · FEDEX', x: -240, y: 580 },
    ];

    const style = new TextStyle({
      fontFamily: 'Plus Jakarta Sans, sans-serif',
      fontSize: 26,
      fontWeight: '700',
      fill: 0x475569,
      letterSpacing: 3,
    });

    for (const item of labels) {
      const t = new Text({ text: item.text, style });
      t.anchor.set(0.5);
      t.x = item.x;
      t.y = item.y;
      t.alpha = 0.72;
      this.zoneLabelsContainer.addChild(t);
    }
  }

  public rebuildConfigLights(config: RunwayConfigMode) {
    if (this.builtConfig === config) return;
    this.builtConfig = config;

    const g = this.staticLightsG;
    g.clear();

    // 1. Taxiway green centerline lights along main taxiways
    for (const tw of this.airport.taxiways) {
      if (tw.kind !== 'taxiway' || tw.points.length < 2) continue;
      for (let i = 0; i < tw.points.length - 1; i++) {
        const [x0, y0] = tw.points[i];
        const [x1, y1] = tw.points[i + 1];
        const segLen = Math.hypot(x1 - x0, y1 - y0);
        const step = 38;
        const steps = Math.max(1, Math.floor(segLen / step));
        for (let s = 0; s <= steps; s++) {
          const frac = s / steps;
          g.circle(x0 + (x1 - x0) * frac, y0 + (y1 - y0) * frac, 1.35).fill({
            color: 0x22c55e,
            alpha: 0.72,
          });
        }
      }
    }

    // 2. Runway lighting (edge lights, thresholds, PAPI, approach lights)
    for (const rwy of this.airport.runways) {
      const dx = rwy.end[0] - rwy.start[0];
      const dy = rwy.end[1] - rwy.start[1];
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;
      const halfW = rwy.width * 0.5 + 1.5;

      // Edge lights every 60m
      for (let d = 0; d <= len; d += 60) {
        const px = rwy.start[0] + ux * d;
        const py = rwy.start[1] + uy * d;
        const isCaution =
          config === 'WEST' ? d < 600 : d > len - 600;
        const color = isCaution ? 0xfbbf24 : 0xfef9c3;
        g.circle(px + nx * halfW, py + ny * halfW, 1.8).fill({ color, alpha: 0.92 });
        g.circle(px - nx * halfW, py - ny * halfW, 1.8).fill({ color, alpha: 0.92 });
      }

      // Active direction thresholds & approach system
      const activeArr = rwy.role === 'landing';
      const thrStart =
        config === 'WEST'
          ? len - (rwy.displacedEastM || 0)
          : rwy.displacedWestM || 0;
      const endPos = config === 'WEST' ? 0 : len;
      const approachDir = config === 'WEST' ? 1 : -1; // vector extending OUTWARD from threshold

      // Green threshold bar & red runway end bar
      for (let s = -halfW + 3; s <= halfW - 3; s += 5) {
        g.circle(
          rwy.start[0] + ux * thrStart + nx * s,
          rwy.start[1] + uy * thrStart + ny * s,
          1.9,
        ).fill({ color: 0x4ade80, alpha: 0.95 });

        g.circle(
          rwy.start[0] + ux * endPos + nx * s,
          rwy.start[1] + uy * endPos + ny * s,
          1.9,
        ).fill({ color: 0xef4444, alpha: 0.95 });
      }

      if (activeArr) {
        // PAPI 4-light box on left side of landing threshold (2 white + 2 red)
        const papiAlong = thrStart - approachDir * 300;
        const leftSign = config === 'WEST' ? 1 : -1;
        for (let p = 0; p < 4; p++) {
          const offset = (halfW + 14 + p * 8) * leftSign;
          g.circle(
            rwy.start[0] + ux * papiAlong + nx * offset,
            rwy.start[1] + uy * papiAlong + ny * offset,
            2.4,
          ).fill({ color: p < 2 ? 0xffffff : 0xef4444, alpha: 0.96 });
        }

        // Fixed ALSF-2 approach light bars extending 720m before threshold
        for (let aDist = 45; aDist <= 720; aDist += 45) {
          const ax = rwy.start[0] + ux * (thrStart + approachDir * aDist);
          const ay = rwy.start[1] + uy * (thrStart + approachDir * aDist);
          const barHalf = aDist === 300 ? 18 : 6;
          for (let s = -barHalf; s <= barHalf; s += 4) {
            g.circle(ax + nx * s, ay + ny * s, 1.7).fill({
              color: aDist <= 270 ? 0xfef08a : 0xffffff,
              alpha: 0.85,
            });
          }
        }
      }
    }

    // 3. Red stopbars at active holding points near takeoff runways
    for (const hp of this.airport.holdingPoints) {
      g.circle(hp.x, hp.y, 1.9).fill({ color: 0xef4444, alpha: 0.78 });
    }
  }

  public updateLighting(nightMix: number, sunAzimuthDeg: number, nowMs = performance.now()) {
    const pal = interpolatePalette(nightMix);

    this.grassG.tint = pal.grass;
    this.waterG.tint = pal.water;
    this.motorwayG.tint = pal.motorway;
    this.motorwayTunnelG.tint = pal.motorwayTunnel;
    this.apronG.tint = pal.apron;
    this.apronBorderG.tint = pal.apronBorder;
    this.taxiwayG.tint = pal.taxiway;
    this.taxiwayLineG.tint = pal.taxiwayLine;
    this.bridgeShadowG.tint = pal.bridgeShadow;
    this.bridgeDeckG.tint = pal.bridgeDeck;
    this.runwayShoulderG.tint = pal.runwayShoulder;
    this.runwayG.tint = pal.runway;

    this.buildingSideG.tint = pal.buildingSide;
    this.buildingRoofG.tint = pal.buildingRoof;
    this.cargoSideG.tint = pal.cargoSide;
    this.cargoRoofG.tint = pal.cargoRoof;
    this.terminalSideG.tint = pal.terminalSide;
    this.terminalRoofG.tint = pal.terminalRoof;
    this.terminalGlassG.tint = pal.terminalGlass;
    this.towerBaseG.tint = pal.towerRoof;
    this.towerGlassG.tint = pal.towerGlass;

    // Shift all architectural shadows uniformly by sun direction
    const shadowDirRad = (((sunAzimuthDeg + 180) % 360) * Math.PI) / 180;
    const shadowReach = 10 + (1 - nightMix) * 7;
    this.buildingShadowG.x = Math.sin(shadowDirRad) * shadowReach;
    this.buildingShadowG.y = -Math.cos(shadowDirRad) * shadowReach;
    this.buildingShadowG.alpha = pal.shadowAlpha;

    // Adjust label opacity for day/night readability
    for (const child of this.zoneLabelsContainer.children) {
      if (child instanceof Text) {
        child.tint = nightMix > 0.45 ? 0x94a3b8 : 0x475569;
      }
    }

    // Lighting fade-in during twilight/night
    const lightIntensity = Math.min(1, Math.max(0.08, nightMix * 1.18));
    this.staticLightsG.alpha = lightIntensity;

    // Animated sequenced approach flashers ("the rabbit") + control tower red beacons
    if (Math.abs(nightMix - this.lastNightMix) > 0.02 || nightMix > 0.15) {
      this.lastNightMix = nightMix;
    }
    const db = this.dynamicBeaconsG;
    db.clear();

    const seqPhase = ((nowMs % 650) / 650);
    const config = this.builtConfig ?? 'WEST';
    if (nightMix > 0.12) {
      for (const rwy of this.airport.runways) {
        if (rwy.role !== 'landing') continue;
        const dx = rwy.end[0] - rwy.start[0];
        const dy = rwy.end[1] - rwy.start[1];
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const thrStart = config === 'WEST' ? len : 0;
        const approachDir = config === 'WEST' ? 1 : -1;
        // Rabbit travels from 850m out inward toward threshold
        const distOut = 850 * (1 - seqPhase) + 60;
        const fx = rwy.start[0] + ux * (thrStart + approachDir * distOut);
        const fy = rwy.start[1] + uy * (thrStart + approachDir * distOut);
        db.circle(fx, fy, 4.5).fill({ color: 0xffffff, alpha: nightMix * 0.95 });
        db.circle(fx, fy, 11).fill({ color: 0xbae6fd, alpha: nightMix * 0.25 });
      }
    }

    // Tower red obstruction beacons
    const towerPulse = (Math.sin(nowMs * 0.004) + 1) * 0.5;
    for (const b of this.airport.buildings) {
      if (b.category !== 'tower' || b.points.length === 0) continue;
      const cx = b.points.reduce((s, p) => s + p[0], 0) / b.points.length;
      const cy = b.points.reduce((s, p) => s + p[1], 0) / b.points.length;
      db.circle(cx, cy, 4 + towerPulse * 3).fill({
        color: 0xef4444,
        alpha: 0.35 + towerPulse * 0.6,
      });
    }
  }
}
