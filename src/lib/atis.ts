import type { MetarData, ParsedWeather, RawAdsbAircraft, RunwayConfigMode } from '../types/traffic';

const DEFAULT_RAW_METAR =
  'METAR LFPG 301830Z 25009KT 9999 FEW035 SCT080 11/06 Q1018 NOSIG';

function parseVisibilityMeters(rawOb: string, visibMiles?: number | string): number {
  if (/\bCAVOK\b/.test(rawOb)) return 10000;
  // Standard European 4-digit visibility after wind/VRB (or before weather)
  const m = rawOb.match(/\b(?:KT|MPS)\s+(?:[0-9]{3}V[0-9]{3}\s+)?([0-9]{4})\b/);
  if (m) {
    const val = Number(m[1]);
    if (!Number.isNaN(val)) return val === 9999 ? 10000 : val;
  }
  if (typeof visibMiles === 'number') {
    return Math.round(visibMiles * 1609.34);
  }
  if (typeof visibMiles === 'string') {
    const cleaned = parseFloat(visibMiles.replace('+', ''));
    if (!Number.isNaN(cleaned)) return Math.round(cleaned * 1609.34);
  }
  return 10000;
}

function parseCondition(rawOb: string, cover?: string, wxString?: string): ParsedWeather['condition'] {
  const combined = `${rawOb} ${wxString ?? ''}`.toUpperCase();
  if (/\b\+?TS|\bVCTS|\bTSRA/.test(combined)) return 'storm';
  if (/\b[+-]?SN\b|\bSHSN\b|\bSG\b/.test(combined)) return 'snow';
  if (/\b[+-]?(RA|DZ|SHRA)\b/.test(combined)) return 'rain';
  if (/\b(FG|FZFG|BCFG|MIFG)\b/.test(combined)) return 'fog';
  if (/\b(BR|HZ)\b/.test(combined)) return 'mist';
  if (cover === 'OVC' || cover === 'BKN' || /\b(OVC|BKN)[0-9]{3}/.test(combined)) return 'clouds';
  return 'clear';
}

function parseWindFromRaw(rawOb: string): {
  dir: number | null;
  variable: boolean;
  speed: number;
  gust: number | null;
} {
  const m = rawOb.match(/\b(VRB|[0-9]{3})([0-9]{2,3})(?:G([0-9]{2,3}))?KT\b/);
  if (!m) return { dir: 250, variable: false, speed: 8, gust: null };
  return {
    dir: m[1] === 'VRB' ? null : Number(m[1]),
    variable: m[1] === 'VRB',
    speed: Number(m[2]),
    gust: m[3] ? Number(m[3]) : null,
  };
}

