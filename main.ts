// Tarkam Juara — the hand-in program of this make.fun soccer entry (Node 22+, standard library).
//
// The game itself is the static site in game/ (Canvas 2D, ES modules, no library, no network
// request). This program does not build anything: it lays the entry out the way the grader
// reads it, in /output:
//
//   /output/game/          a copy of game/
//   /output/screenshots/   a copy of screenshots/ (real renders, see shots.json)
//   /output/dossier.json   the judge's summary, written by the vendored make.fun library
//
// Away from the grader, point it somewhere else:  MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const entryRoot = dirname(fileURLToPath(import.meta.url));
const outputRoot = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The limits this bounty's scorer applies when it rebuilds the dossier to compare it with ours.
const scorerLimits: DossierCaps = {
  text_max_bytes: 160 * 1024,
  screenshots: { max: 4, max_bytes: 256 * 1024 },
  game_max_files: 993,
  game_max_bytes: 48 * 1024 * 1024,
  game_path_max_bytes: 1000,
};

handInTarkamJuara();

function handInTarkamJuara(): void {
  mkdirSync(outputRoot, { recursive: true });
  copyEntryFolder('game');
  copyEntryFolder('screenshots');
  try {
    const dossier = buildDossier(outputRoot, scorerLimits);
    writeFileSync(join(outputRoot, 'dossier.json'), dossier);
    console.log(`Tarkam Juara handed in: ${countFiles(join(outputRoot, 'game'))} game files, ` +
      `${countFiles(join(outputRoot, 'screenshots'))} screenshots, dossier ${dossier.byteLength} bytes -> ${outputRoot}`);
  } catch (problem) {
    if (!(problem instanceof DossierError)) throw problem;
    console.error(explainRefusal(problem));
    process.exitCode = 1;
  }
}

/** Replaces <output>/<name> with a fresh copy of the folder of that name beside this file. */
function copyEntryFolder(name: 'game' | 'screenshots'): void {
  const from = join(entryRoot, name);
  const to = join(outputRoot, name);
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  if (existsSync(from)) cpSync(from, to, { recursive: true });
}

function countFiles(folder: string): number {
  let files = 0;
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    files += entry.isDirectory() ? countFiles(join(folder, entry.name)) : 1;
  }
  return files;
}

/** Why no dossier was written, with the sizes that usually cause it, so a local run can fix it. */
function explainRefusal(problem: DossierError): string {
  const lines = [`main.ts: no dossier.json written: ${problem.message}`];
  if (problem.limit !== null) lines.push(`  the limit it is over: ${problem.limit}`);
  const shots = join(outputRoot, 'screenshots');
  if (existsSync(shots)) {
    for (const name of readdirSync(shots).sort()) {
      lines.push(`  screenshots/${name}: ${statSync(join(shots, name)).size} bytes (limit ${scorerLimits.screenshots?.max_bytes})`);
    }
  }
  const page = join(outputRoot, 'game', 'index.html');
  lines.push(existsSync(page) ? `  game/index.html: ${statSync(page).size} bytes` : '  game/index.html is missing');
  return lines.join('\n');
}
