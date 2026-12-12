import { describe, expect, it } from 'vitest'
import { hasShortcutModifier, isPrimaryPress, isWithinResultGuard, RESULT_INPUT_GUARD_MS } from '../src/input'

describe('isPrimaryPress', () => {
  it.each([
    [true, 0, true],
    [true, 1, false],
    [true, 2, false],
    [false, 0, false],
  ])('isPrimary=%s, button=%i -> %s', (isPrimary, button, expected) => {
    expect(isPrimaryPress({ isPrimary, button })).toBe(expected)
  })
})

describe('hasShortcutModifier', () => {
  const none = { ctrlKey: false, altKey: false, metaKey: false }

  it('is false without modifiers', () => {
    expect(hasShortcutModifier(none)).toBe(false)
  })

  it.each(['ctrlKey', 'altKey', 'metaKey'] as const)('is true with %s', (key) => {
    expect(hasShortcutModifier({ ...none, [key]: true })).toBe(true)
  })
})

describe('isWithinResultGuard', () => {
  it('is true just before the guard ends and false from its end', () => {
    expect(isWithinResultGuard(1_000 + RESULT_INPUT_GUARD_MS - 1, 1_000)).toBe(true)
    expect(isWithinResultGuard(1_000 + RESULT_INPUT_GUARD_MS, 1_000)).toBe(false)
  })

  it('is false when no press has been recorded', () => {
    expect(isWithinResultGuard(0, Number.NEGATIVE_INFINITY)).toBe(false)
  })
})