export function parseMetarAndAtis(
  metar: MetarData | null,
  runwayConfig: RunwayConfigMode,
): ParsedWeather {
  const rawOb = (metar?.rawOb && metar.rawOb.trim()) || DEFAULT_RAW_METAR;
  const fallbackWind = parseWindFromRaw(rawOb);

  const windVariable = metar?.wdir === 'VRB' || (metar?.wdir == null && fallbackWind.variable);
  const windDirDeg =
    typeof metar?.wdir === 'number'
      ? metar.wdir
      : windVariable
        ? null
        : fallbackWind.dir;
  const windSpeedKt = typeof metar?.wspd === 'number' ? metar.wspd : fallbackWind.speed;
  const windGustKt = typeof metar?.wgst === 'number' ? metar.wgst : fallbackWind.gust;
  const tempC = typeof metar?.temp === 'number' ? Math.round(metar.temp) : 11;
  const dewpointC = typeof metar?.dewp === 'number' ? Math.round(metar.dewp) : 6;
  const qnhHpa = typeof metar?.altim === 'number' ? Math.round(metar.altim) : 1018;
  const visibilityM = parseVisibilityMeters(rawOb, metar?.visib);
  const condition = parseCondition(rawOb, metar?.cover, metar?.wxString);

  let ceilingFt: number | null = null;
  if (Array.isArray(metar?.clouds)) {
    for (const c of metar.clouds) {
      if ((c.cover === 'BKN' || c.cover === 'OVC') && typeof c.base === 'number') {
        ceilingFt = ceilingFt == null ? c.base : Math.min(ceilingFt, c.base);
      }
    }
  }

  const timeMatch = rawOb.match(/\b[0-9]{2}([0-9]{2})([0-9]{2})Z\b/);
  const reportTimeLabel = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}Z` : 'LIVE Z';
  const letterIdx = timeMatch ? (Number(timeMatch[1]) + Math.floor(Number(timeMatch[2]) / 30)) % 26 : 10;
  const atisLetter = String.fromCharCode(65 + letterIdx);

  const arrRwys = runwayConfig === 'WEST' ? '27R / 26L' : '09L / 08R';
  const depRwys = runwayConfig === 'WEST' ? '27L / 26R' : '09R / 08L';
  const windStr = windVariable
    ? `VRB ${String(windSpeedKt).padStart(2, '0')}KT`
    : `${String(windDirDeg ?? 250).padStart(3, '0')}/${String(windSpeedKt).padStart(2, '0')}${windGustKt ? `G${windGustKt}` : ''}KT`;
  const visStr = visibilityM >= 10000 ? '10KM+' : `${visibilityM}M`;
  const rwyState = condition === 'rain' ? 'WET' : condition === 'snow' ? 'SLUSH/WET' : 'DRY';

  const atisLines = [
    `PARIS CDG ARR/DEP ATIS INFO ${atisLetter} · ${reportTimeLabel}`,
    `CONFIG ${runwayConfig === 'WEST' ? 'FACE OUEST (WEST OPS)' : 'FACE EST (EAST OPS)'}`,
    `EXP ILS APP RWY ${arrRwys} · DEP RWY ${depRwys}`,
    `RWY COND ${rwyState} · TRL 060 · TA 5000FT`,
    `WIND ${windStr} · VIS ${visStr} · T ${tempC}°C / DP ${dewpointC}°C`,
    `QNH ${qnhHpa} HPA · CAT ${metar?.fltCat ?? (visibilityM < 1500 ? 'IFR' : 'VFR')}`,
    rawOb.startsWith('METAR') ? rawOb : `METAR ${rawOb}`,
  ];

  return {
    rawOb,
    windDirDeg,
    windVariable,
    windSpeedKt,
    windGustKt,
    tempC,
    dewpointC,
    qnhHpa,
    visibilityM,
    condition,
    ceilingFt,
    flightCategory: metar?.fltCat ?? (visibilityM < 1500 ? 'LIFR' : visibilityM < 5000 ? 'IFR' : 'VFR'),
    reportTimeLabel,
    atisLetter,
    atisLines,
  };
}

function angleDiff(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

export function detectRunwayConfig(
  weather: ParsedWeather,
  rawTraffic: RawAdsbAircraft[],
): RunwayConfigMode {
  let westVotes = 0;
  let eastVotes = 0;

  for (const ac of rawTraffic) {
    if (ac.alt_baro === 'ground') continue;
    const alt = typeof ac.alt_baro === 'number' ? ac.alt_baro : 9999;
    if (alt > 7000) continue;
    const hdg = ac.track ?? ac.true_heading ?? ac.mag_heading;
    if (typeof hdg !== 'number') continue;
    if (angleDiff(hdg, 265) < 28) westVotes += 1;
    else if (angleDiff(hdg, 85) < 28) eastVotes += 1;
  }

  if (westVotes + eastVotes >= 1 && westVotes !== eastVotes) {
    return westVotes > eastVotes ? 'WEST' : 'EAST';
  }

  // Fallback to METAR wind (CDG uses West ops preferentially unless easterly >= 6 kt)
  if (!weather.windVariable && weather.windDirDeg !== null && weather.windSpeedKt >= 6) {
    if (weather.windDirDeg >= 25 && weather.windDirDeg <= 145) {
      return 'EAST';
    }
  }
  return 'WEST';
}
