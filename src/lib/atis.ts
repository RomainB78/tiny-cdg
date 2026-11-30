import type { MetarData, ParsedWeather, RawAdsbAircraft, RunwayConfigMode } from '../types/traffic';

function parseVisibilityMeters(rawOb: string, visibMiles?: number | string): number | null {
  if (/\bCAVOK\b/.test(rawOb)) return 10000;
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
  return null;
}

function parseConditionAndLabel(
  rawOb: string,
  cover?: string,
  wxString?: string,
): { condition: ParsedWeather['condition']; wxLabel: string | null } {
  const combined = `${rawOb} ${wxString ?? ''}`.toUpperCase();
  if (/\b\+?TS|\bVCTS|\bTSRA/.test(combined)) return { condition: 'storm', wxLabel: 'Orage (TS)' };
  if (/\b[+-]?SN\b|\bSHSN\b|\bSG\b/.test(combined)) return { condition: 'snow', wxLabel: 'Neige (SN)' };
  if (/\b[+-]?(RA|DZ|SHRA)\b/.test(combined)) return { condition: 'rain', wxLabel: 'Pluie (RA)' };
  if (/\b(FG|FZFG|BCFG|MIFG)\b/.test(combined)) return { condition: 'fog', wxLabel: 'Brouillard (FG)' };
  if (/\b(BR|HZ)\b/.test(combined)) return { condition: 'mist', wxLabel: 'Brume (BR)' };
  if (cover === 'OVC' || cover === 'BKN' || /\b(OVC|BKN)[0-9]{3}/.test(combined)) {
    return { condition: 'clouds', wxLabel: 'Couvert / Nuageux' };
  }
  if (/\b(FEW|SCT)[0-9]{3}/.test(combined)) return { condition: 'clouds', wxLabel: 'Peu nuageux' };
  if (/\b(CAVOK|NSC|NCD|SKC|CLR)\b/.test(combined)) return { condition: 'clear', wxLabel: 'Ciel clair / CAVOK' };
  return { condition: null, wxLabel: null };
}

function parseWindFromRaw(rawOb: string): {
  dir: number | null;
  variable: boolean;
  speed: number | null;
  gust: number | null;
} {
  const m = rawOb.match(/\b(VRB|[0-9]{3})([0-9]{2,3})(?:G([0-9]{2,3}))?KT\b/);
  if (!m) return { dir: null, variable: false, speed: null, gust: null };
  return {
    dir: m[1] === 'VRB' ? null : Number(m[1]),
    variable: m[1] === 'VRB',
    speed: Number(m[2]),
    gust: m[3] ? Number(m[3]) : null,
  };
}

function parseTempDewFromRaw(rawOb: string): { temp: number | null; dewp: number | null } {
  const m = rawOb.match(/\b(M?[0-9]{2})\/(M?[0-9]{2})\b/);
  if (!m) return { temp: null, dewp: null };
  const parsePart = (s: string) => (s.startsWith('M') ? -Number(s.slice(1)) : Number(s));
  return { temp: parsePart(m[1]), dewp: parsePart(m[2]) };
}

function parseQnhFromRaw(rawOb: string): number | null {
  const m = rawOb.match(/\bQ([0-9]{4})\b/);
  return m ? Number(m[1]) : null;
}

function parseCloudsFromRaw(rawOb: string): { ceilingFt: number | null; summary: string | null } {
  const matches = Array.from(rawOb.matchAll(/\b(FEW|SCT|BKN|OVC|VV)([0-9]{3})(CB|TCU)?\b/g));
  if (matches.length === 0) {
    if (/\bCAVOK\b/.test(rawOb)) return { ceilingFt: null, summary: 'CAVOK' };
    if (/\b(NSC|NCD)\b/.test(rawOb)) return { ceilingFt: null, summary: 'Pas de nuage significatif' };
    return { ceilingFt: null, summary: null };
  }
  let ceilingFt: number | null = null;
  const parts: string[] = [];
  for (const m of matches) {
    const cover = m[1];
    const baseFt = Number(m[2]) * 100;
    const suffix = m[3] ?? '';
    parts.push(`${cover} ${baseFt} ft${suffix ? ` ${suffix}` : ''}`);
    if (cover === 'BKN' || cover === 'OVC' || cover === 'VV') {
      ceilingFt = ceilingFt == null ? baseFt : Math.min(ceilingFt, baseFt);
    }
  }
  return { ceilingFt, summary: parts.join(' · ') };
}

export function createInitialWeatherState(error: string | null = null): ParsedWeather {
  return {
    loaded: false,
    error,
    rawOb: '',
    windDirDeg: null,
    windVariable: false,
    windSpeedKt: null,
    windGustKt: null,
    tempC: null,
    dewpointC: null,
    qnhHpa: null,
    visibilityM: null,
    condition: null,
    ceilingFt: null,
    cloudsSummary: null,
    wxLabel: null,
    flightCategory: null,
    reportTimeLabel: null,
    metarLines: [],
  };
}

