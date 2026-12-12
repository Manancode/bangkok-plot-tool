function pointXY(point) {
  if (Array.isArray(point)) return [Number(point[0]), Number(point[1])];
  return [Number(point?.x), Number(point?.y)];
}

export function nearestVertexIndex(pointPx, verticesPx, radiusPx) {
  if (!Array.isArray(verticesPx) || !(radiusPx >= 0)) return -1;
  const [px, py] = pointXY(pointPx);
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < verticesPx.length; i++) {
    const [x, y] = pointXY(verticesPx[i]);
    const distance = Math.hypot(px - x, py - y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return bestDistance <= radiusPx ? best : -1;
}

function segmentDistance(px, py, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 <= 1e-12) return Math.hypot(px - a[0], py - a[1]);
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

export function snapRadiusPx({ pointerType, screenPerimeterPx } = {}) {
  const base = pointerType === "touch" || pointerType === "pen" ? 25 : 12;
  if (!Number.isFinite(screenPerimeterPx) || !(screenPerimeterPx > 0)) return base;
  return Math.min(base, Math.max(6, screenPerimeterPx * 0.02));
}

export function nearestEdgeIndex(pointPx, edgePointPairsPx, radiusPx) {
  if (!Array.isArray(edgePointPairsPx) || !(radiusPx >= 0)) return -1;
  const [px, py] = pointXY(pointPx);
  let best = -1;
  let bestDistance = Infinity;
  for (let i = 0; i < edgePointPairsPx.length; i++) {
    const pair = edgePointPairsPx[i];
    if (!Array.isArray(pair) || pair.length < 2) continue;
    const distance = segmentDistance(px, py, pointXY(pair[0]), pointXY(pair[1]));
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return bestDistance <= radiusPx ? best : -1;
}
