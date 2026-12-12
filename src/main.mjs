import { getSampleSurroundings, getSurroundings } from "./context.mjs";
import { designLegendText, evaluateDesignChecklist, generateDesigns } from "./designs.mjs";
import { envelopeKernel } from "./envelopeDispatch.mjs";
import { ringSelfIntersects } from "./envelope.mjs";
import { ringAreaM2, toLngLat, toLocal } from "./geo.mjs";
import { nearestEdgeIndex, nearestVertexIndex, snapRadiusPx } from "./hit.mjs";
import { createScheduler } from "./scheduler.mjs";
import {
  bindingCutLabelData,
  evaluateChecklist,
  farAlignmentSegments,
  frontSetbackForRoad,
  getStagedState,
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
    expectedM2: 461.901,
  },
  {
    name: "Shape 2",
    ring: [[0, 0], [36, 0], [52, 14], [36, 28], [0, 28]],
    edgeClasses: ["front", "side", "side", "rear", "side"],
    expectedM2: 738.984,
  },
  {
    name: "Shape 3",
    ring: [[0, 0], [16, 0], [16, 10], [34, 10], [34, 0], [50, 0], [50, 24], [34, 24], [34, 14], [16, 14], [16, 24], [0, 24]],
    edgeClasses: ["front", "side", "side", "side", "front", "side", "rear", "side", "side", "side", "rear", "side"],
    expectedM2: 301.957,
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
      last = envelopeKernel.inset(shape.ring, spec, shape.edgeClasses, {});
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
      kernel: last.kernel ?? envelopeKernel.kernelName(),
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

await envelopeKernel.init();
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
let draw = null;
let drawFeatureId = null;
let suppressDrawDeleteSync = false;
let intentionalDrawResume = false;
let activeDrawState = null;
let activeDrawCtx = null;
let snapArmed = false;
let snapInRange = false;
let snapRadiusPxCurrent = 12;
let lastSnapPointer = null;
let pendingSnapClose = false;

const scheduler = createScheduler({ settledDelayMs: 150 });
window.__refreshStats = { previewRuns: 0, settledRuns: 0 };

function schedulePreviewRefresh() {
  scheduler.schedulePreview(() => doRefresh({ preview: true }));
}

function scheduleSettledRefresh() {
  scheduler.scheduleSettled(() => doRefresh({ preview: false }));
}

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
  const frontGapEl = el("front-gap-value");
  if (frontGapEl) frontGapEl.textContent = `${law.frontBand.fromBoundaryM.toFixed(3)} m`;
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

const SELF_CROSSING_MESSAGE = "Plot outline crosses itself. Draw a simple outline that does not cross.";

function ringCrossesItself(pts) {
  return Array.isArray(pts) && pts.length >= 4 && ringSelfIntersects(pts);
}

function updateDesigns(law, envelope, hasClosedPlot, frontCount, options = {}) {
  const floorHeightM = Number.parseFloat(el("floor-height").value);
  const validFloorHeightM = Number.isFinite(floorHeightM) && floorHeightM > 0 ? floorHeightM : 3;

  if (!hasClosedPlot || frontCount === 0) {
    lastDesigns = null;
    lastDesignOrigin = null;
    el("design-a-equation").textContent = "No envelope yet";
    el("design-b-equation").textContent = "No envelope yet";
    el("checklist-a").textContent = "";
    el("checklist-b").textContent = "";
    const noFitsEarly = el("no-design-fits");
    if (noFitsEarly) noFitsEarly.hidden = false;
    window.__designs = null;
    window.__designChecklists = { a: [], b: [] };
    syncDesignButtons();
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
  }, { preview: Boolean(options?.preview) });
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
  const noDesignFits = el("no-design-fits");
  if (noDesignFits) {
    noDesignFits.hidden = !(
      (designs.designA.empty && designs.designB.empty)
      || (designs.designA.floors === 0 && designs.designB.floors === 0)
    );
  }
  syncDesignButtons();
}

