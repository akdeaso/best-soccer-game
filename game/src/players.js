// Players: the two squads, how a body runs and tires, tackling, which player the human
// controls, and what the human's keys and mouse make that player do.

import { FORMATION, PITCH, PLAYER, STAMINA, TEAMS, depthOf, pitchSpot, rivalGoalX } from './config.js';
import { giveBallTo, passBallIntoSpace, passBallTo, predictBallPosition, shootBallWithCurve } from './ball.js';
import { clamp, distance, lerp, normalize, smoothing, turnToward } from './geometry.js';

/** Fourteen players: seven per club, one per formation slot. */
export function createSquads() {
  const players = [];
  TEAMS.forEach((club, team) => {
    FORMATION.forEach((slot, index) => {
      players.push({
        id: team * FORMATION.length + index,
        team,
        slot,
        role: slot.role,
        number: slot.number,
        name: club.squad[index],
        x: 0, y: 0, vx: 0, vy: 0,
        facing: club.attackDir > 0 ? 0 : Math.PI,
        stride: 0,
        stamina: STAMINA.max,
        exhausted: false,
        sprinting: false,
        hasBall: false,
        holdTime: 0,       // seconds since this player took the ball
        charge: 0,         // shot power being wound up, 0..1
        charging: false,
        kickLock: 0,       // cannot re-collect own kick while > 0
        kickSwing: 0,      // drawn follow-through
        tackleCooldown: 0,
        stunned: 0,        // beaten in a tackle or after a missed lunge
        protect: 0,        // cannot be tackled (restart taker, just won the ball)
        lunge: 0, lungeX: 0, lungeY: 0,
        diving: 0, diveSide: 0,
        thinkTimer: 0,     // AI: time to the next decision
        reactAt: 0,        // AI keeper: when it may start moving for a shot
        supportSpot: null, // AI: the open space this player is moving into
        intent: 'shape',   // AI: what this player is doing, shown by debug and used by tests
      });
    });
  });
  return players;
}

/** Sprinting empties the tank; a player run dry cannot sprint until partly recovered. */
export function drainStaminaWhileSprinting(player, dt) {
  player.stamina = Math.max(0, player.stamina - STAMINA.sprintDrain * dt);
  if (player.stamina <= STAMINA.exhaustedBelow) player.exhausted = true;
}

/** Walking or jogging refills stamina, standing still refills it faster. */
export function recoverStaminaWhileWalking(player, dt) {
  const resting = Math.hypot(player.vx, player.vy) < 30;
  const rate = resting ? STAMINA.idleRecover : STAMINA.walkRecover;
  player.stamina = Math.min(STAMINA.max, player.stamina + rate * dt);
  if (player.exhausted && player.stamina >= STAMINA.recoveredAbove) player.exhausted = false;
}

export function updateStamina(player, dt) {
  if (player.sprinting) drainStaminaWhileSprinting(player, dt);
  else recoverStaminaWhileWalking(player, dt);
}

/** Top speed right now: sprint or jog, slower when tired and a touch slower on the ball. */
export function topSpeedOf(player) {
  const base = player.sprinting ? PLAYER.sprintSpeed : PLAYER.jogSpeed;
  const fatigue = 1 - STAMINA.tiredSpeedLoss * (1 - player.stamina / STAMINA.max);
  return base * fatigue * (player.hasBall ? PLAYER.dribbleFactor : 1);
}

/** Moves a body along a wanted direction (length up to 1) with acceleration, not snapping. */
export function movePlayer(player, dirX, dirY, wantSprint, dt, speedScale = 1) {
  if (player.stunned > 0) { dirX = 0; dirY = 0; wantSprint = false; }
  let length = Math.hypot(dirX, dirY);
  if (length > 1) { dirX /= length; dirY /= length; length = 1; }
  player.sprinting = wantSprint && length > 0.15 && !player.exhausted;
  const top = topSpeedOf(player) * speedScale;
  let wantVx = dirX * top;
  let wantVy = dirY * top;
  let response = PLAYER.acceleration;
  if (player.lunge > 0) {
    wantVx = player.lungeX * PLAYER.lungeSpeed;
    wantVy = player.lungeY * PLAYER.lungeSpeed;
    response = 30;
  }
  const blend = smoothing(response, dt);
  player.vx = lerp(player.vx, wantVx, blend);
  player.vy = lerp(player.vy, wantVy, blend);
  player.x = clamp(player.x + player.vx * dt, PITCH.left - PITCH.runOff, PITCH.right + PITCH.runOff);
  player.y = clamp(player.y + player.vy * dt, PITCH.top - PITCH.runOff, PITCH.bottom + PITCH.runOff);
  const speed = Math.hypot(player.vx, player.vy);
  if (speed > 12) {
    player.facing = turnToward(player.facing, Math.atan2(player.vy, player.vx), smoothing(14, dt));
    player.stride += speed * dt * 0.085;
  }
}

