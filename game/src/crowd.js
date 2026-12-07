// The crowd: supporters in the stands who bob along with play, rise as the ball nears a
// goal, leap with arms, flags and camera flashes when it crosses the line, and slump when
// their side concedes.

import { TEAMS, VIEW, depthOf } from './config.js';
import { createSeededRandom } from './random.js';

const SKIN_TONES = ['#f1c9a0', '#c98f5f', '#8d5a3b'];
const NEUTRAL_SHIRTS = ['#e8e8ee', '#3d4663', '#5b647f'];

/** Fills the four stands with supporters; each half of the ground backs one club. */
export function createCrowd(seed) {
  const rng = createSeededRandom((seed ^ 0xc0ffee) >>> 0);
  const seats = [];
  const addSeat = (x, y) => {
    // Supporters sit behind the goal their club attacks, so a goal lands right in front of them.
    const team = x < VIEW.width / 2 ? 1 : 0;
    const club = TEAMS[team];
    const pick = rng.next();
    const color = pick < 0.62 ? club.shirt : pick < 0.8 ? club.trim : rng.pick(NEUTRAL_SHIRTS);
    seats.push({
      x: x + rng.spread(1.5), y,
      team, color,
      skin: rng.pick(SKIN_TONES),
      phase: rng.range(0, Math.PI * 2),
      speed: rng.range(2.2, 3.4),
      flag: rng.chance(0.07),
    });
  };
  for (let row = 0; row < 4; row++) {
    for (let x = 14 + (row % 2) * 6; x < VIEW.width - 8; x += 12) addSeat(x, 9 + row * 11);
  }
  for (let row = 0; row < 2; row++) {
    for (let x = 14 + (row % 2) * 6; x < VIEW.width - 8; x += 12) addSeat(x, 705 + row * 11);
  }
  for (let column = 0; column < 3; column++) {
    for (let y = 70 + (column % 2) * 6; y < 692; y += 12) {
      addSeat(9 + column * 11, y);
      addSeat(VIEW.width - 9 - column * 11, y);
    }
  }
  seats.sort((a, b) => (a.color < b.color ? -1 : a.color > b.color ? 1 : 0));
  return { rng, seats, clock: 0, excitement: [0.15, 0.15], jump: [0, 0], flashes: [] };
}

/** Lifts one side's supporters (0..1); used for shots, saves and near misses. */
export function exciteCrowd(crowd, team, amount) {
  crowd.excitement[team] = Math.min(1, crowd.excitement[team] + amount);
}

/** The ball crossed the line: the scorers' half of the ground erupts, the other half sinks. */
export function celebrateGoalInStands(crowd, scoringTeam) {
  crowd.jump[scoringTeam] = 1;
  crowd.excitement[scoringTeam] = 1;
  crowd.excitement[1 - scoringTeam] = 0.02;
  crowd.jump[1 - scoringTeam] = 0;
}

/** How loud the ground is right now, 0..1, for the crowd ambience. */
export function crowdNoiseLevel(crowd) {
  return Math.min(1, Math.max(crowd.excitement[0], crowd.excitement[1]) + Math.max(crowd.jump[0], crowd.jump[1]) * 0.5);
}

/** Supporters react to where the ball is: the nearer their side gets to goal, the louder. */
export function updateCrowd(crowd, match, dt) {
  crowd.clock += dt;
  for (const team of [0, 1]) {
    let mood = 0.15;
    if (match.phase === 'play') {
      const threat = depthOf(team, match.ball.x);
      if (threat > 0.72 && match.possession === team) mood = 0.3 + (threat - 0.72) * 1.6;
    }
    const pull = crowd.excitement[team] > mood ? 0.45 : 1.6;
    crowd.excitement[team] += (mood - crowd.excitement[team]) * Math.min(1, pull * dt);
    crowd.jump[team] = Math.max(0, crowd.jump[team] - dt / 3.4);
    if (crowd.jump[team] > 0.25 && crowd.rng.chance(dt * 26)) {
      const seat = crowd.rng.pick(crowd.seats);
      if (seat.team === team) crowd.flashes.push({ x: seat.x, y: seat.y - 4, life: 0.12 });
    }
  }
  for (const flash of crowd.flashes) flash.life -= dt;
  crowd.flashes = crowd.flashes.filter((flash) => flash.life > 0);
}

/** Draws every supporter; how high each one bounces comes from their side's mood. */
export function drawCrowd(ctx, crowd) {
  const time = crowd.clock;
  let color = '';
  for (const seat of crowd.seats) {
    const lift = supporterLift(crowd, seat, time);
    if (seat.color !== color) { color = seat.color; ctx.fillStyle = color; }
    ctx.fillRect(seat.x - 3.5, seat.y - lift, 7, 8);
    if (crowd.jump[seat.team] > 0.15) {
      ctx.fillRect(seat.x - 5.5, seat.y - lift - 5, 2, 6);
      ctx.fillRect(seat.x + 3.5, seat.y - lift - 5, 2, 6);
    }
  }
  for (const tone of SKIN_TONES) {
    ctx.fillStyle = tone;
    for (const seat of crowd.seats) {
      if (seat.skin !== tone) continue;
      ctx.fillRect(seat.x - 2, seat.y - supporterLift(crowd, seat, time) - 4, 4, 4);
    }
  }
  drawSupporterFlags(ctx, crowd, time);
  ctx.fillStyle = '#ffffff';
  for (const flash of crowd.flashes) {
    ctx.fillRect(flash.x - 2, flash.y - 2, 4, 4);
    ctx.fillRect(flash.x - 5, flash.y - 0.5, 10, 1);
    ctx.fillRect(flash.x - 0.5, flash.y - 5, 1, 10);
  }
}

function supporterLift(crowd, seat, time) {
  const mood = crowd.excitement[seat.team];
  const jump = crowd.jump[seat.team];
  const height = 0.8 + mood * 4.5 + jump * 10;
  return Math.abs(Math.sin(time * seat.speed * (1 + jump * 1.4) + seat.phase)) * height;
}

function drawSupporterFlags(ctx, crowd, time) {
  for (const seat of crowd.seats) {
    if (!seat.flag) continue;
    const mood = crowd.excitement[seat.team] + crowd.jump[seat.team];
    if (mood < 0.25) continue;
    const club = TEAMS[seat.team];
    const sway = Math.sin(time * 6 + seat.phase) * (3 + mood * 5);
    const topY = seat.y - 20 - mood * 4;
    ctx.strokeStyle = '#d8d8d8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(seat.x, seat.y - 2);
    ctx.lineTo(seat.x + sway * 0.4, topY);
    ctx.stroke();
    ctx.fillStyle = club.shirt;
    ctx.beginPath();
    ctx.moveTo(seat.x + sway * 0.4, topY);
    ctx.lineTo(seat.x + sway * 0.4 + 13 + sway * 0.3, topY + 3 + sway * 0.3);
    ctx.lineTo(seat.x + sway * 0.3, topY + 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = club.trim;
    ctx.fillRect(seat.x + sway * 0.4 + 2, topY + 2.5, 5, 2);
  }
}
