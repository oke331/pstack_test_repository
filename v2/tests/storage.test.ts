import { afterEach, describe, expect, it, vi } from 'vitest'
import { STORAGE_KEY, loadBest, saveBest, updateBest, type Best } from '../src/storage'

const EMPTY: Best = { bestAverage: null, bestSingle: null }

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const items = new Map(Object.entries(initial))
  return {
    get length() {
      return items.size
    },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, String(value)),
    removeItem: (key) => void items.delete(key),
    clear: () => items.clear(),
  }
}

function savedAs(raw: string): Storage {
  return memoryStorage({ [STORAGE_KEY]: raw })
}

function brokenStorage(): Storage {
  const fail = (): never => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  }
  return { ...memoryStorage(), getItem: fail, setItem: fail }
}

/** localStorage を読むと例外になる window（sandbox の iframe、保存を無効にしたブラウザ）。 */
function windowWithBlockedStorage(): object {
  return {
    get localStorage(): never {
      throw new DOMException('Access is denied for this document.', 'SecurityError')
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it('uses the agreed storage key', () => {
  expect(STORAGE_KEY).toBe('reaction-game:best')
})

describe('loadBest', () => {
  it('returns an empty best on the first play', () => {
    expect(loadBest(memoryStorage())).toEqual(EMPTY)
  })

  it('returns a saved best', () => {
    expect(loadBest(savedAs('{"bestAverage":250,"bestSingle":198}'))).toEqual({
      bestAverage: 250,
      bestSingle: 198,
    })
  })

  it('reads window.localStorage when no storage is passed', () => {
    vi.stubGlobal('window', { localStorage: savedAs('{"bestAverage":250,"bestSingle":198}') })
    expect(loadBest()).toEqual({ bestAverage: 250, bestSingle: 198 })
  })

  it('returns an empty best when reading storage throws', () => {
    expect(loadBest(brokenStorage())).toEqual(EMPTY)
  })

  it('returns an empty best when window.localStorage cannot be accessed', () => {
    vi.stubGlobal('window', windowWithBlockedStorage())
    expect(loadBest()).toEqual(EMPTY)
  })

  it.each([
    ['invalid JSON', '{not json'],
    ['an empty string', ''],
    ['JSON null', 'null'],
    ['a bare number', '250'],
    ['an array', '[250,198]'],
    ['a string', '"fast"'],
  ])('returns an empty best for corrupt data: %s', (_label, raw) => {
    expect(loadBest(savedAs(raw))).toEqual(EMPTY)
  })

  it('keeps the valid field when only the other one is corrupt', () => {
    expect(loadBest(savedAs('{"bestAverage":"250","bestSingle":198}'))).toEqual({
      bestAverage: null,
      bestSingle: 198,
    })
  })

  it.each([
    ['a negative number', '-1'],
    ['a boolean', 'true'],
    ['an object', '{}'],
    ['an array', '[]'],
    ['null', 'null'],
    ['Infinity', '1e999'],
  ])('treats %s as no record', (_label, value) => {
    expect(loadBest(savedAs(`{"bestAverage":${value},"bestSingle":${value}}`))).toEqual(EMPTY)
  })

  it('accepts 0 ms, which the reaction-time formula can produce', () => {
    expect(loadBest(savedAs('{"bestAverage":0,"bestSingle":0}'))).toEqual({ bestAverage: 0, bestSingle: 0 })
  })

  it('ignores extra and inherited fields', () => {
    expect(loadBest(savedAs('{"bestAverage":250,"bestSingle":198,"cheat":1}'))).toEqual({
      bestAverage: 250,
      bestSingle: 198,
    })
    expect(loadBest(savedAs('{"__proto__":{"bestAverage":5,"bestSingle":5}}'))).toEqual(EMPTY)
  })
})

describe('updateBest', () => {
  it('takes the first set as the best', () => {
    expect(updateBest(EMPTY, { average: 260, fastest: 210 })).toEqual({ bestAverage: 260, bestSingle: 210 })
  })

  it('takes the smaller value for each field independently', () => {
    const best: Best = { bestAverage: 250, bestSingle: 198 }
    expect(updateBest(best, { average: 240, fastest: 205 })).toEqual({ bestAverage: 240, bestSingle: 198 })
    expect(updateBest(best, { average: 255, fastest: 190 })).toEqual({ bestAverage: 250, bestSingle: 190 })
  })

  it('returns a new object and leaves the previous best untouched', () => {
    const best = Object.freeze({ bestAverage: 250, bestSingle: 198 })
    const next = updateBest(best, { average: 200, fastest: 150 })
    expect(next).not.toBe(best)
    expect(best).toEqual({ bestAverage: 250, bestSingle: 198 })
  })
})

describe('saveBest', () => {
  it('round-trips through loadBest', () => {
    const storage = memoryStorage()
    expect(saveBest({ bestAverage: 240, bestSingle: 190 }, storage)).toBe(true)
    expect(loadBest(storage)).toEqual({ bestAverage: 240, bestSingle: 190 })
  })

  it('keeps null for a field with no record yet', () => {
    const storage = memoryStorage()
    expect(saveBest({ bestAverage: null, bestSingle: 190 }, storage)).toBe(true)
    expect(loadBest(storage)).toEqual({ bestAverage: null, bestSingle: 190 })
  })

  it('stores only the two best fields', () => {
    const storage = memoryStorage()
    const withExtra = { bestAverage: 240, bestSingle: 190, cheat: 1 }
    saveBest(withExtra, storage)
    expect(JSON.parse(storage.getItem(STORAGE_KEY) ?? '')).toEqual({ bestAverage: 240, bestSingle: 190 })
  })

  it('writes to window.localStorage when no storage is passed', () => {
    const storage = memoryStorage()
    vi.stubGlobal('window', { localStorage: storage })
    expect(saveBest({ bestAverage: 240, bestSingle: 190 })).toBe(true)
    expect(loadBest(storage)).toEqual({ bestAverage: 240, bestSingle: 190 })
  })

  it('returns false when writing throws, such as when storage is full', () => {
    expect(saveBest({ bestAverage: 240, bestSingle: 190 }, brokenStorage())).toBe(false)
  })

  it('returns false when window.localStorage cannot be accessed', () => {
    vi.stubGlobal('window', windowWithBlockedStorage())
    expect(saveBest({ bestAverage: 240, bestSingle: 190 })).toBe(false)
  })

  it('overwrites corrupt saved data', () => {
    const storage = savedAs('{not json')
    expect(saveBest({ bestAverage: 240, bestSingle: 190 }, storage)).toBe(true)
    expect(loadBest(storage)).toEqual({ bestAverage: 240, bestSingle: 190 })
  })
})
