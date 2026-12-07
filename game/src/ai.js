// Match AI in layers: perceive (a shared blackboard a few times a second), decide (press,
// cover, mark, support, receive, dribble, pass, shoot, keep goal), then steer the body.
// The same brain runs the rival club, the human's team-mates and both keepers.

import { AI, BALL, PITCH, PLAYER, TEAMS, depthOf, ownGoalX, rivalGoalX } from './config.js';
import { kickBall, passBallTo, predictBallPosition, secondsUntilPlayable, shootBallWithCurve } from './ball.js';
import { formationSpot, movePlayer, steerPlayerToward } from './players.js';
import { clamp, distance, distanceToSegment, normalize } from './geometry.js';

/** One AI step for every player the human is not steering. */
export function updateTeamAI(match, dt) {
  const board = perceiveMatch(match, dt);
  for (const player of match.players) {
    if (player === match.activePlayer) continue;
    if (player.role === 'GK') {
      controlKeeper(match, player, dt);
      continue;
    }
    if (match.phase === 'deadball') {
      walkToRestartPosition(match, player, dt);
      continue;
    }
    if (player.hasBall) {
      decideCarrierAction(match, player, dt);
      continue;
    }
    const order = chooseOffBallJob(match, player, board, dt);
    steerPlayerToward(player, order.x, order.y, order.sprint && maySprint(player), dt);
  }
}

/** Perception: where the ball is heading and which player of each team should go to it. */
function perceiveMatch(match, dt) {
  const board = match.board;
  board.timer -= dt;
  if (board.timer > 0) return board;
  board.timer = AI.perceptionInterval;
  const spot = predictBallPosition(match.ball, 0.3);
  board.ballX = spot.x;
  board.ballY = spot.y;
  for (const team of [0, 1]) {
    const ranked = match.players
      .filter((player) => player.team === team && player.role !== 'GK')
      .map((player) => ({ player, gap: distance(player.x, player.y, spot.x, spot.y) + (player.stunned > 0 ? 70 : 0) }))
      .sort((a, b) => a.gap - b.gap);
    // Hysteresis: the current presser keeps the job unless a team-mate is clearly nearer.
    const previous = ranked.find((entry) => entry.player === board.presser[team]);
    const first = previous && previous.gap < ranked[0].gap + 30 ? previous : ranked[0];
    board.presser[team] = first.player;
    board.cover[team] = ranked.find((entry) => entry.player !== first.player).player;
  }
  return board;
}

function maySprint(player) {
  if (player.exhausted) return false;
  return player.stamina > AI.pressStaminaFloor || (player.sprinting && player.stamina > 8);
}

/** Decision for a player without the ball: returns a point to run to and whether to sprint. */
function chooseOffBallJob(match, player, board, dt) {
  const ball = match.ball;
  const team = player.team;
  const carrier = ball.owner;
  if (ball.passTarget === player) {
    player.intent = 'receive';
    return runOntoPass(match, player);
  }
  const teamHasBall = carrier ? carrier.team === team : Boolean(ball.passTarget && ball.passTarget.team === team);
  if (teamHasBall) {
    player.intent = 'support';
    return findOpenSpaceForSupport(match, player, dt);
  }
  if (board.presser[team] === player) {
    if (carrier) return pressBallCarrier(match, player, carrier);
    player.intent = 'chase';
    return runOntoPass(match, player);
  }
  if (carrier && board.cover[team] === player) {
    // When the nearest defender is the human's own player, the covering team-mate presses too,
    // so the human is helped rather than left to win the ball alone.
    if (board.presser[team] === match.activePlayer) return pressBallCarrier(match, player, carrier);
    return coverBehindThePress(match, player, carrier);
  }
  return holdDefensiveShape(match, player);
}

/** Pressing: close the carrier down from the goal side, sprinting while the legs allow. */
function pressBallCarrier(match, player, carrier) {
  player.intent = 'press';
  const team = player.team;
  const leadX = carrier.x + carrier.vx * 0.18;
  const leadY = carrier.y + carrier.vy * 0.18;
  const goalSide = normalize(ownGoalX(team) - leadX, PITCH.centerY - leadY);
  const gap = distance(player.x, player.y, carrier.x, carrier.y);
  const offset = Math.min(14, gap * 0.2);
  // The rival club presses hard in its own two thirds and saves its legs high up the pitch.
  const committed = team === match.humanTeam || depthOf(team, carrier.x) < 0.66 || player.stamina > 60;
  return { x: leadX + goalSide.x * offset, y: leadY + goalSide.y * offset, sprint: committed && gap > 42 };
}

