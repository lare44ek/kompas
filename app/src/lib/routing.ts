import type { FloorsBundle, FloorData } from '../components/FloorPlan';

export interface RoomEndpoint {
  key: string;
  building: string;
  floor: number;
  id: string;
  rawLabel: string;
  label: string;
  searchBlob: string;
  cx: number;
  cy: number;
}

export interface RouteSegment {
  building: string;
  floor: number;
  points: [number, number][];
  startPoint: [number, number];
  endPoint: [number, number];
  startKind: 'start' | 'lift' | 'enter';
  endKind: 'end' | 'lift' | 'exit';
}

export interface IndoorRouteResult {
  from: RoomEndpoint;
  to: RoomEndpoint;
  segments: RouteSegment[];
  steps: string[];
}

interface GraphNode {
  id: number;
  building: string;
  floor: number;
  x: number;
  y: number;
  tag?: string;
}

interface Edge {
  to: number;
  w: number;
  kind: 'walk' | 'lift' | 'yard';
}

// Verified corridor skeleton for Building 1 Floor 1 (Scheme 17 polygonal plan)
const B1_F1_SPINES: [[number, number], [number, number]][] = [
  // Main entrance & vestibule
  [[535.3, 720], [535.3, 664.8]],
  [[535.3, 664.8], [535.3, 631]],
  [[535.3, 631], [535.3, 588]],
  // East long-wing corridor
  [[535.3, 664.8], [608, 664.8]],
  [[608, 664.8], [656, 664.8]],
  [[656, 664.8], [767, 664.8]],
  [[767, 664.8], [925, 664.8]],
  [[925, 664.8], [1068, 664.8]],
  [[1068, 664.8], [1118, 664.8]],
  // Vestibule lifts & cafe pocket
  [[608, 664.8], [608, 639]],
  [[656, 664.8], [656, 620]],
  [[656, 620], [615, 620]],
  // North-east hall pocket
  [[925, 664.8], [925, 618]],
  [[925, 618], [960, 618]],
  // West side corridor (Library, Assembly Hall, Restrooms)
  [[535.3, 588], [463, 588]],
  [[463, 588], [334, 588]],
  [[334, 588], [296, 588]],
  [[463, 588], [463, 657]],
  [[296, 588], [296, 601]],
  [[296, 588], [296, 574]],
  [[296, 574], [286, 574]],
  [[296, 574], [296, 556]],
  [[296, 556], [286, 556]],
  // Large hall & Cloakroom
  [[463, 588], [447, 540]],
  [[447, 540], [447, 478]],
  [[447, 478], [447, 421]],
  [[447, 478], [420, 478]],
  // str. 2 Online Hall & s2 Lifts
  [[385, 421], [447, 421]],
  [[447, 421], [565, 421]],
  [[385, 421], [385, 395]],
  // Sports wing diagonal corridor (-18 deg)
  [[447, 478], [320, 425]],
  [[320, 425], [309, 392]],
  [[309, 392], [283, 312]],
  [[283, 312], [255, 226]],
  [[255, 226], [244, 192]]
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

function closestPointOnSeg(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): [number, number, number] {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 1e-9 ? clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1) : 0;
  const qx = ax + dx * t;
  const qy = ay + dy * t;
  return [qx, qy, Math.hypot(px - qx, py - qy)];
}

function simplifyPoints(pts: [number, number][]): [number, number][] {
  if (pts.length <= 2) return pts;
  const dedup: [number, number][] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = dedup[dedup.length - 1];
    if (Math.hypot(pts[i][0] - prev[0], pts[i][1] - prev[1]) < 0.6) continue;
    if (dedup.length >= 2) {
      const prev2 = dedup[dedup.length - 2];
      const cross =
        (prev[0] - prev2[0]) * (pts[i][1] - prev[1]) -
        (prev[1] - prev2[1]) * (pts[i][0] - prev[0]);
      const dot =
        (prev[0] - prev2[0]) * (pts[i][0] - prev[0]) +
        (prev[1] - prev2[1]) * (pts[i][1] - prev[1]);
      if (Math.abs(cross) < 2.5 && dot >= 0) {
        dedup[dedup.length - 1] = pts[i];
        continue;
      }
    }
    dedup.push(pts[i]);
  }
  return dedup;
}

