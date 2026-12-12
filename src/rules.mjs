// Bangkok law numbers for zone ย.5 plots. This module is pure. It imports nothing.
// Working basis is Ministerial Regulation for the Bangkok Comprehensive Plan B.E. 2556 (MR56).
// The extension instrument for that working basis is unverified.

function pointSegmentDistance(px, py, segment) {
  const [[ax, ay], [bx, by]] = segment;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 1e-12) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function formatM(value) {
  return Number(value).toFixed(3);
}

function isOn(activeLayers, ...keys) {
  for (const key of keys) {
    if (activeLayers && activeLayers[key] !== undefined) return Boolean(activeLayers[key]);
  }
  return false;
}

export function frontSetbackForRoad(roadWidthM) {
  const width = Number(roadWidthM);
  if (width < 10) {
    const fromCentrelineM = 6;
    return {
      bandLabel: "Road width under 10 metres",
      fromCentrelineM,
      fromBoundaryM: Math.max(0, fromCentrelineM - width / 2),
    };
  }
  if (width <= 20) {
    return {
      bandLabel: "Road width 10 to 20 metres inclusive",
      fromCentrelineM: null,
      fromBoundaryM: width / 10,
    };
  }
  return {
    bandLabel: "Road width over 20 metres",
    fromCentrelineM: null,
    fromBoundaryM: 2,
  };
}

export function proxyDistances(probeHeightM) {
  const height = Number(probeHeightM);
  return {
    openingsM: height <= 9 ? 2 : 3,
    aroundM: height <= 15 ? 1 : 2,
  };
}

// Ownership. Main owns orientation. It derives one outward normal per marked front
// segment from the signed area of the local plot ring. This module owns offset arithmetic.
export function offsetSegment(segment, outwardNormal, distanceM) {
  const [[ax, ay], [bx, by]] = segment;
  const [nx, ny] = outwardNormal;
  const length = Math.hypot(nx, ny);
  if (!(length > 0)) throw new Error("outwardNormal must be a nonzero vector");
  const ux = nx / length;
  const uy = ny / length;
  const d = Number(distanceM);
  return [
    [ax + ux * d, ay + uy * d],
    [bx + ux * d, by + uy * d],
  ];
}

export function farAlignmentSegments(frontEdgeSegmentsLocal, roadWidthM, outwardNormalsLocal) {
  if (!Array.isArray(outwardNormalsLocal) || outwardNormalsLocal.length !== frontEdgeSegmentsLocal.length) {
    throw new Error("farAlignmentSegments needs one outward normal per front segment");
  }
  return frontEdgeSegmentsLocal.map((segment, i) => offsetSegment(segment, outwardNormalsLocal[i], roadWidthM));
}

export function uniformHeightCapM(samplePointsLocal, farSegments) {
  if (!Array.isArray(samplePointsLocal) || samplePointsLocal.length === 0) return 0;
  if (!Array.isArray(farSegments) || farSegments.length === 0) return 0;
  let minimum = Infinity;
  for (const [px, py] of samplePointsLocal) {
    for (const segment of farSegments) {
      minimum = Math.min(minimum, pointSegmentDistance(Number(px), Number(py), segment));
    }
  }
  return 2 * minimum;
}

export function bindingCutLabelData(input) {
  const areaWithAllM2 = Number(input?.areaWithAllM2 ?? 0);
  const frontCutM = Number(input?.frontCutM ?? 0);
  const heightCutM = Number(input?.heightCutM ?? 0);
  const sideCutM = input?.sideCutM === undefined ? null : Number(input.sideCutM);
  const hasClosedPlot = Boolean(input?.hasClosedPlot);
  const frontEdgeCount = Number(input?.frontEdgeCount ?? 0);

  let frontageGoverning = null;
  if (heightCutM > frontCutM) frontageGoverning = "Height";
  else if (frontCutM > heightCutM) frontageGoverning = "Front";
  else frontageGoverning = "Equal";

  let frontageText;
  if (frontageGoverning === "Height") {
    frontageText = `Frontage governing cut: Height governs. Front cut ${formatM(frontCutM)} m, height cut ${formatM(heightCutM)} m.`;
  } else if (frontageGoverning === "Front") {
    frontageText = `Frontage governing cut: Front governs. Front cut ${formatM(frontCutM)} m, height cut ${formatM(heightCutM)} m.`;
  } else {
    frontageText = `Frontage governing cut: equal. Front cut ${formatM(frontCutM)} m and height cut ${formatM(heightCutM)} m are equal.`;
  }

  if (!hasClosedPlot || frontEdgeCount === 0) {
    return {
      overallName: null,
      overallDeltaM2: 0,
      frontageGoverning: null,
      text: `Binding cut: binding not assessed until frontage is marked. Front cut ${formatM(frontCutM)} m, height cut ${formatM(heightCutM)} m.`,
    };
  }

  const candidates = [
    {
      overallName: "Front setback clause 50",
      deltaM2: Number(input?.areaWithoutFrontM2 ?? 0) - areaWithAllM2,
      governingText: `, governing front cut ${formatM(frontCutM)} m`,
    },
    {
      overallName: "Side and rear proxy clauses 54 and 55",
      deltaM2: Number(input?.areaWithoutSideM2 ?? 0) - areaWithAllM2,
      governingText: sideCutM === null ? "" : `, governing side and rear distance ${formatM(sideCutM)} m`,
    },
    {
      overallName: "Height feasibility clause 49",
      deltaM2: Number(input?.areaWithoutHeightM2 ?? 0) - areaWithAllM2,
      governingText: `, governing height cut ${formatM(heightCutM)} m`,
    },
  ];
  const winner = candidates.reduce((best, candidate) => (candidate.deltaM2 > best.deltaM2 ? candidate : best));

  if (!(winner.deltaM2 > 0)) {
    return {
      overallName: null,
      overallDeltaM2: 0,
      frontageGoverning,
      text: `Binding cut. Overall: no active layer cuts the envelope in this state. ${frontageText}`,
    };
  }

  return {
    overallName: winner.overallName,
    overallDeltaM2: winner.deltaM2,
    frontageGoverning,
    text: `Binding cut. Overall: ${winner.overallName} cuts most by ${winner.deltaM2.toFixed(1)} m2${winner.governingText}. ${frontageText}`,
  };
}

