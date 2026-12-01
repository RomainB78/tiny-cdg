import * as THREE from 'three';
import { LIVERY_STYLES, type LiveryStyle } from '../lib/airlineData';
import { altitudeFtToWorldY } from '../lib/kinematics';
import type { AircraftCategory, TrackedAircraft } from '../types/traffic';

interface SilhouetteDims {
  length: number;
  span: number;
  fuselageWidth: number;
  engines: 2 | 4;
  wingSweep: number;
  tailSpan: number;
  isDoubleDeck?: boolean;
}

const CATEGORY_DIMS: Record<AircraftCategory, SilhouetteDims> = {
  A380: { length: 73, span: 80, fuselageWidth: 8.4, engines: 4, wingSweep: 22, tailSpan: 30, isDoubleDeck: true },
  WIDE_LONG: { length: 68, span: 64, fuselageWidth: 6.6, engines: 2, wingSweep: 20, tailSpan: 23 },
  WIDE_MED: { length: 58, span: 58, fuselageWidth: 6.0, engines: 2, wingSweep: 18, tailSpan: 20 },
  NARROW: { length: 39, span: 36, fuselageWidth: 4.3, engines: 2, wingSweep: 12, tailSpan: 13 },
  REGIONAL: { length: 29, span: 27, fuselageWidth: 3.4, engines: 2, wingSweep: 8, tailSpan: 10 },
  CARGO: { length: 66, span: 64, fuselageWidth: 6.6, engines: 2, wingSweep: 20, tailSpan: 23 },
};

const templateCache = new Map<string, THREE.Group>();

function buildWingGeometry(
  rootZFront: number,
  rootZBack: number,
  tipZFront: number,
  tipZBack: number,
  rootX: number,
  tipX: number,
  thickness: number,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(rootX, -rootZFront);
  shape.lineTo(tipX, -tipZFront);
  shape.lineTo(tipX, -tipZBack);
  shape.lineTo(rootX, -rootZBack);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function buildVerticalTailGeometry(
  rootZFront: number,
  rootZBack: number,
  tipZFront: number,
  tipZBack: number,
  height: number,
  thickness: number,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-rootZFront, 0);
  shape.lineTo(-tipZFront, height);
  shape.lineTo(-tipZBack, height);
  shape.lineTo(-rootZBack, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
  });
  // Rotate so shape X (-Z) maps to Z, Y maps to Y, Z thickness centered on X=0
  geo.rotateY(Math.PI / 2);
  geo.translate(-thickness * 0.5, 0, 0);
  return geo;
}

