import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AirportData, BuildingPoly, RunwaySpec } from '../types/airport';
import type { RunwayConfigMode } from '../types/traffic';
import { interpolatePalette } from '../canvas/palette';

function pointsToShape(pts: [number, number][], holes?: [number, number][][]): THREE.Shape | null {
  if (pts.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], -pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], -pts[i][1]);
  }
  shape.closePath();

  if (holes && holes.length > 0) {
    for (const h of holes) {
      if (h.length < 3) continue;
      const path = new THREE.Path();
      path.moveTo(h[0][0], -h[0][1]);
      for (let i = 1; i < h.length; i++) {
        path.lineTo(h[i][0], -h[i][1]);
      }
      path.closePath();
      shape.holes.push(path);
    }
  }
  return shape;
}

function buildPerimeterGlassBand(
  pts: [number, number][],
  yBottom: number,
  bandHeight: number,
): THREE.BufferGeometry | null {
  if (pts.length < 3) return null;
  const positions: number[] = [];
  const indices: number[] = [];
  const yTop = yBottom + bandHeight;

  // Compute centroid for outward offset of 0.45m so glass sits cleanly flush outside concrete facade
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;

  let vIdx = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const segLen = Math.hypot(dx, dz);
    if (segLen < 1) continue;

    // Candidate normal
    let nx = -dz / segLen;
    let nz = dx / segLen;
    const midX = (a[0] + b[0]) * 0.5;
    const midZ = (a[1] + b[1]) * 0.5;
    if (nx * (midX - cx) + nz * (midZ - cz) < 0) {
      nx = -nx;
      nz = -nz;
    }
    const off = 0.55;
    const ax = a[0] + nx * off;
    const az = a[1] + nz * off;
    const bx = b[0] + nx * off;
    const bz = b[1] + nz * off;

    positions.push(
      ax, yBottom, az,
      bx, yBottom, bz,
      bx, yTop, bz,
      ax, yTop, az,
    );
    indices.push(vIdx, vIdx + 1, vIdx + 2, vIdx, vIdx + 2, vIdx + 3);
    vIdx += 4;
  }

  if (positions.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildRibbonGeometry(pts: [number, number][], width: number, y: number): THREE.BufferGeometry | null {
  if (pts.length < 2) return null;
  const hw = width * 0.5;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let dx = next[0] - prev[0];
    let dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const nx = -dz;
    const nz = dx;

    positions.push(p[0] + nx * hw, y, p[1] + nz * hw);
    positions.push(p[0] - nx * hw, y, p[1] - nz * hw);

    if (i > 0) {
      const base = (i - 1) * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildSegmentBox(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  width: number,
  y: number,
): THREE.BufferGeometry {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz) || 1;
  const nx = (-dz / len) * (width * 0.5);
  const nz = (dx / len) * (width * 0.5);

  const positions = new Float32Array([
    x0 + nx, y, z0 + nz,
    x0 - nx, y, z0 - nz,
    x1 + nx, y, z1 + nz,
    x1 - nx, y, z1 - nz,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex([0, 1, 2, 1, 3, 2]);
  geo.computeVertexNormals();
  return geo;
}

function safeMerge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  const valid = geos.filter((g) => g.attributes.position && g.attributes.position.count > 0);
  if (valid.length === 0) return null;
  const nonIndexed = valid.map((g) => {
    const clean = g.index ? g.toNonIndexed() : g;
    clean.deleteAttribute('uv');
    clean.computeVertexNormals();
    return clean;
  });
  const merged = mergeGeometries(nonIndexed, false);
  for (const g of valid) g.dispose();
  for (const g of nonIndexed) g.dispose();
  return merged;
}

function createRadialGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0.88)');
  grad.addColorStop(0.65, 'rgba(255,255,255,0.22)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createRunwayNumberTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 108px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 132);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createZoneLabelSprite(text: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
  ctx.beginPath();
  ctx.roundRect(16, 16, 480, 64, 32);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 50);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(230, 43, 1);
  return sprite;
}

export class Airport3DScene {
  public readonly group = new THREE.Group();

  private groundMat: THREE.MeshLambertMaterial;
  private grassMat: THREE.MeshLambertMaterial;
  private waterMat: THREE.MeshStandardMaterial;
  private apronMat: THREE.MeshLambertMaterial;
  private taxiwayMat: THREE.MeshLambertMaterial;
  private taxiwayLineMat: THREE.MeshBasicMaterial;
  private motorwayMat: THREE.MeshLambertMaterial;
  private motorwayTunnelMat: THREE.MeshLambertMaterial;
  private bridgeMat: THREE.MeshLambertMaterial;
  private runwayShoulderMat: THREE.MeshLambertMaterial;
  private runwayMat: THREE.MeshLambertMaterial;
  private markingsMat: THREE.MeshBasicMaterial;

  private terminalMat: THREE.MeshStandardMaterial;
  private terminalGlassMat: THREE.MeshStandardMaterial;
  private cargoMat: THREE.MeshStandardMaterial;
  private buildingMat: THREE.MeshStandardMaterial;
  private towerCabMat: THREE.MeshStandardMaterial;

  private staticLightsGroup = new THREE.Group();
  private staticLightMat: THREE.PointsMaterial;
  private beaconGroup = new THREE.Group();
  private rabbitPoints: THREE.Points | null = null;
  private rabbitMat: THREE.PointsMaterial;
  private towerBeaconMeshes: THREE.Mesh[] = [];
  private zoneSprites: THREE.Sprite[] = [];
  private glowTexture: THREE.CanvasTexture;

  private airport: AirportData;
  private builtConfig: RunwayConfigMode | null = null;

  constructor(airport: AirportData, initialConfig: RunwayConfigMode) {
    this.airport = airport;
    this.glowTexture = createRadialGlowTexture();

    this.groundMat = new THREE.MeshLambertMaterial({ color: 0xd9e0d3 });
    this.grassMat = new THREE.MeshLambertMaterial({ color: 0xc5d2ba, side: THREE.DoubleSide });
    this.waterMat = new THREE.MeshStandardMaterial({
      color: 0x8db4c8,
      roughness: 0.2,
      metalness: 0.15,
      side: THREE.DoubleSide,
    });
    this.apronMat = new THREE.MeshLambertMaterial({ color: 0xe7e9e3, side: THREE.DoubleSide });
    this.taxiwayMat = new THREE.MeshLambertMaterial({ color: 0x5c646d, side: THREE.DoubleSide });
    this.taxiwayLineMat = new THREE.MeshBasicMaterial({
      color: 0xd9b54a,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.motorwayMat = new THREE.MeshLambertMaterial({ color: 0x8f97a0, side: THREE.DoubleSide });
    this.motorwayTunnelMat = new THREE.MeshLambertMaterial({
      color: 0x3b424c,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    });
    this.bridgeMat = new THREE.MeshLambertMaterial({ color: 0x67707a, side: THREE.DoubleSide });
    this.runwayShoulderMat = new THREE.MeshLambertMaterial({
      color: 0x414852,
      side: THREE.DoubleSide,
    });
    this.runwayMat = new THREE.MeshLambertMaterial({ color: 0x2c323b, side: THREE.DoubleSide });
    this.markingsMat = new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });

    this.terminalMat = new THREE.MeshStandardMaterial({
      color: 0xf7f5ef,
      roughness: 0.72,
      metalness: 0.06,
    });
    this.terminalGlassMat = new THREE.MeshStandardMaterial({
      color: 0x7da4be,
      emissive: 0xf59e0b,
      emissiveIntensity: 0,
      roughness: 0.25,
      metalness: 0.4,
    });
    this.cargoMat = new THREE.MeshStandardMaterial({
      color: 0xe6e8eb,
      roughness: 0.78,
      metalness: 0.08,
    });
    this.buildingMat = new THREE.MeshStandardMaterial({
      color: 0xe1e3df,
      roughness: 0.85,
      metalness: 0.04,
    });
    this.towerCabMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0xfbbf24,
      emissiveIntensity: 0.1,
      roughness: 0.2,
      metalness: 0.35,
    });

    this.staticLightMat = new THREE.PointsMaterial({
      size: 22,
      map: this.glowTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    this.rabbitMat = new THREE.PointsMaterial({
      size: 42,
      map: this.glowTexture,
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    this.buildStaticAirfield();
    this.group.add(this.staticLightsGroup, this.beaconGroup);
    this.rebuildConfigLights(initialConfig);
    this.updateLighting(0.2);
  }

  private addMergedFlatMesh(
    geos: THREE.BufferGeometry[],
    mat: THREE.Material,
    receiveShadow = true,
  ) {
    const merged = safeMerge(geos);
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.receiveShadow = receiveShadow;
    this.group.add(mesh);
  }

  private buildStaticAirfield() {
    const a = this.airport;

    // Ground base plane (covers 90 km x 90 km smoothly)
    const baseGeo = new THREE.PlaneGeometry(90000, 90000);
    baseGeo.rotateX(-Math.PI / 2);
    const baseMesh = new THREE.Mesh(baseGeo, this.groundMat);
    baseMesh.position.set(600, 0, 0);
    baseMesh.receiveShadow = true;
    this.group.add(baseMesh);

    // Grass polygons
    const grassGeos: THREE.BufferGeometry[] = [];
    for (const p of a.grass) {
      const sh = pointsToShape(p.points);
      if (!sh) continue;
      const g = new THREE.ShapeGeometry(sh);
      g.rotateX(-Math.PI / 2);
      g.translate(0, 0.15, 0);
      grassGeos.push(g);
    }
    this.addMergedFlatMesh(grassGeos, this.grassMat);

    // Water retention basins
    const waterGeos: THREE.BufferGeometry[] = [];
    for (const w of a.water) {
      const sh = pointsToShape(w.points);
      if (!sh) continue;
      const g = new THREE.ShapeGeometry(sh);
      g.rotateX(-Math.PI / 2);
      g.translate(0, 0.25, 0);
      waterGeos.push(g);
    }
    this.addMergedFlatMesh(waterGeos, this.waterMat);

    // Sunken Autoroute A1 & tunnels underneath taxiway bridges
    const mwGeos: THREE.BufferGeometry[] = [];
    const mwTunnelGeos: THREE.BufferGeometry[] = [];
    for (const m of a.motorways) {
      const w = m.kind === 'motorway' ? 18 : 10;
      const g = buildRibbonGeometry(m.points, w, m.tunnel ? -1.4 : -0.4);
      if (!g) continue;
      if (m.tunnel) mwTunnelGeos.push(g);
      else mwGeos.push(g);
    }
    this.addMergedFlatMesh(mwGeos, this.motorwayMat);
    this.addMergedFlatMesh(mwTunnelGeos, this.motorwayTunnelMat, false);

    // Aprons
    const apronGeos: THREE.BufferGeometry[] = [];
    for (const ap of a.aprons) {
      const sh = pointsToShape(ap.points, ap.holes);
      if (!sh) continue;
      const g = new THREE.ShapeGeometry(sh);
      g.rotateX(-Math.PI / 2);
      g.translate(0, 0.35, 0);
      apronGeos.push(g);
    }
    this.addMergedFlatMesh(apronGeos, this.apronMat);

    // Taxiways, bridges & yellow centerlines
    const twGeos: THREE.BufferGeometry[] = [];
    const bridgeGeos: THREE.BufferGeometry[] = [];
    const twLineGeos: THREE.BufferGeometry[] = [];
    for (const tw of a.taxiways) {
      const g = buildRibbonGeometry(tw.points, tw.width, tw.bridge ? 0.65 : 0.45);
      if (g) {
        if (tw.bridge) {
          bridgeGeos.push(g);
          // 3D concrete bridge side parapets over A1
          const deck = new THREE.BoxGeometry(1, 3.2, 1);
          deck.dispose();
        } else {
          twGeos.push(g);
        }
      }
      const lineG = buildRibbonGeometry(
        tw.points,
        tw.kind === 'taxiway' ? 1.6 : 1.0,
        tw.bridge ? 0.72 : 0.52,
      );
      if (lineG) twLineGeos.push(lineG);
    }
    this.addMergedFlatMesh(twGeos, this.taxiwayMat);
    this.addMergedFlatMesh(bridgeGeos, this.bridgeMat);
    this.addMergedFlatMesh(twLineGeos, this.taxiwayLineMat, false);

    // Runways + markings + 3D runway numbers
    const rwyShoulderGeos: THREE.BufferGeometry[] = [];
    const rwyGeos: THREE.BufferGeometry[] = [];
    const markingGeos: THREE.BufferGeometry[] = [];

    for (const rwy of a.runways) {
      this.buildRunwayGeometry(rwy, rwyShoulderGeos, rwyGeos, markingGeos);
    }
    this.addMergedFlatMesh(rwyShoulderGeos, this.runwayShoulderMat);
    this.addMergedFlatMesh(rwyGeos, this.runwayMat);
    this.addMergedFlatMesh(markingGeos, this.markingsMat, false);

    // Extruded 3D buildings (terminals, glass bands, cargo, support buildings, towers)
    this.build3DBuildings(a.buildings);

    // Subtle floating 3D terminal zone labels
    this.buildZoneLabels();
  }

  private buildRunwayGeometry(
    rwy: RunwaySpec,
    shoulderOut: THREE.BufferGeometry[],
    rwyOut: THREE.BufferGeometry[],
    markingOut: THREE.BufferGeometry[],
  ) {
    const dx = rwy.end[0] - rwy.start[0];
    const dz = rwy.end[1] - rwy.start[1];
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;
    const nx = -uz;
    const nz = ux;

    shoulderOut.push(
      buildSegmentBox(
        rwy.start[0] - ux * 20,
        rwy.start[1] - uz * 20,
        rwy.end[0] + ux * 20,
        rwy.end[1] + uz * 20,
        rwy.width + 12,
        0.58,
      ),
    );
    rwyOut.push(
      buildSegmentBox(rwy.start[0], rwy.start[1], rwy.end[0], rwy.end[1], rwy.width, 0.62),
    );

    const halfW = rwy.width * 0.5;
    for (const side of [-1, 1]) {
      const ox = nx * (halfW - 1.8) * side;
      const oz = nz * (halfW - 1.8) * side;
      markingOut.push(
        buildSegmentBox(
          rwy.start[0] + ox,
          rwy.start[1] + oz,
          rwy.end[0] + ox,
          rwy.end[1] + oz,
          1.2,
          0.7,
        ),
      );
    }

    const dispE = rwy.displacedEastM || 0;
    const thrEastDist = len - dispE;
    if (dispE > 50) {
      for (let d = thrEastDist + 90; d < len - 40; d += 120) {
        const ax = rwy.start[0] + ux * d;
        const az = rwy.start[1] + uz * d;
        markingOut.push(
          buildSegmentBox(ax - ux * 22, az - uz * 22, ax - ux * 4, az - uz * 4, 2.2, 0.7),
        );
      }
    }

    const addThreshold = (distAlong: number, dirSign: number) => {
      const barCount = rwy.width >= 55 ? 12 : 8;
      const span = rwy.width - 10;
      for (let i = 0; i < barCount; i++) {
        const frac = (i + 0.5) / barCount - 0.5;
        if (Math.abs(frac) < 0.06) continue;
        const offset = frac * span;
        const bx = rwy.start[0] + ux * (distAlong + dirSign * 14) + nx * offset;
        const bz = rwy.start[1] + uz * (distAlong + dirSign * 14) + nz * offset;
        markingOut.push(
          buildSegmentBox(bx, bz, bx + ux * dirSign * 30, bz + uz * dirSign * 30, 2.1, 0.7),
        );
      }
      markingOut.push(
        buildSegmentBox(
          rwy.start[0] + ux * distAlong - nx * (halfW - 2),
          rwy.start[1] + uz * distAlong - nz * (halfW - 2),
          rwy.start[0] + ux * distAlong + nx * (halfW - 2),
          rwy.start[1] + uz * distAlong + nz * (halfW - 2),
          2.5,
          0.7,
        ),
      );
    };

    addThreshold(18, 1);
    addThreshold(thrEastDist - 18, -1);

    const addAiming = (distAlong: number) => {
      const px = rwy.start[0] + ux * distAlong;
      const pz = rwy.start[1] + uz * distAlong;
      for (const side of [-1, 1]) {
        const ox = nx * (rwy.width * 0.24) * side;
        const oz = nz * (rwy.width * 0.24) * side;
        markingOut.push(
          buildSegmentBox(
            px + ox,
            pz + oz,
            px + ox + ux * 46,
            pz + oz + uz * 46,
            6.5,
            0.7,
          ),
        );
      }
    };
    addAiming(310);
    addAiming(thrEastDist - 356);

    for (let d = 140; d < thrEastDist - 120; d += 55) {
      markingOut.push(
        buildSegmentBox(
          rwy.start[0] + ux * d,
          rwy.start[1] + uz * d,
          rwy.start[0] + ux * (d + 28),
          rwy.start[1] + uz * (d + 28),
          1.8,
          0.7,
        ),
      );
    }

    // Crisp 3D runway numbers
    const makeNumPlane = (label: string, distAlong: number, bearingDeg: number) => {
      const mat = new THREE.MeshBasicMaterial({
        map: createRunwayNumberTexture(label),
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const geo = new THREE.PlaneGeometry(42, 42);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(
        rwy.start[0] + ux * distAlong,
        0.74,
        rwy.start[1] + uz * distAlong,
      );
      mesh.rotation.y = -(bearingDeg * Math.PI) / 180;
      this.group.add(mesh);
    };

    makeNumPlane(rwy.westDesignator, 92, rwy.bearingEast);
    makeNumPlane(rwy.eastDesignator, thrEastDist - 92, rwy.bearingWest);
  }

  private build3DBuildings(buildings: BuildingPoly[]) {
    const termGeos: THREE.BufferGeometry[] = [];
    const termGlassGeos: THREE.BufferGeometry[] = [];
    const cargoGeos: THREE.BufferGeometry[] = [];
    const otherGeos: THREE.BufferGeometry[] = [];

    for (const b of buildings) {
      if (b.points.length < 3) continue;
      const isTerminal =
        b.category === 't1' ||
        b.category === 't1_sat' ||
        b.category === 't2' ||
        b.category === 't3';

      if (b.category === 'tower') {
        const cx = b.points.reduce((s, p) => s + p[0], 0) / b.points.length;
        const cz = b.points.reduce((s, p) => s + p[1], 0) / b.points.length;
        this.buildControlTower(cx, cz);
        continue;
      }

      const sh = pointsToShape(b.points, b.holes);
      if (!sh) continue;

      // Exaggerate vertical architecture slightly (1.45x) for unmistakable miniature diorama depth
      const heightM = Math.max(8, b.height * 1.45);
      const extGeo = new THREE.ExtrudeGeometry(sh, {
        depth: heightM,
        bevelEnabled: isTerminal,
        bevelThickness: isTerminal ? 0.9 : 0,
        bevelSize: isTerminal ? 0.7 : 0,
        bevelSegments: 1,
      });
      extGeo.rotateX(-Math.PI / 2);
      extGeo.translate(0, 0.4, 0);

      if (isTerminal) {
        termGeos.push(extGeo);
        const glassBand = buildPerimeterGlassBand(b.points, heightM * 0.34, Math.max(4.5, heightM * 0.45));
        if (glassBand) termGlassGeos.push(glassBand);
      } else if (b.category === 'cargo') {
        cargoGeos.push(extGeo);
      } else {
        otherGeos.push(extGeo);
      }
    }

    const addBuildingBatch = (
      geos: THREE.BufferGeometry[],
      mat: THREE.Material,
      castShadow: boolean,
    ) => {
      const merged = safeMerge(geos);
      if (!merged) return;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };

    addBuildingBatch(termGeos, this.terminalMat, true);
    const mergedGlass = safeMerge(termGlassGeos);
    if (mergedGlass) {
      this.terminalGlassMat.side = THREE.DoubleSide;
      const glassMesh = new THREE.Mesh(mergedGlass, this.terminalGlassMat);
      this.group.add(glassMesh);
    }
    addBuildingBatch(cargoGeos, this.cargoMat, true);
    addBuildingBatch(otherGeos, this.buildingMat, true);
  }

  private buildControlTower(x: number, z: number) {
    const tower = new THREE.Group();
    tower.position.set(x, 0.4, z);

    const shaftGeo = new THREE.CylinderGeometry(7.5, 11, 56, 12);
    shaftGeo.translate(0, 28, 0);
    const shaft = new THREE.Mesh(shaftGeo, this.terminalMat);
    shaft.castShadow = true;
    shaft.receiveShadow = true;

    const cabGeo = new THREE.CylinderGeometry(17, 11, 13, 12);
    cabGeo.translate(0, 61, 0);
    const cab = new THREE.Mesh(cabGeo, this.towerCabMat);
    cab.castShadow = true;

    const roofGeo = new THREE.CylinderGeometry(18.5, 18.5, 3, 12);
    roofGeo.translate(0, 68.5, 0);
    const roof = new THREE.Mesh(roofGeo, this.terminalMat);

    const mastGeo = new THREE.CylinderGeometry(0.9, 1.4, 14, 6);
    mastGeo.translate(0, 76, 0);
    const mast = new THREE.Mesh(mastGeo, this.cargoMat);

    const beaconGeo = new THREE.SphereGeometry(3.2, 8, 8);
    beaconGeo.translate(0, 84, 0);
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.9 });
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    this.towerBeaconMeshes.push(beacon);

    tower.add(shaft, cab, roof, mast, beacon);
    this.group.add(tower);
  }

  private buildZoneLabels() {
    const labels: Array<{ text: string; x: number; z: number; y: number }> = [
      { text: 'TERMINAL 1', x: -805, z: -495, y: 42 },
      { text: 'TERMINAL 3', x: 105, z: -510, y: 32 },
      { text: 'T2A · T2C', x: 900, z: 125, y: 38 },
      { text: 'T2B · T2D', x: 900, z: -70, y: 38 },
      { text: 'T2E · K / L / M', x: 1940, z: 185, y: 40 },
      { text: 'T2F', x: 1860, z: -68, y: 38 },
      { text: 'T2G', x: 3180, z: 85, y: 34 },
      { text: 'CARGO · FEDEX', x: -240, z: 580, y: 32 },
    ];

    for (const l of labels) {
      const sprite = createZoneLabelSprite(l.text);
      sprite.position.set(l.x, l.y, l.z);
      this.zoneSprites.push(sprite);
      this.group.add(sprite);
    }
  }

  public rebuildConfigLights(config: RunwayConfigMode) {
    if (this.builtConfig === config) return;
    this.builtConfig = config;

    while (this.staticLightsGroup.children.length > 0) {
      const child = this.staticLightsGroup.children[0];
      this.staticLightsGroup.remove(child);
      if (child instanceof THREE.Points) child.geometry.dispose();
    }
    if (this.rabbitPoints) {
      this.beaconGroup.remove(this.rabbitPoints);
      this.rabbitPoints.geometry.dispose();
      this.rabbitPoints = null;
    }

    const pos: number[] = [];
    const col: number[] = [];
    const pushLight = (x: number, y: number, z: number, hex: number) => {
      pos.push(x, y, z);
      const c = new THREE.Color(hex);
      col.push(c.r, c.g, c.b);
    };

    // Taxiway green centerlines
    for (const tw of this.airport.taxiways) {
      if (tw.kind !== 'taxiway' || tw.points.length < 2) continue;
      for (let i = 0; i < tw.points.length - 1; i++) {
        const [x0, z0] = tw.points[i];
        const [x1, z1] = tw.points[i + 1];
        const segLen = Math.hypot(x1 - x0, z1 - z0);
        const steps = Math.max(1, Math.floor(segLen / 42));
        for (let s = 0; s <= steps; s++) {
          const frac = s / steps;
          pushLight(x0 + (x1 - x0) * frac, 1.4, z0 + (z1 - z0) * frac, 0x22c55e);
        }
      }
    }

    // Runway lights + PAPI + ALSF-2 approach lights
    const rabbitPos: number[] = [];
    for (const rwy of this.airport.runways) {
      const dx = rwy.end[0] - rwy.start[0];
      const dz = rwy.end[1] - rwy.start[1];
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      const halfW = rwy.width * 0.5 + 1.8;

      for (let d = 0; d <= len; d += 60) {
        const px = rwy.start[0] + ux * d;
        const pz = rwy.start[1] + uz * d;
        const isCaution = config === 'WEST' ? d < 600 : d > len - 600;
        const color = isCaution ? 0xfbbf24 : 0xfef9c3;
        pushLight(px + nx * halfW, 1.5, pz + nz * halfW, color);
        pushLight(px - nx * halfW, 1.5, pz - nz * halfW, color);
      }

      const activeArr = rwy.role === 'landing';
      const thrStart =
        config === 'WEST'
          ? len - (rwy.displacedEastM || 0)
          : rwy.displacedWestM || 0;
      const endPos = config === 'WEST' ? 0 : len;
      const approachDir = config === 'WEST' ? 1 : -1;

      for (let s = -halfW + 3; s <= halfW - 3; s += 5) {
        pushLight(
          rwy.start[0] + ux * thrStart + nx * s,
          1.6,
          rwy.start[1] + uz * thrStart + nz * s,
          0x4ade80,
        );
        pushLight(
          rwy.start[0] + ux * endPos + nx * s,
          1.6,
          rwy.start[1] + uz * endPos + nz * s,
          0xef4444,
        );
      }

      if (activeArr) {
        const papiAlong = thrStart - approachDir * 300;
        const leftSign = config === 'WEST' ? 1 : -1;
        for (let p = 0; p < 4; p++) {
          const offset = (halfW + 14 + p * 8) * leftSign;
          pushLight(
            rwy.start[0] + ux * papiAlong + nx * offset,
            2.2,
            rwy.start[1] + uz * papiAlong + nz * offset,
            p < 2 ? 0xffffff : 0xef4444,
          );
        }
        for (let aDist = 45; aDist <= 720; aDist += 45) {
          const ax = rwy.start[0] + ux * (thrStart + approachDir * aDist);
          const az = rwy.start[1] + uz * (thrStart + approachDir * aDist);
          const barHalf = aDist === 300 ? 18 : 6;
          for (let s = -barHalf; s <= barHalf; s += 4) {
            pushLight(
              ax + nx * s,
              2.2,
              az + nz * s,
              aDist <= 270 ? 0xfef08a : 0xffffff,
            );
          }
        }
        rabbitPos.push(
          rwy.start[0] + ux * (thrStart + approachDir * 760),
          3.5,
          rwy.start[1] + uz * (thrStart + approachDir * 760),
        );
      }
    }

    // Holding point stopbars
    for (const hp of this.airport.holdingPoints) {
      pushLight(hp.x, 1.5, hp.y, 0xef4444);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.staticLightsGroup.add(new THREE.Points(geo, this.staticLightMat));

    if (rabbitPos.length > 0) {
      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rabbitPos, 3));
      this.rabbitPoints = new THREE.Points(rGeo, this.rabbitMat);
      this.beaconGroup.add(this.rabbitPoints);
    }
  }

  public updateLighting(nightMix: number, nowMs = performance.now(), cameraDistance = 5000) {
    const pal = interpolatePalette(nightMix);
    this.groundMat.color.setHex(pal.bg);
    this.grassMat.color.setHex(pal.grass);
    this.waterMat.color.setHex(pal.water);
    this.apronMat.color.setHex(pal.apron);
    this.taxiwayMat.color.setHex(pal.taxiway);
    this.taxiwayLineMat.color.setHex(pal.taxiwayLine);
    this.motorwayMat.color.setHex(pal.motorway);
    this.motorwayTunnelMat.color.setHex(pal.motorwayTunnel);
    this.bridgeMat.color.setHex(pal.bridgeDeck);
    this.runwayShoulderMat.color.setHex(pal.runwayShoulder);
    this.runwayMat.color.setHex(pal.runway);

    this.terminalMat.color.setHex(pal.terminalRoof);
    this.cargoMat.color.setHex(pal.cargoRoof);
    this.buildingMat.color.setHex(pal.buildingRoof);

    this.terminalGlassMat.color.setHex(pal.terminalGlass);
    this.terminalGlassMat.emissiveIntensity = nightMix * 1.45;
    this.towerCabMat.color.setHex(pal.towerGlass);
    this.towerCabMat.emissiveIntensity = 0.12 + nightMix * 1.6;

    this.staticLightMat.opacity = Math.min(1, 0.08 + nightMix * 0.92);
    this.rabbitMat.opacity = Math.max(0, nightMix * 0.95);

    // Fade terminal labels smoothly out on close-up / chase camera views
    const distFade = Math.max(0, Math.min(1, (cameraDistance - 1150) / 1100));
    const spriteScaleFactor = Math.max(0.45, Math.min(1.15, cameraDistance / 4800));
    for (const s of this.zoneSprites) {
      s.visible = distFade > 0.03;
      s.material.opacity = (nightMix > 0.4 ? 0.65 : 0.78) * distFade;
      s.scale.set(230 * spriteScaleFactor, 43 * spriteScaleFactor, 1);
    }

    // Sequenced ALSF-2 approach flashers ("the rabbit")
    if (this.rabbitPoints && nightMix > 0.12) {
      const seqPhase = (nowMs % 650) / 650;
      const attr = this.rabbitPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const config = this.builtConfig ?? 'WEST';
      let idx = 0;
      for (const rwy of this.airport.runways) {
        if (rwy.role !== 'landing') continue;
        const dx = rwy.end[0] - rwy.start[0];
        const dz = rwy.end[1] - rwy.start[1];
        const len = Math.hypot(dx, dz) || 1;
        const ux = dx / len;
        const uz = dz / len;
        const thrStart = config === 'WEST' ? len : 0;
        const approachDir = config === 'WEST' ? 1 : -1;
        const distOut = 850 * (1 - seqPhase) + 60;
        if (idx < attr.count) {
          attr.setXYZ(
            idx,
            rwy.start[0] + ux * (thrStart + approachDir * distOut),
            3.5,
            rwy.start[1] + uz * (thrStart + approachDir * distOut),
          );
          idx += 1;
        }
      }
      attr.needsUpdate = true;
    }

    // Control tower obstruction beacons
    const pulse = (Math.sin(nowMs * 0.005) + 1) * 0.5;
    for (const b of this.towerBeaconMeshes) {
      const m = b.material as THREE.MeshBasicMaterial;
      m.opacity = 0.35 + pulse * 0.65;
      b.scale.setScalar(0.85 + pulse * 0.45);
    }
  }
}
