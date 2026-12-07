// Match state and the laws of the game: score, clock, halves, the phase machine
// (menu, kickoff, play, deadball, goal, halftime, fulltime), restarts and the final whistle.

import { MATCH, PITCH, PLAYER, STAMINA, TEAMS, ownGoalX } from './config.js';
import { createSeededRandom } from './random.js';
import { createBall, giveBallTo, placeBall, tryCollectLooseBall, updateBallPhysics } from './ball.js';
import {
  attemptTackle, choosePlayerNearestBall, controlActivePlayer, createSquads, movePlayer, placeTeamsForKickoff, separatePlayers,
  steerPlayerToward, switchToPlayerNearestBall, tickPlayerTimers, updateStamina,
} from './players.js';
import { updateTeamAI } from './ai.js';
import { distance } from './geometry.js';

/** A new match waiting on the menu. humanTeam -1 lets the AI play both sides (demo, shots). */
export function createMatch(seed, humanTeam = 0) {
  const match = {
    seed,
    rng: createSeededRandom(seed),
    humanTeam,
    phase: 'menu',
    phaseTimer: 0,
    time: 0,            // simulated seconds since the match object was made
    clock: 0,           // seconds of open play, 0..halfSeconds * halves
    half: 1,
    score: [0, 0],
    goals: [],          // { team, name, minute, ownGoal }
    lastGoal: null,
    players: createSquads(),
    ball: createBall(),
    activePlayer: null,
    lastActive: null,   // the last player the human controlled, kept for the HUD between phases
    spotlight: null,    // demo matches: the player the HUD follows in place of a human's
    switchCooldown: 0,
    possession: 0,
    restart: null,      // { kind, team, x, y, taker } while the ball is dead
    notice: null,       // { text, timer } short referee call shown on the HUD
    board: { timer: 0, ballX: PITCH.centerX, ballY: PITCH.centerY, presser: [null, null], cover: [null, null] },
    stats: createMatchStats(),
    events: [],         // drained by main.js every step: sound, juice and crowd hooks
  };
  placeTeamsForKickoff(match, 0);
  return match;
}

function createMatchStats() {
  return { shots: [0, 0], onTarget: [0, 0], passes: [0, 0], tackles: [0, 0], possession: [0, 0] };
}

/** Leaves the menu: first whistle of a fresh match. */
export function startMatch(match) {
  match.clock = 0;
  match.half = 1;
  match.score = [0, 0];
  match.goals = [];
  match.lastGoal = null;
  match.stats = createMatchStats();
  match.notice = null;
  for (const player of match.players) {
    player.stamina = STAMINA.max;
    player.exhausted = false;
  }
  beginKickoff(match, 0);
}

/** Play again from the result screen or the pause menu. */
export function restartMatch(match) {
  match.events.length = 0;
  startMatch(match);
}

