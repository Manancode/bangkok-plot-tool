import { inset } from "./envelope.mjs";

export const COMPACT_TOWER_INSET_M = 3;

function round3(value) {
  const rounded = Number(Number(value).toFixed(3));
  return rounded === 0 ? 0 : rounded;
}

function formatM(value) {
  return Number(value).toFixed(3);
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

function polygonNetAreaM2(polygon) {
  if (!polygon || !Array.isArray(polygon.exterior) || polygon.exterior.length < 3) return 0;
  let area = Math.abs(signedArea(polygon.exterior));
  for (const hole of polygon.holes ?? []) {
    if (Array.isArray(hole) && hole.length >= 3) area -= Math.abs(signedArea(hole));
  }
  return area;
}

function clonePolygon(polygon) {
  if (!polygon) return null;
  return {
    exterior: polygon.exterior.map(([x, y]) => [Number(x), Number(y)]),
    holes: (polygon.holes ?? []).map((hole) => hole.map(([x, y]) => [Number(x), Number(y)])),
  };
}

function largestPolygon(polygons) {
  let best = null;
  let bestArea = 0;
  for (const polygon of polygons ?? []) {
    const area = polygonNetAreaM2(polygon);
    if (area > bestArea) {
      best = polygon;
      bestArea = area;
    }
  }
  return best;
}

function designNumbers(plateAreaM2, input) {
  const plateM2 = round3(plateAreaM2);
  const farMaxM2 = Number(input?.farMaxM2 ?? 0);
  const heightCapM = Number(input?.heightCapM ?? 0);
  const floorHeightM = Number(input?.floorHeightM ?? 0);
  let floors = 0;
  if (plateM2 > 0 && farMaxM2 > 0 && heightCapM > 0 && floorHeightM > 0) {
    floors = Math.max(
      0,
      Math.min(Math.floor(farMaxM2 / plateM2), Math.floor(heightCapM / floorHeightM)),
    );
  }
  return {
    plateM2,
    floors,
    totalFloorAreaM2: round3(plateM2 * floors),
    heightM: round3(floors * floorHeightM),
  };
}

function passesOpenSpace(plateM2, totalFloorAreaM2, plotAreaM2) {
  if (!(plateM2 > 0 && totalFloorAreaM2 > 0 && plotAreaM2 > 0)) return false;
  const availableOpenM2 = plotAreaM2 - plateM2;
  return availableOpenM2 + 1e-9 >= 0.075 * totalFloorAreaM2 && availableOpenM2 + 1e-9 >= 0.3 * plotAreaM2;
}

function hasHoles(polygon) {
  return (polygon?.holes ?? []).some((hole) => Array.isArray(hole) && hole.length >= 3);
}

function makeDesign(id, label, footprintPolygon, input) {
  const footprint = clonePolygon(footprintPolygon);
  const { plateM2, floors, totalFloorAreaM2, heightM } = designNumbers(
    footprint ? polygonNetAreaM2(footprint) : 0,
    input,
  );
  const floorHeightM = Number(input?.floorHeightM ?? 0);
  return {
    id,
    label,
    footprintPolygon: footprint,
    plateM2,
    floors,
    totalFloorAreaM2,
    heightM,
    floorHeightM,
    empty: !footprint || plateM2 <= 0,
  };
}

export function generateDesigns(input) {
  const envelopePolygonsLocal = input?.envelopePolygonsLocal ?? [];
  const basePolygon = largestPolygon(envelopePolygonsLocal);
  const holed = hasHoles(basePolygon);

  let designBPolygon = null;
  if (basePolygon && holed) {
    designBPolygon = basePolygon;
  } else if (basePolygon && basePolygon.exterior.length >= 3) {
    const ring = basePolygon.exterior;
    const result = inset(
      ring,
      { frontM: COMPACT_TOWER_INSET_M, sideM: COMPACT_TOWER_INSET_M, rearM: COMPACT_TOWER_INSET_M },
      Array(ring.length).fill("side"),
      { stepM: 0.5 },
    );
    if (!result.empty && result.polygons.length > 0) {
      designBPolygon = largestPolygon(result.polygons);
    }
  }
  const designBPlateM2 = designBPolygon
    ? designNumbers(polygonNetAreaM2(designBPolygon), input).plateM2
    : null;

  let designAPolygon = basePolygon;
  if (basePolygon && !holed && basePolygon.exterior.length >= 3) {
    for (let extraM = 0; extraM <= COMPACT_TOWER_INSET_M + 1e-9; extraM += 0.5) {
      let candidate = basePolygon;
      if (extraM > 0) {
        const shrunk = inset(
          basePolygon.exterior,
          { frontM: extraM, sideM: extraM, rearM: extraM },
          Array(basePolygon.exterior.length).fill("side"),
          { stepM: 0.5 },
        );
        if (shrunk.empty || shrunk.polygons.length === 0) continue;
        candidate = largestPolygon(shrunk.polygons);
        if (!candidate) continue;
      }
      const numbers = designNumbers(polygonNetAreaM2(candidate), input);
      if (
        extraM >= COMPACT_TOWER_INSET_M - 1e-9
        && designBPlateM2 !== null
        && numbers.plateM2 === designBPlateM2
      ) {
        continue;
      }
      if (passesOpenSpace(numbers.plateM2, numbers.totalFloorAreaM2, Number(input?.plotAreaM2 ?? 0))) {
        designAPolygon = candidate;
        break;
      }
    }
  }

  return {
    designA: makeDesign("a", "Design A slab", designAPolygon, input ?? {}),
    designB: makeDesign("b", "Design B tower", designBPolygon, input ?? {}),
  };
}

export function evaluateDesignChecklist(design, context) {
  const plotAreaM2 = Number(context?.plotAreaM2 ?? 0);
  const farMaxM2 = Number(context?.farMaxM2 ?? 0);
  const roadWidthM = Number(context?.roadWidthM ?? 0);
  const heightCapM = Number(context?.heightCapM ?? 0);
  const frontDistanceM = Number(context?.frontDistanceM ?? 0);
  const sideDistanceM = Number(context?.sideDistanceM ?? 0);
  const frontLayerOn = Boolean(context?.frontLayerOn);
  const sideLayerOn = Boolean(context?.sideLayerOn);

  const plateM2 = Number(design?.plateM2 ?? 0);
  const floors = Number(design?.floors ?? 0);
  const totalFloorAreaM2 = Number(
    design?.totalFloorAreaM2 ?? design?.totalM2 ?? plateM2 * floors,
  );
  const heightM = Number(design?.heightM ?? 0);
  const floorHeightM = Number(design?.floorHeightM ?? 0);
  const empty = Boolean(design?.empty) || plateM2 <= 0;

  const osrRequiredM2 = 0.075 * totalFloorAreaM2;
  const osrPermeableRequiredM2 = 0.5 * osrRequiredM2;
  const bangkokRequiredM2 = 0.3 * plotAreaM2;
  const availableOpenProxyM2 = plotAreaM2 - plateM2;
  const floorHeightText = floorHeightM > 0
    ? `Floor height assumption ${formatM(floorHeightM)} m per floor.`
    : "Floor height is an assumption input.";

  let farRow;
  if (empty) {
    farRow = {
      id: "far",
      label: "FAR",
      detail: `MR56 clause 12(1). FAR maximum 4 to 1. Design total ${formatM(totalFloorAreaM2)} m2 against FAR maximum ${formatM(farMaxM2)} m2. No footprint exists.`,
      status: "info",
    };
  } else if (totalFloorAreaM2 > farMaxM2) {
    farRow = {
      id: "far",
      label: "FAR",
      detail: `MR56 clause 12(1). FAR maximum 4 to 1. Design total ${formatM(totalFloorAreaM2)} m2 exceeds FAR maximum ${formatM(farMaxM2)} m2. ${floors} floors at floor height assumption ${formatM(floorHeightM)} m per floor.`,
      status: "fail",
    };
  } else if (totalFloorAreaM2 > 0) {
    farRow = {
      id: "far",
      label: "FAR",
      detail: `MR56 clause 12(1). FAR maximum 4 to 1. Design total ${formatM(totalFloorAreaM2)} m2 against FAR maximum ${formatM(farMaxM2)} m2. ${floors} floors at floor height assumption ${formatM(floorHeightM)} m per floor.`,
      status: "pass",
    };
  } else {
    farRow = {
      id: "far",
      label: "FAR",
      detail: `MR56 clause 12(1). FAR maximum 4 to 1. Design total ${formatM(totalFloorAreaM2)} m2 against FAR maximum ${formatM(farMaxM2)} m2. No floor fits the FAR or height cap at the floor height assumption ${formatM(floorHeightM)} m per floor.`,
      status: "fail",
    };
  }

  let heightRow;
  if (empty) {
    heightRow = {
      id: "height",
      label: "Height",
      detail: `Clause 49 simplified conservative model, not a surveyed permit calculation. Design height ${formatM(heightM)} m against height cap ${formatM(heightCapM)} m. ${floorHeightText} No footprint exists.`,
      status: "info",
    };
  } else {
    heightRow = {
      id: "height",
      label: "Height",
      detail: `Clause 49 simplified conservative model, not a surveyed permit calculation. Design height ${formatM(heightM)} m against height cap ${formatM(heightCapM)} m. ${floorHeightText}`,
      status: heightM <= heightCapM ? "pass" : "fail",
    };
  }

  return [
    farRow,
    {
      id: "osr",
      label: "OSR",
      detail: `MR56 clause 12(2). OSR minimum 7.5 percent. Required open area ${formatM(osrRequiredM2)} m2 equals 0.075 times design total ${formatM(totalFloorAreaM2)} m2. Available open proxy ${formatM(availableOpenProxyM2)} m2 equals plot area ${formatM(plotAreaM2)} m2 minus design plate ${formatM(plateM2)} m2. Permeable required ${formatM(osrPermeableRequiredM2)} m2 equals 50 percent of required open area.${empty ? " No footprint exists." : ""}`,
      status: empty ? "info" : availableOpenProxyM2 >= osrRequiredM2 && totalFloorAreaM2 > 0 ? "pass" : "fail",
    },
    {
      id: "bangkok-open-space",
      label: "Bangkok open space",
      detail: `Bangkok Ordinance clause 52(1). Open space required ${formatM(bangkokRequiredM2)} m2 equals 30 percent of plot area ${formatM(plotAreaM2)} m2. Available open proxy ${formatM(availableOpenProxyM2)} m2 equals plot area minus design plate ${formatM(plateM2)} m2. Note: MR55 largest floor denominator conflict is unresolved in this step.${empty ? " No footprint exists." : ""}`,
      status: empty ? "info" : availableOpenProxyM2 >= bangkokRequiredM2 ? "pass" : "fail",
    },
    {
      id: "front-setback",
      label: "Front setback",
      detail: `Bangkok Building Control Ordinance clause 50. Governing front distance ${formatM(frontDistanceM)} m. Front layer ${frontLayerOn ? "on" : "off"}.${empty && frontLayerOn ? " No footprint exists." : ""}`,
      status: !frontLayerOn ? "off" : empty ? "info" : "pass",
    },
    {
      id: "side-rear-proxy",
      label: "Side and rear proxy",
      detail: `Bangkok Ordinance clause 54 and clause 55 proxy. Governing side and rear distance ${formatM(sideDistanceM)} m. Side layer ${sideLayerOn ? "on" : "off"}. No generic rear setback is modeled.${empty && sideLayerOn ? " No footprint exists." : ""}`,
      status: !sideLayerOn ? "off" : empty ? "info" : "pass",
    },
    heightRow,
    totalFloorAreaM2 > 10000 && roadWidthM < 30
      ? {
          id: "large-condo-gate",
          label: "Large condo gate",
          detail: `MR56 clause 12(11). Design total ${formatM(totalFloorAreaM2)} m2 exceeds 10000 m2. Road width input ${formatM(roadWidthM)} m is under 30 m. Collective residential over 10000 m2 needs road right of way at least 30 metres or transit within 500 metres. No transit input exists in this step.`,
          status: "not-assessed",
        }
      : totalFloorAreaM2 > 10000
        ? {
            id: "large-condo-gate",
            label: "Large condo gate",
            detail: `MR56 clause 12(11). Design total ${formatM(totalFloorAreaM2)} m2 exceeds 10000 m2. Road width input ${formatM(roadWidthM)} m is at least 30 m. Assumption: road width input is used as a right-of-way proxy.`,
            status: "pass",
          }
        : {
            id: "large-condo-gate",
            label: "Large condo gate",
            detail: `MR56 clause 12(11). Design total ${formatM(totalFloorAreaM2)} m2 is at most 10000 m2. The gate does not apply at this total.`,
            status: "pass",
          },
  ];
}
