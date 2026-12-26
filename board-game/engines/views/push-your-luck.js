import {html} from 'lit'
import {cardMap, deckById} from '../common.js'
import {gameOver, lastLog, topBar} from './shared.js'

const cardFace = (cfg, kindOf, card, extra = '') => html`
  <div class="pg-card ${kindOf(card)} ${extra}" title="${card.name}">${card.icon}${card.value > 1 ? html`<small>+${card.value}</small>` : ''}</div>`

export function view(ctx) {
  const {cfg, state: s, dispatch} = ctx
  const cards = cardMap(deckById(cfg, cfg.play.deck))
  const kindOf = c => cfg.play.kinds[c.kind]?.role === 'loot' ? 'snack' : cfg.play.kinds[c.kind]?.role === 'hazard' ? 'critter' : 'tool'
  const me = s.players[s.active]
  const pot = s.row.reduce((n, id) => n + (cfg.play.kinds[cards[id].kind]?.role === 'loot' ? cards[id].value : 0), 0)
  const canBank = s.phase === 'flip' && s.flips >= (cfg.play.bank?.minFlips ?? 1)
  const toolsOf = p => p.tools.length ? html`<span>${p.tools.map(t => cards[t].icon).join('')}</span>` : ''
  const pending = s.pending
  const lastId = s.row.length ? s.row[s.row.length - 1] : null

  return html`
    <div class="pg-root" style="position:relative">
      ${topBar(me, `${me.name}'s turn`, s.phase === 'bust_choice' ? 'Critters woke up!' : 'Flip again, or keep your snacks', s, cfg, toolsOf)}
      <div class="pg-stage">
        <div class="pg-row" style="gap:18px; align-items:flex-start">
          <div style="text-align:center">
            <div class="pg-card back" title="Forest deck"><span style="font-size:34px">🌲</span><small style="color:#cfe4ff">${s.deck.length}</small></div>
          </div>
          <div class="pg-row" style="min-width:140px; min-height:90px; justify-content:flex-start; max-width:480px">
            ${s.row.length === 0 ? html`<div class="pg-hint" style="align-self:center">🌙 Nothing flipped yet</div>` : ''}
            ${s.row.map((id, i) => cardFace(cfg, kindOf, cards[id], i === s.row.length - 1 && id === lastId ? 'pop' : ''))}
          </div>
        </div>
        <div style="font-size:15px; font-weight:800; color:#facc15">${s.row.length ? `🏕️ ${pot} snack point${pot === 1 ? '' : 's'} at risk` : ''}</div>
        ${s.flips > 0 && s.lastFlip?.outcome === 'keep' ? html`<div class="pg-row">${cardFace(cfg, kindOf, cards[s.lastFlip.card], 'pop')}<span class="pg-hint">kept in ${me.name}'s pack</span></div>` : ''}
        ${lastLog(ctx)}
      </div>
      <div class="pg-controls">
        <button class="btn btn-primary pg-big" ?disabled=${s.phase !== 'flip' || s.deck.length === 0} @click=${() => dispatch({type: 'flip'})}>🃏 FLIP</button>
        <button class="btn pg-big" ?disabled=${!canBank} @click=${() => dispatch({type: 'bank'})}>🏕️ KEEP ${pot ? `+${pot}` : ''}</button>
      </div>
      ${s.phase === 'bust_choice' && pending ? html`
        <div class="pg-modal"><div class="pg-modal-box">
          <h2>💥 They woke up!</h2>
          <div class="pg-row">${s.row.filter(id => cards[id].group === pending.group).map(id => cardFace(cfg, kindOf, cards[id]))}</div>
          <p>Use the ${cards[pending.tool].icon} to shoo one away and keep going, or lose this turn's ${pot} point${pot === 1 ? '' : 's'}.</p>
          <div class="pg-row">
            <button class="btn btn-primary pg-big" @click=${() => dispatch({type: 'useTool'})}>${cards[pending.tool].icon} SHOO!</button>
            <button class="btn pg-big" @click=${() => dispatch({type: 'acceptBust'})}>😴 Give up</button>
          </div>
        </div></div>` : ''}
      ${gameOver(ctx)}
    </div>`
}
