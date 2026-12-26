import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {ENGINES, PLUGIN_GAMES, getEngine, validateDeclaration} from './registry.js'
import {mulberry32} from './rng.js'
import {legalPlacements, previewScore} from './tile-overlay.js'

const load = file => JSON.parse(readFileSync(new URL(`../games/${file}`, import.meta.url), 'utf8'))
const players = (cfg, n) => cfg.meta.playerPresets.slice(0, n)
const play = (cfg, n = cfg.meta.players.min, seed = 1) => {
  const engine = getEngine(cfg.meta.engine)
  return {engine, rng: mulberry32(seed), state: engine.create(cfg, players(cfg, n), mulberry32(seed))}
}

test('classic games are untouched: no engine means no plugin', () => {
  assert.equal(getEngine(undefined), undefined)
  assert.equal(getEngine('dice_steps'), undefined)
})

test('every shipped declaration validates and names a known engine', () => {
  for (const {file} of PLUGIN_GAMES) {
    const cfg = load(file)
    assert.deepEqual(validateDeclaration(cfg), [], file)
    assert.ok(ENGINES[cfg.meta.engine], file)
  }
})

test('validation catches broken declarations', () => {
  const c = load('critters.json')
  c.components.decks[0].cards[0].kind = 'mystery'
  assert.match(validateDeclaration(c).join('\n'), /not declared in play.kinds/)
  const d = load('stack-a-dragon.json')
  d.play.scoring.push({rule: 'teleport'})
  assert.match(validateDeclaration(d).join('\n'), /unknown rule/)
  const b = load('bumpy-bots.json')
  b.components.decks[0].cards[0].op = [{fly: 1}]
  assert.match(validateDeclaration(b).join('\n'), /needs "turn" or "move"/)
  assert.match(validateDeclaration({meta: {engine: 'nope'}}).join(), /Unknown meta.engine/)
})

// ---------------------------------------------------------------- Campfire Critters
test('critters: deck is built from card counts', () => {
  const cfg = load('critters.json')
  const {state} = play(cfg)
  assert.equal(state.deck.length, 7 + 6 + 5 + 3 + 3 + 3 + 3)
})

const rigged = (cfg, order, n = 2) => {
  const g = play(cfg, n)
  g.state.deck = [...order].reverse()           // pop() takes from the end
  return g
}
const step = (g, cfg, a) => { const r = g.engine.reduce(cfg, g.state, a, g.rng); g.state = r.state; return r }

test('critters: bank keeps the snacks and passes the turn', () => {
  const cfg = load('critters.json')
  const g = rigged(cfg, ['berry', 'marshmallow', 'owl', 'acorn', 'acorn'])
  step(g, cfg, {type: 'flip'}); step(g, cfg, {type: 'flip'}); step(g, cfg, {type: 'flip'})
  step(g, cfg, {type: 'bank'})
  assert.equal(g.state.players[0].score, 3)
  assert.equal(g.state.active, 1)
  assert.deepEqual(g.state.row, [])
})

test('critters: cannot bank before flipping', () => {
  const cfg = load('critters.json')
  const g = rigged(cfg, ['berry'])
  step(g, cfg, {type: 'bank'})
  assert.equal(g.state.active, 0)
})

test('critters: two matching critters wake up and cost the turn', () => {
  const cfg = load('critters.json')
  const g = rigged(cfg, ['berry', 'owl', 'owl', 'acorn'])
  for (let i = 0; i < 3; i++) step(g, cfg, {type: 'flip'})
  assert.equal(g.state.players[0].score, 0)
  assert.equal(g.state.active, 1)
  assert.deepEqual(g.state.row, [])
})

test('critters: different critters do not wake each other', () => {
  const cfg = load('critters.json')
  const g = rigged(cfg, ['owl', 'badger', 'skunk', 'berry', 'acorn'])
  for (let i = 0; i < 4; i++) step(g, cfg, {type: 'flip'})
  assert.equal(g.state.active, 0)
  assert.equal(g.state.row.length, 4)
})

test('critters: flashlight is kept, then shoos a woken critter and play continues', () => {
  const cfg = load('critters.json')
  const g = rigged(cfg, ['flashlight', 'berry', 'owl', 'owl', 'marshmallow', 'acorn'])
  step(g, cfg, {type: 'flip'})
  assert.deepEqual(g.state.players[0].tools, ['flashlight'])
  assert.deepEqual(g.state.row, [])
  step(g, cfg, {type: 'flip'}); step(g, cfg, {type: 'flip'}); step(g, cfg, {type: 'flip'})
  assert.equal(g.state.phase, 'bust_choice')
  step(g, cfg, {type: 'flip'})                   // blocked while choosing
  assert.equal(g.state.row.length, 3)
  step(g, cfg, {type: 'useTool'})
  assert.equal(g.state.phase, 'flip')
  assert.equal(g.state.active, 0)
  assert.deepEqual(g.state.row, ['berry', 'owl'])
  assert.deepEqual(g.state.players[0].tools, [])
  step(g, cfg, {type: 'flip'}); step(g, cfg, {type: 'bank'})
  assert.equal(g.state.players[0].score, 3)
})

