// Engine "simultaneous_program": every player secretly programs the same number of move cards,
// then the cards are revealed and executed step by step, all players at once. Declaration:
//
//   board.width / board.height     grid size
//   spawnPoints[]                  { x, y, facing: N|E|S|W } one per player
//   components.decks[].cards[]     { id, icon, name, op: [ { turn: ±90|180 } | { move: n } ] }
//   play.program                   { deck, slots }       cards are reusable every round
//   play.collision                 { when: "same_cell", effect: "bounce_back", distance }
//   play.goal                      { reward, initial: "random_corner", respawn: "random_corner" }
//   rules.winCondition             target_score
import {basePlayers, cardMap, deckById, finishWith, targetScore, validateWinCondition} from './common.js'
import {pick} from './rng.js'

export const id = 'simultaneous_program'
const FACING = ['N', 'E', 'S', 'W']
const VEC = {N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0]}

export function validate(cfg) {
  const errs = []
  const play = cfg.play
  if (!play?.program) return ['Missing "play.program"']
  const deck = deckById(cfg, play.program.deck)
  if (!deck) return [`play.program.deck "${play.program.deck}" is not in components.decks`]
  if (!(play.program.slots >= 1)) errs.push('play.program.slots must be at least 1')
  if (!(cfg.board?.width > 1 && cfg.board?.height > 1)) errs.push('board.width and board.height are required')
  for (const c of deck.cards) {
    if (!Array.isArray(c.op)) errs.push(`card "${c.id}": "op" must be a list`)
    for (const op of c.op ?? []) {
      if (!('turn' in op) && !('move' in op)) errs.push(`card "${c.id}": op needs "turn" or "move"`)
      if ('turn' in op && ![-90, 90, 180, 270].includes(op.turn)) errs.push(`card "${c.id}": turn must be -90, 90, 180 or 270`)
    }
  }
  if ((cfg.spawnPoints?.length ?? 0) < (cfg.meta?.players?.max ?? 2)) errs.push('spawnPoints needs one entry per possible player')
  for (const sp of cfg.spawnPoints ?? []) if (!FACING.includes(sp.facing)) errs.push('spawnPoints[].facing must be N, E, S or W')
  const goal = cfg.play.goal
  if (goal?.initial !== 'random_corner' || goal?.respawn !== 'random_corner') errs.push('play.goal: only "random_corner" is supported for initial and respawn')
  if (cfg.play.collision && !(cfg.play.collision.when === 'same_cell' && cfg.play.collision.effect === 'bounce_back')) errs.push('play.collision: only same_cell / bounce_back is supported')
  if (targetScore(cfg) == null) errs.push('rules.winCondition must be target_score')
  validateWinCondition(cfg, errs)
  return errs
}

const corners = cfg => {
  const {width: w, height: h} = cfg.board
  return [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]].map(([x, y]) => ({x, y}))
}

function dropStar(cfg, s, rng, avoidOld) {
  const free = corners(cfg).filter(c =>
    !s.players.some(p => p.x === c.x && p.y === c.y) && !(avoidOld && s.star && s.star.x === c.x && s.star.y === c.y))
  s.star = free.length ? pick(free, rng) : (s.star ?? corners(cfg)[0])
}

export function create(cfg, players, rng) {
  const s = {
    players: basePlayers(players).map((p, i) => ({
      ...p, x: cfg.spawnPoints[i].x, y: cfg.spawnPoints[i].y, facing: FACING.indexOf(cfg.spawnPoints[i].facing),
    })),
    star: null,
    round: 1,
    stepIdx: 0,
    planIdx: 0,
    phase: 'handoff',        // handoff | plan | reveal | round_end | over
    programs: {},
    events: [],              // what happened in the last revealed step
    over: false,
    winners: [],
  }
  for (const p of s.players) s.programs[p.id] = Array(cfg.play.program.slots).fill(null)
  dropStar(cfg, s, rng, false)
  return s
}

function applyCard(cfg, p, card) {
  const start = {x: p.x, y: p.y}
  let last = null
  for (const op of card.op) {
    if ('turn' in op) p.facing = ((p.facing + op.turn / 90) % 4 + 4) % 4
    if ('move' in op) {
      for (let i = 0; i < op.move; i++) {
        const [dx, dy] = VEC[FACING[p.facing]]
        const nx = p.x + dx, ny = p.y + dy
        if (nx < 0 || ny < 0 || nx >= cfg.board.width || ny >= cfg.board.height) break   // stop at the edge
        p.x = nx; p.y = ny; last = [dx, dy]
      }
    }
  }
  return p.x !== start.x || p.y !== start.y ? last : null
}

