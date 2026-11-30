export const TRAFFIC_FR24_URL =
  'https://data-cloud.flightradar24.com/zones/fcgi/feed.js?bounds=49.15,48.87,2.28,2.85&faa=1&satellite=1&mlat=1&flarm=1&adsb=1&gnd=1&air=1&vehicles=0&estimated=1&maxage=14400&gliders=0&stats=0';
export const TRAFFIC_ADSBFI_URL =
  'https://opendata.adsb.fi/api/v2/lat/49.0097/lon/2.5479/dist/22';
export const TRAFFIC_ADSBLOL_URL =
  'https://api.adsb.lol/v2/point/49.0097/2.5479/22';
export const TRAFFIC_OPENSKY_URL =
  'https://opensky-network.org/api/states/all?lamin=48.85&lomin=2.20&lamax=49.18&lomax=2.90';

export const METAR_AW_URL =
  'https://aviationweather.gov/api/data/metar?ids=LFPG&format=json';
export const METAR_NOAA_URL =
  'https://tgftp.nws.noaa.gov/data/observations/metar/stations/LFPG.TXT';

export interface NormalizedAdsbRecord {
  hex: string;
  flight?: string;
  iataFlight?: string;
  airlineIcao?: string;
  origin?: string;
  dest?: string;
  r?: string;
  t?: string;
  desc?: string;
  alt_baro?: number | 'ground';
  alt_geom?: number;
  gs?: number;
  track?: number;
  true_heading?: number;
  mag_heading?: number;
  baro_rate?: number;
  geom_rate?: number;
  squawk?: string;
  category?: string;
  lat?: number;
  lon?: number;
  seen?: number;
  seen_pos?: number;
  reportTsSec?: number;
  source?: string;
}

export interface TrafficProxyPayload {
  now: number;
  source: string;
  sources: string[];
  ac: NormalizedAdsbRecord[];
}

interface RawAdsbResponse {
  now?: number;
  ac?: NormalizedAdsbRecord[];
  aircraft?: NormalizedAdsbRecord[];
}

interface OpenSkyResponse {
  time?: number;
  states?: Array<
    [
      string,
      string | null,
      string,
      number | null,
      number,
      number | null,
      number | null,
      number | null,
      boolean,
      number | null,
      number | null,
      number | null,
      number[] | null,
      number | null,
      string | null,
    ]
  >;
}

const OPEN_SKY_TTL_MS = 10_000;
let openSkyCache: { fetchedAtMs: number; records: NormalizedAdsbRecord[] } = {
  fetchedAtMs: 0,
  records: [],
};