export function buildRoomCatalog(
  bundle: FloorsBundle,
  trPlan: (s: string) => string
): RoomEndpoint[] {
  const list: RoomEndpoint[] = [];
  for (const [bk, fls] of Object.entries(bundle.floors)) {
    for (const [fKey, fl] of Object.entries(fls)) {
      const floorNum = Number(fKey);
      if (!Number.isFinite(floorNum)) continue;
      for (const raw of fl.c) {
        const [tCell, x, y, w, h, v, , lp] = raw;
        if ((tCell !== 'r' && tCell !== 'h' && tCell !== 'w') || !v || v === 'Lecture hall') {
          continue;
        }
        const meta = bundle.rooms[v] || {};
        const rawLabel = meta.l || v;
        const label = trPlan(rawLabel);
        const cx = lp ? lp[0] : x + w / 2;
        const cy = lp ? lp[1] : y + h / 2;
        const key = `${bk}:${floorNum}:${v}`;
        const blob = `${v} ${rawLabel} ${label} ${meta.i || ''}`.toLowerCase();
        list.push({
          key,
          building: bk,
          floor: floorNum,
          id: v,
          rawLabel,
          label,
          searchBlob: blob,
          cx,
          cy
        });
      }
    }
  }
  // Add Main Entrance on Building 1 Floor 1
  const entLabel = trPlan('Главный вход');
  list.unshift({
    key: 'b1:1:entrance-b1',
    building: 'b1',
    floor: 1,
    id: 'entrance-b1',
    rawLabel: 'Главный вход',
    label: entLabel,
    searchBlob: `главный вход вход main entrance entrance ${entLabel.toLowerCase()}`,
    cx: 535.3,
    cy: 720
  });
  return list;
}

export function resolveRoomQuery(
  catalog: RoomEndpoint[],
  rawQuery: string,
  preferredBuilding?: string
): RoomEndpoint | null {
  const q0 = rawQuery.trim().toLowerCase();
  if (!q0) return null;
  // Strip optional building/floor suffix in autocomplete display like "1401 (К. 1 · 4 эт.)"
  const qClean = q0.replace(/\s*\(.*\)\s*$/, '').trim();
  const qNorm = qClean.replace(/^([13][1-8]\d\d)[абab]$/, '$1');

  if (/^(имо|imo|визов)/.test(qClean)) {
    const imo = catalog.find((e) => e.id === '1401');
    if (imo) return imo;
  }

  // 1. Exact ID or label match
  const exact = catalog.filter(
    (e) =>
      e.id.toLowerCase() === qClean ||
      e.id.toLowerCase() === qNorm ||
      e.rawLabel.toLowerCase() === qClean ||
      e.rawLabel.toLowerCase() === qNorm ||
      e.label.toLowerCase() === qClean
  );
  if (exact.length > 0) {
    return exact.find((e) => e.building === preferredBuilding) || exact[0];
  }

  // 2. Prefix match on label/id
  const pref = catalog.filter(
    (e) =>
      e.rawLabel.toLowerCase().startsWith(qClean) ||
      e.label.toLowerCase().startsWith(qClean) ||
      e.id.toLowerCase().startsWith(qNorm)
  );
  if (pref.length > 0) {
    return pref.find((e) => e.building === preferredBuilding) || pref[0];
  }

  // 3. Substring match in searchBlob
  const sub = catalog.filter((e) => e.searchBlob.includes(qClean) || e.searchBlob.includes(qNorm));
  if (sub.length > 0) {
    return sub.find((e) => e.building === preferredBuilding) || sub[0];
  }

  return null;
}

class CampusRouterGraph {
  nodes: GraphNode[] = [];
  adj: Edge[][] = [];
  roomNode = new Map<string, number>();
  shaftNodes = new Map<string, number[]>();

  addNode(building: string, floor: number, x: number, y: number, tag?: string): number {
    const id = this.nodes.length;
    this.nodes.push({ id, building, floor, x, y, tag });
    this.adj.push([]);
    return id;
  }