/** Runs toward a point and eases off on arrival instead of orbiting it. */
export function steerPlayerToward(player, targetX, targetY, wantSprint, dt, speedScale = 1) {
  const to = normalize(targetX - player.x, targetY - player.y);
  if (to.length < 3) {
    movePlayer(player, 0, 0, false, dt, speedScale);
    return;
  }
  const ease = Math.min(1, to.length / 26);
  movePlayer(player, to.x * ease, to.y * ease, wantSprint && to.length > 55, dt, speedScale);
}

export function tickPlayerTimers(player, dt) {
  player.kickLock = Math.max(0, player.kickLock - dt);
  player.kickSwing = Math.max(0, player.kickSwing - dt);
  player.tackleCooldown = Math.max(0, player.tackleCooldown - dt);
  player.stunned = Math.max(0, player.stunned - dt);
  player.protect = Math.max(0, player.protect - dt);
  player.diving = Math.max(0, player.diving - dt);
  if (player.lunge > 0) {
    player.lunge -= dt;
    if (player.lunge <= 0 && !player.hasBall) player.stunned = Math.max(player.stunned, 0.26);
  }
  if (player.hasBall) player.holdTime += dt;
}

/** Bodies cannot overlap: any two players standing on each other are pushed apart. */
export function separatePlayers(players) {
  const minGap = PLAYER.radius * 1.7;
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i], b = players[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const gap = Math.hypot(dx, dy);
      if (gap >= minGap || gap < 1e-4) continue;
      const push = (minGap - gap) / 2;
      const nx = dx / gap, ny = dy / gap;
      a.x -= nx * push; a.y -= ny * push;
      b.x += nx * push; b.y += ny * push;
    }
  }
}

/** Where a slot stands for the kick-off: everyone in their own half. */
export function kickoffSpot(player) {
  return pitchSpot(player.team, Math.min(player.slot.depth, 0.4), player.slot.width);
}

/** Lines both teams up for a kick-off and returns the player who takes it. */
export function placeTeamsForKickoff(match, kickingTeam) {
  let taker = null;
  for (const player of match.players) {
    const spot = kickoffSpot(player);
    const dir = TEAMS[player.team].attackDir;
    player.x = spot.x; player.y = spot.y;
    if (player.role === 'FWD' && player.team === kickingTeam) {
      player.x = PITCH.centerX - dir * (PLAYER.radius + 4);
      player.y = PITCH.centerY;
      taker = player;
    }
    player.vx = 0; player.vy = 0;
    player.facing = dir > 0 ? 0 : Math.PI;
    player.sprinting = false;
    player.charge = 0; player.charging = false;
    player.stunned = 0; player.lunge = 0; player.diving = 0;
    player.kickLock = 0; player.tackleCooldown = 0; player.protect = 0;
    player.supportSpot = null;
    player.reactAt = 0;
  }
  return taker;
}

/** Where a slot wants to be in open play: the shape slides with the ball and with possession. */
export function formationSpot(match, player) {
  const slot = player.slot;
  const team = player.team;
  const dir = TEAMS[team].attackDir;
  const ball = match.ball;
  const ballDepth = clamp(depthOf(team, ball.x), 0, 1);
  const attacking = match.possession === team;
  let depth = lerp(slot.depthMin, slot.depthMax, ballDepth);
  if (player.role !== 'GK') depth += attacking ? 0.05 : -0.04;
  const ballWidth = ((ball.y - PITCH.centerY) / ((PITCH.bottom - PITCH.top) / 2)) * dir;
  const width = clamp(slot.width * (attacking ? 1 : 0.78) + ballWidth * 0.22, -0.92, 0.92);
  return pitchSpot(team, clamp(depth, 0.03, 0.94), width);
}

