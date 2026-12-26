// Engine "tile_overlay": players grow a shared map by overlapping cards onto it, covering old
// icons with new ones. Scoring is a list of declarative rules. Declaration:
//
//   components.decks[].cards[]   { id, cells: [icon ids, row-major] }
//   play.deck                    deck id
//   play.card                    { w, h }              card footprint in cells
//   play.hand                    { initial, size }     size is the hand kept between turns
//   play.placement.overlap       { min, max }          occupied cells the new card must cover
//   play.scoring[]               { rule: "match_adjacent", reward, maxPerPlacement? }
//                                { rule: "cover_icon", icon, reward }
//   rules.winCondition           target_score (otherwise: highest score when the deck is empty)
import {basePlayers, deckById, expandDeck, finishByScore, targetScore, validateWinCondition} from './common.js'
import {shuffle} from './rng.js'

export const id = 'tile_overlay'
const RULES = ['match_adjacent', 'cover_icon']
const key = (x, y) => `${x},${y}`

export function validate(cfg) {
  const errs = []
  const play = cfg.play
  if (!play) return ['Missing "play" section']
  const deck = deckById(cfg, play.deck)
  if (!deck) return [`play.deck "${play.deck}" is not in components.decks`]
  const {w, h} = play.card ?? {}
  if (!(w >= 1 && h >= 1)) errs.push('play.card needs w and h')
  const icons = new Set(Object.keys(cfg.components?.tokens ?? {}))
  for (const c of deck.cards) {
    if (c.cells?.length !== w * h) errs.push(`card "${c.id}": needs ${w * h} cells`)
    for (const i of c.cells ?? []) if (!icons.has(i)) errs.push(`card "${c.id}": icon "${i}" is not in components.tokens`)
  }
  const o = play.placement?.overlap
  if (!(o?.min >= 1 && o?.max >= o?.min && o?.max < w * h)) errs.push('play.placement.overlap needs 1 <= min <= max < card size')
  for (const r of play.scoring ?? []) if (!RULES.includes(r.rule)) errs.push(`play.scoring: unknown rule "${r.rule}"`)
  const need = 1 + (cfg.meta?.players?.max ?? 4) * ((play.hand?.initial ?? 2) + 1)
  if (expandDeck(deck).length < need) errs.push(`deck is too small for ${cfg.meta?.players?.max ?? 4} players (needs at least ${need} cards)`)
  validateWinCondition(cfg, errs)
  return errs
}

const cardOf = (cfg, cid) => deckById(cfg, cfg.play.deck).cards.find(c => c.id === cid)

function stamp(s, cfg, card, x, y, owner) {
  const {w, h} = cfg.play.card
  const uid = s.placed.length + 1
  s.placed.push({uid, card: card.id, x, y, owner})
  card.cells.forEach((icon, i) => { s.cells[key(x + (i % w), y + Math.floor(i / w))] = {icon, uid} })
}

export function create(cfg, players, rng) {
  const deck = shuffle(expandDeck(deckById(cfg, cfg.play.deck)), rng)
  const s = {
    players: basePlayers(players).map(p => ({...p, hand: []})),
    deck, cells: {}, placed: [],
    active: 0, turn: 1, phase: 'draw',      // draw | place | over
    lastScore: null, over: false, winners: [],
  }
  stamp(s, cfg, cardOf(cfg, s.deck.pop()), 0, 0, null)
  for (const p of s.players) for (let i = 0; i < (cfg.play.hand?.initial ?? 2); i++) p.hand.push(s.deck.pop())
  return s
}

export function bounds(s) {
  const xs = Object.keys(s.cells).map(k => +k.split(',')[0]), ys = Object.keys(s.cells).map(k => +k.split(',')[1])
  return {minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys)}
}

/** Every top-left anchor where `cardId` may legally go, with how many cells it would cover. */
export function legalPlacements(cfg, s, cardId) {
  const {w, h} = cfg.play.card
  const {min, max} = cfg.play.placement.overlap
  const b = bounds(s)
  const out = []
  for (let x = b.minX - (w - 1); x <= b.maxX; x++) {
    for (let y = b.minY - (h - 1); y <= b.maxY; y++) {
      let covered = 0
      for (let dx = 0; dx < w; dx++) for (let dy = 0; dy < h; dy++) if (s.cells[key(x + dx, y + dy)]) covered++
      if (covered >= min && covered <= max) out.push({x, y, covered})
    }
  }
  return out
}

/** What placing `cardId` at (x, y) would earn, without changing anything. */
export function previewScore(cfg, s, cardId, x, y) {
  const {w, h} = cfg.play.card
  const card = cardOf(cfg, cardId)
  const mine = new Set()
  for (let dx = 0; dx < w; dx++) for (let dy = 0; dy < h; dy++) mine.add(key(x + dx, y + dy))
  let total = 0
  const parts = []
  for (const rule of cfg.play.scoring ?? []) {
    let n = 0
    if (rule.rule === 'cover_icon') {
      for (const k of mine) if (s.cells[k]?.icon === rule.icon) n++
    } else if (rule.rule === 'match_adjacent') {
      card.cells.forEach((icon, i) => {
        const cx = x + (i % w), cy = y + Math.floor(i / w)
        for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nk = key(cx + ax, cy + ay)
          if (!mine.has(nk) && s.cells[nk]?.icon === icon) n++
        }
      })
      if (rule.maxPerPlacement != null) n = Math.min(n, rule.maxPerPlacement)
    }
    if (n) { parts.push({rule: rule.rule, icon: rule.icon, count: n, coins: n * rule.reward}); total += n * rule.reward }
  }
  return {total, parts}
}

export function reduce(cfg, state, action, rng) {
  const s = structuredClone(state)
  const log = []
  const say = m => log.push(m)
  const noop = () => ({state, log})
  if (s.over) return noop()
  const me = s.players[s.active]

  switch (action.type) {
    case 'draw': {
      if (s.phase !== 'draw') return noop()
      if (s.deck.length === 0) { finishByScore(s); say('The deck is empty - game over!'); return {state: s, log} }
      me.hand.push(s.deck.pop())
      s.phase = 'place'
      s.lastScore = null
      return {state: s, log}
    }

    case 'place': {
      if (s.phase !== 'place' || !me.hand.includes(action.card)) return noop()
      if (!legalPlacements(cfg, s, action.card).some(p => p.x === action.x && p.y === action.y)) return noop()
      const earned = previewScore(cfg, s, action.card, action.x, action.y)
      stamp(s, cfg, cardOf(cfg, action.card), action.x, action.y, me.id)
      me.hand.splice(me.hand.indexOf(action.card), 1)
      me.score += earned.total
      s.lastScore = {player: me.id, ...earned}
      say(earned.total ? `${me.icon ?? ''} ${me.name} placed a card and grabbed ${earned.total}!` : `${me.icon ?? ''} ${me.name} placed a card.`)

      const target = targetScore(cfg)
      if (target != null && me.score >= target) { finishByScore(s); say(`${me.name} reached ${target}!`); return {state: s, log} }
      s.active = (s.active + 1) % s.players.length
      s.turn++
      s.phase = 'draw'
      if (s.deck.length === 0) { finishByScore(s); say('The deck is empty - game over!') }
      return {state: s, log}
    }

    default:
      return noop()
  }
}
