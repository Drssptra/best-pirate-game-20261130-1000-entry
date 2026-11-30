// Blacktide — Cannon & Crown
// ==============================
// make.fun "best pirate game" entry (best-pirate-game-20261130-1000).
//
// What this file does, in three moves:
//   1. Stage the hand-in: copy this entry's game/ and screenshots/ folders
//      into the output directory the grader reads.
//   2. Ask the vendored make.fun library to build dossier.json, the summary
//      the judge reads, under the scorer's own caps.
//   3. If the library refuses the entry, print every refusal it would make
//      (the library itself stops at the first one) and exit non-zero, so the
//      problem is visible in a local run instead of only in grading.
//
// The game itself is plain static files under game/ — index.html plus its
// scripts, no libraries fetched from the network, playable offline in a
// desktop browser. The screenshots under screenshots/ are PNG or JPEG; the
// first by name is the cover.
//
// Local run (outside the grader's container, MAKEFUN_OUTPUT_DIR stands in
// for /output):
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Needs Node 22 (it runs this .ts file directly, standard library only).

import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DOSSIER_MAX_BYTES,
  DOSSIER_MAX_IMAGES,
  DossierError,
  GAME_PATH_MAX_BYTES,
  INDEX_HTML_MAX_BYTES,
  type DossierCaps,
} from './vendor/makefun-game.ts';

// Where the entry lives on disk, and where the hand-in goes. The grader
// sets MAKEFUN_OUTPUT_DIR; without it the default is the container's /output.
const entryDir = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const handedInRoot = 'game' as const;

// The scorer's caps, taken from the kit's reference/gate.json. Only
// text_max_bytes changes what the dossier contains; the rest mirror refusals
// the scorer would make anyway: at most 4 screenshots and none over 256 KiB,
// at most 993 files in game/ totalling at most 48 MiB, and no path under
// game/ longer than 1000 bytes. (game/ also counts against /output's own
// 1000-entry ceiling, alongside screenshots/ and dossier.json.)
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

stageEntry();
writeDossierOrReport();

function stageEntry(): void {
  mkdirSync(outputDir, { recursive: true });
  cpSync(join(entryDir, 'game'), join(outputDir, 'game'), { recursive: true });
  mkdirSync(join(outputDir, 'screenshots'), { recursive: true });
  if (existsSync(join(entryDir, 'screenshots'))) {
    cpSync(join(entryDir, 'screenshots'), join(outputDir, 'screenshots'), {
      recursive: true,
    });
  }
}