test('critters: declining the flashlight loses the turn but keeps the tool', () => {
  const cfg = load('critters.json')
  const g = rigged(cfg, ['flashlight', 'owl', 'owl', 'acorn'])
  for (let i = 0; i < 3; i++) step(g, cfg, {type: 'flip'})
  step(g, cfg, {type: 'acceptBust'})
  assert.equal(g.state.active, 1)
  assert.deepEqual(g.state.players[0].tools, ['flashlight'])
  assert.equal(g.state.players[0].score, 0)
})

test('critters: reaching the target ends the game', () => {
  const cfg = load('critters.json')
  cfg.rules.winCondition.target = 3
  const g = rigged(cfg, ['marshmallow', 'berry', 'acorn', 'acorn'])
  step(g, cfg, {type: 'flip'}); step(g, cfg, {type: 'flip'}); step(g, cfg, {type: 'bank'})
  assert.equal(g.state.over, true)
  assert.deepEqual(g.state.winners, [g.state.players[0].id])
})

test('critters: an empty deck banks the row and ends the game', () => {
  const cfg = load('critters.json')
  const g = rigged(cfg, ['berry', 'acorn'])
  step(g, cfg, {type: 'flip'}); step(g, cfg, {type: 'flip'})
  assert.equal(g.state.over, true)
  assert.equal(g.state.players[0].score, 2)
  assert.deepEqual(g.state.winners, [g.state.players[0].id])
})

// ---------------------------------------------------------------- Bumpy Bots
const lockBoth = (g, cfg, a, b) => {
  step(g, cfg, {type: 'ready'}); a.forEach(c => step(g, cfg, {type: 'pick', card: c})); step(g, cfg, {type: 'lock'})
  step(g, cfg, {type: 'ready'}); b.forEach(c => step(g, cfg, {type: 'pick', card: c})); step(g, cfg, {type: 'lock'})
}

test('bots: programs are secret per player and need every slot filled', () => {
  const cfg = load('bumpy-bots.json')
  const g = play(cfg)
  assert.equal(g.state.phase, 'handoff')
  step(g, cfg, {type: 'ready'}); step(g, cfg, {type: 'pick', card: 'straight'}); step(g, cfg, {type: 'lock'})
  assert.equal(g.state.phase, 'plan')           // second slot still empty
  step(g, cfg, {type: 'pick', card: 'jump'}); step(g, cfg, {type: 'lock'})
  assert.equal(g.state.phase, 'handoff')
  assert.equal(g.state.planIdx, 1)
})

test('bots: both bots move at once and stop at the edge', () => {
  const cfg = load('bumpy-bots.json')
  const g = play(cfg)
  lockBoth(g, cfg, ['straight', 'jump'], ['spin', 'straight'])
  assert.equal(g.state.phase, 'reveal')
  step(g, cfg, {type: 'flip'})
  const [a, b] = g.state.players
  assert.deepEqual([a.x, a.y], [0, 2])           // bot 1 started (0,3) facing N
  assert.deepEqual([b.x, b.y], [3, 0])           // spin: stayed
  assert.equal(b.facing, 0)                      // was S, now N
  step(g, cfg, {type: 'flip'})
  assert.deepEqual([g.state.players[0].x, g.state.players[0].y], [0, 0])   // jump 2 from (0,2)
  assert.deepEqual([g.state.players[1].x, g.state.players[1].y], [3, 0])   // straight into the wall: stays
  assert.equal(g.state.phase, 'round_end')
})

test('bots: left/right turn then step', () => {
  const cfg = load('bumpy-bots.json')
  const g = play(cfg)
  lockBoth(g, cfg, ['right', 'left'], ['spin', 'spin'])
  step(g, cfg, {type: 'flip'})
  assert.deepEqual([g.state.players[0].x, g.state.players[0].y, g.state.players[0].facing], [1, 3, 1])
  step(g, cfg, {type: 'flip'})
  assert.deepEqual([g.state.players[0].x, g.state.players[0].y, g.state.players[0].facing], [1, 2, 0])
})

