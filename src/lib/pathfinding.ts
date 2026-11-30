import type { AirportData } from '../types/airport';
import type { RunwayConfigMode } from '../types/traffic';

export interface GraphEdgeRef {
  to: number;
  dist: number;
  ref: string;
  kind: string;
  isBridge: boolean;
}

export interface TaxiwayGraph {
  nodes: Array<{ x: number; y: number; kind: string; ref: string }>;
  adj: GraphEdgeRef[][];
  taxiEdges: Array<{ a: number; b: number; ref: string; kind: string }>;
  zoneAnchors: Record<string, number[]>;
}

const ZONE_CENTERS: Record<string, [number, number]> = {
  T1: [-800, -470],
  T3: [120, -480],
  'T2A/2C': [880, 220],
  'T2B/2D': [880, -140],
  T2E: [1880, 220],
  T2F: [1880, -140],
  T2G: [3150, 90],
  CARGO: [-100, 620],
};

export function buildTaxiwayGraph(airport: AirportData): TaxiwayGraph {
  const nodes = airport.graph.nodes.map(([x, y, kind, ref]) => ({ x, y, kind, ref }));
  const adj: GraphEdgeRef[][] = Array.from({ length: nodes.length }, () => []);
  const taxiEdges: TaxiwayGraph['taxiEdges'] = [];

  for (const [a, b, dist, ref, kind, isBridgeInt] of airport.graph.edges) {
    const isBridge = isBridgeInt === 1;
    adj[a].push({ to: b, dist, ref, kind, isBridge });
    adj[b].push({ to: a, dist, ref, kind, isBridge });
    if (kind !== 'runway') {
      taxiEdges.push({ a, b, ref, kind });
    }
  }

  // Precompute nearest taxiway/taxilane nodes for each terminal zone
  const zoneAnchors: Record<string, number[]> = {};
  for (const [zone, [zx, zy]] of Object.entries(ZONE_CENTERS)) {
    const candidates: Array<{ idx: number; d: number }> = [];
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].kind === 'runway') continue;
      const d = Math.hypot(nodes[i].x - zx, nodes[i].y - zy);
      if (d < 750) candidates.push({ idx: i, d });
    }
    candidates.sort((a, b) => a.d - b.d);
    zoneAnchors[zone] = candidates.slice(0, 6).map((c) => c.idx);
  }

  return { nodes, adj, taxiEdges, zoneAnchors };
}

export interface SnapResult {
  x: number;
  y: number;
  tangentDeg: number;
  ref: string;
  distM: number;
  nearestNodeIdx: number;
}

export function snapPointToTaxiway(
  x: number,
  y: number,
  graph: TaxiwayGraph,
  maxDistM = 42,
): SnapResult | null {
  let bestDistSq = maxDistM * maxDistM;
  let best: SnapResult | null = null;

  for (const edge of graph.taxiEdges) {
    const na = graph.nodes[edge.a];
    const nb = graph.nodes[edge.b];
    const dx = nb.x - na.x;
    const dy = nb.y - na.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-4) continue;

    // Fast AABB cull
    const minX = Math.min(na.x, nb.x) - maxDistM;
    const maxX = Math.max(na.x, nb.x) + maxDistM;
    const minY = Math.min(na.y, nb.y) - maxDistM;
    const maxY = Math.max(na.y, nb.y) + maxDistM;
    if (x < minX || x > maxX || y < minY || y > maxY) continue;

    const t = Math.max(0, Math.min(1, ((x - na.x) * dx + (y - na.y) * dy) / lenSq));
    const px = na.x + t * dx;
    const py = na.y + t * dy;
    const distSq = (x - px) * (x - px) + (y - py) * (y - py);
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      const tangentDeg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
      best = {
        x: px,
        y: py,
        tangentDeg,
        ref: edge.ref,
        distM: Math.sqrt(distSq),
        nearestNodeIdx: t < 0.5 ? edge.a : edge.b,
      };
    }
  }
  return best;
}

