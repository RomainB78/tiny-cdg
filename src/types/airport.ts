export interface RunwaySpec {
  ref: string;
  westDesignator: string;
  eastDesignator: string;
  start: [number, number];
  end: [number, number];
  length: number;
  width: number;
  bearingEast: number;
  bearingWest: number;
  role: 'landing' | 'takeoff';
  doublet: 'north' | 'south';
  displacedEastM: number;
  displacedWestM: number;
}

export interface TaxiwayWay {
  points: [number, number][];
  ref: string;
  kind: 'taxiway' | 'taxilane';
  width: number;
  bridge: boolean;
}

export interface ApronPoly {
  points: [number, number][];
  holes: [number, number][][];
  name: string;
}

export type BuildingCategory =
  | 't1'
  | 't1_sat'
  | 't2'
  | 't3'
  | 'cargo'
  | 'tower'
  | 'landmark'
  | 'building';

export interface BuildingPoly {
  points: [number, number][];
  holes: [number, number][][];
  name: string;
  category: BuildingCategory;
  height: number;
}

export interface StandPoint {
  id: number;
  ref: string;
  x: number;
  y: number;
  zone: string;
}

export interface HoldingPoint {
  id: number;
  x: number;
  y: number;
  ref: string;
}

export interface MotorwayWay {
  points: [number, number][];
  kind: string;
  ref: string;
  tunnel: boolean;
}

export interface BridgeWay {
  points: [number, number][];
  ref: string;
  width: number;
}

export interface AreaPoly {
  points: [number, number][];
}

export type CompactGraphNode = [number, number, string, string]; // [x, y, kind, ref]
export type CompactGraphEdge = [number, number, number, string, string, number]; // [a, b, dist, ref, kind, isBridge]

export interface AirportData {
  meta: {
    icao: string;
    iata: string;
    name: string;
    origin: { lat: number; lon: number };
    metersPerDegLat: number;
    metersPerDegLon: number;
    bbox: [number, number, number, number];
  };
  runways: RunwaySpec[];
  taxiways: TaxiwayWay[];
  aprons: ApronPoly[];
  buildings: BuildingPoly[];
  stands: StandPoint[];
  holdingPoints: HoldingPoint[];
  motorways: MotorwayWay[];
  bridges: BridgeWay[];
  grass: AreaPoly[];
  water: AreaPoly[];
  graph: {
    nodes: CompactGraphNode[];
    edges: CompactGraphEdge[];
  };
  landmarks: {
    concorde: {
      lat: number;
      lon: number;
      x: number;
      y: number;
      name: string;
    };
    spotters: Array<{
      id: string;
      name: string;
      x: number;
      y: number;
    }>;
  };
}
