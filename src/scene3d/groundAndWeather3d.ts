import * as THREE from 'three';
import type { AirportData } from '../types/airport';
import type { ParsedWeather, TrackedAircraft } from '../types/traffic';
import { findNearestGraphNode, findTaxiPath, type TaxiwayGraph } from '../lib/pathfinding';
import { lerpAngle, normalizeAngle } from '../lib/kinematics';

interface GroundVehicle3D {
  kind: 'followme' | 'deice';
  waypoints: [number, number][];
  wpIdx: number;
  x: number;
  z: number;
  heading: number;
  speedMps: number;
  mesh: THREE.Group;
  beacon: THREE.Mesh;
}

interface Spotter3D {
  x: number;
  z: number;
  heading: number;
  mesh: THREE.Group;
}

interface CloudCluster {
  x: number;
  z: number;
  group: THREE.Group;
  baseOpacity: number;
}

export class GroundLifeAndWeather3D {
  public readonly group = new THREE.Group();

  private vehicles: GroundVehicle3D[] = [];
  private spotters: Spotter3D[] = [];
  private concordeGroup = new THREE.Group();
  private concordeRing: THREE.Mesh;
  private concordeX = 0;
  private concordeZ = 0;

  private clouds: CloudCluster[] = [];
  private fogPatches: CloudCluster[] = [];
  private precipPoints: THREE.Points;
  private precipGeo: THREE.BufferGeometry;
  private precipMat: THREE.PointsMaterial;
  private precipCount = 650;

  constructor(airport: AirportData, graph: TaxiwayGraph) {
    this.concordeRing = this.buildConcorde3D(airport);
    this.buildSpotters3D(airport);
    this.buildVehicles3D(graph);
    this.buildCloudsAndFog3D();

    const pArr = new Float32Array(this.precipCount * 3);
    for (let i = 0; i < this.precipCount; i++) {
      pArr[i * 3] = (Math.random() - 0.5) * 9000;
      pArr[i * 3 + 1] = Math.random() * 1400;
      pArr[i * 3 + 2] = (Math.random() - 0.5) * 6000;
    }
    this.precipGeo = new THREE.BufferGeometry();
    this.precipGeo.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
    this.precipMat = new THREE.PointsMaterial({
      color: 0xcbd5e1,
      size: 14,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.precipPoints = new THREE.Points(this.precipGeo, this.precipMat);
    this.precipPoints.visible = false;
    this.group.add(this.precipPoints);
  }

  private buildConcorde3D(airport: AirportData): THREE.Mesh {
    const c = airport.landmarks.concorde;
    this.concordeX = c.x;
    this.concordeZ = c.y;

    this.concordeGroup.position.set(c.x, 0.5, c.y);

    // Concrete plaza plinth + tilted display pylon
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(42, 46, 2.5, 24),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.8 }),
    );
    plinth.position.y = 1.25;
    plinth.receiveShadow = true;