function syncDesignButtons() {
  el("design-a-button").classList.toggle("active", selectedDesign === "a");
  el("design-b-button").classList.toggle("active", selectedDesign === "b");
  const legend = el("design-legend");
  if (legend) {
    legend.textContent = designLegendText(selectedDesign, lastDesigns);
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

function envelopeReadoutText(result, preview) {
  if (!result || result.empty || !result.polygons?.length) return "envelope empty";
  const areaText = `${result.areaM2.toFixed(1)} m2`;
  if (result.kernel === "clipper-wasm") {
    return preview ? `${areaText} (preview)` : `${areaText} (clipper wasm)`;
  }
  return preview
    ? `${areaText} (step 1.0 m preview, fallback JS kernel)`
    : `${areaText} (fallback JS kernel)`;
}

function computeEnvelope(law, options = {}) {
  const preview = Boolean(options.preview);
  const plotAreaM2 = ring.length >= 3 ? ringAreaM2(ring) : 0;
  if (!closed || ring.length < 3) {
    return { geojson: null, text: "No envelope yet", result: null, origin: null, plotAreaM2, envelopeAreaM2: 0, farSegments: [], envelopeSamplePoints: [] };
  }
  const origin = centroidLngLat(ring);
  const localRing = toLocal(ring, origin);
  if (ringCrossesItself(localRing)) {
    setMessage(SELF_CROSSING_MESSAGE);
    return { geojson: null, text: "No envelope yet", result: null, origin, plotAreaM2, envelopeAreaM2: 0, farSegments: [], envelopeSamplePoints: [] };
  }
  const classes = edgeClasses.length === ring.length ? [...edgeClasses] : Array(ring.length).fill("side");
  const { farSegments } = frontSegmentsAndFar(localRing, classes, law);
  const heightMask = law.layers.height && farSegments.length > 0
    ? { segmentsLocal: farSegments, minDistanceM: law.probeHeightM / 2 }
    : null;
  let result;
  let sampleResult;
  try {
    const baseOptions = preview ? { stepM: 1.0 } : {};
    result = envelopeKernel.inset(localRing, law.spec, classes, heightMask ? { ...baseOptions, heightMask } : baseOptions);
    // Checklist samples come from the footprint allowed by front, side, and rear distances
    // before the clause 49 mask. A cap over the already masked footprint would pass by construction.
    sampleResult = heightMask ? envelopeKernel.inset(localRing, law.spec, classes, baseOptions) : result;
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
    text: envelopeReadoutText(result, preview),
    result,
    origin,
    plotAreaM2,
    envelopeAreaM2: result.areaM2,
    farSegments,
    envelopeSamplePoints,
  };
}

function bindingAreas(law, options = {}) {
  const withoutFront = buildLaw(law.roadWidthM, law.probeHeightM, { ...law.layers, front: false });
  const withoutSide = buildLaw(law.roadWidthM, law.probeHeightM, { ...law.layers, openings: false, around: false });
  const withoutHeight = buildLaw(law.roadWidthM, law.probeHeightM, { ...law.layers, height: false });
  return {
    areaWithoutFrontM2: computeEnvelope(withoutFront, options).envelopeAreaM2,
    areaWithoutSideM2: computeEnvelope(withoutSide, options).envelopeAreaM2,
    areaWithoutHeightM2: computeEnvelope(withoutHeight, options).envelopeAreaM2,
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
  const drawIsRendering = toolMode === "draw" && !closed;
  let plotLine = emptyFeatureCollection();
  if (!drawIsRendering && ring.length >= 2) {
    const coords = closed && ring.length >= 3 ? [...ring, ring[0]] : ring;
    plotLine = {
      type: "FeatureCollection",
      features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } }],
    };
  }
  const vertices = {
    type: "FeatureCollection",
    features: drawIsRendering ? [] : ring.map((point) => ({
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
    if (!map.getSource("snap-highlight")) {
      map.addSource("snap-highlight", { type: "geojson", data: emptyFeatureCollection() });
      map.addLayer({ id: "snap-highlight-layer", type: "circle", source: "snap-highlight", paint: { "circle-radius": 9, "circle-color": "#ffffff", "circle-stroke-color": "#d97706", "circle-stroke-width": 3 } });
    }
    if (!map.getSource("snap-preview")) {
      map.addSource("snap-preview", { type: "geojson", data: emptyFeatureCollection() });
      map.addLayer({ id: "snap-preview-line", type: "line", source: "snap-preview", paint: { "line-color": "#d97706", "line-width": 3, "line-dasharray": [2, 1] } });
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
  setSourceData("snap-highlight", snapHighlightData());
  setSourceData("snap-preview", snapPreviewData());
  setSourceData("front-edges", data.frontEdges);
  setSourceData("rear-edges", data.rearEdges);
  setSourceData("envelope", data.envelope);
  setSourceData("design-selected", data.designSelected);
  setSourceData("design-unselected", data.designUnselected);
  if (map.getLayer && map.getLayer("design-unselected-line")) {
    map.setLayoutProperty("design-unselected-line", "visibility", "none");
  }
}

function updateCheapReadouts(lawInput) {
  const law = lawInput ?? lawInputs();
  updateLawReadouts(law);
  const frontCount = edgeClasses.filter((cls) => cls === "front").length;
  const rearCount = edgeClasses.filter((cls) => cls === "rear").length;
  el("vertex-count").textContent = String(ring.length);
  el("front-count").textContent = String(frontCount);
  el("rear-count").textContent = String(rearCount);
  el("plot-area").textContent = ring.length >= 3 ? `${ringAreaM2(ring).toFixed(1)} m2` : "0 m2";
  el("perimeter").textContent = `${perimeterM().toFixed(1)} m`;
  updateStagedInputs();
  return law;
}

function updateStagedInputs() {
  const frontCount = edgeClasses.filter((cls) => cls === "front").length;
  const staged = getStagedState({ vertexCount: ring.length, closed, frontCount });
  const stepIds = { draw: "step-draw", close: "step-close", frontage: "step-frontage", law: "step-law" };
  for (const [key, id] of Object.entries(stepIds)) {
    const item = el(id);
    if (!item) continue;
    item.className = `step-${staged.steps[key]}`;
    item.dataset.state = staged.steps[key];
  }
  const setDisabled = (id, disabled) => { const node = el(id); if (node) node.disabled = disabled; };
  setDisabled("road-width", !staged.roadEnabled);
  setDisabled("probe-height", !staged.probeEnabled);
  setDisabled("layer-openings", !staged.sideGapsEnabled);
  setDisabled("layer-around", !staged.sideGapsEnabled);
  setDisabled("layer-height", !staged.heightEnabled);
  const setReason = (id, reason) => { const node = el(id); if (!node) return; node.textContent = reason; node.hidden = reason === ""; };
  setReason("road-step-reason", staged.roadReason);
  setReason("probe-step-reason", staged.probeReason);
  setReason("side-gaps-reason", staged.sideGapsReason);
  setReason("height-step-reason", staged.heightReason);
}

function doRefresh(options = {}) {
  const preview = Boolean(options.preview);
  if (preview) window.__refreshStats.previewRuns++;
  else window.__refreshStats.settledRuns++;
  const law = updateCheapReadouts();
  const frontCount = edgeClasses.filter((cls) => cls === "front").length;
  const envelope = computeEnvelope(law, { preview });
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
      ? bindingAreas(law, { preview })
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
  updateDesigns(law, envelope, hasClosedPlot, frontCount, { preview });
  updateSources();
}

function refresh() {
  doRefresh({ preview: false });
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

function drawFeatureRing(feature) {
  const raw = feature?.geometry?.coordinates?.[0];
  if (!Array.isArray(raw)) return [];
  let pts = raw
    .filter((p) => Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])))
    .map((p) => [Number(p[0]), Number(p[1])]);
  if (pts.length >= 2 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) {
    pts = pts.slice(0, -1);
  }
  return pts;
}

function syncRingFromDrawFeature(feature, completed) {
  let pts = drawFeatureRing(feature);
  if (!completed && pts.length > 0) pts = pts.slice(0, -1);
  const crosses = ringCrossesItself(pts);
  ring = pts;
  edgeClasses = pts.map(() => "side");
  closed = completed && pts.length >= 3 && !crosses;
  if (crosses) setMessage(SELF_CROSSING_MESSAGE);
  if (feature?.id) drawFeatureId = feature.id;
  syncCentreVisibility();
  return pts;
}

function updateRotateGate() {
  if (!map || !map.dragRotate) return;
  const enabled = toolMode === "move" || view3dOn;
  if (enabled) map.dragRotate.enable();
  else map.dragRotate.disable();
}

let doubleClickZoomSuppressUntil = 0;
let doubleClickZoomGuardTimer = null;

function ensureDoubleClickZoomGuard() {
  if (doubleClickZoomGuardTimer !== null) return;
  doubleClickZoomGuardTimer = window.setInterval(() => {
    if (Date.now() >= doubleClickZoomSuppressUntil) {
      window.clearInterval(doubleClickZoomGuardTimer);
      doubleClickZoomGuardTimer = null;
      if (toolMode === "move" && map?.doubleClickZoom) {
        try { map.doubleClickZoom.enable(); } catch { }
      }
    } else if (toolMode === "move" && map?.doubleClickZoom) {
      try { map.doubleClickZoom.disable(); } catch { }
    }
  }, 25);
}

function suppressDoubleClickZoomBriefly() {
  doubleClickZoomSuppressUntil = Date.now() + 500;
  if (map?.doubleClickZoom) {
    try { map.doubleClickZoom.disable(); } catch { }
  }
  ensureDoubleClickZoomGuard();
}

function syncDrawModeForTool() {
  if (!draw || typeof draw.getMode !== "function") return;
  try {
    if (toolMode === "draw" && !closed) {
      if (draw.getMode() !== "draw_polygon") {
        const resumeRing = ring.length > 0 ? ring.map((point) => [...point]) : null;
        const savedClasses = [...edgeClasses];
        let storedFeature = undefined;
        if (drawFeatureId) {
          try { storedFeature = typeof draw.get === "function" ? draw.get(drawFeatureId) : undefined; } catch { storedFeature = undefined; }
        }
        const canResume = Boolean(resumeRing) && Boolean(storedFeature || intentionalDrawResume);
        suppressDrawDeleteSync = true;
        draw.deleteAll();
        suppressDrawDeleteSync = false;
        drawFeatureId = null;
        intentionalDrawResume = false;
        if (resumeRing && canResume) {
          draw.changeMode("draw_polygon", { resumeRing });
          ring = resumeRing.map((point) => [...point]);
          edgeClasses = savedClasses.length === ring.length ? savedClasses : ring.map(() => "side");
          drawFeatureId = activeDrawState?.polygon?.id ?? drawFeatureId;
          syncCentreVisibility();
        } else {
          if (resumeRing) {
            ring = [];
            edgeClasses = [];
          }
          draw.changeMode("draw_polygon");
          syncCentreVisibility();
        }
      }
    } else if (draw.getMode() !== "static") {
      const leavingOpenDraw = draw.getMode() === "draw_polygon" && !closed;
      const openFeatureId = drawFeatureId ?? activeDrawState?.polygon?.id ?? null;
      if (leavingOpenDraw && openFeatureId) {
        suppressDrawDeleteSync = true;
        try { draw.delete(openFeatureId); } catch { }
        suppressDrawDeleteSync = false;
        drawFeatureId = null;
        if (ring.length > 0) intentionalDrawResume = true;
      }
      draw.changeMode("static");
    }
  } catch {
    setMessage("Draw is waiting for the map to load.");
  }
}

function cancelDrawing() {
  pendingSnapClose = false;
  const cancelId = activeDrawState?.polygon?.id ?? drawFeatureId;
  intentionalDrawResume = false;
  if (cancelId) {
    try {
      if (activeDrawCtx && typeof activeDrawCtx.deleteFeature === "function") activeDrawCtx.deleteFeature([cancelId], { silent: true });
      else if (draw?.delete) draw.delete(cancelId);
    } catch { }
  }
  ring = [];
  edgeClasses = [];
  closed = false;
  drawFeatureId = null;
  activeDrawState = null;
  activeDrawCtx = null;
  try { draw?.changeMode?.("simple_select"); } catch { }
  setMessage("Drawing cancelled.");
  syncCentreVisibility();
  updateCheapReadouts();
  scheduleSettledRefresh();
}

function addCentreVertex() {
  if (!map || toolMode !== "draw" || closed) return;
  if (!draw || typeof draw.getMode !== "function" || draw.getMode() !== "draw_polygon" || !activeDrawState?.polygon) {
    setMessage("Draw a plot first, then add the centre vertex.");
    return;
  }
  const centre = map.getCenter();
  const state = activeDrawState;
  state.polygon.updateCoordinate(`0.${state.currentVertexPosition}`, centre.lng, centre.lat);
  state.currentVertexPosition++;
  state.polygon.updateCoordinate(`0.${state.currentVertexPosition}`, centre.lng, centre.lat);
  try { activeDrawCtx?.doRender?.(state.polygon.id); } catch { }
  const feature = typeof draw.get === "function" ? draw.get(state.polygon.id) : draw.getAll().features[0];
  if (feature) syncRingFromDrawFeature(feature, false);
  setMessage(ringCrossesItself(ring) ? SELF_CROSSING_MESSAGE : "");
  updateCheapReadouts();
  schedulePreviewRefresh();
}

function tryClose() {
  if (closed) return true;
  if (draw && typeof draw.getMode === "function" && draw.getMode() === "draw_polygon") {
    const feature = draw.getAll().features[0];
    const pts = feature ? drawFeatureRing(feature).slice(0, -1) : [];
    if (pts.length < 3) {
      setMessage("Need at least 3 vertices to close the plot.");
      return false;
    }
    if (ringCrossesItself(pts)) {
      setMessage(SELF_CROSSING_MESSAGE);
      return false;
    }
    draw.changeMode("simple_select", { featureIds: [feature.id] });
    return closed;
  }
  if (ring.length < 3) {
    setMessage("Need at least 3 vertices to close the plot.");
    return false;
  }
  if (ringCrossesItself(ring)) {
    setMessage(SELF_CROSSING_MESSAGE);
    return false;
  }
  closed = true;
  suppressDoubleClickZoomBriefly();
  setMessage("Plot closed. Mark frontage or rear edges, or drag a vertex.");
  if (toolMode === "draw") setTool("move");
  else if (map) map.dragPan.enable();
  updateCheapReadouts();
  scheduleSettledRefresh();
  void requestSurroundingsForPlot();
  return true;
}

function undoLast() {
  pendingSnapClose = false;
  const wasClosed = closed;
  if (!closed && toolMode === "draw" && draw?.getMode?.() === "draw_polygon" && activeDrawState?.polygon) {
    const state = activeDrawState;
    if (state.currentVertexPosition > 0) {
      const coords = state.polygon.coordinates?.[0] ?? [];
      const clicked = coords.slice(0, state.currentVertexPosition);
      const kept = clicked.slice(0, -1);
      const trail = coords[state.currentVertexPosition] ?? kept[kept.length - 1] ?? coords[coords.length - 1];
      state.currentVertexPosition = kept.length;
      state.polygon.setCoordinates(kept.length > 0 ? [[...kept, trail]] : [[]]);
      try { activeDrawCtx?.doRender?.(state.polygon.id); } catch { }
      const feature = typeof draw.get === "function" ? draw.get(state.polygon.id) : draw.getAll().features[0];
      if (feature) syncRingFromDrawFeature(feature, false);
      else { ring.pop(); edgeClasses.pop(); }
    }
    setMessage("");
    updateCheapReadouts();
    schedulePreviewRefresh();
    return;
  }
  if (ring.length === 0) {
    setMessage("");
    updateCheapReadouts();
    scheduleSettledRefresh();
    return;
  }
  if (closed) {
    const oldClasses = [...edgeClasses];
    ring.pop();
    if (ring.length === 0) {
      edgeClasses = [];
      closed = false;
      drawFeatureId = null;
    } else {
      const keptClasses = oldClasses.slice(0, Math.max(0, oldClasses.length - 2));
      keptClasses.push(oldClasses[oldClasses.length - 1] ?? "side");
      edgeClasses = keptClasses;
      while (edgeClasses.length < ring.length) edgeClasses.push("side");
      edgeClasses = edgeClasses.slice(0, ring.length);
    }
    if (ring.length < 3) closed = false;
  } else {
    ring.pop();
    if (edgeClasses.length > 0) edgeClasses.pop();
  }
  setMessage("");
  if (map) {
    if (toolMode === "draw" && !closed) map.dragPan.disable();
    else map.dragPan.enable();
  }
  updateCheapReadouts();
  scheduleSettledRefresh();
  if (wasClosed && ring.length > 0) intentionalDrawResume = true;
  syncDrawModeForTool();
  syncCentreVisibility();
  if (wasClosed && closed && ring.length >= 3) void requestSurroundingsForPlot();
}

function syncCloseButtonVisibility() {
  const button = el("toolbar-close");
  if (!button) return;
  button.hidden = !(toolMode === "draw" && !closed && ring.length >= 3);
}

function screenPerimeterPxForRing(points) {
  if (!map || !Array.isArray(points) || points.length < 2) return 0;
  try {
    const projected = points.map((point) => screenPoint(point));
    let total = 0;
    for (let i = 0; i < projected.length; i++) {
      const a = projected[i];
      const b = projected[(i + 1) % projected.length];
      total += Math.hypot(b.x - a.x, b.y - a.y);
    }
    return total;
  } catch {
    return 0;
  }
}

function snapHighlightData() {
  const show = snapArmed && snapInRange && ring.length >= 3;
  return { type: "FeatureCollection", features: show ? [{ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: ring[0] } }] : [] };
}

function snapPreviewData() {
  const show = snapArmed && snapInRange && ring.length >= 3;
  return { type: "FeatureCollection", features: show ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [ring[ring.length - 1], ring[0]] } }] : [] };
}

