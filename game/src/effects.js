// Game feel: one feedback call per match event fires a bundle sized to the moment, built
// from screen shake (decaying trauma), hit-stop, a screen flash, goal confetti, turf puffs
// and the pop-in banner. Nothing here touches the simulation; it only dresses it.

import { VIEW } from './config.js';
import { createSeededRandom } from './random.js';

export function createEffects(seed) {
  return {
    rng: createSeededRandom((seed ^ 0x5eed1e) >>> 0),
    clock: 0,
    trauma: 0,        // 0..1, shake strength is trauma squared
    hitStop: 0,       // real seconds of slowed time left
    flash: 0,         // 0..1 white-out that fades
    flashColor: '#ffffff',
    netBulge: 0,      // 0..1, the goal net pushed out by the ball
    scorePop: [0, 0], // 0..1 bump of each side's scoreboard digit
    confetti: [],
    puffs: [],
    banner: null,     // { title, subtitle, color, age, duration }
  };
}

/** Fires the feedback bundle for an event tier: 'small', 'medium' or 'large'. */
export function triggerFeedback(effects, tier, x, y) {
  if (tier === 'small') {
    spawnTurfPuff(effects, x, y, 3);
  } else if (tier === 'medium') {
    addScreenShake(effects, 0.32);
    requestHitStop(effects, 0.05);
    spawnTurfPuff(effects, x, y, 8);
  } else {
    addScreenShake(effects, 0.9);
    requestHitStop(effects, 0.13);
    flashScreen(effects, 0.75, '#ffffff');
    spawnTurfPuff(effects, x, y, 14);
  }
}

/** Shake adds up to a cap instead of restarting, and always decays back to rest. */
export function addScreenShake(effects, amount) {
  effects.trauma = Math.min(1, effects.trauma + amount);
}

/** Only a longer stop replaces a running one, so overlapping hits cannot cut it short. */
export function requestHitStop(effects, seconds) {
  effects.hitStop = Math.max(effects.hitStop, seconds);
}

export function flashScreen(effects, strength, color) {
  effects.flash = Math.max(effects.flash, strength);
  effects.flashColor = color;
}

/** Paper in the scorers' colours bursts from both top corners and rains across the screen. */
export function launchGoalConfetti(effects, colors) {
  const rng = effects.rng;
  for (let i = 0; i < 110; i++) {
    const fromLeft = i % 2 === 0;
    const burst = i < 70;
    effects.confetti.push({
      x: burst ? (fromLeft ? -10 : VIEW.width + 10) : rng.range(0, VIEW.width),
      y: burst ? rng.range(40, 160) : rng.range(-140, -10),
      vx: burst ? (fromLeft ? 1 : -1) * rng.range(180, 620) : rng.spread(60),
      vy: burst ? rng.range(-420, -60) : rng.range(40, 160),
      spin: rng.spread(9),
      angle: rng.range(0, 6.28),
      size: rng.range(5, 10),
      color: colors[i % colors.length],
      life: rng.range(2.2, 3.6),
    });
  }
}

/** Grass and dust kicked up at a point on the pitch (world coordinates). */
export function spawnTurfPuff(effects, x, y, count) {
  const rng = effects.rng;
  for (let i = 0; i < count; i++) {
    const life = rng.range(0.25, 0.55);
    effects.puffs.push({
      x, y,
      vx: rng.spread(70), vy: rng.spread(70) - 20,
      size: rng.range(1.5, 3.5),
      color: rng.chance(0.5) ? '#9bd66f' : '#d9c79a',
      life, maxLife: life,
    });
  }
}

export function showBanner(effects, title, subtitle, color, duration) {
  effects.banner = { title, subtitle, color, age: 0, duration };
}

/** How much simulated time a real step is worth: almost none while a hit-stop runs. */
export function timeScaleDuringHitStop(effects) {
  return effects.hitStop > 0 ? 0.05 : 1;
}

/** Advances every effect by real time, so shake and banners keep moving through hit-stop. */
export function updateEffects(effects, dt) {
  effects.clock += dt;
  effects.hitStop = Math.max(0, effects.hitStop - dt);
  effects.trauma = Math.max(0, effects.trauma - 1.25 * dt);
  effects.flash = Math.max(0, effects.flash - 2.4 * dt);
  effects.netBulge = Math.max(0, effects.netBulge - 1.6 * dt);
  effects.scorePop[0] = Math.max(0, effects.scorePop[0] - 1.4 * dt);
  effects.scorePop[1] = Math.max(0, effects.scorePop[1] - 1.4 * dt);

  for (const piece of effects.confetti) {
    piece.vy += 330 * dt;
    piece.vx *= Math.exp(-1.6 * dt);
    piece.vy = Math.min(piece.vy, 210);
    piece.x += (piece.vx + Math.sin(effects.clock * 5 + piece.angle) * 40) * dt;
    piece.y += piece.vy * dt;
    piece.angle += piece.spin * dt;
    piece.life -= dt;
  }
  effects.confetti = effects.confetti.filter((piece) => piece.life > 0 && piece.y < VIEW.height + 20);

  for (const puff of effects.puffs) {
    puff.x += puff.vx * dt;
    puff.y += puff.vy * dt;
    puff.vx *= Math.exp(-4 * dt);
    puff.vy *= Math.exp(-4 * dt);
    puff.life -= dt;
  }
  effects.puffs = effects.puffs.filter((puff) => puff.life > 0);

  if (effects.banner) {
    effects.banner.age += dt;
    if (effects.banner.age >= effects.banner.duration) effects.banner = null;
  }
}

/** Camera offset from trauma: smooth summed sines, never a per-frame random buzz. */
export function cameraShakeOffset(effects) {
  const shake = effects.trauma * effects.trauma;
  if (shake <= 0) return { x: 0, y: 0, roll: 0 };
  const t = effects.clock * 30;
  return {
    x: 14 * shake * Math.sin(t * 1.7),
    y: 9 * shake * Math.sin(t * 2.3 + 1.3),
    roll: 0.012 * shake * Math.sin(t * 1.1),
  };
}
