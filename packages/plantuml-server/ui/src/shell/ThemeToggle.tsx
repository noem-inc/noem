import {
  THEME_PREFERENCES,
  type ThemePreference,
  themePreference,
} from '../theme';
import styles from './ThemeToggle.module.css';

const LABELS: Record<ThemePreference, string> = {
  light: 'Light',
  dark: 'Dark',
  system: 'System',
};

/** Segmented `Light | Dark | System` control (a radio group). */
export function ThemeToggle() {
  return (
    <fieldset class={styles.group}>
      <legend class={styles.legend}>Theme</legend>
      {THEME_PREFERENCES.map((value) => (
        <label
          key={value}
          class={styles.option}
          data-checked={themePreference.value === value}
        >
          <input
            type="radio"
            name="theme"
            value={value}
            class={styles.input}
            checked={themePreference.value === value}
            onChange={() => {
              themePreference.value = value;
            }}
          />
          {LABELS[value]}
        </label>
      ))}
    </fieldset>
  );
}
