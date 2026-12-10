import { getSampleSurroundings, getSurroundings } from "./context.mjs";
import { evaluateDesignChecklist, generateDesigns } from "./designs.mjs";
import { inset } from "./envelope.mjs";
import { ringAreaM2, toLngLat, toLocal } from "./geo.mjs";
import {
  bindingCutLabelData,
  evaluateChecklist,
  farAlignmentSegments,
  frontSetbackForRoad,
  proxyDistances,
  uniformHeightCapM,
} from "./rules.mjs";

const PRIMARY_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const FALLBACK_STYLE_URL = "https://demotiles.maplibre.org/style.json";

const TIMING_SHAPES = [
  {
    name: "Shape 1",
    ring: [[0, 0], [40, 0], [40, 30], [24, 30], [24, 14], [14, 14], [14, 30], [0, 30]],
    edgeClasses: ["front", "side", "rear", "side", "side", "side", "rear", "side"],
    expectedM2: 462.0,
  },
  {
    name: "Shape 2",
    ring: [[0, 0], [36, 0], [52, 14], [36, 28], [0, 28]],
    edgeClasses: ["front", "side", "side", "rear", "side"],
    expectedM2: 738.5,
  },
  {
    name: "Shape 3",
    ring: [[0, 0], [16, 0], [16, 10], [34, 10], [34, 0], [50, 0], [50, 24], [34, 24], [34, 14], [16, 14], [16, 24], [0, 24]],
    edgeClasses: ["front", "side", "side", "side", "front", "side", "rear", "side", "side", "side", "rear", "side"],
    expectedM2: 302.0,
  },
];

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function runTimingTable() {
  const tbody = document.querySelector("#timing-table tbody");
  const rows = [];
  for (const shape of TIMING_SHAPES) {
    const spec = { frontM: 6, sideM: 3, rearM: 3 };
    const spans = [];
    let last = null;
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      last = inset(shape.ring, spec, shape.edgeClasses, { stepM: 0.5 });
      spans.push(performance.now() - start);
    }
    const medianMs = median(spans);
    const row = {
      shape: shape.name,
      jsAreaM2: last.areaM2,
      pythonExpectedM2: shape.expectedM2,
      deltaM2: last.areaM2 - shape.expectedM2,
      valid: last.valid,
      components: last.components,
      medianMs,
      label: "browser timing",
    };
    rows.push(row);
    const tr = document.createElement("tr");
    const cells = [
      shape.name,
      last.areaM2.toFixed(3),
      shape.expectedM2.toFixed(3),
      row.deltaM2.toFixed(3),
      String(last.valid),
      String(last.components),
      medianMs.toFixed(3),
    ];
    for (const text of cells) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  window.__timingRows = rows;
  return rows;
}

runTimingTable();

let ring = [];
let edgeClasses = [];
let closed = false;
let toolMode = "move";
let draggingVertex = -1;
let suppressNextClick = false;
let selectedDesign = "a";
let lastDesigns = null;
let lastDesignOrigin = null;
let view3dOn = false;

const el = (id) => document.getElementById(id);
const messageEl = el("message");

function setMessage(text) {
  messageEl.textContent = text;
}

function centroidLngLat(points) {
  let lng = 0;
  let lat = 0;
  for (const [x, y] of points) {
    lng += x;
    lat += y;
  }
  return [lng / points.length, lat / points.length];
}

function buildLaw(roadWidthM, probeHeightM, layers) {
  const frontBand = frontSetbackForRoad(roadWidthM);
  const proxies = proxyDistances(probeHeightM);
  const activeProxyValues = [];
  if (layers.openings) activeProxyValues.push(proxies.openingsM);
  if (layers.around) activeProxyValues.push(proxies.aroundM);
  const sideRearM = activeProxyValues.length ? Math.max(...activeProxyValues) : 0;
  return {
    roadWidthM,
    probeHeightM,
    layers,
    frontBand,
    proxies,
    spec: {
      frontM: layers.front ? frontBand.fromBoundaryM : 0,
      sideM: sideRearM,
      rearM: sideRearM,
    },
  };
}

function lawInputs() {
  const roadWidthM = Number.parseFloat(el("road-width").value);
  const probeHeightM = Number.parseFloat(el("probe-height").value);
  return buildLaw(
    Number.isFinite(roadWidthM) ? roadWidthM : 15,
    Number.isFinite(probeHeightM) ? probeHeightM : 24,
    {
      front: el("layer-front").checked,
      openings: el("layer-openings").checked,
      around: el("layer-around").checked,
      height: el("layer-height").checked,
    },
  );
}