function resolveStep(cfg, s, rng, say) {
  const cards = cardMap(deckById(cfg, cfg.play.program.deck))
  const moved = {}
  s.events = []
  for (const p of s.players) {
    const card = cards[s.programs[p.id][s.stepIdx]]
    moved[p.id] = applyCard(cfg, p, card)
  }

  const col = cfg.play.collision
  if (col?.when === 'same_cell') {
    const byCell = {}
    for (const p of s.players) (byCell[`${p.x},${p.y}`] ??= []).push(p)
    for (const [cell, group] of Object.entries(byCell)) {
      if (group.length < 2) continue
      const [x, y] = cell.split(',').map(Number)
      s.events.push({type: 'bonk', x, y, players: group.map(p => p.id)})
      say(`💥 BONK! ${group.map(p => p.name).join(' & ')} crashed and bounced back!`)
      for (const p of group) {
        const dir = moved[p.id]
        if (!dir) continue                      // whoever stood still does not bounce
        const d = col.distance ?? 1
        const bx = p.x - dir[0] * d, by = p.y - dir[1] * d
        if (bx >= 0 && by >= 0 && bx < cfg.board.width && by < cfg.board.height) { p.x = bx; p.y = by }
      }
    }
  }

  const goal = cfg.play.goal
  const hit = s.players.find(p => p.x === s.star.x && p.y === s.star.y)
  if (hit) {
    hit.score += goal.reward ?? 1
    s.events.push({type: 'star', x: s.star.x, y: s.star.y, player: hit.id})
    say(`⭐ ${hit.name} grabbed the Star! (${hit.score})`)
    dropStar(cfg, s, rng, true)
  }

  const target = targetScore(cfg)
  const champ = s.players.find(p => p.score >= target)
  if (champ) { finishWith(s, champ.id); say(`🏆 ${champ.name} wins!`) }
}

export function reduce(cfg, state, action, rng) {
  const s = structuredClone(state)
  const log = []
  const say = m => log.push(m)
  const noop = () => ({state, log})
  if (s.over) return noop()
  const me = s.players[s.planIdx]
  const slots = cfg.play.program.slots
  const deck = deckById(cfg, cfg.play.program.deck)

  switch (action.type) {
    case 'ready':                       // the right player now holds the device
      if (s.phase !== 'handoff') return noop()
      s.phase = 'plan'
      return {state: s, log}

    case 'pick': {                      // put a card in the first empty slot (or a given one)
      if (s.phase !== 'plan' || !deck.cards.some(c => c.id === action.card)) return noop()
      const prog = s.programs[me.id]
      const slot = action.slot ?? prog.indexOf(null)
      if (slot < 0 || slot >= slots) return noop()
      prog[slot] = action.card
      return {state: s, log}
    }

    case 'unpick': {
      if (s.phase !== 'plan') return noop()
      s.programs[me.id][action.slot] = null
      return {state: s, log}
    }

    case 'lock': {
      if (s.phase !== 'plan' || s.programs[me.id].includes(null)) return noop()
      if (s.planIdx + 1 < s.players.length) { s.planIdx++; s.phase = 'handoff' } else {
        s.phase = 'reveal'; s.stepIdx = 0; s.planIdx = 0
        say(`Round ${s.round}: programs locked - flip Step 1!`)
      }
      return {state: s, log}
    }

    case 'flip': {
      if (s.phase !== 'reveal') return noop()
      resolveStep(cfg, s, rng, say)
      s.stepIdx++
      if (!s.over) s.phase = s.stepIdx >= slots ? 'round_end' : 'reveal'
      return {state: s, log}
    }

    case 'nextRound': {
      if (s.phase !== 'round_end') return noop()
      s.round++; s.stepIdx = 0; s.planIdx = 0; s.events = []
      for (const p of s.players) s.programs[p.id] = Array(slots).fill(null)
      s.phase = 'handoff'
      return {state: s, log}
    }

    default:
      return noop()
  }
}
