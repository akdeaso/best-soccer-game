// Drawing, all Canvas 2D: the stadium and marked pitch (painted once to a layer), goals and
// nets, players in their kits, the ball with shadow and speed trail, the scoreboard and
// clock, stamina and shot meters, goal effects, and the menu, pause and full-time screens.

import { BALL, MATCH, PITCH, PLAYER, STAMINA, TEAMS, VIEW } from './config.js';
import { applyCameraTransform } from './camera.js';
import { drawCrowd } from './crowd.js';
import { cameraShakeOffset } from './effects.js';
import { clamp, easeOutBack, easeOutCubic } from './geometry.js';
import { formatMatchClock, matchWinner, possessionShare } from './world.js';

const FONT = '"Segoe UI", "Noto Sans", "Helvetica Neue", Arial, sans-serif';
const AD_BOARDS = ['KOPI SENJA', 'WARUNG GOL', 'ES TEH MANIS', 'BATIK RAYA', 'TARKAM JUARA', 'SAMBAL JOS', 'NUSA NET'];
const INK = '#0c1220';
const DRAW_SCALE = 1.2; // bodies are drawn a little larger than they collide
const SKIN = ['#e9b98a', '#c68d5d', '#a9744a', '#d9a273'];
const HAIR = ['#1a1310', '#2a1a12', '#0d0d0f', '#3a2618'];

export function createRenderer(canvas) {
  const renderer = { canvas, ctx: canvas.getContext('2d'), scale: 1, stadiumLayer: null };
  resizeRenderer(renderer, VIEW.width, VIEW.height, 1);
  return renderer;
}

/** Fits the 16:9 view into the window, sharp on dense screens, and repaints the static layer. */
export function resizeRenderer(renderer, windowWidth, windowHeight, pixelRatio) {
  const fit = Math.min(windowWidth / VIEW.width, windowHeight / VIEW.height);
  const scale = clamp(fit * pixelRatio, 0.5, 2.5);
  const { canvas } = renderer;
  canvas.width = Math.round(VIEW.width * scale);
  canvas.height = Math.round(VIEW.height * scale);
  canvas.style.width = `${Math.round(VIEW.width * fit)}px`;
  canvas.style.height = `${Math.round(VIEW.height * fit)}px`;
  renderer.scale = canvas.width / VIEW.width;
  renderer.stadiumLayer = paintStadiumLayer(renderer.scale);
}

/** One whole frame: world under the camera, then the HUD and screens in view space. */
export function renderFrame(renderer, match, camera, effects, crowd, ui) {
  const { ctx } = renderer;
  ctx.setTransform(renderer.scale, 0, 0, renderer.scale, 0, 0);
  ctx.fillStyle = '#10151f';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);

  ctx.save();
  applyCameraTransform(ctx, camera, cameraShakeOffset(effects));
  ctx.drawImage(renderer.stadiumLayer, 0, 0, VIEW.width, VIEW.height);
  drawCrowd(ctx, crowd);
  drawGoalNets(ctx, match, effects);
  drawTurfPuffs(ctx, effects);
  drawPassTargetRing(ctx, match);
  drawPlayers(ctx, match);
  drawBall(ctx, match.ball); // always over the players: the ball has to read at a glance
  drawGoalFrames(ctx);
  drawActivePlayerMarker(ctx, match, effects);
  ctx.restore();

  drawGoalConfetti(ctx, effects);
  drawScreenFlash(ctx, effects);
  drawScoreboardAndClock(ctx, match, effects);
  if (match.phase !== 'menu' && match.phase !== 'fulltime') {
    drawStaminaBar(ctx, match);
    drawControlsHint(ctx, ui);
    drawRefereeNotice(ctx, match);
  }
  drawBanner(ctx, effects);
  if (match.phase === 'menu') drawMenuScreen(ctx, effects);
  if (match.phase === 'fulltime') drawFullTimeScreen(ctx, match, effects);
  if (ui.paused) drawPauseOverlay(ctx);
  if (ui.muted) drawMutedBadge(ctx);
}

// ---------------------------------------------------------------- stadium (static layer)

