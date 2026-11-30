import type { AircraftCategory, LiveryId, SpotterEntry } from '../types/traffic';

export interface LiveryStyle {
  id: LiveryId;
  airlineName: string;
  airlineIcao: string;
  fuselageColor: number;
  wingColor: number;
  tailColor: number;
  accentColor: number;
  badgeHex: string;
  defaultZone: string;
  rarity: SpotterEntry['rarity'];
}

export const LIVERY_STYLES: Record<LiveryId, LiveryStyle> = {
  airfrance: {
    id: 'airfrance',
    airlineName: 'Air France',
    airlineIcao: 'AFR',
    fuselageColor: 0xf8fafc,
    wingColor: 0xe2e8f0,
    tailColor: 0x002157,
    accentColor: 0xed2939,
    badgeHex: '#002157',
    defaultZone: 'T2E',
    rarity: 'COMMON',
  },
  emirates: {
    id: 'emirates',
    airlineName: 'Emirates',
    airlineIcao: 'UAE',
    fuselageColor: 0xfefdf8,
    wingColor: 0xe5e0d5,
    tailColor: 0xc8102e,
    accentColor: 0xd4af37,
    badgeHex: '#C8102E',
    defaultZone: 'T2A/2C',
    rarity: 'RARE',
  },
  fedex: {
    id: 'fedex',
    airlineName: 'FedEx Express',
    airlineIcao: 'FDX',
    fuselageColor: 0xf8fafc,
    wingColor: 0xdbe1ea,
    tailColor: 0x4d148c,
    accentColor: 0xff6200,
    badgeHex: '#4D148C',
    defaultZone: 'CARGO',
    rarity: 'UNCOMMON',
  },
  easyjet: {
    id: 'easyjet',
    airlineName: 'easyJet',
    airlineIcao: 'EZY',
    fuselageColor: 0xf8fafc,
    wingColor: 0xe2e8f0,
    tailColor: 0xff6600,
    accentColor: 0xff6600,
    badgeHex: '#FF6600',
    defaultZone: 'T2B/2D',
    rarity: 'COMMON',
  },
  transavia: {
    id: 'transavia',
    airlineName: 'Transavia France',
    airlineIcao: 'TVF',
    fuselageColor: 0xf8fafc,
    wingColor: 0xe2e8f0,
    tailColor: 0x00d66c,
    accentColor: 0x00d66c,
    badgeHex: '#00D66C',
    defaultZone: 'T2B/2D',
    rarity: 'COMMON',
  },
  delta: {
    id: 'delta',
    airlineName: 'Delta Air Lines',
    airlineIcao: 'DAL',
    fuselageColor: 0xf8fafc,
    wingColor: 0xdbe3ed,
    tailColor: 0x003366,
    accentColor: 0xc8102e,
    badgeHex: '#003366',
    defaultZone: 'T2E',
    rarity: 'UNCOMMON',
  },
  united: {
    id: 'united',
    airlineName: 'United Airlines',
    airlineIcao: 'UAL',
    fuselageColor: 0xf8fafc,
    wingColor: 0xdbe3ed,
    tailColor: 0x005daa,
    accentColor: 0x38bdf8,
    badgeHex: '#005DAA',
    defaultZone: 'T1',
    rarity: 'UNCOMMON',
  },
  american: {
    id: 'american',
    airlineName: 'American Airlines',
    airlineIcao: 'AAL',
    fuselageColor: 0xdce2ea,
    wingColor: 0xcbd5e1,
    tailColor: 0xb91c1c,
    accentColor: 0x1d4ed8,
    badgeHex: '#B91C1C',
    defaultZone: 'T2A/2C',
    rarity: 'UNCOMMON',
  },
  lufthansa: {
    id: 'lufthansa',
    airlineName: 'Lufthansa',
    airlineIcao: 'DLH',
    fuselageColor: 0xf8fafc,
    wingColor: 0xe2e8f0,
    tailColor: 0x05164d,
    accentColor: 0xf59e0b,
    badgeHex: '#05164D',
    defaultZone: 'T1',
    rarity: 'COMMON',
  },
  ba: {
    id: 'ba',
    airlineName: 'British Airways',
    airlineIcao: 'BAW',
    fuselageColor: 0xf8fafc,
    wingColor: 0xe2e8f0,
    tailColor: 0x075aaa,
    accentColor: 0xeb2226,
    badgeHex: '#075AAA',
    defaultZone: 'T2B/2D',
    rarity: 'COMMON',
  },
  qatar: {
    id: 'qatar',
    airlineName: 'Qatar Airways',
    airlineIcao: 'QTR',
    fuselageColor: 0xe8edf3,
    wingColor: 0xd1dae6,
    tailColor: 0x5c0632,
    accentColor: 0x8b1e4b,
    badgeHex: '#5C0632',
    defaultZone: 'T1',
    rarity: 'RARE',
  },
  ana: {
    id: 'ana',
    airlineName: 'All Nippon Airways',
    airlineIcao: 'ANA',
    fuselageColor: 0xf8fafc,
    wingColor: 0xe2e8f0,
    tailColor: 0x003da5,
    accentColor: 0x00a0e9,
    badgeHex: '#003DA5',
    defaultZone: 'T1',
    rarity: 'RARE',
  },
  dhl: {
    id: 'dhl',
    airlineName: 'DHL Air',
    airlineIcao: 'BCS',
    fuselageColor: 0xffcc00,
    wingColor: 0xeab308,
    tailColor: 0xd40511,
    accentColor: 0xd40511,
    badgeHex: '#D40511',
    defaultZone: 'CARGO',
    rarity: 'UNCOMMON',
  },
  asl: {
    id: 'asl',
    airlineName: 'ASL Airlines France',
    airlineIcao: 'FPO',
    fuselageColor: 0xf8fafc,
    wingColor: 0xdbe3ed,
    tailColor: 0x1e3a8a,
    accentColor: 0x06b6d4,
    badgeHex: '#1E3A8A',
    defaultZone: 'CARGO',
    rarity: 'UNCOMMON',
  },
  neutral: {
    id: 'neutral',
    airlineName: 'Traffic CDG',
    airlineIcao: 'UNK',
    fuselageColor: 0xf1f5f9,
    wingColor: 0xcbd5e1,
    tailColor: 0x475569,
    accentColor: 0x38bdf8,
    badgeHex: '#475569',
    defaultZone: 'T2A/2C',
    rarity: 'COMMON',
  },
};

