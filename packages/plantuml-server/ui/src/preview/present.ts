import { signal } from '@preact/signals';

import { manualZoom, zoomMode } from './zoom';

/**
 * Presentation: only the diagram, on the whole screen where the browser
 * allows it, else in the whole window. The rest of the page is hidden, not
 * removed: the editor keeps its cursor, undo history and unsaved text.
 */
export const presenting = signal(false);

/** Puts back what startPresenting() changed. */
let restore: (() => void) | undefined;

export function startPresenting(): void {
  if (presenting.value) {
    return;
  }
  const mode = zoomMode.value;
  const zoom = manualZoom.value;
  const focused = document.activeElement;
  restore = () => {
    zoomMode.value = mode;
    manualZoom.value = zoom;
    // Once it is displayed again.
    requestAnimationFrame(() => {
      if (focused instanceof HTMLElement) {
        focused.focus();
      }
    });
  };
  zoomMode.value = 'fit';
  presenting.value = true;
  // Hidden, but typing would still reach it for a moment.
  if (focused instanceof HTMLElement && focused.isContentEditable) {
    focused.blur();
  }
  document.documentElement.requestFullscreen?.().then(
    () => {
      if (!presenting.value) {
        leaveFullscreen(); // ended before the browser was ready
      }
    },
    () => undefined, // not allowed: the window has to do
  );
}

export function stopPresenting(): void {
  if (!presenting.value) {
    return;
  }
  presenting.value = false;
  restore?.();
  restore = undefined;
  leaveFullscreen();
}

function leaveFullscreen(): void {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => undefined);
  }
}

// In fullscreen the browser handles Esc itself and only reports the change.
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) {
    stopPresenting();
  }
});

window.addEventListener('keydown', (event) => {
  if (
    // `code`: Option changes the typed character on Mac.
    event.ctrlKey &&
    event.altKey &&
    !event.metaKey &&
    !event.shiftKey &&
    event.code === 'KeyP'
  ) {
    event.preventDefault();
    if (presenting.value) {
      stopPresenting();
    } else {
      startPresenting();
    }
  } else if (
    event.key === 'Escape' &&
    presenting.value &&
    !document.querySelector('dialog[open]') // Esc closes that first
  ) {
    event.preventDefault();
    stopPresenting();
  }
});
