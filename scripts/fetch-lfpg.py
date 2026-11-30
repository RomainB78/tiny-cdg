#!/usr/bin/env python3
"""
Fetch and structure Paris-Charles-de-Gaulle (LFPG) geometry from OpenStreetMap Overpass API.
Saves a static, self-contained metric map dataset to public/data/lfpg.json.
"""

import json
import math
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ORIGIN_LAT = 49.0097
ORIGIN_LON = 2.5479
M_PER_DEG_LAT = 111213.9
M_PER_DEG_LON = 111320.0 * math.cos(math.radians(ORIGIN_LAT))

# ~13.5 km x 8.1 km around LFPG
BBOX = (48.972, 2.460, 49.045, 2.645)
AIRPORT_CORE_BBOX = (48.993, 2.515, 49.022, 2.598)
AIRPORT_GRASS_BBOX = (48.985, 2.498, 49.034, 2.605)

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]


def to_meters(lat: float, lon: float) -> tuple[float, float]:
    x = round((lon - ORIGIN_LON) * M_PER_DEG_LON, 2)
    y = round(-(lat - ORIGIN_LAT) * M_PER_DEG_LAT, 2)
    return x, y


def dist_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def build_queries() -> list[str]:
    s, w, n, e = BBOX
    sc, wc, nc, ec = AIRPORT_CORE_BBOX
    sg, wg, ng, eg = AIRPORT_GRASS_BBOX

    # Query 1: Aviation infrastructure + A1 motorway + Concorde landmark (very fast)
    q_aero = f"""
[out:json][timeout:60];
(
  nwr["aeroway"]({s},{w},{n},{e});
  way["highway"~"^(motorway|motorway_link)$"]({s},{w},{n},{e});
  nwr["historic"="aircraft"]({sc},{wc},{nc},{ec});
);
out body;
>;
out skel qt;
""".strip()

    # Query 2: Terminal, hangar, cargo, tower buildings & airfield grass/basins
    q_buildings = f"""
[out:json][timeout:60];
(
  way["building"]["building"!~"^(house|residential|apartments|detached|semidetached_house|terrace|garage|shed)$"]({sc},{wc},{nc},{ec});
  relation["building"]["building"!~"^(house|residential|apartments|detached|semidetached_house|terrace|garage|shed)$"]({sc},{wc},{nc},{ec});
  way["landuse"~"^(grass|meadow)$"]({sg},{wg},{ng},{eg});
  way["natural"~"^(grassland|water)$"]({sg},{wg},{ng},{eg});
);
out body;
>;
out skel qt;
""".strip()

    return [q_aero, q_buildings]


def fetch_overpass(query: str, label: str) -> dict:
    payload = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last_err = None
    for endpoint in OVERPASS_ENDPOINTS:
        for attempt in range(2):
            try:
                print(f"[{label}] Querying {endpoint} (attempt {attempt + 1})...", file=sys.stderr)
                req = urllib.request.Request(
                    endpoint,
                    data=payload,
                    headers={
                        "User-Agent": "TinyCDG-OSM-Builder/1.0",
                        "Content-Type": "application/x-www-form-urlencoded",
                    },
                )
                with urllib.request.urlopen(req, timeout=70) as resp:
                    raw = resp.read().decode("utf-8")
                    data = json.loads(raw)
                    if "elements" in data and len(data["elements"]) > 0:
                        print(f"[{label}] Fetched {len(data['elements'])} elements from {endpoint}", file=sys.stderr)
                        return data
                    raise RuntimeError("Overpass returned empty elements")
            except (urllib.error.URLError, TimeoutError, RuntimeError, json.JSONDecodeError) as exc:
                last_err = exc
                print(f"[{label}] Warning: {endpoint} failed: {exc}", file=sys.stderr)
                time.sleep(1.5)
    raise RuntimeError(f"[{label}] All Overpass endpoints failed: {last_err}")


def poly_area(pts: list[list[float]]) -> float:
    if len(pts) < 3:
        return 0.0
    area = 0.0
    for i in range(len(pts)):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % len(pts)]
        area += x1 * y2 - x2 * y1
    return abs(area) * 0.5


