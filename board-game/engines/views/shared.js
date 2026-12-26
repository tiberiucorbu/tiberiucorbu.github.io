// Look & feel shared by every declarative game view. Styles are appended to the host
// element's styles (see TcBoardGame.finalizeStyles), so they are scoped to its shadow root.
import {css, html} from 'lit'

export const tokenIcon = (cfg, id) => cfg.components?.tokens?.[id]?.icon ?? id

export const PLUGIN_STYLES = css`
  .pg-root { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  .pg-banner { display: flex; align-items: center; gap: 10px; padding: 6px 12px; background: #161c26;
    border-bottom: 3px solid var(--pc, #00c9a7); flex-shrink: 0; }
  .pg-avatar { width: 34px; height: 34px; border-radius: 50%; background: var(--pc, #00c9a7); display: grid;
    place-items: center; font-size: 19px; flex-shrink: 0; }
  .pg-who { font-weight: 800; font-size: 14px; color: #fff; }
  .pg-hint { font-size: 11px; color: #94a3b8; }
  .pg-score { display: flex; gap: 6px; margin-left: auto; flex-wrap: wrap; justify-content: flex-end; }
  .pg-chip { display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 14px; font-size: 12px;
    background: #1e293b; border: 2px solid transparent; color: #cbd5e1; }
  .pg-chip.on { border-color: var(--pc); color: #fff; background: #263449; }
  .pg-chip b { font-size: 14px; color: #fff; }
  .pg-goal { font-size: 10px; color: #64748b; align-self: center; }
  .pg-stage { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 10px; padding: 10px; overflow: auto; }
  .pg-controls { display: flex; gap: 10px; justify-content: center; align-items: center; flex-wrap: wrap; padding: 10px 12px 34px;   /* bottom room for the page's fixed footer links */
    background: #161c26; border-top: 1px solid #232d3d; flex-shrink: 0; }
  .pg-big { min-width: 130px; padding: 12px 18px; font-size: 16px; font-weight: 800; justify-content: center; }
  .pg-big[disabled] { opacity: .4; cursor: default; }
  .pg-log { font-size: 12px; color: #94a3b8; text-align: center; min-height: 16px; }

  /* cards */
  .pg-card { width: 62px; height: 86px; border-radius: 10px; background: #f6efd9; border: 2px solid #d9c89a; color: #222;
    display: grid; place-items: center; font-size: 36px; box-shadow: 0 3px 8px rgba(0,0,0,.4); position: relative; flex-shrink: 0; }
  .pg-card.critter { background: #2b2350; border-color: #6d5bd0; }
  .pg-card.tool { background: #3d3414; border-color: #facc15; }
  .pg-card.back { background: repeating-linear-gradient(45deg, #1e3a5f, #1e3a5f 6px, #274b7a 6px, #274b7a 12px); border-color: #7aa7d9; color: #cfe4ff; font-size: 14px; font-weight: 800; }
  .pg-card.sel { outline: 3px solid #00c9a7; transform: translateY(-6px); }
  .pg-card.pop { animation: pg-pop .35s ease-out; }
  .pg-card small { position: absolute; right: 4px; bottom: 2px; font-size: 12px; font-weight: 800; color: #7a6a3a; }
  @keyframes pg-pop { from { transform: scale(.3) rotate(-12deg); opacity: 0; } to { transform: none; opacity: 1; } }
  button.pg-card { cursor: pointer; padding: 0; font-family: inherit; }
  .pg-row { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; align-items: center; }

  /* modals (reuse the host's .winner-modal/.winner-box) */
  .pg-modal { position: absolute; inset: 0; background: rgba(5,8,14,.82); display: grid; place-items: center; z-index: 50; padding: 16px; }
  .pg-modal-box { background: #161c26; border: 2px solid #334155; border-radius: 14px; padding: 18px; max-width: 340px; text-align: center;
    display: flex; flex-direction: column; gap: 12px; align-items: center; }
  .pg-modal-box h2 { margin: 0; color: #fff; font-size: 20px; }
  .pg-modal-box p { margin: 0; font-size: 13px; color: #94a3b8; }
  .pg-modal-box .pg-row { margin: 4px 0; }
`

/** Score chips. `extra(player)` may add game-specific bits (tools in hand, ...). */
export const scoreboard = (state, cfg, extra = () => '') => html`
  <div class="pg-score">
    ${state.players.map((p, i) => html`
      <span class="pg-chip ${i === state.active ? 'on' : ''}" style="--pc:${p.color}" title="${p.name}">
        <span>${p.icon}</span><b>${p.score}</b>${extra(p)}
      </span>`)}
    ${cfg.rules?.winCondition?.type === 'target_score' ? html`<span class="pg-goal">first to ${cfg.rules.winCondition.target}</span>` : ''}
  </div>`

export const topBar = (player, title, hint, state, cfg, extra) => html`
  <div class="pg-banner" style="--pc:${player.color}">
    <div class="pg-avatar">${player.icon}</div>
    <div><div class="pg-who">${title}</div><div class="pg-hint">${hint}</div></div>
    ${scoreboard(state, cfg, extra)}
  </div>`

export const lastLog = ctx => html`<div class="pg-log">${ctx.lastMessage ?? ''}</div>`

export const gameOver = ctx => {
  const {state} = ctx
  if (!state.over) return ''
  const winners = state.players.filter(p => state.winners.includes(p.id))
  return html`
    <div class="pg-modal">
      <div class="pg-modal-box">
        <div style="font-size:44px">🏆</div>
        <h2>${winners.map(w => w.name).join(' & ')} ${winners.length > 1 ? 'tie!' : 'wins!'}</h2>
        <p>${ctx.cfg.rules?.winCondition?.description ?? ''}</p>
        <div class="pg-row">${state.players.map(p => html`<span class="pg-chip" style="--pc:${p.color}">${p.icon} <b>${p.score}</b></span>`)}</div>
        <div class="pg-row">
          <button class="btn btn-primary pg-big" @click=${() => ctx.restart()}>🔄 Play Again</button>
          <button class="btn pg-big" @click=${() => ctx.lobby()}>🏠 Lobby</button>
        </div>
      </div>
    </div>`
}