export function evaluateChecklist(input) {
  const plotAreaM2 = Number(input.plotAreaM2 ?? 0);
  const envelopeAreaM2 = Number(input.envelopeAreaM2 ?? 0);
  const roadWidthM = Number(input.roadWidthM ?? 0);
  const probeHeightM = Number(input.probeHeightM ?? 0);
  const activeLayers = input.activeLayers ?? {};
  const farSegments = input.farSegments ?? [];
  const samplePoints = input.envelopeSamplePoints ?? [];

  const farCapAreaM2 = 4 * plotAreaM2;
  const osrRequiredM2 = 0.075 * farCapAreaM2;
  const osrPermeableRequiredM2 = 0.5 * osrRequiredM2;
  const bangkokOpenRequiredM2 = 0.3 * plotAreaM2;
  const availableOpenProxyM2 = plotAreaM2 - envelopeAreaM2;

  const frontBand = frontSetbackForRoad(roadWidthM);
  const proxies = proxyDistances(probeHeightM);
  const heightCapM = uniformHeightCapM(samplePoints, farSegments);

  const frontOn = isOn(activeLayers, "front", "layer-front");
  const openingsOn = isOn(activeLayers, "openings", "layer-openings");
  const aroundOn = isOn(activeLayers, "around", "layer-around");
  const heightOn = isOn(activeLayers, "height", "layer-height");

  const activeProxyValues = [];
  if (openingsOn) activeProxyValues.push(proxies.openingsM);
  if (aroundOn) activeProxyValues.push(proxies.aroundM);
  const governingProxyM = activeProxyValues.length ? Math.max(...activeProxyValues) : 0;

  let heightRow;
  if (!heightOn) {
    heightRow = {
      id: "height",
      label: "Height cap",
      detail: `MR BMA clause 49. Uniform height cap ${formatM(heightCapM)} m. Probe height ${formatM(probeHeightM)} m. Simplified conservative model, not a surveyed permit calculation.`,
      status: "off",
    };
  } else if (!farSegments.length || !samplePoints.length) {
    heightRow = {
      id: "height",
      label: "Height cap",
      detail: `MR BMA clause 49. No frontage marked, so no far alignment exists in this simplified conservative model. Probe height ${formatM(probeHeightM)} m.`,
      status: "not-assessed",
    };
  } else {
    heightRow = {
      id: "height",
      label: "Height cap",
      detail: `MR BMA clause 49. Uniform height cap ${formatM(heightCapM)} m. Probe height ${formatM(probeHeightM)} m. Simplified conservative model, not a surveyed permit calculation.`,
      status: probeHeightM <= heightCapM ? "pass" : "fail",
    };
  }

  let gateRow;
  if (farCapAreaM2 > 10000 && roadWidthM < 30) {
    gateRow = {
      id: "large-condo-gate",
      label: "Large condo gate",
      detail: `MR56 clause 12(11). FAR cap area ${formatM(farCapAreaM2)} m2 exceeds 10000 m2. Road width input ${formatM(roadWidthM)} m is under 30 m. Collective residential over 10000 m2 needs road right of way at least 30 metres or transit within 500 metres. No transit input exists in this step.`,
      status: "not-assessed",
    };
  } else if (farCapAreaM2 > 10000 && roadWidthM >= 30) {
    gateRow = {
      id: "large-condo-gate",
      label: "Large condo gate",
      detail: `MR56 clause 12(11). FAR cap area ${formatM(farCapAreaM2)} m2 exceeds 10000 m2. Road width input ${formatM(roadWidthM)} m is at least 30 m. Assumption: gate text uses the road width input as a right-of-way proxy.`,
      status: "pass",
    };
  } else {
    gateRow = {
      id: "large-condo-gate",
      label: "Large condo gate",
      detail: `MR56 clause 12(11). FAR cap area ${formatM(farCapAreaM2)} m2 does not exceed 10000 m2. The large condo gate for collective residential over 10000 m2 is not triggered at the FAR cap in this step.`,
      status: "info",
    };
  }

  return [
    {
      id: "far-cap",
      label: "FAR cap",
      detail: `MR56 clause 12(1). FAR maximum 4 to 1. Maximum total floor area ${formatM(farCapAreaM2)} m2 equals 4 times plot area ${formatM(plotAreaM2)} m2. No proposal exists in this step.`,
      status: "info",
    },
    {
      id: "osr",
      label: "Open space ratio",
      detail: `MR56 clause 12(2). OSR minimum 7.5 percent. Required open area at FAR cap ${formatM(osrRequiredM2)} m2. Available open proxy ${formatM(availableOpenProxyM2)} m2 equals plot area minus envelope area. Permeable required ${formatM(osrPermeableRequiredM2)} m2 equals 50 percent of required open area. Ratio must not fall below the building control minimum uncovered criterion.`,
      status: availableOpenProxyM2 >= osrRequiredM2 ? "pass" : "fail",
    },
    {
      id: "bangkok-open-space",
      label: "Bangkok open space",
      detail: `Bangkok Ordinance clause 52(1). Residential open space required ${formatM(bangkokOpenRequiredM2)} m2 equals 30 percent of land area. Available open proxy ${formatM(availableOpenProxyM2)} m2 equals plot area minus envelope area. Note: MR55 largest floor denominator conflict is unresolved in this step.`,
      status: availableOpenProxyM2 >= bangkokOpenRequiredM2 ? "pass" : "fail",
    },
    {
      id: "front-setback",
      label: "Front setback",
      detail: frontOn
        ? `Bangkok Building Control Ordinance clause 50. ${frontBand.bandLabel}. From road boundary ${formatM(frontBand.fromBoundaryM)} m behind the plot front boundary. Road width input ${formatM(roadWidthM)} m.`
        : `Bangkok Building Control Ordinance clause 50. ${frontBand.bandLabel}. From road boundary ${formatM(frontBand.fromBoundaryM)} m behind the plot front boundary. Road width input ${formatM(roadWidthM)} m. Layer toggled off.`,
      status: frontOn ? "pass" : "off",
    },
    {
      id: "side-rear-proxy",
      label: "Side and rear proxy",
      detail: openingsOn || aroundOn
        ? `Bangkok Ordinance clause 54 and clause 55 proxy. Openings distance ${formatM(proxies.openingsM)} m. Around distance ${formatM(proxies.aroundM)} m. Governing side and rear distance ${formatM(governingProxyM)} m is the max of active proxy layers. No generic rear setback is modeled.`
        : `Bangkok Ordinance clause 54 and clause 55 proxy. Openings distance ${formatM(proxies.openingsM)} m. Around distance ${formatM(proxies.aroundM)} m. Governing side and rear distance ${formatM(governingProxyM)} m. Layers toggled off. No generic rear setback is modeled.`,
      status: openingsOn || aroundOn ? "pass" : "off",
    },
    heightRow,
    gateRow,
  ];
}

export function getStagedState({ vertexCount, closed, frontCount } = {}) {
  const count = Number(vertexCount ?? 0);
  const isClosed = Boolean(closed);
  const fronts = isClosed ? Number(frontCount ?? 0) : 0;
  const roadEnabled = fronts > 0;
  const probeEnabled = isClosed;
  const sideGapsEnabled = isClosed;
  const heightEnabled = fronts > 0;
  return {
    steps: {
      draw: isClosed ? "done" : "current",
      close: isClosed ? "done" : count >= 3 ? "current" : "locked",
      frontage: fronts > 0 ? "done" : isClosed ? "current" : "locked",
      law: fronts > 0 ? "current" : "locked",
    },
    roadEnabled,
    roadReason: roadEnabled ? "" : "Mark frontage first",
    probeEnabled,
    probeReason: probeEnabled ? "" : "Close the plot first",
    sideGapsEnabled,
    sideGapsReason: sideGapsEnabled ? "" : "Close the plot first",
    heightEnabled,
    heightReason: heightEnabled ? "" : "Mark frontage first",
  };
}
