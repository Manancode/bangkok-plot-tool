import { createClipperInset, loadDefaultClipperModule } from "./clipper-envelope.mjs";
import { inset as jsInset } from "./envelope.mjs";

const EDGE_CLASSES = new Set(["front", "side", "rear"]);

function validateEnvelopeInputs(ring, spec, edgeClasses) {
  if (!Array.isArray(ring)) throw new Error("ring must be an array of [x, y] points");
  for (const point of ring) {
    if (!Array.isArray(point) || point.length < 2 || !Number.isFinite(Number(point[0])) || !Number.isFinite(Number(point[1]))) {
      throw new RangeError("ring coordinates must be finite");
    }
  }
  for (const key of ["frontM", "sideM", "rearM"]) {
    const value = Number(spec?.[key]);
    if (!Number.isFinite(value) || value < 0) throw new RangeError(`spec ${key} must be nonnegative`);
  }
  if (!Array.isArray(edgeClasses) || edgeClasses.length !== ring.length) {
    const got = Array.isArray(edgeClasses) ? edgeClasses.length : "non-array";
    throw new Error(`edgeClasses length (${got}) must equal ring length (${ring.length})`);
  }
  for (const cls of edgeClasses) {
    if (!EDGE_CLASSES.has(cls)) throw new Error(`edgeClasses entries must be front, side, or rear, got ${JSON.stringify(cls)}`);
  }
}

export function createEnvelopeKernel(options = {}) {
  const loadClipperModule = options.loadClipperModule ?? loadDefaultClipperModule;
  const jsInsetImpl = options.jsInsetImpl ?? jsInset;
  let clipperInset = null;
  let fallbackMode = false;
  let initPromise = null;

  async function init() {
    if (fallbackMode) return null;
    if (clipperInset) return clipperInset;
    if (!initPromise) {
      initPromise = (async () => {
        try {
          const mod = await loadClipperModule();
          clipperInset = createClipperInset(mod);
        } catch {
          fallbackMode = true;
          clipperInset = null;
        }
      })();
    }
    await initPromise;
    return clipperInset;
  }

  function insetWithJs(ring, spec, edgeClasses, insetOptions) {
    return { ...jsInsetImpl(ring, spec, edgeClasses, insetOptions), kernel: "js-distance" };
  }

  function inset(ring, spec, edgeClasses, insetOptions = {}) {
    validateEnvelopeInputs(ring, spec, edgeClasses);
    if (fallbackMode) return insetWithJs(ring, spec, edgeClasses, insetOptions);
    if (!clipperInset) throw new Error("envelope kernel not initialized");
    try {
      const result = clipperInset(ring, spec, edgeClasses, insetOptions);
      if (!result || !Number.isFinite(result.areaM2)) throw new Error("clipper envelope returned a non-finite area");
      return result;
    } catch (error) {
      if (
        /edgeClasses length|edgeClasses entries|ring must be an array|heightMask segmentsLocal/.test(String(error?.message ?? ""))
      ) throw error;
      fallbackMode = true;
      clipperInset = null;
      return insetWithJs(ring, spec, edgeClasses, insetOptions);
    }
  }

  async function insetAsync(ring, spec, edgeClasses, insetOptions = {}) {
    validateEnvelopeInputs(ring, spec, edgeClasses);
    await init();
    return inset(ring, spec, edgeClasses, insetOptions);
  }

  return {
    init,
    inset,
    insetAsync,
    isFallback: () => fallbackMode,
    kernelName: () => (fallbackMode ? "js-distance" : clipperInset ? "clipper-wasm" : "none"),
  };
}

export const envelopeKernel = createEnvelopeKernel();