function updateSnapSources() {
  setSourceData("snap-highlight", snapHighlightData());
  setSourceData("snap-preview", snapPreviewData());
}

function updateSnapCursor() {
  if (!map || typeof map.getCanvas !== "function") return;
  try {
    const canvas = map.getCanvas();
    if (canvas) canvas.style.cursor = snapInRange ? "copy" : toolMode === "move" ? "grab" : toolMode === "draw" ? "crosshair" : "pointer";
  } catch { }
}

function updateSnapState(pointer) {
  const pointerType = pointer?.pointerType || lastSnapPointer?.pointerType || "mouse";
  snapRadiusPxCurrent = snapRadiusPx({ pointerType, screenPerimeterPx: screenPerimeterPxForRing(ring) });
  snapArmed = Boolean(map) && toolMode === "draw" && !closed && ring.length >= 3;
  snapInRange = false;
  if (snapArmed && pointer) {
    try {
      const first = screenPoint(ring[0]);
      snapInRange = Math.hypot(pointer.x - first.x, pointer.y - first.y) <= snapRadiusPxCurrent;
    } catch { }
  }
  updateSnapSources();
  updateSnapCursor();
}

function syncCentreVisibility() {
  const showCentre = toolMode === "draw" && !closed;
  const centreButton = el("centre-point");
  if (centreButton) centreButton.hidden = !showCentre;
  const centreCrosshair = el("centre-crosshair");
  if (centreCrosshair) centreCrosshair.hidden = !showCentre;
  syncCloseButtonVisibility();
  updateSnapState(lastSnapPointer);
}

