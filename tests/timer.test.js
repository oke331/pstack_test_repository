const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MIN_DELAY_MS,
  MAX_DELAY_MS,
  randomDelay,
  scheduleGo,
} = require('../timer.js');

test('MIN_DELAY_MS and MAX_DELAY_MS match the spec', () => {
  assert.equal(MIN_DELAY_MS, 1000);
  assert.equal(MAX_DELAY_MS, 4000);
});

test('randomDelay: lower bound when random returns 0', () => {
  assert.equal(randomDelay(() => 0), MIN_DELAY_MS);
});

test('randomDelay: approaches exclusive upper bound', () => {
  const value = randomDelay(() => 1 - 1e-12);
  assert.ok(value >= MIN_DELAY_MS);
  assert.ok(value < MAX_DELAY_MS);
});

test('randomDelay: mid-range with deterministic random', () => {
  assert.equal(
    randomDelay(() => 0.5),
    MIN_DELAY_MS + 0.5 * (MAX_DELAY_MS - MIN_DELAY_MS),
  );
});

function installAnimationFrameMock() {
  const pending = [];
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCaf = globalThis.cancelAnimationFrame;

  globalThis.requestAnimationFrame = (callback) => {
    const entry = { callback, cancelled: false };
    pending.push(entry);
    return entry;
  };
  globalThis.cancelAnimationFrame = (handle) => {
    if (handle && typeof handle === 'object') {
      handle.cancelled = true;
    }
  };

  return {
    flush(at) {
      const live = pending.filter((entry) => !entry.cancelled);
      pending.length = 0;
      for (const entry of live) {
        entry.callback(at);
      }
    },
    pendingCount() {
      return pending.filter((entry) => !entry.cancelled).length;
    },
    restore() {
      globalThis.requestAnimationFrame = originalRaf;
      globalThis.cancelAnimationFrame = originalCaf;
    },
  };
}

test('scheduleGo: calls onGo once with the rAF timestamp', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const raf = installAnimationFrameMock();
  t.after(() => {
    raf.restore();
    t.mock.timers.reset();
  });

  let calls = [];
  scheduleGo((at) => {
    calls.push(at);
  });

  t.mock.timers.tick(MAX_DELAY_MS);
  assert.equal(raf.pendingCount(), 1);
  raf.flush(128.75);
  assert.deepEqual(calls, [128.75]);
});

test('scheduleGo: cancel before delay prevents onGo', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const raf = installAnimationFrameMock();
  t.after(() => {
    raf.restore();
    t.mock.timers.reset();
  });

  let calls = 0;
  const cancel = scheduleGo(() => {
    calls += 1;
  });
  cancel();
  cancel();

  t.mock.timers.tick(MAX_DELAY_MS);
  raf.flush(1);
  assert.equal(calls, 0);
  assert.equal(raf.pendingCount(), 0);
});

test('scheduleGo: cancel after delay but before rAF prevents onGo', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const raf = installAnimationFrameMock();
  t.after(() => {
    raf.restore();
    t.mock.timers.reset();
  });

  let calls = 0;
  const cancel = scheduleGo(() => {
    calls += 1;
  });

  t.mock.timers.tick(MAX_DELAY_MS);
  assert.equal(raf.pendingCount(), 1);
  cancel();
  raf.flush(99);
  assert.equal(calls, 0);
});
test('randomDelay: defaults to Math.random and stays in [MIN, MAX]', (t) => {
  const values = [0, 0.25, 0.999999];
  let i = 0;
  t.mock.method(Math, 'random', () => values[i++]);
  for (const _ of values) {
    const delay = randomDelay();
    assert.ok(delay >= MIN_DELAY_MS && delay <= MAX_DELAY_MS, `delay=${delay}`);
  }
  assert.equal(Math.random.mock.callCount(), values.length);
});

function installManualTimers(t) {
  const original = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  const log = { timeouts: [], clearedTimeouts: [], frames: [], cancelledFrames: [] };
  globalThis.setTimeout = (callback, ms) => {
    const id = log.timeouts.length + 1;
    log.timeouts.push({ id, callback, ms });
    return id;
  };
  globalThis.clearTimeout = (id) => log.clearedTimeouts.push(id);
  globalThis.requestAnimationFrame = (callback) => {
    const id = log.frames.length + 1;
    log.frames.push({ id, callback });
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => log.cancelledFrames.push(id);
  t.after(() => Object.assign(globalThis, original));
  return log;
}

test('scheduleGo: waits randomDelay() before requesting a frame', (t) => {
  t.mock.method(Math, 'random', () => 0.5);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const raf = installAnimationFrameMock();
  t.after(() => {
    raf.restore();
    t.mock.timers.reset();
  });

  scheduleGo(() => {});

  t.mock.timers.tick(2499);
  assert.equal(raf.pendingCount(), 0);
  t.mock.timers.tick(1);
  assert.equal(raf.pendingCount(), 1);
});

test('scheduleGo: cancel before delay clears the timeout', (t) => {
  t.mock.method(Math, 'random', () => 0);
  const log = installManualTimers(t);

  const cancel = scheduleGo(() => assert.fail('onGo must not run'));
  assert.equal(log.timeouts.length, 1);
  assert.equal(log.timeouts[0].ms, MIN_DELAY_MS);

  cancel();
  assert.deepEqual(log.clearedTimeouts, [log.timeouts[0].id]);
  assert.deepEqual(log.cancelledFrames, []);
});

test('scheduleGo: cancel while a frame is pending cancels that frame', (t) => {
  const log = installManualTimers(t);

  const cancel = scheduleGo(() => assert.fail('onGo must not run'));
  log.timeouts[0].callback();
  assert.equal(log.frames.length, 1);

  cancel();
  assert.deepEqual(log.cancelledFrames, [log.frames[0].id]);
  assert.deepEqual(log.clearedTimeouts, []);
  log.frames[0].callback(1);
});

test('scheduleGo: cancel after onGo and repeated cancels are no-ops', (t) => {
  const log = installManualTimers(t);
  const calls = [];

  const cancel = scheduleGo((at) => calls.push(at));
  log.timeouts[0].callback();
  log.frames[0].callback(42.5);

  assert.doesNotThrow(() => {
    cancel();
    cancel();
    cancel();
  });
  assert.deepEqual(calls, [42.5]);
  assert.deepEqual(log.clearedTimeouts, []);
  assert.deepEqual(log.cancelledFrames, []);
  assert.equal(log.frames.length, 1);
});

test('scheduleGo: cancel called from inside onGo is safe', (t) => {
  const log = installManualTimers(t);
  let cancel;
  let calls = 0;

  cancel = scheduleGo(() => {
    calls += 1;
    cancel();
  });
  log.timeouts[0].callback();
  log.frames[0].callback(7);

  assert.equal(calls, 1);
  assert.deepEqual(log.cancelledFrames, []);
});
