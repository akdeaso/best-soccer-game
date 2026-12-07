// Deterministic screenshot mode: ?shot=start|kickoff|play|goal|end&seed=1 lets the AI play
// both sides from a fixed seed in fixed steps, stops at the named moment and draws one
// frame, so every screenshot in screenshots/ can be reproduced exactly.

const SHOT_KINDS = ['start', 'kickoff', 'play', 'goal', 'end'];
const STEP = 1 / 60;
const STEP_LIMIT = 60 * 600;

/** Reads the query string; null means an ordinary game. `frames` and `goal` override the stop point. */
export function readShotRequest(search) {
  const query = new URLSearchParams(search);
  const kind = query.get('shot');
  if (!SHOT_KINDS.includes(kind)) return null;
  const frames = Number.parseInt(query.get('frames') || '', 10);
  const goal = Number.parseInt(query.get('goal') || '', 10);
  return { kind, frames: Number.isFinite(frames) ? frames : null, goal: Number.isFinite(goal) ? goal : null };
}

/**
 * Plays the match forward to the requested moment. `stage` is the game as main.js runs it:
 * { match, kickOff(), step(dt) } where step advances simulation and effects together.
 */
export function stageShot(request, stage) {
  if (request.kind === 'start') return;
  stage.kickOff();
  if (request.kind === 'kickoff') playUntilOpenPlayMoment(stage, request.frames ?? 2605);
  if (request.kind === 'play') playUntilOpenPlayMoment(stage, request.frames ?? 6320);
  if (request.kind === 'goal') playUntilGoalCelebration(stage, request.goal ?? 3, request.frames ?? 46);
  if (request.kind === 'end') playUntilFullTime(stage, request.frames ?? 80);
}

function advance(stage, steps) {
  for (let i = 0; i < steps; i++) stage.step(STEP);
}

/** Runs a set number of steps, then on until the ball is live in open play. */
function playUntilOpenPlayMoment(stage, steps) {
  advance(stage, steps);
  let guard = 0;
  while (stage.match.phase !== 'play' && guard++ < STEP_LIMIT) stage.step(STEP);
}

/** Runs to the match's nth goal (or its last, if there are fewer), then into the celebration. */
function playUntilGoalCelebration(stage, nth, stepsAfterGoal) {
  const { match } = stage;
  let guard = 0;
  while (match.goals.length < nth && match.phase !== 'fulltime' && guard++ < STEP_LIMIT) stage.step(STEP);
  advance(stage, stepsAfterGoal);
}

/** Runs the whole match to the final whistle and lets the result screen settle. */
function playUntilFullTime(stage, stepsAfterWhistle) {
  let guard = 0;
  while (stage.match.phase !== 'fulltime' && guard++ < STEP_LIMIT) stage.step(STEP);
  advance(stage, stepsAfterWhistle);
}