function setTool(nextTool) {
  pendingSnapClose = false;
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
  const hint = el("map-hint");
  if (hint) hint.hidden = toolMode !== "move";
  syncCentreVisibility();
  if (map) {
    if (toolMode === "draw" && !closed) map.dragPan.disable();
    else if (draggingVertex < 0) map.dragPan.enable();
    updateRotateGate();
    syncDrawModeForTool();
    if (toolMode === "move" && Date.now() >= doubleClickZoomSuppressUntil) map.doubleClickZoom.enable();
    else {
      map.doubleClickZoom.disable();
      if (toolMode === "move") ensureDoubleClickZoomGuard();
    }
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

function handleSnapClick(state, e) {
  if (!state?.polygon || state.currentVertexPosition < 3 || toolMode !== "draw" || closed || !map || !e) return false;
  const coords = state.polygon.coordinates?.[0] ?? [];
  const clicked = coords.slice(0, state.currentVertexPosition);
  if (clicked.length < 3) return false;
  const pointerType = e.originalEvent?.pointerType || lastSnapPointer?.pointerType || "mouse";
  const radius = snapRadiusPx({ pointerType, screenPerimeterPx: screenPerimeterPxForRing(clicked) });
  let pointerPx = null;
  try {
    const first = screenPoint(clicked[0]);
    if (e.point && Number.isFinite(e.point.x) && Number.isFinite(e.point.y)) pointerPx = { x: e.point.x, y: e.point.y };
    else if (e.lngLat) pointerPx = screenPoint(e.lngLat);
    if (!pointerPx) return false;
    if (Math.hypot(pointerPx.x - first.x, pointerPx.y - first.y) > radius) return false;
  } catch {
    return false;
  }
  pendingSnapClose = true;
  lastSnapPointer = { x: pointerPx.x, y: pointerPx.y, pointerType };
  updateSnapState(lastSnapPointer);
  return true;
}

function handleMapClick(event) {
  if (suppressNextClick) {
    pendingSnapClose = false;
    suppressNextClick = false;
    return;
  }
  if (draggingVertex >= 0) {
    pendingSnapClose = false;
    return;
  }
  if (pendingSnapClose) {
    pendingSnapClose = false;
    tryClose();
    return;
  }
  if (toolMode === "draw" && snapInRange && !closed && ring.length >= 3 && draw?.getMode?.() === "draw_polygon" && activeDrawState?.polygon) {
    const snapState = activeDrawState;
    const snapCoords = snapState.polygon.coordinates?.[0] ?? [];
    const snapClicked = snapCoords.slice(0, snapState.currentVertexPosition);
    const snapLast = snapClicked[snapClicked.length - 1];
    const snapFirst = snapClicked[0];
    let rolledBack = false;
    if (snapLast && snapFirst && snapClicked.length === ring.length + 1) {
      try {
        const firstPx = screenPoint(snapFirst);
        const lastPx = screenPoint(snapLast);
        if (Math.hypot(lastPx.x - firstPx.x, lastPx.y - firstPx.y) <= snapRadiusPxCurrent) {
          const kept = snapClicked.slice(0, -1);
          const trail = snapCoords[snapState.currentVertexPosition] ?? kept[kept.length - 1];
          snapState.currentVertexPosition = kept.length;
          snapState.polygon.setCoordinates(kept.length > 0 ? [[...kept, trail]] : [[]]);
          try { activeDrawCtx?.doRender?.(snapState.polygon.id); } catch { }
          const snapFeature = typeof draw.get === "function" ? draw.get(snapState.polygon.id) : draw.getAll().features[0];
          if (snapFeature) syncRingFromDrawFeature(snapFeature, false);
          rolledBack = true;
        }
      } catch { }
    }
    if (rolledBack) {
      tryClose();
      return;
    }
  }
  if (toolMode === "frontage" || toolMode === "rear") {
    if (!closed || ring.length < 2) return;
    const markedClass = toolMode === "frontage" ? "front" : "rear";
    const edgePairsPx = ring.map((point, i) => [
      screenPoint(point),
      screenPoint(ring[(i + 1) % ring.length]),
    ]);
    const bestIndex = nearestEdgeIndex(event.point, edgePairsPx, 28);
    if (bestIndex >= 0) {
      edgeClasses[bestIndex] = edgeClasses[bestIndex] === markedClass ? "side" : markedClass;
      setMessage("");
      updateCheapReadouts();
      const frontCountNow = edgeClasses.filter((cls) => cls === "front").length;
      el("state-message").textContent = frontCountNow > 0
        ? `Frontage marked: ${frontCountNow} edge(s).`
        : "Mark the road-facing frontage edge next. Front and height rules need a marked frontage.";
      scheduleSettledRefresh();
    } else if (edgeClasses.filter((cls) => cls === "front").length > 0) {
      el("state-message").textContent = "Tap an edge to mark it.";
    }
    return;
  }
  if (toolMode !== "draw") return;
  if (closed) return;
  if (!draw || typeof draw.getMode !== "function") return;
  if (draw.getMode() !== "draw_polygon") {
    const ringBeforeSync = ring.length;
    syncDrawModeForTool();
    if (ringBeforeSync > 0 && ring.length === 0) {
      updateCheapReadouts();
      syncCentreVisibility();
    }
    const freshEntry = ring.length === 0;
    if (!freshEntry || draw.getMode() !== "draw_polygon" || !activeDrawState?.polygon || !event.lngLat) return;
    // Draw handled this click in the previous mode, so a fresh entry counts it here.
    const entryState = activeDrawState;
    entryState.polygon.updateCoordinate(`0.${entryState.currentVertexPosition}`, event.lngLat.lng, event.lngLat.lat);
    entryState.currentVertexPosition++;
    entryState.polygon.updateCoordinate(`0.${entryState.currentVertexPosition}`, event.lngLat.lng, event.lngLat.lat);
    try { activeDrawCtx?.doRender?.(entryState.polygon.id); } catch { }
    const entryFeature = typeof draw.get === "function" ? draw.get(entryState.polygon.id) : draw.getAll().features[0];
    if (entryFeature) syncRingFromDrawFeature(entryFeature, false);
    setMessage(ringCrossesItself(ring) ? SELF_CROSSING_MESSAGE : "");
    updateCheapReadouts();
    schedulePreviewRefresh();
    return;
  }
  const feature = draw.getAll().features[0];
  if (feature) syncRingFromDrawFeature(feature, false);
  setMessage(ringCrossesItself(ring) ? SELF_CROSSING_MESSAGE : "");
  updateCheapReadouts();
  schedulePreviewRefresh();
}

function setPanelOpen(open) {
  const panel = el("panel");
  panel.classList.toggle("panel-closed", !open);
  panel.classList.toggle("panel-open", open);
  el("panel-toggle").setAttribute("aria-expanded", String(open));
}
setPanelOpen(!window.matchMedia("(max-width: 640px)").matches);
el("panel-toggle").addEventListener("click", () => {
  setPanelOpen(!el("panel").classList.contains("panel-open"));
});
el("tool-move")?.addEventListener("click", () => setTool("move"));
el("tool-draw")?.addEventListener("click", () => setTool("draw"));
el("tool-frontage")?.addEventListener("click", () => setTool("frontage"));
el("tool-rear")?.addEventListener("click", () => setTool("rear"));
el("toolbar-close")?.addEventListener("click", () => tryClose());
el("toolbar-undo")?.addEventListener("click", () => undoLast());
el("centre-point")?.addEventListener("click", () => addCentreVertex());
window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" && event.keyCode !== 27) return;
  const target = event.target;
  if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
  if (toolMode !== "draw" || closed) return;
  if (!draw || typeof draw.getMode !== "function" || draw.getMode() !== "draw_polygon") return;
  cancelDrawing();
});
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
  const toolbar3d = el("toolbar-3d");
  if (toolbar3d) {
    toolbar3d.classList.toggle("active", view3dOn);
    toolbar3d.setAttribute("aria-pressed", String(view3dOn));
  }
  if (map) {
    map.setPitch(view3dOn ? 60 : 0);
    updateRotateGate();
  }
}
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
  el(id).addEventListener("input", () => {
    updateCheapReadouts();
    schedulePreviewRefresh();
  });
  el(id).addEventListener("change", () => scheduleSettledRefresh());
}
setTool("move");

