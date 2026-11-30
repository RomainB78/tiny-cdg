export interface MapPalette {
  bg: number;
  grass: number;
  water: number;
  apron: number;
  apronBorder: number;
  taxiway: number;
  taxiwayLine: number;
  runway: number;
  runwayShoulder: number;
  motorway: number;
  motorwayTunnel: number;
  bridgeDeck: number;
  bridgeShadow: number;
  terminalRoof: number;
  terminalSide: number;
  terminalGlass: number;
  cargoRoof: number;
  cargoSide: number;
  buildingRoof: number;
  buildingSide: number;
  towerRoof: number;
  towerGlass: number;
  shadowAlpha: number;
}

function mixChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

export function lerpColor(dayHex: number, nightHex: number, t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const ar = (dayHex >> 16) & 0xff;
  const ag = (dayHex >> 8) & 0xff;
  const ab = dayHex & 0xff;
  const br = (nightHex >> 16) & 0xff;
  const bg = (nightHex >> 8) & 0xff;
  const bb = nightHex & 0xff;
  return (
    (mixChannel(ar, br, clamped) << 16) |
    (mixChannel(ag, bg, clamped) << 8) |
    mixChannel(ab, bb, clamped)
  );
}

export const DAY_PALETTE: MapPalette = {
  bg: 0xd9e0d3,
  grass: 0xc5d2ba,
  water: 0x8db4c8,
  apron: 0xe7e9e3,
  apronBorder: 0xcad0c5,
  taxiway: 0x5c646d,
  taxiwayLine: 0xd9b54a,
  runway: 0x2c323b,
  runwayShoulder: 0x414852,
  motorway: 0x8f97a0,
  motorwayTunnel: 0x3b424c,
  bridgeDeck: 0x67707a,
  bridgeShadow: 0x1e2530,
  terminalRoof: 0xf7f5ef,
  terminalSide: 0xd4cfc2,
  terminalGlass: 0x93b6cc,
  cargoRoof: 0xe6e8eb,
  cargoSide: 0xc3c9d1,
  buildingRoof: 0xe1e3df,
  buildingSide: 0xc7cbc5,
  towerRoof: 0xffffff,
  towerGlass: 0x38bdf8,
  shadowAlpha: 0.16,
};

export const NIGHT_PALETTE: MapPalette = {
  bg: 0x090f19,
  grass: 0x0e1822,
  water: 0x08192e,
  apron: 0x1a2436,
  apronBorder: 0x243147,
  taxiway: 0x131b28,
  taxiwayLine: 0x4e4321,
  runway: 0x0a0f17,
  runwayShoulder: 0x141d29,
  motorway: 0x1c2533,
  motorwayTunnel: 0x070a10,
  bridgeDeck: 0x1c2636,
  bridgeShadow: 0x020408,
  terminalRoof: 0x1f2b3d,
  terminalSide: 0x121a27,
  terminalGlass: 0xf59e0b,
  cargoRoof: 0x192231,
  cargoSide: 0x0f1622,
  buildingRoof: 0x161f2d,
  buildingSide: 0x0d131d,
  towerRoof: 0x2a3950,
  towerGlass: 0xfbbf24,
  shadowAlpha: 0.34,
};

export function interpolatePalette(nightMix: number): MapPalette {
  const t = Math.max(0, Math.min(1, nightMix));
  return {
    bg: lerpColor(DAY_PALETTE.bg, NIGHT_PALETTE.bg, t),
    grass: lerpColor(DAY_PALETTE.grass, NIGHT_PALETTE.grass, t),
    water: lerpColor(DAY_PALETTE.water, NIGHT_PALETTE.water, t),
    apron: lerpColor(DAY_PALETTE.apron, NIGHT_PALETTE.apron, t),
    apronBorder: lerpColor(DAY_PALETTE.apronBorder, NIGHT_PALETTE.apronBorder, t),
    taxiway: lerpColor(DAY_PALETTE.taxiway, NIGHT_PALETTE.taxiway, t),
    taxiwayLine: lerpColor(DAY_PALETTE.taxiwayLine, NIGHT_PALETTE.taxiwayLine, t),
    runway: lerpColor(DAY_PALETTE.runway, NIGHT_PALETTE.runway, t),
    runwayShoulder: lerpColor(DAY_PALETTE.runwayShoulder, NIGHT_PALETTE.runwayShoulder, t),
    motorway: lerpColor(DAY_PALETTE.motorway, NIGHT_PALETTE.motorway, t),
    motorwayTunnel: lerpColor(DAY_PALETTE.motorwayTunnel, NIGHT_PALETTE.motorwayTunnel, t),
    bridgeDeck: lerpColor(DAY_PALETTE.bridgeDeck, NIGHT_PALETTE.bridgeDeck, t),
    bridgeShadow: lerpColor(DAY_PALETTE.bridgeShadow, NIGHT_PALETTE.bridgeShadow, t),
    terminalRoof: lerpColor(DAY_PALETTE.terminalRoof, NIGHT_PALETTE.terminalRoof, t),
    terminalSide: lerpColor(DAY_PALETTE.terminalSide, NIGHT_PALETTE.terminalSide, t),
    terminalGlass: lerpColor(DAY_PALETTE.terminalGlass, NIGHT_PALETTE.terminalGlass, t),
    cargoRoof: lerpColor(DAY_PALETTE.cargoRoof, NIGHT_PALETTE.cargoRoof, t),
    cargoSide: lerpColor(DAY_PALETTE.cargoSide, NIGHT_PALETTE.cargoSide, t),
    buildingRoof: lerpColor(DAY_PALETTE.buildingRoof, NIGHT_PALETTE.buildingRoof, t),
    buildingSide: lerpColor(DAY_PALETTE.buildingSide, NIGHT_PALETTE.buildingSide, t),
    towerRoof: lerpColor(DAY_PALETTE.towerRoof, NIGHT_PALETTE.towerRoof, t),
    towerGlass: lerpColor(DAY_PALETTE.towerGlass, NIGHT_PALETTE.towerGlass, t),
    shadowAlpha: DAY_PALETTE.shadowAlpha + (NIGHT_PALETTE.shadowAlpha - DAY_PALETTE.shadowAlpha) * t,
  };
}
