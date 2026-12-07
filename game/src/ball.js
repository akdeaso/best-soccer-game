// Ball physics: a ball with height that is passed along the turf, shot with lift and curl,
// slowed by drag, bounced off turf and goal frame, saved, blocked, and ruled a goal or out.

import { BALL, PITCH, PLAYER, TEAMS } from './config.js';
import { clamp, distance, lerp, normalize, smoothing } from './geometry.js';

export function createBall() {
  return {
    x: PITCH.centerX, y: PITCH.centerY, z: 0,
    vx: 0, vy: 0, vz: 0,
    curl: 0,            // radians per second the flight bends (decays in flight)
    roll: 0,            // drawn rotation of the panels
    owner: null,        // the player dribbling or holding it
    lastKicker: null,
    lastTouchTeam: -1,
    kind: 'loose',      // 'carried' | 'pass' | 'shot' | 'clear' | 'loose'
    passTarget: null,
    shotBy: null,
    inNet: 0,           // -1 / +1 once it has crossed that goal line
    frozen: false,
    flightTime: 0,
    trail: [],
  };
}

/** Puts a dead ball on a spot (kick-off, corner, goal kick, throw-in). */
export function placeBall(ball, x, y) {
  ball.x = x; ball.y = y; ball.z = 0;
  ball.vx = 0; ball.vy = 0; ball.vz = 0;
  ball.curl = 0;
  ball.owner = null;
  ball.passTarget = null;
  ball.shotBy = null;
  ball.kind = 'loose';
  ball.inNet = 0;
  ball.flightTime = 0;
  ball.trail.length = 0;
}

/** A player brings the ball under control; a pass that reaches a team-mate is counted here. */
export function giveBallTo(match, player) {
  const ball = match.ball;
  const passer = ball.lastKicker;
  if (ball.kind === 'pass' && passer && passer !== player) {
    if (passer.team === player.team) {
      match.stats.passes[player.team] += 1;
      match.events.push({ type: 'passCompleted', team: player.team });
    } else {
      match.events.push({ type: 'interception', team: player.team, x: player.x, y: player.y });
    }
  }
  ball.owner = player;
  ball.kind = 'carried';
  ball.z = 0; ball.vx = 0; ball.vy = 0; ball.vz = 0; ball.curl = 0;
  ball.passTarget = null;
  ball.shotBy = null;
  ball.lastTouchTeam = player.team;
  ball.trail.length = 0;
  player.holdTime = 0;
  player.thinkTimer = 0.2 + match.rng.next() * 0.15;
  match.possession = player.team;
}

/** The one place a ball leaves a boot: sets velocity, lift and curl and tells the match. */
export function kickBall(match, kicker, dirX, dirY, speed, lift, curl, kind) {
  const ball = match.ball;
  let dir = normalize(dirX, dirY);
  if (dir.length === 0) dir = { x: Math.cos(kicker.facing), y: Math.sin(kicker.facing) };
  ball.owner = null;
  ball.x = kicker.x + dir.x * (PLAYER.radius + BALL.radius + 1);
  ball.y = kicker.y + dir.y * (PLAYER.radius + BALL.radius + 1);
  ball.z = 0;
  ball.vx = dir.x * speed;
  ball.vy = dir.y * speed;
  ball.vz = lift;
  ball.curl = curl;
  ball.kind = kind;
  ball.lastKicker = kicker;
  ball.lastTouchTeam = kicker.team;
  ball.passTarget = null;
  ball.shotBy = null;
  ball.flightTime = 0;
  ball.trail.length = 0;
  kicker.kickLock = 0.32;
  kicker.kickSwing = 0.22;
  kicker.charge = 0;
  kicker.facing = Math.atan2(dir.y, dir.x);
  match.possession = kicker.team;
  match.events.push({ type: 'kick', kind, power: speed / BALL.shotSpeedMax, x: ball.x, y: ball.y });
}