async function fetchJsonWithTimeout<T>(url: string, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TinyCDG/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFr24(): Promise<{ name: string; records: NormalizedAdsbRecord[] }> {
  const raw = await fetchJsonWithTimeout<Record<string, unknown>>(TRAFFIC_FR24_URL, 4800);
  const nowSec = Date.now() / 1000;
  const records: NormalizedAdsbRecord[] = [];

  for (const val of Object.values(raw)) {
    if (!Array.isArray(val) || val.length < 15) continue;
    const hex = typeof val[0] === 'string' ? val[0].trim().toLowerCase() : '';
    const lat = typeof val[1] === 'number' ? val[1] : null;
    const lon = typeof val[2] === 'number' ? val[2] : null;
    if (!hex || lat === null || lon === null) continue;

    const track = typeof val[3] === 'number' ? val[3] : undefined;
    const altVal = typeof val[4] === 'number' ? val[4] : undefined;
    const gs = typeof val[5] === 'number' ? val[5] : undefined;
    const squawk = typeof val[6] === 'string' && val[6] ? val[6] : undefined;
    const icaoType = typeof val[8] === 'string' && val[8] ? val[8].trim().toUpperCase() : undefined;
    const reg = typeof val[9] === 'string' && val[9] ? val[9].trim().toUpperCase() : undefined;
    const tsSec = typeof val[10] === 'number' ? val[10] : nowSec;
    const origin = typeof val[11] === 'string' && val[11] ? val[11].trim().toUpperCase() : undefined;
    const dest = typeof val[12] === 'string' && val[12] ? val[12].trim().toUpperCase() : undefined;
    const iataFlight = typeof val[13] === 'string' && val[13] ? val[13].trim().toUpperCase() : undefined;
    const onGround = val[14] === 1 || val[14] === true;
    const vrate = typeof val[15] === 'number' ? val[15] : undefined;
    const callsign = typeof val[16] === 'string' && val[16] ? val[16].trim().toUpperCase() : undefined;
    const airlineIcao = typeof val[18] === 'string' && val[18] ? val[18].trim().toUpperCase() : undefined;

    records.push({
      hex,
      flight: callsign || iataFlight,
      iataFlight,
      airlineIcao,
      origin,
      dest,
      r: reg,
      t: icaoType,
      alt_baro: onGround ? 'ground' : altVal,
      gs,
      track,
      baro_rate: vrate,
      squawk,
      lat,
      lon,
      seen_pos: Math.max(0, Math.round((nowSec - tsSec) * 10) / 10),
      reportTsSec: tsSec,
      source: 'fr24',
    });
  }

  return { name: 'fr24', records };
}

async function fetchAdsbV2(
  url: string,
  name: string,
): Promise<{ name: string; records: NormalizedAdsbRecord[] }> {
  const data = await fetchJsonWithTimeout<RawAdsbResponse>(url, 4500);
  const nowSec = typeof data.now === 'number' ? data.now : Date.now() / 1000;
  const list = Array.isArray(data.aircraft)
    ? data.aircraft
    : Array.isArray(data.ac)
      ? data.ac
      : null;
  if (!list) throw new Error(`${name} invalid payload`);
  const records = list.map((rec) => ({
    ...rec,
    reportTsSec: nowSec - (rec.seen_pos ?? rec.seen ?? 0),
    source: name,
  }));
  return { name, records };
}

async function fetchOpenSky(): Promise<{ name: string; records: NormalizedAdsbRecord[] }> {
  const nowMs = Date.now();
  if (nowMs - openSkyCache.fetchedAtMs < OPEN_SKY_TTL_MS && openSkyCache.records.length > 0) {
    return { name: 'opensky(cached)', records: openSkyCache.records };
  }

  const data = await fetchJsonWithTimeout<OpenSkyResponse>(TRAFFIC_OPENSKY_URL, 4800);
  const nowSec = typeof data.time === 'number' ? data.time : nowMs / 1000;
  const states = Array.isArray(data.states) ? data.states : [];
  const records: NormalizedAdsbRecord[] = [];

  for (const s of states) {
    const hex = (s[0] ?? '').trim().toLowerCase();
    const lon = s[5];
    const lat = s[6];
    if (!hex || typeof lat !== 'number' || typeof lon !== 'number') continue;

    const onGround = Boolean(s[8]);
    const baroAltM = typeof s[7] === 'number' ? s[7] : s[13];
    const altFt = onGround
      ? 'ground'
      : typeof baroAltM === 'number'
        ? Math.round(baroAltM * 3.28084)
        : undefined;
    const gsKt = typeof s[9] === 'number' ? Math.round(s[9] * 1.94384 * 10) / 10 : undefined;
    const track = typeof s[10] === 'number' ? s[10] : undefined;
    const vrateFpm = typeof s[11] === 'number' ? Math.round(s[11] * 196.8504) : undefined;
    const tsSec = typeof s[3] === 'number' ? s[3] : s[4];
    const seenPos = Math.max(0, Math.round((nowSec - tsSec) * 10) / 10);

    records.push({
      hex,
      flight: s[1] ? s[1].trim() : undefined,
      lat,
      lon,
      alt_baro: altFt,
      gs: gsKt,
      track,
      baro_rate: vrateFpm,
      squawk: s[14] ?? undefined,
      seen_pos: seenPos,
      seen: Math.max(0, Math.round((nowSec - s[4]) * 10) / 10),
      reportTsSec: tsSec,
      source: 'opensky',
    });
  }

  openSkyCache = { fetchedAtMs: nowMs, records };
  return { name: 'opensky', records };
}

function sourceRank(src?: string): number {
  if (src === 'adsb.fi') return 4;
  if (src === 'adsb.lol') return 3;
  if (src === 'fr24') return 2;
  return 1;
}

function mergeRecord(
  existing: NormalizedAdsbRecord,
  incoming: NormalizedAdsbRecord,
): NormalizedAdsbRecord {
  const tsA = existing.reportTsSec ?? 0;
  const tsB = incoming.reportTsSec ?? 0;
  // Prefer higher-precision ADS-B when timestamps are within 2.5s; otherwise strictly prefer newest timestamp
  const useIncomingPos =
    Math.abs(tsB - tsA) <= 2.5
      ? sourceRank(incoming.source) > sourceRank(existing.source)
      : tsB > tsA;

  const fresher = useIncomingPos ? incoming : existing;
  const older = fresher === incoming ? existing : incoming;

  return {
    ...older,
    ...fresher,
    hex: existing.hex,
    flight: fresher.flight?.trim() || older.flight?.trim() || undefined,
    iataFlight: fresher.iataFlight || older.iataFlight,
    airlineIcao: fresher.airlineIcao || older.airlineIcao,
    origin: fresher.origin || older.origin,
    dest: fresher.dest || older.dest,
    r: fresher.r?.trim() || older.r?.trim() || undefined,
    t: fresher.t?.trim() || older.t?.trim() || undefined,
    desc: fresher.desc?.trim() || older.desc?.trim() || undefined,
    category: fresher.category || older.category,
    squawk: fresher.squawk || older.squawk,
    alt_baro: fresher.alt_baro !== undefined ? fresher.alt_baro : older.alt_baro,
    gs: fresher.gs !== undefined ? fresher.gs : older.gs,
    track: fresher.track !== undefined ? fresher.track : older.track,
    true_heading: fresher.true_heading !== undefined ? fresher.true_heading : older.true_heading,
    mag_heading: fresher.mag_heading !== undefined ? fresher.mag_heading : older.mag_heading,
    baro_rate: fresher.baro_rate !== undefined ? fresher.baro_rate : older.baro_rate,
  };
}

export async function getLiveTraffic(): Promise<TrafficProxyPayload> {
  const results = await Promise.allSettled([
    fetchFr24(),
    fetchAdsbV2(TRAFFIC_ADSBFI_URL, 'adsb.fi'),
    fetchAdsbV2(TRAFFIC_ADSBLOL_URL, 'adsb.lol'),
    fetchOpenSky(),
  ]);

  const merged = new Map<string, NormalizedAdsbRecord>();
  const activeSources: string[] = [];

  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    activeSources.push(r.value.name);
    for (const rec of r.value.records) {
      if (!rec.hex || typeof rec.lat !== 'number' || typeof rec.lon !== 'number') continue;
      const key = rec.hex.trim().toLowerCase();
      const normalized = { ...rec, hex: key };
      const prev = merged.get(key);
      merged.set(key, prev ? mergeRecord(prev, normalized) : normalized);
    }
  }

  if (activeSources.length === 0) {
    const errors = results
      .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
      .map((r) => (r.reason instanceof Error ? r.reason.message : String(r.reason)));
    throw new Error(`All ADS-B feeds failed (${errors.join('; ')})`);
  }

  return {
    now: Date.now() / 1000,
    source: activeSources.join(' + '),
    sources: activeSources,
    ac: Array.from(merged.values()),
  };
}

export async function getLiveMetar(): Promise<Record<string, unknown>> {
  try {
    const data = await fetchJsonWithTimeout<unknown>(METAR_AW_URL, 6500);
    const record = Array.isArray(data) && data.length > 0 ? data[0] : data;
    if (record && typeof record === 'object' && 'rawOb' in record) {
      return record as Record<string, unknown>;
    }
  } catch {
    // Fall through to NOAA NWS raw METAR endpoint
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch(METAR_NOAA_URL, {
      signal: controller.signal,
      headers: { 'User-Agent': 'TinyCDG/1.0' },
    });
    if (!res.ok) {
      throw new Error(`NOAA METAR HTTP ${res.status}`);
    }
    const text = (await res.text()).trim();
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const metarLine = lines.find((l) => l.startsWith('LFPG')) ?? lines[lines.length - 1] ?? '';
    if (!metarLine) {
      throw new Error('NOAA METAR empty');
    }
    return {
      icaoId: 'LFPG',
      rawOb: metarLine.startsWith('METAR') ? metarLine : `METAR ${metarLine}`,
      source: 'noaa-tgftp',
    };
  } finally {
    clearTimeout(timer);
  }
}
