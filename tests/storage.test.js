const test = require('node:test');
const assert = require('node:assert/strict');
const { STORAGE_KEY, loadBest, updateBest, saveBest } = require('../storage.js');

const EMPTY = { bestAverage: null, bestSingle: null };

function memoryStorage(initial = {}) {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: (key) => items.delete(key),
  };
}

function brokenStorage() {
  const fail = () => {
    throw new Error('SecurityError: storage is disabled');
  };
  return { getItem: fail, setItem: fail, removeItem: fail };
}

test('STORAGE_KEY is the agreed key', () => {
  assert.equal(STORAGE_KEY, 'reaction-game:best');
});

test('loadBest: first play with nothing saved returns empty best', () => {
  assert.deepEqual(loadBest(memoryStorage()), EMPTY);
});

test('loadBest: returns a saved best', () => {
  const storage = memoryStorage({
    [STORAGE_KEY]: JSON.stringify({ bestAverage: 250, bestSingle: 198 }),
  });
  assert.deepEqual(loadBest(storage), { bestAverage: 250, bestSingle: 198 });
});

test('loadBest: unreadable storage returns empty best instead of throwing', () => {
  assert.deepEqual(loadBest(brokenStorage()), EMPTY);
});

test('loadBest: without localStorage (default argument outside a browser) returns empty best', () => {
  assert.deepEqual(loadBest(), EMPTY);
});

for (const [label, raw] of [
  ['invalid JSON', '{not json'],
  ['empty string', ''],
  ['JSON null', 'null'],
  ['a bare number', '250'],
  ['an array', '[250, 198]'],
  ['a string', '"fast"'],
]) {
  test(`loadBest: corrupt data (${label}) returns empty best`, () => {
    assert.deepEqual(loadBest(memoryStorage({ [STORAGE_KEY]: raw })), EMPTY);
  });
}

test('loadBest: keeps the valid field when only the other one is corrupt', () => {
  const storage = memoryStorage({
    [STORAGE_KEY]: JSON.stringify({ bestAverage: '250', bestSingle: 198 }),
  });
  assert.deepEqual(loadBest(storage), { bestAverage: null, bestSingle: 198 });
});

test('loadBest: rejects values that cannot be a reaction time', () => {
  for (const bad of [-1, true, {}, [], null]) {
    const storage = memoryStorage({
      [STORAGE_KEY]: JSON.stringify({ bestAverage: bad, bestSingle: bad }),
    });
    assert.deepEqual(loadBest(storage), EMPTY, `value ${JSON.stringify(bad)}`);
  }
  const overflow = memoryStorage({ [STORAGE_KEY]: '{"bestAverage":1e999,"bestSingle":1e999}' });
  assert.deepEqual(loadBest(overflow), EMPTY, 'Infinity');
});

test('loadBest: ignores extra fields', () => {
  const storage = memoryStorage({
    [STORAGE_KEY]: JSON.stringify({ bestAverage: 250, bestSingle: 198, cheat: 1 }),
  });
  assert.deepEqual(loadBest(storage), { bestAverage: 250, bestSingle: 198 });
});

test('updateBest: first set becomes the best', () => {
  assert.deepEqual(updateBest(EMPTY, { average: 260, fastest: 210 }), {
    bestAverage: 260,
    bestSingle: 210,
  });
});

test('updateBest: takes the smaller value for each field independently', () => {
  const best = { bestAverage: 250, bestSingle: 198 };
  assert.deepEqual(updateBest(best, { average: 240, fastest: 205 }), {
    bestAverage: 240,
    bestSingle: 198,
  });
  assert.deepEqual(updateBest(best, { average: 255, fastest: 190 }), {
    bestAverage: 250,
    bestSingle: 190,
  });
});

test('updateBest: does not mutate the previous best', () => {
  const best = Object.freeze({ bestAverage: 250, bestSingle: 198 });
  const next = updateBest(best, { average: 200, fastest: 150 });
  assert.notEqual(next, best);
  assert.deepEqual(best, { bestAverage: 250, bestSingle: 198 });
});

test('saveBest: round-trips through loadBest', () => {
  const storage = memoryStorage();
  const best = { bestAverage: 240, bestSingle: 190 };
  assert.equal(saveBest(best, storage), true);
  assert.deepEqual(loadBest(storage), best);
});

test('saveBest: a partly empty best round-trips with null kept', () => {
  const storage = memoryStorage();
  assert.equal(saveBest({ bestAverage: null, bestSingle: 190 }, storage), true);
  assert.deepEqual(loadBest(storage), { bestAverage: null, bestSingle: 190 });
});

test('saveBest: unwritable storage returns false instead of throwing', () => {
  assert.equal(saveBest({ bestAverage: 240, bestSingle: 190 }, brokenStorage()), false);
});

test('saveBest: without localStorage (default argument outside a browser) returns false', () => {
  assert.equal(saveBest({ bestAverage: 240, bestSingle: 190 }), false);
});

test('saveBest: overwrites a corrupt saved value', () => {
  const storage = memoryStorage({ [STORAGE_KEY]: '{not json' });
  assert.equal(saveBest({ bestAverage: 240, bestSingle: 190 }, storage), true);
  assert.deepEqual(loadBest(storage), { bestAverage: 240, bestSingle: 190 });
});