/** A pass weighted to arrive at a team-mate's feet, led ahead of the run; long ones are lofted. */
export function passBallTo(match, passer, receiver, lofted = false) {
  let targetX = receiver.x;
  let targetY = receiver.y;
  let speed = BALL.passSpeedMin;
  let lift = 0;
  for (let i = 0; i < 2; i++) {
    const range = distance(passer.x, passer.y, targetX, targetY);
    if (lofted) {
      lift = clamp(120 + range * 0.3, 150, 300);
      const airTime = (2 * lift) / BALL.gravity;
      speed = clamp((0.72 * range) / (airTime * 0.93), 280, BALL.passSpeedMax);
    } else {
      lift = range > 340 ? 85 : 0;
      speed = clamp(BALL.groundDrag * range + BALL.passArrivalSpeed, BALL.passSpeedMin, BALL.passSpeedMax);
    }
    const travel = range / (speed * 0.72);
    targetX = clamp(receiver.x + receiver.vx * travel * 0.9, PITCH.left + 10, PITCH.right - 10);
    targetY = clamp(receiver.y + receiver.vy * travel * 0.9, PITCH.top + 10, PITCH.bottom - 10);
  }
  kickBall(match, passer, targetX - passer.x, targetY - passer.y, speed, lift, 0, 'pass');
  match.ball.passTarget = receiver;
}

/** A pass hit into open grass in a direction, for a runner to chase. */
export function passBallIntoSpace(match, passer, dirX, dirY, power = 0.6) {
  const speed = lerp(BALL.passSpeedMin, BALL.passSpeedMax, clamp(power, 0, 1));
  kickBall(match, passer, dirX, dirY, speed, 0, 0, 'pass');
}

/**
 * A shot: power sets pace and how far it rises, curl (-1..1) bends it. The launch angle is
 * opened up so the bending flight still comes back onto the aim point.
 */
export function shootBallWithCurve(match, shooter, aimX, aimY, power, curl) {
  const strength = clamp(power, 0.15, 1);
  const speed = lerp(BALL.shotSpeedMin, BALL.shotSpeedMax, strength);
  const lift = BALL.shotLiftMin + BALL.shotLiftGain * strength;
  const bend = clamp(curl, -1, 1) * BALL.maxCurl;
  const range = distance(shooter.x, shooter.y, aimX, aimY);
  const aimAngle = Math.atan2(aimY - shooter.y, aimX - shooter.x);
  const launch = aimAngle + solveCurledLaunchOffset(range, speed, bend);
  kickBall(match, shooter, Math.cos(launch), Math.sin(launch), speed, lift, bend, 'shot');
  match.ball.shotBy = shooter;
  match.stats.shots[shooter.team] += 1;
  match.events.push({ type: 'shot', team: shooter.team, power: strength });
}

/** How far to turn the launch away from the aim line so a curling ball ends on the target. */
function solveCurledLaunchOffset(range, speed, bend) {
  if (Math.abs(bend) < 0.01 || range < 20) return 0;
  let offset = 0;
  for (let pass = 0; pass < 3; pass++) {
    offset -= lateralMissOfCurledFlight(range, speed, bend, offset) / range;
  }
  return clamp(offset, -0.6, 0.6);
}

function lateralMissOfCurledFlight(range, speed, bend, offset) {
  const dt = 1 / 60;
  let x = 0, y = 0;
  let vx = Math.cos(offset) * speed;
  let vy = Math.sin(offset) * speed;
  let curl = bend;
  for (let step = 0; step < 150 && x < range; step++) {
    const turn = curl * dt;
    const cos = Math.cos(turn), sin = Math.sin(turn);
    const nvx = vx * cos - vy * sin;
    vy = vx * sin + vy * cos;
    vx = nvx;
    curl *= Math.exp(-BALL.curlDecay * dt);
    const drag = Math.exp(-BALL.airDrag * dt);
    vx *= drag; vy *= drag;
    x += vx * dt; y += vy * dt;
  }
  return y;
}