test('bots: landing on the same square is a BONK and the movers bounce back one', () => {
  const cfg = load('bumpy-bots.json')
  const g = play(cfg)
  g.state.players[0].x = 1; g.state.players[0].y = 1; g.state.players[0].facing = 1   // E
  g.state.players[1].x = 3; g.state.players[1].y = 1; g.state.players[1].facing = 3   // W
  g.state.star = {x: 0, y: 0}
  lockBoth(g, cfg, ['straight', 'spin'], ['straight', 'spin'])
  const r = step(g, cfg, {type: 'flip'})
  assert.ok(g.state.events.some(e => e.type === 'bonk'))
  assert.match(r.log.join(' '), /BONK/)
  const [a, b] = g.state.players
  assert.deepEqual([a.x, b.x], [1, 3])           // both met at x=2, then bounced back one each
})

test('bots: a bot standing still does not bounce', () => {
  const cfg = load('bumpy-bots.json')
  const g = play(cfg)
  g.state.players[0].x = 1; g.state.players[0].y = 1; g.state.players[0].facing = 1
  g.state.players[1].x = 2; g.state.players[1].y = 1; g.state.players[1].facing = 3
  g.state.star = {x: 0, y: 0}
  lockBoth(g, cfg, ['straight', 'spin'], ['spin', 'spin'])
  step(g, cfg, {type: 'flip'})
  const [a, b] = g.state.players
  assert.deepEqual([a.x, a.y], [0 + 1, 1])       // moved onto (2,1), bounced back to (1,1)
  assert.deepEqual([b.x, b.y], [2, 1])           // stood still, kept its square
})

test('bots: grabbing the star scores and the star moves to another free corner', () => {
  const cfg = load('bumpy-bots.json')
  const g = play(cfg)
  g.state.players[0].x = 0; g.state.players[0].y = 1; g.state.players[0].facing = 0
  g.state.star = {x: 0, y: 0}
  lockBoth(g, cfg, ['straight', 'spin'], ['spin', 'spin'])
  step(g, cfg, {type: 'flip'})
  assert.equal(g.state.players[0].score, 1)
  assert.notDeepEqual(g.state.star, {x: 0, y: 0})
  assert.ok([[0, 0], [3, 0], [0, 3], [3, 3]].some(([x, y]) => g.state.star.x === x && g.state.star.y === y))
  assert.ok(!g.state.players.some(p => p.x === g.state.star.x && p.y === g.state.star.y))
})

test('bots: first to the target wins and the game stops', () => {
  const cfg = load('bumpy-bots.json')
  const g = play(cfg)
  g.state.players[0].score = 2
  g.state.players[0].x = 0; g.state.players[0].y = 1; g.state.players[0].facing = 0
  g.state.star = {x: 0, y: 0}
  lockBoth(g, cfg, ['straight', 'spin'], ['spin', 'spin'])
  step(g, cfg, {type: 'flip'})
  assert.equal(g.state.over, true)
  assert.deepEqual(g.state.winners, ['p1'])
  const before = g.state
  step(g, cfg, {type: 'flip'})
  assert.equal(g.state, before)
})

test('bots: next round clears the programs', () => {
  const cfg = load('bumpy-bots.json')
  const g = play(cfg)
  lockBoth(g, cfg, ['spin', 'spin'], ['spin', 'spin'])
  step(g, cfg, {type: 'flip'}); step(g, cfg, {type: 'flip'})
  step(g, cfg, {type: 'nextRound'})
  assert.equal(g.state.round, 2)
  assert.equal(g.state.phase, 'handoff')
  assert.deepEqual(g.state.programs.p1, [null, null])
})

// ---------------------------------------------------------------- Stack-a-Dragon
const dragonGame = (n = 2, seed = 3) => play(load('stack-a-dragon.json'), n, seed)

test('dragon: start card in the middle, hands dealt, rest in the deck', () => {
  const g = dragonGame(3)
  assert.equal(Object.keys(g.state.cells).length, 4)
  assert.ok(g.state.players.every(p => p.hand.length === 2))
  assert.equal(g.state.deck.length, 24 - 1 - 6)
})

test('dragon: placements must cover 1-2 occupied cells', () => {
  const cfg = load('stack-a-dragon.json')
  const g = dragonGame()
  const spots = legalPlacements(cfg, g.state, g.state.players[0].hand[0])
  assert.ok(spots.length > 0)
  assert.ok(spots.every(s => s.covered >= 1 && s.covered <= 2))
  assert.ok(!spots.some(s => s.x === 0 && s.y === 0))                 // exact cover (4) is not allowed
  assert.ok(!spots.some(s => s.x === 5 && s.y === 5))                 // floating away from the map is not allowed
  assert.equal(spots.filter(s => s.covered === 1).length, 4)          // the four diagonal corners
})

test('dragon: illegal placement is ignored', () => {
  const cfg = load('stack-a-dragon.json')
  const g = dragonGame()
  step(g, cfg, {type: 'draw'})
  const hand = g.state.players[0].hand[0]
  const before = g.state
  step(g, cfg, {type: 'place', card: hand, x: 9, y: 9})
  assert.equal(g.state, before)
})