function signedAreaLocal(pts) {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

function frontSegmentsAndFar(localRing, classes, law) {
  const signed = signedAreaLocal(localRing);
  const segments = [];
  const normals = [];
  for (let i = 0; i < localRing.length; i++) {
    if (classes[i] !== "front") continue;
    const a = localRing[i];
    const b = localRing[(i + 1) % localRing.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (!(length > 0)) continue;
    segments.push([[a[0], a[1]], [b[0], b[1]]]);
    normals.push(signed >= 0 ? [dy / length, -dx / length] : [-dy / length, dx / length]);
  }
  return {
    frontSegments: segments,
    farSegments: segments.length ? farAlignmentSegments(segments, law.roadWidthM, normals) : [],
  };
}

function updateLawReadouts(law) {
  el("road-width-readout").textContent = `${law.roadWidthM.toFixed(1)} m`;
  const centreText = law.frontBand.fromCentrelineM === null
    ? ""
    : ` At least ${law.frontBand.fromCentrelineM.toFixed(3)} m from the road centreline.`;
  el("road-band-readout").textContent =
    `Bangkok Building Control Ordinance clause 50. ${law.frontBand.bandLabel}.${centreText} ` +
    `From road boundary ${law.frontBand.fromBoundaryM.toFixed(3)} m behind the plot front boundary.`;
  el("probe-height-readout").textContent = `${law.probeHeightM.toFixed(0)} m`;
}

function renderRowsInto(panelId, rows) {
  const panel = el(panelId);
  panel.textContent = "";
  for (const row of rows) {
    const item = document.createElement("li");
    item.className = row.status === "fail" ? "checklist-fail" : "";
    item.dataset.rowId = row.id;
    const title = document.createElement("span");
    title.className = "checklist-title";
    title.textContent = `${row.status}: ${row.label}`;
    item.appendChild(title);
    const numbers = (row.detail.match(/-?\d+(?:\.\d+)?\s*(?:m2|percent|m)\b/g) || [])
      .map((value) => value.trim())
      .slice(0, 4);
    const clauseMatch = row.detail.match(
      /(?:MR56 clause \d+(?:\(\d+\))?|MR BMA clause \d+(?:\(\d+\))?|Bangkok Building Control Ordinance clause \d+(?:\(\d+\))?|Bangkok Ordinance clause \d+(?:\(\d+\))?|Clause \d+(?:\(\d+\))?)/,
    );
    if (numbers.length > 0 || clauseMatch) {
      if (numbers.length > 0) {
        item.appendChild(document.createTextNode(" "));
        const numbersEl = document.createElement("span");
        numbersEl.className = "checklist-numbers";
        numbersEl.textContent = numbers.join(" · ");
        item.appendChild(numbersEl);
      }
      if (clauseMatch) {
        item.appendChild(document.createTextNode(" "));
        const clauseEl = document.createElement("span");
        clauseEl.className = "checklist-clause";
        clauseEl.textContent = clauseMatch[0];
        item.appendChild(clauseEl);
      }
    } else {
      item.appendChild(document.createTextNode(" "));
      const fallbackEl = document.createElement("span");
      fallbackEl.className = "checklist-clause";
      fallbackEl.textContent = row.detail.slice(0, 80);
      item.appendChild(fallbackEl);
    }
    panel.appendChild(item);
  }
  return rows;
}

function renderChecklist(law, envelope) {
  const rows = evaluateChecklist({
    plotAreaM2: envelope.plotAreaM2 ?? (ring.length >= 3 ? ringAreaM2(ring) : 0),
    envelopeAreaM2: envelope.envelopeAreaM2 ?? 0,
    roadWidthM: law.roadWidthM,
    probeHeightM: law.probeHeightM,
    activeLayers: law.layers,
    farSegments: envelope.farSegments ?? [],
    envelopeSamplePoints: envelope.envelopeSamplePoints ?? [],
  });
  renderRowsInto("checklist-panel", rows);
  window.__checklistRows = rows;
  return rows;
}

function designEquationText(design, floorHeightM) {
  return (
    `Floor plate ${design.plateM2.toFixed(3)} m2 x ${design.floors} floors = ${design.totalFloorAreaM2.toFixed(3)} m2 total. ` +
    `Height ${design.heightM.toFixed(3)} m. Floor height assumption ${floorHeightM.toFixed(3)} m per floor.`
  );
}

function updateDesigns(law, envelope, hasClosedPlot, frontCount) {
  const floorHeightM = Number.parseFloat(el("floor-height").value);
  const validFloorHeightM = Number.isFinite(floorHeightM) && floorHeightM > 0 ? floorHeightM : 3;

  if (!hasClosedPlot || frontCount === 0) {
    lastDesigns = null;
    lastDesignOrigin = null;
    el("design-a-equation").textContent = "No envelope yet";
    el("design-b-equation").textContent = "No envelope yet";
    el("checklist-a").textContent = "";
    el("checklist-b").textContent = "";
    window.__designs = null;
    window.__designChecklists = { a: [], b: [] };
    return;
  }

  const plotAreaM2 = envelope.plotAreaM2 ?? 0;
  const heightCapM = uniformHeightCapM(envelope.envelopeSamplePoints ?? [], envelope.farSegments ?? []);
  const farMaxM2 = 4 * plotAreaM2;
  const designs = generateDesigns({
    plotAreaM2,
    envelopePolygonsLocal: envelope.result?.polygons ?? [],
    heightCapM,
    farMaxM2,
    floorHeightM: validFloorHeightM,
  });
  lastDesigns = designs;
  lastDesignOrigin = envelope.origin;

  el("design-a-equation").textContent = designEquationText(designs.designA, validFloorHeightM);
  el("design-b-equation").textContent = designEquationText(designs.designB, validFloorHeightM);

  const context = {
    plotAreaM2,
    farMaxM2,
    roadWidthM: law.roadWidthM,
    heightCapM,
    frontDistanceM: law.spec.frontM,
    sideDistanceM: law.spec.sideM,
    frontLayerOn: law.layers.front,
    sideLayerOn: law.layers.openings || law.layers.around,
  };
  const rowsA = evaluateDesignChecklist(designs.designA, context);
  const rowsB = evaluateDesignChecklist(designs.designB, context);
  renderRowsInto("checklist-a", rowsA);
  renderRowsInto("checklist-b", rowsB);
  window.__designs = designs;
  window.__designChecklists = { a: rowsA, b: rowsB };
}

function syncDesignButtons() {
  el("design-a-button").classList.toggle("active", selectedDesign === "a");
  el("design-b-button").classList.toggle("active", selectedDesign === "b");
  const legend = el("design-legend");
  if (legend) {
    legend.textContent = selectedDesign === "b"
      ? "Showing Tower — inset 3 m. Slab full envelope is hidden."
      : "Showing Slab — full envelope. Tower inset 3 m is hidden.";
  }
}

function perimeterM() {
  if (ring.length < 2) return 0;
  const origin = ring.length >= 3 ? centroidLngLat(ring) : ring[0];
  const local = toLocal(ring, origin);
  let total = 0;
  const segments = closed ? local.length : local.length - 1;
  for (let i = 0; i < segments; i++) {
    const a = local[i];
    const b = local[(i + 1) % local.length];
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return total;
}

function closedRingGeoJsonRing(localRing, origin) {
  const converted = toLngLat(localRing, origin);
  return [...converted, converted[0]];
}

function computeEnvelope(law) {
  const plotAreaM2 = ring.length >= 3 ? ringAreaM2(ring) : 0;
  if (!closed || ring.length < 3) {
    return { geojson: null, text: "No envelope yet", result: null, origin: null, plotAreaM2, envelopeAreaM2: 0, farSegments: [], envelopeSamplePoints: [] };
  }
  const origin = centroidLngLat(ring);
  const localRing = toLocal(ring, origin);
  const classes = edgeClasses.length === ring.length ? [...edgeClasses] : Array(ring.length).fill("side");
  const { farSegments } = frontSegmentsAndFar(localRing, classes, law);
  const heightMask = law.layers.height && farSegments.length > 0
    ? { segmentsLocal: farSegments, minDistanceM: law.probeHeightM / 2 }
    : null;
  let result;
  let sampleResult;
  try {
    result = inset(localRing, law.spec, classes, heightMask ? { heightMask } : {});
    // Checklist samples come from the footprint allowed by front, side, and rear distances
    // before the clause 49 mask. A cap over the already masked footprint would pass by construction.
    sampleResult = heightMask ? inset(localRing, law.spec, classes) : result;
  } catch (error) {
    setMessage(`Envelope preview failed. ${error.message}`);
    return { geojson: null, text: "envelope empty", result: null, origin, plotAreaM2, envelopeAreaM2: 0, farSegments, envelopeSamplePoints: [] };
  }
  const envelopeSamplePoints = sampleResult.polygons.flatMap((poly) => poly.exterior);
  if (result.empty || result.polygons.length === 0) {
    return { geojson: null, text: "envelope empty", result, origin, plotAreaM2, envelopeAreaM2: result.areaM2, farSegments, envelopeSamplePoints };
  }
  const features = result.polygons.map((poly) => ({
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [
        closedRingGeoJsonRing(poly.exterior, origin),
        ...poly.holes.map((hole) => closedRingGeoJsonRing(hole, origin)),
      ],
    },
  }));
  return {
    geojson: { type: "FeatureCollection", features },
    text: `${result.areaM2.toFixed(1)} m2 (step ${result.stepM} m)`,
    result,
    origin,
    plotAreaM2,
    envelopeAreaM2: result.areaM2,
    farSegments,
    envelopeSamplePoints,
  };
}

function bindingAreas(law) {
  const withoutFront = buildLaw(law.roadWidthM, law.probeHeightM, { ...law.layers, front: false });
  const withoutSide = buildLaw(law.roadWidthM, law.probeHeightM, { ...law.layers, openings: false, around: false });
  const withoutHeight = buildLaw(law.roadWidthM, law.probeHeightM, { ...law.layers, height: false });
  return {
    areaWithoutFrontM2: computeEnvelope(withoutFront).envelopeAreaM2,
    areaWithoutSideM2: computeEnvelope(withoutSide).envelopeAreaM2,
    areaWithoutHeightM2: computeEnvelope(withoutHeight).envelopeAreaM2,
  };
}

function emptyFeatureCollection() {
  return { type: "FeatureCollection", features: [] };
}

function featureCollectionFromLines(lines) {
  return {
    type: "FeatureCollection",
    features: lines.map((coords) => ({
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: coords },
    })),
  };
}

function designFootprintFeature(design, color, origin) {
  if (!design || design.empty || !design.footprintPolygon) return null;
  const { exterior, holes } = design.footprintPolygon;
  if (!Array.isArray(exterior) || exterior.length < 3) return null;
  return {
    type: "Feature",
    properties: { heightM: design.heightM, color, designId: design.id },
    geometry: {
      type: "Polygon",
      coordinates: [
        closedRingGeoJsonRing(exterior, origin),
        ...(holes ?? []).map((hole) => closedRingGeoJsonRing(hole, origin)),
      ],
    },
  };
}

function designColor(design) {
  return design?.id === "b" ? "#e8590c" : "#2f6fb2";
}

function buildDesignLayerData() {
  const empty = { selected: emptyFeatureCollection(), unselected: emptyFeatureCollection() };
  if (!lastDesigns || !lastDesignOrigin) return empty;
  const selected = selectedDesign === "b" ? lastDesigns.designB : lastDesigns.designA;
  const unselected = selectedDesign === "b" ? lastDesigns.designA : lastDesigns.designB;
  const selectedFeature = designFootprintFeature(selected, designColor(selected), lastDesignOrigin);
  const unselectedFeature = designFootprintFeature(unselected, designColor(unselected), lastDesignOrigin);
  return {
    selected: selectedFeature
      ? { type: "FeatureCollection", features: [selectedFeature] }
      : emptyFeatureCollection(),
    unselected: unselectedFeature
      ? { type: "FeatureCollection", features: [unselectedFeature] }
      : emptyFeatureCollection(),
  };
}

function buildLayerData(envelope) {
  let plotLine = emptyFeatureCollection();
  if (ring.length >= 2) {
    const coords = closed && ring.length >= 3 ? [...ring, ring[0]] : ring;
    plotLine = {
      type: "FeatureCollection",
      features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } }],
    };
  }
  const vertices = {
    type: "FeatureCollection",
    features: ring.map((point) => ({
      type: "Feature",
      properties: {},
      geometry: { type: "Point", coordinates: point },
    })),
  };
  const frontLines = [];
  const rearLines = [];
  const edgeCount = edgeClasses.length;
  for (let i = 0; i < edgeCount; i++) {
    const a = ring[i];
    const b = closed ? ring[(i + 1) % ring.length] : ring[i + 1];
    if (!a || !b) continue;
    if (edgeClasses[i] === "front") frontLines.push([a, b]);
    if (edgeClasses[i] === "rear") rearLines.push([a, b]);
  }
  const designData = buildDesignLayerData();
  return {
    plotLine,
    vertices,
    frontEdges: featureCollectionFromLines(frontLines),
    rearEdges: featureCollectionFromLines(rearLines),
    envelope: envelope.geojson ?? emptyFeatureCollection(),
    designSelected: designData.selected,
    designUnselected: designData.unselected,
  };
}

