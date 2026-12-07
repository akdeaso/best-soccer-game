// Tarkam Juara — every tunable number of the match lives here: pitch size, match length,
// player speeds, stamina, ball physics, the two original clubs and their formation.

export const VIEW = { width: 1280, height: 720 };

// The pitch in world units (the stadium fills the 1280 x 720 view at zoom 1).
export const PITCH = {
  left: 80,
  right: 1200,
  top: 76,
  bottom: 676,
  centerX: 640,
  centerY: 376,
  goalHalfWidth: 70,
  goalDepth: 28,
  crossbarHeight: 34,
  postRadius: 4,
  boxDepth: 150,
  boxHalfWidth: 172,
  sixYardDepth: 54,
  sixYardHalfWidth: 108,
  penaltySpot: 104,
  centerCircle: 78,
  cornerArc: 14,
  runOff: 22,
};

export const MATCH = {
  halfSeconds: 60,
  halves: 2,
  minutesPerHalf: 45,
  kickoffDelay: 1.4,
  deadBallDelay: 1.05,
  goalCelebration: 3.6,
  halftimeBreak: 2.8,
};

export const PLAYER = {
  radius: 11,
  jogSpeed: 150,
  sprintSpeed: 220,
  dribbleFactor: 0.93,
  acceleration: 9,
  controlReach: 16,
  keeperReach: 23,
  tackleReach: 17,
  lungeReach: 27,
  lungeSeconds: 0.2,
  lungeSpeed: 340,
  tackleCooldown: 0.75,
  shotChargeSeconds: 0.8,
};

export const STAMINA = {
  max: 100,
  sprintDrain: 22,
  walkRecover: 12,
  idleRecover: 19,
  exhaustedBelow: 2,
  recoveredAbove: 25,
  tiredSpeedLoss: 0.2,
};

export const BALL = {
  radius: 6,
  gravity: 620,
  groundDrag: 0.95,
  airDrag: 0.22,
  bounce: 0.52,
  passSpeedMin: 330,
  passSpeedMax: 690,
  passArrivalSpeed: 175,
  shotSpeedMin: 590,
  shotSpeedMax: 930,
  shotLiftMin: 70,
  shotLiftGain: 150,
  maxCurl: 1.15,
  curlDecay: 1.2,
  trailLength: 9,
};

export const AI = {
  perceptionInterval: 0.12,
  carrierThinkSeconds: 0.24,
  supportThinkSeconds: 0.5,
  receiveReaction: 0.3,
  shootRange: 340,
  keeperReaction: 0.14,
  keeperHoldSeconds: 0.9,
  pressStaminaFloor: 35,
  rivalShotError: 31,
};

// Two original clubs. Team 0 is the player's side and attacks to the right.
export const TEAMS = [
  {
    name: 'Garuda Nusantara',
    short: 'GAR',
    shirt: '#d9263e',
    trim: '#ffffff',
    shorts: '#ffffff',
    keeperShirt: '#8a3ffc',
    attackDir: 1,
    squad: ['Wira', 'Raka', 'Dimas', 'Yoga', 'Seno', 'Gilang', 'Bayu'],
  },
  {
    name: 'Komodo United',
    short: 'KOM',
    shirt: '#ffc21a',
    trim: '#14213d',
    shorts: '#14213d',
    keeperShirt: '#19c3d6',
    attackDir: -1,
    squad: ['Tama', 'Rangga', 'Laksa', 'Bima', 'Jaya', 'Arga', 'Kelana'],
  },
];

// Seven-a-side shape: depth runs 0 (own goal line) to 1 (rival goal line), width -1 to 1.
// depthMin/depthMax say how far a slot slides as the ball moves up the pitch.
export const FORMATION = [
  { role: 'GK', number: 1, depth: 0.03, depthMin: 0.03, depthMax: 0.06, width: 0 },
  { role: 'DEF', number: 4, depth: 0.2, depthMin: 0.15, depthMax: 0.5, width: -0.42 },
  { role: 'DEF', number: 5, depth: 0.2, depthMin: 0.15, depthMax: 0.5, width: 0.42 },
  { role: 'MID', number: 7, depth: 0.36, depthMin: 0.3, depthMax: 0.76, width: -0.7 },
  { role: 'MID', number: 8, depth: 0.33, depthMin: 0.27, depthMax: 0.68, width: 0 },
  { role: 'MID', number: 11, depth: 0.36, depthMin: 0.3, depthMax: 0.76, width: 0.7 },
  { role: 'FWD', number: 9, depth: 0.46, depthMin: 0.48, depthMax: 0.9, width: 0.08 },
];

/** The x of the goal line a team defends. */
export function ownGoalX(team) {
  return TEAMS[team].attackDir > 0 ? PITCH.left : PITCH.right;
}

/** The x of the goal line a team attacks. */
export function rivalGoalX(team) {
  return TEAMS[team].attackDir > 0 ? PITCH.right : PITCH.left;
}

/** Turns a formation slot (depth, width) into a world position for a team. */
export function pitchSpot(team, depth, width) {
  const length = PITCH.right - PITCH.left;
  const x = TEAMS[team].attackDir > 0 ? PITCH.left + depth * length : PITCH.right - depth * length;
  const y = PITCH.centerY + width * TEAMS[team].attackDir * (PITCH.bottom - PITCH.top) / 2;
  return { x, y };
}

/** How far up the pitch a world x is for a team: 0 at its own goal line, 1 at the rival's. */
export function depthOf(team, x) {
  const t = (x - PITCH.left) / (PITCH.right - PITCH.left);
  return TEAMS[team].attackDir > 0 ? t : 1 - t;
}