function buildAirframeTemplate(
  cat: AircraftCategory,
  style: LiveryStyle,
  isQuadCargo: boolean,
): THREE.Group {
  const dims = { ...CATEGORY_DIMS[cat] };
  if (isQuadCargo) {
    dims.engines = 4;
    dims.length = 74;
    dims.span = 68;
  }

  const group = new THREE.Group();
  const L = dims.length;
  const W = dims.span;
  const fw = dims.fuselageWidth;
  const r = fw * 0.5;
  const halfSpan = W * 0.5;

  const fuseMat = new THREE.MeshStandardMaterial({
    color: style.fuselageColor,
    roughness: 0.36,
    metalness: 0.14,
  });
  const wingMat = new THREE.MeshStandardMaterial({
    color: style.wingColor,
    roughness: 0.45,
    metalness: 0.16,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: style.tailColor,
    roughness: 0.4,
    metalness: 0.12,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: style.accentColor,
    roughness: 0.35,
    metalness: 0.18,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.3,
    metalness: 0.5,
  });
  const engineMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.4,
    metalness: 0.45,
  });

  // Main cylindrical fuselage (nose points -Z)
  const bodyLen = L * 0.66;
  const fuseGeo = new THREE.CylinderGeometry(r, r, bodyLen, 16);
  fuseGeo.rotateX(Math.PI / 2);
  if (dims.isDoubleDeck) fuseGeo.scale(1, 1.32, 1);
  const fuseMesh = new THREE.Mesh(fuseGeo, fuseMat);
  fuseMesh.position.set(0, r * 1.15, 0);
  fuseMesh.castShadow = true;
  group.add(fuseMesh);

  // Nose cone
  const noseLen = L * 0.17;
  const noseGeo = new THREE.ConeGeometry(r, noseLen, 16);
  noseGeo.rotateX(-Math.PI / 2);
  if (dims.isDoubleDeck) noseGeo.scale(1, 1.25, 1);
  const noseMesh = new THREE.Mesh(noseGeo, fuseMat);
  noseMesh.position.set(0, r * 1.05, -bodyLen * 0.5 - noseLen * 0.48);
  noseMesh.castShadow = true;
  group.add(noseMesh);

  // Cockpit windshield visor
  const visorGeo = new THREE.SphereGeometry(r * 0.68, 12, 8, 0, Math.PI, 0, Math.PI * 0.5);
  const visorMesh = new THREE.Mesh(visorGeo, darkMat);
  visorMesh.position.set(0, r * 1.35, -bodyLen * 0.5 - noseLen * 0.14);
  visorMesh.rotation.x = -0.35;
  group.add(visorMesh);

  // Tail cone (painted in airline tail livery)
  const tailConeLen = L * 0.18;
  const tailConeGeo = new THREE.ConeGeometry(r, tailConeLen, 16);
  tailConeGeo.rotateX(Math.PI / 2);
  if (dims.isDoubleDeck) tailConeGeo.scale(1, 1.25, 1);
  const tailConeMesh = new THREE.Mesh(tailConeGeo, tailMat);
  tailConeMesh.position.set(0, r * 1.15, bodyLen * 0.5 + tailConeLen * 0.46);
  tailConeMesh.castShadow = true;
  group.add(tailConeMesh);

  // Swept 3D Main Wings (right + left with subtle dihedral)
  const wingRootFront = -L * 0.15;
  const wingRootBack = L * 0.12;
  const wingTipFront = wingRootFront + dims.wingSweep;
  const wingTipBack = wingTipFront + L * 0.085;
  const wingThick = Math.max(0.7, r * 0.25);

  const rWingGeo = buildWingGeometry(
    wingRootFront,
    wingRootBack,
    wingTipFront,
    wingTipBack,
    r * 0.55,
    halfSpan,
    wingThick,
  );
  const rWing = new THREE.Mesh(rWingGeo, wingMat);
  rWing.position.set(0, r * 0.88, 0);
  rWing.rotation.z = 0.055; // dihedral
  rWing.castShadow = true;

  const lWingGeo = buildWingGeometry(
    wingRootFront,
    wingRootBack,
    wingTipFront,
    wingTipBack,
    r * 0.55,
    halfSpan,
    wingThick,
  );
  lWingGeo.scale(-1, 1, 1);
  const lWing = new THREE.Mesh(lWingGeo, wingMat);
  lWing.position.set(0, r * 0.88, 0);
  lWing.rotation.z = -0.055;
  lWing.castShadow = true;
  group.add(rWing, lWing);

  // Vertical winglets in livery accent color
  const wlH = Math.max(1.8, L * 0.055);
  const wlGeo = new THREE.BoxGeometry(0.65, wlH, wingTipBack - wingTipFront);
  const rWl = new THREE.Mesh(wlGeo, accentMat);
  rWl.position.set(halfSpan - 0.3, r * 0.88 + halfSpan * 0.055 + wlH * 0.45, (wingTipFront + wingTipBack) * 0.5);
  const lWl = new THREE.Mesh(wlGeo, accentMat);
  lWl.position.set(-halfSpan + 0.3, r * 0.88 + halfSpan * 0.055 + wlH * 0.45, (wingTipFront + wingTipBack) * 0.5);
  group.add(rWl, lWl);

  // Horizontal stabilizers
  const hTailHalf = dims.tailSpan * 0.5;
  const hRootFront = L * 0.33;
  const hRootBack = L * 0.47;
  const hTipFront = L * 0.41;
  const hTipBack = L * 0.49;

  const rStabGeo = buildWingGeometry(hRootFront, hRootBack, hTipFront, hTipBack, r * 0.25, hTailHalf, wingThick * 0.75);
  const rStab = new THREE.Mesh(rStabGeo, tailMat);
  rStab.position.set(0, r * 1.35, 0);
  const lStabGeo = buildWingGeometry(hRootFront, hRootBack, hTipFront, hTipBack, r * 0.25, hTailHalf, wingThick * 0.75);
  lStabGeo.scale(-1, 1, 1);
  const lStab = new THREE.Mesh(lStabGeo, tailMat);
  lStab.position.set(0, r * 1.35, 0);
  group.add(rStab, lStab);

  // Tall 3D Vertical Stabilizer Fin
  const vTailH = Math.max(6, L * 0.21);
  const vFinGeo = buildVerticalTailGeometry(
    L * 0.29,
    L * 0.47,
    L * 0.41,
    L * 0.5,
    vTailH,
    Math.max(0.7, r * 0.24),
  );
  const vFin = new THREE.Mesh(vFinGeo, tailMat);
  vFin.position.set(0, r * 1.55, 0);
  vFin.castShadow = true;
  group.add(vFin);

  // Accent stripe along top edge of vertical stabilizer
  const finCapGeo = new THREE.BoxGeometry(Math.max(0.85, r * 0.28), vTailH * 0.24, L * 0.095);
  const finCap = new THREE.Mesh(finCapGeo, accentMat);
  finCap.position.set(0, r * 1.55 + vTailH * 0.78, L * 0.45);
  group.add(finCap);

  // Underwing Turbofan Engine Nacelles
  const engPositions =
    dims.engines === 4
      ? [
          { x: halfSpan * 0.34, z: wingRootFront + dims.wingSweep * 0.25 },
          { x: halfSpan * 0.62, z: wingRootFront + dims.wingSweep * 0.58 },
        ]
      : [{ x: halfSpan * 0.37, z: wingRootFront + dims.wingSweep * 0.26 }];

  const engR = Math.max(1.3, r * 0.48);
  const engLen = Math.max(5.5, L * 0.11);
  const engGeo = new THREE.CylinderGeometry(engR, engR * 0.86, engLen, 12);
  engGeo.rotateX(Math.PI / 2);
  const intakeGeo = new THREE.CylinderGeometry(engR * 1.04, engR * 1.04, engLen * 0.25, 12);
  intakeGeo.rotateX(Math.PI / 2);

  for (const pos of engPositions) {
    for (const side of [-1, 1]) {
      const eng = new THREE.Mesh(engGeo, engineMat);
      eng.position.set(pos.x * side, r * 0.55 + pos.x * 0.045, pos.z);
      eng.castShadow = true;
      const lip = new THREE.Mesh(intakeGeo, accentMat);
      lip.position.set(pos.x * side, r * 0.55 + pos.x * 0.045, pos.z - engLen * 0.38);
      group.add(eng, lip);
    }
  }

  return group;
}