/** Where the ball will be in a while, ignoring curl (good enough for runners and keepers). */
export function predictBallPosition(ball, seconds) {
  if (ball.owner) {
    return { x: ball.owner.x + ball.owner.vx * seconds, y: ball.owner.y + ball.owner.vy * seconds };
  }
  const reach = (1 - Math.exp(-BALL.groundDrag * seconds)) / BALL.groundDrag;
  return { x: ball.x + ball.vx * reach, y: ball.y + ball.vy * reach };
}

/** Seconds until a ball in the air is low enough to be played. */
export function secondsUntilPlayable(ball) {
  if (ball.owner || ball.z < 16) return 0;
  return (ball.vz + Math.sqrt(ball.vz * ball.vz + 2 * BALL.gravity * (ball.z - 12))) / BALL.gravity;
}

/**
 * Advances the ball one step. Returns null, or what the referee must rule on:
 * { type: 'goal', scoringTeam } or { type: 'out', line, side, x, y, nearMiss }.
 */
export function updateBallPhysics(match, dt) {
  const ball = match.ball;
  const prevX = ball.x;
  const prevY = ball.y;
  if (ball.owner) {
    carryBallAtFeet(ball, dt);
    if (match.phase !== 'play') return null;
    return detectGoalCrossing(match, ball, prevX, prevY) || detectBallOverTouchline(ball);
  }
  if (ball.frozen) return null;

  bendFlightWithCurl(ball, dt);
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  bounceOnTurf(match, ball, dt);
  slowWithDrag(ball, dt);
  ball.flightTime += dt;
  ball.roll += Math.hypot(ball.vx, ball.vy) * dt * 0.06;
  rememberTrail(ball);

  if (ball.inNet !== 0) {
    settleBallInNet(ball);
    return null;
  }
  if (match.phase !== 'play') {
    ball.x = clamp(ball.x, PITCH.left - PITCH.runOff, PITCH.right + PITCH.runOff);
    ball.y = clamp(ball.y, PITCH.top - PITCH.runOff, PITCH.bottom + PITCH.runOff);
    return null;
  }
  if (bounceOffGoalPosts(match, ball)) return null;
  return detectGoalCrossing(match, ball, prevX, prevY) || detectBallOverTouchline(ball);
}

function carryBallAtFeet(ball, dt) {
  const owner = ball.owner;
  const reach = PLAYER.radius + 3;
  const targetX = owner.x + Math.cos(owner.facing) * reach;
  const targetY = owner.y + Math.sin(owner.facing) * reach;
  const blend = smoothing(22, dt);
  const beforeX = ball.x, beforeY = ball.y;
  ball.x = lerp(ball.x, targetX, blend);
  ball.y = lerp(ball.y, targetY, blend);
  ball.z = 0;
  ball.vx = owner.vx; ball.vy = owner.vy; ball.vz = 0;
  ball.roll += Math.hypot(ball.x - beforeX, ball.y - beforeY) * 0.06;
}

function bendFlightWithCurl(ball, dt) {
  if (ball.curl === 0) return;
  const turn = ball.curl * dt;
  const cos = Math.cos(turn), sin = Math.sin(turn);
  const vx = ball.vx * cos - ball.vy * sin;
  ball.vy = ball.vx * sin + ball.vy * cos;
  ball.vx = vx;
  ball.curl *= Math.exp(-BALL.curlDecay * dt);
  if (Math.abs(ball.curl) < 0.02) ball.curl = 0;
}

function bounceOnTurf(match, ball, dt) {
  if (ball.z <= 0 && ball.vz <= 0) { ball.z = 0; ball.vz = 0; return; }
  ball.z += ball.vz * dt;
  ball.vz -= BALL.gravity * dt;
  if (ball.z > 0) return;
  ball.z = 0;
  if (ball.vz < -70) {
    ball.vz = -ball.vz * BALL.bounce;
    ball.vx *= 0.78; ball.vy *= 0.78;
    match.events.push({ type: 'bounce', x: ball.x, y: ball.y });
  } else {
    ball.vz = 0;
  }
}

