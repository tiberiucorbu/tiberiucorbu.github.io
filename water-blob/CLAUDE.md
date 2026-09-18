# Water Blob — LLM Context

## What this is

An endless 3D lane defender built directly on three.js (no Lit, no bundler).
The player is a water blob at the near end of a corridor; fire blobs roll toward
it, droplets drift in along the flanks. Spray the fire before it reaches you.

## Files

- `index.html` — importmap (`three`, `RoomEnvironment`), HUD/overlay markup, all CSS
- `water-blob.js` — `WaterBlobGame`: scene, spawns, collisions, HUD, game loop
- `blobs.js` — mesh factories (player / fire / droplet), GPU wobble, `Particles` pool
- `input.js` — keyboard + pointer + on-screen pads flattened to `axis` / `aim` / `firing`
- `audio.js` — `Sfx`, oscillator + filtered-noise sounds, no assets

## Styling

Uses the shared sheet (`/website-commons/adopt-styles.js`) and its tokens: Monoton
for the title, `--tc-accent` purple for lane framing and the body meter,
`--tc-accent-secondary` cyan for water, `--tc-bg` for the page *and* the scene
(fog + clear color, so the corridor fades into the site background). Buttons and
the touch pads inherit the commons button style. `TC` in `water-blob.js` mirrors
those hex values for the 3D side — keep the two in sync.

Adopted stylesheets cascade **after** the page's own `<style>`, so anything that
fights `body { display: grid }` from commons is scoped to `html.game` / `.game body`
to outrank it at equal specificity.

## Rules of the game

- Droplets are **both ammo and body**: pickup gives `PICKUP_WATER` ammo and `PICKUP_HEAL` hp.
- **Moving spills water** (`_spill`): a spray trails the blob, and `MOVE_SPILL`
  droplets per second of full-speed dashing are flung off as real meshes
  (`spills`, pooled) and lost. Nothing spills once the tank is empty.
- Spraying with an empty tank still fires but costs `DRY_SHOT_COST` hp (`_hurt`) and
  has a longer cooldown. That is the intended punishment for over-spraying.
- Any fire that crosses `PLAYER_Z + 0.6` costs `FIRE_DAMAGE` hp regardless of x —
  everything must be shot, moving is for collecting and lining up.
- No passive water regen. Waves step every `WAVE_SECONDS`; spawn rate, fire speed
  and fire size all scale with `level`.

## Gotchas

- **Fire x is clamped to ±LANE**, the same range the player can reach. Let it drift
  wider and edge fires become unkillable.
- **`dt` is clamped to a non-zero minimum** in `_frame`; `playerVX = delta / dt`
  turns into NaN on a 0 ms frame and the blob vanishes for good.
- **Pointer steering (`aim`) only lives while a pointer is down.** Releases are also
  listened for on `window` + `lostpointercapture`, and any movement/fire key clears
  it — otherwise a lost pointerup leaves the blob chasing the mouse while you play
  on the keyboard.
- **ShaderMaterial color management**: three already prepends
  `tonemapping_pars_fragment` and `colorspace_pars_fragment` to every non-raw
  shader. Including them again in `Particles` = duplicate function definitions =
  shader compile error. Only the call-site chunks belong in the fragment body.
- **Wobble uniforms** live on `material.userData.uniforms` and are advanced by
  `tickWobble(object, dt)`, which walks children. New wobbly meshes need no wiring.
- **Meshes are pooled** (`_acquire` / `_release` / `pools`), never disposed mid-run —
  spawning a material per shot would leak and churn the program cache.
- Point lights use legacy intensity units (`useLegacyLights` is still true in three
  0.158); values above ~25 with `decay: 2` blow out when the source gets close.
