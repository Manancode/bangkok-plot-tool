import assert from "node:assert/strict";
import test from "node:test";
import { designLegendText, evaluateDesignChecklist, generateDesigns, isValidHoledShrinkCandidate } from "../src/designs.mjs";
import { inset } from "../src/envelope.mjs";

const TOL = 0.001;

function closeTo(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: got ${actual}, expected ${expected} within ${tolerance}`);
}

function rectRing(widthM, heightM) {
  return [[0, 0], [widthM, 0], [widthM, heightM], [0, heightM]];
}

function ringBounds(ring) {
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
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

function shapeEnvelope(ring, edgeClasses) {
  return inset(ring, { frontM: 6, sideM: 3, rearM: 3 }, edgeClasses, { stepM: 0.5 });
}

const SHAPES = [
  {
    name: "shape 1",
    ring: [[0, 0], [40, 0], [40, 30], [24, 30], [24, 14], [14, 14], [14, 30], [0, 30]],
    edgeClasses: ["front", "side", "rear", "side", "side", "side", "rear", "side"],
    expectedM2: 462.0,
  },
  {
    name: "shape 2",
    ring: [[0, 0], [36, 0], [52, 14], [36, 28], [0, 28]],
    edgeClasses: ["front", "side", "side", "rear", "side"],
    expectedM2: 738.5,
  },
  {
    name: "shape 3",
    ring: [[0, 0], [16, 0], [16, 10], [34, 10], [34, 0], [50, 0], [50, 24], [34, 24], [34, 14], [16, 14], [16, 24], [0, 24]],
    edgeClasses: ["front", "side", "side", "side", "front", "side", "rear", "side", "side", "side", "rear", "side"],
    expectedM2: 302.0,
  },
];

test("rectangle plot 1000 envelope 30 by 20 area 600 heightCap 30 FARcap 4000 floorHeight 3 Design A floors 6 total 3600.000 height 18 Design B plate 336 floors 10 total 3360.000 height 30", () => {
  const { designA, designB } = generateDesigns({
    plotAreaM2: 1000,
    envelopePolygonsLocal: [{ exterior: rectRing(30, 20), holes: [] }],
    heightCapM: 30,
    farMaxM2: 4000,
    floorHeightM: 3,
  });

  assert.equal(designA.empty, false);
  closeTo(designA.plateM2, 600, TOL, "design A plate");
  assert.equal(designA.floors, 6);
  closeTo(designA.totalFloorAreaM2, 3600.0, TOL, "design A total");
  closeTo(designA.heightM, 18, TOL, "design A height");

  assert.equal(designB.empty, false);
  closeTo(designB.plateM2, 336, TOL, "design B plate");
  assert.equal(designB.floors, 10);
  closeTo(designB.totalFloorAreaM2, 3360.0, TOL, "design B total");
  closeTo(designB.heightM, 30, TOL, "design B height");

  const boundsB = ringBounds(designB.footprintPolygon.exterior);
  closeTo(boundsB.minX, 3, TOL, "design B minX");
  closeTo(boundsB.maxX, 27, TOL, "design B maxX");
  closeTo(boundsB.minY, 3, TOL, "design B minY");
  closeTo(boundsB.maxY, 17, TOL, "design B maxY");
});

test("equation property plate times floors equals total within 0.001 on rectangle, OSR synthetic, and three shapes adapted as envelope inputs", () => {
  const cases = [
    {
      name: "rectangle 30 by 20 plate 600",
      input: {
        plotAreaM2: 1000,
        envelopePolygonsLocal: [{ exterior: rectRing(30, 20), holes: [] }],
        heightCapM: 30,
        farMaxM2: 4000,
        floorHeightM: 3,
      },
    },
    {
      name: "osr synthetic plate 900",
      input: {
        plotAreaM2: 1000,
        envelopePolygonsLocal: [{ exterior: rectRing(30, 30), holes: [] }],
        heightCapM: 100,
        farMaxM2: 4000,
        floorHeightM: 3,
      },
    },
  ];

  for (const shape of SHAPES) {
    const envelope = shapeEnvelope(shape.ring, shape.edgeClasses);
    closeTo(envelope.areaM2, shape.expectedM2, TOL, `${shape.name} envelope area`);
    const plotAreaM2 = Math.abs(signedArea(shape.ring));
    cases.push({
      name: shape.name,
      input: {
        plotAreaM2,
        envelopePolygonsLocal: envelope.polygons,
        heightCapM: 30,
        farMaxM2: 4 * plotAreaM2,
        floorHeightM: 3,
      },
    });
  }

  for (const testCase of cases) {
    const { designA, designB } = generateDesigns(testCase.input);
    for (const [label, design] of [["A", designA], ["B", designB]]) {
      closeTo(
        design.plateM2 * design.floors,
        design.totalFloorAreaM2,
        TOL,
        `${testCase.name} design ${label} equation`,
      );
    }
  }
});

test("OSR fail synthetic plot 1000 plate 900 heightCap 100 FARcap 4000 floorHeight 3 manual design floors 4 total 3600 OSR required 270.000 available 100.000 permeable 135.000 status fail", () => {
  const designA = {
    id: "a",
    label: "Design A slab",
    footprintPolygon: { exterior: rectRing(30, 30), holes: [] },
    plateM2: 900,
    floors: 4,
    totalFloorAreaM2: 3600,
    heightM: 12,
    floorHeightM: 3,
    empty: false,
  };

  const rows = evaluateDesignChecklist(designA, {
    plotAreaM2: 1000,
    farMaxM2: 4000,
    roadWidthM: 15,
    heightCapM: 100,
    frontDistanceM: 3,
    sideDistanceM: 3,
    frontLayerOn: true,
    sideLayerOn: true,
  });
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.equal(byId.osr.status, "fail");
  assert.ok(byId.osr.detail.includes("270.000"), byId.osr.detail);
  assert.ok(byId.osr.detail.includes("100.000"), byId.osr.detail);
  assert.ok(byId.osr.detail.includes("135.000"), byId.osr.detail);
  assert.equal(byId["bangkok-open-space"].status, "fail");
  assert.ok(byId["bangkok-open-space"].detail.includes("300.000"), byId["bangkok-open-space"].detail);
});

test("height limiting synthetic plate 600 FARcap 4000 heightCap 10 floorHeight 3 Design A floors 3 height 9 height row pass", () => {
  const { designA } = generateDesigns({
    plotAreaM2: 1000,
    envelopePolygonsLocal: [{ exterior: rectRing(30, 20), holes: [] }],
    heightCapM: 10,
    farMaxM2: 4000,
    floorHeightM: 3,
  });
  assert.equal(designA.floors, 3);
  closeTo(designA.heightM, 9, TOL, "design A height");

  const rows = evaluateDesignChecklist(designA, {
    plotAreaM2: 1000,
    farMaxM2: 4000,
    roadWidthM: 15,
    heightCapM: 10,
    frontDistanceM: 3,
    sideDistanceM: 3,
    frontLayerOn: true,
    sideLayerOn: true,
  });
  const heightRow = rows.find((row) => row.id === "height");
  assert.equal(heightRow.status, "pass");
  assert.ok(heightRow.detail.includes("9.000"), heightRow.detail);
  assert.ok(heightRow.detail.includes("10.000"), heightRow.detail);
});

test("gate rows total 12000.000 road 15 not-assessed, total 3600.000 road 15 gate does not apply pass, total 12000.000 road 30 pass by assumption", () => {
  const bigDesign = {
    id: "a",
    label: "Design A slab",
    footprintPolygon: { exterior: rectRing(30, 20), holes: [] },
    plateM2: 600,
    floors: 20,
    totalFloorAreaM2: 12000,
    heightM: 60,
    floorHeightM: 3,
    empty: false,
  };
  const baseContext = {
    plotAreaM2: 3000,
    farMaxM2: 12000,
    heightCapM: 100,
    frontDistanceM: 2,
    sideDistanceM: 3,
    frontLayerOn: true,
    sideLayerOn: true,
  };

  const road15 = evaluateDesignChecklist(bigDesign, { ...baseContext, roadWidthM: 15 });
  const gate15 = road15.find((row) => row.id === "large-condo-gate");
  assert.equal(gate15.status, "not-assessed");
  assert.ok(gate15.detail.includes("12000.000"), gate15.detail);
  assert.ok(gate15.detail.includes("MR56 clause 12(11)"), gate15.detail);
  assert.ok(gate15.detail.includes("No transit input"), gate15.detail);

  const smallDesign = { ...bigDesign, floors: 6, totalFloorAreaM2: 3600, heightM: 18 };
  const smallRows = evaluateDesignChecklist(smallDesign, { ...baseContext, roadWidthM: 15 });
  const gateSmall = smallRows.find((row) => row.id === "large-condo-gate");
  assert.equal(gateSmall.status, "pass");
  assert.ok(gateSmall.detail.includes("3600.000"), gateSmall.detail);
  assert.ok(gateSmall.detail.includes("gate does not apply at this total"), gateSmall.detail);

  const road30 = evaluateDesignChecklist(bigDesign, { ...baseContext, roadWidthM: 30 });
  const gate30 = road30.find((row) => row.id === "large-condo-gate");
  assert.equal(gate30.status, "pass");
  assert.ok(gate30.detail.includes("Assumption"), gate30.detail);
  assert.ok(gate30.detail.includes("road width input is used as a right-of-way proxy"), gate30.detail);
});

test("empty envelope returns both designs empty true floors 0 total 0 height 0 with no throw and far and height rows info no footprint", () => {
  const { designA, designB } = generateDesigns({
    plotAreaM2: 1000,
    envelopePolygonsLocal: [],
    heightCapM: 30,
    farMaxM2: 4000,
    floorHeightM: 3,
  });
  for (const design of [designA, designB]) {
    assert.equal(design.empty, true);
    assert.equal(design.floors, 0);
    closeTo(design.totalFloorAreaM2, 0, TOL, "empty total");
    closeTo(design.heightM, 0, TOL, "empty height");
    closeTo(design.plateM2, 0, TOL, "empty plate");
  }

  const rows = evaluateDesignChecklist(designA, {
    plotAreaM2: 1000,
    farMaxM2: 4000,
    roadWidthM: 15,
    heightCapM: 30,
    frontDistanceM: 3,
    sideDistanceM: 3,
    frontLayerOn: true,
    sideLayerOn: true,
  });
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.equal(byId.far.status, "info");
  assert.ok(byId.far.detail.includes("No footprint exists"), byId.far.detail);
  assert.equal(byId.height.status, "info");
  assert.ok(byId.height.detail.includes("No footprint exists"), byId.height.detail);
});

test("design B empty when compact tower inset 3 on envelope 5 by 5 area 25 leaves nothing", () => {
  const { designA, designB } = generateDesigns({
    plotAreaM2: 100,
    envelopePolygonsLocal: [{ exterior: rectRing(5, 5), holes: [] }],
    heightCapM: 30,
    farMaxM2: 400,
    floorHeightM: 3,
  });
  closeTo(designA.plateM2, 25, TOL, "design A plate");
  assert.equal(designB.empty, true);
  assert.equal(designB.floors, 0);
  closeTo(designB.totalFloorAreaM2, 0, TOL, "design B total");
});

test("S4 resize Design A plate 900 shrinks until OSR and Bangkok open pass plot 1000 heightCap 100 FARcap 4000", () => {
  const { designA } = generateDesigns({
    plotAreaM2: 1000,
    envelopePolygonsLocal: [{ exterior: rectRing(30, 30), holes: [] }],
    heightCapM: 100,
    farMaxM2: 4000,
    floorHeightM: 3,
  });
  assert.ok(designA.plateM2 < 900, `design A plate ${designA.plateM2}`);
  closeTo(designA.plateM2 * designA.floors, designA.totalFloorAreaM2, TOL, "resized design A equation");
  const rows = evaluateDesignChecklist(designA, {
    plotAreaM2: 1000,
    farMaxM2: 4000,
    roadWidthM: 15,
    heightCapM: 100,
    frontDistanceM: 3,
    sideDistanceM: 3,
    frontLayerOn: true,
    sideLayerOn: true,
  });
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.equal(byId.osr.status, "pass");
  assert.equal(byId["bangkok-open-space"].status, "pass");
});

test("S3 holed envelope Design B plate equals Design A plate 324 and does not fill hole", () => {
  const { designA, designB } = generateDesigns({
    plotAreaM2: 900,
    envelopePolygonsLocal: [{
      exterior: rectRing(30, 30),
      holes: [[[3, 3], [27, 3], [27, 27], [3, 27]]],
    }],
    heightCapM: 30,
    farMaxM2: 3600,
    floorHeightM: 3,
  });
  closeTo(designA.plateM2, 324, TOL, "holed design A plate");
  closeTo(designB.plateM2, 324, TOL, "holed design B plate");
  assert.ok(designB.plateM2 <= designA.plateM2 + TOL, "design B plate exceeds design A plate");
});

test("S5 distinct plates plot 1225 envelope 30 by 40 heightCap 15 FARcap 4900 Design A plate 1200 floors 4 B plate 816 floors 5", () => {
  const { designA, designB } = generateDesigns({
    plotAreaM2: 1225,
    envelopePolygonsLocal: [{ exterior: rectRing(30, 40), holes: [] }],
    heightCapM: 15,
    farMaxM2: 4900,
    floorHeightM: 3,
  });
  closeTo(designA.plateM2, 1200, TOL, "S5 design A plate");
  assert.equal(designA.floors, 4);
  closeTo(designB.plateM2, 816, TOL, "S5 design B plate");
  assert.equal(designB.floors, 5);
  assert.ok(designA.plateM2 !== designB.plateM2, "design plates coincide");
});

test("S7 preview mode returns unshrunk A and B plates even when full mode shrinks", () => {
  const input = {
    plotAreaM2: 1000,
    envelopePolygonsLocal: [{ exterior: rectRing(30, 30), holes: [] }],
    heightCapM: 100,
    farMaxM2: 4000,
    floorHeightM: 3,
  };
  const full = generateDesigns(input);
  assert.ok(full.designA.plateM2 < 900, `full design A plate ${full.designA.plateM2}`);
  const preview = generateDesigns(input, { preview: true });
  closeTo(preview.designA.plateM2, 900, TOL, "preview design A plate");
  closeTo(preview.designB.plateM2, 900, TOL, "preview design B plate");
});

test("S6 holed shrink synthetic exterior 30 by 30 hole 2 by 2 at offset 14 shrinks A to scaled exterior with hole unchanged and both open rows pass", () => {
  const hole = [[[14, 14], [16, 14], [16, 16], [14, 16]]];
  const { designA, designB } = generateDesigns({
    plotAreaM2: 900,
    envelopePolygonsLocal: [{ exterior: rectRing(30, 30), holes: hole }],
    heightCapM: 100,
    farMaxM2: 4000,
    floorHeightM: 3,
  });
  closeTo(designB.plateM2, 896, TOL, "holed synthetic design B plate");
  assert.ok(designA.plateM2 < 896, `design A plate ${designA.plateM2}`);
  closeTo(designA.plateM2, 572, TOL, "holed synthetic design A plate");
  assert.deepEqual(designA.footprintPolygon.holes, hole);
  const boundsA = ringBounds(designA.footprintPolygon.exterior);
  closeTo(boundsA.minX, 3, TOL, "design A minX");
  closeTo(boundsA.maxX, 27, TOL, "design A maxX");
  const rows = evaluateDesignChecklist(designA, {
    plotAreaM2: 900,
    farMaxM2: 4000,
    roadWidthM: 15,
    heightCapM: 100,
    frontDistanceM: 3,
    sideDistanceM: 3,
    frontLayerOn: true,
    sideLayerOn: true,
  });
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.equal(byId.osr.status, "pass");
  assert.equal(byId["bangkok-open-space"].status, "pass");
  const legendB = designLegendText("b", { designA, designB });
  assert.ok(legendB.includes("Tower inset unavailable for holed envelope"), legendB);
  assert.ok(legendB.includes("un-inset envelope"), legendB);
});

test("S7 holed shrink validator accepts scaled rect and rejects crossing triangle", () => {
  const original = {
    exterior: rectRing(30, 30),
    holes: [[[14, 14], [16, 14], [16, 16], [14, 16]]],
  };
  assert.equal(isValidHoledShrinkCandidate([[3, 3], [27, 3], [27, 27], [3, 27]], original), true);
  assert.equal(isValidHoledShrinkCandidate([[0, 20], [20, 13], [2, 2]], original), false);
});

test("S6 legend helper holed identical B says tower inset unavailable, non-holed B says inset 3 m", () => {
  const holed = generateDesigns({
    plotAreaM2: 900,
    envelopePolygonsLocal: [{
      exterior: rectRing(30, 30),
      holes: [[[3, 3], [27, 3], [27, 27], [3, 27]]],
    }],
    heightCapM: 30,
    farMaxM2: 3600,
    floorHeightM: 3,
  });
  assert.ok(
    designLegendText("b", holed).includes("Tower inset unavailable for holed envelope"),
    designLegendText("b", holed),
  );
  const plain = generateDesigns({
    plotAreaM2: 1000,
    envelopePolygonsLocal: [{ exterior: rectRing(30, 20), holes: [] }],
    heightCapM: 30,
    farMaxM2: 4000,
    floorHeightM: 3,
  });
  assert.ok(designLegendText("b", plain).includes("Tower — inset 3 m"), designLegendText("b", plain));
  assert.ok(designLegendText("a", plain).includes("Slab — full envelope"), designLegendText("a", plain));
});
