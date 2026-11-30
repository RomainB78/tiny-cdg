export const TRAFFIC_PRIMARY_URL =
  'https://opendata.adsb.fi/api/v2/lat/49.0097/lon/2.5479/dist/15';
export const TRAFFIC_FALLBACK_URL =
  'https://api.adsb.lol/v2/point/49.0097/2.5479/15';
export const METAR_UPSTREAM_URL =
  'https://aviationweather.gov/api/data/metar?ids=LFPG&format=json';

export interface TrafficProxyPayload {
  now: number;
  source: string;
  ac: unknown[];
}

interface RawAdsbResponse {
  now?: number;
  ac?: unknown[];
  aircraft?: unknown[];
}

async function fetchTrafficSource(
  url: string,
  sourceName: string,
): Promise<TrafficProxyPayload> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'TinyCDG/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`${sourceName} HTTP ${res.status}`);
    }
    const data = (await res.json()) as RawAdsbResponse;
    const list = Array.isArray(data.aircraft)
      ? data.aircraft
      : Array.isArray(data.ac)
        ? data.ac
        : null;
    if (!list) {
      throw new Error(`${sourceName} invalid payload`);
    }
    return {
      now: typeof data.now === 'number' ? data.now : Date.now() / 1000,
      source: sourceName,
      ac: list,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function getLiveTraffic(): Promise<TrafficProxyPayload> {
  try {
    return await fetchTrafficSource(TRAFFIC_PRIMARY_URL, 'adsb.fi');
  } catch (primaryErr) {
    try {
      return await fetchTrafficSource(TRAFFIC_FALLBACK_URL, 'adsb.lol');
    } catch (fallbackErr) {
      const pMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
      const fMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
      throw new Error(`Traffic upstream failed (${pMsg}; ${fMsg})`);
    }
  }
}

export async function getLiveMetar(): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(METAR_UPSTREAM_URL, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'TinyCDG/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`METAR HTTP ${res.status}`);
    }
    const data = await res.json();
    const record = Array.isArray(data) && data.length > 0 ? data[0] : data;
    return (record && typeof record === 'object' ? record : {}) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
  }
}
