import type { ThemeOverride } from '../types/traffic';

const LFPG_LAT = 49.0097;
const LFPG_LON = 2.5479;

export interface SolarState {
  parisTimeStr: string;
  parisDateStr: string;
  hourDecimal: number;
  elevationDeg: number;
  azimuthDeg: number;
  nightMix: number; // 0 = bright day, 1 = deep night
  isNightUi: boolean;
  periodLabel: 'JOUR' | 'CRÉPUSCULE' | 'NUIT';
}

function getParisParts(now: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  timeStr: string;
  dateStr: string;
} {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  const second = Number(parts.second);
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour,
    minute,
    second,
    timeStr: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`,
    dateStr: `${parts.day}/${parts.month}/${parts.year}`,
  };
}

export function computeSolarState(now: Date, override: ThemeOverride): SolarState {
  const paris = getParisParts(now);

  // Day of year in UTC + solar declination & equation of time (NOAA simplified)
  const startOfYear = Date.UTC(now.getUTCFullYear(), 0, 1);
  const dayOfYear = Math.floor((now.getTime() - startOfYear) / 86400000) + 1;
  const utcHours =
    now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;

  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (utcHours - 12) / 24);
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const trueSolarTimeMin = ((utcHours * 60 + eqTime + 4 * LFPG_LON) % 1440 + 1440) % 1440;
  const hourAngleRad = ((trueSolarTimeMin / 4 - 180) * Math.PI) / 180;
  const latRad = (LFPG_LAT * Math.PI) / 180;

  const sinAlt =
    Math.sin(latRad) * Math.sin(decl) +
    Math.cos(latRad) * Math.cos(decl) * Math.cos(hourAngleRad);
  const elevationRad = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const elevationDeg = (elevationRad * 180) / Math.PI;

  const cosAz =
    (Math.sin(decl) - Math.sin(latRad) * sinAlt) /
    (Math.cos(latRad) * Math.cos(elevationRad) + 1e-6);
  let azimuthDeg = (Math.acos(Math.max(-1, Math.min(1, cosAz))) * 180) / Math.PI;
  if (hourAngleRad > 0) azimuthDeg = 360 - azimuthDeg;

  let nightMix: number;
  if (override === 'day') {
    nightMix = 0;
  } else if (override === 'night') {
    nightMix = 1;
  } else {
    // Smooth astronomical transition between +8 deg (bright day) and -6 deg (full civil night)
    const t = Math.max(0, Math.min(1, (8 - elevationDeg) / 14));
    nightMix = t * t * (3 - 2 * t);
  }

  const periodLabel: SolarState['periodLabel'] =
    nightMix < 0.2 ? 'JOUR' : nightMix > 0.78 ? 'NUIT' : 'CRÉPUSCULE';

  return {
    parisTimeStr: paris.timeStr,
    parisDateStr: paris.dateStr,
    hourDecimal: paris.hour + paris.minute / 60,
    elevationDeg: override === 'day' ? 38 : override === 'night' ? -22 : elevationDeg,
    azimuthDeg: override === 'day' ? 205 : azimuthDeg,
    nightMix,
    isNightUi: nightMix >= 0.48,
    periodLabel,
  };
}
