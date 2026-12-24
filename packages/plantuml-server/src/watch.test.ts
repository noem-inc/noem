import { type FSWatcher, watch } from 'node:fs';
import {
  appendFile,
  mkdir,
  mkdtemp,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createRootWatcher,
  type RootWatcher,
  type WatchEvent,
} from './watch.js';

// The real `watch`, which a test can replace for one call.
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return { ...fs, watch: vi.fn(fs.watch) };
});

// Real file-system events (except for the flood): timings are generous, assertions only look at
// what arrived after each step settled.
const DEBOUNCE = 40;
const settle = () => new Promise((resolve) => setTimeout(resolve, 400));

let root: string;
let watcher: RootWatcher;
let events: WatchEvent[];
let warnings: string[];
let unsubscribe: () => void;

const summary = () =>
  events.map((e) => ('path' in e ? `${e.type} ${e.path}` : e.type));

/** Runs a step and returns the events it caused. */
async function step(action: () => Promise<unknown>): Promise<string[]> {
  events = [];
  await action();
  await settle();
  return summary();
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'plantuml-watch-')));
  await mkdir(join(root, 'sub'));
  events = [];
  warnings = [];
  watcher = createRootWatcher(root, {
    debounceMs: DEBOUNCE,
    maxPending: 50,
    onWarning: (message) => warnings.push(message),
  });
  unsubscribe = watcher.subscribe((event) => events.push(event));
  await settle(); // let the platform watcher start
});

afterEach(async () => {
  watcher.close();
  await rm(root, { recursive: true, force: true });
});

describe('createRootWatcher', () => {
  it('reports created and edited files once per burst, with an ETag', async () => {
    expect(await step(() => writeFile(join(root, 'a.puml'), '1'))).toEqual([
      'changed a.puml',
    ]);
    const [created] = events;
    expect(created).toMatchObject({ etag: expect.stringMatching(/^"/) });

    expect(
      await step(async () => {
        await appendFile(join(root, 'a.puml'), '2');
        await appendFile(join(root, 'a.puml'), '3');
      }),
    ).toEqual(['changed a.puml']);
  });

  it('drops a rewrite with identical bytes', async () => {
    await step(() => writeFile(join(root, 'a.puml'), 'same'));
    expect(await step(() => writeFile(join(root, 'a.puml'), 'same'))).toEqual(
      [],
    );
  });

  it('sees an editor-style save (dot temp file + rename) as one change', async () => {
    await step(() => writeFile(join(root, 'a.puml'), 'old'));
    expect(
      await step(async () => {
        await writeFile(join(root, '.a.puml.tmp'), 'new');
        await rename(join(root, '.a.puml.tmp'), join(root, 'a.puml'));
      }),
    ).toEqual(['changed a.puml']);
  });

  it('reports renames as removed + changed, and deletes', async () => {
    await step(() => writeFile(join(root, 'a.puml'), 'x'));
    const renamed = await step(() =>
      rename(join(root, 'a.puml'), join(root, 'b.puml')),
    );
    expect(renamed.sort()).toEqual(['changed b.puml', 'removed a.puml']);
    expect(await step(() => rm(join(root, 'b.puml')))).toEqual([
      'removed b.puml',
    ]);
  });

  it('ignores other files, dot entries and node_modules', async () => {
    expect(
      await step(async () => {
        await writeFile(join(root, 'notes.txt'), 'x');
        await mkdir(join(root, '.git'));
        await writeFile(join(root, '.git', 'x.puml'), 'x');
        await mkdir(join(root, 'node_modules'));
        await writeFile(join(root, 'node_modules', 'y.puml'), 'x');
      }),
    ).toEqual([]);
  });

  it('asks for a rescan when folders change', async () => {
    expect(await step(() => mkdir(join(root, 'new')))).toEqual(['rescan']);
    expect(
      await step(() => rename(join(root, 'sub'), join(root, 'sub2'))),
    ).toContain('rescan');
  });

  it('turns a flood into a single rescan, then reports files again', async () => {
    // Raw events are sent by hand: with real files, a slow disk spreads them
    // out and the cap is never reached.
    let raw: (type: string, filename: string) => void = () => undefined;
    vi.mocked(watch).mockImplementationOnce(((
      _path: string,
      _options: object,
      listener: typeof raw,
    ) => {
      raw = listener;
      return { on: vi.fn(), close: vi.fn() } as unknown as FSWatcher;
    }) as unknown as typeof watch);
    const flooded = createRootWatcher(root, {
      debounceMs: DEBOUNCE,
      maxPending: 50,
    });
    const got: WatchEvent[] = [];
    flooded.subscribe((event) => got.push(event));

    for (let i = 0; i < 200; i++) {
      raw('rename', `f${i}.puml`);
    }
    await settle();
    expect(got).toEqual([{ type: 'rescan' }]);

    await writeFile(join(root, 'a.puml'), 'x');
    raw('change', 'a.puml');
    await settle();
    expect(got.slice(1)).toMatchObject([{ type: 'changed', path: 'a.puml' }]);
    flooded.close();
  });

  it('stops with the last subscriber and restarts with the next', async () => {
    unsubscribe();
    expect(await step(() => writeFile(join(root, 'a.puml'), '1'))).toEqual([]);
    const again: WatchEvent[] = [];
    watcher.subscribe((event) => again.push(event));
    await settle();
    await writeFile(join(root, 'a.puml'), '2');
    await settle();
    expect(again.map((e) => e.type)).toEqual(['changed']);
  });

  it('warns once and asks for a rescan when watching fails', async () => {
    const broken = createRootWatcher(join(root, 'missing'), {
      onWarning: (message) => warnings.push(message),
    });
    const got: WatchEvent[] = [];
    broken.subscribe((event) => got.push(event));
    broken.subscribe(() => undefined);
    expect(got).toEqual([{ type: 'rescan' }]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('File watching stopped');
    broken.close();
  });
});