  addEdge(a: number, b: number, w?: number, kind: Edge['kind'] = 'walk') {
    if (a === b) return;
    const dist =
      w !== undefined
        ? w
        : Math.hypot(this.nodes[a].x - this.nodes[b].x, this.nodes[a].y - this.nodes[b].y);
    this.adj[a].push({ to: b, w: dist, kind });
    this.adj[b].push({ to: a, w: dist, kind });
  }

  registerShaft(shaftKey: string, nodeId: number) {
    const arr = this.shaftNodes.get(shaftKey);
    if (arr) arr.push(nodeId);
    else this.shaftNodes.set(shaftKey, [nodeId]);
  }
}

function buildB1Floor1Subgraph(g: CampusRouterGraph, fl: FloorData) {
  // Split spine segments dynamically as rooms/lifts attach to them
  interface SpineTrack {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    pts: [number, number][]; // [t_0_to_1, nodeId]
  }
  const keyPt = (x: number, y: number) => `${Math.round(x * 10)}:${Math.round(y * 10)}`;
  const ptMap = new Map<string, number>();
  const getSpineNode = (x: number, y: number) => {
    const k = keyPt(x, y);
    const ex = ptMap.get(k);
    if (ex !== undefined) return ex;
    const nid = g.addNode('b1', 1, x, y);
    ptMap.set(k, nid);
    return nid;
  };

  const tracks: SpineTrack[] = B1_F1_SPINES.map(([a, b]) => {
    const na = getSpineNode(a[0], a[1]);
    const nb = getSpineNode(b[0], b[1]);
    return {
      ax: a[0],
      ay: a[1],
      bx: b[0],
      by: b[1],
      pts: [
        [0, na],
        [1, nb]
      ]
    };
  });

  // Main entrance endpoint
  const entCorNode = getSpineNode(535.3, 720);
  g.roomNode.set('b1:1:entrance-b1', entCorNode);

  // Attach every polygon cell to nearest spine point using its closest polygon boundary sample
  for (const raw of fl.c) {
    const [tCell, x, y, w, h, v, poly] = raw;
    if (tCell === 'c' || tCell === 'p' || tCell === 'x') continue;

    // Sample polygon boundary midpoints & vertices (or rect edges)
    const samples: [number, number][] = [];
    if (poly && poly.length >= 3) {
      for (let i = 0; i < poly.length; i++) {
        const p1 = poly[i];
        const p2 = poly[(i + 1) % poly.length];
        samples.push(p1, [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2]);
      }
    } else {
      samples.push(
        [x + w / 2, y],
        [x + w / 2, y + h],
        [x, y + h / 2],
        [x + w, y + h / 2]
      );
    }

    let bestDist = Infinity;
    let bestDoor: [number, number] = [x + w / 2, y + h / 2];
    let bestProj: [number, number] = [x + w / 2, y + h / 2];
    let bestTrackIdx = 0;

    for (const [sx, sy] of samples) {
      for (let ti = 0; ti < tracks.length; ti++) {
        const tr = tracks[ti];
        const [qx, qy, d] = closestPointOnSeg(sx, sy, tr.ax, tr.ay, tr.bx, tr.by);
        if (d < bestDist) {
          bestDist = d;
          bestDoor = [sx, sy];
          bestProj = [qx, qy];
          bestTrackIdx = ti;
        }
      }
    }

    const tr = tracks[bestTrackIdx];
    const len = Math.hypot(tr.bx - tr.ax, tr.by - tr.ay) || 1;
    const tParam = clamp(Math.hypot(bestProj[0] - tr.ax, bestProj[1] - tr.ay) / len, 0, 1);
    const corNode = getSpineNode(bestProj[0], bestProj[1]);
    tr.pts.push([tParam, corNode]);

    const doorNode = g.addNode('b1', 1, bestDoor[0], bestDoor[1]);
    g.addEdge(doorNode, corNode);

    if ((tCell === 'r' || tCell === 'h' || tCell === 'w') && v && v !== 'Lecture hall') {
      g.roomNode.set(`b1:1:${v}`, doorNode);
    }

    // Register vertical shafts on Building 1 Floor 1
    if (tCell === 'l' && x > 580 && x < 630 && y > 615 && y < 645) {
      g.registerShaft('b1:north', doorNode);
    } else if (tCell === 's' && x > 320 && x < 345 && y > 570 && y < 605) {
      g.registerShaft('b1:south', doorNode);
    } else if (tCell === 'l' && x > 370 && x < 390 && y > 370 && y < 416) {
      g.registerShaft('b1:s2', doorNode);
    }
  }

  // Chain sorted points along every spine track
  for (const tr of tracks) {
    tr.pts.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < tr.pts.length; i++) {
      g.addEdge(tr.pts[i - 1][1], tr.pts[i][1]);
    }
  }
}