const CALLSIGN_TO_LIVERY: Array<{ prefix: string; livery: LiveryId; zone?: string; name?: string }> = [
  { prefix: 'AFR', livery: 'airfrance', zone: 'T2E' },
  { prefix: 'HOP', livery: 'airfrance', zone: 'T2G', name: 'Air France Hop' },
  { prefix: 'UAE', livery: 'emirates', zone: 'T2A/2C' },
  { prefix: 'FDX', livery: 'fedex', zone: 'CARGO' },
  { prefix: 'EZY', livery: 'easyjet', zone: 'T2B/2D' },
  { prefix: 'EJU', livery: 'easyjet', zone: 'T2B/2D' },
  { prefix: 'EZS', livery: 'easyjet', zone: 'T2B/2D' },
  { prefix: 'TVF', livery: 'transavia', zone: 'T2B/2D' },
  { prefix: 'TRA', livery: 'transavia', zone: 'T2B/2D' },
  { prefix: 'DAL', livery: 'delta', zone: 'T2E' },
  { prefix: 'UAL', livery: 'united', zone: 'T1' },
  { prefix: 'AAL', livery: 'american', zone: 'T2A/2C' },
  { prefix: 'DLH', livery: 'lufthansa', zone: 'T1' },
  { prefix: 'CLH', livery: 'lufthansa', zone: 'T1' },
  { prefix: 'BAW', livery: 'ba', zone: 'T2B/2D' },
  { prefix: 'CFE', livery: 'ba', zone: 'T2B/2D' },
  { prefix: 'QTR', livery: 'qatar', zone: 'T1' },
  { prefix: 'ANA', livery: 'ana', zone: 'T1' },
  { prefix: 'BCS', livery: 'dhl', zone: 'CARGO' },
  { prefix: 'DHK', livery: 'dhl', zone: 'CARGO' },
  { prefix: 'DHL', livery: 'dhl', zone: 'CARGO' },
  { prefix: 'FPO', livery: 'asl', zone: 'CARGO' },
  { prefix: 'TAY', livery: 'asl', zone: 'CARGO' },
];

