// Tarkam Juara — entry point. Wires the modules together: the fixed-step game loop, the
// human's controls, the menu / pause / full-time flow, and the hooks that turn match events
// into sound, screen feel and crowd reaction.

import { TEAMS, VIEW } from './config.js';
import { seedFromQuery } from './random.js';
import { createMatch, restartMatch, startMatch, stepMatch } from './world.js';
import {
  bufferNewPresses, clearBufferedPresses, consumeActionPress, createInput, isActionHeld,
  pointerIsAiming, readMoveVector,
} from './input.js';
import {
  createAudio, playCrowdGasp, playCrowdRoar, playKickThump, playPostClang, playRefereeWhistle,
  playTackleScuff, playUiBlip, setCrowdExcitement, setMuted, unlockAudio,
} from './audio.js';
import { createCamera, followBallWithLookAhead, snapCameraToBall, viewToWorld } from './camera.js';
import { celebrateGoalInStands, createCrowd, crowdNoiseLevel, exciteCrowd, updateCrowd } from './crowd.js';
import {
  addScreenShake, createEffects, launchGoalConfetti, showBanner, spawnTurfPuff,
  timeScaleDuringHitStop, triggerFeedback, updateEffects,
} from './effects.js';
import { createRenderer, renderFrame, resizeRenderer } from './render.js';
import { readShotRequest, stageShot } from './shots.js';

const FIXED_STEP = 1 / 60;
const MAX_FRAME_SECONDS = 0.1;

const canvas = document.getElementById('pitch-canvas');
const shotRequest = readShotRequest(window.location.search);
const seed = seedFromQuery(window.location.search, (Date.now() & 0x7fffffff) || 1);

const game = {
  match: createMatch(seed, shotRequest ? -1 : 0),
  camera: createCamera(),
  effects: createEffects(seed),
  crowd: createCrowd(seed),
  audio: createAudio(),
  input: null,
  renderer: createRenderer(canvas),
  ui: { paused: false, muted: false, showHints: true },
  accumulator: 0,
  lastFrameAt: 0,
  phaseSeen: 'menu',
  phaseSince: 0,
  frameCount: 0,
};

bootGame();

function bootGame() {
  fitCanvasToWindow();
  snapCameraToBall(game.camera, game.match);
  if (shotRequest) {
    renderShot();
    return;
  }
  game.input = createInput(canvas);
  window.addEventListener('resize', fitCanvasToWindow);
  window.requestAnimationFrame(runFrame);
}

function fitCanvasToWindow() {
  const ratio = shotRequest ? 1 : window.devicePixelRatio || 1;
  resizeRenderer(game.renderer, window.innerWidth || VIEW.width, window.innerHeight || VIEW.height, ratio);
}

/** Screenshot mode: play to the requested moment with a fixed seed, draw once, and stop. */
function renderShot() {
  stageShot(shotRequest, {
    match: game.match,
    kickOff: startNewMatch,
    step: (dt) => {
      advanceSimulation(dt, null);
      updateEffects(game.effects, dt);
    },
  });
  game.ui.showHints = true;
  renderFrame(game.renderer, game.match, game.camera, game.effects, game.crowd, game.ui);
  document.documentElement.dataset.shot = 'ready';
}

/** One animation frame: read input, run as many fixed steps as real time owes, then draw. */
function runFrame(now) {
  const seconds = now / 1000;
  const frameSeconds = Math.min(MAX_FRAME_SECONDS, game.lastFrameAt ? seconds - game.lastFrameAt : FIXED_STEP);
  game.lastFrameAt = seconds;
  game.frameCount += 1;

  if (game.input.anyGesture) unlockAudio(game.audio);
  bufferNewPresses(game.input, game.match.time);
  handleScreenKeys(seconds);

  if (!game.ui.paused) {
    game.accumulator += frameSeconds * timeScaleDuringHitStop(game.effects);
    while (game.accumulator >= FIXED_STEP) {
      advanceSimulation(FIXED_STEP, readHumanControls());
      game.accumulator -= FIXED_STEP;
    }
    updateEffects(game.effects, frameSeconds);
  }
  if (game.frameCount % 8 === 0) setCrowdExcitement(game.audio, game.ui.paused ? 0 : crowdNoiseLevel(game.crowd));
  renderFrame(game.renderer, game.match, game.camera, game.effects, game.crowd, game.ui);
  window.requestAnimationFrame(runFrame);
}

/** One fixed step of everything that belongs to the match: rules, feel hooks, crowd, camera. */
function advanceSimulation(dt, controls) {
  const { match } = game;
  stepMatch(match, dt, controls);
  dispatchMatchEvents();
  if (match.phase !== game.phaseSeen) {
    if (match.phase === 'kickoff') snapCameraToBall(game.camera, match);
    if (game.input) clearBufferedPresses(game.input);
    game.phaseSeen = match.phase;
    game.phaseSince = game.lastFrameAt;
  }
  updateCrowd(game.crowd, match, dt);
  followBallWithLookAhead(game.camera, match, dt);
}