/** The second defender drops between the carrier and the goal to cover the presser. */
function coverBehindThePress(match, player, carrier) {
  player.intent = 'cover';
  const goalSide = normalize(ownGoalX(player.team) - carrier.x, PITCH.centerY - carrier.y);
  const x = carrier.x + goalSide.x * 88;
  const y = carrier.y + goalSide.y * 88;
  return { x, y, sprint: distance(player.x, player.y, x, y) > 170 };
}

/** Everyone else keeps the team shape and marks the nearest runner from the goal side. */
function holdDefensiveShape(match, player) {
  player.intent = 'shape';
  const spot = formationSpot(match, player);
  let marked = null;
  let nearest = 125;
  for (const rival of match.players) {
    if (rival.team === player.team || rival.role === 'GK' || rival.hasBall) continue;
    const gap = distance(rival.x, rival.y, spot.x, spot.y);
    if (gap < nearest) { nearest = gap; marked = rival; }
  }
  let x = spot.x;
  let y = spot.y;
  if (marked) {
    const goalSide = normalize(ownGoalX(player.team) - marked.x, PITCH.centerY - marked.y);
    x = spot.x * 0.45 + (marked.x + goalSide.x * 24) * 0.55;
    y = spot.y * 0.45 + (marked.y + goalSide.y * 24) * 0.55;
    player.intent = 'mark';
  }
  return { x, y, sprint: distance(player.x, player.y, x, y) > 105 && player.stamina > 50 };
}

/**
 * Off-the-ball support: around the formation spot, pick the patch of grass that is far from
 * markers, has an open passing lane from the ball, and is not already taken by a team-mate.
 */
function findOpenSpaceForSupport(match, player, dt) {
  player.thinkTimer -= dt;
  if (!player.supportSpot || player.thinkTimer <= 0) {
    player.thinkTimer = AI.supportThinkSeconds * (0.8 + match.rng.next() * 0.4);
    const base = formationSpot(match, player);
    const radius = player.role === 'FWD' ? 95 : 75;
    const turn = match.rng.next() * Math.PI * 2;
    let best = base;
    let bestScore = scoreSupportSpot(match, player, base.x, base.y) + 12;
    for (let i = 0; i < 6; i++) {
      const angle = turn + (i * Math.PI) / 3;
      const x = clamp(base.x + Math.cos(angle) * radius, PITCH.left + 24, PITCH.right - 24);
      const y = clamp(base.y + Math.sin(angle) * radius, PITCH.top + 24, PITCH.bottom - 24);
      const score = scoreSupportSpot(match, player, x, y);
      if (score > bestScore) { bestScore = score; best = { x, y }; }
    }
    player.supportSpot = best;
  }
  const spot = player.supportSpot;
  return { x: spot.x, y: spot.y, sprint: distance(player.x, player.y, spot.x, spot.y) > 85 };
}

function scoreSupportSpot(match, player, x, y) {
  const ball = match.ball;
  let score = 0;
  let openness = 130;
  let laneGap = 60;
  for (const other of match.players) {
    if (other === player) continue;
    const gap = distance(other.x, other.y, x, y);
    if (other.team === player.team) {
      if (gap < 85 && other.role !== 'GK') score -= 60;
      continue;
    }
    openness = Math.min(openness, gap);
    laneGap = Math.min(laneGap, distanceToSegment(other.x, other.y, ball.x, ball.y, x, y).distance);
  }
  score += openness;
  if (laneGap > 26) score += 70;
  if (player.role !== 'DEF') score += depthOf(player.team, x) * 90;
  const fromBall = distance(ball.x, ball.y, x, y);
  if (fromBall < 70) score -= 80;
  if (fromBall > 430) score -= 40;
  return score;
}