export function parseMetarAndAtis(
  metar: MetarData | null,
  runwayConfig: RunwayConfigMode,
): ParsedWeather {
  const rawOb = metar?.rawOb?.trim() ?? '';
  if (!rawOb) {
    return createInitialWeatherState();
  }

  const rawWind = parseWindFromRaw(rawOb);
  const rawTd = parseTempDewFromRaw(rawOb);
  const rawQnh = parseQnhFromRaw(rawOb);
  const rawClouds = parseCloudsFromRaw(rawOb);

  const windVariable = metar?.wdir === 'VRB' || (metar?.wdir == null && rawWind.variable);
  const windDirDeg =
    typeof metar?.wdir === 'number'
      ? metar.wdir
      : windVariable
        ? null
        : rawWind.dir;
  const windSpeedKt = typeof metar?.wspd === 'number' ? metar.wspd : rawWind.speed;
  const windGustKt = typeof metar?.wgst === 'number' ? metar.wgst : rawWind.gust;
  const tempC = typeof metar?.temp === 'number' ? Math.round(metar.temp) : rawTd.temp;
  const dewpointC = typeof metar?.dewp === 'number' ? Math.round(metar.dewp) : rawTd.dewp;
  const qnhHpa = typeof metar?.altim === 'number' ? Math.round(metar.altim) : rawQnh;
  const visibilityM = parseVisibilityMeters(rawOb, metar?.visib);
  const { condition, wxLabel } = parseConditionAndLabel(rawOb, metar?.cover, metar?.wxString);

  let ceilingFt: number | null = rawClouds.ceilingFt;
  if (Array.isArray(metar?.clouds)) {
    for (const c of metar.clouds) {
      if ((c.cover === 'BKN' || c.cover === 'OVC') && typeof c.base === 'number') {
        ceilingFt = ceilingFt == null ? c.base : Math.min(ceilingFt, c.base);
      }
    }
  }

  const timeMatch = rawOb.match(/\b[0-9]{2}([0-9]{2})([0-9]{2})Z\b/);
  const reportTimeLabel = timeMatch ? `${timeMatch[1]}:${timeMatch[2]} UTC` : null;

  let flightCategory = metar?.fltCat ?? null;
  if (!flightCategory && (visibilityM != null || ceilingFt != null)) {
    const v = visibilityM ?? 10000;
    const c = ceilingFt ?? 10000;
    if (v < 1600 || c < 500) flightCategory = 'LIFR';
    else if (v < 5000 || c < 1000) flightCategory = 'IFR';
    else if (v < 8000 || c < 3000) flightCategory = 'MVFR';
    else flightCategory = 'VFR';
  }

  const windStr =
    windSpeedKt == null
      ? '—'
      : windVariable
        ? `VRB ${String(windSpeedKt).padStart(2, '0')} KT`
        : `${String(windDirDeg ?? 0).padStart(3, '0')}° / ${String(windSpeedKt).padStart(2, '0')}${windGustKt ? `G${windGustKt}` : ''} KT`;
  const visStr =
    visibilityM == null ? '—' : visibilityM >= 10000 ? '≥ 10 km' : `${visibilityM} m`;

  const metarLines: string[] = [
    reportTimeLabel ? `Observation LFPG · ${reportTimeLabel}` : 'Observation LFPG',
    `Vent : ${windStr} · Visibilité : ${visStr}${wxLabel ? ` · ${wxLabel}` : ''}`,
    `Nuages : ${rawClouds.summary ?? '—'}${ceilingFt != null ? ` (Plafond ${ceilingFt} ft)` : ''}`,
    `Température : ${tempC != null ? `${tempC}°C` : '—'} · Point de rosée : ${dewpointC != null ? `${dewpointC}°C` : '—'} · QNH : ${qnhHpa != null ? `${qnhHpa} hPa` : '—'}`,
    `Config pistes déduite : ${runwayConfig === 'WEST' ? 'Face Ouest (26/27)' : 'Face Est (08/09)'}`,
    rawOb,
  ];

  return {
    loaded: true,
    error: null,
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
    cloudsSummary: rawClouds.summary,
    wxLabel,
    flightCategory,
    reportTimeLabel,
    metarLines,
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

  if (
    !weather.windVariable &&
    weather.windDirDeg !== null &&
    weather.windSpeedKt !== null &&
    weather.windSpeedKt >= 6
  ) {
    if (weather.windDirDeg >= 25 && weather.windDirDeg <= 145) {
      return 'EAST';
    }
  }
  return 'WEST';
}
