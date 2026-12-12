const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ROUNDS_PER_SET, initialState, next, summarize } = require('../logic.js');

const start = { type: 'START' };
const go = (at) => ({ type: 'GO', at });
const press = (at) => ({ type: 'PRESS', at });

const deepFreeze = (state) => Object.freeze({ ...state, times: Object.freeze([...state.times]) });

// 状態を作るときも、渡した state を凍らせて「書き換えない」ことを毎回確かめる
const run = (state, ...events) => events.reduce((s, e) => next(deepFreeze(s), e), state);

test('initialState はスタート画面で記録なし', () => {
  assert.deepEqual(initialState(), { phase: 'idle', times: [], goAt: null, lastMs: null });
});

test('スタートで待機に入る', () => {
  assert.equal(run(initialState(), start).phase, 'waiting');
});

test('合図で go になり、合図の時刻を覚える', () => {
  const s = run(initialState(), start, go(1000));
  assert.equal(s.phase, 'go');
  assert.equal(s.goAt, 1000);
});

test('合図の後に押すと反応時間を四捨五入して記録する', () => {
  const s = run(initialState(), start, go(1000), press(1234.6));
  assert.equal(s.phase, 'roundResult');
  assert.deepEqual(s.times, [235]);
  assert.equal(s.lastMs, 235);
  assert.equal(s.goAt, null);
});

test('押した時刻が合図より前に見えても反応時間は 0 未満にならない', () => {
  const s = run(initialState(), start, go(1000), press(999));
  assert.deepEqual(s.times, [0]);
});

test('色が変わる前に押すとフライングで、回数は進まない', () => {
  const s = run(initialState(), start, go(1000), press(1200), press(1300), press(1400));
  assert.equal(s.phase, 'foul');
  assert.deepEqual(s.times, [200]);
});

test('フライングの後は同じ回をやり直す', () => {
  const s = run(initialState(), start, press(10), press(20), go(1000), press(1100));
  assert.equal(s.phase, 'roundResult');
  assert.deepEqual(s.times, [100]);
});

test(`${ROUNDS_PER_SET} 回目で finished になる`, () => {
  const round = (base) => [go(base), press(base + 100), press(base + 200)];
  let s = run(initialState(), start);
  for (let i = 0; i < ROUNDS_PER_SET - 1; i += 1) s = run(s, ...round(i * 1000));
  s = run(s, go(9000), press(9150));
  assert.equal(s.phase, 'finished');
  assert.deepEqual(s.times, [100, 100, 100, 100, 150]);
});

test('finished からスタートすると新しいセットになる', () => {
  const finished = { phase: 'finished', times: [1, 2, 3, 4, 5], goAt: null, lastMs: 5 };
  assert.deepEqual(run(finished, start), { phase: 'waiting', times: [], goAt: null, lastMs: null });
});

test('表にない組み合わせでは同じ state を返す', () => {
  const cases = [
    [initialState(), press(1)],
    [initialState(), go(1)],
    [run(initialState(), start), start],
    [run(initialState(), start, go(1)), go(2)],
    [run(initialState(), start, go(1)), start],
    [run(initialState(), start, press(1)), go(2)],
    [{ phase: 'finished', times: [1, 2, 3, 4, 5], goAt: null, lastMs: 5 }, press(1)],
  ];
  for (const [state, event] of cases) {
    const frozen = deepFreeze(state);
    assert.equal(next(frozen, event), frozen, `${state.phase} + ${event.type}`);
  }
});

test('summarize は平均を四捨五入し、最速を返す', () => {
  assert.deepEqual(summarize([200, 201, 202, 203, 205]), { average: 202, fastest: 200 });
  assert.deepEqual(summarize([100, 101]), { average: 101, fastest: 100 });
});
