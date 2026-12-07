// Keyboard and mouse. Gameplay asks for named actions (move, sprint, pass, shoot...), never
// raw keys; bindings are data keyed by physical key position, presses are buffered briefly
// in game time so an early tap still counts, and held state is cleared when focus is lost.

export const KEY_BINDINGS = {
  moveUp: ['KeyW', 'ArrowUp'],
  moveDown: ['KeyS', 'ArrowDown'],
  moveLeft: ['KeyA', 'ArrowLeft'],
  moveRight: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  pass: ['Space'],
  shoot: ['KeyX', 'KeyK'],
  switchPlayer: ['KeyQ', 'Tab'],
  pause: ['KeyP', 'Escape'],
  confirm: ['Enter', 'NumpadEnter'],
  mute: ['KeyM'],
  restart: ['KeyR'],
};

const MOUSE_BINDINGS = { 0: 'pass', 2: 'shoot' };
const PRESS_BUFFER_SECONDS = 0.16;

/** Listens on the window and canvas and returns the input state the game reads. */
export function createInput(canvas) {
  const input = {
    canvas,
    heldKeys: new Set(),
    heldMouse: new Set(),
    pressedAt: new Map(),      // action -> game time of its latest unconsumed press
    pendingPresses: [],        // presses since the last frame, stamped by main.js
    pointerX: 0, pointerY: 0,  // in the 1280 x 720 view
    pointerUsedAt: -10,        // real seconds: when the mouse last pressed or released an action
    anyGesture: false,
  };
  const actionOfKey = new Map();
  for (const [action, codes] of Object.entries(KEY_BINDINGS)) {
    for (const code of codes) actionOfKey.set(code, action);
  }

  window.addEventListener('keydown', (event) => {
    const action = actionOfKey.get(event.code);
    if (!action) return;
    event.preventDefault();
    input.anyGesture = true;
    if (event.repeat) return;
    input.heldKeys.add(event.code);
    input.pendingPresses.push(action);
  });
  window.addEventListener('keyup', (event) => {
    input.heldKeys.delete(event.code);
  });
  window.addEventListener('blur', () => releaseEverything(input));
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseEverything(input); });

  canvas.addEventListener('mousemove', (event) => trackPointer(input, event));
  canvas.addEventListener('mousedown', (event) => {
    trackPointer(input, event);
    input.anyGesture = true;
    const action = MOUSE_BINDINGS[event.button];
    if (!action) return;
    event.preventDefault();
    input.heldMouse.add(action);
    input.pendingPresses.push(action);
    input.pointerUsedAt = performance.now() / 1000;
  });
  window.addEventListener('mouseup', (event) => {
    const action = MOUSE_BINDINGS[event.button];
    if (!action || !input.heldMouse.has(action)) return;
    input.heldMouse.delete(action);
    input.pointerUsedAt = performance.now() / 1000;
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  return input;
}

function trackPointer(input, event) {
  const box = input.canvas.getBoundingClientRect();
  input.pointerX = ((event.clientX - box.left) / box.width) * 1280;
  input.pointerY = ((event.clientY - box.top) / box.height) * 720;
}

function releaseEverything(input) {
  input.heldKeys.clear();
  input.heldMouse.clear();
  input.pendingPresses.length = 0;
  input.pressedAt.clear();
}

/** Held check, for continuous actions: movement, sprint, charging a shot. */
export function isActionHeld(input, action) {
  if (input.heldMouse.has(action)) return true;
  for (const code of KEY_BINDINGS[action] || []) {
    if (input.heldKeys.has(code)) return true;
  }
  return false;
}

/** Stamps this frame's presses with game time so the buffer pauses when the game does. */
export function bufferNewPresses(input, gameTime) {
  for (const action of input.pendingPresses) input.pressedAt.set(action, gameTime);
  input.pendingPresses.length = 0;
}

/** Edge check, for discrete actions: true once per press, if it happened recently enough. */
export function consumeActionPress(input, action, gameTime, window = PRESS_BUFFER_SECONDS) {
  const at = input.pressedAt.get(action);
  if (at === undefined) return false;
  input.pressedAt.delete(action);
  return gameTime - at <= window;
}

/** Movement as one vector capped at length 1, so diagonals are not faster. */
export function readMoveVector(input) {
  let x = 0;
  let y = 0;
  if (isActionHeld(input, 'moveLeft')) x -= 1;
  if (isActionHeld(input, 'moveRight')) x += 1;
  if (isActionHeld(input, 'moveUp')) y -= 1;
  if (isActionHeld(input, 'moveDown')) y += 1;
  const length = Math.hypot(x, y);
  return length > 1 ? { x: x / length, y: y / length } : { x, y };
}

/** True while the mouse is the device aiming the current pass or shot. */
export function pointerIsAiming(input) {
  return input.heldMouse.size > 0 || performance.now() / 1000 - input.pointerUsedAt < 0.25;
}

/** Drops buffered presses, on pause, restart and phase changes. */
export function clearBufferedPresses(input) {
  input.pendingPresses.length = 0;
  input.pressedAt.clear();
}
