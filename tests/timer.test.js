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