function buildRectFloorSubgraph(g: CampusRouterGraph, bk: string, floor: number, fl: FloorData) {
  interface CorLine {
    x: number;
    y: number;
    w: number;
    h: number;
    isPass: boolean;
    hz: boolean;
    k: number; // fixed coordinate (cy if hz else cx)
    a: number; // start along axis
    b: number; // end along axis
    hw: number; // half thickness
    pts: [number, number][]; // [coord_along_axis, nodeId]
  }

  const lines: CorLine[] = fl.c
    .filter((raw) => raw[0] === 'c' || raw[0] === 'p')
    .map((raw) => {
      const [tCell, x, y, w, h] = raw;
      const hz = w >= h;
      return {
        x,
        y,
        w,
        h,
        isPass: tCell === 'p',
        hz,
        k: hz ? y + h / 2 : x + w / 2,
        a: hz ? x : y,
        b: hz ? x + w : y + h,
        hw: (hz ? h : w) / 2,
        pts: []
      };
    });

  const wallsX = fl.c.filter((raw) => raw[0] === 'x');
  const blocked = (x1: number, y1: number, x2: number, y2: number) =>
    wallsX.some(
      ([, rx, ry, rw, rh]) =>
        Math.max(x1, x2) >= rx &&
        Math.min(x1, x2) <= rx + rw &&
        Math.max(y1, y2) >= ry &&
        Math.min(y1, y2) <= ry + rh
    );
  const clampEnd = (l: CorLine, t: number) => clamp(t, l.a, l.b);

  const addLineNode = (l: CorLine, coord: number): number => {
    const nx = l.hz ? coord : l.k;
    const ny = l.hz ? l.k : coord;
    const nid = g.addNode(bk, floor, nx, ny);
    l.pts.push([coord, nid]);
    return nid;
  };

  // Connect perpendicular & touching collinear corridors
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const A = lines[i];
      const B = lines[j];
      if (A.hz !== B.hz) {
        const H = A.hz ? A : B;
        const V = A.hz ? B : A;
        if (
          V.k >= H.a - V.hw - 3.5 &&
          V.k <= H.b + V.hw + 3.5 &&
          H.k >= V.a - H.hw - 3.5 &&
          H.k <= V.b + H.hw + 3.5 &&
          !blocked(V.k, clampEnd(V, H.k), V.k, H.k) &&
          !blocked(clampEnd(H, V.k), H.k, V.k, H.k)
        ) {
          const nid = addLineNode(H, V.k);
          V.pts.push([H.k, nid]);
        }
      } else if (Math.abs(A.k - B.k) <= A.hw + B.hw + 3.5) {
        if (Math.abs(A.b - B.a) < 3.5) {
          g.addEdge(addLineNode(A, A.b), addLineNode(B, B.a));
        } else if (Math.abs(B.b - A.a) < 3.5) {
          g.addEdge(addLineNode(B, B.b), addLineNode(A, A.a));
        } else {
          const ovLo = Math.max(A.a, B.a);
          const ovHi = Math.min(A.b, B.b);
          if (ovHi >= ovLo) {
            const mid = (ovLo + ovHi) / 2;
            g.addEdge(addLineNode(A, mid), addLineNode(B, mid));
          }
        }
      }
    }
  }

  // Attach rooms, lecture halls, lifts, and stairs to adjacent corridors
  for (const raw of fl.c) {
    const [tCell, x, y, w, h, v] = raw;
    if (tCell === 'c' || tCell === 'p' || tCell === 'x' || tCell === 'v') continue;
    const cx = x + w / 2;
    const cy = y + h / 2;

    let bestLine: CorLine | null = null;
    let bestOverlap = -4;
    let bestLo = 0;
    let bestHi = 0;

    for (const l of lines) {
      if (l.isPass) continue;
      if (x > l.x + l.w + 3.5 || x + w < l.x - 3.5 || y > l.y + l.h + 3.5 || y + h < l.y - 3.5) {
        continue;
      }
      const lo = Math.max(l.hz ? x : y, l.a);
      const hi = Math.min(l.hz ? x + w : y + h, l.b);
      if (hi - lo > bestOverlap) {
        bestOverlap = hi - lo;
        bestLine = l;
        bestLo = Math.min(lo, hi);
        bestHi = Math.max(lo, hi);
      }
    }

    if (!bestLine) continue;
    const coord = clamp(bestLine.hz ? cx : cy, bestLo, bestHi);
    const corNode = addLineNode(bestLine, coord);
    const corX = bestLine.hz ? coord : bestLine.k;
    const corY = bestLine.hz ? bestLine.k : coord;
    const doorX = clamp(corX, x, x + w);
    const doorY = clamp(corY, y, y + h);
    const doorNode = g.addNode(bk, floor, doorX, doorY);
    g.addEdge(doorNode, corNode);

    if ((tCell === 'r' || tCell === 'h' || tCell === 'w') && v && v !== 'Lecture hall') {
      g.roomNode.set(`${bk}:${floor}:${v}`, doorNode);
    }
    if (tCell === 'l' && v) {
      g.registerShaft(`${bk}:${v}`, doorNode);
    }
  }

  // Building 3 Floor 1 entrance node for cross-building transfers
  if (bk === 'b3' && floor === 1 && lines.length > 0) {
    const entLine = lines.find((l) => l.hz && l.y > 450) || lines[0];
    const entNode = addLineNode(entLine, (entLine.a + entLine.b) / 2);
    g.roomNode.set('b3:1:entrance-b3', entNode);
  }

  // Chain corridor nodes along each line
  for (const l of lines) {
    l.pts.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < l.pts.length; i++) {
      g.addEdge(l.pts[i - 1][1], l.pts[i][1]);
    }
  }
}