const DRAW_STYLES = [
  {
    id: "gl-draw-polygon-fill",
    type: "fill",
    filter: ["all", ["==", "$type", "Polygon"]],
    paint: {
      "fill-color": ["case", ["==", ["get", "active"], "true"], "#fbb03b", "#3bb2d0"],
      "fill-opacity": 0.1,
    },
  },
  {
    id: "gl-draw-lines",
    type: "line",
    filter: ["any", ["==", "$type", "LineString"], ["==", "$type", "Polygon"]],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["case", ["==", ["get", "active"], "true"], "#fbb03b", "#3bb2d0"],
      "line-dasharray": [2, 1],
      "line-width": 2,
    },
  },
  {
    id: "gl-draw-point-outer",
    type: "circle",
    filter: ["all", ["==", "$type", "Point"], ["==", "meta", "feature"]],
    paint: {
      "circle-radius": ["case", ["==", ["get", "active"], "true"], 7, 5],
      "circle-color": "#fff",
    },
  },
  {
    id: "gl-draw-point-inner",
    type: "circle",
    filter: ["all", ["==", "$type", "Point"], ["==", "meta", "feature"]],
    paint: {
      "circle-radius": ["case", ["==", ["get", "active"], "true"], 5, 3],
      "circle-color": ["case", ["==", ["get", "active"], "true"], "#fbb03b", "#3bb2d0"],
    },
  },
  {
    id: "gl-draw-vertex-outer",
    type: "circle",
    filter: ["all", ["==", "$type", "Point"], ["==", "meta", "vertex"], ["!=", "mode", "simple_select"]],
    paint: {
      "circle-radius": ["case", ["==", ["get", "active"], "true"], 7, 5],
      "circle-color": "#fff",
    },
  },
  {
    id: "gl-draw-vertex-inner",
    type: "circle",
    filter: ["all", ["==", "$type", "Point"], ["==", "meta", "vertex"], ["!=", "mode", "simple_select"]],
    paint: {
      "circle-radius": ["case", ["==", ["get", "active"], "true"], 5, 3],
      "circle-color": "#fbb03b",
    },
  },
  {
    id: "gl-draw-midpoint",
    type: "circle",
    filter: ["all", ["==", "meta", "midpoint"]],
    paint: { "circle-radius": 3, "circle-color": "#fbb03b" },
  },
];

