const EPS = 1e-9;
const CELL_CAP = 400000;
const EDGE_CLASSES = new Set(["front", "side", "rear"]);

function signedArea(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

function ensureCcw(ring) {
  const pts = ring.map(([x, y]) => [Number(x), Number(y)]);
  if (signedArea(pts) < 0) pts.reverse();
  return pts;
}

function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    if ((y1 > y) !== (y2 > y)) {
      const xAtY = x1 + ((y - y1) * (x2 - x1)) / (y2 - y1);
      if (x < xAtY) inside = !inside;
    }
  }
  return inside;
}

function pointSegmentDist2(px, py, seg) {
  const [ax, ay, bx, by] = seg;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 <= EPS) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

function cross(o, a, b) {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function onSegment(p, q, r) {
  return (
    Math.min(p[0], r[0]) - EPS <= q[0] && q[0] <= Math.max(p[0], r[0]) + EPS &&
    Math.min(p[1], r[1]) - EPS <= q[1] && q[1] <= Math.max(p[1], r[1]) + EPS
  );
}

function segmentsIntersect(a, b, c, d) {
  const o1 = cross(a, b, c);
  const o2 = cross(a, b, d);
  const o3 = cross(c, d, a);
  const o4 = cross(c, d, b);
  if (((o1 > EPS && o2 < -EPS) || (o1 < -EPS && o2 > EPS)) &&
      ((o3 > EPS && o4 < -EPS) || (o3 < -EPS && o4 > EPS))) return true;
  if (Math.abs(o1) <= EPS && onSegment(a, c, b)) return true;
  if (Math.abs(o2) <= EPS && onSegment(a, d, b)) return true;
  if (Math.abs(o3) <= EPS && onSegment(c, a, d)) return true;
  if (Math.abs(o4) <= EPS && onSegment(c, b, d)) return true;
  return false;
}

export function ringSelfIntersects(ring) {
  const n = ring.length;
  if (n < 4) return false;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segmentsIntersect(ring[i], ring[(i + 1) % n], ring[j], ring[(j + 1) % n])) return true;
    }
  }
  return false;
}

function traceLoops(kept, nx, ny, minX, minY, stepM) {
  const vertexWidth = nx + 1;
  const vertexKey = (vx, vy) => vy * vertexWidth + vx;
  const isKept = (ix, iy) => ix >= 0 && ix < nx && iy >= 0 && iy < ny && kept[iy * nx + ix] === 1;
  const byStart = new Map();
  const allEdges = [];
  const addEdge = (from, to) => {
    const edge = {
      from,
      to,
      dir: [Math.sign(to[0] - from[0]), Math.sign(to[1] - from[1])],
      used: false,
    };
    allEdges.push(edge);
    const key = vertexKey(from[0], from[1]);
    if (!byStart.has(key)) byStart.set(key, []);
    byStart.get(key).push(edge);
  };

  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      if (!isKept(ix, iy)) continue;
      const bl = [ix, iy];
      const br = [ix + 1, iy];
      const tr = [ix + 1, iy + 1];
      const tl = [ix, iy + 1];
      if (!isKept(ix, iy - 1)) addEdge(bl, br);
      if (!isKept(ix + 1, iy)) addEdge(br, tr);
      if (!isKept(ix, iy + 1)) addEdge(tr, tl);
      if (!isKept(ix - 1, iy)) addEdge(tl, bl);
    }
  }

  const loops = [];
  for (const first of allEdges) {
    if (first.used) continue;
    const gridRing = [];
    let current = first;
    let guard = 0;
    while (current && guard <= allEdges.length) {
      guard++;
      current.used = true;
      gridRing.push(current.from);
      if (current.to[0] === gridRing[0][0] && current.to[1] === gridRing[0][1]) break;
      const candidates = (byStart.get(vertexKey(current.to[0], current.to[1])) ?? []).filter((e) => !e.used);
      if (candidates.length === 0) break;
      const [dx, dy] = current.dir;
      const priority = [[-dy, dx], [dx, dy], [dy, -dx], [-dy, -dx]];
      let next = null;
      for (const dir of priority) {
        next = candidates.find((e) => e.dir[0] === dir[0] && e.dir[1] === dir[1]) ?? null;
        if (next) break;
      }
      current = next ?? candidates[0];
    }
    if (gridRing.length < 4) continue;
    const corners = gridRing.filter((vertex, i) => {
      const prev = gridRing[(i - 1 + gridRing.length) % gridRing.length];
      const next = gridRing[(i + 1) % gridRing.length];
      const crossZ =
        (vertex[0] - prev[0]) * (next[1] - vertex[1]) -
        (vertex[1] - prev[1]) * (next[0] - vertex[0]);
      return crossZ !== 0;
    });
    const ring = corners.map(([vx, vy]) => [minX + vx * stepM, minY + vy * stepM]);
    loops.push({ ring, signed: signedArea(ring) });
  }
  return loops;
}

