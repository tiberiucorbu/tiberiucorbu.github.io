# Unicorn Clicker (tc-uni-clicker)

## Overview

Idle incremental clicker game built as a standard Lit 2.8 Web Component (`tc-uni-clicker`). Completely serverless, zero build step, zero external CDNs, fully offline-capable with local persistence.

## Architecture

- **Web Component**: `<tc-uni-clicker>` defined in `uni-clicker.js`, utilizing shared neon `<tc-button>` components (`website-commons/js/button.js`) for upgrades and controls.
- **Media Assets**:
  - Masked central click target using `/website-commons/media/unicorn.svg`.
  - Orbiting swarm rendered on a high-performance 2D `<canvas class="swarm-canvas">` using pre-rendered offscreen sprite canvases (normal, super, ultra, and dino-ready).
- **Sound**: Pure Web Audio API procedural synthesis (harmonic chimes on click, triad fanfare on upgrades).
- **Persistence**: Game state auto-saved every 5 seconds and on upgrade to `localStorage` key `tc_uniclicker_save`.
- **Game Loop & RAF**: Procedural game state updates run via `requestAnimationFrame` for stutter-free vsync rendering, with autosave to `localStorage` every 5 seconds.
- **Number Formatting**: Large values formatted with compact notation (`1.23k`, `4.56M`, `7.89B`, etc.).
- **Canvas Swarm Engine & Extensibility**:
  - Replaced DOM orbit nodes with a single 2D `<canvas>` swarm that can render hundreds or thousands of orbiting creatures at 60fps with ~4ms draw time.
  - Offscreen sprite dictionary (`this.sprites.normal`, `.super`, `.ultra`, `.dino`) pre-renders filter effects once, avoiding per-frame CSS/SVG filter recalculations.
  - Adding new sprites (like dinos, aliens, etc.) simply requires adding a sprite entry and pushing to `this.swarmParticles`.
- **Responsive Layout**:
  - Desktop (>= 900px): 3-column split view (Stats, Stage, Shop).
  - Mobile Portrait (< 900px): Single-screen HUD layout with zero tab switching or scrolling required:
    - Top Status HUD: Consolidated 2-row frosted-glass card below the header showing Horns Total, Rate/Sec, Per Tap, active squad badges (`🐱`, `🔥`, `⚡`, `✨`, and active `🌿` booster timer), plus a reset button (`🔄`).
    - Clicker Stage: Centered in the upper-middle area with scaled canvas orbits and particles.
    - Bottom Shop Panel: Full-width, thumb-friendly dock displaying item titles, shorthand costs, and complete item descriptions of what each upgrade does.
- **Easter Egg**: Obi-Wan console welcome greeting preserved in DevTools.
