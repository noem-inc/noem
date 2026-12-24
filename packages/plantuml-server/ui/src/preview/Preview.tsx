import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import {
  cursor,
  errorSvg,
  rendering,
  revealLine,
  source,
  status,
  svg,
} from '../document';
import { canCopyImage } from '../lib/clipboard';
import { keyLabel } from '../lib/platform';
import { PRESENT } from '../lib/shortcuts';
import { useCopied } from '../lib/use-copied';
import {
  copyImage,
  diagramName,
  errorDocument,
  openAtLine,
} from '../workspace';
import { describeElement, elementAt, elementsByLine } from './diagram-target';
import { downloadPng, downloadSvg, svgSize } from './export';
import styles from './Preview.module.css';
import { presenting, startPresenting, stopPresenting } from './present';
import { scrollIntoCanvas } from './scroll';
import { findSourceSpot } from './source-line';
import { clampZoom, fitZoom, manualZoom, nextStep, zoomMode } from './zoom';

const CANVAS_PADDING = 16;
/** A press that moves less than this is a click, not a pan. */
const CLICK_DISTANCE = 4;
/** Presenting: small diagrams are enlarged up to this. */
const MAX_PRESENT_ZOOM = 3;
/** Presenting: controls and pointer hide after this long without moving. */
const IDLE_MS = 2000;

function StatusText() {
  const s = status.value;
  if (rendering.value) {
    return <span>Rendering…</span>;
  }
  if (s.kind === 'ok') {
    return <span>Rendered in {Math.round(s.ms)} ms</span>;
  }
  if (s.kind === 'error') {
    return <span class={styles.statusError}>Error</span>;
  }
  return null;
}

function ErrorBanner() {
  const s = status.value;
  if (s.kind !== 'error') {
    return null;
  }
  const { message, line, file } = s.error;
  const fileId = file ? errorDocument(file) : null;
  const where = file
    ? `in ${file}${line ? `, line ${line}` : ''}`
    : line
      ? `line ${line}`
      : '';
  return (
    <div class={styles.banner} role="alert">
      <div class={styles.bannerText}>
        <strong>{svg.value ? 'Out of date' : 'Cannot render'}</strong>
        {where && <span> · {where}</span>}
        <span class={styles.bannerMessage}>{message}</span>
      </div>
      {line && !file && (
        <button
          type="button"
          class={styles.bannerButton}
          onClick={() => {
            revealLine.value = { line };
          }}
        >
          Go to line {line}
        </button>
      )}
      {line && fileId && (
        <button
          type="button"
          class={styles.bannerButton}
          onClick={() => void openAtLine(fileId, line)}
        >
          Open {fileId.slice(fileId.lastIndexOf('/') + 1)}
        </button>
      )}
    </div>
  );
}

function CopyImageButton() {
  const { copied, show } = useCopied();
  return (
    <button
      type="button"
      class={styles.button}
      disabled={!svg.value}
      title="Copy the diagram as a PNG image (2x)"
      onClick={async () => {
        if (await copyImage()) {
          show();
        }
      }}
    >
      <span aria-live="polite">{copied ? 'Copied' : 'Copy image'}</span>
    </button>
  );
}

function PresentButton() {
  const on = presenting.value;
  const keys = keyLabel(PRESENT.keys[0] ?? []);
  return (
    <button
      type="button"
      class={styles.button}
      disabled={!on && !svg.value}
      title={on ? 'Back to the editor (Esc)' : `Only the diagram (${keys})`}
      onClick={on ? stopPresenting : startPresenting}
    >
      {on ? 'Exit' : 'Present'}
    </button>
  );
}