function getAirframeTemplate(track: TrackedAircraft): THREE.Group {
  const isQuadCargo = track.icaoType.startsWith('B74');
  const key = `${track.category}:${track.livery}:${isQuadCargo ? '4' : '2'}`;
  let tpl = templateCache.get(key);
  if (!tpl) {
    tpl = buildAirframeTemplate(track.category, LIVERY_STYLES[track.livery], isQuadCargo);
    templateCache.set(key, tpl);
  }
  return tpl;
}

export interface Aircraft3DNode {
  container: THREE.Group;
  airframeHolder: THREE.Group;
  airframe: THREE.Group;
  shadow: THREE.Mesh;
  headlight: THREE.Mesh;
  navRed: THREE.Mesh;
  navGreen: THREE.Mesh;
  beacon: THREE.Mesh;
  strobeLeft: THREE.Mesh;
  strobeRight: THREE.Mesh;
  tug: THREE.Group;
  selectionRing: THREE.Mesh;
  lastKey: string;
}

const sharedShadowMat = new THREE.MeshBasicMaterial({
  color: 0x090d14,
  transparent: true,
  opacity: 0.28,
  depthWrite: false,
});

const sharedBeamGeo = (() => {
  const g = new THREE.ConeGeometry(28, 220, 16, 1, true);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, -110);
  return g;
})();

const sharedBeamMat = new THREE.MeshBasicMaterial({
  color: 0xfef3c7,
  transparent: true,
  opacity: 0.16,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
});

