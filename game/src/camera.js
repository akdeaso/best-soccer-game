// Camera: keeps the whole pitch and both goals in view, pushes in on a goal and then follows
// the ball with a deadzone and look-ahead, smoothed the same at any frame rate, and never
// shows past the stadium.

import { MATCH, PITCH, VIEW } from './config.js';
import { clamp, lerp, smoothing } from './geometry.js';

const DEADZONE = { x: 46, y: 30 };
const LOOK_AHEAD_SECONDS = 0.16;
const LOOK_AHEAD_MAX = 42;

export function createCamera() {
  return {
    x: VIEW.width / 2, y: VIEW.height / 2, zoom: 1,
    focusX: PITCH.centerX, focusY: PITCH.centerY,
    leadX: 0, leadY: 0,
  };
}

/**
 * The zoom the match wants: both goals stay in view all match; a goal is first seen wide, with
 * the stands erupting, and then gets a push-in toward the net.
 */
export function zoomForMatch(match) {
  if (match.phase === 'goal' && match.phaseTimer < MATCH.goalCelebration - 1.3) return 1.08;
  return 1;
}

/** Moves the camera toward the ball: deadzone first, eased look-ahead second, then smoothing. */
export function followBallWithLookAhead(camera, match, dt) {
  const ball = match.ball;
  const offX = ball.x - camera.focusX;
  const offY = ball.y - camera.focusY;
  camera.focusX += Math.sign(offX) * Math.max(0, Math.abs(offX) - DEADZONE.x);
  camera.focusY += Math.sign(offY) * Math.max(0, Math.abs(offY) - DEADZONE.y);

  const leadBlend = smoothing(3, dt);
  camera.leadX = lerp(camera.leadX, clamp(ball.vx * LOOK_AHEAD_SECONDS, -LOOK_AHEAD_MAX, LOOK_AHEAD_MAX), leadBlend);
  camera.leadY = lerp(camera.leadY, clamp(ball.vy * LOOK_AHEAD_SECONDS, -LOOK_AHEAD_MAX, LOOK_AHEAD_MAX), leadBlend);

  const follow = smoothing(5, dt);
  camera.zoom = lerp(camera.zoom, zoomForMatch(match), smoothing(2.5, dt));
  camera.x = lerp(camera.x, camera.focusX + camera.leadX, follow);
  camera.y = lerp(camera.y, camera.focusY + camera.leadY, follow);
  clampViewToStadium(camera);
}

/** Clamps the view rectangle (not the centre) so nothing outside the stadium is ever drawn. */
export function clampViewToStadium(camera) {
  const halfWidth = VIEW.width / camera.zoom / 2;
  const halfHeight = VIEW.height / camera.zoom / 2;
  camera.x = clamp(camera.x, halfWidth, VIEW.width - halfWidth);
  camera.y = clamp(camera.y, halfHeight, VIEW.height - halfHeight);
}

/** Hard cut, for kick-offs and restarts of the whole match: no slingshot across the pitch. */
export function snapCameraToBall(camera, match) {
  camera.focusX = match.ball.x;
  camera.focusY = match.ball.y;
  camera.leadX = 0;
  camera.leadY = 0;
  camera.zoom = zoomForMatch(match);
  camera.x = camera.focusX;
  camera.y = camera.focusY;
  clampViewToStadium(camera);
}

/** Sets the canvas transform for world drawing; shake is added on top of the follow. */
export function applyCameraTransform(ctx, camera, shake) {
  ctx.translate(VIEW.width / 2 + shake.x, VIEW.height / 2 + shake.y);
  ctx.rotate(shake.roll);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);
}

/** Turns a point of the 1280 x 720 view (the mouse) into pitch coordinates. */
export function viewToWorld(camera, viewX, viewY) {
  return {
    x: (viewX - VIEW.width / 2) / camera.zoom + camera.x,
    y: (viewY - VIEW.height / 2) / camera.zoom + camera.y,
  };
}
