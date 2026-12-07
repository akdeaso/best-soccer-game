// Small 2D vector and easing helpers shared by the simulation and the renderer.

export function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

export function lerp(from, to, t) {
  return from + (to - from) * t;
}

export function distance(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

/** Unit vector of (x, y) with its original length; a zero vector stays zero. */
export function normalize(x, y) {
  const length = Math.hypot(x, y);
  if (length < 1e-6) return { x: 0, y: 0, length: 0 };
  return { x: x / length, y: y / length, length };
}

/** Frame-rate independent smoothing factor: lerp(a, b, smoothing(rate, dt)). */
export function smoothing(rate, dt) {
  return 1 - Math.exp(-rate * dt);
}

/** Turns an angle toward another along the shorter way round. */
export function turnToward(from, to, t) {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta * t;
}

/** Distance from a point to the segment a-b, and how far along the segment the foot lies. */
export function distanceToSegment(px, py, ax, ay, bx, by) {
  const sx = bx - ax;
  const sy = by - ay;
  const lengthSq = sx * sx + sy * sy;
  const along = lengthSq < 1e-6 ? 0 : clamp(((px - ax) * sx + (py - ay) * sy) / lengthSq, 0, 1);
  return { distance: Math.hypot(px - (ax + sx * along), py - (ay + sy * along)), along };
}

/** Overshooting ease for pops (banner, score bump). */
export function easeOutBack(t) {
  const c = 1.70158;
  const u = clamp(t, 0, 1) - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
}

export function easeOutCubic(t) {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}
