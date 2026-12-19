#!/usr/bin/env node

/**
 * Vendors the PlantUML standard-library packs listed in stdlib.manifest.json
 * into vendor/stdlib/ (gitignored). The UI build turns them into lazily
 * loaded, hashed assets so the app works fully offline.
 *
 *   node scripts/fetch-stdlib.mts          download missing / mismatched files
 *   node scripts/fetch-stdlib.mts --pin    re-pin to the installed
 *                                          @plantuml/core version and re-hash
 *                                          every listed pack
 *
 * Packs come from the gh-pages branch of plantuml/plantuml, at the deploy of
 * the release tag matching the installed @plantuml/core version, so engine and
 * packs always come from the same build. Every file is verified against the
 * sha256 recorded in the manifest.
 *
 * --pin talks to the GitHub API (unauthenticated: 60 requests/hour; set
 * GITHUB_TOKEN to raise that).
 */

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

interface Manifest {
  plantumlVersion: string;
  source: string;
  files: Record<string, string>;
}

const REPO = 'plantuml/plantuml';
const PACKS_DIR = 'js-plantuml';

const packageDir = resolve(import.meta.dirname, '..');
const manifestPath = join(packageDir, 'stdlib.manifest.json');
const outDir = join(packageDir, 'vendor', 'stdlib');
const pin = process.argv.includes('--pin');

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
const installedVersion = (
  createRequire(join(packageDir, 'package.json'))(
    '@plantuml/core/package.json',
  ) as { version: string }
).version;

const sha256 = (data: Uint8Array) =>
  `sha256-${createHash('sha256').update(data).digest('base64')}`;

async function github<T>(path: string): Promise<T> {
  const headers: Record<string, string> = {
    accept: 'application/vnd.github+json',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const response = await fetch(`https://api.github.com/repos/${REPO}${path}`, {
    headers,
  });
  if (!response.ok) {
    throw new Error(`GitHub API ${response.status} for ${path}`);
  }
  return (await response.json()) as T;
}

/** Commit sha + date the release tag `v<version>` points at. */
async function resolveReleaseCommit(
  version: string,
): Promise<{ sha: string; date: string }> {
  let ref = await github<{ object: { type: string; sha: string } }>(
    `/git/ref/tags/v${version}`,
  );
  // Annotated tags point at a tag object; follow it to the commit.
  while (ref.object.type === 'tag') {
    ref = await github(`/git/tags/${ref.object.sha}`);
  }
  const commit = await github<{
    sha: string;
    commit: { committer: { date: string } };
  }>(`/commits/${ref.object.sha}`);
  return { sha: commit.sha, date: commit.commit.committer.date };
}

/**
 * The most recent gh-pages commit whose message is `deploy: <releaseSha>`,
 * i.e. the published build of exactly that release.
 */
async function findDeploy(release: { sha: string; date: string }) {
  const until = new Date(Date.parse(release.date) + 14 * 86_400_000);
  for (let page = 1; page <= 10; page++) {
    const commits = await github<
      { sha: string; commit: { message: string } }[]
    >(
      `/commits?sha=gh-pages&since=${release.date}&until=${until.toISOString()}&per_page=100&page=${page}`,
    );
    const deploys = commits.filter((c) =>
      c.commit.message.startsWith(`deploy: ${release.sha}`),
    );
    // The API lists newest first: the first match is the latest deploy.
    if (deploys[0]) {
      return deploys[0].sha;
    }
    if (commits.length < 100) {
      break;
    }
  }
  throw new Error(
    `No gh-pages deploy of ${release.sha} found within 14 days of the release`,
  );
}

function readLocal(name: string): Uint8Array | undefined {
  try {
    return readFileSync(join(outDir, name));
  } catch {
    return undefined;
  }
}

async function download(name: string): Promise<Uint8Array> {
  const url = new URL(name, manifest.source);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

if (pin) {
  const release = await resolveReleaseCommit(installedVersion);
  const deploy = await findDeploy(release);
  manifest.plantumlVersion = installedVersion;
  manifest.source = `https://raw.githubusercontent.com/${REPO}/${deploy}/${PACKS_DIR}/`;
  console.log(
    `stdlib: v${installedVersion} -> release ${release.sha.slice(0, 10)} -> gh-pages ${deploy.slice(0, 10)}`,
  );
} else if (manifest.plantumlVersion !== installedVersion) {
  throw new Error(
    `stdlib.manifest.json is pinned to PlantUML ${manifest.plantumlVersion}, but @plantuml/core ${installedVersion} is installed. Run \`pnpm stdlib:pin\` and commit the manifest.`,
  );
}

/**
 * vendor/stdlib/index.json: include name -> file paths, for editor
 * autocompletion. Packs register files as `PLANTUML_STDLIB.<ns>["<path>"]=`;
 * alias packs (awslib -> awslib14) carry `link:"<target>"` in their INFO and
 * are listed under the alias name instead of the target.
 */
function writeIncludeIndex(): void {
  const KEY = String.raw`(?:\.([\w$]+)|\["([^"]+)"\])`;
  const fileRe = new RegExp(`PLANTUML_STDLIB${KEY}${KEY}=`, 'g');
  const linkRe = new RegExp(
    String.raw`PLANTUML_STDLIB_INFO${KEY}=\{[^}]*?link:"([^"]+)"`,
    'g',
  );
  const files = new Map<string, Set<string>>();
  const aliases = new Map<string, string>();
  for (const name of Object.keys(manifest.files)) {
    const text = readFileSync(join(outDir, name), 'utf8');
    for (const m of text.matchAll(linkRe)) {
      aliases.set((m[1] ?? m[2]) as string, m[3] as string);
    }
    for (const m of text.matchAll(fileRe)) {
      const ns = (m[1] ?? m[2]) as string;
      const path = (m[3] ?? m[4]) as string;
      if (path.startsWith('_')) {
        continue; // _examples_ and other internals
      }
      let set = files.get(ns);
      if (!set) {
        set = new Set();
        files.set(ns, set);
      }
      set.add(path);
    }
  }
  const aliasTargets = new Set(aliases.values());
  const libs: Record<string, string[]> = {};
  for (const [ns, set] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    if (!aliasTargets.has(ns)) {
      libs[ns] = [...set].sort();
    }
  }
  for (const [alias, target] of aliases) {
    const set = files.get(target);
    if (set) {
      libs[alias] = [...set].sort();
    }
  }
  writeFileSync(join(outDir, 'index.json'), `${JSON.stringify({ libs })}\n`);
}

mkdirSync(outDir, { recursive: true });

let fetched = 0;
for (const [name, expected] of Object.entries(manifest.files)) {
  const local = pin ? undefined : readLocal(name);
  if (local && sha256(local) === expected) {
    continue;
  }
  const data = await download(name);
  const actual = sha256(data);
  if (pin) {
    manifest.files[name] = actual;
  } else if (actual !== expected) {
    throw new Error(
      `Checksum mismatch for ${name}: expected ${expected}, got ${actual}`,
    );
  }
  writeFileSync(join(outDir, name), data);
  fetched++;
}

writeIncludeIndex();

if (pin) {
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

console.log(
  `stdlib: ${Object.keys(manifest.files).length} packs ready` +
    (fetched ? ` (${fetched} downloaded)` : '') +
    (pin ? ', manifest re-pinned' : ''),
);