function createDrawModes(MapboxDrawCtor) {
  const base = MapboxDrawCtor.modes;
  const polygonMode = {
    ...base.draw_polygon,
    onClick(state, e) {
      if (handleSnapClick(state, e)) return true;
      const meta = e.featureTarget?.properties?.meta;
      const coords = state.polygon?.coordinates?.[0] ?? [];
      const prev = state.currentVertexPosition > 0 ? coords[state.currentVertexPosition - 1] : null;
      const atPrev = Boolean(prev && e.lngLat && e.lngLat.lng === prev[0] && e.lngLat.lat === prev[1]);
      if (meta === "vertex") {
        let target = null;
        const props = e.featureTarget.properties ?? {};
        try {
          if (props.parent === state.polygon.id && props.coord_path) target = state.polygon.getCoordinate(props.coord_path);
        } catch { }
        const clicked = coords.slice(0, state.currentVertexPosition);
        const clickedIndex = target
          ? clicked.findIndex((c) => c[0] === target[0] && c[1] === target[1])
          : -1;
        if (clickedIndex >= 0 && state.currentVertexPosition < 3) return true;
        if (clickedIndex >= 0) return base.draw_polygon.clickOnVertex.call(this, state, e);
        return base.draw_polygon.clickAnywhere.call(this, state, e);
      }
      if (atPrev && state.currentVertexPosition < 3) return true;
      return base.draw_polygon.onClick.call(this, state, e);
    },
    onTap(state, e) {
      return this.onClick(state, e);
    },
    onKeyUp(state, e) {
      if (e.key === "Escape" || e.keyCode === 27) {
        cancelDrawing();
        return true;
      }
      if (e.keyCode === 13 && state.currentVertexPosition < 3) return true;
      return base.draw_polygon.onKeyUp.call(this, state, e);
    },
    onSetup(opts) {
      const state = base.draw_polygon.onSetup.call(this, opts);
      activeDrawState = state;
      activeDrawCtx = this;
      if (Array.isArray(opts?.resumeRing) && opts.resumeRing.length > 0) {
        const resumed = opts.resumeRing.map((point) => [Number(point[0]), Number(point[1])]);
        state.polygon.setCoordinates([[...resumed, resumed[resumed.length - 1]]]);
        state.currentVertexPosition = resumed.length;
        try { this.doRender?.(state.polygon.id); } catch { }
      }
      return state;
    },
    onStop(state) {
      const result = base.draw_polygon.onStop.call(this, state);
      if (activeDrawState === state) {
        activeDrawState = null;
        activeDrawCtx = null;
      }
      return result;
    },
  };
  const simpleSelectMode = {
    ...base.simple_select,
    onClick(state, e) {
      if (e.featureTarget) return true;
      return base.simple_select.onClick.call(this, state, e);
    },
    onTap(state, e) {
      return this.onClick(state, e);
    },
    onMouseDown(state, e) {
      if (e.featureTarget?.properties?.meta === "feature" && e.featureTarget?.properties?.active === "true") return true;
      return base.simple_select.onMouseDown.call(this, state, e);
    },
    onDrag() {
      return true;
    },
  };
  const staticMode = {
    onSetup() {
      this.clearSelectedFeatures();
      return {};
    },
    toDisplayFeatures(state, geojson, display) {
      geojson.properties.active = "false";
      display(geojson);
    },
  };
  return {
    draw_polygon: polygonMode,
    simple_select: simpleSelectMode,
    static: staticMode,
  };
}