const EXTRA_AIRLINES: Record<string, { name: string; zone: string }> = {
  VLG: { name: 'Vueling', zone: 'T3' },
  KLM: { name: 'KLM Royal Dutch', zone: 'T2F' },
  AZA: { name: 'ITA Airways', zone: 'T2F' },
  SAS: { name: 'SAS Scandinavian', zone: 'T1' },
  SWR: { name: 'SWISS', zone: 'T1' },
  AUA: { name: 'Austrian Airlines', zone: 'T1' },
  ACA: { name: 'Air Canada', zone: 'T2A/2C' },
  KAL: { name: 'Korean Air', zone: 'T2E' },
  CPA: { name: 'Cathay Pacific', zone: 'T1' },
  SIA: { name: 'Singapore Airlines', zone: 'T1' },
  AEE: { name: 'Aegean Airlines', zone: 'T1' },
  ICE: { name: 'Icelandair', zone: 'T1' },
  THY: { name: 'Turkish Airlines', zone: 'T1' },
  EWG: { name: 'Eurowings', zone: 'T1' },
  FIN: { name: 'Finnair', zone: 'T2B/2D' },
  IBE: { name: 'Iberia', zone: 'T3' },
  TAP: { name: 'TAP Air Portugal', zone: 'T1' },
  RAM: { name: 'Royal Air Maroc', zone: 'T2A/2C' },
  DAH: { name: 'Air Algérie', zone: 'T2C' },
  TAR: { name: 'Tunisair', zone: 'T3' },
  EIN: { name: 'Aer Lingus', zone: 'T1' },
  BTI: { name: 'airBaltic', zone: 'T2B/2D' },
  LOT: { name: 'LOT Polish', zone: 'T1' },
  BEL: { name: 'Brussels Airlines', zone: 'T1' },
  ETD: { name: 'Etihad Airways', zone: 'T2A/2C' },
  SVA: { name: 'Saudia', zone: 'T2C' },
  THT: { name: 'Air Tahiti Nui', zone: 'T2A/2C' },
  REU: { name: 'Air Austral', zone: 'T2C' },
  CES: { name: 'China Eastern', zone: 'T2E' },
  CCA: { name: 'Air China', zone: 'T1' },
  CSN: { name: 'China Southern', zone: 'T2E' },
  JAL: { name: 'Japan Airlines', zone: 'T2E' },
  AMX: { name: 'Aeroméxico', zone: 'T2E' },
  UPS: { name: 'UPS Airlines', zone: 'CARGO' },
  GTI: { name: 'Atlas Air', zone: 'CARGO' },
  RYR: { name: 'Ryanair', zone: 'T3' },
  KQA: { name: 'Kenya Airways', zone: 'T2E' },
  TVS: { name: 'Smartwings', zone: 'T3' },
  AEA: { name: 'Air Europa', zone: 'T2F' },
  WZZ: { name: 'Wizz Air', zone: 'T3' },
  NJE: { name: 'NetJets Europe', zone: 'T3' },
  VJT: { name: 'VistaJet', zone: 'T3' },
  AFR: { name: 'Air France', zone: 'T2E' },
  AIC: { name: 'Air India', zone: 'T2C' },
  ASL: { name: 'Air Serbia', zone: 'T2B/2D' },
  FBU: { name: 'French bee', zone: 'T2A/2C' },
  CXA: { name: 'XiamenAir', zone: 'T2E' },
  ETH: { name: 'Ethiopian Airlines', zone: 'T2A/2C' },
};