export function findNearestGraphNode(
  x: number,
  y: number,
  graph: TaxiwayGraph,
  excludeRunway = true,
): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < graph.nodes.length; i++) {
    const n = graph.nodes[i];
    if (excludeRunway && n.kind === 'runway') continue;
    const d = (n.x - x) * (n.x - x) + (n.y - y) * (n.y - y);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function findTaxiPath(
  startIdx: number,
  goalIdx: number,
  graph: TaxiwayGraph,
): { points: [number, number][]; taxiwayNames: string[]; nodeIndices: number[] } {
  const nCount = graph.nodes.length;
  if (startIdx < 0 || goalIdx < 0 || startIdx >= nCount || goalIdx >= nCount) {
    return { points: [], taxiwayNames: [], nodeIndices: [] };
  }
  if (startIdx === goalIdx) {
    const n = graph.nodes[startIdx];
    return { points: [[n.x, n.y]], taxiwayNames: n.ref ? [n.ref] : [], nodeIndices: [startIdx] };
  }

  const gScore = new Float64Array(nCount).fill(Infinity);
  const fScore = new Float64Array(nCount).fill(Infinity);
  const cameFrom = new Int32Array(nCount).fill(-1);
  const cameRef: string[] = new Array(nCount).fill('');
  const closed = new Uint8Array(nCount);

  const gx = graph.nodes[goalIdx].x;
  const gy = graph.nodes[goalIdx].y;

  gScore[startIdx] = 0;
  fScore[startIdx] = Math.hypot(graph.nodes[startIdx].x - gx, graph.nodes[startIdx].y - gy);

  // Lightweight binary min-heap for sub-millisecond A*
  const heapIdx: number[] = [startIdx];
  const heapF: number[] = [fScore[startIdx]];

  const push = (idx: number, f: number) => {
    heapIdx.push(idx);
    heapF.push(f);
    let i = heapIdx.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapF[p] <= heapF[i]) break;
      [heapIdx[p], heapIdx[i]] = [heapIdx[i], heapIdx[p]];
      [heapF[p], heapF[i]] = [heapF[i], heapF[p]];
      i = p;
    }
  };

  const pop = (): number => {
    const top = heapIdx[0];
    const lastIdx = heapIdx.pop()!;
    const lastF = heapF.pop()!;
    if (heapIdx.length > 0) {
      heapIdx[0] = lastIdx;
      heapF[0] = lastF;
      let i = 0;
      const len = heapIdx.length;
      while (true) {
        const l = i * 2 + 1;
        const r = i * 2 + 2;
        let smallest = i;
        if (l < len && heapF[l] < heapF[smallest]) smallest = l;
        if (r < len && heapF[r] < heapF[smallest]) smallest = r;
        if (smallest === i) break;
        [heapIdx[i], heapIdx[smallest]] = [heapIdx[smallest], heapIdx[i]];
        [heapF[i], heapF[smallest]] = [heapF[smallest], heapF[i]];
        i = smallest;
      }
    }
    return top;
  };

  let iterations = 0;
  while (heapIdx.length > 0 && iterations < 4000) {
    iterations += 1;
    const cur = pop();
    if (cur === goalIdx) break;
    if (closed[cur]) continue;
    closed[cur] = 1;

    const neighbors = graph.adj[cur];
    for (let i = 0; i < neighbors.length; i++) {
      const edge = neighbors[i];
      if (closed[edge.to]) continue;
      const weight =
        edge.kind === 'runway'
          ? edge.dist * 3.8
          : edge.kind === 'taxiway'
            ? edge.dist * 0.92
            : edge.dist * 1.15;
      const tentative = gScore[cur] + weight;
      if (tentative < gScore[edge.to]) {
        cameFrom[edge.to] = cur;
        cameRef[edge.to] = edge.ref;
        gScore[edge.to] = tentative;
        const h = Math.hypot(graph.nodes[edge.to].x - gx, graph.nodes[edge.to].y - gy);
        const f = tentative + h;
        fScore[edge.to] = f;
        push(edge.to, f);
      }
    }
  }

  if (cameFrom[goalIdx] === -1) {
    return { points: [], taxiwayNames: [], nodeIndices: [] };
  }

  const nodeIndices: number[] = [];
  const rawRefs: string[] = [];
  let curr = goalIdx;
  while (curr !== -1) {
    nodeIndices.push(curr);
    if (cameRef[curr]) rawRefs.push(cameRef[curr]);
    curr = cameFrom[curr];
  }
  nodeIndices.reverse();
  rawRefs.reverse();

  const taxiwayNames: string[] = [];
  for (const r of rawRefs) {
    const clean = r.trim();
    if (clean && taxiwayNames[taxiwayNames.length - 1] !== clean) {
      taxiwayNames.push(clean);
    }
  }

  const points: [number, number][] = nodeIndices.map((idx) => [
    graph.nodes[idx].x,
    graph.nodes[idx].y,
  ]);
  return { points, taxiwayNames, nodeIndices };
}

