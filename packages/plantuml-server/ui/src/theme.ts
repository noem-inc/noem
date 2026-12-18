import { computed, effect, signal } from '@preact/signals';

import { persistedSignal } from './lib/persisted';

export type ThemePreference = 'light' | 'dark' | 'system';
export type Theme = 'light' | 'dark';

export const THEME_PREFERENCES: readonly ThemePreference[] = [
  'light',
  'dark',
  'system',
];

const isPreference = (value: unknown): value is ThemePreference =>
  THEME_PREFERENCES.includes(value as ThemePreference);

// Key must match the inline script in index.html (applied before first paint).
export const themePreference = persistedSignal<ThemePreference>(
  'theme',
  'system',
  isPreference,
);

const media = matchMedia('(prefers-color-scheme: dark)');
const systemTheme = signal<Theme>(media.matches ? 'dark' : 'light');
media.addEventListener('change', (event) => {
  systemTheme.value = event.matches ? 'dark' : 'light';
});

/** The theme actually shown: the preference, or the OS theme for `system`. */
export const theme = computed<Theme>(() =>
  themePreference.value === 'system'
    ? systemTheme.value
    : themePreference.value,
);

effect(() => {
  document.documentElement.dataset.theme = theme.value;
});
