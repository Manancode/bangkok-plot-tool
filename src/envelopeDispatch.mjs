import { createClipperInset, loadDefaultClipperModule } from "./clipper-envelope.mjs";
import { inset as jsInset } from "./envelope.mjs";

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
