// 入力の受け付け条件（02_SPECIFICATION.md 5 章）。App.tsx の pointerdown・keydown・ボタンが使う。
// 時刻はどれも event.timeStamp（performance.now と同じ時間軸）で比べる。

/** 結果画面（finished）に入ってから、START（キー・「もう一度」）を受けない時間。最終回の連打で結果画面が消えないようにする */
export const RESULT_INPUT_GUARD_MS = 500

/** 左ボタンの、1 本目のポインターだけを受ける。タッチ・ペンの主接触も button は 0。右・中クリックと 2 本目の指は受けない */
export const isPrimaryPress = (event: Pick<PointerEvent, 'isPrimary' | 'button'>): boolean =>
  event.isPrimary && event.button === 0

/** Ctrl / Alt / Meta との組み合わせは、ブラウザや OS のショートカットに任せる。Shift はショートカットに使われにくいので受け付ける */
export const hasShortcutModifier = (event: Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'metaKey'>): boolean =>
  event.ctrlKey || event.altKey || event.metaKey

/**
 * finished に入ってすぐの START か。
 * @param at START を送ったイベントの時刻
 * @param finishedAt セットを終えた PRESS の時刻
 */
export const isWithinResultGuard = (at: number, finishedAt: number): boolean => at - finishedAt < RESULT_INPUT_GUARD_MS