export function createAircraft3DNode(track: TrackedAircraft): Aircraft3DNode {
  const container = new THREE.Group();
  const airframeHolder = new THREE.Group();
  airframeHolder.rotation.order = 'YXZ';

  const key = `${track.category}:${track.livery}:${track.icaoType.startsWith('B74') ? '4' : '2'}`;
  const airframe = getAirframeTemplate(track).clone();
  airframeHolder.add(airframe);

  // Volumetric 3D headlight beam cone
  const headlight = new THREE.Mesh(sharedBeamGeo, sharedBeamMat.clone());
  headlight.position.set(0, 2.5, -18);
  headlight.visible = false;
  airframeHolder.add(headlight);

  // Navigation, beacon, and strobe spheres
  const lightGeo = new THREE.SphereGeometry(2.1, 8, 8);
  const navRed = new THREE.Mesh(
    lightGeo,
    new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.9 }),
  );
  const navGreen = new THREE.Mesh(
    lightGeo,
    new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.9 }),
  );
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(2.6, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.95 }),
  );
  const strobeLeft = new THREE.Mesh(
    new THREE.SphereGeometry(2.8, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 }),
  );
  const strobeRight = new THREE.Mesh(
    new THREE.SphereGeometry(2.8, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 }),
  );
  airframeHolder.add(navRed, navGreen, beacon, strobeLeft, strobeRight);

  // Pushback tug attached ahead of nose gear
  const tug = new THREE.Group();
  const tugBody = new THREE.Mesh(
    new THREE.BoxGeometry(6.5, 3.2, 11),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 }),
  );
  tugBody.position.y = 1.8;
  const tugCab = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 1.8, 4),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3 }),
  );
  tugCab.position.set(0, 3.8, -2);
  tug.add(tugBody, tugCab);
  tug.visible = false;
  airframeHolder.add(tug);

  // Ground shadow disc
  const shadowGeo = new THREE.CircleGeometry(1, 24);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(shadowGeo, sharedShadowMat.clone());
  shadow.position.y = 0.88;

  // Selection ring on ground
  const dims = CATEGORY_DIMS[track.category];
  const r = Math.max(dims.length, dims.span) * 0.65;
  const ringGeo = new THREE.RingGeometry(r, r + 4.5, 40);
  ringGeo.rotateX(-Math.PI / 2);
  const selectionRing = new THREE.Mesh(
    ringGeo,
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  selectionRing.position.y = 1.05;
  selectionRing.visible = false;

  container.add(shadow, selectionRing, airframeHolder);

  return {
    container,
    airframeHolder,
    airframe,
    shadow,
    headlight,
    navRed,
    navGreen,
    beacon,
    strobeLeft,
    strobeRight,
    tug,
    selectionRing,
    lastKey: key,
  };
}

