/**
 * Deterministic 32-bit Mulberry32 PRNG for reproducible property-based tests in `tests/core/`.
 * Zero external dependencies.
 */
export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

export function randInt(next: () => number, minInclusive: number, maxInclusive: number): number {
  return Math.floor(next() * (maxInclusive - minInclusive + 1)) + minInclusive
}

export function pickOne<T>(next: () => number, items: readonly T[]): T {
  const value = items[randInt(next, 0, items.length - 1)]
  if (value === undefined) throw new Error('pickOne called with empty array')
  return value
}
