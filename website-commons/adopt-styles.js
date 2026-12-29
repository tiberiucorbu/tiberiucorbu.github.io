/**
 * Unified adopted stylesheet for all tool pages.
 * Import this module to apply the base styles via document.adoptedStyleSheets.
 */

import './theme.js';
import './lang.js';

const rebootSheet = new CSSStyleSheet();
const baseSheet = new CSSStyleSheet();

// Load bootstrap reboot from existing file
fetch('/website-commons/style/bootstrap-reboot.css')
  .then(r => r.text())
  .then(css => rebootSheet.replaceSync(css));

baseSheet.replaceSync(/* css */`
  /* ── Fonts ── */
  @font-face {
    font-family: 'Monoton-Regular';
    font-style: normal;
    font-weight: 400;
    src: local('Monoton-Regular'),
         url('/website-commons/fonts/Monoton-Regular.woff2') format('woff2');
  }

  @font-face {
    font-family: 'Orbitron-Regular';
    font-style: normal;
    font-weight: 400;
    src: local('Orbitron-Regular'),
         url('/website-commons/fonts/Orbitron-Regular.woff2') format('woff2');
  }

  /* ── Base ── */
  :root {
    --tc-radius: 8px;
    --tc-font-display: 'Monoton-Regular', monospace;
    --tc-font-body: 'Inter', system-ui, -apple-system, sans-serif;
    --tc-font-mono: 'Cascadia Code', SFMono-Regular, Menlo, Monaco, Consolas, monospace;

    /* Industry standard sizes */
    --tc-fsize-xs: 0.75rem;
    --tc-fsize-sm: 0.875rem;
    --tc-fsize-md: 0.9375rem;
    --tc-fsize-lg: 1rem;
    --tc-fsize-xl: 1.25rem;

    --tc-space-xs: 0.25rem;
    --tc-space-sm: 0.5rem;
    --tc-space-md: 0.75rem;
    --tc-space-lg: 1.25rem;
    --tc-space-xl: 2rem;

    --tc-input-height: 2.25rem; /* ~36px */
    --tc-button-height: 2.25rem; /* ~36px */

    /* Neon & Blitz effects (discrete & sharp) */
    --tc-bliz-filter: url(#displacementFilter);
  }

  *, *::before, *::after {
    box-sizing: border-box;
  }

  html, body {
    margin: 0;
    padding: 0;
    min-height: 100vh;
    max-width: 100vw;
    overflow-x: hidden;
    background-color: var(--tc-bg);
    color: var(--tc-text);
    font-family: var(--tc-font-body);
    font-size: var(--tc-fsize-md);
    line-height: 1.5;
  }

  body {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto 1fr auto;
    gap: var(--tc-space-md);
    padding: var(--tc-space-md);
  }

  /* ── Fullscreen & Game Pages Layout Reset ── */
  html.game, html.game body,
  html.fullscreen, html.fullscreen body,
  body.game, body.fullscreen,
  body:has(> [fullscreen]),
  body:has(> tc-dino3d),
  body:has(> tc-buchstaben-spiel),
  body:has(> tc-uni-clicker),
  body:has(> tc-preschool-games),
  body:has(> tc-preschool-balloons),
  body:has(> tc-preschool-shapes),
  body:has(> tc-preschool-animals),
  body:has(> tc-preschool-words),
  body:has(> tc-preschool-music),
  body:has(> tc-preschool-paint),
  body:has(> tc-vorschule),
  body:has(> tc-vorschule-dccs),
  body:has(> tc-vorschule-stroop),
  body:has(> tc-vorschule-sentence),
  body:has(> tc-vorschule-story),
  body:has(> tc-vorschule-timer) {
    margin: 0 !important;
    padding: 0 !important;
    width: 100% !important;
    height: 100% !important;
    height: 100dvh !important;
    max-height: 100dvh !important;
    min-height: 0 !important;
    overflow: hidden !important;
    overscroll-behavior: none !important;
  }

  html.game body, html.fullscreen body,
  body.game, body.fullscreen,
  body:has(> [fullscreen]),
  body:has(> tc-dino3d),
  body:has(> tc-buchstaben-spiel),
  body:has(> tc-uni-clicker),
  body:has(> tc-preschool-games),
  body:has(> tc-preschool-balloons),
  body:has(> tc-preschool-shapes),
  body:has(> tc-preschool-animals),
  body:has(> tc-preschool-words),
  body:has(> tc-preschool-music),
  body:has(> tc-preschool-paint),
  body:has(> tc-vorschule),
  body:has(> tc-vorschule-dccs),
  body:has(> tc-vorschule-stroop),
  body:has(> tc-vorschule-sentence),
  body:has(> tc-vorschule-story),
  body:has(> tc-vorschule-timer) {
    display: block !important;
    gap: 0 !important;
  }

  /* ── Typography ── */
  h1 {
    font-family: var(--tc-font-display);
    font-size: clamp(1.5rem, 5vw, 3rem);
    color: var(--tc-text-strong);
    text-align: center;
    margin: var(--tc-space-md) auto;
    text-shadow: var(--tc-neon-glow-md);
  }

  h2 {
    font-family: var(--tc-font-body);
    font-size: clamp(1.2rem, 4vw, 2rem);
    color: var(--tc-text);
    margin: var(--tc-space-md) 0;
  }

  h3, h4, h5, h6 {
    font-family: var(--tc-font-body);
    color: var(--tc-text);
  }

  p {
    color: var(--tc-text-muted);
    max-width: 70ch;
  }

  a {
    color: var(--tc-link);
    text-decoration: none;
    transition: color 0.2s, text-shadow 0.2s;
  }

  a:hover {
    color: var(--tc-accent);
    text-decoration: underline;
    text-shadow: var(--tc-neon-glow-sm);
  }

  /* ── Buttons ── */
  button, .btn {
    font-family: var(--tc-font-body);
    font-size: var(--tc-fsize-sm);
    padding: 0 var(--tc-space-md);
    height: var(--tc-button-height);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--tc-border);
    border-radius: var(--tc-radius);
    background: var(--tc-bg-surface);
    color: var(--tc-text);
    cursor: pointer;
    transition: all 0.2s ease-in-out;
    white-space: nowrap;
  }

  button:hover, .btn:hover {
    background: var(--tc-bg-elevated);
    border-color: var(--tc-accent);
    box-shadow: var(--tc-neon-glow-sm);
    transform: translateY(-1px);
  }

  button:active, .btn:active {
    background: var(--tc-accent);
    color: #fff;
    transform: translateY(0);
  }

  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    transform: none;
    box-shadow: none;
  }

  /* ── Inputs ── */
  input, textarea, select {
    font-family: var(--tc-font-body);
    font-size: var(--tc-fsize-sm);
    padding: 0 var(--tc-space-sm);
    height: var(--tc-input-height);
    border: 1px solid var(--tc-border);
    border-radius: var(--tc-radius);
    background: var(--tc-bg-surface);
    color: var(--tc-text);
    transition: border-color 0.2s, box-shadow 0.2s;
  }

  textarea {
    height: auto;
    padding: var(--tc-space-sm);
    min-height: 100px;
  }

  input:focus, textarea:focus, select:focus {
    outline: none;
    border-color: var(--tc-accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--tc-accent) 25%, transparent), var(--tc-neon-glow-sm);
  }

  /* ── Dialog ── */
  dialog {
    border: 1px solid var(--tc-border);
    border-radius: var(--tc-radius);
    background: var(--tc-bg-surface);
    color: var(--tc-text);
    padding: var(--tc-space-xl);
    max-width: min(90vw, 600px);
    box-shadow: var(--tc-neon-glow-md);
  }

  dialog::backdrop {
    background: var(--tc-overlay);
    backdrop-filter: blur(4px);
  }

  /* ── Layout helpers ── */
  header {
    text-align: center;
    padding: var(--tc-space-md) 0;
  }

  main {
    width: 100%;
    max-width: 1200px;
    margin: 0 auto;
    padding-bottom: var(--tc-space-xl);
  }

  footer {
    text-align: center;
    color: var(--tc-text-muted);
    font-size: var(--tc-fsize-xs);
    padding: var(--tc-space-md) 0;
    border-top: 1px solid var(--tc-border);
  }

  section {
    padding: var(--tc-space-md);
    overflow: hidden;
  }

  /* ── Utilities ── */
  .hidden { display: none; }
  .center { text-align: center; }

  .fade-in {
    opacity: 1 !important;
    transition: opacity 0.3s;
  }

  .fade-out {
    opacity: 0 !important;
    transition: opacity 0.3s;
  }

  /* ── Scrollbar ── */
  ::-webkit-scrollbar {
    width: 8px;
    height: 8px;
  }

  ::-webkit-scrollbar-track {
    background: var(--tc-bg);
  }

  ::-webkit-scrollbar-thumb {
    background: var(--tc-border);
    border-radius: 4px;
  }

  ::-webkit-scrollbar-thumb:hover {
    background: var(--tc-accent);
  }

  /* ── Back link ── */
  .back-link {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: var(--tc-space-sm);
    font-size: var(--tc-fsize-sm);
    color: var(--tc-text-muted);
  }

  .back-link:hover {
    color: var(--tc-link);
  }

  /* ── Responsive ── */
  @media (max-width: 600px) {
    body:not(.game):not(.fullscreen) {
      padding: var(--tc-space-sm);
    }
    
    :root {
      --tc-input-height: 3rem; /* Larger touch targets for mobile */
      --tc-button-height: 3rem;
    }
  }
`);

document.adoptedStyleSheets = [rebootSheet, baseSheet];