export function updateAircraft3DNode(
  node: Aircraft3DNode,
  track: TrackedAircraft,
  cameraDistance: number,
  nightMix: number,
  isSelected: boolean,
  nowMs: number,
): void {
  const dims = CATEGORY_DIMS[track.category];
  const desiredKey = `${track.category}:${track.livery}:${track.icaoType.startsWith('B74') ? '4' : '2'}`;
  if (node.lastKey !== desiredKey) {
    node.airframeHolder.remove(node.airframe);
    node.airframe = getAirframeTemplate(track).clone();
    node.airframeHolder.add(node.airframe);
    node.lastKey = desiredKey;
  }

  // World position: X = East, Y = altitude UP, Z = South
  const worldY = track.onGround ? 0.85 : altitudeFtToWorldY(track.altitudeFt);
  node.container.position.set(track.x, 0, track.y);
  node.airframeHolder.position.set(0, worldY, 0);

  // Keep parked jets close to 1:1 true scale at gates; boost moving/overview aircraft for clarity
  const minScale = track.phase === 'PARKED' && cameraDistance < 2200 ? 0.92 : 1.15;
  const desiredWorldSpan = Math.max(
    dims.span * minScale,
    cameraDistance * (dims.span > 70 ? 0.038 : dims.span > 50 ? 0.032 : 0.025),
  );
  const scaleFactor = Math.max(minScale, Math.min(4.8, desiredWorldSpan / dims.span));
  node.airframeHolder.scale.setScalar(scaleFactor);

  // Exact 3D attitude: Yaw (-heading), Pitch (+pitch), Roll (-roll)
  node.airframeHolder.rotation.set(
    (track.pitchDeg * Math.PI) / 180,
    -(track.heading * Math.PI) / 180,
    -(track.rollDeg * Math.PI) / 180,
    'YXZ',
  );

  // Ground shadow directly beneath aircraft
  const aglFt = track.onGround ? 0 : Math.max(0, track.altitudeFt - 392);
  const shadowRad = dims.span * 0.42 * scaleFactor;
  node.shadow.scale.set(shadowRad, 1, shadowRad * 1.15);
  (node.shadow.material as THREE.MeshBasicMaterial).opacity = track.onGround
    ? 0.25 * (1 - nightMix * 0.6)
    : Math.max(0.05, 0.22 - aglFt / 11000) * (1 - nightMix * 0.65);

  // Wingtip lights placement
  const halfSpan = dims.span * 0.5;
  const tipZ = -dims.length * 0.15 + dims.wingSweep + dims.length * 0.04;
  const tipY = dims.fuselageWidth * 0.45 + halfSpan * 0.055;

  const isActive = track.phase !== 'PARKED';
  node.navRed.visible = isActive;
  node.navGreen.visible = isActive;
  node.navRed.position.set(-halfSpan, tipY, tipZ);
  node.navGreen.position.set(halfSpan, tipY, tipZ);

  const beaconPhase = ((nowMs + track.hex.charCodeAt(0) * 137) % 900) / 900;
  node.beacon.visible = isActive && beaconPhase < 0.22;
  node.beacon.position.set(0, dims.fuselageWidth * 1.05, 0);

  const airborneOrRunway =
    !track.onGround ||
    track.phase === 'TAKEOFF' ||
    track.phase === 'LANDING' ||
    track.phase === 'LINEUP';
  const strobeCycle =
    ((nowMs + track.hex.charCodeAt(1 % track.hex.length) * 97) % 1300) / 1300;
  const strobeOn =
    isActive &&
    airborneOrRunway &&
    (strobeCycle < 0.07 || (strobeCycle > 0.13 && strobeCycle < 0.2));
  node.strobeLeft.visible = strobeOn;
  node.strobeRight.visible = strobeOn;
  node.strobeLeft.position.set(-halfSpan, tipY, tipZ + 1.5);
  node.strobeRight.position.set(halfSpan, tipY, tipZ + 1.5);

  // Night landing light volumetric beam
  const lightsNeeded =
    nightMix > 0.2 &&
    isActive &&
    (track.phase === 'FINAL' ||
      track.phase === 'LANDING' ||
      track.phase === 'TAKEOFF' ||
      track.phase === 'LINEUP' ||
      track.phase === 'TAXI_OUT' ||
      track.phase === 'TAXI_IN');
  node.headlight.visible = lightsNeeded;
  if (lightsNeeded) {
    const landingBeam =
      track.phase === 'FINAL' || track.phase === 'TAKEOFF' || track.phase === 'LANDING';
    (node.headlight.material as THREE.MeshBasicMaterial).opacity =
      nightMix * (landingBeam ? 0.22 : 0.11);
    node.headlight.scale.set(
      landingBeam ? 1.15 : 0.65,
      landingBeam ? 0.8 : 0.45,
      landingBeam ? 1.15 : 0.45,
    );
  }

  // Pushback tractor
  if (track.phase === 'PUSHBACK') {
    node.tug.visible = true;
    node.tug.position.set(0, 0, -dims.length * 0.5 - 9);
  } else {
    node.tug.visible = false;
  }

  // Selection ring stays anchored on the ground plane beneath aircraft
  node.selectionRing.visible = isSelected;
  if (isSelected) {
    node.selectionRing.position.y = 1.15;
    const pulse = scaleFactor * (1 + Math.sin(nowMs * 0.005) * 0.05);
    node.selectionRing.scale.setScalar(pulse);
  }
}
