/**
 * A seeded random number generator (mulberry32), so a given seed reproduces
 * the same jitter, for example the same AquaCo delays.
 */
export type Rng = () => number;

/** Returns a function that gives numbers in [0, 1). */
export function seeded(seed: number): Rng {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}
