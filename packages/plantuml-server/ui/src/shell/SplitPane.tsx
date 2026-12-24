import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';

import { persistedSignal } from '../lib/persisted';
import styles from './SplitPane.module.css';

interface SplitPaneProps {
  /** localStorage key for the ratio. */
  id: string;
  /** Initial share of the first pane, 0..1. Double-click resets to it. */
  initialRatio?: number;
  /** Minimum width of each pane in px. */
  minSize?: number;
  /** Accessible name of the resize handle. */
  label: string;
  first: ComponentChildren;
  second: ComponentChildren;
  /** Shows only the second pane; the first stays mounted. */
  secondOnly?: boolean;
}

const KEY_STEP = 0.02;
const clampRatio = (r: number) => Math.min(0.95, Math.max(0.05, r));
const isRatio = (v: unknown): v is number =>
  typeof v === 'number' && v > 0 && v < 1;

const ratios = new Map<string, ReturnType<typeof persistedSignal<number>>>();

function ratioSignal(id: string, initial: number) {
  let s = ratios.get(id);
  if (!s) {
    s = persistedSignal(`split:${id}`, initial, isRatio);
    ratios.set(id, s);
  }
  return s;
}

/** Two panes side by side with a draggable, keyboard-accessible divider. */
export function SplitPane({
  id,
  initialRatio = 0.5,
  minSize = 160,
  label,
  first,
  second,
  secondOnly = false,
}: SplitPaneProps) {
  const ratio = ratioSignal(id, initialRatio);
  const container = useRef<HTMLDivElement>(null);

  const onPointerDown = (event: PointerEvent) => {
    const el = container.current;
    if (!el || event.button !== 0) {
      return;
    }
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    document.body.classList.add('is-resizing');

    const onMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      ratio.value = clampRatio((e.clientX - rect.left) / rect.width);
    };
    const onUp = () => {
      document.body.classList.remove('is-resizing');
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const step =
      event.key === 'ArrowLeft'
        ? -KEY_STEP
        : event.key === 'ArrowRight'
          ? KEY_STEP
          : 0;
    if (step) {
      event.preventDefault();
      ratio.value = clampRatio(ratio.value + step);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      ratio.value = event.key === 'Home' ? 0.05 : 0.95;
    }
  };

  const r = ratio.value;
  return (
    <div
      ref={container}
      class={styles.split}
      data-second-only={secondOnly}
      style={{
        gridTemplateColumns: `minmax(${minSize}px, ${r}fr) var(--handle-size) minmax(${minSize}px, ${1 - r}fr)`,
      }}
    >
      <div class={styles.pane}>{first}</div>
      {/* biome-ignore lint/a11y/useSemanticElements: an <hr> cannot be focused and dragged */}
      <div
        class={styles.handle}
        role="separator"
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemin={5}
        aria-valuemax={95}
        aria-valuenow={Math.round(r * 100)}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
        onDblClick={() => {
          ratio.value = initialRatio;
        }}
      />
      <div class={styles.pane}>{second}</div>
    </div>
  );
}
