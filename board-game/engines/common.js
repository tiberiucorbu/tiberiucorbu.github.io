// Helpers shared by every declarative engine. No DOM, no Lit: pure data in, pure data out.

export const playerLimits = cfg => ({
  min: cfg.meta?.players?.min ?? 2,
  max: cfg.meta?.players?.max ?? 4,
})

export const basePlayers = players =>
  players.map(p => ({id: p.id, name: p.name, color: p.color, icon: p.icon, score: 0}))

export const deckById = (cfg, id) => cfg.components?.decks?.find(d => d.id === id)

/** Expand a deck's card types into physical cards (`count` copies each, default 1). */
export const expandDeck = deck =>
  (deck?.cards ?? []).flatMap(c => Array.from({length: c.count ?? 1}, () => c.id))

export const cardMap = deck => Object.fromEntries((deck?.cards ?? []).map(c => [c.id, c]))

/** `rules.winCondition` of type target_score -> number, otherwise null. */
export const targetScore = cfg =>
  cfg.rules?.winCondition?.type === 'target_score' ? cfg.rules.winCondition.target : null

/** Ends the game: everyone sharing the highest score wins. */
export function finishByScore(s) {
  s.over = true
  s.phase = 'over'
  const best = Math.max(...s.players.map(p => p.score))
  s.winners = s.players.filter(p => p.score === best).map(p => p.id)
}

/** Ends the game for `winnerId` outright. */
export function finishWith(s, winnerId) {
  s.over = true
  s.phase = 'over'
  s.winners = [winnerId]
}

export function validateWinCondition(cfg, errs) {
  const w = cfg.rules?.winCondition
  if (w?.type === 'target_score' && !(w.target > 0)) errs.push('rules.winCondition.target must be a positive number')
}