function paintStadiumLayer(scale) {
  const layer = document.createElement('canvas');
  layer.width = Math.round(VIEW.width * scale);
  layer.height = Math.round(VIEW.height * scale);
  const ctx = layer.getContext('2d');
  ctx.scale(scale, scale);
  paintStands(ctx);
  paintPitchTurf(ctx);
  drawPitchMarkings(ctx);
  drawAdBoards(ctx);
  return layer;
}

function paintStands(ctx) {
  ctx.fillStyle = '#1a2133';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.fillStyle = '#232c44';
  for (let y = 12; y < 50; y += 11) ctx.fillRect(0, y, VIEW.width, 5);
  for (let y = 699; y < VIEW.height; y += 11) ctx.fillRect(0, y, VIEW.width, 5);
  for (let x = 4; x < 40; x += 11) {
    ctx.fillRect(x, 60, 5, 640);
    ctx.fillRect(VIEW.width - x - 5, 60, 5, 640);
  }
}

function paintPitchTurf(ctx) {
  const pad = PITCH.runOff + 8;
  ctx.fillStyle = '#2d7a3a';
  ctx.fillRect(PITCH.left - pad - 6, PITCH.top - pad + 10, PITCH.right - PITCH.left + (pad + 6) * 2, PITCH.bottom - PITCH.top + pad * 2 - 14);
  const bands = 14;
  const bandWidth = (PITCH.right - PITCH.left) / bands;
  for (let i = 0; i < bands; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#3d9a49' : '#46a852';
    ctx.fillRect(PITCH.left + i * bandWidth, PITCH.top, bandWidth + 0.5, PITCH.bottom - PITCH.top);
  }
}

/** Touchlines, halfway line, centre circle, both penalty areas, six-yard boxes, spots, arcs. */
function drawPitchMarkings(ctx) {
  const { left, right, top, bottom, centerX, centerY } = PITCH;
  ctx.strokeStyle = 'rgba(255,255,255,0.94)';
  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'miter';
  ctx.strokeRect(left, top, right - left, bottom - top);
  ctx.beginPath();
  ctx.moveTo(centerX, top);
  ctx.lineTo(centerX, bottom);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(centerX, centerY, PITCH.centerCircle, 0, Math.PI * 2);
  ctx.stroke();
  fillDot(ctx, centerX, centerY, 4.5);

  for (const side of [-1, 1]) {
    const lineX = side < 0 ? left : right;
    const into = -side;
    ctx.strokeRect(Math.min(lineX, lineX + into * PITCH.boxDepth), centerY - PITCH.boxHalfWidth, PITCH.boxDepth, PITCH.boxHalfWidth * 2);
    ctx.strokeRect(Math.min(lineX, lineX + into * PITCH.sixYardDepth), centerY - PITCH.sixYardHalfWidth, PITCH.sixYardDepth, PITCH.sixYardHalfWidth * 2);
    const spotX = lineX + into * PITCH.penaltySpot;
    fillDot(ctx, spotX, centerY, 4);
    const reach = Math.acos((PITCH.boxDepth - PITCH.penaltySpot) / PITCH.centerCircle);
    ctx.beginPath();
    if (into > 0) ctx.arc(spotX, centerY, PITCH.centerCircle, -reach, reach);
    else ctx.arc(spotX, centerY, PITCH.centerCircle, Math.PI - reach, Math.PI + reach);
    ctx.stroke();
    for (const cornerY of [top, bottom]) {
      // Quarter circle opening into the pitch from each corner flag.
      const quarter = cornerQuarterStart(into, cornerY === top);
      ctx.beginPath();
      ctx.arc(lineX, cornerY, PITCH.cornerArc, quarter, quarter + Math.PI / 2);
      ctx.stroke();
    }
  }
}

/** Start angle of the corner arc: canvas angles run clockwise from +x with y pointing down. */
function cornerQuarterStart(into, isTop) {
  if (into > 0) return isTop ? 0 : -Math.PI / 2;
  return isTop ? Math.PI / 2 : Math.PI;
}

function fillDot(ctx, x, y, radius) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

