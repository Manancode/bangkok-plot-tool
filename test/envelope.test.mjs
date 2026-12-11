import assert from "node:assert/strict";
import test from "node:test";
import { inset as jsInset } from "../src/envelope.mjs";
import { createEnvelopeKernel } from "../src/envelopeDispatch.mjs";
import { ringAreaM2, toLocal, toLngLat } from "../src/geo.mjs";

const kernel = createEnvelopeKernel();
await kernel.init();
const inset = (ring, spec, classes, options) => kernel.inset(ring, spec, classes, options);

const SHAPE1 = [[0, 0], [40, 0], [40, 30], [24, 30], [24, 14], [14, 14], [14, 30], [0, 30]];
const SHAPE1_CLASSES = ["front", "side", "rear", "side", "side", "side", "rear", "side"];
const SHAPE2 = [[0, 0], [36, 0], [52, 14], [36, 28], [0, 28]];
const SHAPE2_CLASSES = ["front", "side", "side", "rear", "side"];
const SHAPE3 = [[0, 0], [16, 0], [16, 10], [34, 10], [34, 0], [50, 0], [50, 24], [34, 24], [34, 14], [16, 14], [16, 24], [0, 24]];
const SHAPE3_CLASSES = ["front", "side", "side", "side", "front", "side", "rear", "side", "side", "side", "rear", "side"];
const MAIN = { frontM: 6, sideM: 3, rearM: 3 };
const TOL = 0.001;

function closeTo(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: got ${actual}, expected ${expected} within ${tolerance}`);
}

test("explicit class parity shape 1 clipper area 461.901 valid 1 component", () => {
  const result = inset(SHAPE1, MAIN, SHAPE1_CLASSES, {});
  closeTo(result.areaM2, 461.901, TOL, "shape1 area");
  assert.equal(result.valid, true);
  assert.equal(result.empty, false);
  assert.equal(result.components, 1);
  assert.equal(result.kernel, "clipper-wasm");
  assert.ok(result.cellCount > 0, `cellCount ${result.cellCount}`);
});

test("explicit class parity shape 2 clipper area 738.984 valid 1 component", () => {
  const result = inset(SHAPE2, MAIN, SHAPE2_CLASSES, {});
  closeTo(result.areaM2, 738.984, TOL, "shape2 area");
  assert.equal(result.valid, true);
  assert.equal(result.empty, false);
  assert.equal(result.components, 1);
  assert.equal(result.kernel, "clipper-wasm");
});

test("explicit class parity shape 3 clipper area 301.957 valid 2 components", () => {
  const result = inset(SHAPE3, MAIN, SHAPE3_CLASSES, {});
  closeTo(result.areaM2, 301.957, TOL, "shape3 area");
  assert.equal(result.valid, true);
  assert.equal(result.empty, false);
  assert.equal(result.components, 2);
  assert.equal(result.polygons.length, 2);
  assert.equal(result.kernel, "clipper-wasm");
});

test("fallback injected failing clipper loader returns JS kernel areas", async () => {
  const fallback = createEnvelopeKernel({
    loadClipperModule: async () => { throw new Error("injected load failure"); },
  });
  await fallback.init();
  assert.equal(fallback.isFallback(), true);
  const cases = [
    [SHAPE1, SHAPE1_CLASSES, 462.0],
    [SHAPE2, SHAPE2_CLASSES, 738.5],
    [SHAPE3, SHAPE3_CLASSES, 302.0],
  ];
  for (const [ring, classes, expected] of cases) {
    const result = fallback.inset(ring, MAIN, classes, { stepM: 0.5 });
    closeTo(result.areaM2, expected, TOL, `fallback area ${expected}`);
    assert.equal(result.kernel, "js-distance");
    assert.equal(result.stepM, 0.5);
    assert.equal(result.valid, true);
  }
});

test("clipper empty result on a 5 by 5 square inset 3", () => {
  const result = inset([[0, 0], [5, 0], [5, 5], [0, 5]], { frontM: 3, sideM: 3, rearM: 3 }, ["front", "side", "rear", "side"], {});
  assert.equal(result.empty, true);
  assert.equal(result.components, 0);
  assert.equal(result.areaM2, 0);
  assert.equal(result.kernel, "clipper-wasm");
});

test("wrong length edgeClasses throws", () => {
  assert.throws(() => inset(SHAPE1, MAIN, ["front", "side"]), /edgeClasses length/);
  assert.throws(() => inset(SHAPE2, MAIN, [...SHAPE2_CLASSES, "side"]), /edgeClasses length/);
  assert.throws(() => inset(SHAPE1, MAIN, SHAPE1_CLASSES.map((cls, i) => (i === 0 ? "north" : cls))), /front, side, or rear/);
});

test("lnglat rectangle near Bangkok uses cos latitude scaling and area agrees within 1 percent", () => {
  const originLat = 13.756;
  const originLng = 100.565;
  const ringLngLat = [
    [originLng, originLat],
    [originLng + 0.001, originLat],
    [originLng + 0.001, originLat + 0.001],
    [originLng, originLat + 0.001],
  ];
  const centroid = [originLng + 0.0005, originLat + 0.0005];
  const local = toLocal(ringLngLat, centroid);
  const xs = local.map((p) => p[0]);
  const ys = local.map((p) => p[1]);
  const widthM = Math.max(...xs) - Math.min(...xs);
  const heightM = Math.max(...ys) - Math.min(...ys);
  const expectedRatio = Math.cos(originLat * Math.PI / 180);
  assert.ok(Math.abs(widthM / heightM - expectedRatio) / expectedRatio <= 0.01, `width/height ${widthM / heightM} vs cos(lat) ${expectedRatio}`);
  const localArea = widthM * heightM;
  const areaM2 = ringAreaM2(ringLngLat);
  assert.ok(Math.abs(areaM2 - localArea) / localArea <= 0.01, `ringAreaM2 ${areaM2} vs local area ${localArea}`);
  const roundTrip = toLngLat(local, centroid);
  for (let i = 0; i < ringLngLat.length; i++) {
    closeTo(roundTrip[i][0], ringLngLat[i][0], 1e-9, "round trip lng");
    closeTo(roundTrip[i][1], ringLngLat[i][1], 1e-9, "round trip lat");
  }
  console.log(`geo numbers widthM=${widthM} heightM=${heightM} ratio=${widthM / heightM} cosLat=${expectedRatio} localAreaM2=${localArea} ringAreaM2=${areaM2}`);
});

test("grid guard on 5000 by 5000 metre square increases step and caps cells", () => {
  const ring = [[0, 0], [5000, 0], [5000, 5000], [0, 5000]];
  const result = jsInset(ring, MAIN, ["front", "side", "rear", "side"], { stepM: 0.5 });
  assert.ok(result.stepM > 0.5, `effective stepM ${result.stepM} exceeds 0.5`);
  assert.ok(result.cellCount <= 400000, `cellCount ${result.cellCount} at or under 400000`);
  console.log(`grid guard stepM=${result.stepM} cellCount=${result.cellCount} areaM2=${result.areaM2}`);
});