function slowWithDrag(ball, dt) {
  const drag = Math.exp(-(ball.z > 0 ? BALL.airDrag : BALL.groundDrag) * dt);
  ball.vx *= drag;
  ball.vy *= drag;
  if (ball.z === 0 && Math.hypot(ball.vx, ball.vy) < 7) { ball.vx = 0; ball.vy = 0; }
}

function rememberTrail(ball) {
  ball.trail.push({ x: ball.x, y: ball.y, z: ball.z });
  if (ball.trail.length > BALL.trailLength) ball.trail.shift();
}

/** Posts are round: a ball that clips one rebounds back into play (or in off the post). */
function bounceOffGoalPosts(match, ball) {
  if (ball.z > PITCH.crossbarHeight + 2) return false;
  for (const lineX of [PITCH.left, PITCH.right]) {
    for (const sign of [-1, 1]) {
      const postY = PITCH.centerY + sign * PITCH.goalHalfWidth;
      const dx = ball.x - lineX;
      const dy = ball.y - postY;
      const gap = Math.hypot(dx, dy);
      const touching = BALL.radius + PITCH.postRadius;
      if (gap >= touching || gap < 1e-6) continue;
      const nx = dx / gap, ny = dy / gap;
      const into = ball.vx * nx + ball.vy * ny;
      if (into >= 0) continue;
      ball.vx -= 1.55 * into * nx;
      ball.vy -= 1.55 * into * ny;
      ball.x = lineX + nx * touching;
      ball.y = postY + ny * touching;
      ball.curl = 0;
      ball.kind = 'loose';
      match.events.push({ type: 'woodwork', x: lineX, y: postY });
      return true;
    }
  }
  return false;
}

/** Did the ball cross a goal line this step, and was it between the posts under the bar? */
function detectGoalCrossing(match, ball, prevX, prevY) {
  for (const side of [-1, 1]) {
    const lineX = side > 0 ? PITCH.right : PITCH.left;
    const crossed = side > 0 ? prevX <= lineX && ball.x > lineX : prevX >= lineX && ball.x < lineX;
    if (!crossed) continue;
    const along = (lineX - prevX) / (ball.x - prevX || 1e-6);
    const crossY = prevY + (ball.y - prevY) * along;
    const offCentre = Math.abs(crossY - PITCH.centerY);
    const betweenPosts = offCentre < PITCH.goalHalfWidth - 1;
    if (betweenPosts && ball.z < PITCH.crossbarHeight) {
      ball.inNet = side;
      return { type: 'goal', scoringTeam: TEAMS[0].attackDir === side ? 0 : 1 };
    }
    if (betweenPosts && ball.z < PITCH.crossbarHeight + 7 && !ball.owner) {
      ball.x = lineX - side * 2;
      ball.vx = -ball.vx * 0.45;
      ball.vz = -Math.abs(ball.vz) * 0.3;
      ball.kind = 'loose';
      match.events.push({ type: 'woodwork', x: lineX, y: crossY });
      return null;
    }
    return {
      type: 'out', line: 'goal', side, x: lineX, y: crossY,
      nearMiss: offCentre < PITCH.goalHalfWidth + 55,
    };
  }
  return null;
}

function detectBallOverTouchline(ball) {
  if (ball.y < PITCH.top - BALL.radius) return { type: 'out', line: 'touch', side: -1, x: ball.x, y: PITCH.top };
  if (ball.y > PITCH.bottom + BALL.radius) return { type: 'out', line: 'touch', side: 1, x: ball.x, y: PITCH.bottom };
  return null;
}

