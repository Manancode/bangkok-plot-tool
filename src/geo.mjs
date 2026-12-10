const EARTH_RADIUS_M = 6371000;
const DEG_TO_RAD = Math.PI / 180;

export function toLocal(ringLngLat, originLngLat) {
  const [originLng, originLat] = originLngLat;
  const cosLat = Math.cos(originLat * DEG_TO_RAD);
  return ringLngLat.map(([lng, lat]) => [
    (lng - originLng) * DEG_TO_RAD * EARTH_RADIUS_M * cosLat,
    (lat - originLat) * DEG_TO_RAD * EARTH_RADIUS_M,
  ]);
}

export function toLngLat(ringLocal, originLngLat) {
  const [originLng, originLat] = originLngLat;
  const cosLat = Math.cos(originLat * DEG_TO_RAD);
  return ringLocal.map(([x, y]) => [
    originLng + x / (DEG_TO_RAD * EARTH_RADIUS_M * cosLat),
    originLat + y / (DEG_TO_RAD * EARTH_RADIUS_M),
  ]);
}

export function ringAreaM2(ringLngLat) {
  if (!Array.isArray(ringLngLat) || ringLngLat.length < 3) return 0;
  let lngSum = 0;
  let latSum = 0;
  for (const [lng, lat] of ringLngLat) {
    lngSum += lng;
    latSum += lat;
  }
  const centroid = [lngSum / ringLngLat.length, latSum / ringLngLat.length];
  const local = toLocal(ringLngLat, centroid);
  let sum = 0;
  for (let i = 0; i < local.length; i++) {
    const [x1, y1] = local[i];
    const [x2, y2] = local[(i + 1) % local.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum / 2);
}