export function inset(ring, spec, edgeClasses, options = {}) {
  if (!Array.isArray(ring)) throw new Error("ring must be an array of [x, y] points");
  if (!Array.isArray(edgeClasses) || edgeClasses.length !== ring.length) {
    const got = Array.isArray(edgeClasses) ? edgeClasses.length : "non-array";
    throw new Error(`edgeClasses length (${got}) must equal ring length (${ring.length})`);
  }
  for (const cls of edgeClasses) {
    if (!EDGE_CLASSES.has(cls)) throw new Error(`edgeClasses entries must be front, side, or rear, got ${JSON.stringify(cls)}`);
  }
  let stepM = options.stepM ?? 0.5;
  if (!(stepM > 0) || !Number.isFinite(stepM)) throw new RangeError("stepM must be positive");

  const heightMask = options.heightMask ?? null;
  let heightSegs = [];
  let heightRequired2 = 0;
  if (heightMask) {
    const segments = Array.isArray(heightMask.segmentsLocal) ? heightMask.segmentsLocal : [];
    heightSegs = segments.map((seg) => {
      const a = seg[0];
      const b = seg[1];
      if (!a || !b) throw new Error("heightMask segmentsLocal entries must be [[x, y], [x, y]]");
      return [Number(a[0]), Number(a[1]), Number(b[0]), Number(b[1])];
    });
    const minDistanceM = Number(heightMask.minDistanceM ?? 0);
    if (!(minDistanceM >= 0) || !Number.isFinite(minDistanceM)) throw new RangeError("heightMask minDistanceM must be nonnegative");
    heightRequired2 = minDistanceM ** 2;
  }

  const originalPts = ring.map(([x, y]) => [Number(x), Number(y)]);
  const groups = { front: [], side: [], rear: [] };
  for (let i = 0; i < originalPts.length; i++) {
    const a = originalPts[i];
    const b = originalPts[(i + 1) % originalPts.length];
    groups[edgeClasses[i]].push([a[0], a[1], b[0], b[1]]);
  }
  const pts = ensureCcw(originalPts);
  const required2 = {
    front: spec.frontM ** 2,
    side: spec.sideM ** 2,
    rear: spec.rearM ** 2,
  };

  let minX = Infinity;
  let hiX = -Infinity;
  let minY = Infinity;
  let hiY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > hiX) hiX = x;
    if (y < minY) minY = y;
    if (y > hiY) hiY = y;
  }
  const widthM = hiX - minX;
  const heightM = hiY - minY;
  let nx = Math.ceil(widthM / stepM - EPS);
  let ny = Math.ceil(heightM / stepM - EPS);
  while (nx > 0 && ny > 0 && nx * ny > CELL_CAP) {
    stepM *= Math.sqrt((nx * ny) / CELL_CAP) * 1.000001;
    nx = Math.ceil(widthM / stepM - EPS);
    ny = Math.ceil(heightM / stepM - EPS);
  }

  const kept = new Uint8Array(Math.max(0, nx * ny));
  let cellCount = 0;
  for (let iy = 0; iy < ny; iy++) {
    const cy = minY + (iy + 0.5) * stepM;
    for (let ix = 0; ix < nx; ix++) {
      const cx = minX + (ix + 0.5) * stepM;
      if (!pointInPolygon(cx, cy, pts)) continue;
      let ok = true;
      for (const cls of ["front", "side", "rear"]) {
        const segs = groups[cls];
        if (segs.length === 0) continue;
        let minDist2 = Infinity;
        for (const seg of segs) minDist2 = Math.min(minDist2, pointSegmentDist2(cx, cy, seg));
        if (minDist2 < required2[cls] - EPS) {
          ok = false;
          break;
        }
      }
      if (ok && heightSegs.length > 0) {
        let minDist2 = Infinity;
        for (const seg of heightSegs) minDist2 = Math.min(minDist2, pointSegmentDist2(cx, cy, seg));
        if (minDist2 < heightRequired2 - EPS) ok = false;
      }
      if (ok) {
        kept[iy * nx + ix] = 1;
        cellCount++;
      }
    }
  }

  if (cellCount === 0) {
    return { polygons: [], areaM2: 0, valid: true, empty: true, components: 0, cellCount: 0, stepM };
  }

  const loops = traceLoops(kept, nx, ny, minX, minY, stepM);
  const exteriors = loops
    .filter((loop) => loop.signed > 0)
    .map((loop) => ({ exterior: loop.ring, holes: [], areaAbs: Math.abs(loop.signed) }));
  const holes = loops.filter((loop) => loop.signed < 0);

  for (const hole of holes) {
    const containing = exteriors
      .filter((poly) => pointInPolygon(hole.ring[0][0], hole.ring[0][1], poly.exterior))
      .sort((a, b) => a.areaAbs - b.areaAbs);
    if (containing.length > 0) containing[0].holes.push(hole.ring);
    else exteriors.push({ exterior: [...hole.ring].reverse(), holes: [], areaAbs: Math.abs(hole.signed) });
  }

  exteriors.sort((a, b) => a.exterior[0][1] - b.exterior[0][1] || a.exterior[0][0] - b.exterior[0][0]);
  const polygons = exteriors.map(({ exterior, holes: polyHoles }) => ({ exterior, holes: polyHoles }));
  const areaM2 = polygons.reduce(
    (sum, poly) =>
      sum +
      Math.abs(signedArea(poly.exterior)) -
      poly.holes.reduce((holeSum, hole) => holeSum + Math.abs(signedArea(hole)), 0),
    0,
  );
  const valid = polygons.every(
    (poly) => !ringSelfIntersects(poly.exterior) && poly.holes.every((hole) => !ringSelfIntersects(hole)),
  );

  return {
    polygons,
    areaM2,
    valid,
    empty: polygons.length === 0 || areaM2 <= 0,
    components: polygons.length,
    cellCount,
    stepM,
  };
}