let map = null;
let styleAttempt = "openfreemap-liberty";
let styleLoadedName = null;
let fallbackTried = false;

function ensureLayers() {
  if (!map || !window.maplibregl) return;
  try {
    if (!map.getSource("surroundings")) {
      map.addSource("surroundings", { type: "geojson", data: { type: "FeatureCollection", features: currentSurroundingsFeatures } });
      map.addLayer({
        id: "surroundings-extrusion",
        type: "fill-extrusion",
        source: "surroundings",
        paint: {
          "fill-extrusion-color": "#64748b",
          "fill-extrusion-height": ["get", "heightM"],
          "fill-extrusion-opacity": 0.75,
        },
      });
    }
    if (!map.getSource("plot-line")) {
      map.addSource("plot-line", { type: "geojson", data: emptyFeatureCollection() });
      map.addLayer({ id: "plot-line-layer", type: "line", source: "plot-line", paint: { "line-color": "#1c1c1c", "line-width": 2 } });
    }
    if (!map.getSource("envelope")) {
      map.addSource("envelope", { type: "geojson", data: emptyFeatureCollection() });
      map.addLayer({ id: "envelope-fill", type: "fill", source: "envelope", paint: { "fill-color": "#2e9e4f", "fill-opacity": 0.35 } });
      map.addLayer({ id: "envelope-line", type: "line", source: "envelope", paint: { "line-color": "#14532d", "line-width": 2 } });
    }
    if (!map.getSource("design-selected")) {
      map.addSource("design-selected", { type: "geojson", data: emptyFeatureCollection() });
      map.addLayer({
        id: "design-selected-extrusion",
        type: "fill-extrusion",
        source: "design-selected",
        paint: {
          "fill-extrusion-color": ["get", "color"],
          "fill-extrusion-height": ["get", "heightM"],
          "fill-extrusion-opacity": 0.85,
        },
      });
    }
    if (!map.getSource("design-unselected")) {
      map.addSource("design-unselected", { type: "geojson", data: emptyFeatureCollection() });
      map.addLayer({
        id: "design-unselected-line",
        type: "line",
        source: "design-unselected",
        layout: { visibility: "none" },
        paint: { "line-color": ["get", "color"], "line-width": 2, "line-dasharray": [2, 1.5] },
      });
    }
    if (!map.getSource("front-edges")) {
      map.addSource("front-edges", { type: "geojson", data: emptyFeatureCollection() });
      map.addLayer({ id: "front-edges-layer", type: "line", source: "front-edges", paint: { "line-color": "#d97706", "line-width": 6 } });
    }
    if (!map.getSource("rear-edges")) {
      map.addSource("rear-edges", { type: "geojson", data: emptyFeatureCollection() });
      map.addLayer({ id: "rear-edges-layer", type: "line", source: "rear-edges", paint: { "line-color": "#7c3aed", "line-width": 6 } });
    }
    if (!map.getSource("vertices")) {
      map.addSource("vertices", { type: "geojson", data: emptyFeatureCollection() });
      map.addLayer({
        id: "vertices-layer",
        type: "circle",
        source: "vertices",
        paint: { "circle-radius": 6, "circle-color": "#ffffff", "circle-stroke-color": "#1c1c1c", "circle-stroke-width": 2 },
      });
    }
  } catch (error) {
    setMessage(`Map layers are waiting for the style. ${error.message}`);
    return;
  }
  updateSources();
}