function buildCampusGraph(bundle: FloorsBundle): CampusRouterGraph {
  const g = new CampusRouterGraph();
  for (const [bk, fls] of Object.entries(bundle.floors)) {
    for (const [fKey, fl] of Object.entries(fls)) {
      const floorNum = Number(fKey);
      if (!Number.isFinite(floorNum)) continue;
      if (bk === 'b1' && floorNum === 1 && fl.plan) {
        buildB1Floor1Subgraph(g, fl);
      } else {
        buildRectFloorSubgraph(g, bk, floorNum, fl);
      }
    }
  }

  // Connect vertical lift/stair shafts across floors
  for (const [, nodeIds] of g.shaftNodes.entries()) {
    for (let i = 0; i < nodeIds.length; i++) {
      for (let j = i + 1; j < nodeIds.length; j++) {
        const na = g.nodes[nodeIds[i]];
        const nb = g.nodes[nodeIds[j]];
        const penalty = na.floor === nb.floor ? 10 : 140 + Math.abs(na.floor - nb.floor) * 45;
        g.addEdge(na.id, nb.id, penalty, na.floor === nb.floor ? 'walk' : 'lift');
      }
    }
  }

  // Cross-building courtyard walk between Building 1 Main Entrance and Building 3 Floor 1
  const b1Ent = g.roomNode.get('b1:1:entrance-b1');
  const b3Ent = g.roomNode.get('b3:1:entrance-b3');
  if (b1Ent !== undefined && b3Ent !== undefined) {
    g.addEdge(b1Ent, b3Ent, 650, 'yard');
  }

  return g;
}

