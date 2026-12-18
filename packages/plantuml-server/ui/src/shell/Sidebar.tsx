import styles from './Sidebar.module.css';

/** Placeholder: the drafts / diagram list lands in 2d. */
export function Sidebar() {
  return (
    <nav class={styles.sidebar} aria-label="Diagrams">
      <h2 class={styles.heading}>Drafts</h2>
      <p class={styles.empty}>Draft list coming soon.</p>
    </nav>
  );
}