/** After a goal the ball stays in the net, pushing it out and dying there. */
function settleBallInNet(ball) {
  const lineX = ball.inNet > 0 ? PITCH.right : PITCH.left;
  const back = lineX + ball.inNet * (PITCH.goalDepth - 5);
  if ((ball.x - back) * ball.inNet > 0) { ball.x = back; ball.vx = -ball.vx * 0.15; }
  const top = PITCH.centerY - PITCH.goalHalfWidth + 5;
  const bottom = PITCH.centerY + PITCH.goalHalfWidth - 5;
  if (ball.y < top) { ball.y = top; ball.vy = -ball.vy * 0.2; }
  if (ball.y > bottom) { ball.y = bottom; ball.vy = -ball.vy * 0.2; }
  ball.vx *= 0.9;
  ball.vy *= 0.9;
}

/**
 * A free ball goes to the nearest player who can reach it. A hard shot is not simply
 * trapped: a keeper catches or parries it, an outfield defender blocks it.
 */
export function tryCollectLooseBall(match) {
  const ball = match.ball;
  if (ball.owner || ball.frozen || ball.inNet !== 0 || ball.flightTime < 0.05) return;
  let taker = null;
  let nearest = Infinity;
  for (const player of match.players) {
    if (player.stunned > 0) continue;
    if (player.kickLock > 0 && ball.lastKicker === player) continue;
    const isKeeper = player.role === 'GK';
    if (ball.z > (isKeeper ? 46 : 18)) continue;
    const reach = isKeeper ? PLAYER.keeperReach + (player.diving > 0 ? 9 : 0) : PLAYER.controlReach;
    const gap = distance(player.x, player.y, ball.x, ball.y);
    if (gap < reach && gap < nearest) { nearest = gap; taker = player; }
  }
  if (!taker) return;

  const pace = Math.hypot(ball.vx, ball.vy);
  const shooter = ball.shotBy;
  if (ball.kind === 'shot' && shooter && shooter.team !== taker.team && pace > 380) {
    if (taker.role === 'GK') {
      match.stats.onTarget[shooter.team] += 1;
      match.events.push({ type: 'save', team: taker.team, x: ball.x, y: ball.y });
      if (pace > 700 && match.rng.chance(0.55)) {
        parryBall(match, ball, taker);
        return;
      }
    } else {
      match.events.push({ type: 'block', team: taker.team, x: ball.x, y: ball.y });
      ball.vx = -ball.vx * 0.3 + match.rng.spread(60);
      ball.vy = ball.vy * 0.4 + match.rng.spread(140);
      ball.vz = 60;
      ball.curl = 0;
      ball.kind = 'loose';
      ball.shotBy = null;
      ball.lastTouchTeam = taker.team;
      ball.lastKicker = taker;
      taker.kickLock = 0.25;
      return;
    }
  }
  giveBallTo(match, taker);
}

/**
 * A shot too hot to hold. One bound for a corner of the goal is tipped round the post and
 * behind for a corner kick; anything else is pushed back out into the box for the rebound.
 */
function parryBall(match, ball, keeper) {
  const away = TEAMS[keeper.team].attackDir;
  const pace = Math.hypot(ball.vx, ball.vy);
  const offCentre = ball.y - PITCH.centerY;
  const wide = offCentre === 0 ? 1 : Math.sign(offCentre);
  if (Math.abs(offCentre) > PITCH.goalHalfWidth * 0.45 && match.rng.chance(0.6)) {
    // Mostly sideways, so the ball clears the post before it reaches the goal line.
    ball.vx = -away * 110;
    ball.vy = wide * (380 + match.rng.next() * 120);
    ball.vz = 150;
  } else {
    ball.vx = away * pace * 0.3;
    ball.vy = (ball.y > keeper.y ? 1 : -1) * (120 + match.rng.next() * 160);
    ball.vz = 130;
  }
  ball.curl = 0;
  ball.kind = 'loose';
  ball.shotBy = null;
  ball.lastTouchTeam = keeper.team;
  ball.lastKicker = keeper;
  keeper.kickLock = 0.4;
}
