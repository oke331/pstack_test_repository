// 担当: OKE（app.js / index.html / style.css）
// 画面の描画と入力の配線。ほかの 3 ファイルの関数を組み合わせる統合役。
// 使う関数: initialState, next, summarize（logic.js）
//           scheduleGo（timer.js）
//           loadBest, updateBest, saveBest（storage.js）
// 指示書は tasks/OKE.md、動きは 02_SPECIFICATION.md 2章・6章を参照。

const stage = document.getElementById('stage');
const titleEl = document.getElementById('title');
const detailEl = document.getElementById('detail');
const actionButton = document.getElementById('action');

let state = initialState();
let cancelGo = () => {};
let best = loadBest();

const roundLabel = (n) => `${n} / ${ROUNDS_PER_SET}`;

function bestLines() {
  const lines = [];
  if (best.bestAverage !== null) lines.push(`ベスト平均: ${best.bestAverage} ms`);
  if (best.bestSingle !== null) lines.push(`ベスト最速: ${best.bestSingle} ms`);
  return lines;
}

function finishedLines() {
  const { average, fastest } = summarize(state.times);
  return [
    ...state.times.map((ms, i) => `${i + 1}回目: ${ms} ms`),
    `平均: ${average} ms`,
    `最速: ${fastest} ms`,
    ...bestLines(),
  ];
}

const VIEWS = {
  idle: {
    title: () => '反応速度ゲーム',
    lines: () => [`色が変わったらすぐ押す。${ROUNDS_PER_SET}回で1セット`, ...bestLines()],
    button: 'スタート',
  },
  waiting: {
    title: () => '待って…',
    lines: () => [roundLabel(state.times.length + 1)],
    button: null,
  },
  go: {
    title: () => '今！',
    lines: () => [roundLabel(state.times.length + 1)],
    button: null,
  },
  roundResult: {
    title: () => `${state.lastMs} ms`,
    lines: () => [roundLabel(state.times.length), '押すと次の回へ'],
    button: null,
  },
  foul: {
    title: () => 'フライング！この回はやり直し',
    lines: () => [roundLabel(state.times.length + 1), '押すと同じ回をやり直す'],
    button: null,
  },
  finished: {
    title: () => 'おつかれさま',
    lines: finishedLines,
    button: 'もう一度',
  },
};

function render() {
  const view = VIEWS[state.phase];
  document.body.dataset.phase = state.phase;
  titleEl.textContent = view.title();
  detailEl.replaceChildren(
    ...view.lines().map((text) => {
      const p = document.createElement('p');
      p.textContent = text;
      return p;
    }),
  );
  actionButton.hidden = view.button === null;
  actionButton.textContent = view.button ?? '';
}

function send(event) {
  const prev = state;
  state = next(prev, event);

  if (prev.phase !== 'waiting' && state.phase === 'waiting') {
    cancelGo = scheduleGo((at) => send({ type: 'GO', at }));
  } else if (prev.phase === 'waiting' && state.phase !== 'waiting') {
    cancelGo();
  }
  if (prev.phase !== 'finished' && state.phase === 'finished') {
    best = updateBest(best, summarize(state.times));
    saveBest(best);
  }

  render();
}

stage.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || event.target.closest('button')) return;
  send({ type: 'PRESS', at: event.timeStamp });
});

actionButton.addEventListener('click', () => {
  send({ type: 'START' });
  actionButton.blur();
});

window.addEventListener('keydown', (event) => {
  if (event.key !== ' ' && event.key !== 'Enter') return;
  if (event.repeat || event.target.closest('button')) return;
  event.preventDefault();
  send({ type: 'PRESS', at: event.timeStamp });
});

render();