function setSourceData(id, data) {
  const source = map?.getSource(id);
  if (source) source.setData(data);
}

let lastEnvelopeForLayers = { geojson: null };

const surroundingsCache = new Map();
let surroundingsInFlight = null;
let surroundingsRequestSeq = 0;
let currentSurroundingsFeatures = [];
let currentSurroundingsResult = null;

function surroundingsLabelFor(result) {
  const count = Array.isArray(result.features) ? result.features.length : (result.buildingCount ?? 0);
  if (result.source === "live") {
    return count > 0
      ? `Surroundings: Live OpenStreetMap (${count} buildings)`
      : "Surroundings: Live OpenStreetMap (0 buildings in this area)";
  }
  if (result.errorReason) {
    return `Surroundings: Sample fallback (${count} buildings, live fetch failed: ${result.errorReason})`;
  }
  return `Surroundings: Sample fallback (${count} buildings, bundled demo area near Rama 9)`;
}

function publishContextState() {
  if (!currentSurroundingsResult) return;
  window.__contextState = {
    source: currentSurroundingsResult.source,
    buildingCount: currentSurroundingsResult.buildingCount,
    errorReason: currentSurroundingsResult.errorReason,
    cacheSize: surroundingsCache.size,
    skippedOpenWays: currentSurroundingsResult.skippedOpenWays ?? 0,
  };
}