function writeDossierOrReport(): void {
  try {
    writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, caps));
  } catch (err) {
    if (!(err instanceof DossierError)) throw err;
    // The library stops at its first refusal; list them all, each with the
    // path and the cap it breaks, and exit 1. The grader keeps a run's
    // output, so a local run is where this gets read before submitting.
    console.error(refusalReport(outputDir, handedInRoot, caps, err));
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------------------
// Refusal reporting: the same checks buildDossier makes, re-run so all of
// them are printed instead of only the first. This mirrors the library's
// rules; it only reads directory listings and each screenshot's first
// 8 bytes.
// ---------------------------------------------------------------------------

/** Format a count the way the kit's messages do: 1,234 not 1234. */
function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

function isDir(path: string): boolean {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Read a directory, or record that it could not be read and yield nothing. */
function listDir(path: string, shown: string, found: string[]) {
  try {
    return readdirSync(path, { withFileTypes: true });
  } catch {
    found.push(`dossier: ${shown} cannot be read`);
    return [];
  }
}

/** One cap value out of `caps` for the handed-in tree (`game` or `app`). */
function capFor(
  caps: DossierCaps,
  root: 'game' | 'app',
  key: 'max_files' | 'max_bytes' | 'path_max_bytes',
): number | undefined {
  return (caps as unknown as Record<string, number | undefined>)[`${root}_${key}`];
}

type TreeFile = { path: string; bytes: number };

/**
 * Every refusal buildDossier would make of `dir` under `caps`, one line
 * each. A line starting `dossier cap:` names a cap and the path over it with
 * what was measured, a count or bytes; any other `dossier:` line names a
 * rule a file breaks. `root` is the directory the kit hands in, game or app.
 */
function dossierRefusals(
  dir: string,
  root: 'game' | 'app',
  caps: DossierCaps,
): string[] {
  const found: string[] = [];
  found.push(...treeRefusals(dir, root, caps, found));
  found.push(...screenshotRefusals(dir, caps, found));
  return found;
}

/** Refusals for the handed-in tree itself (game/ or app/). */
function treeRefusals(
  dir: string,
  root: 'game' | 'app',
  caps: DossierCaps,
  found: string[],
): string[] {
  const extra: string[] = [];
  const treeDir = join(dir, root);
  if (!isDir(treeDir)) {
    extra.push(
      `dossier: ${root}/ is missing or not a directory (it is a directory of static files, its index.html at its root)`,
    );
    return extra;
  }

  const maxEntries = capFor(caps, root, 'max_files') ?? Infinity;
  const maxTreeBytes = capFor(caps, root, 'max_bytes') ?? Infinity;
  const maxPathBytes = capFor(caps, root, 'path_max_bytes') ?? GAME_PATH_MAX_BYTES;

  // Walk the tree the way buildDossier walks it: every file, directory and
  // link counts as an entry, and the files' sizes are summed. A stack of
  // still-to-visit relative directories, deepest push visited first.
  const files: TreeFile[] = [];
  const directories: string[] = [];
  const overlong: string[] = [];
  const perTopDir = new Map<string, number>();
  let entries = 0;
  const pending = [''];
  while (pending.length > 0) {
    const rel = pending.pop()!;
    const here = rel === '' ? treeDir : join(treeDir, rel);
    const shown = rel === '' ? `${root}/` : `${root}/${rel}/`;
    for (const e of listDir(here, shown, found)) {
      const path = rel === '' ? e.name : `${rel}/${e.name}`;
      const pathBytes = Buffer.byteLength(path);
      if (pathBytes > maxPathBytes) {
        overlong.push(
          `dossier cap: ${root}/${path} is a path of ${fmt(pathBytes)} bytes (max ${fmt(maxPathBytes)})`,
        );
      }
      entries++;
      const top = path.split('/')[0]!;
      const st = lstatSync(join(treeDir, path));
      if (st.isDirectory()) {
        directories.push(path);
        pending.push(path);
      } else if (st.isFile()) {
        files.push({ path, bytes: st.size });
      } else {
        found.push(
          `dossier: ${root}/${path} is a symbolic link or special file (${root}/ holds plain files and directories only)`,
        );
      }
      if (rel !== '') perTopDir.set(top, (perTopDir.get(top) ?? 0) + 1);
    }
  }

  extra.push(...overlong.slice(0, 5));
  if (overlong.length > 5) {
    extra.push(
      `dossier cap: ... and ${fmt(overlong.length - 5)} more paths under ${root}/ over ${fmt(maxPathBytes)} bytes`,
    );
  }
  if (entries > maxEntries) {
    const busiest = [...perTopDir]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([top, count]) => `${root}/${top}/ (${fmt(count)})`);
    extra.push(
      `dossier cap: ${root}/ has ${fmt(entries)} files and directories (max ${fmt(maxEntries)})${busiest.length > 0 ? `; the most in ${busiest.join(', ')}` : ''}`,
    );
  }
  const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
  if (totalBytes > maxTreeBytes) {
    const largest = [...files]
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, 3)
      .map((f) => `${root}/${f.path} (${fmt(f.bytes)} bytes)`);
    extra.push(
      `dossier cap: ${root}/'s files come to ${fmt(totalBytes)} bytes (max ${fmt(maxTreeBytes)}); the largest: ${largest.join(', ')}`,
    );
  }
  const index = files.find((f) => f.path === 'index.html');
  if (directories.includes('index.html')) {
    extra.push(`dossier: ${root}/index.html is a directory, not the page`);
  } else if (index === undefined) {
    extra.push(
      `dossier: ${root}/index.html is missing (the page a browser opens, at ${root}/'s root)`,
    );
  } else if (index.bytes > INDEX_HTML_MAX_BYTES) {
    extra.push(
      `dossier cap: ${root}/index.html is ${fmt(index.bytes)} bytes (max ${fmt(INDEX_HTML_MAX_BYTES)})`,
    );
  }
  return extra;
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Refusals for screenshots/: plain files whose names do not start with '.', in name order. */
function screenshotRefusals(dir: string, caps: DossierCaps, found: string[]): string[] {
  const extra: string[] = [];
  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(
    caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES,
    DOSSIER_MAX_BYTES,
  );
  if (!isDir(shotsDir)) {
    extra.push(
      'dossier: screenshots/ is missing or not a directory (it holds your PNG or JPEG screenshots, the first by name the cover)',
    );
    return extra;
  }
  const shots = listDir(shotsDir, 'screenshots/', found)
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort();
  if (shots.length === 0) {
    extra.push('dossier: screenshots/ holds no image (the first by name is the cover)');
  }
  if (shots.length > maxShots) {
    extra.push(
      `dossier cap: screenshots/ has ${fmt(shots.length)} files (max ${fmt(maxShots)}): ${shots.join(', ')}`,
    );
  }
  for (const name of shots) {
    const path = join(shotsDir, name);
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
      extra.push(
        `dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`,
      );
    }
    const bytes = lstatSync(path).size;
    if (bytes > maxShotBytes) {
      extra.push(
        `dossier cap: screenshots/${name} is ${fmt(bytes)} bytes (max ${fmt(maxShotBytes)})`,
      );
    }
    const head = readFileSync(path).subarray(0, 8);
    const isPng = head.equals(PNG_MAGIC);
    const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    if (!isPng && !isJpeg) {
      extra.push(
        `dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images: keep a file such as shots.json beside it)`,
      );
    }
  }
  return extra;
}

/** What main.ts prints on stderr when buildDossier refuses: every refusal found, then buildDossier's own words. */
function refusalReport(
  dir: string,
  root: 'game' | 'app',
  caps: DossierCaps,
  err: Error,
): string {
  let found: string[] = [];
  try {
    found = dossierRefusals(dir, root, caps);
  } catch {
    // A file that went away mid-walk: buildDossier's own words below still
    // name what it refused.
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${found.length} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