/** Pitch-side boards with made-up local sponsors. */
function drawAdBoards(ctx) {
  const boardWidth = 160;
  const colors = ['#f4f1e8', '#14213d', '#d9263e', '#ffc21a', '#0f766e'];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 10px ${FONT}`;
  const boardY = 61;
  for (let i = 0; i < 8; i++) {
    const x = i * boardWidth;
    const fill = colors[i % colors.length];
    ctx.fillStyle = fill;
    ctx.fillRect(x + 1, boardY - 7, boardWidth - 2, 13);
    ctx.fillStyle = fill === '#f4f1e8' || fill === '#ffc21a' ? INK : '#ffffff';
    ctx.fillText(AD_BOARDS[(i + 3) % AD_BOARDS.length], x + boardWidth / 2, boardY);
  }
  ctx.fillStyle = '#f4f1e8';
  ctx.fillRect(0, 694, VIEW.width, 4);
  for (const x of [44, VIEW.width - 49]) {
    ctx.fillStyle = '#14213d';
    ctx.fillRect(x, 64, 5, PITCH.centerY - PITCH.goalHalfWidth - 78);
    ctx.fillRect(x, PITCH.centerY + PITCH.goalHalfWidth + 14, 5, 690 - PITCH.centerY - PITCH.goalHalfWidth - 14);
  }
}

// ---------------------------------------------------------------- goals

/** The floor and back of each net, under the players; the back bulges where a goal hit it. */
function drawGoalNets(ctx, match, effects) {
  for (const side of [-1, 1]) {
    const lineX = side < 0 ? PITCH.left : PITCH.right;
    const backX = lineX + side * PITCH.goalDepth;
    const top = PITCH.centerY - PITCH.goalHalfWidth;
    const bottom = PITCH.centerY + PITCH.goalHalfWidth;
    ctx.fillStyle = 'rgba(12,18,32,0.42)';
    ctx.fillRect(Math.min(lineX, backX), top, PITCH.goalDepth, bottom - top);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 7; x < PITCH.goalDepth; x += 7) {
      ctx.moveTo(lineX + side * x, top);
      ctx.lineTo(lineX + side * x, bottom);
    }
    for (let y = top + 7; y < bottom; y += 7) {
      ctx.moveTo(lineX, y);
      ctx.lineTo(backX, y);
    }
    ctx.stroke();
    const bulge = match.ball.inNet === side ? effects.netBulge * 12 : 0;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(lineX, top);
    ctx.lineTo(backX, top);
    ctx.quadraticCurveTo(backX + side * bulge * 2, clamp(match.ball.y, top + 10, bottom - 10), backX, bottom);
    ctx.lineTo(lineX, bottom);
    ctx.stroke();
  }
}

/** Posts and crossbar, drawn over the players so a goalmouth scramble still reads. */
function drawGoalFrames(ctx) {
  for (const lineX of [PITCH.left, PITCH.right]) {
    const top = PITCH.centerY - PITCH.goalHalfWidth;
    const bottom = PITCH.centerY + PITCH.goalHalfWidth;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(lineX, top);
    ctx.lineTo(lineX, bottom);
    ctx.stroke();
    for (const postY of [top, bottom]) {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(lineX, postY, PITCH.postRadius + 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------- players

function drawPlayers(ctx, match) {
  const order = [...match.players].sort((a, b) => a.y - b.y);
  for (const player of order) drawPlayer(ctx, player, match);
}

/** A top-down footballer: boots that stride, shorts, shirt with the club's trim, head. */
function drawPlayer(ctx, player, match) {
  const club = TEAMS[player.team];
  const keeper = player.role === 'GK';
  const shirt = keeper ? club.keeperShirt : club.shirt;
  const radius = PLAYER.radius;
  const celebrating = match.phase === 'goal' && match.lastGoal && match.lastGoal.team === player.team && !match.lastGoal.ownGoal;
  const hop = celebrating ? Math.abs(Math.sin(match.time * 9 + player.id)) * 6 : 0;

  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(2, 5, radius * 1.05, radius * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.translate(0, -hop);
  ctx.scale(DRAW_SCALE, DRAW_SCALE);

  if (player.diving > 0) {
    ctx.rotate(player.diveSide > 0 ? Math.PI / 2 : -Math.PI / 2);
    ctx.scale(1.45, 0.82);
  } else {
    ctx.rotate(player.facing);
    if (player.lunge > 0) ctx.scale(1.35, 0.85);
    else if (player.stunned > 0) ctx.scale(0.88, 1.08);
  }

  const swing = Math.sin(player.stride) * 5.5;
  const kick = player.kickSwing > 0 ? 8 : 0;
  ctx.fillStyle = '#16181d';
  drawRoundedRect(ctx, swing + kick - 2, -6.5, 8, 4.5, 2);
  drawRoundedRect(ctx, -swing - 2, 2, 8, 4.5, 2);

  ctx.fillStyle = club.shorts;
  ctx.beginPath();
  ctx.ellipse(-2.5, 0, radius * 0.6, radius * 0.86, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = shirt;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(0, 0, radius * 0.74, radius * 1.02, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.clip();
  ctx.fillStyle = club.trim;
  if (keeper) {
    ctx.fillRect(-1.5, -radius, 3, radius * 2);
  } else if (player.team === 0) {
    ctx.rotate(0.6);
    ctx.fillRect(-radius, -2, radius * 2, 4);
  } else {
    ctx.fillRect(-radius, -6.5, radius * 2, 3);
    ctx.fillRect(-radius, 3.5, radius * 2, 3);
  }
  ctx.restore();

  ctx.fillStyle = keeper ? '#f6f6f6' : SKIN[player.id % SKIN.length];
  fillDot(ctx, 3, -radius * 0.98, 2.6);
  fillDot(ctx, 3, radius * 0.98, 2.6);

  ctx.fillStyle = SKIN[player.id % SKIN.length];
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(1.5, 0, radius * 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = HAIR[player.id % HAIR.length];
  ctx.beginPath();
  ctx.arc(1, 0, radius * 0.5, Math.PI * 0.55, Math.PI * 1.45);
  ctx.fill();
  ctx.restore();

  if (player.team === Math.max(0, match.humanTeam) && match.phase !== 'menu') drawPlayerStaminaTick(ctx, player);
}

function drawRoundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fill();
}

/** A small stamina tick under each of the human side's players, so tired legs are visible. */
function drawPlayerStaminaTick(ctx, player) {
  const width = 20;
  const share = player.stamina / STAMINA.max;
  ctx.fillStyle = 'rgba(12,18,32,0.7)';
  ctx.fillRect(player.x - width / 2 - 1, player.y + PLAYER.radius + 9, width + 2, 4.5);
  ctx.fillStyle = staminaColor(player);
  ctx.fillRect(player.x - width / 2, player.y + PLAYER.radius + 10, width * share, 2.5);
}

function staminaColor(player) {
  if (player.exhausted) return '#ff4d5e';
  return player.stamina > 55 ? '#7cf29a' : player.stamina > 28 ? '#ffd23f' : '#ff8a3d';
}

/** Ring, arrow and name over the player the human controls, plus the shot charge arc. */
function drawActivePlayerMarker(ctx, match, effects) {
  const player = match.activePlayer || match.spotlight;
  if (!player || match.phase !== 'play') return;
  const bob = Math.sin(effects.clock * 6) * 2;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(player.x, player.y + 3, PLAYER.radius + 8, PLAYER.radius + 4, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(player.x - 7, player.y - 33 + bob);
  ctx.lineTo(player.x + 7, player.y - 33 + bob);
  ctx.lineTo(player.x, player.y - 23 + bob);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.font = `800 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  outlinedText(ctx, `${player.number} ${player.name.toUpperCase()}`, player.x, player.y - 38 + bob, '#ffffff');
  if (player.charge > 0) {
    ctx.strokeStyle = player.charge > 0.93 ? '#ff4d5e' : '#ffd23f';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(player.x, player.y, PLAYER.radius + 11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * player.charge);
    ctx.stroke();
  }
}

