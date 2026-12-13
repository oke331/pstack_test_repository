// AI コメントのプロンプト。仕様は 02_SPECIFICATION.md 9.2。
// 記録から出した特徴（worker/analysis.ts）と、観点ごとの候補から記録で選んだ助言 1 つだけを渡す。利用者の入力文は含めない。
// 助言の候補は、体を痛めない・誰でもすぐ試せるものに限って固定する（AI に自由に考えさせると、
// 根拠のない練習法や無理な指示を出すことがあるため）。

import { type Focus, type SetFeatures, STEADY_SPREAD_MS } from './analysis'

/** そろっているセットの次の目標で、最速をどれだけ縮めるか */
export const NEXT_TARGET_STEP_MS = 10

/**
 * 1 文字あたりの入力トークン数の見積もり。実測（2026-12-13、12 回）では、システムと本文を合わせた文字数に対して
 * 0.68〜0.69（チャットの書式の分を含む）だったので、少し多めに置く
 */
export const TOKENS_PER_CHAR = 0.7
/**
 * システムと本文を合わせた長さ（コードポイント数）の上限。どの記録でもこれ以下になることをテストで確かめ、
 * 日次の予算（budget.ts の DEFAULT_AI_DAILY_LIMIT）の見積もりに使う（約 600 トークン → 1 回最大約 9.8 Neurons）
 */
export const MAX_INPUT_CHARS = 860

export const SYSTEM_PROMPT = [
  'あなたは反応速度ゲームのコーチです。5回の記録とその分析を読み、日本語で次の3行だけを返してください。',
  '良い点：渡された数字の中で、最速の回やばらつきの小ささなど実際に良いところを1つ選び、何回目か・何 ms かを入れて書く。',
  '課題：指定された観点と書き方に従い、何回目か・何 ms かを入れて書く。観点の名前はそのまま書かない。観点と関係のない数 ms の小さな差は取り上げない。',
  '次の一手：渡された助言を、次のセットで試す行動として書く。',
  '決まり：各行は「良い点：」「課題：」「次の一手：」で始まる1文で、それぞれ40文字前後にする。',
  '数字は渡された値だけを使い、新しく計算しない。',
  'ms は小さいほど速いので、改善は「縮める」と書き、「引き上げる」「上げる」「伸ばす」「高める」は使わない。',
  '「記録を更新」「自己ベスト」「前回より」など過去のセットと比べる言葉は使わない。',
  '親しみやすい言葉で書くが、「素晴らしい」「その調子」「頑張りましょう」のような中身のない褒め言葉は使わない。',
  '前置き・まとめ・絵文字・英語・記号（* # - ・ など）は使わない。',
].join('\n')

/** 観点ごとの、具体的で安全な助言の候補。プロンプトには pickTip で選んだ 1 つだけを渡す */
export const FOCUS_TIPS: Readonly<Record<Focus, readonly string[]>> = {
  立ち上がり: [
    '1回目の前に指をキーか画面に軽く置いて構えておく',
    'スタートを押す前に一度ゆっくり息を吐く',
    '1回目から画面の中央を見て待つ',
  ],
  後半の集中: [
    '回と回の間に肩の力を抜いて一度息を吐く',
    '4回目と5回目の前に目線を画面の中央に戻す',
    '疲れを感じたらセットの間に少し休んでから始める',
  ],
  ばらつき: [
    '毎回同じ指を同じ位置に軽く置いて待つ',
    '合図を予想して先に動かず色が変わるのを見てから押す',
    '毎回合図の前に一度息を整える',
  ],
  構え方: [
    '指をキーか画面に軽く置いたまま待ち浮かせない',
    '画面の中央を見て色の変化だけに集中する',
    '肩と腕の力を抜いて押す指だけを準備する',
  ],
  維持と次の目標: [
    '毎回同じ姿勢と指の位置で待つ今の構えを続ける',
    '合図を予想せず色が変わるのを見てから押す今のやり方を続ける',
    '続けて遊ぶときはセットの間に少し休んで集中を保つ',
  ],
}

/** 観点ごとに、課題の行で何を見るか（維持と次の目標は記録で変わるので guideFor で作る） */
const FOCUS_GUIDE: Readonly<Record<Exclude<Focus, '維持と次の目標'>, string>> = {
  立ち上がり: '1回目が2回目以降より遅いこと',
  後半の集中: '後半（4〜5回目）が前半より遅くなったこと',
  ばらつき: '回によって速さがばらついていること（特に最遅の回）',
  構え方: '全体に反応が遅めであること',
}

/**
 * 課題の行の書き方。「維持と次の目標」で差が STEADY_SPREAD_MS 未満なら、数 ms の差を「乱れ」と書かせず、
 * 数字つきの次の目標（平均を最速に近づける、最速を NEXT_TARGET_STEP_MS 縮める）を課題にさせる
 */
function guideFor(features: SetFeatures): string {
  if (features.focus !== '維持と次の目標') return FOCUS_GUIDE[features.focus]
  const gap = features.average - features.fastest
  if (!features.isSteady) return `平均と最速の差 ${gap} ms を縮めることを次の目標として書く`
  const target = Math.max(0, features.fastest - NEXT_TARGET_STEP_MS)
  return [
    `最速と最遅の差 ${features.spread} ms は ${STEADY_SPREAD_MS} ms 未満でそろっているので、差を乱れや遅れとして書かず、次の目標を課題として書く。`,
    `目標の例: 平均 ${features.average} ms を縮めて最速 ${features.fastest} ms に近づける、または最速を約 ${NEXT_TARGET_STEP_MS} ms 縮めて ${target} ms を目指す`,
  ].join('')
}

/**
 * 次の一手に使う助言を候補から 1 つ選ぶ。記録の合計を候補の数で割った余りの位置にする。
 * 候補を全部渡すと、モデルは記録が違っても同じ候補に偏った（仕様 9.2 の実測で 21 回中 14 回）ので、こちらで選んで 1 つだけ渡す。
 * 乱数は使わない（同じ記録なら同じ助言）
 */
export function pickTip(focus: Focus, times: readonly number[]): string {
  const tips = FOCUS_TIPS[focus]
  const sum = times.reduce((total, t) => total + t, 0)
  return tips[sum % tips.length] as string
}

/** 「4〜5回目」を「4回目から5回目にかけて」と読み違えないよう、前半・後半の平均どうしの比較だと明記する */
function describeTrend(trend: number): string {
  const head = '前半（1・2回目の平均）と後半（4・5回目の平均）'
  if (trend === 0) return `${head}は同じ`
  return `${head}では後半が ${Math.abs(trend)} ms ${trend > 0 ? '遅い' : '速い'}`
}

/** 記録の特徴から、AI に渡す本文を作る */
export function buildUserPrompt(features: SetFeatures): string {
  const rounds = features.times.map((t, i) => `${i + 1}回目 ${t} ms`).join('、')
  return [
    `記録: ${rounds}`,
    `平均 ${features.average} ms（目安: ${features.level}）`,
    `最速 ${features.fastest} ms（${features.fastestRound}回目）、最遅 ${features.slowest} ms（${features.slowestRound}回目）`,
    `最速と最遅の差 ${features.spread} ms、標準偏差 ${features.stdDev} ms、平均と最速の差 ${features.average - features.fastest} ms`,
    describeTrend(features.trend),
    `観点: ${features.focus}（課題の書き方: ${guideFor(features)}）`,
    `次の一手に使う助言: ${pickTip(features.focus, features.times)}`,
  ].join('\n')
}