function applySurroundingsResult(result) {
  currentSurroundingsResult = result;
  currentSurroundingsFeatures = result.features ?? [];
  const labelEl = el("surroundings-label");
  if (labelEl) labelEl.textContent = surroundingsLabelFor(result);
  publishContextState();
  setSourceData("surroundings", { type: "FeatureCollection", features: currentSurroundingsFeatures });
}

function plotBboxPadded150M() {
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of ring) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  const midLatRad = ((minLat + maxLat) / 2) * (Math.PI / 180);
  const metresPerDegree = 6371000 * (Math.PI / 180);
  const latPad = 150 / metresPerDegree;
  const lngPad = 150 / (metresPerDegree * Math.cos(midLatRad));
  return { south: minLat - latPad, west: minLng - lngPad, north: maxLat + latPad, east: maxLng + lngPad };
}

function bboxCacheKey(bbox) {
  return [bbox.south, bbox.west, bbox.north, bbox.east].map((value) => value.toFixed(3)).join(",");
}

async function requestSurroundingsForPlot() {
  if (!closed || ring.length < 3) return;
  const bbox = plotBboxPadded150M();
  const key = bboxCacheKey(bbox);
  if (surroundingsCache.has(key)) {
    applySurroundingsResult(surroundingsCache.get(key));
    return;
  }
  if (surroundingsInFlight && surroundingsInFlight.key === key) return;
  if (surroundingsInFlight) surroundingsInFlight.controller.abort();
  const controller = new AbortController();
  const requestId = ++surroundingsRequestSeq;
  surroundingsInFlight = { key, controller, id: requestId };
  const labelEl = el("surroundings-label");
  if (labelEl) labelEl.textContent = "Surroundings: Fetching live OpenStreetMap buildings...";
  publishContextState();
  try {
    const result = await getSurroundings({ bbox, signal: controller.signal, timeoutMs: 55000 });
    if (requestId !== surroundingsRequestSeq) return;
    if (result.source === "live") surroundingsCache.set(key, result);
    applySurroundingsResult(result);
  } catch (error) {
    if (requestId !== surroundingsRequestSeq) return;
    const reason = error?.message ? String(error.message) : String(error);
    const sample = getSampleSurroundings();
    applySurroundingsResult({ ...sample, errorReason: reason });
  } finally {
    if (surroundingsInFlight && surroundingsInFlight.id === requestId) surroundingsInFlight = null;
  }
}