function drawPassTargetRing(ctx, match) {
  const target = match.ball.passTarget;
  if (!target || match.ball.owner) return;
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.ellipse(target.x, target.y + 3, PLAYER.radius + 8, PLAYER.radius + 4, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
}

// ---------------------------------------------------------------- ball

/** White ball, dark outline and rolling panels; it lifts off its shadow and trails at speed. */
function drawBall(ctx, ball) {
  const lift = ball.z * 0.75;
  const radius = BALL.radius * 1.15 + ball.z * 0.07;
  const shade = clamp(1 - ball.z / 90, 0.35, 1);
  ctx.fillStyle = `rgba(0,0,0,${0.36 * shade})`;
  ctx.beginPath();
  ctx.ellipse(ball.x + 2 + ball.z * 0.12, ball.y + 3, radius * (0.95 + ball.z * 0.004), radius * 0.6, 0, 0, Math.PI * 2);
  ctx.fill();

  const pace = Math.hypot(ball.vx, ball.vy);
  if (!ball.owner && pace > 300 && ball.trail.length > 2) {
    ctx.lineCap = 'round';
    for (let i = 1; i < ball.trail.length; i++) {
      const from = ball.trail[i - 1];
      const to = ball.trail[i];
      const age = i / ball.trail.length;
      ctx.strokeStyle = `rgba(255,255,255,${0.5 * age * Math.min(1, pace / 700)})`;
      ctx.lineWidth = radius * 1.7 * age;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y - from.z * 0.75);
      ctx.lineTo(to.x, to.y - to.z * 0.75);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  }

  const x = ball.x;
  const y = ball.y - lift;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = INK;
  fillDot(ctx, x + Math.cos(ball.roll) * radius * 0.25, y + Math.sin(ball.roll) * radius * 0.25, radius * 0.3);
  for (let i = 0; i < 3; i++) {
    const angle = ball.roll * 0.7 + (i * Math.PI * 2) / 3;
    fillDot(ctx, x + Math.cos(angle) * radius * 0.72, y + Math.sin(angle) * radius * 0.72, radius * 0.2);
  }
}

function drawTurfPuffs(ctx, effects) {
  for (const puff of effects.puffs) {
    ctx.globalAlpha = clamp(puff.life / puff.maxLife, 0, 1);
    ctx.fillStyle = puff.color;
    ctx.fillRect(puff.x - puff.size / 2, puff.y - puff.size / 2, puff.size, puff.size);
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- goal effects

function drawGoalConfetti(ctx, effects) {
  for (const piece of effects.confetti) {
    ctx.save();
    ctx.translate(piece.x, piece.y);
    ctx.rotate(piece.angle);
    ctx.globalAlpha = clamp(piece.life * 2, 0, 1);
    ctx.fillStyle = piece.color;
    ctx.fillRect(-piece.size / 2, -piece.size / 4, piece.size, piece.size / 2);
    ctx.restore();
  }
}

function drawScreenFlash(ctx, effects) {
  if (effects.flash <= 0) return;
  ctx.globalAlpha = effects.flash * 0.8;
  ctx.fillStyle = effects.flashColor;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.globalAlpha = 1;
}

/** The big pop-in line: GOOOL!, HALF TIME, KICK-OFF. */
function drawBanner(ctx, effects) {
  const banner = effects.banner;
  if (!banner) return;
  const enter = easeOutBack(banner.age / 0.35);
  const leave = clamp((banner.duration - banner.age) / 0.3, 0, 1);
  const big = banner.title.length <= 8;
  const height = big ? 124 : 96;
  ctx.save();
  ctx.globalAlpha = leave;
  ctx.translate(VIEW.width / 2, 178);
  ctx.scale(enter, enter);
  ctx.fillStyle = 'rgba(12,18,32,0.88)';
  ctx.fillRect(-VIEW.width, -height / 2, VIEW.width * 2, height);
  ctx.fillStyle = banner.color;
  ctx.fillRect(-VIEW.width, -height / 2, VIEW.width * 2, 7);
  ctx.fillRect(-VIEW.width, height / 2 - 7, VIEW.width * 2, 7);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${big ? 78 : 50}px ${FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(banner.title, 0, banner.subtitle ? -14 : 2);
  if (banner.subtitle) {
    ctx.font = `700 24px ${FONT}`;
    ctx.fillStyle = '#ffd23f';
    ctx.fillText(banner.subtitle, 0, big ? 40 : 28);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- HUD

/** Top-centre scoreboard: club colours and names, the score, the match clock and the half. */
function drawScoreboardAndClock(ctx, match, effects) {
  const width = 560;
  const height = 58;
  const x = (VIEW.width - width) / 2;
  const y = 4;
  ctx.fillStyle = 'rgba(12,18,32,0.95)';
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  for (const team of [0, 1]) {
    const club = TEAMS[team];
    const edge = team === 0 ? x + 10 : x + width - 10;
    const flip = team === 0 ? 1 : -1;
    ctx.fillStyle = club.shirt;
    ctx.beginPath();
    ctx.roundRect(Math.min(edge, edge + flip * 16), y + 9, 16, height - 18, 4);
    ctx.fill();
    ctx.fillStyle = club.trim;
    ctx.fillRect(Math.min(edge + flip * 5, edge + flip * 11), y + 9, 6, height - 18);
    ctx.textAlign = team === 0 ? 'left' : 'right';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 27px ${FONT}`;
    ctx.fillText(club.short, edge + flip * 24, y + 23);
    ctx.font = `600 11px ${FONT}`;
    ctx.fillStyle = '#aab4cc';
    ctx.fillText(club.name.toUpperCase(), edge + flip * 24, y + 45);

    const pop = 1 + easeOutCubic(effects.scorePop[team]) * 0.5 * (effects.scorePop[team] > 0 ? 1 : 0);
    ctx.save();
    ctx.translate(VIEW.width / 2 - flip * 82, y + 30);
    ctx.scale(pop, pop);
    ctx.textAlign = 'center';
    ctx.font = `900 42px ${FONT}`;
    ctx.fillStyle = effects.scorePop[team] > 0 ? '#ffd23f' : '#ffffff';
    ctx.fillText(String(match.score[team]), 0, 1);
    ctx.restore();
  }

  ctx.fillStyle = '#f4f1e8';
  ctx.beginPath();
  ctx.roundRect(VIEW.width / 2 - 52, y + 7, 104, height - 14, 7);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = INK;
  ctx.font = `900 25px ${FONT}`;
  ctx.fillText(formatMatchClock(match), VIEW.width / 2, y + 24);
  ctx.font = `800 10px ${FONT}`;
  ctx.fillStyle = '#b3202f';
  ctx.fillText(halfLabel(match), VIEW.width / 2, y + 42);
}

function halfLabel(match) {
  if (match.phase === 'menu') return 'PRE-MATCH';
  if (match.phase === 'fulltime') return 'FULL TIME';
  if (match.phase === 'halftime') return 'HALF TIME';
  return match.half === 1 ? '1ST HALF' : '2ND HALF';
}

/** Bottom-left meter for the controlled player: sprinting drains it, walking refills it. */
function drawStaminaBar(ctx, match) {
  const player = match.activePlayer || match.spotlight || match.lastActive;
  const x = 18;
  const y = VIEW.height - 62;
  ctx.fillStyle = 'rgba(12,18,32,0.9)';
  ctx.beginPath();
  ctx.roundRect(x, y, 250, 48, 8);
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `800 12px ${FONT}`;
  ctx.fillStyle = '#aab4cc';
  ctx.fillText('STAMINA', x + 12, y + 15);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  const label = player ? `${player.number} ${player.name.toUpperCase()}${player.exhausted ? ' · TIRED' : player.sprinting ? ' · SPRINT' : ''}` : '—';
  ctx.fillText(label, x + 238, y + 15);
  ctx.fillStyle = '#2a3350';
  ctx.beginPath();
  ctx.roundRect(x + 12, y + 27, 226, 12, 5);
  ctx.fill();
  if (!player) return;
  ctx.fillStyle = staminaColor(player);
  ctx.beginPath();
  ctx.roundRect(x + 12, y + 27, Math.max(6, 226 * (player.stamina / STAMINA.max)), 12, 5);
  ctx.fill();
}

function drawControlsHint(ctx, ui) {
  if (!ui.showHints) return;
  const text = 'WASD/ARROWS move · SHIFT sprint · SPACE/CLICK pass, tackle · X/RIGHT-CLICK hold to shoot · Q switch · P pause';
  ctx.font = `700 12px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const width = ctx.measureText(text).width + 24;
  ctx.fillStyle = 'rgba(12,18,32,0.85)';
  ctx.beginPath();
  ctx.roundRect(VIEW.width - 18 - width, VIEW.height - 40, width, 26, 8);
  ctx.fill();
  ctx.fillStyle = '#e6ebf7';
  ctx.fillText(text, VIEW.width - 30, VIEW.height - 26.5);
}

/** The referee's call for a restart: THROW-IN, CORNER KICK, GOAL KICK. */
function drawRefereeNotice(ctx, match) {
  if (!match.notice) return;
  ctx.font = `800 16px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const width = ctx.measureText(match.notice.text).width + 36;
  ctx.globalAlpha = clamp(match.notice.timer * 3, 0, 1);
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath();
  ctx.roundRect(VIEW.width / 2 - width / 2, 72, width, 30, 15);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.fillText(match.notice.text, VIEW.width / 2, 87.5);
  ctx.globalAlpha = 1;
}

function drawMutedBadge(ctx) {
  ctx.font = `800 12px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  outlinedText(ctx, 'SOUND OFF (M)', VIEW.width - 20, 20, '#ffd23f');
}

function outlinedText(ctx, text, x, y, fill) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.5;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

// ---------------------------------------------------------------- screens

function dimPitch(ctx, strength) {
  ctx.fillStyle = `rgba(8,12,22,${strength})`;
  ctx.fillRect(0, 66, VIEW.width, VIEW.height - 66);
}

/** Title screen: the fixture, how to play, and the prompt to kick off. */
function drawMenuScreen(ctx, effects) {
  dimPitch(ctx, 0.72);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 96px ${FONT}`;
  outlinedText(ctx, 'TARKAM JUARA', VIEW.width / 2, 170, '#ffffff');
  ctx.font = `700 22px ${FONT}`;
  ctx.fillStyle = '#ffd23f';
  ctx.fillText('7-a-side kampung league football · pass, press, curl it in', VIEW.width / 2, 232);

  drawFixtureCard(ctx, 292, null);

  const rows = [
    ['WASD / ARROWS', 'run'],
    ['SHIFT (hold)', 'sprint — drains stamina, walking refills it'],
    ['SPACE / LEFT CLICK', 'pass along your run or to the cursor · tackle when defending'],
    ['X / RIGHT CLICK (hold)', 'charge a shot, release to strike · steer to aim and curl'],
    ['Q', 'switch player'],
    ['P / ESC · M', 'pause · sound on/off'],
  ];
  let y = 404;
  for (const [keys, action] of rows) {
    ctx.textAlign = 'right';
    ctx.font = `800 17px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(keys, 520, y);
    ctx.textAlign = 'left';
    ctx.font = `500 17px ${FONT}`;
    ctx.fillStyle = '#c9d2e6';
    ctx.fillText(action, 544, y);
    y += 29;
  }

  const pulse = 0.65 + Math.sin(effects.clock * 4) * 0.35;
  ctx.globalAlpha = pulse;
  ctx.textAlign = 'center';
  ctx.font = `900 30px ${FONT}`;
  outlinedText(ctx, 'PRESS ENTER OR CLICK TO KICK OFF', VIEW.width / 2, 622, '#7cf29a');
  ctx.globalAlpha = 1;
}

/** Club against club with their colours; with a match it also shows the score. */
function drawFixtureCard(ctx, y, match) {
  const width = 860;
  const x = (VIEW.width - width) / 2;
  ctx.fillStyle = 'rgba(12,18,32,0.94)';
  ctx.beginPath();
  ctx.roundRect(x, y, width, 74, 12);
  ctx.fill();
  ctx.textBaseline = 'middle';
  for (const team of [0, 1]) {
    const club = TEAMS[team];
    const flip = team === 0 ? 1 : -1;
    const edge = team === 0 ? x : x + width;
    ctx.fillStyle = club.shirt;
    ctx.beginPath();
    ctx.roundRect(Math.min(edge, edge + flip * 22), y, 22, 74, team === 0 ? [12, 0, 0, 12] : [0, 12, 12, 0]);
    ctx.fill();
    ctx.fillStyle = club.trim;
    ctx.fillRect(Math.min(edge + flip * 22, edge + flip * 30), y, 8, 74);
    ctx.textAlign = team === 0 ? 'left' : 'right';
    ctx.font = `900 28px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(club.name.toUpperCase(), edge + flip * 46, y + 38);
  }
  ctx.textAlign = 'center';
  if (match) {
    ctx.font = `900 50px ${FONT}`;
    ctx.fillStyle = '#ffd23f';
    ctx.fillText(`${match.score[0]} – ${match.score[1]}`, VIEW.width / 2, y + 39);
  } else {
    ctx.font = `900 24px ${FONT}`;
    ctx.fillStyle = '#ffd23f';
    ctx.fillText('VS', VIEW.width / 2, y + 38);
  }
}

/** After the final whistle: the result, the scorers, the match statistics, and play again. */
function drawFullTimeScreen(ctx, match, effects) {
  dimPitch(ctx, 0.62);
  const winner = matchWinner(match);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 76px ${FONT}`;
  outlinedText(ctx, 'FULL TIME', VIEW.width / 2, 138, '#ffffff');
  ctx.font = `800 24px ${FONT}`;
  const verdict = winner < 0 ? 'HONOURS EVEN — A DRAW' : `${TEAMS[winner].name.toUpperCase()} WIN THE MATCH`;
  outlinedText(ctx, verdict, VIEW.width / 2, 194, winner < 0 ? '#ffd23f' : '#7cf29a');

  drawFixtureCard(ctx, 226, match);

  ctx.font = `600 15px ${FONT}`;
  for (const team of [0, 1]) {
    const names = match.goals.filter((goal) => goal.team === team)
      .map((goal) => `${goal.name} ${goal.minute}'${goal.ownGoal ? ' (og)' : ''}`).join('   ');
    ctx.textAlign = team === 0 ? 'left' : 'right';
    ctx.fillStyle = '#e6ebf7';
    ctx.fillText(names, team === 0 ? 256 : VIEW.width - 256, 318);
  }

  const share = possessionShare(match);
  const stats = match.stats;
  const rows = [
    ['SHOTS', stats.shots[0], stats.shots[1]],
    ['ON TARGET', stats.onTarget[0], stats.onTarget[1]],
    ['PASSES COMPLETED', stats.passes[0], stats.passes[1]],
    ['TACKLES WON', stats.tackles[0], stats.tackles[1]],
    ['POSSESSION', `${share[0]}%`, `${share[1]}%`],
  ];
  const tableX = VIEW.width / 2 - 300;
  ctx.fillStyle = 'rgba(12,18,32,0.94)';
  ctx.beginPath();
  ctx.roundRect(tableX, 340, 600, 216, 12);
  ctx.fill();
  let y = 368;
  for (const [label, home, away] of rows) {
    ctx.textAlign = 'center';
    ctx.font = `700 15px ${FONT}`;
    ctx.fillStyle = '#aab4cc';
    ctx.fillText(label, VIEW.width / 2, y);
    ctx.font = `900 24px ${FONT}`;
    ctx.fillStyle = TEAMS[0].shirt;
    ctx.fillText(String(home), tableX + 80, y);
    ctx.fillStyle = TEAMS[1].shirt;
    ctx.fillText(String(away), tableX + 520, y);
    y += 40;
  }

  ctx.globalAlpha = 0.65 + Math.sin(effects.clock * 4) * 0.35;
  ctx.font = `900 28px ${FONT}`;
  outlinedText(ctx, 'PRESS ENTER OR CLICK TO PLAY AGAIN', VIEW.width / 2, 606, '#7cf29a');
  ctx.globalAlpha = 1;
}

function drawPauseOverlay(ctx) {
  ctx.fillStyle = 'rgba(8,12,22,0.74)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 84px ${FONT}`;
  outlinedText(ctx, 'PAUSED', VIEW.width / 2, 290, '#ffffff');
  ctx.font = `700 22px ${FONT}`;
  ctx.fillStyle = '#e6ebf7';
  ctx.fillText('P or ESC — back to the match', VIEW.width / 2, 372);
  ctx.fillText('R — restart the match     M — sound on/off', VIEW.width / 2, 408);
  ctx.font = `500 17px ${FONT}`;
  ctx.fillStyle = '#aab4cc';
  ctx.fillText(`Two halves of ${MATCH.halfSeconds} seconds. Sprint with SHIFT, but watch the stamina bar.`, VIEW.width / 2, 458);
}
