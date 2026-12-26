// Engine "push_your_luck": flip cards one at a time into a shared row, bank whenever you dare,
// lose the row if a hazard repeats. Everything game-specific lives in the declaration:
//
//   components.decks[].cards[]  { id, icon, kind, value?, group?, count? }
//   play.kinds                  kind -> { role: "loot" | "hazard" | "keep" }
//   play.bust                   { threshold, loseTurnLoot }   (threshold copies of one hazard group)
//   play.tools                  cardId -> { when: "bust", effect: "shoo" }
//   play.bank                   { minFlips }
//   rules.winCondition          target_score (otherwise: highest score when the deck runs out)
import {basePlayers, cardMap, deckById, expandDeck, finishByScore, targetScore, validateWinCondition} from './common.js'
import {shuffle} from './rng.js'

export const id = 'push_your_luck'
const ROLES = ['loot', 'hazard', 'keep']
const roleOf = (cfg, card) => cfg.play.kinds?.[card?.kind]?.role

export function validate(cfg) {
  const errs = []
  const play = cfg.play
  if (!play) return ['Missing "play" section']
  const deck = deckById(cfg, play.deck)
  if (!deck) return [`play.deck "${play.deck}" is not in components.decks`]
  const cards = cardMap(deck)
  for (const c of deck.cards) {
    const role = roleOf(cfg, c)
    if (!role) errs.push(`card "${c.id}": kind "${c.kind}" is not declared in play.kinds`)
    else if (!ROLES.includes(role)) errs.push(`play.kinds.${c.kind}.role must be one of ${ROLES.join(', ')}`)
    if (role === 'loot' && typeof c.value !== 'number') errs.push(`card "${c.id}": loot cards need a numeric "value"`)
    if (role === 'hazard' && !c.group) errs.push(`card "${c.id}": hazard cards need a "group"`)
  }
  if (!(play.bust?.threshold >= 2)) errs.push('play.bust.threshold must be 2 or more')
  for (const [cardId, tool] of Object.entries(play.tools ?? {})) {
    if (!cards[cardId]) errs.push(`play.tools: unknown card "${cardId}"`)
    if (tool.when !== 'bust' || tool.effect !== 'shoo') errs.push(`play.tools.${cardId}: only when "bust" / effect "shoo" is supported`)
  }
  validateWinCondition(cfg, errs)
  return errs
}

export function create(cfg, players, rng) {
  const deck = deckById(cfg, cfg.play.deck)
  return {
    players: basePlayers(players).map(p => ({...p, tools: [], haul: []})),
    deck: shuffle(expandDeck(deck), rng),
    discard: [],
    row: [],
    active: 0,
    turn: 1,
    flips: 0,
    phase: 'flip',          // flip | bust_choice | over
    pending: null,          // { card, group, tool } while a bust can still be shooed away
    lastFlip: null,
    over: false,
    winners: [],
  }
}

function nextTurn(s) {
  s.active = (s.active + 1) % s.players.length
  s.row = []
  s.flips = 0
  s.pending = null
  s.phase = 'flip'
  s.turn++
}

function bankRow(cfg, s, cards, say) {
  const me = s.players[s.active]
  let pot = 0
  for (const cid of s.row) {
    const card = cards[cid]
    if (roleOf(cfg, card) === 'loot') { pot += card.value; me.haul.push(cid) } else s.discard.push(cid)
  }
  me.score += pot
  s.row = []
  say(`${me.icon ?? ''} ${me.name} kept ${pot} point${pot === 1 ? '' : 's'}.`)
}

function loseRow(s, cards, say) {
  const me = s.players[s.active]
  s.discard.push(...s.row)
  s.row = []
  say(`${me.icon ?? ''} ${me.name} woke the critters and lost the snacks!`)
}

/** Called after a turn action resolved without ending the turn itself. */
function settle(cfg, s, cards, say) {
  if (s.over || s.phase !== 'flip') return
  if (s.deck.length === 0) {
    bankRow(cfg, s, cards, say)
    finishByScore(s)
    say('The forest deck is empty - game over!')
  }
}

function endTurnAfterBank(cfg, s, cards, say) {
  const target = targetScore(cfg)
  const me = s.players[s.active]
  if (target != null && me.score >= target) { finishByScore(s); say(`${me.name} reached ${target}!`); return }
  if (s.deck.length === 0) { finishByScore(s); say('The forest deck is empty - game over!'); return }
  nextTurn(s)
}

export function reduce(cfg, state, action, rng) {
  const s = structuredClone(state)
  const log = []
  const say = m => log.push(m)
  const cards = cardMap(deckById(cfg, cfg.play.deck))
  const me = s.players[s.active]
  const noop = () => ({state, log})
  if (s.over) return noop()

  switch (action.type) {
    case 'flip': {
      if (s.phase !== 'flip' || s.deck.length === 0) return noop()
      const cid = s.deck.pop()
      const card = cards[cid]
      const role = roleOf(cfg, card)
      s.flips++
      s.lastFlip = {card: cid, outcome: role}
      if (role === 'keep') {
        me.tools.push(cid)
        say(`${me.name} found a ${card.icon} - keep it for later!`)
      } else {
        s.row.push(cid)
        if (role === 'hazard') {
          const same = s.row.filter(r => cards[r].group === card.group).length
          if (same >= cfg.play.bust.threshold) {
            s.lastFlip.outcome = 'bust'
            const tool = me.tools.find(t => cfg.play.tools?.[t]?.when === 'bust')
            if (tool) {
              s.phase = 'bust_choice'
              s.pending = {card: cid, group: card.group, tool}
              say(`Two ${card.icon} woke up! Use ${cards[tool].icon}?`)
              return {state: s, log}
            }
            loseRow(s, cards, say)
            if (s.deck.length === 0) { finishByScore(s); say('The forest deck is empty - game over!') } else nextTurn(s)
            return {state: s, log}
          }
          say(`${me.name} flipped a sleepy ${card.icon}.`)
        } else say(`${me.name} found ${card.icon}.`)
      }
      settle(cfg, s, cards, say)
      return {state: s, log}
    }

    case 'bank': {
      if (s.phase !== 'flip' || s.flips < (cfg.play.bank?.minFlips ?? 1)) return noop()
      bankRow(cfg, s, cards, say)
      endTurnAfterBank(cfg, s, cards, say)
      return {state: s, log}
    }

    case 'useTool': {
      if (s.phase !== 'bust_choice' || !s.pending) return noop()
      const {card: cid, tool} = s.pending
      s.row.splice(s.row.lastIndexOf(cid), 1)
      s.discard.push(cid)
      me.tools.splice(me.tools.indexOf(tool), 1)
      s.discard.push(tool)
      s.pending = null
      s.phase = 'flip'
      say(`${cards[tool].icon} Shoo! ${me.name} sent the ${cards[cid].icon} back to sleep.`)
      settle(cfg, s, cards, say)
      return {state: s, log}
    }

    case 'acceptBust': {
      if (s.phase !== 'bust_choice') return noop()
      s.pending = null
      s.phase = 'flip'
      loseRow(s, cards, say)
      if (s.deck.length === 0) { finishByScore(s); say('The forest deck is empty - game over!') } else nextTurn(s)
      return {state: s, log}
    }

    default:
      return noop()
  }
}