function updateSources() {
  if (!map) return;
  const data = buildLayerData(lastEnvelopeForLayers);
  setSourceData("surroundings", { type: "FeatureCollection", features: currentSurroundingsFeatures });
  setSourceData("plot-line", data.plotLine);
  setSourceData("vertices", data.vertices);
  setSourceData("front-edges", data.frontEdges);
  setSourceData("rear-edges", data.rearEdges);
  setSourceData("envelope", data.envelope);
  setSourceData("design-selected", data.designSelected);
  setSourceData("design-unselected", data.designUnselected);
  if (map.getLayer && map.getLayer("design-unselected-line")) {
    map.setLayoutProperty("design-unselected-line", "visibility", "none");
  }
}

function refresh() {
  const law = lawInputs();
  updateLawReadouts(law);
  const frontCount = edgeClasses.filter((cls) => cls === "front").length;
  const rearCount = edgeClasses.filter((cls) => cls === "rear").length;
  el("vertex-count").textContent = String(ring.length);
  el("front-count").textContent = String(frontCount);
  el("rear-count").textContent = String(rearCount);
  el("plot-area").textContent = ring.length >= 3 ? `${ringAreaM2(ring).toFixed(1)} m2` : "0 m2";
  el("perimeter").textContent = `${perimeterM().toFixed(1)} m`;
  const envelope = computeEnvelope(law);
  lastEnvelopeForLayers = envelope;
  el("envelope-area").textContent = envelope.text;
  const hasClosedPlot = closed && ring.length >= 3;
  if (!hasClosedPlot) {
    el("state-message").textContent = `Draw a plot first, then mark its road-facing frontage. Road width ${law.roadWidthM.toFixed(1)} m is noted and will apply after the plot is closed.`;
  } else if (frontCount === 0) {
    el("state-message").textContent = "Mark the road-facing frontage edge next. Front and height rules need a marked frontage.";
  } else {
    el("state-message").textContent = `Frontage marked: ${frontCount} edge(s).`;
  }
  if (draggingVertex < 0) {
    const assessed = hasClosedPlot && frontCount > 0;
    const areas = assessed
      ? bindingAreas(law)
      : { areaWithoutFrontM2: 0, areaWithoutSideM2: 0, areaWithoutHeightM2: 0 };
    const binding = bindingCutLabelData({
      areaWithAllM2: envelope.envelopeAreaM2,
      areaWithoutFrontM2: areas.areaWithoutFrontM2,
      areaWithoutSideM2: areas.areaWithoutSideM2,
      areaWithoutHeightM2: areas.areaWithoutHeightM2,
      frontCutM: law.layers.front ? law.frontBand.fromBoundaryM : 0,
      heightCutM: law.layers.height && frontCount > 0 ? Math.max(0, law.probeHeightM / 2 - law.roadWidthM) : 0,
      sideCutM: law.spec.sideM,
      hasClosedPlot,
      frontEdgeCount: frontCount,
    });
    el("binding-cut").textContent = binding.text;
  }
  renderChecklist(law, envelope);
  updateDesigns(law, envelope, hasClosedPlot, frontCount);
  updateSources();
}

function showStyleError(text) {
  const banner = el("style-error");
  banner.style.display = "block";
  banner.textContent = `Map style failed to load. ${text} Timing table and controls remain usable.`;
}

function markStyleLoaded() {
  styleLoadedName = styleAttempt;
  window.__styleLoaded = styleAttempt;
  window.__styleName = styleAttempt;
  ensureLayers();
}

function tryFallbackStyle(reason) {
  if (fallbackTried || !map) return;
  fallbackTried = true;
  styleAttempt = "maplibre-demo";
  styleLoadedName = null;
  window.__styleLoaded = null;
  window.__styleName = null;
  setMessage(`Primary map style failed. Loading the MapLibre demo style. ${reason ?? ""}`.trim());
  try {
    map.setStyle(FALLBACK_STYLE_URL);
  } catch (error) {
    showStyleError(error.message);
  }
}

