export type AircraftCategory =
  | 'A380'
  | 'WIDE_LONG'
  | 'WIDE_MED'
  | 'NARROW'
  | 'REGIONAL'
  | 'CARGO';

export type FlightPhase =
  | 'PARKED'
  | 'PUSHBACK'
  | 'TAXI_OUT'
  | 'LINEUP'
  | 'TAKEOFF'
  | 'CLIMB'
  | 'APPROACH'
  | 'FINAL'
  | 'LANDING'
  | 'TAXI_IN'
  | 'OVERFLIGHT';

export type LiveryId =
  | 'airfrance'
  | 'emirates'
  | 'fedex'
  | 'easyjet'
  | 'transavia'
  | 'delta'
  | 'united'
  | 'american'
  | 'lufthansa'
  | 'ba'
  | 'qatar'
  | 'ana'
  | 'dhl'
  | 'asl'
  | 'neutral';

export interface RawAdsbAircraft {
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
  roll?: number;
  track_rate?: number;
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

export interface TrafficApiResponse {
  now: number;
  source: string;
  sources?: string[];
  ac: RawAdsbAircraft[];
}

export interface MetarData {
  icaoId?: string;
  reportTime?: string;
  obsTime?: number;
  temp?: number;
  dewp?: number;
  wdir?: number | string;
  wspd?: number;
  wgst?: number;
  visib?: number | string;
  altim?: number;
  rawOb?: string;
  cover?: string;
  wxString?: string;
  clouds?: Array<{ cover: string; base?: number }>;
  fltCat?: string;
}

export interface ParsedWeather {
  loaded: boolean;
  error: string | null;
  rawOb: string;
  windDirDeg: number | null;
  windVariable: boolean;
  windSpeedKt: number | null;
  windGustKt: number | null;
  tempC: number | null;
  dewpointC: number | null;
  qnhHpa: number | null;
  visibilityM: number | null;
  condition: 'clear' | 'clouds' | 'mist' | 'fog' | 'rain' | 'snow' | 'storm' | null;
  ceilingFt: number | null;
  cloudsSummary: string | null;
  wxLabel: string | null;
  flightCategory: string | null;
  reportTimeLabel: string | null;
  metarLines: string[];
}

export type RunwayConfigMode = 'WEST' | 'EAST';

export interface TrackedAircraft {
  hex: string;
  callsign: string;
  iataFlight?: string;
  originIata?: string;
  destIata?: string;
  registration: string;
  icaoType: string;
  typeDescription: string;
  category: AircraftCategory;
  livery: LiveryId;
  airlineName: string;
  airlineIcao: string;
  terminalZone: string;
  phase: FlightPhase;
  assignedRunway: string;

  // World position in meters (ARP LFPG = 0,0)
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  vx: number;
  vy: number;

  // Smoothed 3D kinematics
  heading: number;
  targetHeading: number;
  rollDeg: number;
  targetRollDeg: number;
  pitchDeg: number;
  altitudeFt: number;
  targetAltitudeFt: number;
  groundSpeedKt: number;
  targetGroundSpeedKt: number;
  verticalRateFpm: number;
  onGround: boolean;

  // Predicted ground path + real observed 3D trail
  predictedPath: [number, number][];
  taxiwayRouteNames: string[];
  routeTargetLabel: string;
  trail: Array<[number, number, number]>; // [x, y, altitudeFt]
  squawk?: string;
  sourceLabel?: string;

  // Visual effect timers & monotonic report timestamp
  touchdownAtMs: number;
  lastUpdatedMs: number;
  lastReportTsSec: number;
  phaseSinceMs: number;
  isDemo: boolean;
}

export interface ClearanceMessage {
  id: string;
  timestamp: string;
  callsign: string;
  hex: string;
  station: 'SOL' | 'TWR';
  text: string;
  phase: FlightPhase;
}

export type ThemeOverride = 'auto' | 'day' | 'night';

export interface SpotterEntry {
  id: string;
  kind: 'livery' | 'type' | 'landmark';
  label: string;
  sublabel: string;
  rarity: 'COMMON' | 'UNCOMMON' | 'RARE' | 'LEGENDARY';
  color: string;
  accent: string;
}