export function resolveCarrier(
  callsign: string,
  category: AircraftCategory,
  icaoType: string,
  airlineIcaoHint?: string,
): {
  livery: LiveryId;
  airlineName: string;
  airlineIcao: string;
  terminalZone: string;
} {
  const clean = callsign.trim().toUpperCase();
  const hint = (airlineIcaoHint ?? '').trim().toUpperCase();
  const prefix = hint || clean.slice(0, 3);

  for (const entry of CALLSIGN_TO_LIVERY) {
    if (prefix === entry.prefix || clean.startsWith(entry.prefix)) {
      const style = LIVERY_STYLES[entry.livery];
      let zone = entry.zone ?? style.defaultZone;
      if (entry.livery === 'airfrance') {
        if (['E170', 'E175', 'E190', 'CRJ7', 'CRJ9', 'CRJX', 'AT76', 'BCS1', 'BCS3'].includes(icaoType) && (prefix === 'HOP' || clean.startsWith('HOP'))) {
          zone = 'T2G';
        } else if (['A359', 'A35K', 'B77W', 'B772', 'B77L', 'B789', 'A332'].includes(icaoType)) {
          zone = 'T2E';
        } else {
          zone = 'T2F';
        }
      }
      return {
        livery: entry.livery,
        airlineName: entry.name ?? style.airlineName,
        airlineIcao: prefix || style.airlineIcao,
        terminalZone: zone,
      };
    }
  }

  const extra = EXTRA_AIRLINES[prefix];
  if (extra) {
    return {
      livery: 'neutral',
      airlineName: extra.name,
      airlineIcao: prefix,
      terminalZone: category === 'CARGO' ? 'CARGO' : extra.zone,
    };
  }

  return {
    livery: 'neutral',
    airlineName: prefix ? `Indicatif ${prefix}` : 'Appareil ADS-B',
    airlineIcao: prefix || '—',
    terminalZone: category === 'CARGO' ? 'CARGO' : 'T2A/2C',
  };
}

export function classifyAircraftType(
  icaoTypeRaw?: string,
  categoryHint?: string,
  callsign?: string,
  airlineIcaoHint?: string,
): AircraftCategory {
  const t = (icaoTypeRaw ?? '').trim().toUpperCase();
  const cs = (callsign ?? '').trim().toUpperCase();
  const ah = (airlineIcaoHint ?? '').trim().toUpperCase();

  if (t === 'A388' || t === 'A380') return 'A380';

  if (
    ['B748', 'B744', 'B74F', 'B77F', 'B76F', 'B75F', 'A306', 'A310', 'MD11', 'A332F'].includes(t) ||
    ah === 'FDX' ||
    ah === 'BCS' ||
    ah === 'UPS' ||
    ah === 'FPO' ||
    cs.startsWith('FDX') ||
    cs.startsWith('FX') ||
    cs.startsWith('BCS') ||
    cs.startsWith('DHK') ||
    cs.startsWith('DHL') ||
    cs.startsWith('FPO') ||
    cs.startsWith('TAY') ||
    cs.startsWith('UPS')
  ) {
    return 'CARGO';
  }

  if (
    ['B77W', 'B77L', 'B772', 'B773', 'A359', 'A35K', 'B788', 'B789', 'B78X', 'A346'].includes(t)
  ) {
    return 'WIDE_LONG';
  }

  if (['A332', 'A333', 'A338', 'A339', 'B763', 'B764', 'A343'].includes(t)) {
    return 'WIDE_MED';
  }

  if (
    ['AT72', 'AT75', 'AT76', 'AT45', 'DH8D', 'CRJ7', 'CRJ9', 'CRJX', 'E170', 'E175', 'E145', 'SF34', 'C56X', 'PC12', 'F2TH', 'GLF5', 'GLF6'].includes(t) ||
    categoryHint === 'A1' ||
    categoryHint === 'A2'
  ) {
    return 'REGIONAL';
  }

  if (categoryHint === 'A5') return 'WIDE_LONG';
  return 'NARROW';
}

