import { type Signal, signal } from '@preact/signals';

import { renderInBackground } from '../document';
import { callText } from '../editor/macros';
import { libraryFiles } from '../render/library';
import { type Icon, listIcons, PROVIDERS, type Provider } from './catalog';

/** State of the icon panel: what is loaded, and the pictures drawn so far. */

export const iconsOpen = signal(false);

/** An icon to add to the open document (new object = new request). */
export const iconToInsert = signal<{ icon: Icon } | null>(null);

export type ProviderIcons =
  | { kind: 'loading' }
  | { kind: 'ready'; icons: Icon[] }
  | { kind: 'failed'; message: string };

export const iconsByProvider = signal<Record<string, ProviderIcons>>({});

const setIcons = (id: string, value: ProviderIcons) => {
  iconsByProvider.value = { ...iconsByProvider.peek(), [id]: value };
};

async function loadProvider(provider: Provider): Promise<void> {
  const known = iconsByProvider.peek()[provider.id];
  if (known && known.kind !== 'failed') {
    return;
  }
  setIcons(provider.id, { kind: 'loading' });
  // The engine loads a library when a diagram includes it.
  const result = await renderInBackground(
    `@startuml\n!include <${provider.common}>\nrectangle a\n@enduml`,
  );
  const files = libraryFiles(provider.id);
  setIcons(
    provider.id,
    files
      ? { kind: 'ready', icons: listIcons(provider, files) }
      : {
          kind: 'failed',
          message: result.notes[0] ?? `Could not load ${provider.title}.`,
        },
  );
}

/** Loads all libraries, the largest (AWS) last. */
export async function loadIcons(): Promise<void> {
  for (const provider of [...PROVIDERS].reverse()) {
    await loadProvider(provider);
  }
}

// --- Pictures -----------------------------------------------------------
// Drawn by the engine with the icon's own macro, so they look as they will in
// the diagram. A few at a time: the engine blocks the page while it draws.

const BATCH = 10;

/** Address of the picture; null = the engine drew none. */
const pictures = new Map<string, Signal<string | null | undefined>>();
const wanted = new Map<string, Icon>();
let drawing = false;

export function pictureOf(icon: Icon): Signal<string | null | undefined> {
  let picture = pictures.get(icon.path);
  if (!picture) {
    picture = signal(undefined);
    pictures.set(icon.path, picture);
  }
  return picture;
}

/** Icons that came into view, or left it before they were drawn. */
export function wantPicture(icon: Icon, visible: boolean): void {
  if (!visible) {
    wanted.delete(icon.path);
  } else if (pictureOf(icon).peek() === undefined) {
    wanted.set(icon.path, icon);
    void drawWanted();
  }
}

async function drawWanted(): Promise<void> {
  if (drawing) {
    return;
  }
  drawing = true;
  try {
    // Icons that come into view together are reported one by one.
    await nextTask();
    while (wanted.size > 0) {
      const [first] = wanted.values();
      const batch = [...wanted.values()]
        .filter(({ provider }) => provider === first?.provider)
        .slice(0, BATCH);
      await draw(batch);
      await nextTask(); // let the page respond in between
    }
  } finally {
    drawing = false;
  }
}

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

async function draw(icons: Icon[]): Promise<void> {
  const [first] = icons;
  if (!first) {
    return;
  }
  const result = await renderInBackground(
    [
      '@startuml',
      ...[first.provider.common, ...icons.map(({ path }) => path)].map(
        (path) => `!include <${path}>`,
      ),
      ...icons.map(({ macro }, index) =>
        callText(macro, { alias: `i${index}` }),
      ),
      '@enduml',
    ].join('\n'),
  );
  const svg = result.ok
    ? new DOMParser().parseFromString(result.svg, 'image/svg+xml')
    : null;
  const found = icons.map((_, index) => {
    const image = svg?.querySelector(`[data-qualified-name="i${index}"] image`);
    const address =
      image?.getAttribute('href') ?? image?.getAttribute('xlink:href');
    return address?.startsWith('data:image/') ? address : null;
  });
  // One icon the engine cannot draw fails all of them: try one by one.
  if (icons.length > 1 && found.every((address) => address === null)) {
    for (const icon of icons) {
      await draw([icon]);
    }
    return;
  }
  icons.forEach((icon, index) => {
    wanted.delete(icon.path);
    pictureOf(icon).value = found[index] ?? null;
  });
}