/** The human's input for this step, as named actions the player code understands. */
function readHumanControls() {
  const { input, match, camera } = game;
  const move = readMoveVector(input);
  return {
    moveX: move.x,
    moveY: move.y,
    sprint: isActionHeld(input, 'sprint'),
    shootHeld: isActionHeld(input, 'shoot'),
    pointerAim: pointerIsAiming(input) ? viewToWorld(camera, input.pointerX, input.pointerY) : null,
    take: (action) => consumeActionPress(input, action, match.time),
  };
}

/** Menu, pause, mute and restart: the keys that work outside open play. */
function handleScreenKeys(seconds) {
  const { input, match, ui, audio } = game;
  const pressed = (action) => consumeActionPress(input, action, match.time, Infinity);
  if (pressed('mute')) {
    ui.muted = !ui.muted;
    setMuted(audio, ui.muted);
  }
  if (match.phase === 'menu') {
    if (pressed('confirm') || pressed('pass')) {
      playUiBlip(audio);
      startNewMatch();
    }
    return;
  }
  if (match.phase === 'fulltime') {
    const settled = seconds - game.phaseSince > 1.2;
    if ((pressed('confirm') || pressed('pass') || pressed('restart')) && settled) {
      playUiBlip(audio);
      startNewMatch();
    }
    return;
  }
  if (pressed('pause')) {
    ui.paused = !ui.paused;
    playUiBlip(audio);
    clearBufferedPresses(input);
  }
  if (ui.paused) {
    if (pressed('restart')) {
      ui.paused = false;
      startNewMatch();
    } else if (pressed('confirm')) {
      ui.paused = false;
    }
  }
}

function startNewMatch() {
  const { match } = game;
  if (match.phase === 'menu') startMatch(match);
  else restartMatch(match);
  game.effects.confetti.length = 0;
  game.accumulator = 0;
  snapCameraToBall(game.camera, match);
  showBanner(game.effects, 'KICK-OFF', `${TEAMS[0].name} v ${TEAMS[1].name}`, TEAMS[0].shirt, 1.3);
  if (game.input) clearBufferedPresses(game.input);
}

/** Every match event becomes feedback: a sound, a feel bundle, and a crowd reaction. */
function dispatchMatchEvents() {
  const { match, effects, crowd, audio } = game;
  for (const event of match.events) {
    switch (event.type) {
      case 'whistle':
        playRefereeWhistle(audio, event.kind);
        if (event.kind === 'half') {
          showBanner(effects, 'HALF TIME', `${TEAMS[0].short} ${match.score[0]} – ${match.score[1]} ${TEAMS[1].short}`, '#ffd23f', 2.6);
        }
        break;
      case 'restart':
        if (event.kind !== 'kickoff') playRefereeWhistle(audio, 'short');
        break;
      case 'kick':
        playKickThump(audio, event.power);
        triggerFeedback(effects, 'small', event.x, event.y);
        if (event.kind === 'shot') addScreenShake(effects, 0.2);
        break;
      case 'shot':
        exciteCrowd(crowd, event.team, 0.35);
        break;
      case 'goal':
        celebrateGoal(event);
        break;
      case 'save':
        playCrowdGasp(audio);
        exciteCrowd(crowd, event.team, 0.4);
        triggerFeedback(effects, 'medium', event.x, event.y);
        match.notice = { text: 'WHAT A SAVE!', timer: 1.3 };
        break;
      case 'woodwork':
        playPostClang(audio);
        playCrowdGasp(audio);
        exciteCrowd(crowd, 0, 0.3);
        exciteCrowd(crowd, 1, 0.3);
        triggerFeedback(effects, 'medium', event.x, event.y);
        match.notice = { text: 'OFF THE WOODWORK!', timer: 1.3 };
        break;
      case 'nearMiss':
        playCrowdGasp(audio);
        exciteCrowd(crowd, 0, 0.25);
        exciteCrowd(crowd, 1, 0.25);
        break;
      case 'block':
        playTackleScuff(audio);
        triggerFeedback(effects, 'small', event.x, event.y);
        break;
      case 'tackle':
        playTackleScuff(audio);
        spawnTurfPuff(effects, event.x, event.y, event.won ? 7 : 3);
        if (event.won) addScreenShake(effects, 0.16);
        break;
      case 'lunge':
        playTackleScuff(audio);
        spawnTurfPuff(effects, event.x, event.y, 5);
        break;
      case 'bounce':
        spawnTurfPuff(effects, event.x, event.y, 2);
        break;
      default:
        break;
    }
  }
  match.events.length = 0;
}

/** The ball is over the line: flash, shake, hit-stop, confetti, banner, and the stands erupt. */
function celebrateGoal(event) {
  const { match, effects, crowd, audio } = game;
  const goal = match.lastGoal;
  const club = TEAMS[event.team];
  triggerFeedback(effects, 'large', event.x, event.y);
  launchGoalConfetti(effects, [club.shirt, club.trim, '#ffd23f']);
  effects.netBulge = 1;
  effects.scorePop[event.team] = 1;
  celebrateGoalInStands(crowd, event.team);
  playCrowdRoar(audio);
  playRefereeWhistle(audio, 'short');
  const who = goal.ownGoal ? `own goal · ${goal.name}` : `${goal.number} ${goal.name.toUpperCase()}`;
  showBanner(effects, 'GOOOL!', `${who} · ${goal.minute}' · ${club.name}`, club.shirt, 2.9);
}