function screenPoint(lngLat) {
  const point = map.project(lngLat);
  return { x: point.x, y: point.y };
}

function screenSegmentDistance(clickPoint, a, b) {
  const pa = screenPoint(a);
  const pb = screenPoint(b);
  const dx = pb.x - pa.x;
  const dy = pb.y - pa.y;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 1e-9) return Math.hypot(clickPoint.x - pa.x, clickPoint.y - pa.y);
  const t = Math.max(0, Math.min(1, ((clickPoint.x - pa.x) * dx + (clickPoint.y - pa.y) * dy) / len2));
  return Math.hypot(clickPoint.x - (pa.x + t * dx), clickPoint.y - (pa.y + t * dy));
}

function nearestVertexIndex(clickPoint) {
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const point = screenPoint(ring[i]);
    const distance = Math.hypot(clickPoint.x - point.x, clickPoint.y - point.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return { index: best, distance: bestDistance };
}

function tryClose() {
  if (closed) return true;
  if (ring.length < 3) {
    setMessage("Need at least 3 vertices to close the plot.");
    return false;
  }
  closed = true;
  edgeClasses.push("side");
  setMessage("Plot closed. Mark frontage or rear edges, or drag a vertex.");
  if (toolMode === "draw") setTool("move");
  else if (map) map.dragPan.enable();
  refresh();
  void requestSurroundingsForPlot();
  return true;
}

function undoLast() {
  const wasClosed = closed;
  if (ring.length === 0) {
    setMessage("");
    refresh();
    return;
  }
  if (closed) {
    const oldClasses = [...edgeClasses];
    ring.pop();
    if (ring.length === 0) {
      edgeClasses = [];
      closed = false;
    } else {
      const keptClasses = oldClasses.slice(0, Math.max(0, oldClasses.length - 2));
      keptClasses.push(oldClasses[oldClasses.length - 1] ?? "side");
      edgeClasses = keptClasses;
      while (edgeClasses.length < ring.length) edgeClasses.push("side");
      edgeClasses = edgeClasses.slice(0, ring.length);
    }
  } else {
    ring.pop();
    if (edgeClasses.length > 0) edgeClasses.pop();
  }
  setMessage("");
  if (map) {
    if (toolMode === "draw" && !closed) map.dragPan.disable();
    else map.dragPan.enable();
  }
  refresh();
  if (wasClosed) void requestSurroundingsForPlot();
}

function setTool(nextTool) {
  toolMode = nextTool;
  const toolButtons = {
    move: el("tool-move"),
    draw: el("tool-draw"),
    frontage: el("tool-frontage"),
    rear: el("tool-rear"),
  };
  for (const [name, button] of Object.entries(toolButtons)) {
    if (!button) continue;
    const active = toolMode === name;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  }
  el("btn-draw")?.classList.toggle("active", toolMode === "draw");
  el("btn-mark-front")?.classList.toggle("active", toolMode === "frontage");
  el("btn-mark-rear")?.classList.toggle("active", toolMode === "rear");
  if (map) {
    if (toolMode === "draw" && !closed) map.dragPan.disable();
    else if (draggingVertex < 0) map.dragPan.enable();
    try {
      const canvas = typeof map.getCanvas === "function" ? map.getCanvas() : null;
      if (canvas) {
        canvas.style.cursor = toolMode === "move"
          ? "grab"
          : toolMode === "draw"
            ? "crosshair"
            : "pointer";
      }
    } catch {
      // Cursor is cosmetic. Pan state above is the real tool state.
    }
  }
}

function handleMapClick(event) {
  if (suppressNextClick) {
    suppressNextClick = false;
    return;
  }
  if (draggingVertex >= 0) return;
  if (toolMode === "frontage" || toolMode === "rear") {
    if (!closed || ring.length < 2) return;
    const markedClass = toolMode === "frontage" ? "front" : "rear";
    let bestIndex = -1;
    let bestDistance = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const distance = screenSegmentDistance(event.point, a, b);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = i;
      }
    }
    if (bestIndex >= 0 && bestDistance <= 12) {
      edgeClasses[bestIndex] = edgeClasses[bestIndex] === markedClass ? "side" : markedClass;
      setMessage("");
      refresh();
    }
    return;
  }
  if (toolMode !== "draw") return;
  if (closed) return;
  if (ring.length >= 3) {
    const first = screenPoint(ring[0]);
    const distance = Math.hypot(event.point.x - first.x, event.point.y - first.y);
    if (distance <= 12) {
      tryClose();
      return;
    }
  }
  ring.push([event.lngLat.lng, event.lngLat.lat]);
  if (ring.length > 1) edgeClasses.push("side");
  setMessage("");
  refresh();
}