function Toolbar({ zoom }: { zoom: number }) {
  const current = svg.value;
  return (
    <div class={styles.toolbar}>
      <div class={styles.status}>
        <StatusText />
      </div>
      <fieldset class={styles.group}>
        <legend class={styles.srOnly}>Zoom</legend>
        <button
          type="button"
          class={styles.button}
          aria-label="Zoom out"
          title="Zoom out"
          onClick={() => {
            zoomMode.value = 'manual';
            manualZoom.value = nextStep(zoom, -1);
          }}
        >
          −
        </button>
        <span class={styles.zoomValue} aria-live="polite">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          class={styles.button}
          aria-label="Zoom in"
          title="Zoom in"
          onClick={() => {
            zoomMode.value = 'manual';
            manualZoom.value = nextStep(zoom, 1);
          }}
        >
          +
        </button>
        <button
          type="button"
          class={styles.button}
          aria-pressed={zoomMode.value === 'fit'}
          title="Fit to pane"
          onClick={() => {
            zoomMode.value = 'fit';
          }}
        >
          Fit
        </button>
        <button
          type="button"
          class={styles.button}
          title="Actual size (100%)"
          onClick={() => {
            zoomMode.value = 'manual';
            manualZoom.value = 1;
          }}
        >
          1:1
        </button>
      </fieldset>
      <fieldset class={styles.group} data-export>
        <legend class={styles.srOnly}>Export</legend>
        {canCopyImage() && <CopyImageButton />}
        <button
          type="button"
          class={styles.button}
          disabled={!current}
          title="Download SVG"
          onClick={() => downloadSvg(current, diagramName.value)}
        >
          SVG
        </button>
        <button
          type="button"
          class={styles.button}
          disabled={!current}
          title="Download PNG (2x)"
          onClick={() => void downloadPng(current, diagramName.value)}
        >
          PNG
        </button>
      </fieldset>
      <PresentButton />
    </div>
  );
}

