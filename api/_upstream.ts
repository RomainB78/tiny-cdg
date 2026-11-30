export const TRAFFIC_ADSBFI_URL =
  'https://opendata.adsb.fi/api/v2/lat/49.0097/lon/2.5479/dist/25';
export const TRAFFIC_ADSBLOL_URL =
  'https://api.adsb.lol/v2/point/49.0097/2.5479/25';
export const TRAFFIC_OPENSKY_URL =
  'https://opensky-network.org/api/states/all?lamin=48.80&lomin=2.15&lamax=49.22&lomax=2.95';

export const METAR_AW_URL =
  'https://aviationweather.gov/api/data/metar?ids=LFPG&format=json';
export const METAR_NOAA_URL =
  'https://tgftp.nws.noaa.gov/data/observations/metar/stations/LFPG.TXT';

export interface NormalizedAdsbRecord {
  hex: string;
  flight?: string;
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
      string, // 0: icao24
      string | null, // 1: callsign
      string, // 2: origin_country
      number | null, // 3: time_position
      number, // 4: last_contact
      number | null, // 5: lon
      number | null, // 6: lat
      number | null, // 7: baro_altitude (m)
      boolean, // 8: on_ground
      number | null, // 9: velocity (m/s)
      number | null, // 10: true_track (deg)
      number | null, // 11: vertical_rate (m/s)
      number[] | null, // 12: sensors
      number | null, // 13: geo_altitude (m)
      string | null, // 14: squawk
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
        'User-Agent': 'TinyCDG/1.0',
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

async function fetchAdsbV2(
  url: string,
  name: string,
): Promise<{ name: string; records: NormalizedAdsbRecord[] }> {
  const data = await fetchJsonWithTimeout<RawAdsbResponse>(url, 4800);
  const list = Array.isArray(data.aircraft)
    ? data.aircraft
    : Array.isArray(data.ac)
      ? data.ac
      : null;
  if (!list) throw new Error(`${name} invalid payload`);
  return { name, records: list };
}

async function fetchOpenSky(): Promise<{ name: string; records: NormalizedAdsbRecord[] }> {
  const nowMs = Date.now();
  if (nowMs - openSkyCache.fetchedAtMs < OPEN_SKY_TTL_MS && openSkyCache.records.length > 0) {
    return { name: 'opensky(cached)', records: openSkyCache.records };
  }

  const data = await fetchJsonWithTimeout<OpenSkyResponse>(TRAFFIC_OPENSKY_URL, 5000);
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
    const altFt =
      onGround
        ? 'ground'
        : typeof baroAltM === 'number'
          ? Math.round(baroAltM * 3.28084)
          : undefined;
    const gsKt = typeof s[9] === 'number' ? Math.round(s[9] * 1.94384 * 10) / 10 : undefined;
    const track = typeof s[10] === 'number' ? s[10] : undefined;
    const vrateFpm = typeof s[11] === 'number' ? Math.round(s[11] * 196.8504) : undefined;
    const seenPos =
      typeof s[3] === 'number'
        ? Math.max(0, Math.round((nowSec - s[3]) * 10) / 10)
        : Math.max(0, Math.round((nowSec - s[4]) * 10) / 10);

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
    });
  }

  openSkyCache = { fetchedAtMs: nowMs, records };
  return { name: 'opensky', records };
}

function mergeRecord(
  existing: NormalizedAdsbRecord,
  incoming: NormalizedAdsbRecord,
): NormalizedAdsbRecord {
  const existingAge = existing.seen_pos ?? 999;
  const incomingAge = incoming.seen_pos ?? 999;
  const fresher = incomingAge < existingAge ? incoming : existing;
  const older = fresher === incoming ? existing : incoming;

  return {
    ...older,
    ...fresher,
    hex: existing.hex,
    flight: fresher.flight?.trim() || older.flight?.trim() || undefined,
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
  // Primary: AviationWeather.gov official JSON API
  try {
    const data = await fetchJsonWithTimeout<unknown>(METAR_AW_URL, 6500);
    const record = Array.isArray(data) && data.length > 0 ? data[0] : data;
    if (record && typeof record === 'object' && 'rawOb' in record) {
      return record as Record<string, unknown>;
    }
  } catch {
    // Fall through to NOAA NWS raw METAR endpoint
  }

  // Fallback: Official NOAA NWS TGFTP LFPG METAR text file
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