def centroid(pts: list[list[float]]) -> tuple[float, float]:
    if not pts:
        return (0.0, 0.0)
    return (
        sum(p[0] for p in pts) / len(pts),
        sum(p[1] for p in pts) / len(pts),
    )


def classify_building(tags: dict, cx: float, cy: float, area: float) -> tuple[str, float, str]:
    name = tags.get("name", "") or tags.get("ref", "")
    aeroway = tags.get("aeroway", "")
    btype = tags.get("building", "")
    lower = name.lower()

    if aeroway == "tower" or "tour" in lower or "vigie" in lower or "control" in lower:
        return "tower", 26.0, name or "Tour de contrôle"
    if "concorde" in lower:
        return "landmark", 6.0, name

    # T1 circular core & 7 satellites sit around x in [-1150, -100], y in [-800, -100]
    in_t1_zone = (-1350 < cx < -50) and (-950 < cy < -80)
    if (
        aeroway == "terminal"
        or btype == "terminal"
        or "terminal" in lower
        or "aérogare" in lower
        or "hall" in lower
        or "satellite" in lower
        or (in_t1_zone and area > 700)
    ):
        if "terminal 1" in lower or "t1" in lower or in_t1_zone:
            if "satellite" in lower or (in_t1_zone and area < 5000):
                return "t1_sat", 11.0, name or "Satellite T1"
            return "t1", 15.0, name or "Terminal 1"
        if "terminal 3" in lower or "t3" in lower or (-450 < cx < 650 and cy < -250):
            return "t3", 9.0, name or "Terminal 3"
        return "t2", 13.0, name or "Terminal 2"

    # T2 piers / halls often tagged as building=commercial/public/yes around T2 zone
    if (300 < cx < 3800) and (-450 < cy < 520) and area > 1200:
        return "t2", 12.5, name or "Terminal 2"

    if aeroway == "hangar" or btype == "hangar" or "fedex" in lower or "cargo" in lower or "fret" in lower or "maintenance" in lower or "air france" in lower:
        return "cargo", 10.5, name or "Zone Fret / Hangar"
    if btype in ("industrial", "warehouse"):
        return "cargo", 8.5, name
    return "building", 7.0, name


def resolve_way_points(way: dict, nodes_by_id: dict[int, dict]) -> list[list[float]]:
    pts: list[list[float]] = []
    for nid in way.get("nodes", []):
        nd = nodes_by_id.get(nid)
        if not nd:
            continue
        x, y = to_meters(nd["lat"], nd["lon"])
        pts.append([x, y])
    return pts


def resolve_multipolygon_rings(
    rel: dict,
    ways_by_id: dict[int, dict],
    nodes_by_id: dict[int, dict],
) -> tuple[list[list[list[float]]], list[list[list[float]]]]:
    outer_ways = []
    inner_ways = []
    for m in rel.get("members", []):
        if m.get("type") != "way":
            continue
        w = ways_by_id.get(m["ref"])
        if not w:
            continue
        nids = list(w.get("nodes", []))
        if len(nids) < 2:
            continue
        if m.get("role") == "inner":
            inner_ways.append(nids)
        else:
            outer_ways.append(nids)

    def stitch(segments: list[list[int]]) -> list[list[list[float]]]:
        rings: list[list[list[float]]] = []
        unused = [list(s) for s in segments]
        while unused:
            cur = unused.pop(0)
            changed = True
            while cur[0] != cur[-1] and changed:
                changed = False
                for idx, seg in enumerate(unused):
                    if seg[0] == cur[-1]:
                        cur.extend(seg[1:])
                        unused.pop(idx)
                        changed = True
                        break
                    if seg[-1] == cur[-1]:
                        cur.extend(reversed(seg[:-1]))
                        unused.pop(idx)
                        changed = True
                        break
                    if seg[-1] == cur[0]:
                        cur = seg[:-1] + cur
                        unused.pop(idx)
                        changed = True
                        break
                    if seg[0] == cur[0]:
                        cur = list(reversed(seg[1:])) + cur
                        unused.pop(idx)
                        changed = True
                        break
            pts = []
            for nid in cur:
                nd = nodes_by_id.get(nid)
                if nd:
                    x, y = to_meters(nd["lat"], nd["lon"])
                    pts.append([x, y])
            if len(pts) >= 3:
                rings.append(pts)
        return rings

    return stitch(outer_ways), stitch(inner_ways)