export const SPOTTER_CATALOG: SpotterEntry[] = [
  { id: 'livery:airfrance', kind: 'livery', label: 'Air France', sublabel: 'Hub T2E / T2F / T2G', rarity: 'COMMON', color: '#002157', accent: '#ED2939' },
  { id: 'livery:easyjet', kind: 'livery', label: 'easyJet', sublabel: 'Terminal 2B / 2D', rarity: 'COMMON', color: '#FF6600', accent: '#FFFFFF' },
  { id: 'livery:transavia', kind: 'livery', label: 'Transavia France', sublabel: 'Moyen-courrier CDG', rarity: 'COMMON', color: '#00D66C', accent: '#FFFFFF' },
  { id: 'livery:lufthansa', kind: 'livery', label: 'Lufthansa', sublabel: 'Terminal 1 Star Alliance', rarity: 'COMMON', color: '#05164D', accent: '#F59E0B' },
  { id: 'livery:ba', kind: 'livery', label: 'British Airways', sublabel: 'Liaison Londres LHR', rarity: 'COMMON', color: '#075AAA', accent: '#EB2226' },
  { id: 'livery:fedex', kind: 'livery', label: 'FedEx Express', sublabel: 'SuperHub Cargo Sud-Ouest', rarity: 'UNCOMMON', color: '#4D148C', accent: '#FF6200' },
  { id: 'livery:dhl', kind: 'livery', label: 'DHL Air', sublabel: 'Fret Express Cargo', rarity: 'UNCOMMON', color: '#FFCC00', accent: '#D40511' },
  { id: 'livery:asl', kind: 'livery', label: 'ASL Airlines', sublabel: 'Cargo Postal CDG', rarity: 'UNCOMMON', color: '#1E3A8A', accent: '#06B6D4' },
  { id: 'livery:delta', kind: 'livery', label: 'Delta Air Lines', sublabel: 'Transatlantique T2E', rarity: 'UNCOMMON', color: '#003366', accent: '#C8102E' },
  { id: 'livery:united', kind: 'livery', label: 'United Airlines', sublabel: 'Transatlantique T1', rarity: 'UNCOMMON', color: '#005DAA', accent: '#38BDF8' },
  { id: 'livery:american', kind: 'livery', label: 'American Airlines', sublabel: 'Transatlantique T2A/C', rarity: 'UNCOMMON', color: '#CBD5E1', accent: '#B91C1C' },
  { id: 'livery:emirates', kind: 'livery', label: 'Emirates', sublabel: 'Long-courrier Dubaï', rarity: 'RARE', color: '#C8102E', accent: '#D4AF37' },
  { id: 'livery:qatar', kind: 'livery', label: 'Qatar Airways', sublabel: 'Long-courrier Doha', rarity: 'RARE', color: '#5C0632', accent: '#E2E8F0' },
  { id: 'livery:ana', kind: 'livery', label: 'All Nippon Airways', sublabel: 'Liaison Tokyo Haneda', rarity: 'RARE', color: '#003DA5', accent: '#00A0E9' },
  { id: 'type:A380', kind: 'type', label: 'Airbus A380-800', sublabel: 'Super Heavy Double-Deck', rarity: 'LEGENDARY', color: '#C8102E', accent: '#F59E0B' },
  { id: 'type:CARGO', kind: 'type', label: 'Heavy Freighter', sublabel: 'B77F / B748F / Cargo', rarity: 'RARE', color: '#4D148C', accent: '#FF6200' },
  { id: 'type:WIDE_LONG', kind: 'type', label: 'Long-Courrier', sublabel: 'A350 / B777 / B787', rarity: 'UNCOMMON', color: '#0EA5E9', accent: '#F8FAFC' },
  { id: 'landmark:concorde', kind: 'landmark', label: 'Concorde F-BVFF', sublabel: 'Pylône Roissypôle · Mach 2.02', rarity: 'LEGENDARY', color: '#0F172A', accent: '#EF4444' },
];