/** The match clock as the scoreboard shows it: 90 football minutes squeezed into two halves. */
export function formatMatchClock(match) {
  const footballSeconds = Math.floor((match.clock / MATCH.halfSeconds) * MATCH.minutesPerHalf * 60);
  const minutes = Math.floor(footballSeconds / 60);
  const seconds = footballSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function matchMinute(match) {
  return Math.min(90, Math.floor((match.clock / MATCH.halfSeconds) * MATCH.minutesPerHalf) + 1);
}

/** Share of open play each side has had the ball, in percent. */
export function possessionShare(match) {
  const total = match.stats.possession[0] + match.stats.possession[1];
  if (total <= 0) return [50, 50];
  const first = Math.round((match.stats.possession[0] / total) * 100);
  return [first, 100 - first];
}

/**
 * Advances the whole match by one fixed step. `controls` carries the human's input for
 * this step, or null when the AI plays both sides.
 */
export function stepMatch(match, dt, controls) {
  match.time += dt;
  if (match.notice && (match.notice.timer -= dt) <= 0) match.notice = null;
  const ball = match.ball;
  for (const player of match.players) player.hasBall = ball.owner === player;
  if (match.activePlayer) match.lastActive = match.activePlayer;

  switch (match.phase) {
    case 'kickoff': waitForKickoffWhistle(match, dt); break;
    case 'play': playOpenPlay(match, dt, controls); break;
    case 'deadball': walkToRestart(match, dt); break;
    case 'goal': celebrateGoal(match, dt); break;
    case 'halftime': waitThroughHalfTime(match, dt); break;
    case 'fulltime': standAfterFinalWhistle(match, dt); break;
    default: break;
  }
}

function playOpenPlay(match, dt, controls) {
  advanceMatchClock(match, dt);
  match.switchCooldown -= dt;
  const humanPlays = Boolean(controls) && match.humanTeam >= 0;
  if (humanPlays) {
    switchToPlayerNearestBall(match);
  } else {
    // Demo match: no one is controlled, but the HUD still follows the player a human would have.
    match.activePlayer = null;
    const before = match.spotlight;
    match.spotlight = choosePlayerNearestBall(match, 0, before, false, match.switchCooldown <= 0);
    if (match.spotlight !== before) match.switchCooldown = 0.45;
  }

  updateTeamAI(match, dt);
  if (humanPlays) controlActivePlayer(match, controls, dt);
  for (const player of match.players) {
    updateStamina(player, dt);
    tickPlayerTimers(player, dt);
  }
  separatePlayers(match.players);
  contestBallAtFeet(match);

  const ruling = updateBallPhysics(match, dt);
  if (ruling) {
    applyRefereeRuling(match, ruling);
    return;
  }
  tryCollectLooseBall(match);

  const shotInFlight = !match.ball.owner && match.ball.kind === 'shot';
  const limit = MATCH.halfSeconds * match.half;
  if (match.clock >= limit && !(shotInFlight && match.clock < limit + 2)) {
    if (match.half < MATCH.halves) blowHalfTimeWhistle(match);
    else blowFinalWhistle(match);
  }
}

function advanceMatchClock(match, dt) {
  match.clock += dt;
  match.stats.possession[match.possession] += dt;
}

/** Any rival close enough to the ball at a carrier's feet challenges for it. */
function contestBallAtFeet(match) {
  const carrier = match.ball.owner;
  if (!carrier) return;
  for (const player of match.players) {
    if (player.team === carrier.team) continue;
    if (attemptTackle(match, player)) return;
  }
}

function applyRefereeRuling(match, ruling) {
  const ball = match.ball;
  if (ruling.type === 'goal') {
    awardGoal(match, ruling.scoringTeam);
    return;
  }
  const lastTouch = ball.lastTouchTeam < 0 ? 0 : ball.lastTouchTeam;
  const other = 1 - lastTouch;
  if (ruling.line === 'touch') {
    const x = Math.min(Math.max(ruling.x, PITCH.left + 12), PITCH.right - 12);
    beginDeadBall(match, 'throwIn', other, x, ruling.y - ruling.side * 6);
    return;
  }
  if (ball.kind === 'shot' && ruling.nearMiss) match.events.push({ type: 'nearMiss', x: ruling.x, y: ruling.y });
  const defending = ownGoalX(0) === ruling.x ? 0 : 1;
  const nearSide = ruling.y < PITCH.centerY ? -1 : 1;
  if (lastTouch === defending) {
    const cornerY = nearSide < 0 ? PITCH.top + 6 : PITCH.bottom - 6;
    beginDeadBall(match, 'corner', 1 - defending, ruling.x - ruling.side * 6, cornerY);
  } else {
    beginDeadBall(match, 'goalKick', defending, ruling.x - ruling.side * PITCH.sixYardDepth, PITCH.centerY + nearSide * 50);
  }
}

/** The ball crossed the line between the posts: score, remember the scorer, celebrate. */
export function awardGoal(match, scoringTeam) {
  const ball = match.ball;
  const scorer = ball.shotBy || ball.owner || ball.lastKicker;
  const ownGoal = Boolean(scorer) && scorer.team !== scoringTeam;
  if (ball.kind === 'shot' && !ownGoal) match.stats.onTarget[scoringTeam] += 1;
  if (ball.owner) {
    ball.vx = ball.owner.vx; ball.vy = ball.owner.vy;
    ball.owner = null;
    ball.inNet = TEAMS[scoringTeam].attackDir;
  }
  match.score[scoringTeam] += 1;
  match.lastGoal = {
    team: scoringTeam,
    name: scorer ? scorer.name : TEAMS[scoringTeam].short,
    number: scorer ? scorer.number : 0,
    scorer: scorer || null,
    minute: matchMinute(match),
    ownGoal,
  };
  match.goals.push(match.lastGoal);
  match.phase = 'goal';
  match.phaseTimer = MATCH.goalCelebration;
  match.activePlayer = null;
  match.events.push({ type: 'goal', team: scoringTeam, x: ball.x, y: ball.y });
}

function celebrateGoal(match, dt) {
  const goal = match.lastGoal;
  for (const player of match.players) {
    const celebrating = player.team === goal.team && !goal.ownGoal && goal.scorer && player.role !== 'GK';
    if (celebrating && player !== goal.scorer) steerPlayerToward(player, goal.scorer.x, goal.scorer.y, false, dt);
    else movePlayer(player, 0, 0, false, dt);
    updateStamina(player, dt);
    tickPlayerTimers(player, dt);
  }
  separatePlayers(match.players);
  updateBallPhysics(match, dt);
  match.phaseTimer -= dt;
  if (match.phaseTimer <= 0) beginKickoff(match, 1 - goal.team);
}

/** Lines the teams up at the centre spot; play starts on the whistle a moment later. */
function beginKickoff(match, team) {
  const taker = placeTeamsForKickoff(match, team);
  placeBall(match.ball, PITCH.centerX, PITCH.centerY);
  match.ball.frozen = true;
  match.ball.lastTouchTeam = team;
  match.phase = 'kickoff';
  match.phaseTimer = MATCH.kickoffDelay;
  match.possession = team;
  match.restart = { kind: 'kickoff', team, x: PITCH.centerX, y: PITCH.centerY, taker };
  match.activePlayer = null;
  match.events.push({ type: 'restart', kind: 'kickoff', team });
}

function waitForKickoffWhistle(match, dt) {
  match.phaseTimer -= dt;
  if (match.phaseTimer > 0) return;
  resumePlayFromRestart(match);
  match.events.push({ type: 'whistle', kind: 'start' });
}

/** Ball out of play: put it on the spot and name the side and player who restart. */
function beginDeadBall(match, kind, team, x, y) {
  const ball = match.ball;
  placeBall(ball, x, y);
  ball.frozen = true;
  ball.lastTouchTeam = team;
  let taker = null;
  let nearest = Infinity;
  for (const player of match.players) {
    if (player.team !== team) continue;
    if ((kind === 'goalKick') !== (player.role === 'GK')) continue;
    const gap = distance(player.x, player.y, x, y);
    if (gap < nearest) { nearest = gap; taker = player; }
  }
  match.phase = 'deadball';
  match.phaseTimer = MATCH.deadBallDelay;
  match.possession = team;
  match.restart = { kind, team, x, y, taker };
  match.activePlayer = null;
  const label = { throwIn: 'THROW-IN', corner: 'CORNER KICK', goalKick: 'GOAL KICK' }[kind];
  match.notice = { text: `${label} · ${TEAMS[team].short}`, timer: 1.6 };
  match.events.push({ type: 'restart', kind, team });
}

function walkToRestart(match, dt) {
  updateTeamAI(match, dt);
  for (const player of match.players) {
    player.sprinting = false;
    updateStamina(player, dt);
    tickPlayerTimers(player, dt);
  }
  separatePlayers(match.players);
  match.phaseTimer -= dt;
  if (match.phaseTimer <= 0) resumePlayFromRestart(match);
}

/** The taker stands over the ball and it is live again. */
function resumePlayFromRestart(match) {
  const restart = match.restart;
  const taker = restart.taker;
  const dir = TEAMS[taker.team].attackDir;
  if (restart.kind !== 'kickoff') {
    taker.x = restart.x - dir * (PLAYER.radius + 3);
    taker.y = restart.y;
    taker.facing = Math.atan2(PITCH.centerY - taker.y, PITCH.centerX - taker.x + dir * 200);
  }
  taker.vx = 0; taker.vy = 0;
  match.ball.frozen = false;
  giveBallTo(match, taker);
  taker.hasBall = true;
  taker.protect = 1.2;
  taker.thinkTimer = 0.35;
  match.restart = null;
  match.phase = 'play';
  match.switchCooldown = 0;
}

function blowHalfTimeWhistle(match) {
  match.phase = 'halftime';
  match.phaseTimer = MATCH.halftimeBreak;
  match.clock = MATCH.halfSeconds * match.half;
  match.activePlayer = null;
  match.events.push({ type: 'whistle', kind: 'half' });
}

function waitThroughHalfTime(match, dt) {
  standAfterFinalWhistle(match, dt);
  match.phaseTimer -= dt;
  if (match.phaseTimer > 0) return;
  match.half += 1;
  for (const player of match.players) {
    player.stamina = Math.min(STAMINA.max, player.stamina + 45);
    player.exhausted = false;
  }
  beginKickoff(match, 1);
}

/** Time is up: the match ends and the result screen takes over. */
export function blowFinalWhistle(match) {
  match.phase = 'fulltime';
  match.clock = MATCH.halfSeconds * MATCH.halves;
  match.activePlayer = null;
  match.events.push({ type: 'whistle', kind: 'full' });
}

function standAfterFinalWhistle(match, dt) {
  for (const player of match.players) {
    movePlayer(player, 0, 0, false, dt);
    updateStamina(player, dt);
    tickPlayerTimers(player, dt);
  }
  updateBallPhysics(match, dt);
}

/** Who won, for the result screen: 0, 1, or -1 for a draw. */
export function matchWinner(match) {
  if (match.score[0] === match.score[1]) return -1;
  return match.score[0] > match.score[1] ? 0 : 1;
}