def infer_terminal_zone(x: float, y: float) -> str:
    if x < -400 and y < -100:
        return "T1"
    if -450 <= x < 650 and y < -300:
        return "T3"
    if x < 900 and y > 350:
        return "CARGO"
    if x > 2600:
        return "T2G"
    if x > 1400 and y > 150:
        return "T2E"
    if x > 1400 and y <= 150:
        return "T2F"
    if y <= 50:
        return "T2B/2D"
    return "T2A/2C"


def build_dataset(elements: list[dict]) -> dict:
    nodes_by_id: dict[int, dict] = {}
    ways_by_id: dict[int, dict] = {}
    rels_by_id: dict[int, dict] = {}

    for el in elements:
        t = el["type"]
        if t == "node":
            if el["id"] not in nodes_by_id or "tags" in el:
                nodes_by_id[el["id"]] = el
        elif t == "way":
            if el["id"] not in ways_by_id or "tags" in el:
                ways_by_id[el["id"]] = el
        elif t == "relation":
            if el["id"] not in rels_by_id or "tags" in el:
                rels_by_id[el["id"]] = el

    runways_raw = []
    taxiways_vis = []
    aprons = []
    buildings = []
    stands = []
    holding_points = []
    motorways = []
    grass_polys = []
    water_polys = []
    bridges = []
    concorde_pos = None

    consumed_way_ids: set[int] = set()

    for rel in rels_by_id.values():
        tags = rel.get("tags", {})
        aeroway = tags.get("aeroway", "")
        btype = tags.get("building", "")
        natural = tags.get("natural", "")
        landuse = tags.get("landuse", "")
        if aeroway == "apron" or btype or aeroway in ("terminal", "hangar", "tower") or natural == "water" or landuse in ("grass", "meadow"):
            outers, inners = resolve_multipolygon_rings(rel, ways_by_id, nodes_by_id)
            for m in rel.get("members", []):
                if m.get("type") == "way":
                    consumed_way_ids.add(m["ref"])
            if aeroway == "apron":
                for ring in outers:
                    aprons.append({"points": ring, "holes": inners, "name": tags.get("name", "") or tags.get("ref", "")})
            elif btype or aeroway in ("terminal", "hangar", "tower"):
                for ring in outers:
                    area = poly_area(ring)
                    cx, cy = centroid(ring)
                    cat, height, name = classify_building(tags, cx, cy, area)
                    buildings.append({
                        "points": ring,
                        "holes": inners,
                        "name": name,
                        "category": cat,
                        "height": height,
                    })
            elif natural == "water":
                for ring in outers:
                    water_polys.append({"points": ring})
            elif landuse in ("grass", "meadow"):
                for ring in outers:
                    grass_polys.append({"points": ring})

    graph_nodes: dict[int, dict] = {}
    graph_edges: list[dict] = []

    def ensure_graph_node(nid: int, kind: str = "taxi", ref: str = "") -> int | None:
        nd = nodes_by_id.get(nid)
        if not nd:
            return None
        if nid not in graph_nodes:
            x, y = to_meters(nd["lat"], nd["lon"])
            graph_nodes[nid] = {
                "id": nid,
                "x": x,
                "y": y,
                "kind": kind,
                "ref": ref,
            }
        else:
            if kind != "taxi" and graph_nodes[nid]["kind"] == "taxi":
                graph_nodes[nid]["kind"] = kind
            if ref and not graph_nodes[nid]["ref"]:
                graph_nodes[nid]["ref"] = ref
        return nid

    for nid, nd in nodes_by_id.items():
        tags = nd.get("tags")
        if not tags:
            continue
        aeroway = tags.get("aeroway", "")
        name = tags.get("name", "") or tags.get("ref", "")
        if "concorde" in name.lower() or tags.get("historic") == "aircraft":
            x, y = to_meters(nd["lat"], nd["lon"])
            if -2000 < x < 3000 and -1500 < y < 1500:
                concorde_pos = {"lat": nd["lat"], "lon": nd["lon"], "x": x, "y": y, "name": name or "Concorde F-BVFF"}
        if aeroway == "holding_position":
            x, y = to_meters(nd["lat"], nd["lon"])
            holding_points.append({"id": nid, "x": x, "y": y, "ref": tags.get("ref", "")})
            ensure_graph_node(nid, "hold", tags.get("ref", ""))
        elif aeroway in ("parking_position", "gate"):
            x, y = to_meters(nd["lat"], nd["lon"])
            ref = tags.get("ref", "") or tags.get("name", "")
            if ref or aeroway == "parking_position":
                stands.append({
                    "id": nid,
                    "ref": ref,
                    "x": x,
                    "y": y,
                    "zone": infer_terminal_zone(x, y),
                })

    for wid, way in ways_by_id.items():
        tags = way.get("tags", {})
        if not tags:
            continue
        aeroway = tags.get("aeroway", "")
        building = tags.get("building", "")
        highway = tags.get("highway", "")
        landuse = tags.get("landuse", "")
        natural = tags.get("natural", "")
        name = tags.get("name", "") or tags.get("ref", "")

        if ("concorde" in name.lower() or tags.get("historic") == "aircraft") and not concorde_pos:
            pts = resolve_way_points(way, nodes_by_id)
            if pts:
                cx, cy = centroid(pts)
                nd0 = nodes_by_id[way["nodes"][0]]
                concorde_pos = {"lat": nd0["lat"], "lon": nd0["lon"], "x": cx, "y": cy, "name": name or "Concorde F-BVFF"}

        if aeroway == "runway":
            pts = resolve_way_points(way, nodes_by_id)
            if len(pts) >= 2:
                w_raw = str(tags.get("width", "45")).replace("m", "").strip()
                try:
                    w_val = float(w_raw)
                except ValueError:
                    w_val = 45.0
                runways_raw.append({
                    "id": wid,
                    "ref": tags.get("ref", ""),
                    "width": w_val,
                    "surface": tags.get("surface", "asphalt"),
                    "points": pts,
                    "bridge": tags.get("bridge", "") in ("yes", "viaduct"),
                })
                nids = way.get("nodes", [])
                for i in range(len(nids) - 1):
                    a = ensure_graph_node(nids[i], "runway", tags.get("ref", ""))
                    b = ensure_graph_node(nids[i + 1], "runway", tags.get("ref", ""))
                    if a is not None and b is not None and a != b:
                        pa = (graph_nodes[a]["x"], graph_nodes[a]["y"])
                        pb = (graph_nodes[b]["x"], graph_nodes[b]["y"])
                        graph_edges.append({
                            "a": a,
                            "b": b,
                            "dist": round(dist_m(pa, pb), 2),
                            "ref": tags.get("ref", ""),
                            "kind": "runway",
                            "bridge": tags.get("bridge", "") in ("yes", "viaduct"),
                        })

        elif aeroway in ("taxiway", "taxilane"):
            pts = resolve_way_points(way, nodes_by_id)
            if len(pts) >= 2:
                ref = tags.get("ref", "") or tags.get("name", "")
                layer_str = str(tags.get("layer", "0"))
                is_layer_pos = layer_str.lstrip("-").isdigit() and int(layer_str) > 0
                is_bridge = tags.get("bridge", "") in ("yes", "viaduct") or is_layer_pos
                width = 23.0 if aeroway == "taxiway" else 14.0
                taxiways_vis.append({
                    "points": pts,
                    "ref": ref,
                    "kind": aeroway,
                    "width": width,
                    "bridge": is_bridge,
                })
                if is_bridge:
                    bridges.append({"points": pts, "ref": ref, "width": width + 10.0})
                nids = way.get("nodes", [])
                for i in range(len(nids) - 1):
                    a = ensure_graph_node(nids[i], "taxi", ref)
                    b = ensure_graph_node(nids[i + 1], "taxi", ref)
                    if a is not None and b is not None and a != b:
                        pa = (graph_nodes[a]["x"], graph_nodes[a]["y"])
                        pb = (graph_nodes[b]["x"], graph_nodes[b]["y"])
                        graph_edges.append({
                            "a": a,
                            "b": b,
                            "dist": round(dist_m(pa, pb), 2),
                            "ref": ref,
                            "kind": aeroway,
                            "bridge": is_bridge,
                        })

        elif aeroway == "apron" and wid not in consumed_way_ids:
            pts = resolve_way_points(way, nodes_by_id)
            if len(pts) >= 3:
                aprons.append({"points": pts, "holes": [], "name": name})

        elif (building or aeroway in ("terminal", "hangar", "tower")) and wid not in consumed_way_ids:
            pts = resolve_way_points(way, nodes_by_id)
            if len(pts) >= 3:
                area = poly_area(pts)
                if area < 35.0 and aeroway != "tower":
                    continue
                cx, cy = centroid(pts)
                cat, height, bname = classify_building(tags, cx, cy, area)
                buildings.append({
                    "points": pts,
                    "holes": [],
                    "name": bname,
                    "category": cat,
                    "height": height,
                })

        elif highway in ("motorway", "motorway_link"):
            pts = resolve_way_points(way, nodes_by_id)
            if len(pts) >= 2:
                is_tunnel = tags.get("tunnel", "") in ("yes", "building_passage") or str(tags.get("layer", "0")).startswith("-")
                motorways.append({
                    "points": pts,
                    "kind": highway,
                    "ref": tags.get("ref", ""),
                    "tunnel": is_tunnel,
                })

        elif (natural == "water" or aeroway == "retention_basin") and wid not in consumed_way_ids:
            pts = resolve_way_points(way, nodes_by_id)
            if len(pts) >= 3:
                water_polys.append({"points": pts})

        elif (landuse in ("grass", "meadow") or natural == "grassland") and wid not in consumed_way_ids:
            pts = resolve_way_points(way, nodes_by_id)
            if len(pts) >= 3 and poly_area(pts) > 400:
                grass_polys.append({"points": pts})

    runway_groups: dict[str, list[dict]] = {}
    for rw in runways_raw:
        ref = rw["ref"].strip()
        if not ref:
            continue
        runway_groups.setdefault(ref, []).append(rw)

    structured_runways = []
    for ref, segs in sorted(runway_groups.items()):
        all_pts = [p for s in segs for p in s["points"]]
        if len(all_pts) < 2:
            continue
        p_west = min(all_pts, key=lambda p: p[0])
        p_east = max(all_pts, key=lambda p: p[0])
        dx = p_east[0] - p_west[0]
        dy = p_east[1] - p_west[1]
        length = math.hypot(dx, dy)
        if length < 1000:
            continue
        ux, uy = dx / length, dy / length
        projs = [p[0] * ux + p[1] * uy for p in all_pts]
        perp = sum(-p[0] * uy + p[1] * ux for p in all_pts) / len(all_pts)
        t_min, t_max = min(projs), max(projs)
        start = [round(t_min * ux - perp * uy, 2), round(t_min * uy + perp * ux, 2)]
        end = [round(t_max * ux - perp * uy, 2), round(t_max * uy + perp * ux, 2)]
        bearing_east = (math.degrees(math.atan2(ux, -uy)) + 360.0) % 360.0
        bearing_west = (bearing_east + 180.0) % 360.0
        parts = ref.split("/")
        west_designator = parts[0] if len(parts) > 0 else ref
        east_designator = parts[1] if len(parts) > 1 else ref
        is_outer = "09L" in ref or "27R" in ref or "08R" in ref or "26L" in ref or length < 3300
        width = 60.0 if is_outer else 45.0
        displaced_east_m = 600.0 if ("27L" in ref or "26R" in ref) else 0.0
        cur_length = t_max - t_min
        if ref in ("09R/27L", "08L/26R") and cur_length < 4000:
            target_len = 4200.0 if ref == "09R/27L" else 4215.0
            dx_r = end[0] - start[0]
            dy_r = end[1] - start[1]
            r_len = math.hypot(dx_r, dy_r) or 1.0
            end = [round(start[0] + (dx_r / r_len) * target_len, 2), round(start[1] + (dy_r / r_len) * target_len, 2)]
            cur_length = target_len
        structured_runways.append({
            "ref": ref,
            "westDesignator": west_designator,
            "eastDesignator": east_designator,
            "start": start,
            "end": end,
            "length": round(cur_length, 1),
            "width": width,
            "bearingEast": round(bearing_east, 2),
            "bearingWest": round(bearing_west, 2),
            "role": "landing" if is_outer else "takeoff",
            "doublet": "north" if start[1] < 0 else "south",
            "displacedEastM": displaced_east_m,
            "displacedWestM": 0.0,
        })

    adj: dict[int, set[int]] = {nid: set() for nid in graph_nodes}
    for e in graph_edges:
        adj[e["a"]].add(e["b"])
        adj[e["b"]].add(e["a"])

    used_node_ids = {nid for nid, nbrs in adj.items() if len(nbrs) > 0}
    compact_nodes = []
    id_to_idx: dict[int, int] = {}
    for nid in sorted(used_node_ids):
        nd = graph_nodes[nid]
        id_to_idx[nid] = len(compact_nodes)
        compact_nodes.append([nd["x"], nd["y"], nd["kind"], nd["ref"]])

    compact_edges = []
    seen_pairs: set[tuple[int, int]] = set()
    for e in graph_edges:
        ia = id_to_idx.get(e["a"])
        ib = id_to_idx.get(e["b"])
        if ia is None or ib is None or ia == ib:
            continue
        pair = (min(ia, ib), max(ia, ib))
        if pair in seen_pairs:
            continue
        seen_pairs.add(pair)
        compact_edges.append([ia, ib, e["dist"], e["ref"], e["kind"], 1 if e["bridge"] else 0])

    if not concorde_pos:
        cx, cy = to_meters(49.00985, 2.55945)
        concorde_pos = {
            "lat": 49.00985,
            "lon": 2.55945,
            "x": cx,
            "y": cy,
            "name": "Concorde F-BVFF",
        }

    spotter_mesnil_x, spotter_mesnil_y = to_meters(49.0209, 2.5892)
    spotter_t1_x, spotter_t1_y = to_meters(49.0185, 2.5318)

    return {
        "meta": {
            "icao": "LFPG",
            "iata": "CDG",
            "name": "Paris-Charles-de-Gaulle",
            "origin": {"lat": ORIGIN_LAT, "lon": ORIGIN_LON},
            "metersPerDegLat": round(M_PER_DEG_LAT, 3),
            "metersPerDegLon": round(M_PER_DEG_LON, 3),
            "bbox": BBOX,
        },
        "runways": structured_runways,
        "taxiways": taxiways_vis,
        "aprons": aprons,
        "buildings": buildings,
        "stands": stands,
        "holdingPoints": holding_points,
        "motorways": motorways,
        "bridges": bridges,
        "grass": grass_polys,
        "water": water_polys,
        "graph": {
            "nodes": compact_nodes,
            "edges": compact_edges,
        },
        "landmarks": {
            "concorde": concorde_pos,
            "spotters": [
                {"id": "mesnil", "name": "Butte du Mesnil-Amelot", "x": spotter_mesnil_x, "y": spotter_mesnil_y},
                {"id": "t1-west", "name": "Point Spotter Nord T1", "x": spotter_t1_x, "y": spotter_t1_y},
            ],
        },
    }


def main():
    repo_root = Path(__file__).resolve().parent.parent
    out_path = repo_root / "public" / "data" / "lfpg.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    queries = build_queries()
    all_elements: list[dict] = []
    for idx, q in enumerate(queries, 1):
        res = fetch_overpass(q, f"Q{idx}")
        all_elements.extend(res["elements"])

    dataset = build_dataset(all_elements)

    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(dataset, f, separators=(",", ":"), ensure_ascii=False)

    size_kb = out_path.stat().st_size / 1024
    print(
        f"Saved {out_path} ({size_kb:.1f} KB): "
        f"{len(dataset['runways'])} runways, "
        f"{len(dataset['taxiways'])} taxiway ways, "
        f"{len(dataset['graph']['nodes'])} graph nodes, "
        f"{len(dataset['graph']['edges'])} graph edges, "
        f"{len(dataset['aprons'])} aprons, "
        f"{len(dataset['buildings'])} buildings, "
        f"{len(dataset['stands'])} stands, "
        f"{len(dataset['bridges'])} bridges, "
        f"concorde={dataset['landmarks']['concorde']}",
        file=sys.stderr,
    )


if __name__ == "__main__":
    main()
