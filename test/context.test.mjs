import assert from "node:assert/strict";
import test from "node:test";
import {
  buildOverpassUrl,
  fetchLiveSurroundings,
  getSampleSurroundings,
  getSurroundings,
  osmosisToFeatures,
} from "../src/context.mjs";

function way(id, coords, tags, closed = true) {
  const nodes = coords.map((unused, index) => {
    void unused;
    return id * 100 + index;
  });
  const geometryCoords = closed ? [...coords, coords[0]] : coords;
  if (closed) nodes.push(nodes[0]);
  return {
    type: "way",
    id,
    nodes,
    geometry: geometryCoords.map(([lon, lat]) => ({ lat, lon })),
    tags,
  };
}

const FIXTURE = {
  elements: [
    way(1, [[100.56, 13.75], [100.561, 13.75], [100.561, 13.751], [100.56, 13.751]], { building: "yes", height: "12.5" }),
    way(2, [[100.562, 13.75], [100.563, 13.75], [100.563, 13.751], [100.562, 13.751]], { building: "yes", "building:levels": "4" }),
    way(3, [[100.564, 13.75], [100.565, 13.75], [100.565, 13.751], [100.564, 13.751]], { building: "yes" }),
    way(4, [[100.566, 13.75], [100.567, 13.751], [100.568, 13.752]], { building: "yes" }, false),
  ],
};

test("osmosisToFeatures height tag 12.5 gives heightM 12.5", () => {
  const { features } = osmosisToFeatures(FIXTURE);
  assert.equal(features[0].properties.heightM, 12.5);
  assert.equal(features[0].properties.levels, null);
});

test("osmosisToFeatures building:levels 4 gives heightM 12", () => {
  const { features } = osmosisToFeatures(FIXTURE);
  assert.equal(features[1].properties.heightM, 12);
  assert.equal(features[1].properties.levels, 4);
});

test("osmosisToFeatures neither height nor levels gives heightM 3", () => {
  const { features } = osmosisToFeatures(FIXTURE);
  assert.equal(features[2].properties.heightM, 3);
  assert.equal(features[2].properties.levels, null);
});

test("osmosisToFeatures open way increments skippedOpenWays and produces no feature", () => {
  const { features, skippedOpenWays } = osmosisToFeatures(FIXTURE);
  assert.equal(features.length, 3);
  assert.equal(skippedOpenWays, 1);
  for (const feature of features) {
    assert.equal(feature.geometry.type, "Polygon");
    assert.ok(feature.geometry.coordinates[0].length >= 4);
  }
});

test("osmosisToFeatures closed way by repeated geometry coordinates without nodes", () => {
  const json = {
    elements: [{
      type: "way",
      id: 9,
      geometry: [
        { lat: 13.75, lon: 100.56 },
        { lat: 13.75, lon: 100.561 },
        { lat: 13.751, lon: 100.561 },
        { lat: 13.751, lon: 100.56 },
        { lat: 13.75, lon: 100.56 },
      ],
      tags: { building: "apartments", "building:levels": "5" },
    }],
  };
  const { features, skippedOpenWays } = osmosisToFeatures(json);
  assert.equal(skippedOpenWays, 0);
  assert.equal(features.length, 1);
  assert.equal(features[0].properties.heightM, 15);
  assert.equal(features[0].properties.sourceTag, "apartments");
});

test("fetchLiveSurroundings with injected fetch captures URL and returns features", async () => {
  let capturedUrl = null;
  let capturedOptions = null;
  const fetchImpl = async (url, options) => {
    capturedUrl = url;
    capturedOptions = options;
    return { ok: true, status: 200, json: async () => FIXTURE };
  };
  const bbox = { south: 13.75, west: 100.56, north: 13.76, east: 100.57 };
  const { features, skippedOpenWays } = await fetchLiveSurroundings({ bbox, fetchImpl });
  assert.equal(features.length, 3);
  assert.equal(skippedOpenWays, 1);
  assert.ok(capturedUrl.includes("overpass-api.de"), capturedUrl);
  for (const value of [bbox.south, bbox.west, bbox.north, bbox.east]) {
    assert.ok(capturedUrl.includes(String(Number(Number(value).toFixed(6)))), capturedUrl);
  }
  assert.ok(capturedUrl.includes("way%5B%22building%22%5D") || capturedUrl.includes("building"), capturedUrl);
  assert.ok(capturedOptions && "signal" in capturedOptions);
});

test("buildOverpassUrl contains host, bbox numbers, and timeout 25", () => {
  const url = buildOverpassUrl({ south: 13.752407, west: 100.5613, north: 13.759593, east: 100.5687 });
  assert.ok(url.startsWith("https://overpass-api.de/api/interpreter?data="), url);
  assert.ok(decodeURIComponent(url).includes("13.752407"), url);
  assert.ok(decodeURIComponent(url).includes("100.5613"), url);
  assert.ok(decodeURIComponent(url).includes("[timeout:25]"), url);
  assert.ok(decodeURIComponent(url).includes('way["building"]'), url);
});

test("getSurroundings with injected fetch rejecting network down returns sample with reason", async () => {
  const fetchImpl = async () => {
    throw new Error("network down");
  };
  const result = await getSurroundings({
    bbox: { south: 13.75, west: 100.56, north: 13.76, east: 100.57 },
    fetchImpl,
  });
  assert.equal(result.source, "sample");
  assert.ok(result.buildingCount > 0);
  assert.ok(result.errorReason.includes("network down"), result.errorReason);
  assert.equal(result.features.length, result.buildingCount);
});

test("getSurroundings with injected fetch returning HTTP 503 returns sample", async () => {
  const fetchImpl = async () => ({ ok: false, status: 503, json: async () => ({}) });
  const result = await getSurroundings({
    bbox: { south: 13.75, west: 100.56, north: 13.76, east: 100.57 },
    fetchImpl,
  });
  assert.equal(result.source, "sample");
  assert.ok(result.buildingCount > 0);
  assert.ok(result.errorReason.includes("503"), result.errorReason);
});

test("getSurroundings with injected fetch returning elements [] returns live zero", async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ elements: [] }) });
  const result = await getSurroundings({
    bbox: { south: 13.75, west: 100.56, north: 13.76, east: 100.57 },
    fetchImpl,
  });
  assert.equal(result.source, "live");
  assert.equal(result.buildingCount, 0);
  assert.equal(result.errorReason, null);
  assert.deepEqual(result.features, []);
});

test("getSurroundings with injected fetch returning invalid JSON returns sample", async () => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    json: async () => {
      throw new Error("invalid json body");
    },
  });
  const result = await getSurroundings({
    bbox: { south: 13.75, west: 100.56, north: 13.76, east: 100.57 },
    fetchImpl,
  });
  assert.equal(result.source, "sample");
  assert.ok(result.errorReason.includes("invalid json"), result.errorReason);
});

test("sample sanity getSampleSurroundings features are polygons with positive heightM", () => {
  const sample = getSampleSurroundings();
  assert.equal(sample.source, "sample");
  assert.ok(sample.features.length > 0);
  assert.equal(sample.buildingCount, sample.features.length);
  for (const feature of sample.features) {
    assert.equal(feature.geometry.type, "Polygon");
    assert.ok(feature.geometry.coordinates[0].length >= 4);
    assert.ok(feature.properties.heightM > 0);
  }
});
