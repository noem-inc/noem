import { useSignal } from '@preact/signals';
import { useEffect, useMemo, useRef } from 'preact/hooks';

import { type Icon, PROVIDERS, searchIcons } from './catalog';
import styles from './IconPanel.module.css';
import {
  iconsByProvider,
  iconsOpen,
  iconToInsert,
  loadIcons,
  pictureOf,
  wantPicture,
} from './icons';

/** Opens and closes the panel. */
export function IconsButton({ class: className }: { class?: string }) {
  return (
    <button
      type="button"
      class={className}
      aria-expanded={iconsOpen.value}
      aria-controls="icon-panel"
      title="Add AWS, Azure, Google Cloud and Kubernetes icons"
      onClick={() => {
        iconsOpen.value = !iconsOpen.value;
      }}
    >
      Icons
    </button>
  );
}

type Observe = (element: Element, icon: Icon) => () => void;

/** Cloud icons to add to the diagram; stays open to add several. */
export function IconPanel() {
  const query = useSignal('');
  const only = useSignal<string | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void loadIcons();
    search.current?.focus();
  }, []);

  // One observer for all: draws the icons that are (almost) in view.
  const observe = useMemo<Observe>(() => {
    const icons = new Map<Element, Icon>();
    let observer: IntersectionObserver | undefined;
    return (element, icon) => {
      observer ??= new IntersectionObserver(
        (entries) => {
          for (const { target, isIntersecting } of entries) {
            const seen = icons.get(target);
            if (seen) {
              wantPicture(seen, isIntersecting);
            }
          }
        },
        { root: list.current, rootMargin: '100px' },
      );
      icons.set(element, icon);
      observer.observe(element);
      return () => {
        icons.delete(element);
        observer?.unobserve(element);
        wantPicture(icon, false);
      };
    };
  }, []);

  const typed = query.value;
  const loaded = iconsByProvider.value;
  const groups = useMemo(
    () =>
      PROVIDERS.map((provider) => {
        const state = loaded[provider.id];
        return {
          provider,
          state,
          icons: state?.kind === 'ready' ? searchIcons(state.icons, typed) : [],
        };
      }),
    [loaded, typed],
  );
  const shown = groups.filter(
    ({ provider, state, icons }) =>
      (only.value === null || only.value === provider.id) &&
      (icons.length > 0 || state?.kind !== 'ready'),
  );

  return (
    <section id="icon-panel" class={styles.panel} aria-label="Icons">
      <div class={styles.bar}>
        <input
          ref={search}
          type="search"
          class={styles.search}
          placeholder="Search icons"
          aria-label="Search icons"
          value={typed}
          onInput={(event) => {
            query.value = event.currentTarget.value;
            list.current?.scrollTo({ top: 0 });
          }}
        />
        {[{ id: null, title: 'All' }, ...PROVIDERS].map(({ id, title }) => (
          <button
            key={title}
            type="button"
            class={styles.filter}
            aria-pressed={only.value === id}
            onClick={() => {
              only.value = id;
              list.current?.scrollTo({ top: 0 });
            }}
          >
            {title}
          </button>
        ))}
        <button
          type="button"
          class={styles.close}
          aria-label="Close icons"
          title="Close (Esc)"
          onClick={() => {
            iconsOpen.value = false;
          }}
        >
          ×
        </button>
      </div>
      <div ref={list} class={styles.list}>
        {shown.length === 0 && (
          <p class={styles.message}>No icons match “{typed}”.</p>
        )}
        {shown.map(({ provider, state, icons }) => (
          <section key={provider.id} aria-label={provider.title}>
            <h3 class={styles.heading}>
              {provider.title}
              {icons.length > 0 && <span> {icons.length}</span>}
            </h3>
            {state?.kind === 'failed' && (
              <p class={styles.message} role="alert">
                {state.message}
              </p>
            )}
            {state?.kind !== 'ready' && state?.kind !== 'failed' && (
              <p class={styles.message}>Loading…</p>
            )}
            <div class={styles.grid}>
              {icons.map((icon) => (
                <IconTile key={icon.path} icon={icon} observe={observe} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}

function IconTile({ icon, observe }: { icon: Icon; observe: Observe }) {
  const tile = useRef<HTMLButtonElement>(null);
  useEffect(
    () => (tile.current ? observe(tile.current, icon) : undefined),
    [icon, observe],
  );
  const picture = pictureOf(icon).value;
  return (
    <button
      ref={tile}
      type="button"
      class={styles.tile}
      title={`${icon.title} (${icon.path})`}
      onClick={() => {
        iconToInsert.value = { icon };
      }}
    >
      <span class={styles.picture}>
        {picture && <img src={picture} alt="" />}
      </span>
      <span class={styles.name}>{icon.title}</span>
    </button>
  );
}