/** The point where this player can first meet a moving ball. */
function runOntoPass(match, player) {
  const ball = match.ball;
  const pace = PLAYER.sprintSpeed * 0.9;
  const wait = secondsUntilPlayable(ball) - 0.15;
  let meet = predictBallPosition(ball, 2.6);
  for (let t = 0; t <= 2.6; t += 0.1) {
    if (t < wait) continue;
    const spot = predictBallPosition(ball, t);
    if (distance(player.x, player.y, spot.x, spot.y) <= pace * t + PLAYER.controlReach) { meet = spot; break; }
  }
  return {
    x: clamp(meet.x, PITCH.left - 10, PITCH.right + 10),
    y: clamp(meet.y, PITCH.top - 10, PITCH.bottom + 10),
    sprint: true,
  };
}

/**
 * The player on the ball weighs shooting, each pass and keeping the ball, a few times a
 * second: a shot when the goal is in range and the lane is open, a pass when a team-mate is
 * better placed than the dribble is safe, otherwise carry it around the nearest marker.
 */
export function decideCarrierAction(match, player, dt) {
  const team = player.team;
  const rivals = match.players.filter((other) => other.team !== team);
  const pressure = nearestGap(rivals, player.x, player.y);
  const goalX = rivalGoalX(team);
  const goalRange = distance(player.x, player.y, goalX, PITCH.centerY);
  player.intent = 'dribble';
  player.thinkTimer -= dt;
  if (player.thinkTimer <= 0 && player.holdTime > 0.22) {
    player.thinkTimer = AI.carrierThinkSeconds * (0.8 + match.rng.next() * 0.5);
    if (shotIsOn(match, player, rivals, pressure, goalRange)) {
      takeAiShot(match, player, goalRange);
      return;
    }
    const option = bestPassOption(match, player, rivals, pressure);
    if (option && option.score > valueOfKeepingBall(player, pressure, goalRange)) {
      passBallTo(match, player, option.mate, option.lofted);
      return;
    }
    if (!option && pressure < 32 && depthOf(team, player.x) < 0.35) {
      const dir = TEAMS[team].attackDir;
      kickBall(match, player, dir, match.rng.spread(0.5), 640, 190, 0, 'clear');
      return;
    }
  }
  dribbleAroundPressure(match, player, rivals, dt);
}

function nearestGap(players, x, y) {
  let nearest = Infinity;
  for (const other of players) nearest = Math.min(nearest, distance(other.x, other.y, x, y));
  return nearest;
}

function shotIsOn(match, player, rivals, pressure, goalRange) {
  if (goalRange > AI.shootRange) return false;
  if (Math.abs(player.y - PITCH.centerY) > goalRange * 0.9 + 30) return false;
  const goalX = rivalGoalX(player.team);
  let blocked = false;
  for (const rival of rivals) {
    if (rival.role === 'GK') continue;
    const lane = distanceToSegment(rival.x, rival.y, player.x, player.y, goalX, PITCH.centerY);
    if (lane.distance < 18 && lane.along > 0.05) blocked = true;
  }
  if (goalRange < 150) return true;
  if (blocked) return false;
  return match.rng.chance(0.3 + (pressure < 45 ? 0.3 : 0));
}

function takeAiShot(match, player, goalRange) {
  const keeper = match.players.find((other) => other.team !== player.team && other.role === 'GK');
  const corner = PITCH.goalHalfWidth - 16;
  let side = keeper.y > PITCH.centerY ? -1 : 1;
  if (match.rng.chance(0.25)) side = -side;
  const error = AI.rivalShotError + goalRange * 0.05;
  const aimY = PITCH.centerY + side * corner + match.rng.spread(error);
  const aimX = rivalGoalX(player.team) + TEAMS[player.team].attackDir * 6;
  const power = clamp(0.4 + goalRange / 520, 0.45, 0.92);
  shootBallWithCurve(match, player, aimX, aimY, power, match.rng.spread(0.7));
}

