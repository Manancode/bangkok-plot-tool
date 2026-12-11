import assert from "node:assert/strict";
import test from "node:test";
import { createScheduler } from "../src/scheduler.mjs";

function makeFakes() {
  const frames = new Map();
  let nextFrame = 1;
  const timers = new Map();
  let nextTimer = 1;
  let now = 0;
  const requestAnimationFrameImpl = (cb) => {
    const id = nextFrame++;
    frames.set(id, cb);
    return id;
  };
  const cancelAnimationFrameImpl = (id) => { frames.delete(id); };
  const setTimeoutImpl = (cb, ms) => {
    const id = nextTimer++;
    timers.set(id, { cb, fireAt: now + ms });
    return id;
  };
  const clearTimeoutImpl = (id) => { timers.delete(id); };
  function runFrame() {
    const cbs = [...frames.values()];
    frames.clear();
    for (const cb of cbs) cb(now);
  }
  function advance(ms) {
    now += ms;
    for (const [id, t] of [...timers.entries()]) {
      if (t.fireAt <= now) { timers.delete(id); t.cb(); }
    }
  }
  return { requestAnimationFrameImpl, cancelAnimationFrameImpl, setTimeoutImpl, clearTimeoutImpl, runFrame, advance, frames, timers };
}

function makeScheduler(fakes) {
  return createScheduler({
    requestAnimationFrameImpl: fakes.requestAnimationFrameImpl,
    cancelAnimationFrameImpl: fakes.cancelAnimationFrameImpl,
    setTimeoutImpl: fakes.setTimeoutImpl,
    clearTimeoutImpl: fakes.clearTimeoutImpl,
  });
}

test("scheduler preview coalesces three schedules before one frame to the last task once", () => {
  const fakes = makeFakes();
  const scheduler = makeScheduler(fakes);
  const ran = [];
  scheduler.schedulePreview(() => ran.push("first"));
  scheduler.schedulePreview(() => ran.push("second"));
  scheduler.schedulePreview(() => ran.push("third"));
  assert.equal(scheduler.pendingCount(), 1);
  fakes.runFrame();
  assert.deepEqual(ran, ["third"]);
  assert.equal(scheduler.pendingCount(), 0);
  fakes.runFrame();
  assert.deepEqual(ran, ["third"]);
});

test("scheduler settled debounces 150ms and fires the latest task once", () => {
  const fakes = makeFakes();
  const scheduler = makeScheduler(fakes);
  const ran = [];
  scheduler.scheduleSettled(() => ran.push("first"));
  fakes.advance(100);
  scheduler.scheduleSettled(() => ran.push("second"));
  fakes.advance(100);
  assert.deepEqual(ran, []);
  fakes.advance(50);
  assert.deepEqual(ran, ["second"]);
  fakes.advance(500);
  assert.deepEqual(ran, ["second"]);
  assert.equal(scheduler.pendingCount(), 0);
});

test("scheduler settled cancels a pending preview", () => {
  const fakes = makeFakes();
  const scheduler = makeScheduler(fakes);
  const ran = [];
  scheduler.schedulePreview(() => ran.push("preview"));
  scheduler.scheduleSettled(() => ran.push("settled"));
  fakes.runFrame();
  assert.deepEqual(ran, []);
  fakes.advance(150);
  assert.deepEqual(ran, ["settled"]);
});

test("scheduler flushNow runs the latest pending task immediately once and clears pending", () => {
  const fakes = makeFakes();
  const scheduler = makeScheduler(fakes);
  const ran = [];
  scheduler.schedulePreview(() => ran.push("preview"));
  scheduler.scheduleSettled(() => ran.push("settled"));
  scheduler.flushNow();
  assert.deepEqual(ran, ["settled"]);
  assert.equal(scheduler.pendingCount(), 0);
  fakes.runFrame();
  fakes.advance(1000);
  assert.deepEqual(ran, ["settled"]);
});

test("scheduler flushNow runs a lone preview immediately and cancelPending drops everything", () => {
  const fakes = makeFakes();
  const scheduler = makeScheduler(fakes);
  const ran = [];
  scheduler.schedulePreview(() => ran.push("preview"));
  scheduler.flushNow();
  assert.deepEqual(ran, ["preview"]);
  scheduler.scheduleSettled(() => ran.push("settled"));
  scheduler.cancelPending();
  assert.equal(scheduler.pendingCount(), 0);
  fakes.advance(1000);
  fakes.runFrame();
  assert.deepEqual(ran, ["preview"]);
});

test("scheduler preview after settled does not cancel the settled task", () => {
  const fakes = makeFakes();
  const scheduler = makeScheduler(fakes);
  const ran = [];
  scheduler.scheduleSettled(() => ran.push("settled"));
  scheduler.schedulePreview(() => ran.push("preview"));
  fakes.runFrame();
  assert.deepEqual(ran, ["preview"]);
  fakes.advance(150);
  assert.deepEqual(ran, ["preview", "settled"]);
});
