// The plugin layer for declarative games. A game opts in with `meta.engine`; anything without
// that field is a classic game and never touches this code.
//
// Adding a game = drop a JSON file in ../games/ and list it in PLUGIN_GAMES.
// Adding a mechanic = write an engine module with the same shape (id, validate, create, reduce,
// plus a view in views/) and register it in ENGINES.
import * as pushYourLuck from './push-your-luck.js'
import * as simultaneousProgram from './simultaneous-program.js'
import * as tileOverlay from './tile-overlay.js'

export const ENGINES = {
  [pushYourLuck.id]: pushYourLuck,
  [simultaneousProgram.id]: simultaneousProgram,
  [tileOverlay.id]: tileOverlay,
}

/** Preset id (what the lobby uses) -> declaration file. */
export const PLUGIN_GAMES = [
  {presetId: 'critters', file: 'critters.json'},
  {presetId: 'bots', file: 'bumpy-bots.json'},
  {presetId: 'dragon', file: 'stack-a-dragon.json'},
]

export const getEngine = engineId => (engineId ? ENGINES[engineId] : undefined)

/** Returns a list of problems with a declaration, or [] when it is playable. */
export function validateDeclaration(cfg) {
  const engine = getEngine(cfg?.meta?.engine)
  if (!engine) return [`Unknown meta.engine "${cfg?.meta?.engine}". Known: ${Object.keys(ENGINES).join(', ')}`]
  return engine.validate(cfg)
}
