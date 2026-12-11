export function createScheduler(options = {}) {
  const onPreview = options.onPreview ?? null;
  const onSettled = options.onSettled ?? null;
  const requestAnimationFrameImpl =
    options.requestAnimationFrameImpl ??
    ((cb) => globalThis.requestAnimationFrame(cb));
  const cancelAnimationFrameImpl =
    options.cancelAnimationFrameImpl ??
    ((id) => { if (typeof globalThis.cancelAnimationFrame === "function") globalThis.cancelAnimationFrame(id); });
  const setTimeoutImpl = options.setTimeoutImpl ?? ((cb, ms) => globalThis.setTimeout(cb, ms));
  const clearTimeoutImpl = options.clearTimeoutImpl ?? ((id) => globalThis.clearTimeout(id));
  const settledDelayMs = options.settledDelayMs ?? 150;

  let previewTask = null;
  let previewSeq = 0;
  let previewFrameId = null;
  let previewGeneration = 0;
  let settledTask = null;
  let settledSeq = 0;
  let settledTimerId = null;
  let sequence = 0;

  function runPreview(task) {
    if (onPreview) onPreview(task);
    else if (typeof task === "function") task();
  }
  function runSettled(task) {
    if (onSettled) onSettled(task);
    else if (typeof task === "function") task();
  }

  function clearPreview() {
    previewTask = null;
    previewGeneration++;
    if (previewFrameId !== null) {
      try { cancelAnimationFrameImpl(previewFrameId); } catch { }
      previewFrameId = null;
    }
  }

  function schedulePreview(task) {
    settledTask = null;
    if (settledTimerId !== null) { clearTimeoutImpl(settledTimerId); settledTimerId = null; }
    previewTask = task;
    previewSeq = ++sequence;
    if (previewFrameId !== null) return;
    const generation = previewGeneration;
    previewFrameId = requestAnimationFrameImpl(() => {
      previewFrameId = null;
      if (generation !== previewGeneration || previewTask === null) return;
      const taskToRun = previewTask;
      previewTask = null;
      runPreview(taskToRun);
    });
  }

  function scheduleSettled(task) {
    clearPreview();
    settledTask = task;
    settledSeq = ++sequence;
    if (settledTimerId !== null) clearTimeoutImpl(settledTimerId);
    settledTimerId = setTimeoutImpl(() => {
      settledTimerId = null;
      if (settledTask === null) return;
      const taskToRun = settledTask;
      settledTask = null;
      runSettled(taskToRun);
    }, settledDelayMs);
  }

  function flushNow() {
    const hasPreview = previewTask !== null;
    const hasSettled = settledTask !== null;
    if (!hasPreview && !hasSettled) return false;
    if (hasPreview && (!hasSettled || previewSeq > settledSeq)) {
      const taskToRun = previewTask;
      clearPreview();
      runPreview(taskToRun);
      return true;
    }
    const taskToRun = settledTask;
    settledTask = null;
    if (settledTimerId !== null) { clearTimeoutImpl(settledTimerId); settledTimerId = null; }
    clearPreview();
    runSettled(taskToRun);
    return true;
  }

  function cancelPending() {
    clearPreview();
    settledTask = null;
    if (settledTimerId !== null) { clearTimeoutImpl(settledTimerId); settledTimerId = null; }
  }

  function pendingCount() {
    return (previewTask !== null ? 1 : 0) + (settledTask !== null ? 1 : 0);
  }

  return { schedulePreview, scheduleSettled, flushNow, cancelPending, pendingCount };
}
