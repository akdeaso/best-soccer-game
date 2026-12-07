# Tarkam Juara

[![make.fun bounty](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/akdeaso/best-soccer-game/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/akdeaso/best-soccer-game/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600)

An original 7-a-side soccer game for the browser, made for the make.fun bounty
[Make the best soccer game](https://make.fun/bounty/best-soccer-game-20261207-1600).

*Tarkam* is short for *antar kampung*: the neighbourhood tournaments played all over
Indonesia. Here **Garuda Nusantara** (red, yours) meet **Komodo United** (gold) over two
short halves in a small, loud ground.

![Open play: a pass travelling to the striker, both goals, scoreboard and clock](screenshots/1-kickoff.png)

| Goal | Pressing | Full time |
| --- | --- | --- |
| ![Goal celebration](screenshots/2-goal.png) | ![Pressing in midfield](screenshots/3-play.png) | ![Result screen](screenshots/4-fulltime.png) |

## Play

```
node serve.ts        # then open http://localhost:8080 in desktop Chrome
```

The game is plain static files in `game/`: no build step, no library, no network request.

| Input | Action |
| --- | --- |
| `W A S D` / arrow keys | run |
| `Shift` (hold) | sprint: drains stamina, walking or standing refills it |
| `Space` / left click | pass along your run, or toward the cursor · lunge tackle when defending |
| `X` / right click (hold, release) | charge and strike a shot · steer up/down to pick a corner and curl it |
| `Q` | switch to the next nearest player (control also follows the ball by itself) |
| `P` / `Esc` | pause · `R` restarts from the pause screen · `M` sound on/off |

## What is in the match

- A full match: kick-off, two halves on a running clock, half-time, a final whistle, a result
  screen with scorers and statistics, and play again.
- Passing that is weighted to the receiver and led ahead of the run; long balls are lofted.
- Shots with height and curl: the ball rises off its shadow, bends in flight, and can go over
  the bar, off a post, be blocked by a defender, or be caught or parried by the keeper.
- Stamina for all fourteen players. Sprinting empties it, tired legs are slower, and a player
  run dry cannot sprint until partly recovered.
- Rivals that press: the nearest defender closes the carrier from the goal side, a second
  covers behind, the rest hold shape and mark. Team-mates move into open grass with a clear
  passing lane. Keepers react to shots after a short delay, dive, claim loose balls and
  distribute.
- Restarts: throw-ins, corners and goal kicks, called by the referee.
- A crowd that follows the ball: it rises as an attack nears goal, gasps at saves and the
  woodwork, and erupts with flags, arms and camera flashes when the ball crosses the line,
  along with a screen flash, shake, hit-stop, confetti and a bulging net.
- Sound synthesised with WebAudio only: whistle, boot on ball, post, tackles, crowd.

## Source layout

Everything is hand-written Canvas 2D in ES modules, one job per file:

| File | Job |
| --- | --- |
| `game/src/config.js` | every tunable number: pitch, match length, speeds, stamina, ball, clubs, formation |
| `game/src/random.js` | seeded random numbers, so a seed replays the same match |
| `game/src/geometry.js` | vector and easing helpers |
| `game/src/world.js` | match state and laws: score, clock, phases, restarts, final whistle |
| `game/src/players.js` | squads, running and stamina, tackling, player switching, the human's controls |
| `game/src/ai.js` | pressing, cover, marking, support runs, carrier decisions, goalkeeping |
| `game/src/ball.js` | ball physics: passes, shots with lift and curl, bounces, posts, saves, goals |
| `game/src/input.js` | keyboard and mouse as named actions with a short press buffer |
| `game/src/audio.js` | synthesised sound and its buses |
| `game/src/camera.js` | wide view, goal push-in, smoothed follow, stadium clamp |
| `game/src/effects.js` | screen shake, hit-stop, flash, confetti, turf puffs, banners |
| `game/src/crowd.js` | supporters and how they react |
| `game/src/render.js` | stadium, pitch markings, goals, players, ball, HUD and screens |
| `game/src/shots.js` | deterministic screenshot mode |
| `game/src/main.js` | game loop and wiring |

## Screenshots

The four images in `screenshots/` are unedited renders of this game in Chromium at 1280 x 720.
`shots.json` lists the query that reproduces each one: `?shot=kickoff|goal|play|end&seed=1`
lets the AI play both sides from a fixed seed in fixed steps and stops at that moment
(`?shot=start` shows the title screen).

## Hand-in

`main.ts` copies `game/` and `screenshots/` to `/output` and writes `/output/dossier.json`
with the vendored `vendor/makefun-game.ts` (make.fun's file, unchanged):

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Credits and license

Code, art, names and sounds were made for this entry; there are no third-party assets.
Game-design guidance came from the open agent skills in
[gamedev-skills/awesome-gamedev-agent-skills](https://github.com/gamedev-skills/awesome-gamedev-agent-skills)
(Apache-2.0); no code was taken from them. MIT licensed, see `LICENSE`.