/** Rendered diagram with status, error banner, zoom / pan and export. */
export function Preview() {
  const canvas = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState({ width: 0, height: 0 });
  // Content point to keep under the cursor across a zoom change.
  const anchor = useRef<
    { x: number; y: number; cx: number; cy: number } | undefined
  >(undefined);

  const shown = svg.value || errorSvg.value;
  const stale = !!svg.value && status.value.kind === 'error';
  const size = svgSize(shown);
  const zoom =
    zoomMode.value === 'fit'
      ? fitZoom(
          size,
          {
            width: Math.max(1, available.width - 2 * CANVAS_PADDING),
            height: Math.max(1, available.height - 2 * CANVAS_PADDING),
          },
          presenting.value ? MAX_PRESENT_ZOOM : 1,
        )
      : manualZoom.value;

  const present = presenting.value;
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    setIdle(false);
    if (!present) {
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), IDLE_MS);
    };
    wake();
    const events = ['pointermove', 'pointerdown', 'keydown'] as const;
    for (const name of events) {
      window.addEventListener(name, wake);
    }
    return () => {
      clearTimeout(timer);
      for (const name of events) {
        window.removeEventListener(name, wake);
      }
    };
  }, [present]);

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // Track the pane size for "fit".
  useEffect(() => {
    const el = canvas.current;
    if (!el) {
      return;
    }
    // Applied on the next frame: changing layout inside the callback makes
    // the browser report a "ResizeObserver loop" error, which the engine
    // would take for its own crash if a render is in flight.
    let frame = 0;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) {
        return;
      }
      const { width, height } = entry.contentRect;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        setAvailable({
          width: width + 2 * CANVAS_PADDING,
          height: height + 2 * CANVAS_PADDING,
        }),
      );
    });
    observer.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  // Keep the anchored content point under the cursor after zooming.
  useLayoutEffect(() => {
    const el = canvas.current;
    const p = paper.current;
    const a = anchor.current;
    if (!el || !p || !a) {
      return;
    }
    anchor.current = undefined;
    el.scrollLeft = p.offsetLeft + a.x * zoom - a.cx;
    el.scrollTop = p.offsetTop + a.y * zoom - a.cy;
  }, [zoom]);

  // Cmd/Ctrl + wheel (and trackpad pinch) zooms around the cursor.
  useEffect(() => {
    const el = canvas.current;
    if (!el) {
      return;
    }
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !paper.current) {
        return;
      }
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const cx = event.clientX - rect.left;
      const cy = event.clientY - rect.top;
      const current = zoomRef.current;
      anchor.current = {
        x: (el.scrollLeft + cx - paper.current.offsetLeft) / current,
        y: (el.scrollTop + cy - paper.current.offsetTop) / current,
        cx,
        cy,
      };
      zoomMode.value = 'manual';
      // ~22% per mouse-wheel notch (deltaY ~100); trackpad pinch sends
      // small deltas, so it stays smooth.
      manualZoom.value = clampZoom(current * Math.exp(-event.deltaY * 0.002));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Marks what the editor's current line draws, and scrolls to it when the
  // cursor was placed there (not while typing). An outdated diagram keeps its
  // marks until the next render, and loses them if that fails.
  const byLine = useRef<
    | { svg: string; source: string; elements: Map<number, Element[]> }
    | undefined
  >(undefined);
  const marked = useRef<Element[]>([]);
  /** Last cursor position dealt with: each one scrolls at most once. */
  const scrolledFor = useRef<unknown>(null);
  const place = cursor.value;
  const busy = rendering.value;
  const good = status.value.kind === 'ok';
  useEffect(() => {
    if (busy || !paper.current || !canvas.current) {
      return;
    }
    let elements: Element[] = [];
    if (good) {
      const text = source.peek();
      if (byLine.current?.svg !== shown || byLine.current.source !== text) {
        byLine.current = {
          svg: shown,
          source: text,
          elements: elementsByLine(paper.current, text),
        };
      }
      elements = byLine.current.elements.get(place.line) ?? [];
    }
    for (const element of marked.current) {
      element.removeAttribute('data-current');
    }
    for (const element of elements) {
      element.setAttribute('data-current', '');
    }
    marked.current = elements;
    if (scrolledFor.current !== place) {
      scrolledFor.current = place;
      if (!place.typing) {
        scrollIntoCanvas(canvas.current, elements);
      }
    }
  }, [shown, busy, good, place]);

  /** The element at a point that leads to a source line, and that line. */
  const targetAt = (x: number, y: number) => {
    if (presenting.peek()) {
      return null; // the editor is hidden
    }
    const element = paper.current && elementAt(paper.current, x, y);
    const spot =
      element &&
      findSourceSpot(
        source.peek(),
        describeElement(paper.current as Element, element),
        rendering.peek() || status.peek().kind === 'error',
      );
    return spot ? { element, spot } : null;
  };

  // Marks the element under the pointer that a click would look up. The SVG
  // is not Preact's, so its elements can carry the attribute.
  const hovered = useRef<Element | null>(null);
  const setHovered = (element: Element | null) => {
    if (element !== hovered.current) {
      hovered.current?.removeAttribute('data-hovered');
      element?.setAttribute('data-hovered', '');
      hovered.current = element;
      canvas.current?.toggleAttribute('data-on-element', !!element);
    }
  };
  const onPointerMove = (event: PointerEvent) => {
    if (event.buttons === 0 && event.pointerType === 'mouse') {
      const onLink = (event.target as Element).closest('a');
      setHovered(
        onLink
          ? null
          : (targetAt(event.clientX, event.clientY)?.element ?? null),
      );
    }
  };

  // Drag to pan, click to go to the source (links stay clickable).
  const onPointerDown = (event: PointerEvent) => {
    const el = canvas.current;
    if (
      !el ||
      (event.button !== 0 && event.button !== 1) ||
      (event.target as Element).closest('a')
    ) {
      return;
    }
    event.preventDefault();
    el.setPointerCapture(event.pointerId);
    let lastX = event.clientX;
    let lastY = event.clientY;
    const { clientX: startX, clientY: startY, button } = event;
    let moved = false;
    const onMove = (e: PointerEvent) => {
      if (
        !moved &&
        Math.hypot(e.clientX - startX, e.clientY - startY) < CLICK_DISTANCE
      ) {
        return;
      }
      if (!moved) {
        moved = true;
        el.dataset.panning = 'true';
        setHovered(null);
      }
      el.scrollLeft -= e.clientX - lastX;
      el.scrollTop -= e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onUp = (e: PointerEvent) => {
      delete el.dataset.panning;
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      if (e.type === 'pointerup' && !moved && button === 0) {
        const target = targetAt(startX, startY);
        if (target) {
          revealLine.value = target.spot;
          // The editor has moved its cursor by now. What was clicked is in
          // view: do not scroll it away from the pointer.
          scrolledFor.current = cursor.peek();
        }
      }
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  };

  return (
    <section
      class={styles.preview}
      aria-label="Diagram preview"
      data-presenting={present}
      data-idle={idle}
    >
      <Toolbar zoom={zoom} />
      <ErrorBanner />
      <div
        ref={canvas}
        class={styles.canvas}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setHovered(null)}
      >
        {shown && (
          <div
            ref={paper}
            class={styles.paper}
            data-stale={stale}
            style={{ zoom }}
            dangerouslySetInnerHTML={{ __html: shown }}
          />
        )}
      </div>
    </section>
  );
}
