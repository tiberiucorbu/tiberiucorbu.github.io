# board-game

`tc-board-game` is one big Lit component (`board-game.js`) holding the **classic** games (Champions
Arena, Dungeon Run, Grasshopper Hill, Water Leaves, Safari, Nebula), each wired in with
per-game branches. Don't extend that pattern. New games are **declarative**.

## Declarative games (`meta.engine`)

A game is a JSON file in `games/`. `meta.engine` names the interpreter; the rules, cards, scoring
and win condition are all data. Anything without `meta.engine` is a classic game and never reaches
this code, which is how the two coexist without breaking each other.

| Piece | Where | Notes |
|---|---|---|
| Declarations | `games/*.json` | Fetched at startup by `engines/loader.js`; listed in `PLUGIN_GAMES` (`engines/registry.js`). Schema: `game-declaration.schema.json`. |
| Logic | `engines/<engine>.js` | Pure: `validate(cfg)`, `create(cfg, players, rng)`, `reduce(cfg, state, action, rng) -> {state, log}`. No DOM, no Lit, no `Math.random()` (the host passes `rng`). Never mutates its input. |
| Views | `engines/views/<engine>.js` | `view(ctx) -> TemplateResult`. `ctx` = `{cfg, state, ui, setUi, dispatch, restart, lobby, lastMessage}`. Styles live in `views/shared.js` (`PLUGIN_STYLES`) and are appended via `finalizeStyles`, so the classic stylesheet is untouched. |
| Host hooks | `board-game.js` | `plugin` getter, `startPluginGame`, `pluginDispatch`, `renderPluginGame`, `renderPluginLobbyBody`, and a few `this.plugin ? ... : <classic>` branches (lobby, header pill, `startGame`, `applyJsonConfig`). |

The lobby is declared too: `meta.lobby` (icon, tagline, badge, start label, rule summary) and
`meta.playerPresets` replace the hard-coded per-game ternaries.

### Engines

| `meta.engine` | Game | Declares |
|---|---|---|
| `push_your_luck` | Campfire Critters | card `kind`s -> role `loot`/`hazard`/`keep`, `bust.threshold`, `tools` (flashlight `shoo`), `bank.minFlips` |
| `simultaneous_program` | Bumpy Bots | card `op` lists (`turn`/`move`), `program.slots`, `collision`, `goal`, `spawnPoints` |
| `tile_overlay` | Stack-a-Dragon | card `cells`, `card {w,h}`, `hand`, `placement.overlap`, `scoring[]` (`match_adjacent`, `cover_icon`) |

All three read the win condition from `rules.winCondition` (`target_score`); when the deck runs out,
the highest score wins.

### Adding a game
Drop a JSON file in `games/`, add it to `PLUGIN_GAMES`. If it fits an existing engine that's all;
`validate()` tells you what's missing and the lobby, JSON editor ("Config" tab) and game view pick
it up. Tune a rule by editing numbers in the JSON (e.g. `play.bust.threshold`, `rules.winCondition.target`).

### Adding a mechanic
Write `engines/<name>.js` with `id` + `validate`/`create`/`reduce`, a view in `engines/views/`,
and register both (`ENGINES` in `registry.js`, `VIEWS` in `views/index.js`). Add the engine id to
`meta.engine` in the schema and tests to `engines/engines.test.mjs`.

## Checks
```
npm run test:board-game     # rules + validation + 60 random full games per declaration
npm run check               # module graph
```
Test the UI with a headless browser: pick the preset, click through; the shadow root is
`document.querySelector('tc-board-game').shadowRoot`, game state is on `.pluginState`.

## Known quirks
- `?v=NN` on the script tag in `index.html` is a manual cache-buster; bump it when shipping.
- Pages in this repo log a duplicate `customElements.define` error (es-module-shims re-evaluating the
  module graph). Harmless and not specific to this tool.
