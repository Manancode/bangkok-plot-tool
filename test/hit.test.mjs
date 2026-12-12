import assert from "node:assert/strict";
import test from "node:test";
import { nearestEdgeIndex, nearestVertexIndex, snapRadiusPx } from "../src/hit.mjs";

test("hit vertex within 36px radius is picked and outside returns -1", () => {
  const vertices = [[100, 100], [200, 100]];
  assert.equal(nearestVertexIndex([130, 100], vertices, 36), 0);
  assert.equal(nearestVertexIndex([100, 136], vertices, 36), 0);
  assert.equal(nearestVertexIndex([137, 100], vertices, 36), -1);
});

test("hit nearest vertex of two wins and ties go to the lower index", () => {
  const vertices = [[100, 100], [200, 100]];
  assert.equal(nearestVertexIndex([180, 100], vertices, 100), 1);
  assert.equal(nearestVertexIndex([150, 100], vertices, 100), 0);
});

test("hit edge within 28px is picked and outside returns -1", () => {
  const edges = [[[0, 0], [100, 0]], [[200, 200], [300, 200]]];
  assert.equal(nearestEdgeIndex([50, 20], edges, 28), 0);
  assert.equal(nearestEdgeIndex([50, 28], edges, 28), 0);
  assert.equal(nearestEdgeIndex([50, 40], edges, 28), -1);
});

test("hit edge endpoint proximity counts through segment distance and nearest edge wins", () => {
  const edges = [[[0, 0], [100, 0]], [[200, 200], [300, 200]]];
  assert.equal(nearestEdgeIndex([112, 0], edges, 28), 0);
  assert.equal(nearestEdgeIndex([250, 215], edges, 100), 1);
  assert.equal(nearestEdgeIndex([150, 100], edges, 28), -1);
});

test("hit with object points and empty inputs", () => {
  assert.equal(nearestVertexIndex({ x: 5, y: 5 }, [{ x: 0, y: 0 }], 36), 0);
  assert.equal(nearestVertexIndex({ x: 5, y: 5 }, [], 36), -1);
  assert.equal(nearestEdgeIndex({ x: 5, y: 5 }, [], 28), -1);
  assert.equal(nearestEdgeIndex({ x: 50, y: 3 }, [[{ x: 0, y: 0 }, { x: 100, y: 0 }]], 28), 0);
});

test("snap radius mouse 12 touch and pen 25 huge perimeter returns base", () => {
  assert.equal(snapRadiusPx({ pointerType: "mouse", screenPerimeterPx: 100000 }), 12);
  assert.equal(snapRadiusPx({ pointerType: "mouse" }), 12);
  assert.equal(snapRadiusPx({ pointerType: "touch", screenPerimeterPx: 100000 }), 25);
  assert.equal(snapRadiusPx({ pointerType: "pen", screenPerimeterPx: 100000 }), 25);
  assert.equal(snapRadiusPx({ pointerType: "mouse", screenPerimeterPx: 0 }), 12);
  assert.equal(snapRadiusPx({ pointerType: "touch", screenPerimeterPx: NaN }), 25);
  assert.equal(snapRadiusPx({ pointerType: "mouse", screenPerimeterPx: -50 }), 12);
});

test("snap radius tiny perimeter shrinks below base and never below 6", () => {
  assert.equal(snapRadiusPx({ pointerType: "mouse", screenPerimeterPx: 400 }), 8);
  assert.equal(snapRadiusPx({ pointerType: "mouse", screenPerimeterPx: 300 }), 6);
  assert.equal(snapRadiusPx({ pointerType: "mouse", screenPerimeterPx: 100 }), 6);
  assert.equal(snapRadiusPx({ pointerType: "touch", screenPerimeterPx: 400 }), 8);
  assert.equal(snapRadiusPx({ pointerType: "touch", screenPerimeterPx: 100 }), 6);
  assert.ok(snapRadiusPx({ pointerType: "touch", screenPerimeterPx: 50 }) >= 6);
});
