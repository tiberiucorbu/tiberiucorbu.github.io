import {html, svg} from 'lit'
import {cardMap, deckById} from '../common.js'
import {gameOver, lastLog, topBar, tokenIcon} from './shared.js'

const CELL = 100
const ROT = [0, 90, 180, 270]    // N E S W

function board(cfg, s, planner) {
  const {width: w, height: h} = cfg.board
  const bonks = new Set((s.events ?? []).filter(e => e.type === 'bonk').map(e => `${e.x},${e.y}`))
  return svg`
    <svg viewBox="-6 -6 ${w * CELL + 12} ${h * CELL + 12}" style="width:min(92vw, 52vh, 460px); height:auto; touch-action:none">
      ${Array.from({length: w * h}, (_, i) => {
        const x = i % w, y = Math.floor(i / w)
        return svg`<rect x="${x * CELL + 3}" y="${y * CELL + 3}" width="${CELL - 6}" height="${CELL - 6}" rx="12"
          fill="${(x + y) % 2 ? '#1b2536' : '#222f45'}" stroke="${bonks.has(`${x},${y}`) ? '#f97316' : '#2f3e57'}" stroke-width="${bonks.has(`${x},${y}`) ? 5 : 2}"/>`
      })}
      <text x="${s.star.x * CELL + CELL / 2}" y="${s.star.y * CELL + CELL / 2}" font-size="54" text-anchor="middle" dominant-baseline="central">${tokenIcon(cfg, cfg.play.goal.token)}</text>
      ${bonks.size ? [...bonks].map(k => { const [x, y] = k.split(',').map(Number); return svg`<text x="${x * CELL + CELL / 2}" y="${y * CELL + 18}" font-size="26" text-anchor="middle">💥</text>` }) : ''}
      ${s.players.map(p => svg`
        <g style="transform: translate(${p.x * CELL + CELL / 2}px, ${p.y * CELL + CELL / 2}px); transition: transform .45s ease">
          <circle r="36" fill="${p.color}" fill-opacity=".92" stroke="#fff" stroke-width="3"/>
          <text font-size="40" text-anchor="middle" dominant-baseline="central">${p.icon}</text>
          <g style="transform: rotate(${ROT[p.facing]}deg); transition: transform .35s ease">
            <path d="M0 -50 L11 -36 L-11 -36 Z" fill="#fff"/>
          </g>
        </g>`)}
    </svg>`
}

const slot = (card, label, extra = '') => html`
  <div class="pg-card ${card ? '' : 'back'} ${extra}" style="${card ? '' : 'font-size:12px'}">${card ? card.icon : label}</div>`

export function view(ctx) {
  const {cfg, state: s, dispatch} = ctx
  const cards = cardMap(deckById(cfg, cfg.play.program.deck))
  const deck = deckById(cfg, cfg.play.program.deck)
  const planner = s.players[s.planIdx]
  const slots = cfg.play.program.slots
  const prog = s.programs[planner.id]
  const head = s.phase === 'reveal' || s.phase === 'round_end' ? s.players[0] : planner

  const title = {
    handoff: `Pass the device to ${planner.name}`,
    plan: `${planner.name}: program your bot`,
    reveal: `Round ${s.round}: flip Step ${s.stepIdx + 1}`,
    round_end: `Round ${s.round} done`,
    over: 'Game over',
  }[s.phase]
  const hint = {
    handoff: 'Only the next pilot looks at the screen',
    plan: `Pick ${slots} arrow cards in order - keep them secret!`,
    reveal: 'Both bots move at the same time',
    round_end: 'Ready for the next round?',
    over: '',
  }[s.phase]

  const reveal = s.phase === 'reveal' || s.phase === 'round_end' || s.phase === 'over'
  return html`
    <div class="pg-root" style="position:relative">
      ${topBar(s.phase === 'plan' || s.phase === 'handoff' ? planner : head, title, hint, s, cfg)}
      <div class="pg-stage">
        ${board(cfg, s)}
        ${reveal ? html`
          <div style="display:flex; gap:16px; flex-wrap:wrap; justify-content:center">
            ${s.players.map(p => html`
              <div class="pg-row" style="gap:6px"><span class="pg-chip" style="--pc:${p.color}">${p.icon}</span>
                ${s.programs[p.id].map((cid, i) => slot(i < s.stepIdx ? cards[cid] : null, '❓', i === s.stepIdx - 1 ? 'pop' : ''))}
              </div>`)}
          </div>` : ''}
        ${s.phase === 'plan' ? html`
          <div class="pg-row">
            ${prog.map((cid, i) => html`
              <button class="pg-card ${cid ? '' : 'back'}" style="${cid ? '' : 'font-size:13px'}" @click=${() => cid && dispatch({type: 'unpick', slot: i})}>${cid ? cards[cid].icon : `Step ${i + 1}`}</button>`)}
          </div>` : ''}
        ${lastLog(ctx)}
      </div>
      <div class="pg-controls">
        ${s.phase === 'plan' ? html`
          ${deck.cards.map(c => html`
            <button class="pg-card" ?disabled=${!prog.includes(null)} @click=${() => dispatch({type: 'pick', card: c.id})} title="${c.name}">${c.icon}<small>${c.name}</small></button>`)}
          <button class="btn btn-primary pg-big" ?disabled=${prog.includes(null)} @click=${() => dispatch({type: 'lock'})}>🔒 LOCK IN</button>` : ''}
        ${s.phase === 'reveal' ? html`<button class="btn btn-primary pg-big" @click=${() => dispatch({type: 'flip'})}>▶️ FLIP STEP ${s.stepIdx + 1}</button>` : ''}
        ${s.phase === 'round_end' ? html`<button class="btn btn-primary pg-big" @click=${() => dispatch({type: 'nextRound'})}>➡️ NEXT ROUND</button>` : ''}
      </div>
      ${s.phase === 'handoff' ? html`
        <div class="pg-modal"><div class="pg-modal-box">
          <div class="pg-avatar" style="--pc:${planner.color}; width:64px; height:64px; font-size:34px">${planner.icon}</div>
          <h2>${planner.name}'s turn</h2>
          <p>${s.planIdx === 0 ? 'Round ' + s.round + '. ' : ''}Make sure nobody else is peeking, then pick ${slots} secret moves.</p>
          <button class="btn btn-primary pg-big" @click=${() => dispatch({type: 'ready'})}>👀 I'm ${planner.name} - show cards</button>
        </div></div>` : ''}
      ${gameOver(ctx)}
    </div>`
}