/**
 * The player a team's human would control: whoever has the ball, else the team-mate a pass
 * is going to, else the outfield player nearest the ball (with a margin, and a cooldown the
 * caller checks, so control does not flicker). `forced` skips to the next nearest.
 */
export function choosePlayerNearestBall(match, team, current, forced, mayChange) {
  const ball = match.ball;
  if (ball.owner && ball.owner.team === team) return ball.owner.role === 'GK' ? current : ball.owner;
  if (!ball.owner && ball.passTarget && ball.passTarget.team === team && ball.passTarget.role !== 'GK') {
    return ball.passTarget;
  }
  const spot = predictBallPosition(ball, 0.3);
  const outfield = match.players
    .filter((player) => player.team === team && player.role !== 'GK')
    .sort((a, b) => distance(a.x, a.y, spot.x, spot.y) - distance(b.x, b.y, spot.x, spot.y));
  if (!current) return outfield[0];
  if (forced) return outfield[0] === current ? outfield[1] : outfield[0];
  if (!mayChange || outfield[0] === current) return current;
  const currentGap = distance(current.x, current.y, spot.x, spot.y);
  const bestGap = distance(outfield[0].x, outfield[0].y, spot.x, spot.y);
  return currentGap - bestGap > 42 ? outfield[0] : current;
}

/** Hands the human the player nearest the ball (Q forces a switch to the next nearest). */
export function switchToPlayerNearestBall(match, forced = false) {
  const current = match.activePlayer;
  const mayChange = match.switchCooldown <= 0 && !(current && current.lunge > 0);
  const next = choosePlayerNearestBall(match, match.humanTeam, current, forced, mayChange);
  if (next === current) return;
  if (current) { current.charge = 0; current.charging = false; }
  match.activePlayer = next;
  match.switchCooldown = 0.45;
}

/** A committed slide toward a point: longer reach, but a miss leaves the player on the turf. */
export function startLungeTackle(match, player, targetX, targetY) {
  if (player.lunge > 0 || player.stunned > 0 || player.tackleCooldown > 0.2) return;
  const to = normalize(targetX - player.x, targetY - player.y);
  if (to.length === 0) return;
  player.lunge = PLAYER.lungeSeconds;
  player.lungeX = to.x;
  player.lungeY = to.y;
  match.events.push({ type: 'lunge', x: player.x, y: player.y });
}

/**
 * A challenge for the ball at the carrier's feet. Shielding the ball (back to the tackler)
 * helps the carrier; sprinting with it or facing a committed lunge makes it easier to win.
 */
export function attemptTackle(match, challenger) {
  const ball = match.ball;
  const carrier = ball.owner;
  if (!carrier || carrier.team === challenger.team) return false;
  if (challenger.stunned > 0 || challenger.tackleCooldown > 0) return false;
  if (carrier.role === 'GK' || carrier.protect > 0) return false;
  const lunging = challenger.lunge > 0;
  const reach = lunging ? PLAYER.lungeReach : PLAYER.tackleReach;
  if (distance(challenger.x, challenger.y, ball.x, ball.y) > reach) return false;

  let odds = 0.46;
  if (lunging) odds += 0.3;
  if (carrier.sprinting) odds += 0.14;
  if (carrier.charging) odds += 0.1;
  const toChallenger = normalize(challenger.x - carrier.x, challenger.y - carrier.y);
  const facingTackler = Math.cos(carrier.facing) * toChallenger.x + Math.sin(carrier.facing) * toChallenger.y;
  if (facingTackler < -0.3) odds -= 0.26;
  if (challenger.role === 'GK') odds = 0.85;
  if (carrier === match.activePlayer) odds *= 0.82;
  if (challenger === match.activePlayer) odds += 0.1;

  challenger.tackleCooldown = PLAYER.tackleCooldown;
  if (match.rng.chance(clamp(odds, 0.05, 0.95))) {
    carrier.stunned = 0.42;
    carrier.charge = 0; carrier.charging = false;
    giveBallTo(match, challenger);
    challenger.protect = 0.6;
    challenger.lunge = 0;
    match.stats.tackles[challenger.team] += 1;
    match.events.push({ type: 'tackle', won: true, team: challenger.team, x: ball.x, y: ball.y });
    return true;
  }
  challenger.stunned = lunging ? 0.42 : 0.28;
  match.events.push({ type: 'tackle', won: false, team: challenger.team, x: ball.x, y: ball.y });
  return false;
}

