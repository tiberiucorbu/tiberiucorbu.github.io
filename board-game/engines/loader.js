// Browser-only: fetches the declarative game files so the lobby can list them.
import {PLUGIN_GAMES, validateDeclaration} from './registry.js'

/** Resolves to { presetId: declaration } for every game that loaded and validated. */
export async function loadPluginGames() {
  const out = {}
  await Promise.all(PLUGIN_GAMES.map(async ({presetId, file}) => {
    try {
      const res = await fetch(new URL(`../games/${file}`, import.meta.url))
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const cfg = await res.json()
      const problems = validateDeclaration(cfg)
      if (problems.length) throw new Error(problems.join('; '))
      out[presetId] = cfg
    } catch (e) {
      console.warn(`[board-game] skipped ${file}:`, e.message)
    }
  }))
  // keep the order declared in PLUGIN_GAMES
  return Object.fromEntries(PLUGIN_GAMES.filter(g => out[g.presetId]).map(g => [g.presetId, out[g.presetId]]))
}