el("panel-toggle").addEventListener("click", () => {
  const panel = el("panel");
  const closed = panel.classList.toggle("panel-closed");
  el("panel-toggle").setAttribute("aria-expanded", String(!closed));
});
el("btn-draw").addEventListener("click", () => setTool("draw"));
el("btn-mark-front").addEventListener("click", () => setTool("frontage"));
el("btn-mark-rear").addEventListener("click", () => setTool("rear"));
el("btn-close").addEventListener("click", () => tryClose());
el("btn-undo").addEventListener("click", () => undoLast());
el("tool-move")?.addEventListener("click", () => setTool("move"));
el("tool-draw")?.addEventListener("click", () => setTool("draw"));
el("tool-frontage")?.addEventListener("click", () => setTool("frontage"));
el("tool-rear")?.addEventListener("click", () => setTool("rear"));
el("toolbar-close")?.addEventListener("click", () => tryClose());
el("toolbar-undo")?.addEventListener("click", () => undoLast());
el("design-a-button").addEventListener("click", () => {
  selectedDesign = "a";
  syncDesignButtons();
  refresh();
});
el("design-b-button").addEventListener("click", () => {
  selectedDesign = "b";
  syncDesignButtons();
  refresh();
});
function toggle3d() {
  view3dOn = !view3dOn;
  el("view-3d-button")?.classList.toggle("active", view3dOn);
  const toolbar3d = el("toolbar-3d");
  if (toolbar3d) {
    toolbar3d.classList.toggle("active", view3dOn);
    toolbar3d.setAttribute("aria-pressed", String(view3dOn));
  }
  if (map) map.setPitch(view3dOn ? 60 : 0);
}
el("view-3d-button").addEventListener("click", toggle3d);
el("toolbar-3d")?.addEventListener("click", toggle3d);
for (const id of [
  "road-width",
  "probe-height",
  "layer-front",
  "layer-openings",
  "layer-around",
  "layer-height",
  "floor-height",
]) {
  el(id).addEventListener("input", () => refresh());
  el(id).addEventListener("change", () => refresh());
}
setTool("move");

window.__styleLoaded = null;
window.__styleName = null;

if (!window.maplibregl) {
  showStyleError("MapLibre GL JS did not load from the CDN.");
} else {
  map = new window.maplibregl.Map({
    container: "map",
    style: PRIMARY_STYLE_URL,
    center: [100.565, 13.756],
    zoom: 17,
    attributionControl: { compact: false },
  });
  window.__shellMap = map;
  setTool(toolMode);
  map.doubleClickZoom.disable();

  const primaryTimer = window.setTimeout(() => {
    if (!styleLoadedName && !fallbackTried) tryFallbackStyle("Primary style timed out.");
  }, 8000);
  const fallbackTimer = window.setTimeout(() => {
    if (!styleLoadedName && fallbackTried) showStyleError("Both the OpenFreeMap Liberty style and the MapLibre demo style failed to load within 8 seconds each.");
  }, 16000);

  map.on("style.load", () => {
    if (!styleLoadedName) markStyleLoaded();
  });
  map.on("load", () => {
    if (!styleLoadedName) markStyleLoaded();
    else ensureLayers();
  });
  map.on("error", (event) => {
    if (styleLoadedName) return;
    const text = event?.error?.message ?? "unknown map style error";
    if (!fallbackTried) {
      window.clearTimeout(primaryTimer);
      tryFallbackStyle(text);
    }
  });

  map.on("click", handleMapClick);
  map.on("dblclick", () => {
    if (toolMode !== "draw" || closed) return;
    tryClose();
  });
  map.on("mousedown", (event) => {
    if (!closed || (toolMode !== "draw" && toolMode !== "move") || ring.length === 0) return;
    const nearest = nearestVertexIndex(event.point);
    if (nearest.index >= 0 && nearest.distance <= 10) {
      draggingVertex = nearest.index;
      map.dragPan.disable();
    }
  });
  map.on("mousemove", (event) => {
    if (draggingVertex < 0) return;
    ring[draggingVertex] = [event.lngLat.lng, event.lngLat.lat];
    refresh();
  });
  window.addEventListener("mouseup", () => {
    if (draggingVertex < 0) return;
    draggingVertex = -1;
    suppressNextClick = true;
    if (toolMode === "draw" && !closed) map.dragPan.disable();
    else map.dragPan.enable();
    refresh();
    void requestSurroundingsForPlot();
  });

  window.__shellTimer = fallbackTimer;
}

window.__shellReady = true;
window.__shellState = () => ({
  ring: ring.map((point) => [...point]),
  edgeClasses: [...edgeClasses],
  closed,
  mode: toolMode,
  toolMode,
  styleLoaded: window.__styleLoaded,
});

applySurroundingsResult(getSampleSurroundings());
syncDesignButtons();
refresh();