export function getRunwayThresholdTarget(
  airport: AirportData,
  config: RunwayConfigMode,
  preferNorth: boolean,
  role: 'landing' | 'takeoff',
): { x: number; y: number; designator: string } {
  const targetDoublet = preferNorth ? 'north' : 'south';
  const rwy =
    airport.runways.find((r) => r.doublet === targetDoublet && r.role === role) ??
    airport.runways.find((r) => r.role === role) ??
    airport.runways[0];

  if (!rwy) return { x: 0, y: 0, designator: config === 'WEST' ? '26R' : '08L' };

  if (config === 'WEST') {
    // West ops: takeoffs & landings go West, so threshold / departure start is at East end (`end`)
    // For displaced takeoff thresholds (27L/26R), aircraft line up near the East end
    return {
      x: rwy.end[0] - 120,
      y: rwy.end[1],
      designator: rwy.eastDesignator,
    };
  }
  return {
    x: rwy.start[0] + 120,
    y: rwy.start[1],
    designator: rwy.westDesignator,
  };
}

export function predictGroundRoute(
  x: number,
  y: number,
  phase: string,
  terminalZone: string,
  airport: AirportData,
  graph: TaxiwayGraph,
  config: RunwayConfigMode,
): { points: [number, number][]; taxiwayNames: string[]; targetLabel: string; assignedRunway: string } {
  const startNode = findNearestGraphNode(x, y, graph, true);
  const preferNorth = y < -40;

  if (phase === 'TAXI_OUT' || phase === 'PUSHBACK' || phase === 'LINEUP') {
    const thr = getRunwayThresholdTarget(airport, config, preferNorth, 'takeoff');
    const goalNode = findNearestGraphNode(thr.x, thr.y, graph, true);
    const path = findTaxiPath(startNode, goalNode, graph);
    return {
      points: path.points,
      taxiwayNames: path.taxiwayNames.slice(0, 6),
      targetLabel: `Trajet estimé · RWY ${thr.designator}`,
      assignedRunway: thr.designator,
    };
  }

  if (phase === 'TAXI_IN' || phase === 'LANDING') {
    const anchors = graph.zoneAnchors[terminalZone] ?? graph.zoneAnchors['T2E'] ?? [];
    const goalNode = anchors[0] ?? findNearestGraphNode(800, 0, graph, true);
    const path = findTaxiPath(startNode, goalNode, graph);
    return {
      points: path.points,
      taxiwayNames: path.taxiwayNames.slice(0, 6),
      targetLabel: `Trajet estimé · Zone ${terminalZone}`,
      assignedRunway: preferNorth
        ? config === 'WEST'
          ? '27R'
          : '09L'
        : config === 'WEST'
          ? '26L'
          : '08R',
    };
  }

  return {
    points: [],
    taxiwayNames: [],
    targetLabel: '',
    assignedRunway:
      preferNorth
        ? config === 'WEST'
          ? phase === 'FINAL' || phase === 'APPROACH'
            ? '27R'
            : '27L'
          : phase === 'FINAL' || phase === 'APPROACH'
            ? '09L'
            : '09R'
        : config === 'WEST'
          ? phase === 'FINAL' || phase === 'APPROACH'
            ? '26L'
            : '26R'
          : phase === 'FINAL' || phase === 'APPROACH'
            ? '08R'
            : '08L',
  };
}
