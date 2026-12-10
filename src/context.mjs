import { SAMPLE_FEATURES } from "./sample-surroundings.mjs";

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const DEFAULT_TIMEOUT_MS = 20000;

function formatDeg(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`bbox coordinate must be finite: ${value}`);
  return String(Number(n.toFixed(6)));
}

function round6(value) {
  const rounded = Number(Number(value).toFixed(6));
  return rounded === 0 ? 0 : rounded;
}

export function buildOverpassUrl(bboxLngLat) {
  if (!bboxLngLat || typeof bboxLngLat !== "object") throw new Error("bbox must be an object with south, west, north, east");
  const { south, west, north, east } = bboxLngLat;
  const query = `[out:json][timeout:25];way["building"](${formatDeg(south)},${formatDeg(west)},${formatDeg(north)},${formatDeg(east)});out geom tags;`;
  return `${OVERPASS_URL}?data=${encodeURIComponent(query)}`;
}

function parseLevels(tags) {
  const raw = tags?.["building:levels"];
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const value = Number.parseFloat(String(raw));
  return Number.isFinite(value) && value > 0 ? value : null;
}

function parseHeightM(tags) {
  const raw = tags?.height;
  if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
    const value = Number.parseFloat(String(raw));
    if (Number.isFinite(value) && value > 0 && value <= 200) return value;
  }
  const levels = parseLevels(tags);
  if (levels !== null) return levels * 3;
  return 3;
}

function geomPoint(raw) {
  if (Array.isArray(raw)) {
    const lon = Number(raw[0]);
    const lat = Number(raw[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
    return { lon, lat, id: null };
  }
  if (!raw || typeof raw !== "object") return null;
  const lon = Number(raw.lon ?? raw.lng);
  const lat = Number(raw.lat);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  const id = raw.id ?? raw.node ?? raw.ref ?? null;
  return { lon, lat, id };
}

function elementPoints(element) {
  const rawGeom = Array.isArray(element.geometry) ? element.geometry : Array.isArray(element.geom) ? element.geom : null;
  if (rawGeom) return rawGeom.map(geomPoint).filter(Boolean);
  if (Array.isArray(element.nodes) && element.nodes.length > 0 && typeof element.nodes[0] === "object") {
    return element.nodes.map(geomPoint).filter(Boolean);
  }
  return [];
}

function isClosedWay(element, points) {
  const nodes = element.nodes;
  if (Array.isArray(nodes) && nodes.length >= 2 && (typeof nodes[0] === "number" || typeof nodes[0] === "string")) {
    return String(nodes[0]) === String(nodes[nodes.length - 1]);
  }
  if (points.length < 2) return false;
  const first = points[0];
  const last = points[points.length - 1];
  if (first.id !== null && first.id !== undefined && last.id !== null && last.id !== undefined) {
    return String(first.id) === String(last.id);
  }
  return first.lon === last.lon && first.lat === last.lat;
}

export function osmosisToFeatures(osmJson) {
  const elements = Array.isArray(osmJson?.elements) ? osmJson.elements : [];
  const features = [];
  let skippedOpenWays = 0;
  for (const element of elements) {
    if (!element || element.type !== "way") continue;
    const points = elementPoints(element);
    if (!isClosedWay(element, points)) {
      skippedOpenWays++;
      continue;
    }
    const ring = points.map((point) => [round6(point.lon), round6(point.lat)]);
    if (ring.length < 2) continue;
    if (ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) {
      ring.push([...ring[0]]);
    }
    if (ring.length < 4) continue;
    const tags = element.tags ?? {};
    features.push({
      type: "Feature",
      properties: {
        heightM: parseHeightM(tags),
        levels: parseLevels(tags),
        sourceTag: tags.building === undefined || tags.building === null ? null : String(tags.building),
      },
      geometry: { type: "Polygon", coordinates: [ring] },
    });
  }
  return { features, skippedOpenWays };
}

function combineSignal(signal, timeoutSignal) {
  if (!signal) return timeoutSignal;
  if (!timeoutSignal) return signal;
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.any === "function") {
    return AbortSignal.any([signal, timeoutSignal]);
  }
  const controller = new AbortController();
  const onAbort = () => {
    controller.abort(signal.aborted ? signal.reason : timeoutSignal.reason);
  };
  if (signal.aborted || timeoutSignal.aborted) onAbort();
  else {
    signal.addEventListener("abort", onAbort, { once: true });
    timeoutSignal.addEventListener("abort", onAbort, { once: true });
  }
  return controller.signal;
}

export async function fetchLiveSurroundings({ bbox, fetchImpl, signal, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const doFetch = fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== "function") throw new Error("fetch is not available");
  const url = buildOverpassUrl(bbox);
  let timer = null;
  let effectiveSignal = signal ?? null;
  if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
    const controller = new AbortController();
    timer = setTimeout(() => {
      controller.abort(new Error(`Overpass fetch timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    effectiveSignal = combineSignal(signal, controller.signal);
  }
  try {
    const response = await doFetch(url, { signal: effectiveSignal });
    if (!response) throw new Error("Overpass fetch returned no response");
    const status = response.status;
    if (response.ok === false || (typeof status === "number" && status >= 400)) {
      throw new Error(`Overpass HTTP ${status ?? "error"}`);
    }
    const json = await response.json();
    if (json && typeof json.error === "string" && json.error) throw new Error(json.error);
    return osmosisToFeatures(json);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export function getSampleSurroundings() {
  return {
    features: SAMPLE_FEATURES,
    source: "sample",
    buildingCount: SAMPLE_FEATURES.length,
    skippedOpenWays: 0,
    errorReason: null,
  };
}

export async function getSurroundings(request = {}) {
  try {
    const { features, skippedOpenWays } = await fetchLiveSurroundings(request);
    return {
      features,
      source: "live",
      buildingCount: features.length,
      skippedOpenWays,
      errorReason: null,
    };
  } catch (error) {
    const sample = getSampleSurroundings();
    return {
      features: sample.features,
      source: "sample",
      buildingCount: sample.buildingCount,
      skippedOpenWays: 0,
      errorReason: error?.message ? String(error.message) : String(error),
    };
  }
}
