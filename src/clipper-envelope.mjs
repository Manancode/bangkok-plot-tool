const EDGE_CLASSES = new Set(["front", "side", "rear"]);
const EPS = 1e-9;
export const CLIPPER_SCALE = 1000;
export const CLIPPER_ARC_TOLERANCE_UNITS = 10;
const MAX_RING_VERTICES = 10000;
const MAX_EXTENT_M = 100000;
const MAX_SCALED_COORD = 1e9;

export async function loadDefaultClipperModule() {
  const factoryModule = await import("./vendor/clipper2z.js");
  const factory = factoryModule.default ?? factoryModule;
  return factory();
}

function signedArea(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

function ccwRingAndClasses(ring, classes) {
  const pts = ring.map(([x, y]) => [Number(x), Number(y)]);
  if (signedArea(pts) >= 0) return { pts, classes: [...classes] };
  pts.reverse();
  const n = classes.length;
  const effective = classes.map((_, i) => (i < n - 1 ? classes[n - 2 - i] : classes[n - 1]));
  return { pts, classes: effective };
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

function ringSelfIntersects(ring) {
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

export function createClipperInset(mod) {
  if (!mod || typeof mod.MakePath64 !== "function" || typeof mod.InflatePaths64 !== "function" ||
      typeof mod.Difference64 !== "function" || typeof mod.Paths64 !== "function") {
    throw new Error("clipper module missing required functions");
  }
  const { MakePath64, Paths64, InflatePaths64, Difference64, JoinType, EndType, FillRule } = mod;

  function toPaths(rings) {
    const paths = new Paths64();
    for (const ring of rings) {
      const flat = [];
      for (const [x, y] of ring) flat.push(Math.round(x * CLIPPER_SCALE), Math.round(y * CLIPPER_SCALE));
      const path = MakePath64(flat);
      paths.push_back(path);
      path.delete?.();
    }
    return paths;
  }

  function readPaths(paths) {
    const out = [];
    for (let i = 0; i < paths.size(); i++) {
      const path = paths.get(i);
      const ring = [];
      for (let j = 0; j < path.size(); j++) {
        const pt = path.get(j);
        ring.push([Number(pt.x) / CLIPPER_SCALE, Number(pt.y) / CLIPPER_SCALE]);
        pt.delete?.();
      }
      path.delete?.();
      if (ring.length >= 3) out.push(ring);
    }
    return out;
  }

  function deletePathsContents(paths) {
    for (let i = 0; i < paths.size(); i++) paths.get(i).delete?.();
    paths.delete?.();
  }

  function subtractCapsule(current, a, b, distanceM) {
    if (!(distanceM > 0)) return current;
    const segment = toPaths([[a, b]]);
    let capsule = null;
    let result = null;
    try {
      capsule = InflatePaths64(
        segment,
        Math.round(distanceM * CLIPPER_SCALE),
        JoinType.Round,
        EndType.Round,
        2,
        CLIPPER_ARC_TOLERANCE_UNITS,
      );
      result = Difference64(current, capsule, FillRule.NonZero);
    } finally {
      deletePathsContents(segment);
      if (capsule) deletePathsContents(capsule);
      deletePathsContents(current);
    }
    return result;
  }

  return function inset(ring, spec, edgeClasses, options = {}) {
    if (!Array.isArray(ring)) throw new Error("ring must be an array of [x, y] points");
    if (!Array.isArray(edgeClasses) || edgeClasses.length !== ring.length) {
      const got = Array.isArray(edgeClasses) ? edgeClasses.length : "non-array";
      throw new Error(`edgeClasses length (${got}) must equal ring length (${ring.length})`);
    }
    for (const cls of edgeClasses) {
      if (!EDGE_CLASSES.has(cls)) throw new Error(`edgeClasses entries must be front, side, or rear, got ${JSON.stringify(cls)}`);
    }
    for (const key of ["frontM", "sideM", "rearM"]) {
      const value = Number(spec?.[key]);
      if (!(value >= 0) || !Number.isFinite(value)) throw new RangeError(`spec ${key} must be nonnegative`);
    }
    if (ring.length > MAX_RING_VERTICES) {
      throw new RangeError(`clipper work guard: ring vertex count ${ring.length} exceeds ${MAX_RING_VERTICES}`);
    }
    const oriented = ccwRingAndClasses(ring, edgeClasses);
    const pts = oriented.pts;
    const orientedClasses = oriented.classes;
    for (const [x, y] of pts) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError("ring coordinates must be finite");
      if (Math.abs(x * CLIPPER_SCALE) > MAX_SCALED_COORD || Math.abs(y * CLIPPER_SCALE) > MAX_SCALED_COORD) {
        throw new RangeError("clipper work guard: scaled coordinate exceeds limit");
      }
    }
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const extentX = Math.max(...xs) - Math.min(...xs);
    const extentY = Math.max(...ys) - Math.min(...ys);
    if (extentX > MAX_EXTENT_M || extentY > MAX_EXTENT_M) {
      throw new RangeError("clipper work guard: extent exceeds limit");
    }

    const heightMask = options.heightMask ?? null;
    let heightSegs = [];
    let heightDistanceM = 0;
    if (heightMask) {
      const segments = Array.isArray(heightMask.segmentsLocal) ? heightMask.segmentsLocal : [];
      heightSegs = segments.map((seg) => {
        const a = seg[0];
        const b = seg[1];
        if (!a || !b) throw new Error("heightMask segmentsLocal entries must be [[x, y], [x, y]]");
        return [[Number(a[0]), Number(a[1])], [Number(b[0]), Number(b[1])]];
      });
      heightDistanceM = Number(heightMask.minDistanceM ?? 0);
      if (!(heightDistanceM >= 0) || !Number.isFinite(heightDistanceM)) throw new RangeError("heightMask minDistanceM must be nonnegative");
    }

    const distanceFor = (cls) => cls === "front" ? spec.frontM : cls === "rear" ? spec.rearM : spec.sideM;
    let current = toPaths([pts]);
    if (pts.length < 3) {
      deletePathsContents(current);
      return { polygons: [], areaM2: 0, valid: true, empty: true, components: 0, cellCount: 0, stepM: options.stepM ?? 0, kernel: "clipper-wasm" };
    }
    for (let i = 0; i < pts.length; i++) {
      current = subtractCapsule(current, pts[i], pts[(i + 1) % pts.length], distanceFor(orientedClasses[i]));
    }
    for (const [a, b] of heightSegs) {
      current = subtractCapsule(current, a, b, heightDistanceM);
    }

    const rings = readPaths(current);
    deletePathsContents(current);
    const exteriors = [];
    const holes = [];
    for (const ringPath of rings) {
      const signed = signedArea(ringPath);
      if (Math.abs(signed) <= EPS) continue;
      if (signed > 0) exteriors.push({ exterior: ringPath, holes: [], areaAbs: Math.abs(signed) });
      else holes.push(ringPath);
    }
    for (const hole of holes) {
      const containing = exteriors
        .filter((poly) => pointInPolygon(hole[0][0], hole[0][1], poly.exterior))
        .sort((a, b) => a.areaAbs - b.areaAbs);
      if (containing.length > 0) containing[0].holes.push(hole);
      else exteriors.push({ exterior: [...hole].reverse(), holes: [], areaAbs: Math.abs(signedArea(hole)) });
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
    const cellCount = polygons.reduce(
      (sum, poly) => sum + poly.exterior.length + poly.holes.reduce((s, hole) => s + hole.length, 0),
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
      stepM: options.stepM ?? 0,
      kernel: "clipper-wasm",
    };
  };
}