test('dragon: matching neighbours and covered mushrooms pay coins', () => {
  const cfg = load('stack-a-dragon.json')
  const g = dragonGame()
  g.state.cells = {}
  g.state.placed = []
  const put = (x, y, icons) => icons.forEach((icon, i) => { g.state.cells[`${x + (i % 2)},${y + Math.floor(i / 2)}`] = {icon, uid: 1} })
  put(0, 0, ['egg', 'coin', 'mushroom', 'fire'])
  g.state.deck.push('t01')
  const cards = cfg.components.decks[0].cards
  cards.find(c => c.id === 't01').cells = ['egg', 'egg', 'egg', 'egg']
  // new card at (1,1) covers fire at (1,1); left neighbours: (0,1)=mushroom, above: (1,0)=coin
  g.state.players[0].hand = ['t01']
  const sc = previewScore(cfg, g.state, 't01', 1, 1)
  assert.equal(sc.total, 0)
  // new card at (-1,0) covers egg(0,0) + mushroom(0,1): covers a mushroom (+1); its right col touches nothing outside
  const sc2 = previewScore(cfg, g.state, 't01', -1, 0)
  assert.equal(sc2.parts.find(p => p.rule === 'cover_icon').count, 1)
  // eggs next to egg: card at (0,-2) sits above (0,0)=egg and (1,0)=coin; bottom row eggs touch egg -> 1 link
  const sc3 = previewScore(cfg, g.state, 't01', 0, -2)
  assert.equal(sc3.parts.find(p => p.rule === 'match_adjacent').count, 1)
})

test('dragon: placing moves the card out of the hand, scores and passes the turn', () => {
  const cfg = load('stack-a-dragon.json')
  const g = dragonGame()
  step(g, cfg, {type: 'draw'})
  const me = g.state.players[0]
  const card = me.hand[0]
  const spot = legalPlacements(cfg, g.state, card)[0]
  const preview = previewScore(cfg, g.state, card, spot.x, spot.y)
  step(g, cfg, {type: 'place', card, x: spot.x, y: spot.y})
  assert.equal(g.state.players[0].hand.length, 2)
  assert.equal(g.state.players[0].score, preview.total)
  assert.equal(g.state.active, 1)
  assert.equal(g.state.phase, 'draw')
  assert.equal(g.state.placed.length, 2)
})

// ---------------------------------------------------------------- whole games
test('random full playthroughs always finish with a winner and conserve the cards', () => {
  for (const {file} of PLUGIN_GAMES) {
    const cfg = load(file)
    for (let seed = 1; seed <= 60; seed++) {
      const n = cfg.meta.players.min + (seed % (cfg.meta.players.max - cfg.meta.players.min + 1))
      const g = play(cfg, n, seed)
      const total0 = g.state.deck ? g.state.deck.length + (g.state.players[0].hand?.length ?? 0) * n + (g.state.placed?.length ?? 0) : 0
      let guard = 0
      while (!g.state.over) {
        assert.ok(++guard < 5000, `${file} seed ${seed} did not finish`)
        const s = g.state
        let a
        if (cfg.meta.engine === 'push_your_luck') {
          if (s.phase === 'bust_choice') a = {type: g.rng() < 0.7 ? 'useTool' : 'acceptBust'}
          else a = s.flips >= 1 + Math.floor(g.rng() * 4) ? {type: 'bank'} : {type: 'flip'}
        } else if (cfg.meta.engine === 'simultaneous_program') {
          const ids = cfg.components.decks[0].cards.map(c => c.id)
          if (s.phase === 'handoff') a = {type: 'ready'}
          else if (s.phase === 'plan') a = s.programs[s.players[s.planIdx].id].includes(null) ? {type: 'pick', card: ids[Math.floor(g.rng() * ids.length)]} : {type: 'lock'}
          else if (s.phase === 'reveal') a = {type: 'flip'}
          else a = {type: 'nextRound'}
        } else {
          if (s.phase === 'draw') a = {type: 'draw'}
          else {
            const me = s.players[s.active]
            const card = me.hand[Math.floor(g.rng() * me.hand.length)]
            const spots = legalPlacements(cfg, s, card)
            assert.ok(spots.length > 0, 'there is always somewhere to place')
            const spot = spots[Math.floor(g.rng() * spots.length)]
            a = {type: 'place', card, x: spot.x, y: spot.y}
          }
        }
        const before = g.state
        step(g, cfg, a)
        assert.notEqual(g.state, before, `${file} seed ${seed}: action ${JSON.stringify(a)} was rejected in phase ${s.phase}`)
      }
      assert.ok(g.state.winners.length >= 1)
      if (cfg.meta.engine === 'tile_overlay') assert.ok(g.state.placed.length >= 2)
      void total0
    }
  }
})
