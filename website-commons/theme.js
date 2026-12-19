/**
 * Single source of truth for the site theme (dark / light).
 *
 * - Preference lives in localStorage under `tc-theme` ('dark' | 'light').
 *   No stored value means "follow the OS".
 * - The resolved theme is written to <html data-theme="..."> and `color-scheme`.
 * - Tokens (--tc-*) are injected here as one <style>, so tool pages (adopt-styles.js)
 *   and the landing page (styles.css) share identical colours.
 * - Changes sync across open tabs through the `storage` event.
 *
 * Import this module as early as possible; it has no dependencies.
 */

const KEY = 'tc-theme';
const media = window.matchMedia?.('(prefers-color-scheme: light)');

const stored = () => {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
};

export const getTheme = () => stored() ?? (media?.matches ? 'light' : 'dark');

const apply = () => {
  const theme = getTheme();
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  let meta = document.querySelector('meta[name=theme-color]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = theme === 'light' ? '#f4f4f7' : '#151515';
  window.dispatchEvent(new CustomEvent('tc-theme-change', {detail: theme}));
  return theme;
};

export const setTheme = (theme) => {
  try {
    localStorage.setItem(KEY, theme);
  } catch { /* private mode: still apply for this page */ }
  return apply();
};

export const toggleTheme = () => setTheme(getTheme() === 'dark' ? 'light' : 'dark');

const TOKENS = /* css */`
  :root {
    --tc-bg: #151515;
    --tc-bg-surface: #1e1e1e;
    --tc-bg-elevated: #2a2a2a;
    --tc-text: #e0e0e0;
    --tc-text-strong: #ffffff;
    --tc-text-muted: #999;
    --tc-accent: #cc52ff;
    --tc-accent-secondary: #00ffef;
    --tc-link: #00ffef;
    --tc-danger: #ff4d6a;
    --tc-success: #4caf50;
    --tc-warning: #ffc107;
    --tc-border: #333;
    --tc-overlay: rgba(0, 0, 0, 0.85);
    --tc-neon-color: var(--tc-accent);
    --tc-neon-glow-sm: 0 0 2px rgba(255, 255, 255, 0.8), 0 0 8px var(--tc-neon-color);
    --tc-neon-glow-md: 0 0 3px rgba(255, 255, 255, 0.9), 0 0 12px var(--tc-neon-color);
    /* legacy alias used by many components: var(--tc-color, #eee) */
    --tc-color: var(--tc-text);
  }

  :root[data-theme="light"] {
    --tc-bg: #f4f4f7;
    --tc-bg-surface: #ffffff;
    --tc-bg-elevated: #ebebf0;
    --tc-text: #1f2328;
    --tc-text-strong: #0d1117;
    --tc-text-muted: #5b6270;
    --tc-accent: #9b1fd1;
    --tc-accent-secondary: #006d63;
    --tc-link: #0a6b8f;
    --tc-danger: #c62a47;
    --tc-success: #2e7d32;
    --tc-warning: #b26a00;
    --tc-border: #d0d3da;
    --tc-overlay: rgba(244, 244, 247, 0.85);
    /* neon glows read as smudges on light backgrounds: replace with soft shadows */
    --tc-neon-glow-sm: 0 1px 3px rgba(0, 0, 0, 0.18);
    --tc-neon-glow-md: 0 2px 8px rgba(0, 0, 0, 0.2);
  }
`;

if (!document.getElementById('tc-theme-tokens')) {
  const style = document.createElement('style');
  style.id = 'tc-theme-tokens';
  style.textContent = TOKENS;
  document.head.prepend(style);
}

apply();
media?.addEventListener?.('change', () => { if (!stored()) apply(); });
window.addEventListener('storage', (e) => { if (e.key === KEY) apply(); });
