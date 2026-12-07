// Seeded random numbers, so the same seed replays the same match (the ?shot= screenshot
// mode depends on it) while a normal game seeds itself from the clock.

/** A small deterministic generator (mulberry32) wrapped with the helpers the game uses. */
export function createSeededRandom(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (low, high) => low + (high - low) * next(),
    spread: (amount) => (next() * 2 - 1) * amount,
    chance: (probability) => next() < probability,
    pick: (list) => list[Math.floor(next() * list.length)],
  };
}

/** Reads ?seed=N from a query string; falls back to a clock seed for ordinary play. */
export function seedFromQuery(search, fallback) {
  const value = new URLSearchParams(search).get('seed');
  const parsed = value === null ? NaN : Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}