    const pylon = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 5.2, 22, 10),
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.5 }),
    );
    pylon.position.y = 12;
    pylon.castShadow = true;

    // 3D Concorde airframe tilted upward at +14 deg
    const jet = new THREE.Group();
    jet.position.set(0, 24, 0);
    jet.rotation.order = 'YXZ';
    jet.rotation.y = -(38 * Math.PI) / 180;
    jet.rotation.x = (14 * Math.PI) / 180;

    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.15 });
    const navyMat = new THREE.MeshStandardMaterial({ color: 0x002157, roughness: 0.4 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xed2939, roughness: 0.4 });

    // Slender fuselage + droop nose
    const body = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 46, 12), whiteMat);
    body.rotation.x = Math.PI / 2;
    body.castShadow = true;

    const nose = new THREE.Mesh(new THREE.ConeGeometry(2.3, 15, 12), whiteMat);
    nose.rotation.x = -Math.PI / 2;
    nose.position.set(0, -0.7, -30);
    nose.rotation.x += 0.08;

    // Ogival delta wing
    const deltaShape = new THREE.Shape();
    deltaShape.moveTo(0, 14);
    deltaShape.lineTo(15, -16);
    deltaShape.lineTo(14, -22);
    deltaShape.lineTo(-14, -22);
    deltaShape.lineTo(-15, -16);
    deltaShape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(deltaShape, { depth: 0.9, bevelEnabled: false });
    wingGeo.rotateX(-Math.PI / 2);
    const wing = new THREE.Mesh(wingGeo, whiteMat);
    wing.position.y = -0.6;
    wing.castShadow = true;

    // Tall Air France tail fin
    const finShape = new THREE.Shape();
    finShape.moveTo(-12, 0);
    finShape.lineTo(-22, 9.5);
    finShape.lineTo(-24, 9.5);
    finShape.lineTo(-22, 0);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.8, bevelEnabled: false });
    finGeo.rotateY(Math.PI / 2);
    finGeo.translate(-0.4, 1.8, 0);
    const fin = new THREE.Mesh(finGeo, navyMat);

    const redBar = new THREE.Mesh(new THREE.BoxGeometry(1.0, 5.5, 1.8), redMat);
    redBar.position.set(0, 5.8, 22.5);

    jet.add(body, nose, wing, fin, redBar);

    const ringGeo = new THREE.RingGeometry(46, 51, 36);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
      }),
    );
    ring.position.y = 1.6;
    ring.visible = false;

    this.concordeGroup.add(plinth, pylon, jet, ring);
    this.group.add(this.concordeGroup);
    return ring;
  }

  private buildSpotters3D(airport: AirportData) {
    for (const sp of airport.landmarks.spotters) {
      const g = new THREE.Group();
      g.position.set(sp.x, 0.5, sp.y);

      const deck = new THREE.Mesh(
        new THREE.CylinderGeometry(16, 18, 2.2, 16),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.8 }),
      );
      deck.position.y = 1.1;

      const rotHolder = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(3.2, 3.8, 9, 8),
        new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.6 }),
      );
      body.position.y = 6.5;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(2.5, 8, 8),
        new THREE.MeshStandardMaterial({ color: 0x1e293b }),
      );
      head.position.y = 12.2;
      const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(1.0, 1.3, 9, 8),
        new THREE.MeshStandardMaterial({ color: 0x0f172a }),
      );
      lens.rotation.x = Math.PI / 2;
      lens.position.set(0, 10.5, -5.5);

      rotHolder.add(body, head, lens);
      g.add(deck, rotHolder);
      this.spotters.push({ x: sp.x, z: sp.y, heading: 200, mesh: rotHolder });
      this.group.add(g);
    }
  }

  private buildVehicles3D(graph: TaxiwayGraph) {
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

      const mesh = new THREE.Group();
      const bodyColor = cfg.kind === 'followme' ? 0xfacc15 : 0x38bdf8;
      const chassis = new THREE.Mesh(
        new THREE.BoxGeometry(5.5, 3.2, 11),
        new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.4 }),
      );
      chassis.position.y = 2.0;
      chassis.castShadow = true;

      const cab = new THREE.Mesh(
        new THREE.BoxGeometry(4.8, 2.0, 4.5),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.25 }),
      );
      cab.position.set(0, 4.2, -1.5);

      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(1.1, 6, 6),
        new THREE.MeshBasicMaterial({ color: 0xf97316 }),
      );
      beacon.position.set(0, 5.7, 0);

      mesh.add(chassis, cab, beacon);
      const p0 = waypoints[0];
      mesh.position.set(p0[0], 0.5, p0[1]);

      this.vehicles.push({
        kind: cfg.kind,
        waypoints,
        wpIdx: 1 % waypoints.length,
        x: p0[0],
        z: p0[1],
        heading: 90,
        speedMps: cfg.kind === 'followme' ? 9.5 : 4.8,
        mesh,
        beacon,
      });
      this.group.add(mesh);
    }
  }

  private buildCloudsAndFog3D() {
    const cloudMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });
    const puffGeo = new THREE.SphereGeometry(1, 10, 8);

    for (let i = 0; i < 12; i++) {
      const g = new THREE.Group();
      const rx = 240 + (i % 4) * 110;
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Mesh(puffGeo, cloudMat.clone());
        m.scale.set(rx * (0.7 + k * 0.2), 55, rx * 0.58);
        m.position.set((k - 1) * rx * 0.55, 0, (k % 2 === 0 ? 1 : -1) * 40);
        g.add(m);
      }
      const x = -5000 + ((i * 1733) % 11000);
      const z = -3200 + ((i * 1187) % 6400);
      g.position.set(x, 950 + (i % 3) * 180, z);
      this.clouds.push({ x, z, group: g, baseOpacity: 0.14 });
      this.group.add(g);
    }

    for (let i = 0; i < 16; i++) {
      const g = new THREE.Group();
      const m = new THREE.Mesh(
        puffGeo,
        new THREE.MeshBasicMaterial({
          color: 0xe2e8f0,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
        }),
      );
      const rx = 440 + (i % 4) * 180;
      m.scale.set(rx, 24, rx * 0.52);
      g.add(m);
      const x = -4200 + ((i * 1399) % 9400);
      const z = -2600 + ((i * 977) % 5200);
      g.position.set(x, 12, z);
      g.visible = false;
      this.fogPatches.push({ x, z, group: g, baseOpacity: 0.22 });
      this.group.add(g);
    }
  }

  public update(
    dtSec: number,
    weather: ParsedWeather,
    nightMix: number,
    cameraDistance: number,
    concordeSelected: boolean,
    tracks: Map<string, TrackedAircraft>,
    nowMs: number,
  ) {
    const tempC = weather.loaded && weather.tempC != null ? weather.tempC : 10;
    const deiceVisible = tempC <= 3;

    const cScale = Math.max(1, Math.min(2.6, cameraDistance / 2600));
    this.concordeGroup.scale.setScalar(cScale);
    this.concordeRing.visible = concordeSelected;

    // Update ground vehicles
    const vScale = Math.max(1.2, Math.min(3.5, cameraDistance / 1800));
    const blink = Math.floor(nowMs / 350) % 2 === 0;
    for (const v of this.vehicles) {
      v.mesh.visible = v.kind === 'followme' || deiceVisible;
      if (!v.mesh.visible) continue;
      const target = v.waypoints[v.wpIdx];
      const dx = target[0] - v.x;
      const dz = target[1] - v.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 10) {
        v.wpIdx = (v.wpIdx + 1) % v.waypoints.length;
      } else {
        const targetHdg = normalizeAngle((Math.atan2(dx, -dz) * 180) / Math.PI);
        v.heading = lerpAngle(v.heading, targetHdg, 1 - Math.exp(-dtSec * 4));
        v.x += (dx / dist) * v.speedMps * dtSec;
        v.z += (dz / dist) * v.speedMps * dtSec;
      }
      v.mesh.position.set(v.x, 0.5, v.z);
      v.mesh.rotation.y = -(v.heading * Math.PI) / 180;
      v.mesh.scale.setScalar(vScale);
      v.beacon.visible = blink;
    }

    // Rotate 3D spotters toward closest active flight
    for (const sp of this.spotters) {
      let bestScore = Infinity;
      let targetAngle = sp.heading;
      for (const ac of tracks.values()) {
        if (ac.phase === 'PARKED') continue;
        const d = Math.hypot(ac.x - sp.x, ac.y - sp.z);
        const weight = ac.category === 'A380' || ac.category === 'WIDE_LONG' ? 0.55 : 1.0;
        if (d * weight < bestScore) {
          bestScore = d * weight;
          targetAngle = normalizeAngle((Math.atan2(ac.x - sp.x, -(ac.y - sp.z)) * 180) / Math.PI);
        }
      }
      sp.heading = lerpAngle(sp.heading, targetAngle, 1 - Math.exp(-dtSec * 2.5));
      sp.mesh.rotation.y = -(sp.heading * Math.PI) / 180;
    }

    // Drift 3D clouds & ground fog according to real METAR wind
    const dirToRad = ((((weather.windDirDeg ?? 250) + 180) % 360) * Math.PI) / 180;
    const speedMps = Math.max(2, (weather.windSpeedKt ?? 5) * 0.514444) * 3.5;
    const wx = Math.sin(dirToRad) * speedMps;
    const wz = -Math.cos(dirToRad) * speedMps;

    const showClouds =
      (weather.condition != null && weather.condition !== 'clear') || weather.ceilingFt !== null;
    const cloudScale =
      weather.condition === 'clouds' || weather.condition === 'rain' || weather.condition === 'storm'
        ? 1.2
        : showClouds
          ? 0.8
          : 0.3;

    for (const c of this.clouds) {
      c.x += wx * dtSec;
      c.z += wz * dtSec;
      if (c.x > 6500) c.x = -5500;
      if (c.x < -5500) c.x = 6500;
      if (c.z > 3800) c.z = -3800;
      if (c.z < -3800) c.z = 3800;
      c.group.position.x = c.x;
      c.group.position.z = c.z;
      for (const child of c.group.children) {
        if (child instanceof THREE.Mesh) {
          const mat = child.material as THREE.MeshLambertMaterial;
          mat.color.setHex(nightMix > 0.5 ? 0x334155 : 0xffffff);
          mat.opacity = c.baseOpacity * cloudScale * (1 - nightMix * 0.45);
        }
      }
    }

    const vis = weather.visibilityM ?? 10000;
    const isFog = weather.condition === 'fog' || vis < 1500;
    const isMist = weather.condition === 'mist' || vis < 4500;
    const fogStrength = isFog ? 0.34 : isMist ? 0.14 : 0;

    for (const f of this.fogPatches) {
      f.group.visible = fogStrength > 0.01;
      if (!f.group.visible) continue;
      f.x += wx * 0.4 * dtSec;
      f.z += wz * 0.4 * dtSec;
      if (f.x > 5500) f.x = -4500;
      if (f.x < -4500) f.x = 5500;
      if (f.z > 3000) f.z = -3000;
      if (f.z < -3000) f.z = 3000;
      f.group.position.x = f.x;
      f.group.position.z = f.z;
      const m = f.group.children[0] as THREE.Mesh;
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.setHex(nightMix > 0.5 ? 0x475569 : 0xf1f5f9);
      mat.opacity = fogStrength * (1 - nightMix * 0.35);
    }

    // 3D Rain / Snow precipitation
    const isPrecip =
      weather.condition === 'rain' ||
      weather.condition === 'storm' ||
      weather.condition === 'snow';
    this.precipPoints.visible = isPrecip;
    if (isPrecip) {
      const isSnow = weather.condition === 'snow';
      this.precipMat.color.setHex(isSnow ? 0xffffff : nightMix > 0.5 ? 0x93c5fd : 0x64748b);
      this.precipMat.size = isSnow ? 16 : 11;
      const fallSpeed = isSnow ? 75 : 340;
      const attr = this.precipGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.precipCount; i++) {
        let px = attr.getX(i) + wx * 0.6 * dtSec;
        let py = attr.getY(i) - fallSpeed * dtSec;
        let pz = attr.getZ(i) + wz * 0.6 * dtSec;
        if (py < 0) py = 1400;
        if (px > 4500) px = -4500;
        if (px < -4500) px = 4500;
        if (pz > 3000) pz = -3000;
        if (pz < -3000) pz = 3000;
        attr.setXYZ(i, px, py, pz);
      }
      attr.needsUpdate = true;
    }
  }

  public getConcordeWorldPos(): { x: number; z: number } {
    return { x: this.concordeX, z: this.concordeZ };
  }
}
