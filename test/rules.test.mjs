import assert from "node:assert/strict";
import test from "node:test";
import { inset } from "../src/envelope.mjs";
import {
  bindingCutLabelData,
  evaluateChecklist,
  farAlignmentSegments,
  frontSetbackForRoad,
  getStagedState,
  proxyDistances,
  uniformHeightCapM,
} from "../src/rules.mjs";

const TOL = 0.001;

function closeTo(actual, expected, tolerance, message) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: got ${actual}, expected ${expected} within ${tolerance}`);
}

test("clause 50 band edges width 5.9=3.050 6=3.000 9.9=1.050 10=1.000 15=1.500 20=2.000 20.1=2.000", () => {
  const cases = [
    [5.9, 3.05, 6, "under 10"],
    [6, 3.0, 6, "under 10"],
    [9.9, 1.05, 6, "under 10"],
    [10, 1.0, null, "10 to 20"],
    [15, 1.5, null, "10 to 20"],
    [20, 2.0, null, "10 to 20"],
    [20.1, 2.0, null, "over 20"],
  ];
  for (const [width, fromBoundary, fromCentreline, bandText] of cases) {
    const result = frontSetbackForRoad(width);
    closeTo(result.fromBoundaryM, fromBoundary, TOL, `width ${width} fromBoundaryM`);
    assert.equal(result.fromCentrelineM, fromCentreline, `width ${width} fromCentrelineM`);
    assert.ok(result.bandLabel.includes(bandText), `width ${width} bandLabel ${result.bandLabel} includes ${bandText}`);
  }
});

test("proxy thresholds probe 9 openings 2 around 1, 9.1 openings 3 around 1, 15 openings 3 around 1, 15.1 openings 3 around 2", () => {
  assert.deepEqual(proxyDistances(9), { openingsM: 2, aroundM: 1 });
  assert.deepEqual(proxyDistances(9.1), { openingsM: 3, aroundM: 1 });
  assert.deepEqual(proxyDistances(15), { openingsM: 3, aroundM: 1 });
  assert.deepEqual(proxyDistances(15.1), { openingsM: 3, aroundM: 2 });
  assert.deepEqual(proxyDistances(24), { openingsM: 3, aroundM: 2 });
});

test("checklist hand values plot 1000 envelope 400 FARcap 4000 OSRrequired 300.000 BMArequired 300.000 available 600 heightcap 30", () => {
  const rows = evaluateChecklist({
    plotAreaM2: 1000,
    envelopeAreaM2: 400,
    roadWidthM: 15,
    probeHeightM: 24,
    activeLayers: { front: true, openings: true, around: true, height: true },
    farSegments: [[[0, -10], [40, -10]]],
    envelopeSamplePoints: [[20, 5]],
  });
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));

  assert.equal(byId["far-cap"].status, "info");
  assert.ok(byId["far-cap"].detail.includes("4000.000"), byId["far-cap"].detail);
  assert.ok(byId["far-cap"].detail.includes("MR56 clause 12(1)"), byId["far-cap"].detail);

  assert.equal(byId["osr"].status, "pass");
  assert.ok(byId["osr"].detail.includes("300.000"), byId["osr"].detail);
  assert.ok(byId["osr"].detail.includes("600.000"), byId["osr"].detail);
  assert.ok(byId["osr"].detail.includes("150.000"), byId["osr"].detail);
  assert.ok(byId["osr"].detail.includes("MR56 clause 12(2)"), byId["osr"].detail);

  assert.equal(byId["bangkok-open-space"].status, "pass");
  assert.ok(byId["bangkok-open-space"].detail.includes("300.000"), byId["bangkok-open-space"].detail);
  assert.ok(byId["bangkok-open-space"].detail.includes("clause 52(1)"), byId["bangkok-open-space"].detail);

  assert.equal(byId["front-setback"].status, "pass");
  assert.ok(byId["front-setback"].detail.includes("1.500"), byId["front-setback"].detail);
  assert.ok(byId["front-setback"].detail.includes("clause 50"), byId["front-setback"].detail);

  assert.equal(byId["side-rear-proxy"].status, "pass");
  assert.ok(byId["side-rear-proxy"].detail.includes("3.000"), byId["side-rear-proxy"].detail);
  assert.ok(byId["side-rear-proxy"].detail.includes("clause 54"), byId["side-rear-proxy"].detail);
  assert.ok(byId["side-rear-proxy"].detail.includes("clause 55"), byId["side-rear-proxy"].detail);

  assert.equal(byId["height"].status, "pass");
  assert.ok(byId["height"].detail.includes("30.000"), byId["height"].detail);
  assert.ok(byId["height"].detail.includes("24.000"), byId["height"].detail);
  assert.ok(byId["height"].detail.includes("clause 49"), byId["height"].detail);

  assert.equal(byId["large-condo-gate"].status, "info");
  assert.ok(byId["large-condo-gate"].detail.includes("MR56 clause 12(11)"), byId["large-condo-gate"].detail);
});

test("checklist hand fail values plot 1000 envelope 900 available 100 OSR and BMA fail, gate not-assessed at plot 3000 road 15", () => {
  const openRows = evaluateChecklist({
    plotAreaM2: 1000,
    envelopeAreaM2: 900,
    roadWidthM: 15,
    probeHeightM: 24,
    activeLayers: { front: true, openings: true, around: true, height: true },
    farSegments: [[[0, -10], [40, -10]]],
    envelopeSamplePoints: [[20, 5]],
  });
  const openById = Object.fromEntries(openRows.map((row) => [row.id, row]));
  assert.equal(openById["osr"].status, "fail");
  assert.ok(openById["osr"].detail.includes("100.000"), openById["osr"].detail);
  assert.equal(openById["bangkok-open-space"].status, "fail");

  const gateRows = evaluateChecklist({
    plotAreaM2: 3000,
    envelopeAreaM2: 400,
    roadWidthM: 15,
    probeHeightM: 24,
    activeLayers: { front: true, openings: true, around: true, height: true },
    farSegments: [[[0, -10], [40, -10]]],
    envelopeSamplePoints: [[20, 0]],
  });
  const gateById = Object.fromEntries(gateRows.map((row) => [row.id, row]));
  assert.equal(gateById["large-condo-gate"].status, "not-assessed");
  assert.ok(gateById["large-condo-gate"].detail.includes("12000.000"), gateById["large-condo-gate"].detail);
  assert.equal(gateById["height"].status, "fail");
  assert.ok(gateById["height"].detail.includes("20.000"), gateById["height"].detail);
});

test("checklist toggles off and no frontage give off and not-assessed statuses", () => {
  const rows = evaluateChecklist({
    plotAreaM2: 1000,
    envelopeAreaM2: 400,
    roadWidthM: 30,
    probeHeightM: 24,
    activeLayers: { front: false, openings: false, around: false, height: true },
    farSegments: [],
    envelopeSamplePoints: [],
  });
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.equal(byId["front-setback"].status, "off");
  assert.equal(byId["side-rear-proxy"].status, "off");
  assert.equal(byId["height"].status, "not-assessed");
  assert.ok(byId["height"].detail.includes("No frontage marked"), byId["height"].detail);
});

test("large condo gate at road 30 uses road width as right-of-way proxy assumption", () => {
  const rows = evaluateChecklist({
    plotAreaM2: 3000,
    envelopeAreaM2: 400,
    roadWidthM: 30,
    probeHeightM: 24,
    activeLayers: { front: true, openings: true, around: true, height: true },
    farSegments: [[[0, -30], [40, -30]]],
    envelopeSamplePoints: [[20, 5]],
  });
  const gate = rows.find((row) => row.id === "large-condo-gate");
  assert.equal(gate.status, "pass");
  assert.ok(gate.detail.includes("Assumption"), gate.detail);
  assert.ok(gate.detail.includes("road width input as a right-of-way proxy"), gate.detail);
});

test("height cap unit front (0,0)-(40,0) road 10 far y=-10 samples (20,5) and (20,25) cap 2*15=30", () => {
  const farSegments = farAlignmentSegments([[[0, 0], [40, 0]]], 10, [[0, -1]]);
  assert.deepEqual(farSegments, [[[0, -10], [40, -10]]]);
  closeTo(uniformHeightCapM([[20, 5], [20, 25]], farSegments), 30, TOL, "uniform cap");
  assert.equal(uniformHeightCapM([], farSegments), 0);
});

test("kernel heightMask rectangle 40 by 30 far line y=-10 minDistance 20 keeps y at least 10", () => {
  const ring = [[0, 0], [40, 0], [40, 30], [0, 30]];
  const classes = ["front", "side", "side", "side"];
  const spec = { frontM: 0, sideM: 0, rearM: 0 };
  const withoutMask = inset(ring, spec, classes, { stepM: 0.5 });
  const withMask = inset(ring, spec, classes, {
    stepM: 0.5,
    heightMask: { segmentsLocal: [[[0, -10], [40, -10]]], minDistanceM: 20 },
  });
  console.log(`kernel heightMask noMaskAreaM2=${withoutMask.areaM2} withMaskAreaM2=${withMask.areaM2}`);
  assert.ok(withMask.areaM2 < withoutMask.areaM2, `withMask ${withMask.areaM2} < noMask ${withoutMask.areaM2}`);
  assert.ok(withMask.areaM2 > 0, `withMask ${withMask.areaM2} > 0`);
  closeTo(withoutMask.areaM2, 1200, TOL, "no mask area");
  closeTo(withMask.areaM2, 800, TOL, "with mask area");
});

test("bindingCutLabelData picks Height overall withAll 1000 withoutFront 1100 withoutSide 1200 withoutHeight 1500 delta 500.0", () => {
  const result = bindingCutLabelData({
    areaWithAllM2: 1000,
    areaWithoutFrontM2: 1100,
    areaWithoutSideM2: 1200,
    areaWithoutHeightM2: 1500,
    frontCutM: 1,
    heightCutM: 2,
    hasClosedPlot: true,
    frontEdgeCount: 1,
  });
  assert.equal(result.overallName, "Height feasibility clause 49");
  assert.equal(result.overallDeltaM2, 500);
  assert.ok(result.text.includes("Height feasibility clause 49"), result.text);
  assert.ok(result.text.includes("500.0"), result.text);
  assert.ok(result.text.includes("governing height cut 2.000 m"), result.text);
});

test("bindingCutLabelData picks Side proxy overall withAll 1000 withoutFront 1100 withoutSide 1600 withoutHeight 1200 delta 600.0 sideCut 3.000", () => {
  const result = bindingCutLabelData({
    areaWithAllM2: 1000,
    areaWithoutFrontM2: 1100,
    areaWithoutSideM2: 1600,
    areaWithoutHeightM2: 1200,
    frontCutM: 1,
    heightCutM: 0.5,
    sideCutM: 3,
    hasClosedPlot: true,
    frontEdgeCount: 1,
  });
  assert.equal(result.overallName, "Side and rear proxy clauses 54 and 55");
  assert.equal(result.overallDeltaM2, 600);
  assert.ok(result.text.includes("Side and rear proxy clauses 54 and 55"), result.text);
  assert.ok(result.text.includes("600.0"), result.text);
  assert.ok(result.text.includes("governing side and rear distance 3.000 m"), result.text);
});

test("bindingCutLabelData picks Front overall withAll 1000 withoutFront 1400 withoutSide 1100 withoutHeight 1200 delta 400.0", () => {
  const result = bindingCutLabelData({
    areaWithAllM2: 1000,
    areaWithoutFrontM2: 1400,
    areaWithoutSideM2: 1100,
    areaWithoutHeightM2: 1200,
    frontCutM: 2,
    heightCutM: 0,
    hasClosedPlot: true,
    frontEdgeCount: 1,
  });
  assert.equal(result.overallName, "Front setback clause 50");
  assert.equal(result.overallDeltaM2, 400);
  assert.ok(result.text.includes("Front setback clause 50"), result.text);
  assert.ok(result.text.includes("400.0"), result.text);
  assert.ok(result.text.includes("governing front cut 2.000 m"), result.text);
});

test("bindingCutLabelData all zero deltas at 800 returns no active layer cuts wording", () => {
  const result = bindingCutLabelData({
    areaWithAllM2: 800,
    areaWithoutFrontM2: 800,
    areaWithoutSideM2: 800,
    areaWithoutHeightM2: 800,
    frontCutM: 1,
    heightCutM: 0,
    hasClosedPlot: true,
    frontEdgeCount: 1,
  });
  assert.equal(result.overallName, null);
  assert.equal(result.overallDeltaM2, 0);
  assert.ok(result.text.includes("no active layer cuts the envelope in this state"), result.text);
});

test("bindingCutLabelData no closed plot returns not assessed wording", () => {
  const result = bindingCutLabelData({
    areaWithAllM2: 1000,
    areaWithoutFrontM2: 1100,
    areaWithoutSideM2: 1200,
    areaWithoutHeightM2: 1500,
    frontCutM: 1,
    heightCutM: 2,
    hasClosedPlot: false,
    frontEdgeCount: 1,
  });
  assert.equal(result.overallName, null);
  assert.ok(result.text.includes("binding not assessed until frontage is marked"), result.text);
});

test("bindingCutLabelData frontEdgeCount 0 returns not assessed wording", () => {
  const result = bindingCutLabelData({
    areaWithAllM2: 1000,
    areaWithoutFrontM2: 1100,
    areaWithoutSideM2: 1200,
    areaWithoutHeightM2: 1500,
    frontCutM: 1,
    heightCutM: 2,
    hasClosedPlot: true,
    frontEdgeCount: 0,
  });
  assert.equal(result.overallName, null);
  assert.ok(result.text.includes("binding not assessed until frontage is marked"), result.text);
});

test("bindingCutLabelData frontage governing front 1.000 height cut 2.000 gives Height", () => {
  const result = bindingCutLabelData({
    areaWithAllM2: 1000,
    areaWithoutFrontM2: 1100,
    areaWithoutSideM2: 1200,
    areaWithoutHeightM2: 1500,
    frontCutM: 1,
    heightCutM: 2,
    hasClosedPlot: true,
    frontEdgeCount: 1,
  });
  assert.equal(result.frontageGoverning, "Height");
  const frontagePart = result.text.split("Frontage governing cut:")[1] ?? "";
  assert.ok(frontagePart.includes("Height"), result.text);
  assert.ok(result.text.includes("1.000"), result.text);
  assert.ok(result.text.includes("2.000"), result.text);
});

test("bindingCutLabelData frontage governing front 2.000 height cut 0.000 gives Front", () => {
  const result = bindingCutLabelData({
    areaWithAllM2: 1000,
    areaWithoutFrontM2: 1400,
    areaWithoutSideM2: 1100,
    areaWithoutHeightM2: 1200,
    frontCutM: 2,
    heightCutM: 0,
    hasClosedPlot: true,
    frontEdgeCount: 1,
  });
  assert.equal(result.frontageGoverning, "Front");
  const frontagePart = result.text.split("Frontage governing cut:")[1] ?? "";
  assert.ok(frontagePart.includes("Front governs"), result.text);
  assert.ok(result.text.includes("2.000"), result.text);
  assert.ok(result.text.includes("0.000"), result.text);
});

test("bindingCutLabelData frontage governing front 2.000 height cut 2.000 gives equal wording", () => {
  const result = bindingCutLabelData({
    areaWithAllM2: 1000,
    areaWithoutFrontM2: 1100,
    areaWithoutSideM2: 1200,
    areaWithoutHeightM2: 1300,
    frontCutM: 2,
    heightCutM: 2,
    hasClosedPlot: true,
    frontEdgeCount: 1,
  });
  assert.equal(result.frontageGoverning, "Equal");
  assert.ok(result.text.includes("are equal"), result.text);
  assert.ok(result.text.includes("2.000"), result.text);
});

test("staged state load drawing close and frontage gates", () => {
  const load = getStagedState({ vertexCount: 0, closed: false, frontCount: 0 });
  assert.deepEqual(load.steps, { draw: "current", close: "locked", frontage: "locked", law: "locked" });
  assert.equal(load.roadEnabled, false);
  assert.equal(load.roadReason, "Mark frontage first");
  assert.equal(load.probeEnabled, false);
  assert.equal(load.probeReason, "Close the plot first");
  assert.equal(load.sideGapsEnabled, false);
  assert.equal(load.sideGapsReason, "Close the plot first");
  assert.equal(load.heightEnabled, false);
  assert.equal(load.heightReason, "Mark frontage first");

  const two = getStagedState({ vertexCount: 2, closed: false, frontCount: 0 });
  assert.deepEqual(two.steps, { draw: "current", close: "locked", frontage: "locked", law: "locked" });

  const three = getStagedState({ vertexCount: 3, closed: false, frontCount: 0 });
  assert.deepEqual(three.steps, { draw: "current", close: "current", frontage: "locked", law: "locked" });
  assert.equal(three.probeEnabled, false);

  const closedNoFront = getStagedState({ vertexCount: 3, closed: true, frontCount: 0 });
  assert.deepEqual(closedNoFront.steps, { draw: "done", close: "done", frontage: "current", law: "locked" });
  assert.equal(closedNoFront.roadEnabled, false);
  assert.equal(closedNoFront.probeEnabled, true);
  assert.equal(closedNoFront.probeReason, "");
  assert.equal(closedNoFront.sideGapsEnabled, true);
  assert.equal(closedNoFront.sideGapsReason, "");
  assert.equal(closedNoFront.heightEnabled, false);
  assert.equal(closedNoFront.heightReason, "Mark frontage first");

  const fronted = getStagedState({ vertexCount: 3, closed: true, frontCount: 1 });
  assert.deepEqual(fronted.steps, { draw: "done", close: "done", frontage: "done", law: "current" });
  assert.equal(fronted.roadEnabled, true);
  assert.equal(fronted.roadReason, "");
  assert.equal(fronted.heightEnabled, true);
  assert.equal(fronted.heightReason, "");
});

test("staged state front count without closed plot does not enable road or height", () => {
  const state = getStagedState({ vertexCount: 2, closed: false, frontCount: 1 });
  assert.equal(state.roadEnabled, false);
  assert.equal(state.roadReason, "Mark frontage first");
  assert.equal(state.heightEnabled, false);
  assert.equal(state.heightReason, "Mark frontage first");
  assert.notEqual(state.steps.frontage, "done");
  assert.equal(state.steps.frontage, "locked");
  assert.equal(state.steps.law, "locked");
  assert.equal(state.probeEnabled, false);
  assert.equal(state.sideGapsEnabled, false);
});