/** Scores every team-mate as a pass: progress up the pitch, how open they are, a clear lane. */
function bestPassOption(match, player, rivals, pressure) {
  const team = player.team;
  let best = null;
  for (const mate of match.players) {
    if (mate.team !== team || mate === player) continue;
    if (mate.role === 'GK' && pressure > 40) continue;
    const range = distance(player.x, player.y, mate.x, mate.y);
    if (range < 60 || range > 520) continue;
    let laneGap = 80;
    for (const rival of rivals) {
      const lane = distanceToSegment(rival.x, rival.y, player.x, player.y, mate.x, mate.y);
      if (lane.along > 0.08) laneGap = Math.min(laneGap, lane.distance);
    }
    let lofted = false;
    let score = 0;
    if (laneGap < 22) {
      if (range < 260) continue;
      lofted = true;
      score -= 0.6;
    }
    const progress = depthOf(team, mate.x) - depthOf(team, player.x);
    const openness = Math.min(nearestGap(rivals, mate.x, mate.y), 110) / 110;
    score += progress * 2.2 + openness * 1.1 + match.rng.spread(0.15);
    if (range > 380) score -= 0.4;
    if (distance(mate.x, mate.y, rivalGoalX(team), PITCH.centerY) < 280) score += 0.5;
    if (!best || score > best.score) best = { mate, score, lofted };
  }
  return best;
}

function valueOfKeepingBall(player, pressure, goalRange) {
  let value = pressure > 90 ? 0.9 : pressure > 45 ? 0.45 : -0.3;
  if (goalRange < 300) value += 0.2;
  if (player.holdTime > 3.5) value -= 0.6;
  return value;
}

/** Dribbling: head for the box, sidestep markers in the way, keep off the touchline. */
function dribbleAroundPressure(match, player, rivals, dt) {
  const team = player.team;
  const dir = TEAMS[team].attackDir;
  const targetX = rivalGoalX(team) - dir * 90;
  const targetY = PITCH.centerY + (player.y - PITCH.centerY) * 0.5;
  const ahead = normalize(targetX - player.x, targetY - player.y);
  let dodgeX = 0;
  let dodgeY = 0;
  let spaceAhead = 200;
  for (const rival of rivals) {
    const toX = rival.x - player.x;
    const toY = rival.y - player.y;
    const gap = Math.hypot(toX, toY);
    const inFront = (toX * ahead.x + toY * ahead.y) / (gap || 1);
    if (inFront < -0.2) continue;
    spaceAhead = Math.min(spaceAhead, gap);
    if (gap > 95) continue;
    const cross = ahead.x * toY - ahead.y * toX;
    const side = cross === 0 ? (player.id % 2 ? 1 : -1) : Math.sign(cross);
    const weight = 1 - gap / 95;
    dodgeX += ahead.y * side * weight;
    dodgeY += -ahead.x * side * weight;
  }
  let moveX = ahead.x + dodgeX * 0.9;
  let moveY = ahead.y + dodgeY * 0.9;
  if (player.y < PITCH.top + 30) moveY += 0.6;
  if (player.y > PITCH.bottom - 30) moveY -= 0.6;
  const heading = normalize(moveX, moveY);
  movePlayer(player, heading.x, heading.y, spaceAhead > 70 && maySprint(player), dt);
}

/** Between restarts players walk to their places and keep their distance from the ball. */
function walkToRestartPosition(match, player, dt) {
  const restart = match.restart;
  if (restart && restart.taker === player) {
    const dir = TEAMS[player.team].attackDir;
    steerPlayerToward(player, restart.x - dir * (PLAYER.radius + 3), restart.y, true, dt, 1.3);
    return;
  }
  const spot = formationSpot(match, player);
  let x = spot.x;
  let y = spot.y;
  if (restart && player.team !== restart.team) {
    const away = normalize(x - restart.x, y - restart.y);
    if (away.length < 100) {
      const push = away.length === 0 ? { x: -TEAMS[player.team].attackDir, y: 0 } : away;
      x = restart.x + push.x * 100;
      y = restart.y + push.y * 100;
    }
  }
  steerPlayerToward(player, clamp(x, PITCH.left + 8, PITCH.right - 8), clamp(y, PITCH.top + 8, PITCH.bottom - 8), true, dt);
}

/**
 * Goalkeeping: react to a shot after a short delay and dive to where it will cross the line,
 * claim loose balls in the box, come out at a striker through on goal, otherwise stay on
 * the arc between ball and goal; with the ball in hand, wait a moment and distribute.
 */