function setupDrawControl() {
  if (!window.MapboxDraw) {
    setMessage("Mapbox Draw did not load from the CDN.");
    return null;
  }
  try {
    draw = new window.MapboxDraw({
      displayControlsDefault: false,
      controls: {
        point: false,
        line_string: false,
        polygon: false,
        trash: false,
        combine_features: false,
        uncombine_features: false,
      },
      styles: DRAW_STYLES,
      modes: createDrawModes(window.MapboxDraw),
      defaultMode: "static",
      keybindings: true,
      boxSelect: false,
      clickBuffer: 2,
      touchBuffer: 25,
    });
    map.addControl(draw, "top-left");
    window.__drawControl = draw;
    map.on("draw.create", (event) => {
      const feature = event.features?.[0];
      if (!feature) return;
      syncRingFromDrawFeature(feature, true);
      if (!closed) {
        try { draw.deleteAll(); } catch { }
        drawFeatureId = null;
        if (ring.length > 0) intentionalDrawResume = true;
        syncDrawModeForTool();
        syncCentreVisibility();
        updateCheapReadouts();
        scheduleSettledRefresh();
        return;
      }
      suppressDoubleClickZoomBriefly();
      setMessage("Plot closed. Mark frontage or rear edges, or drag a vertex.");
      try { draw.deleteAll(); } catch { }
      drawFeatureId = null;
      updateCheapReadouts();
      scheduleSettledRefresh();
      void requestSurroundingsForPlot();
      queueMicrotask(() => {
        if (toolMode === "draw") setTool("move");
      });
    });
    map.on("draw.update", (event) => {
      const feature = event.features?.[0];
      if (!feature) return;
      syncRingFromDrawFeature(feature, closed);
      updateCheapReadouts();
      scheduleSettledRefresh();
    });
    map.on("draw.delete", () => {
      if (suppressDrawDeleteSync) { suppressDrawDeleteSync = false; return; }
      ring = [];
      edgeClasses = [];
      closed = false;
      drawFeatureId = null;
      syncCentreVisibility();
      updateCheapReadouts();
      scheduleSettledRefresh();
    });
    map.on("draw.modechange", () => {
      if (!draw || typeof draw.getAll !== "function") return;
      const feature = draw.getAll().features[0] ?? null;
      if (feature && draw.getMode() === "draw_polygon") {
        syncRingFromDrawFeature(feature, false);
        updateCheapReadouts();
        return;
      }
      if (feature) return;
      if (closed && ring.length >= 3) return;
      if (intentionalDrawResume && ring.length > 0) return;
      if (ring.length === 0 && edgeClasses.length === 0 && !closed) return;
      ring = [];
      edgeClasses = [];
      closed = false;
      drawFeatureId = null;
      syncCentreVisibility();
      updateCheapReadouts();
      scheduleSettledRefresh();
    });
    return draw;
  } catch (error) {
    setMessage(`Draw control failed to load. ${error.message}`);
    draw = null;
    return null;
  }
}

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
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    fadeDuration: 0,
  });
  window.__shellMap = map;
  map.addControl(new window.maplibregl.NavigationControl({ visualizePitch: true, showZoom: true, showCompass: true }), window.matchMedia("(max-width: 640px)").matches ? "top-right" : "bottom-right");
  map.touchZoomRotate.enable();
  map.touchPitch.enable();
  setupDrawControl();
  map.on("pitchchange", () => updateRotateGate());
  setTool(toolMode);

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
  const mapContainer = map.getContainer();
  mapContainer.addEventListener("pointerdown", (event) => {
    const snapRect = mapContainer.getBoundingClientRect();
    lastSnapPointer = { x: event.clientX - snapRect.left, y: event.clientY - snapRect.top, pointerType: event.pointerType || "mouse" };
    updateSnapState(lastSnapPointer);
    suppressNextClick = false;
    if (!closed || (toolMode !== "draw" && toolMode !== "move") || ring.length === 0) return;
    const rect = mapContainer.getBoundingClientRect();
    const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const verticesPx = ring.map((vertex) => screenPoint(vertex));
    const nearest = nearestVertexIndex(point, verticesPx, 36);
    if (nearest >= 0) {
      draggingVertex = nearest;
      map.dragPan.disable();
      try { mapContainer.setPointerCapture(event.pointerId); } catch { }
    }
  });
  mapContainer.addEventListener("pointermove", (event) => {
    if (draggingVertex < 0) return;
    const rect = mapContainer.getBoundingClientRect();
    const lngLat = map.unproject([event.clientX - rect.left, event.clientY - rect.top]);
    ring[draggingVertex] = [lngLat.lng, lngLat.lat];
    updateCheapReadouts();
    schedulePreviewRefresh();
  });
  mapContainer.addEventListener("pointermove", (event) => {
    const rect = mapContainer.getBoundingClientRect();
    lastSnapPointer = { x: event.clientX - rect.left, y: event.clientY - rect.top, pointerType: event.pointerType || "mouse" };
    if (draggingVertex < 0) updateSnapState(lastSnapPointer);
  });
  mapContainer.addEventListener("pointerleave", () => {
    lastSnapPointer = null;
    updateSnapState(null);
  });
  function endVertexDrag(event) {
    if (draggingVertex < 0) return;
    draggingVertex = -1;
    if (event && typeof event.clientX === "number") {
      const rect = mapContainer.getBoundingClientRect();
      if (
        event.clientX >= rect.left && event.clientX <= rect.right
        && event.clientY >= rect.top && event.clientY <= rect.bottom
      ) {
        suppressNextClick = true;
      }
    }
    if (toolMode === "draw" && !closed) map.dragPan.disable();
    else map.dragPan.enable();
    updateCheapReadouts();
    scheduleSettledRefresh();
    void requestSurroundingsForPlot();
  }
  mapContainer.addEventListener("pointerup", endVertexDrag);
  window.addEventListener("pointerup", endVertexDrag);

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
  drawMode: draw?.getMode?.() ?? null,
  kernel: envelopeKernel.kernelName(),
  fallback: envelopeKernel.isFallback(),
  draggingVertex,
  snapArmed,
  snapInRange,
  snapRadiusPx: snapRadiusPxCurrent,
});

applySurroundingsResult(getSampleSurroundings());
syncDesignButtons();
refresh();
