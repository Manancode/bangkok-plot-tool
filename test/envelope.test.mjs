import assert from "node:assert/strict";
import test from "node:test";
import { inset } from "../src/envelope.mjs";
import { ringAreaM2, toLocal, toLngLat } from "../src/geo.mjs";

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

test("explicit class parity shape 1 area 462.000 valid 1 component", () => {
  const result = inset(SHAPE1, MAIN, SHAPE1_CLASSES, { stepM: 0.5 });
  closeTo(result.areaM2, 462.0, TOL, "shape1 area");
  assert.equal(result.valid, true);
  assert.equal(result.empty, false);
  assert.equal(result.components, 1);
  assert.equal(result.stepM, 0.5);
  assert.equal(result.cellCount, 1848);
});

test("explicit class parity shape 2 area 738.500 valid 1 component", () => {
  const result = inset(SHAPE2, MAIN, SHAPE2_CLASSES, { stepM: 0.5 });
  closeTo(result.areaM2, 738.5, TOL, "shape2 area");
  assert.equal(result.valid, true);
  assert.equal(result.empty, false);
  assert.equal(result.components, 1);
  assert.equal(result.stepM, 0.5);
  assert.equal(result.cellCount, 2954);
});

test("explicit class parity shape 3 area 302.000 valid 2 components", () => {
  const result = inset(SHAPE3, MAIN, SHAPE3_CLASSES, { stepM: 0.5 });
  closeTo(result.areaM2, 302.0, TOL, "shape3 area");
  assert.equal(result.valid, true);
  assert.equal(result.empty, false);
  assert.equal(result.components, 2);
  assert.equal(result.polygons.length, 2);
  assert.equal(result.stepM, 0.5);
  assert.equal(result.cellCount, 1208);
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
  const result = inset(ring, MAIN, ["front", "side", "rear", "side"], { stepM: 0.5 });
  assert.ok(result.stepM > 0.5, `effective stepM ${result.stepM} exceeds 0.5`);
  assert.ok(result.cellCount <= 400000, `cellCount ${result.cellCount} at or under 400000`);
  console.log(`grid guard stepM=${result.stepM} cellCount=${result.cellCount} areaM2=${result.areaM2}`);
});