/** The team-mate a pass in a direction is meant for: close to the aim line first, then near. */
export function pickPassReceiver(match, passer, dirX, dirY) {
  let best = null;
  let bestScore = Infinity;
  for (const mate of match.players) {
    if (mate.team !== passer.team || mate === passer) continue;
    const to = normalize(mate.x - passer.x, mate.y - passer.y);
    if (to.length < 34) continue;
    const alignment = to.x * dirX + to.y * dirY;
    if (alignment < 0.6) continue;
    const score = (1 - alignment) * 900 + to.length * 0.35;
    if (score < bestScore) { bestScore = score; best = mate; }
  }
  return best;
}

/**
 * Applies the human's controls to the active player: run and sprint, pass (key: along the
 * run, mouse: toward the cursor), hold-and-release shot with aim and curl, lunge tackle and
 * manual player switch when defending.
 */
export function controlActivePlayer(match, controls, dt) {
  const player = match.activePlayer;
  if (!player) return;
  const ball = match.ball;
  const idle = Math.hypot(controls.moveX, controls.moveY) < 0.15;

  if (!player.hasBall && idle && ball.passTarget === player) {
    const meet = predictBallPosition(ball, 0.25);
    steerPlayerToward(player, meet.x, meet.y, true, dt);
  } else {
    movePlayer(player, controls.moveX, controls.moveY, controls.sprint, dt);
  }

  if (player.hasBall) {
    const tapped = controls.take('shoot');
    if (controls.shootHeld) {
      player.charging = true;
      player.charge = Math.min(1, player.charge + dt / PLAYER.shotChargeSeconds);
    } else if (player.charging || tapped) {
      releaseHumanShot(match, player, controls);
      return;
    }
    if (controls.take('pass')) playHumanPass(match, player, controls);
    return;
  }

  player.charge = 0;
  player.charging = false;
  const rivalHasBall = ball.owner && ball.owner.team !== player.team;
  const looseBall = !ball.owner && ball.passTarget !== player;
  if ((rivalHasBall || looseBall) && controls.take('pass')) {
    startLungeTackle(match, player, ball.x, ball.y);
  }
  if (controls.take('switchPlayer')) switchToPlayerNearestBall(match, true);
}

function playHumanPass(match, player, controls) {
  let dir = normalize(controls.moveX, controls.moveY);
  if (controls.pointerAim) dir = normalize(controls.pointerAim.x - player.x, controls.pointerAim.y - player.y);
  if (dir.length === 0) dir = { x: Math.cos(player.facing), y: Math.sin(player.facing), length: 1 };
  const receiver = pickPassReceiver(match, player, dir.x, dir.y);
  if (receiver) {
    const far = distance(player.x, player.y, receiver.x, receiver.y) > 420;
    passBallTo(match, player, receiver, far);
  } else {
    passBallIntoSpace(match, player, dir.x, dir.y, 0.55);
  }
}

function releaseHumanShot(match, player, controls) {
  const dir = TEAMS[player.team].attackDir;
  const goalX = rivalGoalX(player.team) + dir * 6;
  const corner = PITCH.goalHalfWidth - 15;
  let aimX = goalX;
  let aimY;
  if (controls.pointerAim) {
    aimX = controls.pointerAim.x;
    aimY = controls.pointerAim.y;
  } else if (Math.abs(controls.moveY) > 0.3) {
    aimY = PITCH.centerY + Math.sign(controls.moveY) * corner;
  } else {
    const keeper = match.players.find((other) => other.team !== player.team && other.role === 'GK');
    aimY = PITCH.centerY + (keeper.y > PITCH.centerY ? -corner : corner);
  }
  const line = normalize(aimX - player.x, aimY - player.y);
  const sideways = line.x * controls.moveY - line.y * controls.moveX;
  const power = Math.max(0.3, player.charge);
  player.charging = false;
  shootBallWithCurve(match, player, aimX, aimY, power, clamp(sideways, -1, 1));
}