function controlKeeper(match, keeper, dt) {
  const team = keeper.team;
  const dir = TEAMS[team].attackDir;
  const goalX = ownGoalX(team);
  const ball = match.ball;
  if (keeper.hasBall) {
    keeper.intent = 'distribute';
    movePlayer(keeper, 0, 0, false, dt);
    if (keeper.holdTime > AI.keeperHoldSeconds && match.phase === 'play') keeperDistribute(match, keeper);
    return;
  }
  if (match.restart && match.restart.taker === keeper && match.phase === 'deadball') {
    steerPlayerToward(keeper, match.restart.x - dir * (PLAYER.radius + 3), match.restart.y, false, dt, 1.4);
    return;
  }
  if (match.phase === 'play' && keeperReactToShot(match, keeper, goalX + dir * 12, dt)) return;
  keeper.reactAt = 0;

  const ballGap = distance(keeper.x, keeper.y, ball.x, ball.y);
  const inBox = depthOf(team, ball.x) * (PITCH.right - PITCH.left) < PITCH.boxDepth
    && Math.abs(ball.y - PITCH.centerY) < PITCH.boxHalfWidth;
  if (match.phase === 'play' && inBox) {
    const rivals = match.players.filter((other) => other.team !== team);
    const rivalGap = nearestGap(rivals, ball.x, ball.y);
    const loose = !ball.owner && Math.hypot(ball.vx, ball.vy) < 300 && ballGap < rivalGap - 8;
    const throughOnGoal = ball.owner && ball.owner.team !== team && ballGap < 115;
    if (loose || throughOnGoal) {
      keeper.intent = loose ? 'claim' : 'rush';
      steerPlayerToward(keeper, ball.x, ball.y, true, dt, 1.05);
      return;
    }
  }
  keeper.intent = 'guard';
  const toBall = normalize(ball.x - goalX, ball.y - PITCH.centerY);
  const out = clamp(toBall.length * 0.1, 14, 58);
  const x = goalX + dir * Math.max(10, Math.abs(toBall.x) * out);
  const y = PITCH.centerY + clamp(toBall.y * out * 1.6, -PITCH.goalHalfWidth + 8, PITCH.goalHalfWidth - 8);
  steerPlayerToward(keeper, x, y, false, dt);
}

/** True while a shot is coming: the keeper waits out its reaction time, then goes for it. */
function keeperReactToShot(match, keeper, lineX, dt) {
  const ball = match.ball;
  if (ball.owner || ball.inNet !== 0) return false;
  const dir = TEAMS[keeper.team].attackDir;
  const incoming = -dir * ball.vx;
  if (incoming < 180) return false;
  const drag = ball.z > 0 || ball.vz > 0 ? BALL.airDrag : BALL.groundDrag;
  const reach = (drag * Math.abs(ball.x - lineX)) / incoming;
  if (reach >= 1) return false;
  const arrives = -Math.log(1 - reach) / drag;
  if (arrives > 1.5) return false;
  const crossY = ball.y + (ball.vy * (1 - Math.exp(-drag * arrives))) / drag;
  if (Math.abs(crossY - PITCH.centerY) > PITCH.goalHalfWidth + 34) return false;

  keeper.intent = 'save';
  if (keeper.reactAt === 0) keeper.reactAt = match.time + AI.keeperReaction * (0.8 + match.rng.next() * 0.6);
  if (match.time < keeper.reactAt) {
    movePlayer(keeper, 0, 0, false, dt);
    return true;
  }
  const y = clamp(crossY, PITCH.centerY - PITCH.goalHalfWidth + 4, PITCH.centerY + PITCH.goalHalfWidth - 4);
  if (Math.abs(y - keeper.y) > 26 && keeper.diving <= 0 && arrives < 0.6) {
    keeper.diving = 0.45;
    keeper.diveSide = Math.sign(y - keeper.y);
  }
  steerPlayerToward(keeper, lineX, y, true, dt, keeper.diving > 0 ? 1.5 : 1.15);
  return true;
}

function keeperDistribute(match, keeper) {
  const rivals = match.players.filter((other) => other.team !== keeper.team);
  const option = bestPassOption(match, keeper, rivals, 999);
  if (option && nearestGap(rivals, option.mate.x, option.mate.y) > 45) {
    const far = distance(keeper.x, keeper.y, option.mate.x, option.mate.y) > 300;
    passBallTo(match, keeper, option.mate, far || option.lofted);
    return;
  }
  kickBall(match, keeper, TEAMS[keeper.team].attackDir, match.rng.spread(0.4), 600, 260, 0, 'clear');
}
