import {html, svg} from 'lit'
import {deckById} from '../common.js'
import {bounds, legalPlacements, previewScore} from '../tile-overlay.js'
import {gameOver, lastLog, topBar, tokenIcon} from './shared.js'

const S = 60   // cell size in svg units

const cardGroup = (cfg, card, x, y, {stroke, opacity = 1, dashed = false}) => svg`
  <g opacity="${opacity}">
    <rect x="${x * S + 2}" y="${y * S + 2}" width="${2 * S - 4}" height="${2 * S - 4}" rx="10" fill="#f6efd9"
      stroke="${stroke}" stroke-width="4" ${dashed ? svg`stroke-dasharray="8 5"` : ''}/>
    ${card.cells.map((icon, i) => svg`
      <text x="${(x + (i % 2)) * S + S / 2}" y="${(y + Math.floor(i / 2)) * S + S / 2}" font-size="34" text-anchor="middle" dominant-baseline="central">${tokenIcon(cfg, icon)}</text>`)}
  </g>`

const mini = (cfg, card, cls = '') => html`
  <div class="pg-card ${cls}" style="width:70px; height:70px; padding:4px; box-sizing:border-box; display:grid; grid-template-columns:1fr 1fr; font-size:24px; gap:0; align-content:center; justify-items:center">
    ${card.cells.map(i => html`<span>${tokenIcon(cfg, i)}</span>`)}
  </div>`

const coinsLabel = sc => sc.total ? `+${sc.total}` : '+0'

export function view(ctx) {
  const {cfg, state: s, dispatch, ui, setUi} = ctx
  const deck = deckById(cfg, cfg.play.deck)
  const cardById = Object.fromEntries(deck.cards.map(c => [c.id, c]))
  const me = s.players[s.active]
  const b = bounds(s)
  const pad = 1.4
  const vx = (b.minX - pad) * S, vy = (b.minY - pad) * S
  const vw = (b.maxX - b.minX + 1 + 2 * pad) * S, vh = (b.maxY - b.minY + 1 + 2 * pad) * S
  const reward = tokenIcon(cfg, 'hoard')

  const selected = s.phase === 'place' && me.hand.includes(ui.card) ? ui.card : null
  const spots = selected ? legalPlacements(cfg, s, selected) : []
  const preview = selected && ui.at ? ui.at : null
  const previewValid = preview && spots.some(p => p.x === preview.x && p.y === preview.y)
  const earn = previewValid ? previewScore(cfg, s, selected, preview.x, preview.y) : null

  const hint = s.phase === 'draw' ? 'Draw a card from the deck'
    : !selected ? 'Pick a card from your hand'
    : !previewValid ? 'Tap a dot to see where it would land'
    : `Place it here ${coinsLabel(earn)} ${reward}?`

  return html`
    <div class="pg-root" style="position:relative">
      ${topBar(me, `${me.name}'s turn`, hint, s, cfg)}
      <div class="pg-stage" style="padding:4px">
        <svg viewBox="${vx} ${vy} ${vw} ${vh}" style="flex:1 1 0; min-height:0; width:100%; touch-action:none">
          <defs><pattern id="pg-grid" width="${S}" height="${S}" patternUnits="userSpaceOnUse">
            <path d="M ${S} 0 L 0 0 0 ${S}" fill="none" stroke="#1d2940" stroke-width="1"/></pattern></defs>
          <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="url(#pg-grid)"/>
          ${s.placed.map(p => cardGroup(cfg, cardById[p.card], p.x, p.y,
            {stroke: p.owner ? (s.players.find(q => q.id === p.owner)?.color ?? '#999') : '#facc15'}))}
          ${previewValid ? cardGroup(cfg, cardById[selected], preview.x, preview.y, {stroke: me.color, opacity: .8, dashed: true}) : ''}
          ${spots.map(p => svg`
            <circle cx="${(p.x + 1) * S}" cy="${(p.y + 1) * S}" r="${preview && preview.x === p.x && preview.y === p.y ? 13 : 9}"
              fill="${me.color}" fill-opacity=".85" stroke="#fff" stroke-width="2" style="cursor:pointer"
              @click=${() => setUi({card: selected, at: {x: p.x, y: p.y}})}/>`)}
        </svg>
        ${lastLog(ctx)}
      </div>
      <div class="pg-controls">
        ${s.phase === 'draw' ? html`
          <button class="btn btn-primary pg-big" @click=${() => dispatch({type: 'draw'})}>🂠 DRAW (${s.deck.length})</button>` : html`
          <div class="pg-row">
            ${me.hand.map(cid => html`
              <button class="pg-card" style="padding:0; border:0; background:none; box-shadow:none" @click=${() => setUi({card: cid, at: null})}>
                ${mini(cfg, cardById[cid], selected === cid ? 'sel' : '')}
              </button>`)}
          </div>
          <button class="btn btn-primary pg-big" ?disabled=${!previewValid}
            @click=${() => dispatch({type: 'place', card: selected, x: preview.x, y: preview.y})}>✅ PLACE ${earn ? coinsLabel(earn) + ' ' + reward : ''}</button>`}
        <span class="pg-hint">deck ${s.deck.length}</span>
      </div>
      ${gameOver(ctx)}
    </div>`
}
