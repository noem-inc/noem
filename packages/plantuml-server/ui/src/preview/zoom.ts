import { signal } from '@preact/signals';

/** `fit`: scale to the pane (above 100% only when presenting); `manual`: fixed level. */
export type ZoomMode = 'fit' | 'manual';

export const zoomMode = signal<ZoomMode>('fit');
export const manualZoom = signal(1);

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;
const STEPS = [
  0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4,
];

export const clampZoom = (z: number) =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export function nextStep(current: number, direction: 1 | -1): number {
  const eps = 0.001;
  const step =
    direction > 0
      ? STEPS.find((s) => s > current + eps)
      : [...STEPS].reverse().find((s) => s < current - eps);
  return step ?? current;
}

/** Fit `content` into `available` (both in px), at most at `max`. */
export function fitZoom(
  content: { width: number; height: number },
  available: { width: number; height: number },
  max = 1,
): number {
  return clampZoom(
    Math.min(
      max,
      available.width / content.width,
      available.height / content.height,
    ),
  );
}