export function findIndoorRoute(
  bundle: FloorsBundle,
  fromEp: RoomEndpoint,
  toEp: RoomEndpoint,
  pl: Record<string, string>,
  bNames: Record<string, string>
): IndoorRouteResult | null {
  if (fromEp.key === toEp.key) return null;
  const g = buildCampusGraph(bundle);
  const startId = g.roomNode.get(fromEp.key);
  const endId = g.roomNode.get(toEp.key);
  if (startId === undefined || endId === undefined) return null;

  const n = g.nodes.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const prevKind: Edge['kind'][] = new Array(n).fill('walk');
  const visited = new Uint8Array(n);
  dist[startId] = 0;

  for (let step = 0; step < n; step++) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && dist[i] < best) {
        best = dist[i];
        u = i;
      }
    }
    if (u < 0 || u === endId) break;
    visited[u] = 1;
    for (const e of g.adj[u]) {
      const nd = dist[u] + e.w;
      if (nd < dist[e.to]) {
        dist[e.to] = nd;
        prev[e.to] = u;
        prevKind[e.to] = e.kind;
      }
    }
  }

  if (!Number.isFinite(dist[endId])) return null;

  // Reconstruct node sequence
  const seq: number[] = [];
  for (let cur = endId; cur !== -1; cur = prev[cur]) {
    seq.push(cur);
  }
  seq.reverse();

  // Group consecutive nodes on the same (building, floor) into RouteSegments
  const segments: RouteSegment[] = [];
  let segStartIdx = 0;
  for (let i = 1; i <= seq.length; i++) {
    const prevNode = g.nodes[seq[i - 1]];
    const curNode = i < seq.length ? g.nodes[seq[i]] : null;
    if (!curNode || curNode.building !== prevNode.building || curNode.floor !== prevNode.floor) {
      const rawPts: [number, number][] = [];
      for (let k = segStartIdx; k < i; k++) {
        rawPts.push([g.nodes[seq[k]].x, g.nodes[seq[k]].y]);
      }
      const pts = simplifyPoints(rawPts);
      const isFirst = segStartIdx === 0;
      const isLast = i === seq.length;
      const inTransition = isFirst ? 'start' : prevKind[seq[segStartIdx]] === 'yard' ? 'enter' : 'lift';
      const outTransition = isLast ? 'end' : prevKind[seq[i]] === 'yard' ? 'exit' : 'lift';
      segments.push({
        building: prevNode.building,
        floor: prevNode.floor,
        points: pts,
        startPoint: pts[0],
        endPoint: pts[pts.length - 1],
        startKind: inTransition,
        endKind: outTransition
      });
      segStartIdx = i;
    }
  }

  // Build concise, localized step-by-step instructions
  const steps: string[] = [];
  const tpl = (s: string, vars: Record<string, string>) =>
    Object.entries(vars).reduce((acc, [k, val]) => acc.replace(`{${k}}`, val), s);

  steps.push(
    tpl(pl.rtStepStart || 'Start at {from} ({b}, floor {f}).', {
      from: fromEp.label,
      b: bNames[fromEp.building] || fromEp.building,
      f: String(fromEp.floor)
    })
  );

  for (let si = 0; si < segments.length; si++) {
    const seg = segments[si];
    const nextSeg = segments[si + 1];
    if (nextSeg) {
      if (seg.building !== nextSeg.building) {
        steps.push(
          tpl(pl.rtStepCrossBld || 'Cross courtyard to {b}.', {
            b: bNames[nextSeg.building] || nextSeg.building
          })
        );
      } else {
        // Intermediate bridge / hall transfer floor
        if (si > 0 && seg.floor === 4 && seg.endKind === 'lift') {
          steps.push(pl.rtStepBridge || 'Cross the 4th-floor passage to str. 2 lift.');
        } else if (si > 0 && seg.floor === 1 && seg.endKind === 'lift') {
          steps.push(pl.rtStepHall1 || 'Walk through the floor 1 hall to the lift.');
        }
        steps.push(
          tpl(pl.rtStepLift || 'Take lift/stairs to floor {f}.', {
            f: String(nextSeg.floor)
          })
        );
      }
    } else {
      steps.push(
        tpl(pl.rtStepWalk || 'Follow the route line to {to}.', {
          to: toEp.label
        })
      );
    }
  }

  return {
    from: fromEp,
    to: toEp,
    segments,
    steps
  };
}
