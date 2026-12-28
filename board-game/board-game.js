import { LitElement, html, css, svg } from 'lit';
// Declarative plugin games (meta.engine). Classic games never reach this code: see engines/registry.js.
import { getEngine, validateDeclaration } from './engines/registry.js';
import { loadPluginGames } from './engines/loader.js';
import { VIEWS as PLUGIN_VIEWS, PLUGIN_STYLES } from './engines/views/index.js';

// ==========================================
// PRESET GAMES (Single JSON format declarations)
// ==========================================

const DEFAULT_PLAYER_PRESETS = [
  { id: "p1", name: "Red Warrior", color: "#e74c3c", icon: "🔴" },
  { id: "p2", name: "Cyan Champion", color: "#00c9a7", icon: "🔷" },
  { id: "p3", name: "Amber Knight", color: "#f59e0b", icon: "🟡" },
  { id: "p4", name: "Violet Sorcerer", color: "#a855f7", icon: "🟣" }
];

// 6 COMBAT ABILITIES (2 DOMAINS: PHYSICAL & MAGIC x 3 ACTIONS: ATTACK, DEFEND, COUNTERATTACK)
const HEX_COMBAT_ABILITIES = {
  attack_phys: {
    id: "attack_phys",
    action: "attack",
    domain: "physical",
    domainLabel: "Physical / Martial",
    name: "Blade Strike",
    icon: "⚔️",
    stance: "Attack",
    tokenReq: "sword",
    desc: "Swift martial sword strike. Deals 1 HP damage if undefended."
  },
  attack_magic: {
    id: "attack_magic",
    action: "attack",
    domain: "magic",
    domainLabel: "Magic / Arcane",
    name: "Arcane Blast",
    icon: "🔮",
    stance: "Attack",
    tokenReq: "spell",
    desc: "Concentrated magic burst. Deals 1 HP damage if undefended."
  },
  defend_phys: {
    id: "defend_phys",
    action: "defend",
    domain: "physical",
    domainLabel: "Physical / Martial",
    name: "Shield Guard",
    icon: "🛡️",
    stance: "Defend",
    tokenReq: "shield",
    desc: "Raise heavy iron shield. Blocks incoming attack, allowing attacker to re-engage or call draw."
  },
  defend_magic: {
    id: "defend_magic",
    action: "defend",
    domain: "magic",
    domainLabel: "Magic / Arcane",
    name: "Mystic Ward",
    icon: "💠",
    stance: "Defend",
    tokenReq: "spell",
    desc: "Cast shimmering arcane barrier. Blocks incoming attack, allowing attacker to re-engage or call draw."
  },
  counter_phys: {
    id: "counter_phys",
    action: "counter",
    domain: "physical",
    domainLabel: "Physical / Martial",
    name: "Parry & Riposte",
    icon: "🗡️",
    stance: "Counter",
    tokenReq: "sword",
    desc: "Parry incoming attack into a swift riposte! Forces rival to Defend or Counterattack."
  },
  counter_magic: {
    id: "counter_magic",
    action: "counter",
    domain: "magic",
    domainLabel: "Magic / Arcane",
    name: "Reflect Surge",
    icon: "⚡",
    stance: "Counter",
    tokenReq: "spell",
    desc: "Absorb and rebound enemy force into an electric shockwave! Forces rival to Defend or Counterattack."
  }
};

// FLAGSHIP DEMO: LARGE HEX BATTLE ARENA (RPS COMBAT, HP HEARTS & HEALING FOUNTAINS)
const HEX_BATTLE_JSON = {
  meta: {
    id: "hex_battle_arena",
    title: "⚔️ Hex Battle: Champions Arena",
    description: "Vast 169-hex battlefield! Shrouded unexplored tiles flip face-up when explored. Navigate mountain ridges and lotus ponds, warp through unidirectional Jump Holes, and harvest resources with deployable Territory Flags (max 2/tile). Draft 6 consumable combat cards and claim total dominion!",
    gridType: "hex",
    hexOrientation: "pointy",
    hexRadius: 26
  },
  board: {
    jumpHoles: [
      {
            "id": "portal_alpha",
            "name": "Vortex Alpha",
            "color": "#c084fc",
            "tileA": {
                  "q": -3,
                  "r": -3
            },
            "tileB": {
                  "q": 3,
                  "r": 3
            },
            "direction": "A_to_B"
      },
      {
            "id": "portal_beta",
            "name": "Wormhole Beta",
            "color": "#38bdf8",
            "tileA": {
                  "q": -5,
                  "r": 2
            },
            "tileB": {
                  "q": 5,
                  "r": -2
            },
            "direction": "A_to_B"
      },
      {
            "id": "portal_gamma",
            "name": "Rift Gamma",
            "color": "#f59e0b",
            "tileA": {
                  "q": 3,
                  "r": -6
            },
            "tileB": {
                  "q": -3,
                  "r": 6
            },
            "direction": "A_to_B"
      }
],
    tiles: [
      {"q": -7, "r": 0, "type": "quarry", "label": "Iron Bastion", "fill": "#3f3f46", "icon": "\ud83d\udee1\ufe0f", "tokens": ["defend_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -7, "r": 1, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -7, "r": 2, "type": "goldmine", "label": "Gold Vein", "fill": "#854d0e", "icon": "\ud83e\ude99", "goldAmount": 2, "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_gold", "amount": 2, "message": "\ud83e\ude99 Excavated 2 Gold Nuggets!"}]},
      {"q": -7, "r": 3, "type": "library", "label": "Arcane Sanctum", "fill": "#1e3a8a", "icon": "\ud83d\udd2e", "tokens": ["attack_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -7, "r": 4, "type": "quarry", "label": "Iron Bastion", "fill": "#3f3f46", "icon": "\ud83d\udee1\ufe0f", "tokens": ["defend_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -7, "r": 5, "type": "armory", "label": "Blade Forge", "fill": "#831843", "icon": "\u2694\ufe0f", "tokens": ["attack_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -7, "r": 6, "type": "quarry", "label": "Iron Bastion", "fill": "#3f3f46", "icon": "\ud83d\udee1\ufe0f", "tokens": ["defend_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -7, "r": 7, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -6, "r": -1, "type": "library", "label": "Arcane Sanctum", "fill": "#1e3a8a", "icon": "\ud83d\udd2e", "tokens": ["attack_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -6, "r": 0, "type": "base", "label": "P4 Tower", "fill": "#581c87", "icon": "\ud83d\udfe3", "tokens": ["counter_magic"], "revealed": true},
      {"q": -6, "r": 1, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -6, "r": 2, "type": "armory", "label": "Blade Forge", "fill": "#831843", "icon": "\u2694\ufe0f", "tokens": ["attack_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -6, "r": 3, "type": "rift", "label": "Surge Nexus", "fill": "#701a75", "icon": "\u26a1", "tokens": ["counter_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -6, "r": 4, "type": "quarry", "label": "Iron Bastion", "fill": "#3f3f46", "icon": "\ud83d\udee1\ufe0f", "tokens": ["defend_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -6, "r": 5, "type": "quarry", "label": "Iron Bastion", "fill": "#3f3f46", "icon": "\ud83d\udee1\ufe0f", "tokens": ["defend_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -6, "r": 6, "type": "base", "label": "P1 Citadel", "fill": "#7f1d1d", "icon": "\ud83d\udd34", "tokens": ["attack_phys"], "revealed": true},
      {"q": -6, "r": 7, "type": "goldmine", "label": "Gold Vein", "fill": "#854d0e", "icon": "\ud83e\ude99", "goldAmount": 2, "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_gold", "amount": 2, "message": "\ud83e\ude99 Excavated 2 Gold Nuggets!"}]},
      {"q": -5, "r": -2, "type": "rift", "label": "Surge Nexus", "fill": "#701a75", "icon": "\u26a1", "tokens": ["counter_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -5, "r": -1, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -5, "r": 0, "type": "library", "label": "Arcane Sanctum", "fill": "#1e3a8a", "icon": "\ud83d\udd2e", "tokens": ["attack_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -5, "r": 1, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -5, "r": 2, "type": "jumphole", "label": "Wormhole Beta", "fill": "#082f49", "icon": "\ud83c\udf00", "holeId": "portal_beta", "end": "A", "revealed": true},
      {"q": -5, "r": 3, "type": "armory", "label": "Blade Forge", "fill": "#831843", "icon": "\u2694\ufe0f", "tokens": ["attack_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -5, "r": 4, "type": "library", "label": "Arcane Sanctum", "fill": "#1e3a8a", "icon": "\ud83d\udd2e", "tokens": ["attack_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -5, "r": 5, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": -5, "r": 6, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -5, "r": 7, "type": "pandora", "label": "Pandora Box", "fill": "#581c87", "icon": "\ud83d\udce6", "revealed": false, "effects": [{"trigger": "on_land", "action": "roll_mystery_table", "tableId": "pandora_spells"}]},
      {"q": -4, "r": -3, "type": "healing", "label": "Healing Oasis", "fill": "#9d174d", "icon": "\ud83d\udc96", "revealed": false, "effects": [{"trigger": "on_land", "action": "heal_hp", "amount": 1, "message": "\ud83d\udc96 Restored 1 HP!"}]},
      {"q": -4, "r": -2, "type": "arena", "label": "Duelist Ring", "fill": "#7c2d12", "icon": "\ud83d\udde1\ufe0f", "tokens": ["counter_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -4, "r": -1, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": -4, "r": 0, "type": "library", "label": "Arcane Sanctum", "fill": "#1e3a8a", "icon": "\ud83d\udd2e", "tokens": ["attack_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -4, "r": 1, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -4, "r": 2, "type": "arena", "label": "Duelist Ring", "fill": "#7c2d12", "icon": "\ud83d\udde1\ufe0f", "tokens": ["counter_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -4, "r": 3, "type": "arena", "label": "Duelist Ring", "fill": "#7c2d12", "icon": "\ud83d\udde1\ufe0f", "tokens": ["counter_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -4, "r": 4, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": -4, "r": 5, "type": "rift", "label": "Surge Nexus", "fill": "#701a75", "icon": "\u26a1", "tokens": ["counter_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -4, "r": 6, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -4, "r": 7, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -3, "r": -4, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -3, "r": -3, "type": "jumphole", "label": "Vortex Alpha", "fill": "#3b0764", "icon": "\ud83c\udf00", "holeId": "portal_alpha", "end": "A", "revealed": true},
      {"q": -3, "r": -2, "type": "rift", "label": "Surge Nexus", "fill": "#701a75", "icon": "\u26a1", "tokens": ["counter_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -3, "r": -1, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": -3, "r": 0, "type": "market", "label": "Bazaar Post", "fill": "#0369a1", "icon": "\ud83c\udfea", "revealed": false, "effects": [{"trigger": "on_land", "action": "open_market", "marketId": "bazaar"}]},
      {"q": -3, "r": 1, "type": "armory", "label": "Blade Forge", "fill": "#831843", "icon": "\u2694\ufe0f", "tokens": ["attack_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -3, "r": 2, "type": "pond", "label": "Lotus Pond", "fill": "#075985", "icon": "\ud83c\udf0a", "blocksMovement": true, "revealed": true},
      {"q": -3, "r": 3, "type": "goldmine", "label": "Gold Vein", "fill": "#854d0e", "icon": "\ud83e\ude99", "goldAmount": 2, "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_gold", "amount": 2, "message": "\ud83e\ude99 Excavated 2 Gold Nuggets!"}]},
      {"q": -3, "r": 4, "type": "rift", "label": "Surge Nexus", "fill": "#701a75", "icon": "\u26a1", "tokens": ["counter_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -3, "r": 5, "type": "safehouse", "label": "Sanctuary", "fill": "#1e293b", "icon": "\ud83c\udff0", "revealed": false, "effects": [{"trigger": "on_land", "action": "prevent_combat", "message": "\ud83d\udee1\ufe0f Entered Safe Haven! Combat is forbidden."}]},
      {"q": -3, "r": 6, "type": "jumphole", "label": "Rift Gamma", "fill": "#451a03", "icon": "\ud83c\udf00", "holeId": "portal_gamma", "end": "B", "revealed": true},
      {"q": -3, "r": 7, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -2, "r": -5, "type": "ward", "label": "Runic Ward", "fill": "#164e63", "icon": "\ud83d\udca0", "tokens": ["defend_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -2, "r": -4, "type": "safehouse", "label": "Sanctuary", "fill": "#1e293b", "icon": "\ud83c\udff0", "revealed": false, "effects": [{"trigger": "on_land", "action": "prevent_combat", "message": "\ud83d\udee1\ufe0f Entered Safe Haven! Combat is forbidden."}]},
      {"q": -2, "r": -3, "type": "pond", "label": "Lotus Pond", "fill": "#075985", "icon": "\ud83c\udf0a", "blocksMovement": true, "revealed": true},
      {"q": -2, "r": -2, "type": "pandora", "label": "Pandora Box", "fill": "#581c87", "icon": "\ud83d\udce6", "revealed": false, "effects": [{"trigger": "on_land", "action": "roll_mystery_table", "tableId": "pandora_spells"}]},
      {"q": -2, "r": -1, "type": "quarry", "label": "Iron Bastion", "fill": "#3f3f46", "icon": "\ud83d\udee1\ufe0f", "tokens": ["defend_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -2, "r": 0, "type": "armory", "label": "Blade Forge", "fill": "#831843", "icon": "\u2694\ufe0f", "tokens": ["attack_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -2, "r": 1, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": -2, "r": 2, "type": "ward", "label": "Runic Ward", "fill": "#164e63", "icon": "\ud83d\udca0", "tokens": ["defend_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -2, "r": 3, "type": "arena", "label": "Duelist Ring", "fill": "#7c2d12", "icon": "\ud83d\udde1\ufe0f", "tokens": ["counter_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -2, "r": 4, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": -2, "r": 5, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -2, "r": 6, "type": "rift", "label": "Surge Nexus", "fill": "#701a75", "icon": "\u26a1", "tokens": ["counter_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -2, "r": 7, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -1, "r": -6, "type": "market", "label": "Bazaar Post", "fill": "#0369a1", "icon": "\ud83c\udfea", "revealed": false, "effects": [{"trigger": "on_land", "action": "open_market", "marketId": "bazaar"}]},
      {"q": -1, "r": -5, "type": "goldmine", "label": "Gold Vein", "fill": "#854d0e", "icon": "\ud83e\ude99", "goldAmount": 2, "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_gold", "amount": 2, "message": "\ud83e\ude99 Excavated 2 Gold Nuggets!"}]},
      {"q": -1, "r": -4, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": -1, "r": -3, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -1, "r": -2, "type": "arena", "label": "Duelist Ring", "fill": "#7c2d12", "icon": "\ud83d\udde1\ufe0f", "tokens": ["counter_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -1, "r": -1, "type": "pond", "label": "Lotus Pond", "fill": "#075985", "icon": "\ud83c\udf0a", "blocksMovement": true, "revealed": true},
      {"q": -1, "r": 0, "type": "arena", "label": "Duelist Ring", "fill": "#7c2d12", "icon": "\ud83d\udde1\ufe0f", "tokens": ["counter_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -1, "r": 1, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": -1, "r": 2, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": -1, "r": 3, "type": "market", "label": "Bazaar Post", "fill": "#0369a1", "icon": "\ud83c\udfea", "revealed": false, "effects": [{"trigger": "on_land", "action": "open_market", "marketId": "bazaar"}]},
      {"q": -1, "r": 4, "type": "ward", "label": "Runic Ward", "fill": "#164e63", "icon": "\ud83d\udca0", "tokens": ["defend_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -1, "r": 5, "type": "rift", "label": "Surge Nexus", "fill": "#701a75", "icon": "\u26a1", "tokens": ["counter_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": -1, "r": 6, "type": "safehouse", "label": "Sanctuary", "fill": "#1e293b", "icon": "\ud83c\udff0", "revealed": false, "effects": [{"trigger": "on_land", "action": "prevent_combat", "message": "\ud83d\udee1\ufe0f Entered Safe Haven! Combat is forbidden."}]},
      {"q": -1, "r": 7, "type": "market", "label": "Bazaar Post", "fill": "#0369a1", "icon": "\ud83c\udfea", "revealed": false, "effects": [{"trigger": "on_land", "action": "open_market", "marketId": "bazaar"}]},
      {"q": 0, "r": -7, "type": "pandora", "label": "Pandora Box", "fill": "#581c87", "icon": "\ud83d\udce6", "revealed": false, "effects": [{"trigger": "on_land", "action": "roll_mystery_table", "tableId": "pandora_spells"}]},
      {"q": 0, "r": -6, "type": "quarry", "label": "Iron Bastion", "fill": "#3f3f46", "icon": "\ud83d\udee1\ufe0f", "tokens": ["defend_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 0, "r": -5, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": 0, "r": -4, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 0, "r": -3, "type": "pond", "label": "Lotus Pond", "fill": "#075985", "icon": "\ud83c\udf0a", "blocksMovement": true, "revealed": true},
      {"q": 0, "r": -2, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": 0, "r": -1, "type": "armory", "label": "Blade Forge", "fill": "#831843", "icon": "\u2694\ufe0f", "tokens": ["attack_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 0, "r": 0, "type": "healing", "label": "Fountain of Life", "fill": "#9d174d", "icon": "\ud83d\udc96", "revealed": false, "effects": [{"trigger": "on_land", "action": "heal_hp", "amount": 1, "message": "\ud83d\udc96 Restored 1 HP!"}]},
      {"q": 0, "r": 1, "type": "healing", "label": "Healing Oasis", "fill": "#9d174d", "icon": "\ud83d\udc96", "revealed": false, "effects": [{"trigger": "on_land", "action": "heal_hp", "amount": 1, "message": "\ud83d\udc96 Restored 1 HP!"}]},
      {"q": 0, "r": 2, "type": "goldmine", "label": "Gold Vein", "fill": "#854d0e", "icon": "\ud83e\ude99", "goldAmount": 2, "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_gold", "amount": 2, "message": "\ud83e\ude99 Excavated 2 Gold Nuggets!"}]},
      {"q": 0, "r": 3, "type": "pond", "label": "Lotus Pond", "fill": "#075985", "icon": "\ud83c\udf0a", "blocksMovement": true, "revealed": true},
      {"q": 0, "r": 4, "type": "arena", "label": "Duelist Ring", "fill": "#7c2d12", "icon": "\ud83d\udde1\ufe0f", "tokens": ["counter_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 0, "r": 5, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": 0, "r": 6, "type": "ward", "label": "Runic Ward", "fill": "#164e63", "icon": "\ud83d\udca0", "tokens": ["defend_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 0, "r": 7, "type": "armory", "label": "Blade Forge", "fill": "#831843", "icon": "\u2694\ufe0f", "tokens": ["attack_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 1, "r": -7, "type": "ward", "label": "Runic Ward", "fill": "#164e63", "icon": "\ud83d\udca0", "tokens": ["defend_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 1, "r": -6, "type": "rift", "label": "Surge Nexus", "fill": "#701a75", "icon": "\u26a1", "tokens": ["counter_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 1, "r": -5, "type": "ward", "label": "Runic Ward", "fill": "#164e63", "icon": "\ud83d\udca0", "tokens": ["defend_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 1, "r": -4, "type": "armory", "label": "Blade Forge", "fill": "#831843", "icon": "\u2694\ufe0f", "tokens": ["attack_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 1, "r": -3, "type": "library", "label": "Arcane Sanctum", "fill": "#1e3a8a", "icon": "\ud83d\udd2e", "tokens": ["attack_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 1, "r": -2, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": 1, "r": -1, "type": "armory", "label": "Blade Forge", "fill": "#831843", "icon": "\u2694\ufe0f", "tokens": ["attack_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 1, "r": 0, "type": "market", "label": "Bazaar Post", "fill": "#0369a1", "icon": "\ud83c\udfea", "revealed": false, "effects": [{"trigger": "on_land", "action": "open_market", "marketId": "bazaar"}]},
      {"q": 1, "r": 1, "type": "pond", "label": "Lotus Pond", "fill": "#075985", "icon": "\ud83c\udf0a", "blocksMovement": true, "revealed": true},
      {"q": 1, "r": 2, "type": "ward", "label": "Runic Ward", "fill": "#164e63", "icon": "\ud83d\udca0", "tokens": ["defend_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 1, "r": 3, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 1, "r": 4, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": 1, "r": 5, "type": "library", "label": "Arcane Sanctum", "fill": "#1e3a8a", "icon": "\ud83d\udd2e", "tokens": ["attack_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 1, "r": 6, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 2, "r": -7, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 2, "r": -6, "type": "safehouse", "label": "Sanctuary", "fill": "#1e293b", "icon": "\ud83c\udff0", "revealed": false, "effects": [{"trigger": "on_land", "action": "prevent_combat", "message": "\ud83d\udee1\ufe0f Entered Safe Haven! Combat is forbidden."}]},
      {"q": 2, "r": -5, "type": "ward", "label": "Runic Ward", "fill": "#164e63", "icon": "\ud83d\udca0", "tokens": ["defend_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 2, "r": -4, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": 2, "r": -3, "type": "arena", "label": "Duelist Ring", "fill": "#7c2d12", "icon": "\ud83d\udde1\ufe0f", "tokens": ["counter_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 2, "r": -2, "type": "quarry", "label": "Iron Bastion", "fill": "#3f3f46", "icon": "\ud83d\udee1\ufe0f", "tokens": ["defend_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 2, "r": -1, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": 2, "r": 0, "type": "rift", "label": "Surge Nexus", "fill": "#701a75", "icon": "\u26a1", "tokens": ["counter_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 2, "r": 1, "type": "pandora", "label": "Pandora Box", "fill": "#581c87", "icon": "\ud83d\udce6", "revealed": false, "effects": [{"trigger": "on_land", "action": "roll_mystery_table", "tableId": "pandora_spells"}]},
      {"q": 2, "r": 2, "type": "safehouse", "label": "Sanctuary", "fill": "#1e293b", "icon": "\ud83c\udff0", "revealed": false, "effects": [{"trigger": "on_land", "action": "prevent_combat", "message": "\ud83d\udee1\ufe0f Entered Safe Haven! Combat is forbidden."}]},
      {"q": 2, "r": 3, "type": "pond", "label": "Lotus Pond", "fill": "#075985", "icon": "\ud83c\udf0a", "blocksMovement": true, "revealed": true},
      {"q": 2, "r": 4, "type": "library", "label": "Arcane Sanctum", "fill": "#1e3a8a", "icon": "\ud83d\udd2e", "tokens": ["attack_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 2, "r": 5, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 3, "r": -7, "type": "ward", "label": "Runic Ward", "fill": "#164e63", "icon": "\ud83d\udca0", "tokens": ["defend_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 3, "r": -6, "type": "jumphole", "label": "Rift Gamma", "fill": "#451a03", "icon": "\ud83c\udf00", "holeId": "portal_gamma", "end": "A", "revealed": true},
      {"q": 3, "r": -5, "type": "rift", "label": "Surge Nexus", "fill": "#701a75", "icon": "\u26a1", "tokens": ["counter_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 3, "r": -4, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 3, "r": -3, "type": "quarry", "label": "Iron Bastion", "fill": "#3f3f46", "icon": "\ud83d\udee1\ufe0f", "tokens": ["defend_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 3, "r": -2, "type": "pond", "label": "Lotus Pond", "fill": "#075985", "icon": "\ud83c\udf0a", "blocksMovement": true, "revealed": true},
      {"q": 3, "r": -1, "type": "goldmine", "label": "Gold Vein", "fill": "#854d0e", "icon": "\ud83e\ude99", "goldAmount": 2, "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_gold", "amount": 2, "message": "\ud83e\ude99 Excavated 2 Gold Nuggets!"}]},
      {"q": 3, "r": 0, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 3, "r": 1, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": 3, "r": 2, "type": "armory", "label": "Blade Forge", "fill": "#831843", "icon": "\u2694\ufe0f", "tokens": ["attack_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 3, "r": 3, "type": "jumphole", "label": "Vortex Alpha", "fill": "#3b0764", "icon": "\ud83c\udf00", "holeId": "portal_alpha", "end": "B", "revealed": true},
      {"q": 3, "r": 4, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 4, "r": -7, "type": "healing", "label": "Healing Oasis", "fill": "#9d174d", "icon": "\ud83d\udc96", "revealed": false, "effects": [{"trigger": "on_land", "action": "heal_hp", "amount": 1, "message": "\ud83d\udc96 Restored 1 HP!"}]},
      {"q": 4, "r": -6, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 4, "r": -5, "type": "healing", "label": "Healing Oasis", "fill": "#9d174d", "icon": "\ud83d\udc96", "revealed": false, "effects": [{"trigger": "on_land", "action": "heal_hp", "amount": 1, "message": "\ud83d\udc96 Restored 1 HP!"}]},
      {"q": 4, "r": -4, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": 4, "r": -3, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 4, "r": -2, "type": "arena", "label": "Duelist Ring", "fill": "#7c2d12", "icon": "\ud83d\udde1\ufe0f", "tokens": ["counter_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 4, "r": -1, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 4, "r": 0, "type": "goldmine", "label": "Gold Vein", "fill": "#854d0e", "icon": "\ud83e\ude99", "goldAmount": 2, "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_gold", "amount": 2, "message": "\ud83e\ude99 Excavated 2 Gold Nuggets!"}]},
      {"q": 4, "r": 1, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": 4, "r": 2, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 4, "r": 3, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 5, "r": -7, "type": "goldmine", "label": "Gold Vein", "fill": "#854d0e", "icon": "\ud83e\ude99", "goldAmount": 2, "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_gold", "amount": 2, "message": "\ud83e\ude99 Excavated 2 Gold Nuggets!"}]},
      {"q": 5, "r": -6, "type": "ward", "label": "Runic Ward", "fill": "#164e63", "icon": "\ud83d\udca0", "tokens": ["defend_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 5, "r": -5, "type": "mountain", "label": "Cliff Wall", "fill": "#18181b", "icon": "\u26f0\ufe0f", "blocksMovement": true, "revealed": true},
      {"q": 5, "r": -4, "type": "arena", "label": "Duelist Ring", "fill": "#7c2d12", "icon": "\ud83d\udde1\ufe0f", "tokens": ["counter_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 5, "r": -3, "type": "armory", "label": "Blade Forge", "fill": "#831843", "icon": "\u2694\ufe0f", "tokens": ["attack_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 5, "r": -2, "type": "jumphole", "label": "Wormhole Beta", "fill": "#082f49", "icon": "\ud83c\udf00", "holeId": "portal_beta", "end": "B", "revealed": true},
      {"q": 5, "r": -1, "type": "quarry", "label": "Iron Bastion", "fill": "#3f3f46", "icon": "\ud83d\udee1\ufe0f", "tokens": ["defend_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 5, "r": 0, "type": "ward", "label": "Runic Ward", "fill": "#164e63", "icon": "\ud83d\udca0", "tokens": ["defend_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 5, "r": 1, "type": "library", "label": "Arcane Sanctum", "fill": "#1e3a8a", "icon": "\ud83d\udd2e", "tokens": ["attack_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 5, "r": 2, "type": "safehouse", "label": "Sanctuary", "fill": "#1e293b", "icon": "\ud83c\udff0", "revealed": false, "effects": [{"trigger": "on_land", "action": "prevent_combat", "message": "\ud83d\udee1\ufe0f Entered Safe Haven! Combat is forbidden."}]},
      {"q": 6, "r": -7, "type": "rift", "label": "Surge Nexus", "fill": "#701a75", "icon": "\u26a1", "tokens": ["counter_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 6, "r": -6, "type": "base", "label": "P2 Citadel", "fill": "#064e3b", "icon": "\ud83d\udd37", "tokens": ["attack_magic"], "revealed": true},
      {"q": 6, "r": -5, "type": "arena", "label": "Duelist Ring", "fill": "#7c2d12", "icon": "\ud83d\udde1\ufe0f", "tokens": ["counter_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 6, "r": -4, "type": "library", "label": "Arcane Sanctum", "fill": "#1e3a8a", "icon": "\ud83d\udd2e", "tokens": ["attack_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 6, "r": -3, "type": "quarry", "label": "Iron Bastion", "fill": "#3f3f46", "icon": "\ud83d\udee1\ufe0f", "tokens": ["defend_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 6, "r": -2, "type": "arena", "label": "Duelist Ring", "fill": "#7c2d12", "icon": "\ud83d\udde1\ufe0f", "tokens": ["counter_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 6, "r": -1, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 6, "r": 0, "type": "base", "label": "P3 Keep", "fill": "#78350f", "icon": "\ud83d\udfe1", "tokens": ["counter_phys"], "revealed": true},
      {"q": 6, "r": 1, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 7, "r": -7, "type": "armory", "label": "Blade Forge", "fill": "#831843", "icon": "\u2694\ufe0f", "tokens": ["attack_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 7, "r": -6, "type": "library", "label": "Arcane Sanctum", "fill": "#1e3a8a", "icon": "\ud83d\udd2e", "tokens": ["attack_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 7, "r": -5, "type": "library", "label": "Arcane Sanctum", "fill": "#1e3a8a", "icon": "\ud83d\udd2e", "tokens": ["attack_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 7, "r": -4, "type": "rift", "label": "Surge Nexus", "fill": "#701a75", "icon": "\u26a1", "tokens": ["counter_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 7, "r": -3, "type": "market", "label": "Bazaar Post", "fill": "#0369a1", "icon": "\ud83c\udfea", "revealed": false, "effects": [{"trigger": "on_land", "action": "open_market", "marketId": "bazaar"}]},
      {"q": 7, "r": -2, "type": "quarry", "label": "Iron Bastion", "fill": "#3f3f46", "icon": "\ud83d\udee1\ufe0f", "tokens": ["defend_phys"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]},
      {"q": 7, "r": -1, "type": "plains", "label": "Open Plains", "fill": "#1e293b", "icon": "\ud83c\udf3e", "revealed": false},
      {"q": 7, "r": 0, "type": "ward", "label": "Runic Ward", "fill": "#164e63", "icon": "\ud83d\udca0", "tokens": ["defend_magic"], "revealed": false, "effects": [{"trigger": "on_land", "action": "collect_tokens"}]}
    ]
  },
  components: {
    dice: { sides: 6, count: 1 },
    tokens: {
      attack_phys: { name: "Blade Strike Token", icon: "⚔️", scoreValue: 1, action: "attack", domain: "physical", description: "Consumable Attack card: Swift martial blade strike. Deals 1 HP damage if undefended." },
      attack_magic: { name: "Arcane Blast Token", icon: "🔮", scoreValue: 1, action: "attack", domain: "magic", description: "Consumable Attack card: Concentrated arcane blast. Deals 1 HP damage if undefended." },
      defend_phys: { name: "Shield Guard Token", icon: "🛡️", scoreValue: 1, action: "defend", domain: "physical", description: "Consumable Defend card: Blocks incoming attack, allowing attacker to re-engage or call draw." },
      defend_magic: { name: "Mystic Ward Token", icon: "💠", scoreValue: 1, action: "defend", domain: "magic", description: "Consumable Defend card: Shimmering arcane ward. Blocks incoming attack, allowing attacker to re-engage or call draw." },
      counter_phys: { name: "Parry & Riposte Token", icon: "🗡️", scoreValue: 1, action: "counter", domain: "physical", description: "Consumable Counter card: Parries attack into a swift riposte! Forces rival to Defend or Counter." },
      counter_magic: { name: "Reflect Surge Token", icon: "⚡", scoreValue: 1, action: "counter", domain: "magic", description: "Consumable Counter card: Rebounds force into an electric shockwave! Forces rival to Defend or Counter." },
      flag: { name: "Territory Flag", icon: "🚩", scoreValue: 1, description: "Deployable outpost flag. Plant on a tile (max 2 per tile) to harvest its resource every turn until trampled by an enemy!" },
      gold: { name: "Gold Nugget", icon: "🪙", scoreValue: 1, description: "Valuable currency mined or harvested. Spend at Market Bazaars to purchase combat cards or healing." }
    },
    deployables: [
      {
        id: "flag",
        tokenId: "flag",
        name: "Territory Flag",
        icon: "🚩",
        maxPerTile: 2,
        costGold: 2,
        allowedTileTypes: ["armory", "library", "quarry", "ward", "arena", "rift", "goldmine", "healing", "plains", "market", "pandora"],
        forbiddenTileTypes: ["safehouse", "base", "mountain", "pond"],
        harvestTrigger: "turn_start",
        harvestRule: "tile_yield",
        destroyedOnEnemyVisit: true
      }
    ],
    markets: [
      {
        id: "bazaar",
        name: "Marketplace Bazaar",
        tileType: "market",
        currency: "gold",
        description: "Exchange gold nuggets for weapons, deployables & healing",
        items: [
          { id: "attack_phys", name: "Physical Slash (Attack)", icon: "⚔️", cost: 2, type: "token", category: "attack", description: "Heavy melee strike" },
          { id: "attack_magic", name: "Arcane Blast (Attack)", icon: "🔮", cost: 2, type: "token", category: "attack", description: "Spellfire burst" },
          { id: "defend_phys", name: "Iron Guard (Defend)", icon: "🛡️", cost: 2, type: "token", category: "defend", description: "Blocks Physical Slash" },
          { id: "defend_magic", name: "Runic Ward (Defend)", icon: "💠", cost: 2, type: "token", category: "defend", description: "Blocks Arcane Blast" },
          { id: "counter_phys", name: "Riposte Parry (Counter)", icon: "🗡️", cost: 2, type: "token", category: "counter", description: "Counters Arcane Blast" },
          { id: "counter_magic", name: "Spell Surge (Counter)", icon: "⚡", cost: 2, type: "token", category: "counter", description: "Counters Physical Slash" },
          { id: "flag", name: "Territory Flag (Outpost)", icon: "🚩", cost: 2, type: "token", category: "deployable", description: "Harvests tile resource each turn" },
          { id: "heal_1", name: "Healing Elixir (+1 HP)", icon: "💖", cost: 3, type: "heal_hp", amount: 1, category: "heal", description: "Restores 1 Heart (Max 3)" }
        ]
      }
    ],
    mysteryTables: [
      {
        id: "pandora_spells",
        name: "Pandora's Box Unleashed",
        events: [
          {
            id: "double",
            name: "Cosmic Duplication!",
            icon: "✨",
            description: "Pandora doubled all your combat cards, flags, and 🪙 Gold Nuggets!",
            action: "multiply_inventory",
            multiplier: 2
          },
          {
            id: "flip",
            name: "Token Transmutation!",
            icon: "🌀",
            description: "Pandora transmuted your combat arsenal! Sword ➔ Shield, Shield ➔ Spell, Spell ➔ Sword!",
            action: "cycle_inventory"
          },
          {
            id: "freeze",
            name: "Deep Freeze Curse!",
            icon: "❄️",
            description: "Frigid winds burst from Pandora! You are encased in ice and will lose your next turn!",
            action: "apply_status",
            status: "frozen",
            duration: 1
          },
          {
            id: "gold10",
            name: "Midas Windfall (+10 Gold)!",
            icon: "💰",
            description: "Pandora overflowed with glittering nuggets! +10 Gold Nuggets added directly to your pouch!",
            action: "grant_gold",
            amount: 10
          },
          {
            id: "insta_win",
            name: "Divine Triumph (Instant Win Next Fight)!",
            icon: "👑",
            description: "Pandora bestows celestial power upon your weapons! In your very next combat encounter, you will score an INSTANT KNOCKOUT victory against your rival (-1 HP)!",
            action: "grant_combat_buff",
            buff: "instant_win"
          },
          {
            id: "insta_lose",
            name: "Doom Curse (Instant Lose Next Fight)!",
            icon: "💀",
            description: "A malevolent specter binds your equipment! In your very next combat encounter, your defenses will shatter and you will suffer an INSTANT LOSS (-1 HP)!",
            action: "grant_combat_curse",
            curse: "instant_lose"
          },
          {
            id: "reveal_all",
            name: "Omniscient Sight (Map Uncovered)!",
            icon: "☀️",
            description: "Radiant celestial light bursts from Pandora across the entire arena! Every single tile, resource forge, and secret on the map is now revealed face-up!",
            action: "reveal_all_tiles"
          },
          {
            id: "hide_all",
            name: "Shrouding Mists (Map Hidden Back)!",
            icon: "🌫️",
            description: "A dense supernatural fog rolls over the battlefield! All previously discovered tiles have been shrouded back face-down in mystery (❓)!",
            action: "hide_all_tiles"
          },
          {
            id: "swap",
            name: "Dimensional Warp!",
            icon: "🌌",
            description: "Spacetime fractured! You swapped positions across the battlefield with a random rival!",
            action: "swap_with_random_rival",
            fallbackAction: "grant_gold",
            fallbackAmount: 5
          }
        ]
      }
    ]
  },
  spawnPoints: [
    { q: -6, r: 6 },  // P1 South-West Citadel
    { q: 6, r: -6 },  // P2 North-East Citadel
    { q: 6, r: 0 },   // P3 East Keep
    { q: -6, r: 0 }   // P4 West Tower
  ],
  rules: {
    movement: {
      type: "dice_steps",
      allowPartialStepAndContinue: true,
      pickupsPerTurnLimit: 1,
      blockedTileTypes: ["mountain", "pond"]
    },
    fogOfWar: {
      enabled: true,
      defaultState: "hidden",
      alwaysVisibleTypes: ["mountain", "pond", "base", "jumphole"],
      revealOnVisit: true,
      hiddenTileDisplay: {
        icon: "❓",
        label: "",
        fill: "#0f172a"
      }
    },
    startingHp: 3,
    maxHp: 3,
    turnPhases: ["roll", "move", "action", "token", "end"],
    combat: {
      enabled: true,
      abilities: ["attack_phys", "attack_magic", "defend_phys", "defend_magic", "counter_phys", "counter_magic"],
      counterChain: true,
      resourcesOnly: true,
      mustStartWithAttack: true,
      noAttackPenaltyHp: 1,
      occupiedTileHarvestRule: "winner_only",
      instantResults: {
        instant_win: { outcome: "instant_win", damage: 1 },
        instant_lose: { outcome: "instant_lose", damage: 1 }
      }
    },
    winCondition: {
      type: "last_player_standing",
      description: "Knock out all rivals in martial combat! Last warrior with HP remaining wins!"
    }
  }
};

// PRESET 2: THE RULE-SHIFTER SAFARI (DCCS EXECUTIVE FUNCTION & BILINGUAL VOCABULARY ENGINE)
const RULE_SHIFTER_SAFARI_JSON = {
  meta: {
    id: "rule_shifter_safari",
    title: "🦁 The Rule-Shifter Safari",
    gameType: "dccs_safari",
    description: "Executive function & vocabulary training for young explorers! Help safari guides sort unambiguous item cards into storage chests before the countdown timer expires. Mid-session rule shifts train working memory, cognitive flexibility, and inhibitory control!",
    gridType: "square",
    squareSize: 94
  },
  board: {
    width: 5,
    height: 5,
    tiles: [
      // Row 0
      { x: 0, y: 0, type: "chest", chestId: "chest_1", label: "Chest 1", fill: "#991b1b", icon: "📦" },
      { x: 1, y: 0, type: "trail", label: "Savanna Trail", fill: "#1e293b", icon: "🐾" },
      { x: 2, y: 0, type: "landmark", label: "Lookout Hill", fill: "#334155", icon: "🔭" },
      { x: 3, y: 0, type: "trail", label: "Savanna Trail", fill: "#1e293b", icon: "🐾" },
      { x: 4, y: 0, type: "chest", chestId: "chest_2", label: "Chest 2", fill: "#1e40af", icon: "📦" },

      // Row 1
      { x: 0, y: 1, type: "trail", label: "Bush Track", fill: "#1e293b", icon: "🌾" },
      { x: 1, y: 1, type: "trail", label: "Acacia Path", fill: "#1e293b", icon: "🌴" },
      { x: 2, y: 1, type: "trail", label: "Ridge Way", fill: "#1e293b", icon: "🗺️" },
      { x: 3, y: 1, type: "trail", label: "Acacia Path", fill: "#1e293b", icon: "🌴" },
      { x: 4, y: 1, type: "trail", label: "Bush Track", fill: "#1e293b", icon: "🌾" },

      // Row 2
      { x: 0, y: 2, type: "landmark", label: "Hippo Oasis", fill: "#0369a1", icon: "🦛" },
      { x: 1, y: 2, type: "trail", label: "West Crossing", fill: "#1e293b", icon: "🌾" },
      { x: 2, y: 2, type: "rule_shift", label: "Guide Tower", fill: "#6b21a8", icon: "🔄", effects: [{ trigger: "on_land", action: "trigger_rule_shift", message: "Guide Tower reached! The sorting rule flips!" }] },
      { x: 3, y: 2, type: "trail", label: "East Crossing", fill: "#1e293b", icon: "🌾" },
      { x: 4, y: 2, type: "landmark", label: "Giraffe Grove", fill: "#15803d", icon: "🦒" },

      // Row 3
      { x: 0, y: 3, type: "trail", label: "Baobab Way", fill: "#1e293b", icon: "🌴" },
      { x: 1, y: 3, type: "trail", label: "Savanna Trail", fill: "#1e293b", icon: "🐾" },
      { x: 2, y: 3, type: "trail", label: "South Pass", fill: "#1e293b", icon: "🗺️" },
      { x: 3, y: 3, type: "trail", label: "Savanna Trail", fill: "#1e293b", icon: "🐾" },
      { x: 4, y: 3, type: "trail", label: "Baobab Way", fill: "#1e293b", icon: "🌴" },

      // Row 4
      { x: 0, y: 4, type: "chest", chestId: "chest_4", label: "Chest 4", fill: "#166534", icon: "📦" },
      { x: 1, y: 4, type: "trail", label: "Valley Path", fill: "#1e293b", icon: "🌾" },
      { x: 2, y: 4, type: "landmark", label: "Safari Camp", fill: "#7c2d12", icon: "⛺" },
      { x: 3, y: 4, type: "trail", label: "Valley Path", fill: "#1e293b", icon: "🌾" },
      { x: 4, y: 4, type: "chest", chestId: "chest_3", label: "Chest 3", fill: "#854d0e", icon: "📦" }
    ]
  },
  components: {
    dice: null,
    chests: [
      {
        id: "chest_1",
        colorKey: "red",
        colorName: "Red Chest (Rote Kiste)",
        categoryKey: "living",
        categoryName: "Living / Animals (Tiere)",
        colorBg: "#ef4444",
        catBg: "#059669",
        colorIcon: "🔴",
        catIcon: "🦁"
      },
      {
        id: "chest_2",
        colorKey: "blue",
        colorName: "Blue Chest (Blaue Kiste)",
        categoryKey: "vehicle",
        categoryName: "Vehicles (Fahrzeuge)",
        colorBg: "#3b82f6",
        catBg: "#0284c7",
        colorIcon: "🔵",
        catIcon: "🚗"
      },
      {
        id: "chest_3",
        colorKey: "yellow",
        colorName: "Yellow Chest (Gelbe Kiste)",
        categoryKey: "clothing",
        categoryName: "Clothing (Kleidung)",
        colorBg: "#eab308",
        catBg: "#d97706",
        colorIcon: "🟡",
        catIcon: "👕"
      },
      {
        id: "chest_4",
        colorKey: "green",
        colorName: "Green Chest (Grüne Kiste)",
        categoryKey: "food",
        categoryName: "Food (Essen)",
        colorBg: "#22c55e",
        catBg: "#16a34a",
        colorIcon: "🟢",
        catIcon: "🍎"
      }
    ],
    decks: [
      {
        id: "safari_sorting_deck",
        name: "Sorting Items Deck",
        cards: [
          { id: "c1", de: "Das rote Auto", en: "The red car", article: "das", color: "red", colorDe: "Rot", category: "vehicle", categoryDe: "Fahrzeuge", icon: "🚗", bg: "#ef4444" },
          { id: "c2", de: "Die blaue Mütze", en: "The blue cap", article: "die", color: "blue", colorDe: "Blau", category: "clothing", categoryDe: "Kleidung", icon: "🧢", bg: "#3b82f6" },
          { id: "c3", de: "Der grüne Frosch", en: "The green frog", article: "der", color: "green", colorDe: "Grün", category: "living", categoryDe: "Tiere", icon: "🐸", bg: "#22c55e" },
          { id: "c4", de: "Die gelbe Banane", en: "The yellow banana", article: "die", color: "yellow", colorDe: "Gelb", category: "food", categoryDe: "Essen", icon: "🍌", bg: "#eab308" },
          { id: "c5", de: "Der rote Apfel", en: "The red apple", article: "der", color: "red", colorDe: "Rot", category: "food", categoryDe: "Essen", icon: "🍎", bg: "#ef4444" },
          { id: "c6", de: "Das blaue Boot", en: "The blue boat", article: "das", color: "blue", colorDe: "Blau", category: "vehicle", categoryDe: "Fahrzeuge", icon: "⛵", bg: "#3b82f6" },
          { id: "c7", de: "Der gelbe Löwe", en: "The yellow lion", article: "der", color: "yellow", colorDe: "Gelb", category: "living", categoryDe: "Tiere", icon: "🦁", bg: "#eab308" },
          { id: "c8", de: "Die grüne Hose", en: "The green pants", article: "die", color: "green", colorDe: "Grün", category: "clothing", categoryDe: "Kleidung", icon: "👖", bg: "#22c55e" },
          { id: "c9", de: "Der rote Vogel", en: "The red bird", article: "der", color: "red", colorDe: "Rot", category: "living", categoryDe: "Tiere", icon: "🦜", bg: "#ef4444" },
          { id: "c10", de: "Der blaue Fisch", en: "The blue fish", article: "der", color: "blue", colorDe: "Blau", category: "living", categoryDe: "Tiere", icon: "🐟", bg: "#3b82f6" },
          { id: "c11", de: "Die gelbe Jacke", en: "The yellow jacket", article: "die", color: "yellow", colorDe: "Gelb", category: "clothing", categoryDe: "Kleidung", icon: "🧥", bg: "#eab308" },
          { id: "c12", de: "Der grüne Traktor", en: "The green tractor", article: "der", color: "green", colorDe: "Grün", category: "vehicle", categoryDe: "Fahrzeuge", icon: "🚜", bg: "#22c55e" },
          { id: "c13", de: "Das rote T-Shirt", en: "The red shirt", article: "das", color: "red", colorDe: "Rot", category: "clothing", categoryDe: "Kleidung", icon: "👕", bg: "#ef4444" },
          { id: "c14", de: "Die blaue Beere", en: "The blue berry", article: "die", color: "blue", colorDe: "Blau", category: "food", categoryDe: "Essen", icon: "🫐", bg: "#3b82f6" },
          { id: "c15", de: "Das gelbe Flugzeug", en: "The yellow airplane", article: "das", color: "yellow", colorDe: "Gelb", category: "vehicle", categoryDe: "Fahrzeuge", icon: "✈️", bg: "#eab308" },
          { id: "c16", de: "Die grüne Birne", en: "The green pear", article: "die", color: "green", colorDe: "Grün", category: "food", categoryDe: "Essen", icon: "🍐", bg: "#22c55e" }
        ]
      }
    ]
  },
  spawnPoints: [
    { x: 2, y: 3 },
    { x: 2, y: 1 },
    { x: 1, y: 2 },
    { x: 3, y: 2 }
  ],
  rules: {
    movement: "fixed_steps",
    fixedSteps: 1,
    turnPhases: ["action", "end"],
    targetMinutes: 10,
    dccsRules: ["color", "category"],
    initialRule: "color",
    autoShiftThreshold: 6,
    winCondition: {
      type: "sort_all_cards",
      description: "Cooperate to correctly sort all 16 item cards into chests before time runs out!"
    }
  }
};

// PRESET 3: CARD-DRIVEN DUNGEON BOARD (CARDS INSTEAD OF DICE)
const CARD_DUNGEON_JSON = {
  meta: {
    id: "card_dungeon",
    title: "Dungeon Tactics: Card Quest",
    description: "Square grid dungeon with NO dice! Draw movement cards each turn, dodge traps, loot keys, and reach the Portal!",
    gridType: "square",
    squareSize: 64
  },
  board: {
    width: 6,
    height: 6,
    tiles: [
      { x: 0, y: 0, type: "room", label: "Start", fill: "#2c3e50", icon: "🏁" },
      { x: 1, y: 0, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },
      { x: 2, y: 0, type: "wall", label: "Wall", fill: "#1a1f26", icon: "🧱", blocksMovement: true },
      { x: 3, y: 0, type: "floor", label: "Armory", fill: "#34495e", icon: "🗡️", tokens: ["potion"] },
      { x: 4, y: 0, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },
      { x: 5, y: 0, type: "portal", label: "Portal", fill: "#8e44ad", icon: "🌀", effects: [{ trigger: "on_land", action: "win_if_has_item", item: "key" }] },

      { x: 0, y: 1, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },
      { x: 1, y: 1, type: "trap", label: "Spikes", fill: "#7f1d1d", icon: "⚠️", effects: [{ trigger: "on_land", action: "penalty_move", steps: -1, message: "Ouch! Spring trap hurled you back 1 square!" }] },
      { x: 2, y: 1, type: "wall", label: "Wall", fill: "#1a1f26", icon: "🧱", blocksMovement: true },
      { x: 3, y: 1, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },
      { x: 4, y: 1, type: "wall", label: "Wall", fill: "#1a1f26", icon: "🧱", blocksMovement: true },
      { x: 5, y: 1, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },

      { x: 0, y: 2, type: "chest", label: "Loot Chest", fill: "#b7791f", icon: "📦", tokens: ["gold"], effects: [{ trigger: "on_land", action: "pickup_tokens" }] },
      { x: 1, y: 2, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },
      { x: 2, y: 2, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },
      { x: 3, y: 2, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },
      { x: 4, y: 2, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },
      { x: 5, y: 2, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },

      { x: 0, y: 3, type: "wall", label: "Wall", fill: "#1a1f26", icon: "🧱", blocksMovement: true },
      { x: 1, y: 3, type: "wall", label: "Wall", fill: "#1a1f26", icon: "🧱", blocksMovement: true },
      { x: 2, y: 3, type: "wall", label: "Wall", fill: "#1a1f26", icon: "🧱", blocksMovement: true },
      { x: 3, y: 3, type: "floor", label: "Chamber", fill: "#34495e", icon: "🕯️" },
      { x: 4, y: 3, type: "trap", label: "Spikes", fill: "#7f1d1d", icon: "⚠️", effects: [{ trigger: "on_land", action: "penalty_move", steps: -1 }] },
      { x: 5, y: 3, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },

      { x: 0, y: 4, type: "floor", label: "Crypt", fill: "#34495e", icon: "" },
      { x: 1, y: 4, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },
      { x: 2, y: 4, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },
      { x: 3, y: 4, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },
      { x: 4, y: 4, type: "wall", label: "Wall", fill: "#1a1f26", icon: "🧱", blocksMovement: true },
      { x: 5, y: 4, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },

      { x: 0, y: 5, type: "key_vault", label: "Key Vault", fill: "#92400e", icon: "🗝️", tokens: ["key"], effects: [{ trigger: "on_land", action: "pickup_tokens", message: "You grabbed the Dungeon Key! Now reach the Portal!" }] },
      { x: 1, y: 5, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },
      { x: 2, y: 5, type: "chest", label: "Loot Chest", fill: "#b7791f", icon: "📦", tokens: ["gold", "potion"] },
      { x: 3, y: 5, type: "wall", label: "Wall", fill: "#1a1f26", icon: "🧱", blocksMovement: true },
      { x: 4, y: 5, type: "floor", label: "Hallway", fill: "#34495e", icon: "" },
      { x: 5, y: 5, type: "floor", label: "Hallway", fill: "#34495e", icon: "" }
    ]
  },
  components: {
    dice: null,
    tokens: {
      key: { name: "Dungeon Key", icon: "🗝️", scoreValue: 10, description: "Required key to unlock the Portal and escape." },
      gold: { name: "Gold Coins", icon: "🪙", scoreValue: 2, usable: true, description: "Spend 2 Gold Coins to draw an extra tactic card.", effect: { action: "draw_card_with_cost", cost: 2, deck: "movement_cards" } },
      potion: { name: "Speed Potion", icon: "🧪", scoreValue: 1, usable: true, description: "Drink potion for +2 extra steps this turn.", effect: { action: "grant_extra_steps", steps: 2 } }
    },
    decks: [
      {
        id: "movement_cards",
        name: "Tactical Movement Deck",
        isMovementDeck: true,
        cards: [
          { id: "m_scout", name: "Scout Advance", icon: "👟", description: "Step 1 square forward.", movementSteps: 1 },
          { id: "m_dash", name: "Shadow Dash", icon: "💨", description: "Dash 2 squares ahead.", movementSteps: 2 },
          { id: "m_sprint", name: "Heroic Sprint", icon: "🏃", description: "Sprint 3 squares across rooms.", movementSteps: 3 },
          { id: "m_leap", name: "Acrobatic Leap", icon: "🦘", description: "Fast movement 3 squares.", movementSteps: 3 },
          { id: "m_guard", name: "Guard & March", icon: "🛡️", description: "Move 1 square and gain 1 Gold Coin.", movementSteps: 1, effect: { action: "modify_resource", resources: { gold: 1 } } }
        ]
      }
    ]
  },
  spawnPoints: [
    { x: 0, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 0 },
    { x: 1, y: 1 }
  ],
  rules: {
    movement: "card_draw",
    startingHp: 3,
    maxHp: 3,
    turnPhases: ["draw", "move", "action", "token", "end"],
    winCondition: {
      type: "reach_tile_with_token",
      tileType: "portal",
      requiredToken: "key",
      description: "Find the Dungeon Key (🗝️) in the Vault and reach the Portal (🌀) to escape!"
    }
  }
};

// PRESET 4: GRASSHOPPER HILL (HOPPING GRASSHOPPER RACE WITH ROTATING SUNFLOWER DIAL & TRAPDOORS)
const GRASSHOPPER_HILL_JSON = {
  meta: {
    id: "grasshopper_hill",
    title: "🦗 Grasshopper Hill: Meadow Race",
    description: "Race your grasshoppers from outside the meadow up the spiral green hill to the Giant Golden Sunflower! No two grasshoppers can share a circle — if a spot is taken, you leapfrog over to the next free circle! When the Sunflower Dial spins, secret burrows open beneath the hill: land on an open hole or get caught when one opens and PLOPP — you fall through! First grasshopper to reach the Golden Sunflower wins!",
    gridType: "track",
    trackType: "spiral",
    pawnsPerPlayer: 3
  },
  board: {
    tiles: [
      { stepIndex: 0, x: -240, y: 180, label: "Meadow Entry", type: "path", fill: "#15803d", icon: "🌱" },
      { stepIndex: 1, x: -175, y: 205, label: "Burrow 2", type: "hole", isHole: true, fill: "#166534", icon: "🌿" },
      { stepIndex: 2, x: -110, y: 220, label: "Mushroom", type: "jump", jumpSteps: 2, fill: "#b45309", icon: "🍄" },
      { stepIndex: 3, x: -40, y: 225, label: "Burrow 4", type: "hole", isHole: true, fill: "#166534", icon: "🌿" },
      { stepIndex: 4, x: 30, y: 220, label: "Burrow 5", type: "hole", isHole: true, fill: "#166534", icon: "🌿" },
      { stepIndex: 5, x: 100, y: 205, label: "Mud Slide", type: "slide", slideSteps: 2, fill: "#7c2d12", icon: "🍌" },
      { stepIndex: 6, x: 170, y: 175, label: "Burrow 7", type: "hole", isHole: true, fill: "#166534", icon: "🌿" },
      { stepIndex: 7, x: 230, y: 135, label: "Safe Stone", type: "safe", fill: "#334155", icon: "🛡️" },
      { stepIndex: 8, x: 260, y: 75, label: "Burrow 9", type: "hole", isHole: true, fill: "#166534", icon: "🌿" },
      { stepIndex: 9, x: 260, y: 5, label: "Mushroom", type: "jump", jumpSteps: 2, fill: "#b45309", icon: "🍄" },
      { stepIndex: 10, x: 235, y: -65, label: "Burrow 11", type: "hole", isHole: true, fill: "#166534", icon: "🌿" },
      { stepIndex: 11, x: 185, y: -125, label: "Safe Stone", type: "safe", fill: "#334155", icon: "🛡️" },
      { stepIndex: 12, x: 115, y: -175, label: "Burrow 13", type: "hole", isHole: true, fill: "#166534", icon: "🌿" },
      { stepIndex: 13, x: 35, y: -205, label: "Mud Slide", type: "slide", slideSteps: 2, fill: "#7c2d12", icon: "🍌" },
      { stepIndex: 14, x: -45, y: -205, label: "Burrow 15", type: "hole", isHole: true, fill: "#166534", icon: "🌿" },
      { stepIndex: 15, x: -125, y: -175, label: "Dial Gear", type: "dial_spin", triggerDial: true, fill: "#6b21a8", icon: "🔄" },
      { stepIndex: 16, x: -195, y: -125, label: "Burrow 17", type: "hole", isHole: true, fill: "#166534", icon: "🌿" },
      { stepIndex: 17, x: -235, y: -55, label: "Mushroom", type: "jump", jumpSteps: 2, fill: "#b45309", icon: "🍄" },
      { stepIndex: 18, x: -225, y: 20, label: "Burrow 19", type: "hole", isHole: true, fill: "#166534", icon: "🌿" },
      { stepIndex: 19, x: -180, y: 90, label: "Safe Stone", type: "safe", fill: "#334155", icon: "🛡️" },
      { stepIndex: 20, x: -110, y: 125, label: "Burrow 21", type: "hole", isHole: true, fill: "#166534", icon: "🌿" },
      { stepIndex: 21, x: -35, y: 140, label: "Mud Slide", type: "slide", slideSteps: 2, fill: "#7c2d12", icon: "🍌" },
      { stepIndex: 22, x: 40, y: 125, label: "Burrow 23", type: "hole", isHole: true, fill: "#166534", icon: "🌿" },
      { stepIndex: 23, x: 105, y: 90, label: "Peak Step", type: "path", fill: "#15803d", icon: "🌿" },
      { stepIndex: 24, x: 0, y: -95, label: "Golden Sunflower", type: "finish", fill: "#f59e0b", icon: "🌻" }
    ],
    dial: {
      id: "sunflower_dial",
      label: "Giant Sunflower Dial",
      icon: "🌻",
      cx: 0,
      cy: -10,
      radius: 46,
      currentStep: 0,
      states: [
        { name: "Phase I (North Burrows)", openHoles: [3, 10, 18], message: "🌻 CLICK-CLACK! Secret burrows opened under circles 4, 11, and 19!" },
        { name: "Phase II (East Burrows)", openHoles: [6, 14, 22], message: "🌻 CLICK-CLACK! Secret burrows opened under circles 7, 15, and 23!" },
        { name: "Phase III (South Burrows)", openHoles: [1, 8, 16], message: "🌻 CLICK-CLACK! Secret burrows opened under circles 2, 9, and 17!" },
        { name: "Phase IV (Summit Burrows)", openHoles: [4, 12, 20], message: "🌻 CLICK-CLACK! Secret burrows opened under circles 5, 13, and 21!" }
      ]
    }
  },
  components: {
    dice: {
      sides: 6,
      count: 1,
      faces: [1, 2, 3, 4, "🌻", "🌻"]
    },
    decks: [
      {
        id: "hopper_cards",
        name: "Grasshopper Card Deck",
        isMovementDeck: true,
        cards: [
          { id: "hop_1", name: "Hop 1 Circle 🦗", icon: "🦗", movementSteps: 1, description: "Hop 1 circle up the hill (leapfrog over occupied circles)." },
          { id: "hop_1_b", name: "Hop 1 Circle 🦗", icon: "🦗", movementSteps: 1, description: "Hop 1 circle up the hill (leapfrog over occupied circles)." },
          { id: "hop_2", name: "Hop 2 Circles 🦗🦗", icon: "🦗🦗", movementSteps: 2, description: "Hop 2 circles up the hill (leapfrog over occupied circles)." },
          { id: "hop_2_b", name: "Hop 2 Circles 🦗🦗", icon: "🦗🦗", movementSteps: 2, description: "Hop 2 circles up the hill (leapfrog over occupied circles)." },
          { id: "hop_3", name: "Hop 3 Circles 🦗🦗🦗", icon: "🦗🦗🦗", movementSteps: 3, description: "Hop 3 circles up the hill (leapfrog over occupied circles)." },
          { id: "sunflower_turn", name: "CLICK-CLACK! Spin Sunflower 🌻", icon: "🌻", movementSteps: 0, dialTurn: true, description: "Spin the Giant Sunflower! Secret burrows open and close!" },
          { id: "sunflower_turn_b", name: "CLICK-CLACK! Spin Sunflower 🌻", icon: "🌻", movementSteps: 0, dialTurn: true, description: "Spin the Giant Sunflower! Secret burrows open and close!" }
        ]
      }
    ]
  },
  rules: {
    movement: "card_draw",
    startsOffBoard: true,
    hopOverOccupied: true,
    turnPhases: ["draw", "move", "action", "end"],
    winCondition: {
      type: "reach_finish_first",
      target: 24,
      description: "First grasshopper to reach the Golden Sunflower wins the meadow race!"
    }
  }
};

// PRESET 5: WATER LEAVES & SHIFTING BRIDGES (DYNAMIC BRIDGES, POND HAZARDS & WATER WHEEL DIAL)
const WATER_LEAVES_BRIDGES_JSON = {
  meta: {
    id: "water_leaves_bridges",
    title: "🐸 Water Leaves & Shifting Bridges",
    description: "Cross the shimmering lotus pond along floating water leaves! Dynamic wooden bridges span the deep river channels. The Water Wheel Dial sequence raises and lowers bridges: if a bridge retracts while you are on it or you land in water, SPLASH – into the pond you go! First frog to reach the Lotus Sanctuary wins!",
    gridType: "track",
    trackType: "winding",
    pawnsPerPlayer: 2
  },
  board: {
    tiles: [
      { stepIndex: 0, x: -300, y: 130, label: "West Shore", type: "start", fill: "#065f46", icon: "🌿" },
      { stepIndex: 1, x: -260, y: 80, label: "Water Leaf 1", fill: "#047857", icon: "🪷" },
      { stepIndex: 2, x: -225, y: 25, label: "Frog Leap", type: "jump", jumpSteps: 3, fill: "#059669", icon: "🦘" },
      { stepIndex: 3, x: -210, y: -35, label: "Sunken Leaf", type: "hole", isHole: true, fill: "#0f766e", icon: "💦" },
      { stepIndex: 4, x: -225, y: -95, label: "Water Leaf 4", fill: "#047857", icon: "🪷" },
      { stepIndex: 5, x: -195, y: -155, label: "West Pier", type: "bridge_entry", bridgeId: "bridge_a", fill: "#78350f", icon: "🪵" },
      { stepIndex: 6, x: -105, y: -155, label: "Island Pier", type: "bridge_exit", bridgeId: "bridge_a", fill: "#78350f", icon: "🪵" },
      { stepIndex: 7, x: -75, y: -95, label: "Island Shore", fill: "#15803d", icon: "🌿" },
      { stepIndex: 8, x: -85, y: -25, label: "Water Wheel", type: "dial_spin", triggerDial: true, fill: "#0369a1", icon: "🔄" },
      { stepIndex: 9, x: -55, y: 45, label: "Water Leaf 9", fill: "#047857", icon: "🪷" },
      { stepIndex: 10, x: -15, y: 105, label: "Whirlpool", type: "slide", slideSteps: 2, fill: "#0284c7", icon: "🌀" },
      { stepIndex: 11, x: 45, y: 115, label: "Sunken Leaf", type: "hole", isHole: true, fill: "#0f766e", icon: "💦" },
      { stepIndex: 12, x: 95, y: 75, label: "Frog Leap", type: "jump", jumpSteps: 3, fill: "#059669", icon: "🦘" },
      { stepIndex: 13, x: 95, y: 5, label: "Water Leaf 13", fill: "#047857", icon: "🪷" },
      { stepIndex: 14, x: 75, y: -65, label: "Mid Pier", type: "bridge_entry", bridgeId: "bridge_b", fill: "#78350f", icon: "🪵" },
      { stepIndex: 15, x: 155, y: -65, label: "East Pier", type: "bridge_exit", bridgeId: "bridge_b", fill: "#78350f", icon: "🪵" },
      { stepIndex: 16, x: 185, y: -15, label: "Water Leaf 16", fill: "#047857", icon: "🪷" },
      { stepIndex: 17, x: 205, y: 45, label: "Whirlpool", type: "slide", slideSteps: 2, fill: "#0284c7", icon: "🌀" },
      { stepIndex: 18, x: 235, y: 95, label: "Water Leaf 18", fill: "#047857", icon: "🪷" },
      { stepIndex: 19, x: 265, y: 35, label: "Sunken Leaf", type: "hole", isHole: true, fill: "#0f766e", icon: "💦" },
      { stepIndex: 20, x: 275, y: -25, label: "Water Leaf 20", fill: "#047857", icon: "🪷" },
      { stepIndex: 21, x: 255, y: -85, label: "Shore Path", fill: "#065f46", icon: "🌿" },
      { stepIndex: 22, x: 225, y: -145, label: "Lotus Gate", fill: "#065f46", icon: "⛩️" },
      { stepIndex: 23, x: 165, y: -185, label: "Lotus Shrine", type: "finish", fill: "#ec4899", icon: "🪷" }
    ],
    bridges: [
      { id: "bridge_a", name: "Leaf Walkway", fromStep: 5, toStep: 6, x1: -195, y1: -155, x2: -105, y2: -155, active: true, color: "#854d0e" },
      { id: "bridge_b", name: "Bamboo Bridge", fromStep: 14, toStep: 15, x1: 75, y1: -65, x2: 155, y2: -65, active: false, color: "#a16207" }
    ],
    dial: {
      id: "water_wheel",
      label: "Water Wheel Dial",
      icon: "🌊",
      cx: 0,
      cy: -80,
      radius: 44,
      currentStep: 0,
      states: [
        { name: "Flow I (Leaf Walkway Open)", activeBridges: ["bridge_a"], openHoles: [11], message: "🌊 The water wheel turns! Leaf Walkway is EXTENDED. Bamboo Bridge is RETRACTED!" },
        { name: "Flow II (Bamboo Bridge Open)", activeBridges: ["bridge_b"], openHoles: [3], message: "🌊 The water wheel turns! Bamboo Bridge is EXTENDED. Leaf Walkway is RETRACTED!" },
        { name: "Flow III (High Tide - Both Open)", activeBridges: ["bridge_a", "bridge_b"], openHoles: [], message: "🌊 High Tide! Both bridges are EXTENDED and safe to cross!" },
        { name: "Flow IV (Flood - Both Retracted)", activeBridges: [], openHoles: [11, 19], message: "🌊 Torrential Flood! Both bridges are RETRACTED! Sinking whirlpools appear!" }
      ]
    }
  },
  components: {
    dice: {
      sides: 6,
      count: 1,
      faces: [1, 2, 3, 4, "🌊", "🌉"]
    },
    decks: [
      {
        id: "pond_cards",
        name: "Pond Navigation Deck",
        isMovementDeck: true,
        cards: [
          { id: "leap_1", name: "Paddle 1 Leaf 🐸", icon: "🐸", movementSteps: 1, description: "Advance 1 water leaf forward." },
          { id: "leap_2", name: "Hop 2 Leaves 🐸🐸", icon: "🐸🐸", movementSteps: 2, description: "Hop 2 water leaves forward." },
          { id: "leap_3", name: "Frog Leap 3 Leaves 🦘", icon: "🦘", movementSteps: 3, description: "Leap 3 water leaves across the pond!" },
          { id: "water_spin", name: "Spin Water Wheel 🌊", icon: "🌊", movementSteps: 0, dialTurn: true, description: "Rotate the water wheel dial! Bridges extend or retract!" }
        ]
      }
    ]
  },
  rules: {
    movement: "card_draw",
    turnPhases: ["draw", "move", "action", "end"],
    winCondition: {
      type: "reach_finish_first",
      target: 23,
      description: "First frog to reach the Lotus Shrine (Step 24) wins!"
    }
  }
};

// PRESET 6: NEBULA NEIGHBORS (DOUBLE-SIDED CARD DRAFTING & DOMINION MAJORITIES)
const NEBULA_NEIGHBORS_JSON = {
  meta: {
    id: "nebula_neighbors",
    title: "🛸 Nebula Neighbors",
    description: "Draft strange alien species from shifting double-sided space decks! Build your personal scoring stack, bury cards to deny your rival, and watch out for ☄️ Space Junk penalties. Whoever dominates the most alien families claims Galactic Dominion!",
    gridType: "card_stack",
    trackType: "drafting",
    pawnsPerPlayer: 0
  },
  board: {
    piles: [
      {
        pileId: "deck_left",
        name: "Sector Alpha",
        icon: "🌌",
        cardCount: 20
      },
      {
        pileId: "deck_right",
        name: "Sector Beta",
        icon: "🌀",
        cardCount: 20
      }
    ],
    trophies: [
      { family: "alien_green", icon: "👽", name: "Green Martian Dominion" },
      { family: "alien_pixel", icon: "👾", name: "Pixel Invader Dominion" },
      { family: "robot", icon: "🤖", name: "Scrap Bot Dominion" },
      { family: "ufo", icon: "🛸", name: "Saucer Scout Dominion" }
    ]
  },
  components: {
    decks: [
      {
        id: "nebula_cards",
        name: "Nebula Double-Sided Deck",
        isDoubleSided: true,
        cards: [
          { id: "card_01", front: { type: "alien", family: "alien_green", icon: "👽", name: "Green Scout" }, back: { type: "hazard", icon: "☄️", name: "Asteroid Chunk" } },
          { id: "card_02", front: { type: "alien", family: "alien_green", icon: "👽", name: "Green Diplomat" }, back: { type: "hazard", icon: "☄️", name: "Cosmic Trash" } },
          { id: "card_03", front: { type: "alien", family: "alien_green", icon: "👽", name: "Green Botanist" }, back: { type: "hazard", icon: "☄️", name: "Derelict Satellite" } },
          { id: "card_04", front: { type: "alien", family: "alien_green", icon: "👽", name: "Green Elder" }, back: { type: "hazard", icon: "☄️", name: "Space Debris" } },
          { id: "card_05", front: { type: "alien", family: "alien_green", icon: "👽", name: "Green Pilot" }, back: { type: "hazard", icon: "☄️", name: "Broken Solar Panel" } },

          { id: "card_06", front: { type: "alien", family: "alien_pixel", icon: "👾", name: "Pixel Glitcher" }, back: { type: "hazard", icon: "☄️", name: "Comet Tail" } },
          { id: "card_07", front: { type: "alien", family: "alien_pixel", icon: "👾", name: "8-Bit Bug" }, back: { type: "hazard", icon: "☄️", name: "Warp Fragment" } },
          { id: "card_08", front: { type: "alien", family: "alien_pixel", icon: "👾", name: "Retro Sprite" }, back: { type: "hazard", icon: "☄️", name: "Plasma Slag" } },
          { id: "card_09", front: { type: "alien", family: "alien_pixel", icon: "👾", name: "Arcade Fiend" }, back: { type: "hazard", icon: "☄️", name: "Shattered Hull" } },
          { id: "card_10", front: { type: "alien", family: "alien_pixel", icon: "👾", name: "Voxel Beast" }, back: { type: "hazard", icon: "☄️", name: "Asteroid Rock" } },

          { id: "card_11", front: { type: "alien", family: "robot", icon: "🤖", name: "Scrap Bot" }, back: { type: "hazard", icon: "☄️", name: "Dead Rocket Booster" } },
          { id: "card_12", front: { type: "alien", family: "robot", icon: "🤖", name: "Gear Mech" }, back: { type: "hazard", icon: "☄️", name: "Radioactive Scrap" } },
          { id: "card_13", front: { type: "alien", family: "robot", icon: "🤖", name: "Sentry Unit" }, back: { type: "hazard", icon: "☄️", name: "Loose Fuel Cell" } },
          { id: "card_14", front: { type: "alien", family: "robot", icon: "🤖", name: "Cyber Drone" }, back: { type: "hazard", icon: "☄️", name: "Ion Static" } },
          { id: "card_15", front: { type: "alien", family: "robot", icon: "🤖", name: "Fabricator 9" }, back: { type: "hazard", icon: "☄️", name: "Stray Bolt Cluster" } },

          { id: "card_16", front: { type: "alien", family: "ufo", icon: "🛸", name: "Saucer Scout" }, back: { type: "hazard", icon: "☄️", name: "Micro-Meteorite" } },
          { id: "card_17", front: { type: "alien", family: "ufo", icon: "🛸", name: "Beam Cruiser" }, back: { type: "hazard", icon: "☄️", name: "Floating Shrapnel" } },
          { id: "card_18", front: { type: "alien", family: "ufo", icon: "🛸", name: "Mothership Pod" }, back: { type: "hazard", icon: "☄️", name: "Burned Circuit" } },
          { id: "card_19", front: { type: "alien", family: "ufo", icon: "🛸", name: "Vortex Skiff" }, back: { type: "hazard", icon: "☄️", name: "Orbital Wreckage" } },
          { id: "card_20", front: { type: "alien", family: "ufo", icon: "🛸", name: "Starlight Disc" }, back: { type: "hazard", icon: "☄️", name: "Dust Cloud" } },

          { id: "card_21", front: { type: "alien", family: "alien_green", icon: "👽", name: "Martian Commander" }, back: { type: "alien", family: "alien_pixel", icon: "👾", name: "Pixel Raider" } },
          { id: "card_22", front: { type: "alien", family: "alien_green", icon: "👽", name: "Martian Spy" }, back: { type: "alien", family: "alien_pixel", icon: "👾", name: "Pixel Infiltrator" } },
          { id: "card_23", front: { type: "alien", family: "alien_green", icon: "👽", name: "Martian Shaman" }, back: { type: "alien", family: "robot", icon: "🤖", name: "Iron Tinker" } },
          { id: "card_24", front: { type: "alien", family: "alien_green", icon: "👽", name: "Martian Guard" }, back: { type: "alien", family: "robot", icon: "🤖", name: "Steel Bastion" } },
          { id: "card_25", front: { type: "alien", family: "alien_green", icon: "👽", name: "Martian Navigator" }, back: { type: "alien", family: "ufo", icon: "🛸", name: "Fleet Escort" } },
          { id: "card_26", front: { type: "alien", family: "alien_green", icon: "👽", name: "Martian Explorer" }, back: { type: "alien", family: "ufo", icon: "🛸", name: "Planetary Surveyor" } },

          { id: "card_27", front: { type: "alien", family: "alien_pixel", icon: "👾", name: "Pixel Boss" }, back: { type: "alien", family: "robot", icon: "🤖", name: "Nano Assembler" } },
          { id: "card_28", front: { type: "alien", family: "alien_pixel", icon: "👾", name: "Pixel Shifter" }, back: { type: "alien", family: "robot", icon: "🤖", name: "Logic Core" } },
          { id: "card_29", front: { type: "alien", family: "alien_pixel", icon: "👾", name: "Pixel Phantom" }, back: { type: "alien", family: "ufo", icon: "🛸", name: "Ghost Saucer" } },
          { id: "card_30", front: { type: "alien", family: "alien_pixel", icon: "👾", name: "Chiptune Hacker" }, back: { type: "alien", family: "ufo", icon: "🛸", name: "Abduction Ray" } },

          { id: "card_31", front: { type: "alien", family: "robot", icon: "🤖", name: "Quantum Automaton" }, back: { type: "alien", family: "ufo", icon: "🛸", name: "Warp Carrier" } },
          { id: "card_32", front: { type: "alien", family: "robot", icon: "🤖", name: "Titan Hauler" }, back: { type: "alien", family: "ufo", icon: "🛸", name: "Orbital Frigate" } },
          { id: "card_33", front: { type: "alien", family: "robot", icon: "🤖", name: "Sub-Routine Unit" }, back: { type: "alien", family: "alien_green", icon: "👽", name: "Martian Medic" } },
          { id: "card_34", front: { type: "alien", family: "ufo", icon: "🛸", name: "Deep Space Probe" }, back: { type: "alien", family: "alien_pixel", icon: "👾", name: "Bit Golem" } },
          { id: "card_35", front: { type: "alien", family: "alien_pixel", icon: "👾", name: "Neon Marauder" }, back: { type: "alien", family: "alien_green", icon: "👽", name: "Martian Archer" } },
          { id: "card_36", front: { type: "alien", family: "ufo", icon: "🛸", name: "Cosmic Skimmer" }, back: { type: "alien", family: "robot", icon: "🤖", name: "Repair Bot" } },

          { id: "card_37", front: { type: "alien", family: "alien_green", icon: "👽", name: "Prime Martian" }, back: { type: "alien", family: "alien_green", icon: "👽", name: "Royal Martian" } },
          { id: "card_38", front: { type: "alien", family: "alien_pixel", icon: "👾", name: "Mega Pixel" }, back: { type: "alien", family: "alien_pixel", icon: "👾", name: "Ultra Sprite" } },
          { id: "card_39", front: { type: "alien", family: "robot", icon: "🤖", name: "Omni Android" }, back: { type: "alien", family: "robot", icon: "🤖", name: "Colossus Bot" } },
          { id: "card_40", front: { type: "alien", family: "ufo", icon: "🛸", name: "Flagship Dreadnought" }, back: { type: "alien", family: "ufo", icon: "🛸", name: "Apex Saucer" } }
        ]
      }
    ]
  },
  rules: {
    movement: "double_sided_draft",
    turnPhases: [
      "choose_pile",
      "inspect_both_sides",
      "place_on_stack_or_target_opponent"
    ],
    winCondition: {
      type: "most_trophies_after_deck_exhaustion",
      description: "Game ends instantly when a draw pile runs out. Sort stacks by family, award trophies for majorities, and subtract penalties for Space Junk!"
    }
  }
};

export class TcBoardGame extends LitElement {
  static properties = {
    gameStarted: { type: Boolean, state: true },
    selectedPresetId: { type: String, state: true },
    playerCount: { type: Number, state: true },
    setupPlayers: { type: Array, state: true },
    gameConfig: { type: Object, state: true },
    activePlayerIndex: { type: Number, state: true },
    turnPhase: { type: String, state: true }, // "roll" | "draw" | "move" | "action"
    diceValue: { type: Number, state: true },
    diceRolling: { type: Boolean, state: true },
    drawnMovementCard: { type: Object, state: true },
    currentBattle: { type: Object, state: true },
    validMoves: { type: Array, state: true },
    selectedTile: { type: Object, state: true },
    logMessages: { type: Array, state: true },
    winner: { type: Object, state: true },
    passTurnModal: { type: Boolean, state: true },
    tokenModalOpen: { type: Boolean, state: true },
    marketModalOpen: { type: Boolean, state: true },
    pandoraModal: { type: Object, state: true },
    frozenModalPlayer: { type: String, state: true },
    safariActiveRule: { type: String, state: true },
    safariActiveCard: { type: Object, state: true },
    safariDeck: { type: Array, state: true },
    safariChests: { type: Object, state: true },
    safariSortedCards: { type: Array, state: true },
    safariTimeRemaining: { type: Number, state: true },
    safariTimeTotal: { type: Number, state: true },
    safariTimerRunning: { type: Boolean, state: true },
    safariMistakes: { type: Number, state: true },
    safariStreak: { type: Number, state: true },
    safariRuleShiftCount: { type: Number, state: true },
    safariShiftModal: { type: Object, state: true },
    safariFeedbackModal: { type: Object, state: true },
    safariVictoryModal: { type: Object, state: true },
    safariTargetMinutes: { type: Number, state: true },
    dialRotation: { type: Number, state: true },
    dialStep: { type: Number, state: true },
    jumpHoles: { type: Array, state: true },
    remainingSteps: { type: Number, state: true },
    hasPickedThisTurn: { type: Boolean, state: true },
    openHoles: { type: Array, state: true },
    activeBridges: { type: Array, state: true },
    selectedPawnIndex: { type: Number, state: true },
    isHopping: { type: Boolean, state: true },
    hoppingPawnId: { type: String, state: true },
    fallingPawnId: { type: String, state: true },
    pan: { x: 0, y: 0 },
    zoom: { type: Number, state: true },
    activeTab: { type: String, state: true }, // "game" | "cards" | "json"
    jsonEditorText: { type: String, state: true },
    jsonError: { type: String, state: true },
    nebulaPiles: { type: Object, state: true },
    nebulaStacks: { type: Object, state: true },
    nebulaInspectingCard: { type: Object, state: true },
    nebulaInspectingPile: { type: String, state: true },
    nebulaCardFlipped: { type: Boolean, state: true },
    nebulaScoringRevealed: { type: Object, state: true },
    nebulaEndPhase: { type: String, state: true },
    nebulaAnimFamilyIndex: { type: Number, state: true },
    nebulaAnimCountP1: { type: Number, state: true },
    nebulaAnimCountP2: { type: Number, state: true },
    nebulaAwardedTrophies: { type: Object, state: true },
    pluginPresets: { type: Object, state: true },
    pluginState: { type: Object, state: true },
    pluginUi: { type: Object, state: true }
  };

  // Append the declarative-game styles without touching the big classic stylesheet below.
  static finalizeStyles(styles) {
    return super.finalizeStyles([styles, PLUGIN_STYLES]);
  }

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      height: 100dvh;
      background: #0f141c;
      color: #e2e8f0;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      overflow: hidden;
      box-sizing: border-box;
      touch-action: manipulation;
    }

    /* TOP HEADER */
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 12px;
      background: #161c26;
      border-bottom: 1px solid #232d3d;
      z-index: 10;
      gap: 8px;
      flex-shrink: 0;
    }

    .title-group {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }

    .logo-badge {
      font-size: 18px;
    }

    .game-title {
      font-weight: 800;
      font-size: 14px;
      color: #fff;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .mode-pill {
      font-size: 10px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 12px;
      background: #1e293b;
      color: #38bdf8;
      border: 1px solid #334155;
      display: flex;
      align-items: center;
      gap: 3px;
      white-space: nowrap;
    }

    .header-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .btn {
      background: #202938;
      color: #e2e8f0;
      border: 1px solid #334155;
      border-radius: 8px;
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      transition: all 0.15s ease;
      white-space: nowrap;
    }

    .btn:hover {
      background: #2a374a;
      border-color: #475569;
    }

    .btn-primary {
      background: #00c9a7;
      color: #0b1118;
      border-color: #00c9a7;
      font-weight: 700;
    }

    .btn-primary:hover {
      background: #00e0ba;
      border-color: #00e0ba;
      box-shadow: 0 0 12px rgba(0, 201, 167, 0.4);
    }

    .btn.active {
      background: #00c9a7;
      color: #0a0e14;
      border-color: #00c9a7;
    }

    .badge-count {
      background: #e11d48;
      color: #fff;
      font-size: 10px;
      font-weight: 800;
      padding: 1px 5px;
      border-radius: 10px;
    }

    /* COMPACT RESPONSIVE LOBBY */
    .lobby-container {
      flex: 1 1 0%;
      min-height: 0;
      width: 100%;
      display: flex;
      flex-direction: column;
      padding: 10px 14px 38px;
      overflow-y: auto;
      touch-action: pan-y;
      -webkit-overflow-scrolling: touch;
      background: radial-gradient(circle at center, #1a2332 0%, #0d121a 100%);
      box-sizing: border-box;
    }

    .lobby-card {
      margin: auto;
      background: #161d27;
      border: 1px solid #283548;
      border-radius: 14px;
      padding: 12px 14px;
      max-width: 480px;
      width: 100%;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
      display: flex;
      flex-direction: column;
      gap: 8px;
      box-sizing: border-box;
    }

    .lobby-header {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
    }

    .lobby-header h1 {
      margin: 0;
      font-size: 16px;
      font-weight: 800;
      color: #fff;
    }

    .lobby-header p {
      margin: 0;
      font-size: 11px;
      color: #94a3b8;
    }

    .section-title {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #94a3b8;
      font-weight: 700;
      margin-bottom: 4px;
    }

    .preset-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }

    .preset-card {
      background: #1f2937;
      border: 2px solid #374151;
      border-radius: 8px;
      padding: 8px 6px;
      cursor: pointer;
      transition: all 0.15s ease;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 3px;
    }

    .preset-card:hover {
      border-color: #4b5563;
    }

    .preset-card.selected {
      border-color: #00c9a7;
      background: #132a28;
      box-shadow: 0 0 10px rgba(0, 201, 167, 0.25);
    }

    .preset-card-title {
      font-weight: 800;
      font-size: 12px;
      color: #fff;
      display: flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
    }

    .preset-card-badge {
      font-size: 9px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 10px;
      background: #0f172a;
      color: #38bdf8;
      border: 1px solid #334155;
    }

    .preset-card.selected .preset-card-badge {
      background: #00c9a7;
      color: #000;
      border-color: #00c9a7;
    }

    .player-count-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }

    .player-count-selector {
      display: flex;
      gap: 4px;
    }

    .count-btn {
      padding: 4px 12px;
      background: #1f2937;
      border: 1px solid #374151;
      border-radius: 6px;
      color: #fff;
      font-weight: 700;
      font-size: 12px;
      cursor: pointer;
      text-align: center;
    }

    .count-btn.selected {
      background: #00c9a7;
      color: #0b1118;
      border-color: #00c9a7;
    }

    .players-list {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr));
      gap: 6px;
    }

    .player-row {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      background: #1b2330;
      padding: 4px 8px;
      border-radius: 6px;
      border: 1px solid #283548;
      box-sizing: border-box;
    }

    .player-color-picker {
      width: 16px;
      height: 16px;
      border-radius: 50%;
      border: 2px solid #fff;
      flex-shrink: 0;
    }

    .player-name-input {
      flex: 1;
      width: 100%;
      min-width: 0;
      box-sizing: border-box;
      background: #0f141c;
      border: 1px solid #334155;
      color: #fff;
      border-radius: 4px;
      padding: 4px 6px;
      font-size: 11px;
      outline: none;
    }

    .rules-summary-box {
      background: #111822;
      border: 1px solid #1f293d;
      border-radius: 8px;
      padding: 6px 10px;
      font-size: 11px;
      color: #cbd5e1;
      line-height: 1.35;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .start-game-btn {
      padding: 10px;
      font-size: 15px;
      font-weight: 800;
      border-radius: 10px;
      background: linear-gradient(135deg, #00c9a7 0%, #059669 100%);
      color: #051410;
      border: none;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      box-shadow: 0 4px 14px rgba(0, 201, 167, 0.4);
      transition: all 0.2s;
    }

    .start-game-btn:hover {
      box-shadow: 0 6px 20px rgba(0, 201, 167, 0.6);
      transform: translateY(-1px);
    }

    /* ACTIVE GAMEPLAY HUD */
    .turn-banner {
      background: #161c26;
      border-bottom: 2px solid var(--player-color, #00c9a7);
      padding: 6px 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      z-index: 10;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      flex-shrink: 0;
    }

    .turn-player-info {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }

    .turn-meeple-badge {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--player-color, #00c9a7);
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 900;
      font-size: 13px;
      box-shadow: 0 0 10px var(--player-color, #00c9a7);
      flex-shrink: 0;
    }

    .turn-titles {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }

    .turn-player-name {
      font-weight: 800;
      font-size: 13px;
      color: #fff;
      display: flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
    }

    .turn-step-guide {
      font-size: 11px;
      color: var(--player-color, #00c9a7);
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .turn-steps-chips {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-shrink: 0;
    }

    .step-chip {
      padding: 2px 7px;
      border-radius: 14px;
      font-size: 10px;
      font-weight: 700;
      background: #253042;
      color: #94a3b8;
    }

    .step-chip.active {
      background: #00c9a7;
      color: #0a0e14;
      animation: pulseStep 1.2s infinite alternate;
    }

    @keyframes pulseStep {
      from { transform: scale(1); }
      to { transform: scale(1.06); }
    }

    /* VIEWPORT CONTAINER */
    .viewport-container {
      position: relative;
      flex: 1 1 0%;
      min-height: 0;
      width: 100%;
      overflow: hidden;
      background: radial-gradient(circle at center, #182230 0%, #0b0f16 100%);
      cursor: grab;
      touch-action: none;
    }

    .viewport-container.panning {
      cursor: grabbing;
    }

    svg.board-svg {
      width: 100%;
      height: 100%;
      display: block;
      user-select: none;
    }

    .tile-polygon {
      stroke-width: 2px;
      cursor: pointer;
      transition: filter 0.2s, stroke 0.2s, stroke-width 0.2s;
    }

    .tile-polygon:hover {
      filter: brightness(1.2);
    }

    .tile-polygon.valid-move {
      stroke: #00c9a7 !important;
      stroke-width: 3.5px !important;
      filter: drop-shadow(0 0 8px rgba(0, 201, 167, 0.9));
      animation: pulseValid 1s infinite alternate;
      cursor: pointer;
    }

    @keyframes pulseValid {
      from { stroke: #00c9a7; }
      to { stroke: #38bdf8; }
    }

    @keyframes pawnHopArc {
      0% { transform: translateY(0) scale(1, 1); }
      50% { transform: translateY(-40px) scale(1.15, 0.9); }
      100% { transform: translateY(0) scale(1, 1); }
    }

    @keyframes pawnFallHole {
      0% { transform: scale(1) translateY(0); opacity: 1; }
      50% { transform: scale(0.6) translateY(20px); opacity: 0.85; }
      100% { transform: scale(0.08) translateY(42px); opacity: 0; }
    }

    @keyframes bouncingArrow {
      0%, 100% { transform: translateY(0); }
      50% { transform: translateY(-8px); }
    }

    @keyframes spinRing {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }

    @keyframes dashHop {
      from { stroke-dashoffset: 20; }
      to { stroke-dashoffset: 0; }
    }

    .pawn-meeple {
      transition: transform 0.28s cubic-bezier(0.34, 1.56, 0.64, 1);
      cursor: pointer;
    }

    .pawn-meeple.hopping {
      animation: pawnHopArc 0.3s ease-in-out;
    }

    .pawn-meeple.falling {
      animation: pawnFallHole 0.6s forwards ease-in;
    }

    .bouncing-arrow {
      animation: bouncingArrow 0.9s infinite ease-in-out;
    }

    .card-draw-modal {
      position: absolute;
      top: 48px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 100;
      animation: popIn 0.35s cubic-bezier(0.34, 1.56, 0.64, 1);
      cursor: pointer;
    }

    /* AUTHENTIC SOLITAIRE PLAYING CARD */
    .solitaire-card {
      position: relative;
      width: 195px;
      height: 285px;
      background: #ffffff;
      border-radius: 12px;
      border: 1.5px solid #cbd5e1;
      box-shadow: 0 16px 36px rgba(0, 0, 0, 0.65), 0 4px 12px rgba(0, 0, 0, 0.35), 0 0 0 1px rgba(255, 255, 255, 0.2);
      box-sizing: border-box;
      padding: 10px;
      display: flex;
      flex-direction: column;
      user-select: none;
      color: #0f172a;
      transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.2s;
    }

    .solitaire-card:hover {
      transform: translateY(-4px);
      box-shadow: 0 20px 42px rgba(0, 0, 0, 0.75), 0 6px 16px rgba(0, 0, 0, 0.4);
    }

    .solitaire-card.dial-card {
      background: linear-gradient(180deg, #fffcf7 0%, #fff7ed 100%);
      border: 2px solid #d97706;
    }

    .solitaire-inner-border {
      position: absolute;
      inset: 5px;
      border: 1px solid rgba(148, 163, 184, 0.4);
      border-radius: 8px;
      pointer-events: none;
    }

    .solitaire-card.dial-card .solitaire-inner-border {
      border-color: rgba(234, 88, 12, 0.35);
    }

    .solitaire-corner {
      position: absolute;
      display: flex;
      flex-direction: column;
      align-items: center;
      line-height: 1;
      width: 24px;
      pointer-events: none;
      z-index: 2;
    }

    .solitaire-corner.top-left {
      top: 10px;
      left: 10px;
    }

    .solitaire-corner.bottom-right {
      bottom: 10px;
      right: 10px;
      transform: rotate(180deg);
    }

    .solitaire-rank {
      font-size: 19px;
      font-weight: 900;
      font-family: Georgia, "Times New Roman", serif;
      color: #b91c1c;
      margin-bottom: 2px;
    }

    .solitaire-card.dial-card .solitaire-rank {
      color: #c2410c;
    }

    .solitaire-suit {
      font-size: 14px;
      line-height: 1;
    }

    .solitaire-body {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      padding: 6px 8px 4px 8px;
      z-index: 1;
      box-sizing: border-box;
      text-align: center;
    }

    .solitaire-header-badge {
      font-size: 8.5px;
      font-weight: 800;
      color: #64748b;
      letter-spacing: 1px;
      text-transform: uppercase;
      padding: 1px 6px;
      border: 1px solid #e2e8f0;
      border-radius: 4px;
      background: #f8fafc;
    }

    .solitaire-court-badge {
      font-size: 8.5px;
      font-weight: 900;
      color: #9a3412;
      letter-spacing: 1px;
      text-transform: uppercase;
      padding: 1px 8px;
      border: 1px solid #fdba74;
      border-radius: 4px;
      background: #ffedd5;
    }

    .solitaire-pips-container {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 3px;
      min-height: 85px;
    }

    .solitaire-pip {
      font-size: 32px;
      line-height: 1;
      filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.25));
    }

    .solitaire-pips-container.pips-1 .solitaire-pip {
      font-size: 46px;
    }

    .solitaire-pips-container.pips-2 .solitaire-pip {
      font-size: 34px;
    }

    .solitaire-pips-container.pips-3 .solitaire-pip {
      font-size: 27px;
    }

    .solitaire-pip.inverted {
      transform: rotate(180deg);
    }

    .solitaire-court-frame {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 8px 14px;
      background: #fff7ed;
      border: 1.5px solid #fb923c;
      border-radius: 12px;
      box-shadow: inset 0 2px 4px rgba(0,0,0,0.06);
    }

    .court-crown { font-size: 17px; }
    .court-icon { font-size: 38px; line-height: 1; filter: drop-shadow(0 3px 6px rgba(0,0,0,0.3)); }
    .court-gears { font-size: 17px; }

    .solitaire-card-title {
      font-size: 13.5px;
      font-weight: 900;
      letter-spacing: 0.5px;
      color: #0f172a;
      font-family: Georgia, "Times New Roman", serif;
      margin-top: 2px;
    }

    .solitaire-card-title.dial {
      color: #b45309;
    }

    .solitaire-card-desc {
      font-size: 10px;
      color: #475569;
      line-height: 1.3;
      margin-bottom: 4px;
    }

    .solitaire-card-btn {
      width: 100%;
      min-height: 42px;
      padding: 10px 12px;
      border-radius: 10px;
      font-weight: 900;
      font-size: 12.5px;
      cursor: pointer;
      border: none;
      box-shadow: 0 4px 10px rgba(0,0,0,0.25);
      transition: all 0.15s cubic-bezier(0.34, 1.56, 0.64, 1);
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
    }

    .solitaire-card-btn.hop {
      background: linear-gradient(135deg, #15803d, #16a34a);
      color: #ffffff;
    }

    .solitaire-card-btn.hop:hover {
      background: linear-gradient(135deg, #166534, #15803d);
      transform: translateY(-1px);
    }

    .solitaire-card-btn.dial {
      background: linear-gradient(135deg, #d97706, #b45309);
      color: #ffffff;
    }

    .solitaire-card-btn.dial:hover {
      background: linear-gradient(135deg, #b45309, #92400e);
      transform: translateY(-1px);
    }

    @keyframes popIn {
      0% { transform: translateX(-50%) scale(0.6); opacity: 0; }
      100% { transform: translateX(-50%) scale(1); opacity: 1; }
    }

    .tile-icon {
      font-size: 16px;
      pointer-events: none;
      user-select: none;
    }

    .tile-text {
      font-size: 8px;
      font-weight: 700;
      fill: #e2e8f0;
      pointer-events: none;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .token-badge {
      filter: drop-shadow(0 2px 4px rgba(0,0,0,0.8));
      pointer-events: none;
    }

    .pawn-group {
      pointer-events: none;
      transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
    }

    /* FLOATING ACTION PROMPT ON BOARD */
    .board-action-prompt {
      position: absolute;
      top: 14px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 6;
      background: linear-gradient(135deg, rgba(0, 201, 167, 0.95), rgba(2, 132, 199, 0.95));
      color: #03141f;
      border: 2px solid #ffffff;
      border-radius: 20px;
      padding: 7px 16px;
      font-size: 12px;
      font-weight: 900;
      display: flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      box-shadow: 0 4px 18px rgba(0, 201, 167, 0.6);
      animation: bouncePrompt 1.8s infinite;
      backdrop-filter: blur(6px);
      white-space: nowrap;
    }

    @keyframes bouncePrompt {
      0%, 100% { transform: translateX(-50%) translateY(0); }
      50% { transform: translateX(-50%) translateY(-5px); }
    }

    .view-controls {
      position: absolute;
      bottom: 14px;
      right: 12px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      padding: 6px;
      border-radius: 14px;
      background: rgba(11, 15, 22, 0.82);
      border: 1.5px solid #334155;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.55);
      backdrop-filter: blur(8px);
      z-index: 8;
    }

    .icon-btn {
      width: 44px;
      height: 44px;
      border-radius: 10px;
      background: rgba(30, 41, 59, 0.95);
      border: 1.5px solid #475569;
      color: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      font-size: 22px;
      font-weight: 800;
      line-height: 1;
      touch-action: manipulation;
      transition: transform 0.12s ease, background 0.15s ease, border-color 0.15s ease;
    }

    .icon-btn:hover {
      background: #334155;
      border-color: #00c9a7;
    }

    .icon-btn:active {
      transform: scale(0.92);
      background: #0f766e;
    }

    .zoom-readout {
      min-width: 44px;
      padding: 4px 2px;
      border-radius: 8px;
      background: rgba(15, 23, 42, 0.9);
      border: 1px solid #334155;
      color: #facc15;
      font-size: 11px;
      font-weight: 900;
      text-align: center;
      cursor: pointer;
      touch-action: manipulation;
    }

    .zoom-readout:hover {
      border-color: #facc15;
    }

    /* BOTTOM HUD & ACTIONS BAR */
    .bottom-bar {
      background: #161c26;
      border-top: 1px solid #232d3d;
      padding: 8px 12px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      z-index: 10;
      box-shadow: 0 -4px 16px rgba(0,0,0,0.4);
      flex-shrink: 0;
    }

    .track-pawns-row {
      gap: 8px;
      overflow-x: auto;
      max-width: 56%;
    }

    .pawn-chip-btn {
      min-height: 40px;
      padding: 6px 11px;
      font-size: 12.5px;
      border-radius: 12px;
      touch-action: manipulation;
    }

    .respawn-btn {
      min-height: 40px;
      padding: 6px 12px;
      font-size: 12.5px;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .track-dial-btn {
      min-height: 48px;
      padding: 8px 14px;
      font-size: 13px;
    }

    .dial-status-pill {
      background: #1e293b;
      border: 1px solid #475569;
      border-radius: 10px;
      padding: 6px 12px;
      min-height: 42px;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      gap: 6px;
      color: #cbd5e1;
      font-size: 12px;
      font-weight: 700;
      white-space: nowrap;
    }

    .end-turn-btn {
      min-height: 48px;
      padding: 8px 16px;
      font-size: 14px;
      font-weight: 800;
      white-space: nowrap;
    }

    .inventory-group {
      display: flex;
      align-items: center;
      gap: 5px;
      overflow-x: auto;
      scrollbar-width: none;
      -webkit-overflow-scrolling: touch;
      min-width: 0;
      flex: 1;
    }

    .inventory-group::-webkit-scrollbar {
      display: none;
    }

    .inv-chip {
      background: #202938;
      border: 1px solid #334155;
      border-radius: 14px;
      padding: 3px 8px;
      font-size: 11px;
      display: flex;
      align-items: center;
      gap: 4px;
      color: #cbd5e1;
      cursor: default;
      transition: all 0.15s ease;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .hp-chip {
      background: #3b0716;
      border-color: #be123c;
      color: #fecdd3;
      font-weight: 800;
    }

    .action-controls {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    /* HIGH-VISIBILITY "THROW DICE" BUTTON */
    .roll-dice-btn {
      display: flex;
      align-items: center;
      gap: 8px;
      background: linear-gradient(135deg, #00c9a7 0%, #0284c7 100%);
      border: 2px solid #ffffff;
      border-radius: 12px;
      padding: 6px 14px 6px 8px;
      cursor: pointer;
      user-select: none;
      color: #03141f;
      box-shadow: 0 0 16px rgba(0, 201, 167, 0.6), 0 4px 10px rgba(0,0,0,0.5);
      animation: pulseThrowDice 1.5s infinite;
      transition: all 0.2s ease;
      min-height: 48px;
      box-sizing: border-box;
      touch-action: manipulation;
    }

    .roll-dice-btn:hover {
      transform: translateY(-1px) scale(1.02);
      box-shadow: 0 0 22px rgba(0, 201, 167, 0.8);
    }

    .roll-dice-btn.disabled {
      background: #1e293b;
      border-color: #475569;
      color: #94a3b8;
      box-shadow: none;
      animation: none;
      cursor: not-allowed;
      opacity: 0.7;
    }

    @keyframes pulseThrowDice {
      0% { box-shadow: 0 0 6px rgba(0, 201, 167, 0.4); }
      50% { box-shadow: 0 0 18px rgba(0, 201, 167, 0.9); }
      100% { box-shadow: 0 0 6px rgba(0, 201, 167, 0.4); }
    }

    .btn-text-col {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      line-height: 1.1;
      text-align: left;
    }

    .btn-primary-title {
      font-weight: 900;
      font-size: 13px;
      letter-spacing: 0.02em;
      white-space: nowrap;
    }

    .roll-dice-btn.disabled .btn-primary-title {
      color: #e2e8f0;
    }

    .btn-sub-hint {
      font-size: 10px;
      font-weight: 800;
      opacity: 0.9;
      white-space: nowrap;
    }

    .roll-dice-btn.disabled .btn-sub-hint {
      color: #38bdf8;
    }

    .dice-box {
      width: 32px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      filter: drop-shadow(0 2px 5px rgba(0,0,0,0.4));
      transition: transform 0.15s ease;
      flex-shrink: 0;
    }

    .dice-box.rolling {
      animation: diceTumble 0.3s ease infinite alternate;
    }

    @keyframes diceTumble {
      0% { transform: rotate(-18deg) scale(1.15) translateY(-3px); }
      50% { transform: rotate(18deg) scale(0.95) translateY(2px); }
      100% { transform: rotate(-8deg) scale(1.1) translateY(-1px); }
    }

    /* BATTLE OVERLAY MODAL */
    .battle-overlay {
      position: absolute;
      inset: 0;
      background: rgba(10, 14, 22, 0.92);
      backdrop-filter: blur(6px);
      z-index: 32;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      touch-action: pan-y;
    }

    .battle-card {
      background: #141c28;
      border: 2px solid #e11d48;
      border-radius: 16px;
      padding: 16px;
      max-width: 440px;
      width: 100%;
      box-shadow: 0 0 30px rgba(225, 29, 72, 0.4);
      display: flex;
      flex-direction: column;
      gap: 12px;
      animation: popIn 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
    }

    @keyframes popIn {
      from { transform: scale(0.85); opacity: 0; }
      to { transform: scale(1); opacity: 1; }
    }

    .battle-badge {
      display: inline-block;
      background: #be123c;
      color: #fff;
      font-size: 11px;
      font-weight: 800;
      padding: 2px 8px;
      border-radius: 10px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .fighters-row {
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      gap: 8px;
    }

    .fighter-box {
      background: #1c2636;
      border: 2px solid var(--fighter-color, #334155);
      border-radius: 12px;
      padding: 10px 8px;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 4px;
    }

    .fighter-box.active-turn {
      border-color: #00c9a7;
      box-shadow: 0 0 12px rgba(0, 201, 167, 0.5);
    }

    .fighter-avatar {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      background: var(--fighter-color, #00c9a7);
      color: #fff;
      font-weight: 900;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 13px;
    }

    .fighter-name {
      font-weight: 800;
      font-size: 12px;
      color: #fff;
    }

    .hp-hearts-row {
      font-size: 14px;
      letter-spacing: 2px;
    }

    .vs-divider {
      font-size: 16px;
      font-weight: 900;
      color: #e11d48;
      text-shadow: 0 0 10px rgba(225, 29, 72, 0.8);
    }

    .rps-guide-strip {
      background: #0f1520;
      border: 1px solid #232d3d;
      border-radius: 8px;
      padding: 6px;
      font-size: 11px;
      color: #38bdf8;
      font-weight: 700;
      text-align: center;
    }

    .battle-choice-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
    }

    .battle-abilities-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }

    .combat-domain-col {
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 12px;
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .combat-domain-header {
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      text-align: center;
      padding-bottom: 4px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
    }

    .ability-btn {
      background: #1e293b;
      border: 1.5px solid #475569;
      border-radius: 8px;
      padding: 7px 8px;
      color: #fff;
      display: flex;
      align-items: center;
      gap: 8px;
      cursor: pointer;
      text-align: left;
      transition: all 0.15s ease;
      width: 100%;
      box-sizing: border-box;
    }

    .ability-btn:hover:not(:disabled) {
      border-color: #00c9a7;
      background: #253347;
      transform: translateY(-1px);
      box-shadow: 0 0 10px rgba(0, 201, 167, 0.3);
    }

    .ability-btn:disabled {
      opacity: 0.35;
      cursor: not-allowed;
      filter: grayscale(0.8);
    }

    .ability-btn.stance-attack { border-left: 3px solid #ef4444; }
    .ability-btn.stance-defend { border-left: 3px solid #3b82f6; }
    .ability-btn.stance-counter { border-left: 3px solid #f59e0b; }

    .ability-icon {
      font-size: 20px;
      flex-shrink: 0;
    }

    .ability-info {
      display: flex;
      flex-direction: column;
      min-width: 0;
      flex: 1;
    }

    .ability-name {
      font-size: 11px;
      font-weight: 800;
      color: #fff;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .ability-badge-row {
      display: flex;
      align-items: center;
      gap: 4px;
      margin-top: 2px;
    }

    .stance-badge {
      font-size: 9px;
      font-weight: 800;
      padding: 1px 5px;
      border-radius: 6px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .badge-attack { background: #991b1b; color: #fecaca; }
    .badge-defend { background: #1e40af; color: #bfdbfe; }
    .badge-counter { background: #92400e; color: #fde68a; }

    .ability-token-pill {
      font-size: 9px;
      color: #94a3b8;
      font-weight: 700;
    }

    .battle-counter-alert {
      background: rgba(245, 158, 11, 0.12);
      border: 1px solid #f59e0b;
      border-radius: 10px;
      padding: 8px 12px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
    }

    .battle-defend-alert {
      background: rgba(59, 130, 246, 0.12);
      border: 1px solid #3b82f6;
      border-radius: 10px;
      padding: 8px 12px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
    }

    .battle-prompt-actions {
      display: flex;
      gap: 8px;
      margin-top: 4px;
    }

    .combat-chip-attack {
      background: rgba(239, 68, 68, 0.18) !important;
      border-color: #ef4444 !important;
      color: #fecaca !important;
    }

    .combat-chip-defend {
      background: rgba(59, 130, 246, 0.18) !important;
      border-color: #3b82f6 !important;
      color: #bfdbfe !important;
    }

    .combat-chip-counter {
      background: rgba(245, 158, 11, 0.18) !important;
      border-color: #f59e0b !important;
      color: #fef3c7 !important;
    }

    .ability-btn.no-resource {
      opacity: 0.35;
      filter: grayscale(0.7);
    }

    .jumphole-link {
      pointer-events: none;
    }

    .battle-token-btn {
      background: #1e293b;
      border: 2px solid #475569;
      border-radius: 10px;
      padding: 8px 4px;
      color: #fff;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      cursor: pointer;
      transition: all 0.15s ease;
    }

    .battle-token-btn:hover:not(:disabled) {
      border-color: #00c9a7;
      transform: translateY(-2px);
      box-shadow: 0 0 10px rgba(0, 201, 167, 0.4);
    }

    .battle-token-btn:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }

    .battle-token-icon {
      font-size: 24px;
    }

    .battle-token-title {
      font-size: 11px;
      font-weight: 800;
    }

    .battle-token-count {
      font-size: 10px;
      color: #94a3b8;
    }

    .battle-result-box {
      background: #1c2636;
      border-radius: 10px;
      padding: 12px;
      text-align: center;
      font-size: 13px;
      font-weight: 700;
      line-height: 1.4;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    /* PASS TURN MODAL */
    .pass-turn-overlay {
      position: absolute;
      inset: 0;
      background: rgba(10, 14, 20, 0.9);
      backdrop-filter: blur(6px);
      z-index: 25;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      touch-action: pan-y;
    }

    .pass-turn-box {
      background: #18202c;
      border: 2px solid var(--player-color, #00c9a7);
      border-radius: 16px;
      padding: 24px;
      text-align: center;
      max-width: 340px;
      width: 100%;
      box-shadow: 0 10px 30px rgba(0,0,0,0.6);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
    }

    /* MARKETPLACE BAZAAR OVERLAY */
    .market-overlay {
      position: absolute;
      inset: 0;
      background: rgba(10, 15, 24, 0.92);
      backdrop-filter: blur(6px);
      z-index: 33;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      touch-action: pan-y;
    }

    .market-card {
      background: #131d2b;
      border: 2px solid #0284c7;
      border-radius: 16px;
      padding: 16px;
      max-width: 440px;
      max-height: 90vh;
      width: 100%;
      box-shadow: 0 0 30px rgba(2, 132, 199, 0.4);
      display: flex;
      flex-direction: column;
      gap: 12px;
      animation: popIn 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
    }

    .market-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #1e293b;
      padding-bottom: 10px;
    }

    .market-gold-badge {
      background: #3b2a05;
      border: 1px solid #d97706;
      color: #fef3c7;
      border-radius: 14px;
      padding: 4px 10px;
      font-size: 13px;
      font-weight: 800;
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .market-items-grid {
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-height: 60vh;
      overflow-y: auto;
      padding-right: 4px;
    }

    .market-item-box {
      background: #1c2636;
      border: 1px solid #334155;
      border-radius: 10px;
      padding: 8px 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }

    .market-item-icon {
      font-size: 24px;
      flex-shrink: 0;
    }

    .market-item-info {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .market-item-name {
      font-weight: 800;
      font-size: 13px;
      color: #f1f5f9;
    }

    .market-item-desc {
      font-size: 11px;
      color: #94a3b8;
    }

    .market-buy-btn {
      background: #0284c7;
      border: 1px solid #38bdf8;
      border-radius: 8px;
      color: #fff;
      font-weight: 800;
      font-size: 13px;
      padding: 6px 12px;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 4px;
      transition: all 0.15s ease;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .market-buy-btn:hover:not(:disabled) {
      background: #0369a1;
      box-shadow: 0 0 10px rgba(56, 189, 248, 0.5);
    }

    .market-buy-btn:disabled {
      opacity: 0.35;
      cursor: not-allowed;
      border-color: #475569;
    }

    /* PANDORA'S BOX OVERLAY */
    .pandora-overlay {
      position: absolute;
      inset: 0;
      background: rgba(18, 8, 32, 0.93);
      backdrop-filter: blur(8px);
      z-index: 34;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      touch-action: pan-y;
    }

    .pandora-card {
      background: linear-gradient(180deg, #240e3f 0%, #17082a 100%);
      border: 2px solid #c084fc;
      border-radius: 18px;
      padding: 20px 16px;
      max-width: 380px;
      width: 100%;
      box-shadow: 0 0 35px rgba(192, 132, 252, 0.45);
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 12px;
      animation: popIn 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
    }

    .pandora-badge {
      background: #6b21a8;
      color: #f3e8ff;
      border: 1px solid #a855f7;
      font-size: 11px;
      font-weight: 900;
      padding: 3px 10px;
      border-radius: 12px;
      letter-spacing: 0.05em;
    }

    .pandora-spell-icon {
      font-size: 48px;
      margin: 4px 0;
      filter: drop-shadow(0 0 16px rgba(192, 132, 252, 0.8));
      animation: bouncePrompt 2s infinite ease-in-out;
    }

    .pandora-spell-title {
      font-size: 18px;
      font-weight: 900;
      color: #ffffff;
      text-shadow: 0 0 10px rgba(192, 132, 252, 0.6);
    }

    .pandora-spell-desc {
      font-size: 13px;
      color: #e9d5ff;
      line-height: 1.45;
      background: rgba(45, 17, 80, 0.6);
      border-radius: 10px;
      padding: 10px 12px;
    }

    .pandora-accept-btn {
      background: linear-gradient(135deg, #a855f7 0%, #7e22ce 100%);
      border: 1px solid #e9d5ff;
      color: #fff;
      font-size: 14px;
      font-weight: 800;
      padding: 10px 24px;
      border-radius: 10px;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(168, 85, 247, 0.5);
      transition: all 0.15s ease;
    }

    .pandora-accept-btn:hover {
      box-shadow: 0 6px 20px rgba(168, 85, 247, 0.7);
      transform: translateY(-1px);
    }

    /* FROZEN TURN OVERLAY */
    .frozen-overlay {
      position: absolute;
      inset: 0;
      background: rgba(8, 25, 42, 0.93);
      backdrop-filter: blur(6px);
      z-index: 34;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      touch-action: pan-y;
    }

    .frozen-card {
      background: #0c2136;
      border: 2px solid #38bdf8;
      border-radius: 18px;
      padding: 22px 18px;
      max-width: 360px;
      width: 100%;
      box-shadow: 0 0 35px rgba(56, 189, 248, 0.4);
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 12px;
      animation: popIn 0.25s ease;
    }

    .frozen-icon {
      font-size: 46px;
      filter: drop-shadow(0 0 12px rgba(56, 189, 248, 0.8));
    }

    .frozen-title {
      font-size: 18px;
      font-weight: 900;
      color: #38bdf8;
    }

    .frozen-desc {
      font-size: 13px;
      color: #e0f2fe;
      line-height: 1.4;
    }

    /* SAFARI DCCS RULE BANNER */
    .safari-rule-banner {
      background: linear-gradient(135deg, #1e1b4b 0%, #312e81 100%);
      border-bottom: 2px solid #818cf8;
      padding: 8px 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      z-index: 10;
      flex-shrink: 0;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
    }

    .safari-rule-banner.color {
      background: linear-gradient(135deg, #450a0a 0%, #7f1d1d 100%);
      border-bottom-color: #ef4444;
    }

    .safari-rule-banner.category {
      background: linear-gradient(135deg, #022c22 0%, #064e3b 100%);
      border-bottom-color: #10b981;
    }

    .safari-rule-title-group {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }

    .safari-rule-sub {
      font-size: 10px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      opacity: 0.85;
    }

    .safari-rule-main {
      font-size: 13px;
      font-weight: 900;
      color: #fff;
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .safari-banner-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }

    .safari-timer-pill {
      background: rgba(0,0,0,0.45);
      border: 1px solid rgba(255,255,255,0.25);
      border-radius: 20px;
      padding: 4px 10px;
      font-family: ui-monospace, SFMono-Regular, monospace;
      font-size: 13px;
      font-weight: 900;
      display: flex;
      align-items: center;
      gap: 6px;
      color: #f8fafc;
      white-space: nowrap;
      cursor: pointer;
    }

    .safari-timer-pill.warning {
      background: #7f1d1d;
      border-color: #ef4444;
      color: #fecaca;
      animation: pulseThrowDice 1s infinite;
    }

    .btn-rule-shift {
      background: linear-gradient(135deg, #a855f7 0%, #7e22ce 100%);
      border: 1px solid #c084fc;
      color: #fff;
      font-size: 11px;
      font-weight: 900;
      padding: 4px 10px;
      border-radius: 12px;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
      box-shadow: 0 2px 8px rgba(168, 85, 247, 0.4);
      transition: all 0.15s ease;
    }

    .btn-rule-shift:hover {
      box-shadow: 0 4px 14px rgba(168, 85, 247, 0.6);
      transform: translateY(-1px);
    }

    /* SLIM SAFARI BOTTOM HUD */
    .safari-bottom-hud {
      background: #161c26;
      border-top: 1px solid #232d3d;
      padding: 6px 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      z-index: 10;
      box-shadow: 0 -4px 16px rgba(0,0,0,0.4);
      flex-shrink: 0;
      min-height: 54px;
      box-sizing: border-box;
    }

    .safari-card-pill {
      display: flex;
      align-items: center;
      gap: 8px;
      background: #1e293b;
      border: 2px solid var(--card-color, #38bdf8);
      border-radius: 10px;
      padding: 4px 10px;
      min-width: 0;
      flex-shrink: 1;
      box-shadow: 0 2px 8px rgba(0,0,0,0.3);
    }

    .safari-target-hint {
      display: flex;
      align-items: center;
      gap: 6px;
      color: #facc15;
      font-size: 12px;
      font-weight: 800;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    @media (max-width: 600px) {
      .safari-target-hint {
        display: none;
      }
    }

    .safari-chest-btn {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 3px;
      cursor: pointer;
      transition: all 0.15s cubic-bezier(0.34, 1.56, 0.64, 1);
      color: #fff;
    }

    .safari-chest-btn:hover {
      transform: translateY(-2px);
      box-shadow: 0 6px 16px rgba(0,0,0,0.4);
      filter: brightness(1.1);
    }

    .safari-chest-btn:active {
      transform: translateY(1px);
    }

    .safari-chest-icon {
      font-size: 22px;
      line-height: 1;
    }

    .safari-chest-name {
      font-size: 10px;
      font-weight: 800;
      line-height: 1.15;
    }

    .safari-chest-count {
      font-size: 9px;
      color: #cbd5e1;
      background: rgba(0,0,0,0.3);
      padding: 1px 5px;
      border-radius: 8px;
      font-weight: 700;
    }

    /* SAFARI MODALS */
    .safari-modal-overlay {
      position: absolute;
      inset: 0;
      background: rgba(10, 15, 26, 0.93);
      backdrop-filter: blur(8px);
      z-index: 35;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      touch-action: pan-y;
    }

    .safari-modal-card {
      background: #131d2b;
      border: 2px solid var(--modal-border, #38bdf8);
      border-radius: 18px;
      padding: 22px 18px;
      max-width: 400px;
      width: 100%;
      box-shadow: 0 0 35px rgba(0,0,0,0.6);
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 12px;
      animation: popIn 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
    }

    /* JSON CONFIGURATOR PANE */
    .json-editor-pane {
      position: absolute;
      inset: 0;
      background: #0d121a;
      z-index: 30;
      display: flex;
      flex-direction: column;
      padding: 12px;
      gap: 8px;
      touch-action: pan-y;
    }

    .editor-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      border-bottom: 1px solid #232d3d;
      padding-bottom: 8px;
    }

    .editor-toolbar {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .json-textarea {
      flex: 1;
      width: 100%;
      background: #070a0f;
      color: #38bdf8;
      border: 1px solid #1e293b;
      border-radius: 8px;
      padding: 10px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11px;
      line-height: 1.4;
      resize: none;
      outline: none;
      box-sizing: border-box;
      white-space: pre;
    }

    .json-textarea:focus {
      border-color: #00c9a7;
    }

    .error-banner {
      background: #7f1d1d;
      color: #fecaca;
      border: 1px solid #ef4444;
      padding: 6px 10px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 600;
    }

    .winner-modal {
      position: absolute;
      inset: 0;
      background: rgba(0,0,0,0.85);
      z-index: 35;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      touch-action: pan-y;
    }

    .winner-box {
      background: #18202c;
      border: 2px solid #00c9a7;
      border-radius: 16px;
      padding: 24px;
      text-align: center;
      max-width: 340px;
      width: 100%;
      box-shadow: 0 10px 30px rgba(0,0,0,0.6);
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .toast-log {
      position: absolute;
      bottom: 64px;
      left: 12px;
      max-width: 280px;
      background: rgba(15, 23, 42, 0.95);
      border-left: 3px solid #00c9a7;
      padding: 6px 10px;
      border-radius: 4px;
      font-size: 11px;
      color: #e2e8f0;
      pointer-events: none;
      z-index: 10;
      box-shadow: 0 4px 10px rgba(0,0,0,0.5);
    }

    /* ==========================================
       NEBULA NEIGHBORS STYLES
       ========================================== */
    .nebula-board-container {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-height: 0;
      position: relative;
      background: radial-gradient(ellipse at 50% 25%, #1e1b4b 0%, #090d16 65%, #030712 100%);
      overflow-y: auto;
      overflow-x: hidden;
      padding: 12px;
      gap: 14px;
      box-sizing: border-box;
      -webkit-user-select: none;
      user-select: none;
    }

    .nebula-trophies-row {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      width: 100%;
      max-width: 900px;
      margin: 0 auto;
      flex-shrink: 0;
    }

    .nebula-trophy-card {
      background: rgba(15, 23, 42, 0.75);
      border: 1.5px solid rgba(148, 163, 184, 0.2);
      border-radius: 12px;
      padding: 8px 10px;
      display: flex;
      align-items: center;
      gap: 8px;
      backdrop-filter: blur(8px);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
      transition: all 0.2s ease;
    }

    .nebula-trophy-card.leader-p1 {
      border-color: #38bdf8;
      background: rgba(56, 189, 248, 0.12);
      box-shadow: 0 0 14px rgba(56, 189, 248, 0.3);
    }

    .nebula-trophy-card.leader-p2 {
      border-color: #c084fc;
      background: rgba(192, 132, 252, 0.12);
      box-shadow: 0 0 14px rgba(192, 132, 252, 0.3);
    }

    .nebula-trophy-icon {
      font-size: 26px;
      filter: drop-shadow(0 2px 4px rgba(0,0,0,0.5));
    }

    .nebula-trophy-info {
      display: flex;
      flex-direction: column;
      min-width: 0;
      flex: 1;
    }

    .nebula-trophy-title {
      font-size: 11px;
      font-weight: 800;
      color: #f8fafc;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .nebula-trophy-status {
      font-size: 10px;
      font-weight: 700;
      color: #94a3b8;
    }

    .nebula-center-stage {
      display: grid;
      grid-template-columns: 1fr 1.3fr 1fr;
      gap: 16px;
      width: 100%;
      max-width: 960px;
      margin: auto;
      align-items: center;
      flex: 1;
      min-height: 0;
    }

    @media (max-width: 720px) {
      .nebula-center-stage {
        grid-template-columns: 1fr;
        gap: 12px;
      }
      .nebula-trophies-row {
        grid-template-columns: repeat(2, 1fr);
      }
    }

    .nebula-player-dock {
      background: rgba(15, 23, 42, 0.7);
      border: 2px solid rgba(148, 163, 184, 0.2);
      border-radius: 16px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      backdrop-filter: blur(10px);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
      transition: all 0.3s ease;
    }

    .nebula-player-dock.active {
      border-color: var(--dock-color, #38bdf8);
      box-shadow: 0 0 24px var(--dock-glow, rgba(56, 189, 248, 0.4));
      transform: translateY(-2px);
    }

    .nebula-dock-header {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding-bottom: 6px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
    }

    .nebula-stack-visual {
      width: 140px;
      height: 190px;
      position: relative;
      perspective: 800px;
      margin: 6px 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .nebula-card-view {
      width: 100%;
      height: 100%;
      border-radius: 14px;
      background: linear-gradient(145deg, #1e293b, #0f172a);
      border: 2px solid #475569;
      box-shadow: 0 8px 20px rgba(0, 0, 0, 0.6);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      padding: 12px 8px;
      box-sizing: border-box;
      position: relative;
      text-align: center;
    }

    .nebula-card-view.alien_green {
      border-color: #22c55e;
      background: radial-gradient(circle at 50% 30%, #064e3b 0%, #0f172a 80%);
      box-shadow: 0 0 16px rgba(34, 197, 94, 0.3);
    }

    .nebula-card-view.alien_pixel {
      border-color: #ec4899;
      background: radial-gradient(circle at 50% 30%, #831843 0%, #0f172a 80%);
      box-shadow: 0 0 16px rgba(236, 72, 153, 0.3);
    }

    .nebula-card-view.robot {
      border-color: #06b6d4;
      background: radial-gradient(circle at 50% 30%, #164e63 0%, #0f172a 80%);
      box-shadow: 0 0 16px rgba(6, 182, 212, 0.3);
    }

    .nebula-card-view.ufo {
      border-color: #eab308;
      background: radial-gradient(circle at 50% 30%, #713f12 0%, #0f172a 80%);
      box-shadow: 0 0 16px rgba(234, 179, 8, 0.3);
    }

    .nebula-card-view.hazard {
      border-color: #ef4444;
      background: radial-gradient(circle at 50% 30%, #7f1d1d 0%, #0f172a 80%);
      box-shadow: 0 0 16px rgba(239, 68, 68, 0.4);
    }

    .nebula-empty-stack {
      width: 100%;
      height: 100%;
      border-radius: 14px;
      border: 2px dashed rgba(148, 163, 184, 0.3);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      color: #64748b;
      font-size: 11px;
      font-weight: 700;
      gap: 6px;
    }

    .nebula-draw-piles-area {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 12px;
      background: rgba(15, 23, 42, 0.4);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 20px;
      padding: 16px;
    }

    .nebula-piles-row {
      display: flex;
      gap: 16px;
      justify-content: center;
      width: 100%;
    }

    .nebula-deck-card {
      width: 125px;
      height: 175px;
      border-radius: 14px;
      background: linear-gradient(135deg, #1e1b4b, #312e81);
      border: 2px solid #6366f1;
      box-shadow: 0 10px 25px rgba(0, 0, 0, 0.7), 4px 4px 0 #4338ca, 8px 8px 0 #3730a3;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      padding: 12px 8px;
      box-sizing: border-box;
      cursor: pointer;
      position: relative;
      transition: all 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
    }

    .nebula-deck-card:hover {
      transform: translateY(-6px) scale(1.04);
      border-color: #a5b4fc;
      box-shadow: 0 16px 30px rgba(99, 102, 241, 0.5), 4px 4px 0 #4338ca, 8px 8px 0 #3730a3;
    }

    .nebula-deck-card.pulsing {
      animation: nebulaPulse 1.8s infinite ease-in-out;
    }

    @keyframes nebulaPulse {
      0%, 100% { box-shadow: 0 0 15px rgba(99, 102, 241, 0.4), 4px 4px 0 #4338ca, 8px 8px 0 #3730a3; }
      50% { box-shadow: 0 0 28px rgba(129, 140, 248, 0.8), 4px 4px 0 #4338ca, 8px 8px 0 #3730a3; }
    }

    .nebula-deck-card.empty {
      background: #1e293b;
      border-color: #475569;
      opacity: 0.5;
      cursor: not-allowed;
      box-shadow: none;
    }

    /* INSPECTION OVERLAY */
    .nebula-inspect-modal {
      position: fixed;
      inset: 0;
      background: rgba(3, 7, 18, 0.85);
      backdrop-filter: blur(12px);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      padding: 16px;
      animation: fadeIn 0.2s ease;
    }

    .nebula-inspect-card-large {
      width: 230px;
      height: 320px;
      border-radius: 20px;
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      padding: 20px 14px;
      box-sizing: border-box;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.9);
      transition: transform 0.4s ease;
      cursor: pointer;
    }

    .nebula-scoring-table {
      width: 100%;
      border-collapse: collapse;
      margin: 12px 0;
      font-size: 13px;
    }

    .nebula-scoring-table th, .nebula-scoring-table td {
      padding: 8px 10px;
      text-align: center;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }

    .nebula-scoring-table th {
      font-weight: 800;
      color: #94a3b8;
    }

    /* ==========================================
       NEBULA UNPACK & COUNT ANIMATION STYLES
       ========================================== */
    .nebula-unpack-stage {
      position: fixed;
      inset: 0;
      background: radial-gradient(ellipse at 50% 20%, #1e1b4b 0%, #090d16 75%, #020617 100%);
      z-index: 1000;
      display: flex;
      flex-direction: column;
      padding: 12px;
      box-sizing: border-box;
      overflow-y: auto;
      gap: 12px;
      backdrop-filter: blur(14px);
      animation: fadeIn 0.3s ease;
    }

    .nebula-unpack-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 8px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      width: 100%;
      max-width: 980px;
      margin: 0 auto;
      flex-shrink: 0;
    }

    .nebula-stage-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px;
      border-radius: 20px;
      font-size: 11px;
      font-weight: 900;
      letter-spacing: 0.5px;
      background: linear-gradient(135deg, #4338ca, #6366f1);
      color: #fff;
      box-shadow: 0 0 14px rgba(99, 102, 241, 0.5);
    }

    .nebula-stage-pill.junk {
      background: linear-gradient(135deg, #b91c1c, #ef4444);
      box-shadow: 0 0 14px rgba(239, 68, 68, 0.5);
    }

    .nebula-stage-pill.winner {
      background: linear-gradient(135deg, #059669, #10b981);
      box-shadow: 0 0 14px rgba(16, 185, 129, 0.5);
    }

    .nebula-active-tally-spotlight {
      background: rgba(15, 23, 42, 0.85);
      border: 2px solid #6366f1;
      border-radius: 14px;
      padding: 10px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      max-width: 980px;
      margin: 0 auto;
      box-sizing: border-box;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6);
      flex-shrink: 0;
    }

    .nebula-live-counters-row {
      display: flex;
      align-items: center;
      gap: 16px;
    }

    .nebula-count-badge {
      font-size: 22px;
      font-weight: 900;
      color: #facc15;
      padding: 2px 10px;
      border-radius: 8px;
      background: rgba(0, 0, 0, 0.4);
      border: 1px solid rgba(250, 204, 21, 0.3);
      min-width: 32px;
      text-align: center;
      transition: all 0.2s ease;
    }

    .nebula-trays-wrapper {
      display: flex;
      flex-direction: column;
      gap: 14px;
      width: 100%;
      max-width: 980px;
      margin: 0 auto;
      flex: 1;
    }

    .nebula-player-tray {
      background: rgba(15, 23, 42, 0.7);
      border: 1.5px solid rgba(148, 163, 184, 0.2);
      border-radius: 14px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.4);
    }

    .nebula-tray-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 6px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }

    .nebula-cards-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      align-items: center;
      min-height: 72px;
    }

    .nebula-mini-card {
      width: 54px;
      height: 74px;
      border-radius: 8px;
      background: #1e293b;
      border: 1.5px solid #475569;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      padding: 5px 3px;
      box-sizing: border-box;
      position: relative;
      transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
      cursor: default;
    }

    .nebula-mini-card.highlighted {
      transform: translateY(-8px) scale(1.15);
      z-index: 10;
      box-shadow: 0 10px 20px rgba(0, 0, 0, 0.8);
    }

    .nebula-mini-card.alien_green.highlighted {
      border-color: #22c55e;
      background: #064e3b;
      box-shadow: 0 0 14px rgba(34, 197, 94, 0.8);
    }

    .nebula-mini-card.alien_pixel.highlighted {
      border-color: #ec4899;
      background: #831843;
      box-shadow: 0 0 14px rgba(236, 72, 153, 0.8);
    }

    .nebula-mini-card.robot.highlighted {
      border-color: #06b6d4;
      background: #164e63;
      box-shadow: 0 0 14px rgba(6, 182, 212, 0.8);
    }

    .nebula-mini-card.ufo.highlighted {
      border-color: #eab308;
      background: #713f12;
      box-shadow: 0 0 14px rgba(234, 179, 8, 0.8);
    }

    .nebula-mini-card.hazard.highlighted {
      border-color: #ef4444;
      background: #7f1d1d;
      box-shadow: 0 0 14px rgba(239, 68, 68, 0.9);
      animation: junkShake 0.4s infinite ease-in-out;
    }

    @keyframes junkShake {
      0%, 100% { transform: translateY(-8px) scale(1.15) rotate(0deg); }
      25% { transform: translateY(-8px) scale(1.15) rotate(-3deg); }
      75% { transform: translateY(-8px) scale(1.15) rotate(3deg); }
    }

    .nebula-mini-card.dimmed {
      opacity: 0.22;
      filter: grayscale(80%);
      transform: scale(0.92);
    }

    .nebula-trophy-won-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 8px;
      border-radius: 12px;
      font-size: 11px;
      font-weight: 800;
      background: rgba(250, 204, 21, 0.2);
      border: 1px solid #facc15;
      color: #fef08a;
      animation: popIn 0.3s ease;
    }

    @keyframes popIn {
      0% { transform: scale(0.4); opacity: 0; }
      70% { transform: scale(1.2); }
      100% { transform: scale(1); opacity: 1; }
    }

    /* MOBILE-FRIENDLY TOUCH SIZING */
    @media (max-width: 768px) {
      header {
        padding: 8px 10px;
      }

      header .btn {
        min-height: 40px;
        padding: 8px 14px;
        font-size: 13px;
        border-radius: 10px;
      }

      .game-title {
        font-size: 14px;
      }

      .mode-pill {
        display: none;
      }

      .turn-banner {
        height: auto !important;
        min-height: 52px;
        padding: 6px 10px !important;
      }

      .turn-steps-chips {
        display: none;
      }

      .turn-player-name {
        font-size: 14px !important;
      }

      .turn-step-guide {
        font-size: 11.5px !important;
      }

      .board-action-prompt {
        top: 10px;
        padding: 11px 18px;
        font-size: 14px;
        min-height: 46px;
        border-radius: 24px;
        max-width: calc(100% - 24px);
        white-space: normal;
        text-align: center;
      }

      .view-controls {
        bottom: 12px;
        right: 10px;
        gap: 8px;
        padding: 7px;
      }

      .icon-btn {
        width: 50px;
        height: 50px;
        font-size: 26px;
        border-radius: 12px;
      }

      .zoom-readout {
        min-width: 50px;
        padding: 5px 2px;
        font-size: 12px;
      }

      .bottom-bar {
        flex-direction: column;
        align-items: stretch;
        gap: 8px;
        padding: 10px 10px max(28px, env(safe-area-inset-bottom));
      }

      .track-pawns-row,
      .bottom-bar .inventory-group {
        max-width: 100% !important;
        width: 100%;
        gap: 8px !important;
        padding-bottom: 2px;
      }

      .pawn-chip-btn,
      .bottom-bar .inv-chip {
        min-height: 44px;
        padding: 8px 12px;
        font-size: 13px;
      }

      .respawn-btn {
        min-height: 44px;
        padding: 8px 14px;
        font-size: 13.5px;
      }

      .bottom-bar .action-controls {
        width: 100%;
        justify-content: stretch;
        gap: 8px !important;
        flex-wrap: wrap;
      }

      .roll-dice-btn {
        flex: 1 1 160px;
        min-height: 54px;
        justify-content: center;
        padding: 8px 16px;
        border-radius: 14px;
      }

      .btn-primary-title {
        font-size: 15px;
      }

      .btn-sub-hint {
        font-size: 11.5px;
      }

      .track-dial-btn,
      .end-turn-btn,
      .bottom-bar .btn {
        min-height: 54px !important;
        padding: 10px 16px !important;
        font-size: 14.5px !important;
        border-radius: 12px;
        justify-content: center;
      }

      .end-turn-btn {
        flex: 0 1 auto;
        min-width: 126px;
      }

      .dial-status-pill {
        min-height: 54px;
        padding: 8px 12px;
        font-size: 13px;
      }

      .solitaire-card {
        width: 232px;
        height: auto;
        min-height: 295px;
        padding: 12px;
      }

      .solitaire-card-title {
        font-size: 15px;
      }

      .solitaire-card-desc {
        font-size: 11.5px;
      }

      .solitaire-card-btn {
        min-height: 48px;
        padding: 12px 14px;
        font-size: 14px;
      }

      .toast-log {
        left: 10px;
        right: 74px;
        bottom: 12px;
        max-width: none;
        transform: none;
        font-size: 12px;
        padding: 7px 12px;
      }

      .preset-grid {
        grid-template-columns: 1fr;
      }

      .preset-card {
        padding: 12px 14px;
      }

      .preset-card-title {
        font-size: 15px;
      }

      .count-btn {
        min-height: 46px;
        min-width: 58px;
        font-size: 15px;
      }

      .player-name-input {
        min-height: 44px;
        font-size: 15px;
      }

      .start-game-btn {
        min-height: 56px;
        font-size: 17px;
      }
    }
  `;

  constructor() {
    super();
    this.gameStarted = false;
    this.selectedPresetId = "battle";
    this.playerCount = 2;
    this.setupPlayers = JSON.parse(JSON.stringify(DEFAULT_PLAYER_PRESETS));
    this.gameConfig = JSON.parse(JSON.stringify(HEX_BATTLE_JSON));
    this.activePlayerIndex = 0;
    this.turnPhase = "roll";
    this.diceValue = 1;
    this.diceRolling = false;
    this.drawnMovementCard = null;
    this.currentBattle = null;
    this.validMoves = [];
    this.selectedTile = null;
    this.logMessages = ["Welcome! Clashing warriors: throw dice, harvest Sword, Shield & Spell tokens, and battle!"];
    this.winner = null;
    this.passTurnModal = false;
    this.tokenModalOpen = false;
    this.marketModalOpen = false;
    this.pandoraModal = null;
    this.frozenModalPlayer = null;
    this.safariActiveRule = "color";
    this.safariActiveCard = null;
    this.safariDeck = [];
    this.safariChests = { chest_1: [], chest_2: [], chest_3: [], chest_4: [] };
    this.safariSortedCards = [];
    this.safariTimeRemaining = 600;
    this.safariTimeTotal = 600;
    this.safariTimerRunning = false;
    this.safariMistakes = 0;
    this.safariStreak = 0;
    this.safariRuleShiftCount = 0;
    this.safariShiftModal = null;
    this.safariFeedbackModal = null;
    this.safariVictoryModal = null;
    this.safariTargetMinutes = 10;
    this.safariTimerInterval = null;
    this.dialRotation = 0;
    this.dialStep = 0;
    this.jumpHoles = [];
    this.remainingSteps = 0;
    this.hasPickedThisTurn = false;
    this.openHoles = [];
    this.activeBridges = [];
    this.selectedPawnIndex = 0;
    this.isHopping = false;
    this.hoppingPawnId = null;
    this.fallingPawnId = null;
    this.pan = { x: 0, y: 0 };
    this.zoom = 1;
    this.activeTab = "game";
    this.jsonEditorText = JSON.stringify(this.gameConfig, null, 2);
    this.jsonError = "";
    this.nebulaPiles = { deck_left: [], deck_right: [] };
    this.nebulaStacks = {};
    this.nebulaInspectingCard = null;
    this.nebulaInspectingPile = null;
    this.nebulaCardFlipped = false;
    this.nebulaScoringRevealed = null;
    this.nebulaEndPhase = "";
    this.nebulaAnimFamilyIndex = 0;
    this.nebulaAnimCountP1 = 0;
    this.nebulaAnimCountP2 = 0;
    this.nebulaAwardedTrophies = { p1: [], p2: [] };
    this._nebulaAnimTimeouts = [];
    this.pluginPresets = {};
    this.pluginState = null;
    this.pluginUi = {};

    this._isDragging = false;
    this._dragStart = { x: 0, y: 0 };
    this._activePointers = new Map();
    this._pinchStart = null;
  }

  connectedCallback() {
    super.connectedCallback();
    loadPluginGames().then(games => { this.pluginPresets = games; });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.stopSafariTimer();
    this.stopNebulaAnimation();
  }

  // ==========================================
  // DECLARATIVE PLUGIN GAMES (meta.engine)
  // ==========================================

  /** The engine interpreting the current declaration, or undefined for every classic game. */
  get plugin() {
    return getEngine(this.gameConfig?.meta?.engine);
  }

  get pluginLobby() {
    return this.gameConfig?.meta?.lobby || {};
  }

  startPluginGame() {
    const cfg = this.gameConfig;
    const players = this.setupPlayers.slice(0, this.playerCount).map((p, i) => ({ ...p, name: p.name || `Player ${i + 1}` }));
    this.pluginUi = {};
    this.pluginState = this.plugin.create(cfg, players, () => Math.random());
    this.winner = null;
    this.logMessages = [`${cfg.meta.title}: ${players[0].name} goes first!`];
    this.gameStarted = true;
    this.activeTab = "game";
  }

  pluginDispatch(action) {
    const result = this.plugin.reduce(this.gameConfig, this.pluginState, action, () => Math.random());
    this.pluginUi = {};
    this.pluginState = result.state;
    for (const m of result.log || []) this.addLog(m);
  }

  renderPluginGame() {
    const view = PLUGIN_VIEWS[this.gameConfig.meta.engine];
    if (!view || !this.pluginState) return html`<div class="lobby-container">No view for engine "${this.gameConfig.meta.engine}".</div>`;
    return view({
      cfg: this.gameConfig,
      state: this.pluginState,
      ui: this.pluginUi,
      setUi: patch => { this.pluginUi = { ...this.pluginUi, ...patch }; },
      dispatch: action => this.pluginDispatch(action),
      restart: () => this.startGame(),
      lobby: () => this.returnToLobby(),
      lastMessage: this.logMessages[this.logMessages.length - 1]
    });
  }

  renderPluginLobbyBody() {
    const meta = this.gameConfig.meta;
    const lobby = this.pluginLobby;
    const min = meta.players?.min ?? 2;
    const max = meta.players?.max ?? 4;
    const counts = Array.from({ length: max - min + 1 }, (_, i) => min + i);
    return html`
      <div class="player-count-row">
        <span class="section-title" style="margin-bottom:0;">2. Number of Players:</span>
        <div class="player-count-selector">
          ${counts.map(count => html`
            <button class="count-btn ${this.playerCount === count ? 'selected' : ''}" @click="${() => this.setPlayerCount(count)}">${count}P</button>
          `)}
        </div>
      </div>

      <div>
        <div class="section-title">3. ${lobby.playersTitle || 'Players'}</div>
        <div class="players-list">
          ${this.setupPlayers.slice(0, this.playerCount).map((player, idx) => html`
            <div class="player-row">
              <div class="player-color-picker" style="background-color: ${player.color};"></div>
              <input type="text" class="player-name-input" .value="${player.name}" @input="${(e) => this.updatePlayerName(idx, e.target.value)}" />
            </div>
          `)}
        </div>
      </div>

      <div class="rules-summary-box">
        ${(lobby.summary || []).map(r => html`<div><strong>${r.icon} ${r.title}:</strong> ${r.text}</div>`)}
      </div>

      <button class="start-game-btn" @click="${() => this.startGame()}">${lobby.startLabel || '🚀 START'}</button>
    `;
  }

  get isSafari() {
    return this.gameConfig?.meta?.gameType === "dccs_safari" || this.selectedPresetId === "safari";
  }

  get isNebula() {
    return this.gameConfig?.meta?.id === "nebula_neighbors" || this.selectedPresetId === "nebula";
  }

  get opponentPlayer() {
    if (!this.gameConfig?.players || this.gameConfig.players.length < 2) return null;
    return this.gameConfig.players[(this.activePlayerIndex + 1) % this.gameConfig.players.length];
  }

  get isTrackGame() {
    return this.gameConfig?.meta?.gridType === "track";
  }

  get isHoppers() {
    return this.isTrackGame && (this.gameConfig?.meta?.id === "grasshopper_hill" || this.selectedPresetId === "hoppers");
  }

  get startsOffBoard() {
    return this.isTrackGame && !!this.gameConfig?.rules?.startsOffBoard;
  }

  get hopOverOccupied() {
    return this.isTrackGame && !!this.gameConfig?.rules?.hopOverOccupied;
  }

  getStepBadge(tile) {
    if (!tile) return "";
    if (tile.type === "finish") return "GOAL";
    if (this.startsOffBoard) return `${tile.stepIndex + 1}`;
    return tile.type === "start" ? "START" : `${tile.stepIndex}`;
  }

  getStepLabel(stepIndex) {
    const tiles = this.gameConfig?.board?.tiles || [];
    const maxStep = tiles.length - 1;
    if (stepIndex < 0) return "OUTSIDE";
    if (stepIndex >= maxStep) return "GOAL";
    if (this.startsOffBoard) return `Circle ${stepIndex + 1}`;
    return stepIndex === 0 ? "START" : `Step ${stepIndex}`;
  }

  getOccupantsAtStep(stepIndex, excludePawnId = null) {
    const found = [];
    for (const pl of (this.gameConfig?.players || [])) {
      for (const pw of (pl.pawns || [])) {
        if (pw.status === "active" && pw.step === stepIndex && pw.id !== excludePawnId) {
          found.push({ player: pl, pawn: pw });
        }
      }
    }
    return found;
  }

  computeTrackMove(pawn, steps) {
    const tiles = this.gameConfig?.board?.tiles || [];
    const maxStep = Math.max(0, tiles.length - 1);
    const startStep = pawn.status === "reserve" ? (this.startsOffBoard ? -1 : 0) : pawn.step;
    const baseStep = Math.min(maxStep, startStep + steps);
    let targetStep = baseStep;
    const hoppedOver = [];

    if (this.hopOverOccupied) {
      while (targetStep < maxStep) {
        const occ = this.getOccupantsAtStep(targetStep, pawn.id);
        if (occ.length === 0) break;
        hoppedOver.push({ step: targetStep, occupants: occ });
        targetStep++;
      }
    }

    const tile = tiles.find(t => t.stepIndex === targetStep) || tiles[targetStep] || null;
    return { startStep, baseStep, targetStep, hoppedOver, tile };
  }

  get isWaterLeaves() {
    return this.isTrackGame && (this.gameConfig?.meta?.id === "water_leaves_bridges" || this.selectedPresetId === "bridges");
  }

  get activePlayer() {
    return this.gameConfig.players?.[this.activePlayerIndex] || this.setupPlayers[0];
  }

  get movementMode() {
    const rules = this.gameConfig.rules;
    const comps = this.gameConfig.components;
    if (rules?.movement === "card_draw" || rules?.movement === "step_cards" || (!comps?.dice && comps?.decks?.some(d => d.isMovementDeck))) {
      return "cards";
    }
    if (comps?.dice || rules?.movement === "step_dice" || rules?.movement === "dice_steps") {
      return "dice";
    }
    return "fixed";
  }

  addLog(msg) {
    this.logMessages = [...this.logMessages.slice(-4), msg];
  }

  // Synthesized audio effects
  playDialClickSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      for (let i = 0; i < 4; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(420 + i * 160, ctx.currentTime + i * 0.04);
        gain.gain.setValueAtTime(0.18, ctx.currentTime + i * 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.04 + 0.035);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.04);
        osc.stop(ctx.currentTime + i * 0.04 + 0.035);
      }
    } catch (e) {}
  }

  playPlopHoleSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(640, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(70, ctx.currentTime + 0.35);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.35);
    } catch (e) {}
  }

  playSplashSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const bufferSize = Math.floor(ctx.sampleRate * 0.3);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(800, ctx.currentTime);
      filter.frequency.linearRampToValueAtTime(180, ctx.currentTime + 0.3);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.28, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(ctx.currentTime);
    } catch (e) {}
  }

  playBoingSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(170, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.22);
      gain.gain.setValueAtTime(0.24, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.22);
    } catch (e) {}
  }

  playHopSound(step = 1) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const baseFreq = 300 + ((step || 1) % 8) * 45;
      osc.frequency.setValueAtTime(baseFreq, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.55, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.15);
    } catch (e) {}
  }

  // Synthesized audio effects
  playDiceSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      for (let i = 0; i < 5; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(140 + Math.random() * 220, ctx.currentTime + i * 0.06);
        gain.gain.setValueAtTime(0.12, ctx.currentTime + i * 0.06);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.06 + 0.05);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.06);
        osc.stop(ctx.currentTime + i * 0.06 + 0.06);
      }
    } catch (e) {}
  }

  playClashSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      osc1.type = 'square';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(980, ctx.currentTime);
      osc2.frequency.setValueAtTime(1320, ctx.currentTime);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);
      osc1.start(ctx.currentTime);
      osc2.start(ctx.currentTime);
      osc1.stop(ctx.currentTime + 0.3);
      osc2.stop(ctx.currentTime + 0.3);
    } catch (e) {}
  }

  playDamageSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(260, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(60, ctx.currentTime + 0.25);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.25);
    } catch (e) {}
  }

  playHealSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [523.25, 659.25, 783.99, 1046.50];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.07);
        gain.gain.setValueAtTime(0.12, ctx.currentTime + idx * 0.07);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.07 + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.07);
        osc.stop(ctx.currentTime + idx * 0.07 + 0.22);
      });
    } catch (e) {}
  }

  playCoinSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [987.77, 1318.51];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.08);
        gain.gain.setValueAtTime(0.18, ctx.currentTime + idx * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.08 + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.08);
        osc.stop(ctx.currentTime + idx * 0.08 + 0.18);
      });
    } catch (e) {}
  }

  playShieldSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(440, ctx.currentTime);
      osc2.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);
      osc1.start(ctx.currentTime);
      osc2.start(ctx.currentTime);
      osc1.stop(ctx.currentTime + 0.45);
      osc2.stop(ctx.currentTime + 0.45);
    } catch (e) {}
  }

  playPandoraSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [440, 554.37, 659.25, 880, 1108.73];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.06);
        gain.gain.setValueAtTime(0.12, ctx.currentTime + idx * 0.06);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.06 + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.06);
        osc.stop(ctx.currentTime + idx * 0.06 + 0.25);
      });
    } catch (e) {}
  }

  playFreezeSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [1200, 950, 700, 450];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.06);
        gain.gain.setValueAtTime(0.15, ctx.currentTime + idx * 0.06);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.06 + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.06);
        osc.stop(ctx.currentTime + idx * 0.06 + 0.2);
      });
    } catch (e) {}
  }

  playRuleShiftChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [523.25, 659.25, 783.99, 1046.50];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.08);
        gain.gain.setValueAtTime(0.2, ctx.currentTime + idx * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.08 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.08);
        osc.stop(ctx.currentTime + idx * 0.08 + 0.35);
      });
    } catch (e) {}
  }

  playSuccessChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [587.33, 739.99, 880.00, 1174.66];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.07);
        gain.gain.setValueAtTime(0.18, ctx.currentTime + idx * 0.07);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.07 + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.07);
        osc.stop(ctx.currentTime + idx * 0.07 + 0.28);
      });
    } catch (e) {}
  }

  playGentleAlert() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [440.00, 349.23];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.12);
        gain.gain.setValueAtTime(0.15, ctx.currentTime + idx * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.12 + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.12);
        osc.stop(ctx.currentTime + idx * 0.12 + 0.25);
      });
    } catch (e) {}
  }

  playCardFlipSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(320, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(740, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.08);
    } catch (e) {}
  }

  playNebulaDeploySound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.05);
        gain.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.05);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.05 + 0.12);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.05);
        osc.stop(ctx.currentTime + i * 0.05 + 0.12);
      });
    } catch (e) {}
  }

  playSpaceJunkSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(260, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(75, ctx.currentTime + 0.2);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.2);
    } catch (e) {}
  }

  // ==========================================
  // GAME SETUP & LOBBY LOGIC
  // ==========================================

  selectPreset(presetId) {
    this.selectedPresetId = presetId;
    if (presetId === "battle") {
      this.gameConfig = JSON.parse(JSON.stringify(HEX_BATTLE_JSON));
      this.setupPlayers = [
        { id: "p1", name: "Red Warrior", color: "#e74c3c", icon: "🔴" },
        { id: "p2", name: "Cyan Champion", color: "#00c9a7", icon: "🔷" },
        { id: "p3", name: "Amber Knight", color: "#f59e0b", icon: "🟡" },
        { id: "p4", name: "Violet Sorcerer", color: "#a855f7", icon: "🟣" }
      ];
    } else if (presetId === "nebula") {
      this.gameConfig = JSON.parse(JSON.stringify(NEBULA_NEIGHBORS_JSON));
      this.playerCount = 2;
      this.setupPlayers = [
        { id: "p1", name: "Astronaut Nova", color: "#38bdf8", icon: "🧑‍🚀" },
        { id: "p2", name: "Captain Cosmo", color: "#c084fc", icon: "👾" }
      ];
    } else if (presetId === "safari") {
      this.gameConfig = JSON.parse(JSON.stringify(RULE_SHIFTER_SAFARI_JSON));
      this.setupPlayers = [
        { id: "p1", name: "Guide Leo", color: "#e74c3c", icon: "🦁" },
        { id: "p2", name: "Ranger Maya", color: "#00c9a7", icon: "🐘" },
        { id: "p3", name: "Explorer Sam", color: "#f59e0b", icon: "🦓" },
        { id: "p4", name: "Scout Mia", color: "#a855f7", icon: "🦜" }
      ];
    } else if (presetId === "cards") {
      this.gameConfig = JSON.parse(JSON.stringify(CARD_DUNGEON_JSON));
    } else if (presetId === "hoppers") {
      this.gameConfig = JSON.parse(JSON.stringify(GRASSHOPPER_HILL_JSON));
      this.setupPlayers = [
        { id: "p1", name: "Ruby Hoppers", color: "#ef4444", icon: "🦗" },
        { id: "p2", name: "Aqua Hoppers", color: "#06b6d4", icon: "🦗" },
        { id: "p3", name: "Sunny Hoppers", color: "#f59e0b", icon: "🦗" },
        { id: "p4", name: "Amethyst Hoppers", color: "#a855f7", icon: "🦗" }
      ];
    } else if (presetId === "bridges") {
      this.gameConfig = JSON.parse(JSON.stringify(WATER_LEAVES_BRIDGES_JSON));
      this.setupPlayers = [
        { id: "p1", name: "Emerald Frogs", color: "#10b981", icon: "🐸" },
        { id: "p2", name: "Azure Frogs", color: "#3b82f6", icon: "🐸" },
        { id: "p3", name: "Golden Frogs", color: "#f59e0b", icon: "🐸" },
        { id: "p4", name: "Coral Frogs", color: "#f43f5e", icon: "🐸" }
      ];
    } else if (this.pluginPresets[presetId]) {
      this.gameConfig = JSON.parse(JSON.stringify(this.pluginPresets[presetId]));
      const { min = 2, max = 4 } = this.gameConfig.meta.players || {};
      this.playerCount = Math.min(max, Math.max(min, this.playerCount));
      this.setupPlayers = JSON.parse(JSON.stringify(this.gameConfig.meta.playerPresets || DEFAULT_PLAYER_PRESETS));
    }
    this.jsonEditorText = JSON.stringify(this.gameConfig, null, 2);
    this.jsonError = "";
  }

  setPlayerCount(count) {
    this.playerCount = count;
  }

  updatePlayerName(index, newName) {
    this.setupPlayers[index].name = newName;
    this.requestUpdate();
  }

  startGame() {
    if (this.plugin) { this.startPluginGame(); return; }
    const activePlayers = [];
    const spawnPoints = this.gameConfig.spawnPoints || [];
    const maxHp = this.gameConfig.rules?.maxHp || 3;
    const isTrack = this.isTrackGame;
    const pawnsPerPlayer = this.gameConfig.meta.pawnsPerPlayer || (isTrack ? (this.isHoppers ? 3 : 2) : 1);
    const offBoardStart = isTrack && !!this.gameConfig.rules?.startsOffBoard;

    for (let i = 0; i < this.playerCount; i++) {
      const p = this.setupPlayers[i];
      const startPos = spawnPoints[i] || (this.gameConfig.meta.gridType === "hex" ? { q: 0, r: 0 } : { x: 0, y: 0 });
      const pawns = [];
      if (isTrack) {
        for (let k = 0; k < pawnsPerPlayer; k++) {
          const startsActive = !offBoardStart && k === 0;
          pawns.push({
            id: `p${i}_pawn${k}`,
            name: `${p.name} #${k + 1}`,
            shortName: `${p.name[0] || 'P'}${k + 1}`,
            step: startsActive ? 0 : -1,
            status: startsActive ? "active" : "reserve"
          });
        }
      }

      const isHexBattle = (this.selectedPresetId === 'battle' || this.gameConfig?.meta?.id === 'hex_battle_arena');
      let initialInv = { gold: 2 };

      if (isHexBattle) {
        // Combat abilities are consumable resources: each player starts with a random set of 3 + 1 Territory Flag
        const COMBAT_KEYS = ['attack_phys', 'attack_magic', 'defend_phys', 'defend_magic', 'counter_phys', 'counter_magic'];
        initialInv = {
          attack_phys: 0,
          attack_magic: 0,
          defend_phys: 0,
          defend_magic: 0,
          counter_phys: 0,
          counter_magic: 0,
          flag: 1,
          gold: 2
        };
        for (let r = 0; r < 3; r++) {
          const randKey = COMBAT_KEYS[Math.floor(Math.random() * COMBAT_KEYS.length)];
          initialInv[randKey] = (initialInv[randKey] || 0) + 1;
        }
      } else {
        initialInv = {
          sword: 1,
          shield: 1,
          spell: 1,
          gold: 2
        };
      }

      activePlayers.push({
        id: p.id,
        name: p.name || `Player ${i + 1}`,
        color: p.color,
        icon: p.icon,
        position: isTrack ? { step: 0, x: -240, y: 180 } : { ...startPos },
        hp: maxHp,
        maxHp: maxHp,
        inventory: initialInv,
        frozen: false,
        instantFightResult: null,
        hand: [],
        pawns: pawns
      });
    }

    this.gameConfig.players = activePlayers;
    this.activePlayerIndex = 0;
    this.selectedPawnIndex = 0;
    this.diceValue = 1;
    this.diceRolling = false;
    this.drawnMovementCard = null;
    this.currentBattle = null;
    this.validMoves = [];
    this.remainingSteps = 0;
    this.hasPickedThisTurn = false;
    this.winner = null;
    this.passTurnModal = false;
    this.tokenModalOpen = false;
    this.marketModalOpen = false;
    this.pandoraModal = null;
    this.frozenModalPlayer = null;
    this.gameStarted = true;
    this.activeTab = "game";
    this.pan = { x: 0, y: 0 };
    // (isHexBattle above is scoped to the player loop, so recompute it here)
    const isHexBattleGame = (this.selectedPresetId === 'battle' || this.gameConfig?.meta?.id === 'hex_battle_arena');
    this.zoom = this.isSafari ? 1.05 : (isTrack ? 0.95 : (isHexBattleGame ? 0.70 : 0.9));

    if (this.gameConfig?.board?.jumpHoles) {
      this.jumpHoles = JSON.parse(JSON.stringify(this.gameConfig.board.jumpHoles));
    } else {
      this.jumpHoles = [];
    }

    if (isTrack) {
      this.dialStep = this.gameConfig.board.dial?.currentStep || 0;
      this.dialRotation = 0;
      const initialDialState = this.gameConfig.board.dial?.states?.[this.dialStep];
      this.openHoles = initialDialState?.openHoles ? [...initialDialState.openHoles] : [];
      this.activeBridges = initialDialState?.activeBridges ? [...initialDialState.activeBridges] : (this.gameConfig.board.bridges?.filter(b => b.active).map(b => b.id) || []);
      this.selectedPawnIndex = 0;
    }

    if (this.isSafari) {
      this.initSafariGame();
      this.turnPhase = "action";
      return;
    }

    if (this.isNebula) {
      this.initNebulaGame();
      return;
    }

    if (this.movementMode === "dice") {
      this.turnPhase = "roll";
      this.addLog(`Game Started! It is ${this.activePlayer.name}'s turn. Tap "THROW DICE" below!`);
    } else {
      this.turnPhase = "draw";
      this.addLog(`Game Started! It is ${this.activePlayer.name}'s turn. Tap "DRAW CARD" below!`);
    }
  }

  returnToLobby() {
    this.pluginState = null;
    this.pluginUi = {};
    this.stopSafariTimer();
    this.stopNebulaAnimation();
    this.safariShiftModal = null;
    this.safariFeedbackModal = null;
    this.safariVictoryModal = null;
    this.nebulaInspectingCard = null;
    this.nebulaInspectingPile = null;
    this.nebulaScoringRevealed = null;
    this.nebulaEndPhase = "";
    this.nebulaAwardedTrophies = { p1: [], p2: [] };
    this.gameStarted = false;
    this.winner = null;
    this.currentBattle = null;
    this.passTurnModal = false;
    this.tokenModalOpen = false;
    this.marketModalOpen = false;
    this.pandoraModal = null;
    this.frozenModalPlayer = null;
    this.jumpHoles = [];
    this.activeTab = "game";
  }

  // ==========================================
  // NEBULA NEIGHBORS GAME ENGINE
  // ==========================================

  initNebulaGame() {
    this.stopNebulaAnimation();
    const rawCards = this.gameConfig.components?.decks?.[0]?.cards || [];
    // Shuffle the 40 double-sided cards
    const shuffled = [...rawCards].sort(() => Math.random() - 0.5);
    this.nebulaPiles = {
      deck_left: shuffled.slice(0, 20),
      deck_right: shuffled.slice(20, 40)
    };
    this.nebulaStacks = {
      [this.gameConfig.players[0].id]: [],
      [this.gameConfig.players[1].id]: []
    };
    this.nebulaInspectingCard = null;
    this.nebulaInspectingPile = null;
    this.nebulaCardFlipped = false;
    this.nebulaScoringRevealed = null;
    this.nebulaEndPhase = "";
    this.nebulaAwardedTrophies = { p1: [], p2: [] };
    this.turnPhase = "choose_pile";
    this.playNebulaDeploySound();
    this.addLog(`🛸 Nebula Neighbors launched! ${this.activePlayer.name}: Choose Sector Alpha (🌌) or Sector Beta (🌀) to draw!`);
  }

  chooseNebulaPile(pileId) {
    if (this.turnPhase !== "choose_pile") return;
    const pile = this.nebulaPiles[pileId];
    if (!pile || pile.length === 0) {
      this.addLog(`⚠️ That sector pile is empty! Choose the other sector.`);
      return;
    }

    const card = pile.pop();
    this.nebulaInspectingCard = card;
    this.nebulaInspectingPile = pileId;
    this.nebulaCardFlipped = false;
    this.turnPhase = "inspect_both_sides";
    this.playCardFlipSound();
    const pileName = pileId === "deck_left" ? "Sector Alpha 🌌" : "Sector Beta 🌀";
    this.addLog(`${this.activePlayer.name} drew a double-sided card from ${pileName}! Inspect both sides!`);
    this.requestUpdate();
  }

  flipNebulaCard() {
    this.nebulaCardFlipped = !this.nebulaCardFlipped;
    this.playCardFlipSound();
    this.requestUpdate();
  }

  deployNebulaCard(useCurrentFacing = true, forceFace = null) {
    if (!this.nebulaInspectingCard) return;
    const card = this.nebulaInspectingCard;
    const activeFace = forceFace || (this.nebulaCardFlipped ? card.back : card.front);
    const otherFace = (activeFace === card.front) ? card.back : card.front;
    const activeP = this.activePlayer;
    const oppP = this.opponentPlayer;

    const deployedItem = {
      cardId: card.id,
      face: activeFace,
      reverse: otherFace,
      deployedBy: activeP.id
    };

    if (activeFace.type === "hazard") {
      // Space Junk must be slapped face-up on opponent's scoring stack!
      this.nebulaStacks[oppP.id].push(deployedItem);
      this.playSpaceJunkSound();
      this.addLog(`☄️ TAKE THAT! ${activeP.name} slapped Space Junk (${activeFace.name}) onto ${oppP.name}'s stack!`);
    } else {
      // Alien/Tech is deployed face-up onto personal scoring stack!
      this.nebulaStacks[activeP.id].push(deployedItem);
      this.playNebulaDeploySound();
      this.addLog(`🚀 ${activeP.name} deployed ${activeFace.icon} ${activeFace.name} to their scoring stack!`);
    }

    this.nebulaInspectingCard = null;
    this.nebulaInspectingPile = null;
    this.nebulaCardFlipped = false;

    // Check End Game Trigger: The moment either central pile runs out
    const leftCount = this.nebulaPiles.deck_left.length;
    const rightCount = this.nebulaPiles.deck_right.length;

    if (leftCount === 0 || rightCount === 0) {
      this.triggerNebulaEndGame(leftCount === 0 ? "Sector Alpha 🌌" : "Sector Beta 🌀");
    } else {
      // Advance turn to opponent
      this.activePlayerIndex = (this.activePlayerIndex + 1) % this.gameConfig.players.length;
      this.turnPhase = "choose_pile";
      this.addLog(`🛸 It is now ${this.activePlayer.name}'s turn! Choose Sector Alpha or Beta.`);
    }
    this.requestUpdate();
  }

  stopNebulaAnimation() {
    if (this._nebulaAnimTimeouts) {
      this._nebulaAnimTimeouts.forEach(t => clearTimeout(t));
    }
    this._nebulaAnimTimeouts = [];
  }

  queueNebulaAnim(fn, delay) {
    if (!this._nebulaAnimTimeouts) this._nebulaAnimTimeouts = [];
    const t = setTimeout(() => {
      fn();
      this.requestUpdate();
    }, delay);
    this._nebulaAnimTimeouts.push(t);
  }

  skipNebulaAnimation() {
    this.stopNebulaAnimation();
    if (!this.nebulaScoringRevealed) return;
    const res = this.nebulaScoringRevealed;
    this.nebulaAwardedTrophies = {
      p1: res.familyResults.filter(r => r.winnerId === res.p1.player.id),
      p2: res.familyResults.filter(r => r.winnerId === res.p2.player.id)
    };
    this.nebulaEndPhase = "winner";
    this.requestUpdate();
  }

  triggerNebulaEndGame(exhaustedPileName) {
    this.stopNebulaAnimation();
    this.playPandoraSound();
    const p1 = this.gameConfig.players[0];
    const p2 = this.gameConfig.players[1];
    const p1Stack = this.nebulaStacks[p1.id] || [];
    const p2Stack = this.nebulaStacks[p2.id] || [];

    const countFamily = (stack, fam) => stack.filter(item => item.face?.family === fam).length;
    const countHazards = (stack) => stack.filter(item => item.face?.type === "hazard").length;

    const families = [
      { id: "alien_green", icon: "👽", name: "Green Martian" },
      { id: "alien_pixel", icon: "👾", name: "Pixel Invader" },
      { id: "robot", icon: "🤖", name: "Scrap Bot" },
      { id: "ufo", icon: "🛸", name: "Saucer Scout" }
    ];

    const familyResults = families.map(fam => {
      const p1Count = countFamily(p1Stack, fam.id);
      const p2Count = countFamily(p2Stack, fam.id);
      let winnerId = null;
      let winnerName = "Tied";
      if (p1Count > p2Count) {
        winnerId = p1.id;
        winnerName = p1.name;
      } else if (p2Count > p1Count) {
        winnerId = p2.id;
        winnerName = p2.name;
      }
      return {
        ...fam,
        p1Count,
        p2Count,
        winnerId,
        winnerName
      };
    });

    const p1Junk = countHazards(p1Stack);
    const p2Junk = countHazards(p2Stack);

    // Calculate Trophies won
    let p1Trophies = familyResults.filter(r => r.winnerId === p1.id).length;
    let p2Trophies = familyResults.filter(r => r.winnerId === p2.id).length;

    // Space Junk Penalty: Whoever collected the MOST ☄️ Space Junk loses 1 earned Trophy
    let junkPenaltyPlayerId = null;
    let junkPenaltyMessage = "No penalty (equal junk debris).";

    if (p1Junk > p2Junk) {
      junkPenaltyPlayerId = p1.id;
      p1Trophies = Math.max(0, p1Trophies - 1);
      junkPenaltyMessage = `${p1.name} collected the most Space Junk (${p1Junk} vs ${p2Junk}) and loses 1 Dominion Trophy!`;
    } else if (p2Junk > p1Junk) {
      junkPenaltyPlayerId = p2.id;
      p2Trophies = Math.max(0, p2Trophies - 1);
      junkPenaltyMessage = `${p2.name} collected the most Space Junk (${p2Junk} vs ${p1Junk}) and loses 1 Dominion Trophy!`;
    }

    let overallWinner = null;
    if (p1Trophies > p2Trophies) {
      overallWinner = p1;
    } else if (p2Trophies > p1Trophies) {
      overallWinner = p2;
    }

    this.nebulaScoringRevealed = {
      exhaustedPileName,
      familyResults,
      p1: { player: p1, totalCards: p1Stack.length, junk: p1Junk, finalTrophies: p1Trophies },
      p2: { player: p2, totalCards: p2Stack.length, junk: p2Junk, finalTrophies: p2Trophies },
      junkPenaltyPlayerId,
      junkPenaltyMessage,
      overallWinner
    };

    if (overallWinner) {
      this.winner = {
        name: overallWinner.name,
        color: overallWinner.color,
        icon: overallWinner.icon
      };
    } else {
      this.winner = {
        name: "Galactic Balance (Draw!)",
        color: "#f59e0b",
        icon: "🤝"
      };
    }

    // Start Step-by-Step Animated Unpacking & Counting Sequence
    this.startNebulaEndGameAnimation();
  }

  startNebulaEndGameAnimation() {
    this.stopNebulaAnimation();
    this.nebulaEndPhase = "unpack";
    this.nebulaAwardedTrophies = { p1: [], p2: [] };
    this.nebulaAnimFamilyIndex = 0;
    this.nebulaAnimCountP1 = 0;
    this.nebulaAnimCountP2 = 0;
    this.addLog(`📦 Unpacking personal stacks! Laying out all drafted alien cards...`);
    this.playCardFlipSound();
    this.requestUpdate();

    let cumulativeDelay = 2200;

    const res = this.nebulaScoringRevealed;
    const families = res.familyResults;

    families.forEach((fam, fIdx) => {
      // Step: focus on this family
      this.queueNebulaAnim(() => {
        this.nebulaEndPhase = "count_family";
        this.nebulaAnimFamilyIndex = fIdx;
        this.nebulaAnimCountP1 = 0;
        this.nebulaAnimCountP2 = 0;
        this.addLog(`🔍 Tallying ${fam.icon} ${fam.name}...`);
        this.playCardFlipSound();
      }, cumulativeDelay);
      cumulativeDelay += 600;

      // Increment counters tick-by-tick
      const maxCount = Math.max(fam.p1Count, fam.p2Count, 1);
      for (let step = 1; step <= maxCount; step++) {
        const curStep = step;
        this.queueNebulaAnim(() => {
          if (curStep <= fam.p1Count) this.nebulaAnimCountP1 = curStep;
          if (curStep <= fam.p2Count) this.nebulaAnimCountP2 = curStep;
          this.playCoinSound();
        }, cumulativeDelay);
        cumulativeDelay += 280;
      }

      // Trophy awarding
      cumulativeDelay += 350;
      this.queueNebulaAnim(() => {
        if (fam.winnerId === res.p1.player.id) {
          this.nebulaAwardedTrophies = {
            ...this.nebulaAwardedTrophies,
            p1: [...this.nebulaAwardedTrophies.p1, fam]
          };
          this.playSuccessChime();
          this.addLog(`🏆 ${fam.icon} ${fam.name} Trophy awarded to ${res.p1.player.name}! (${fam.p1Count} vs ${fam.p2Count})`);
        } else if (fam.winnerId === res.p2.player.id) {
          this.nebulaAwardedTrophies = {
            ...this.nebulaAwardedTrophies,
            p2: [...this.nebulaAwardedTrophies.p2, fam]
          };
          this.playSuccessChime();
          this.addLog(`🏆 ${fam.icon} ${fam.name} Trophy awarded to ${res.p2.player.name}! (${fam.p2Count} vs ${fam.p1Count})`);
        } else {
          this.addLog(`🤝 ${fam.icon} ${fam.name} is TIED (${fam.p1Count} each)! Dominion shared.`);
        }
      }, cumulativeDelay);
      cumulativeDelay += 1300;
    });

    // Space Junk Hazard Phase
    this.queueNebulaAnim(() => {
      this.nebulaEndPhase = "junk_penalty";
      this.nebulaAnimCountP1 = 0;
      this.nebulaAnimCountP2 = 0;
      this.addLog(`☄️ Inspecting Space Junk debris penalties...`);
      this.playSpaceJunkSound();
    }, cumulativeDelay);
    cumulativeDelay += 600;

    const maxJunk = Math.max(res.p1.junk, res.p2.junk, 1);
    for (let step = 1; step <= maxJunk; step++) {
      const curStep = step;
      this.queueNebulaAnim(() => {
        if (curStep <= res.p1.junk) this.nebulaAnimCountP1 = curStep;
        if (curStep <= res.p2.junk) this.nebulaAnimCountP2 = curStep;
        this.playSpaceJunkSound();
      }, cumulativeDelay);
      cumulativeDelay += 260;
    }

    cumulativeDelay += 500;
    this.queueNebulaAnim(() => {
      if (res.junkPenaltyPlayerId) {
        this.playDamageSound();
        this.addLog(`💥 PENALTY: ${res.junkPenaltyMessage}`);
      } else {
        this.addLog(`⚖️ Space Junk tied! No penalty applied.`);
      }
    }, cumulativeDelay);
    cumulativeDelay += 1800;

    // Winner Ceremony Phase
    this.queueNebulaAnim(() => {
      this.nebulaEndPhase = "winner";
      this.playRuleShiftChime();
      if (res.overallWinner) {
        this.addLog(`👑 ${res.overallWinner.name} wins Galactic Dominion!`);
      } else {
        this.addLog(`🤝 Galactic Balance maintained! Draw game!`);
      }
    }, cumulativeDelay);
  }

  // ==========================================
  // SAFARI DCCS COGNITIVE GAME ENGINE
  // ==========================================

  initSafariGame() {
    this.safariActiveRule = this.gameConfig.rules?.initialRule || "color";
    const baseCards = this.gameConfig.components?.decks?.[0]?.cards || [];
    // Shuffle cards
    this.safariDeck = [...baseCards].sort(() => Math.random() - 0.5);
    this.safariSortedCards = [];
    this.safariChests = { chest_1: [], chest_2: [], chest_3: [], chest_4: [] };
    this.safariMistakes = 0;
    this.safariStreak = 0;
    this.safariRuleShiftCount = 0;
    this.safariShiftModal = null;
    this.safariFeedbackModal = null;
    this.safariVictoryModal = null;
    this.safariTimeTotal = (this.safariTargetMinutes || 10) * 60;
    this.safariTimeRemaining = this.safariTimeTotal;
    this.safariActiveCard = this.safariDeck.pop() || null;
    this.startSafariTimer();
    this.playRuleShiftChime();
    this.addLog(`🦁 Safari Expedition begins! Active Rule: COLOR (Farbe) 🎨. Sort cards into matching chests before time expires!`);
  }

  startSafariTimer() {
    this.stopSafariTimer();
    this.safariTimerRunning = true;
    this.safariTimerInterval = setInterval(() => {
      if (this.safariTimeRemaining > 0) {
        this.safariTimeRemaining--;
        this.requestUpdate();
      } else {
        this.stopSafariTimer();
        this.triggerSafariTimeOut();
      }
    }, 1000);
  }

  stopSafariTimer() {
    if (this.safariTimerInterval) {
      clearInterval(this.safariTimerInterval);
      this.safariTimerInterval = null;
    }
    this.safariTimerRunning = false;
  }

  toggleSafariTimer() {
    if (this.safariTimerRunning) {
      this.stopSafariTimer();
      this.addLog("⏸️ Countdown timer paused.");
    } else {
      this.startSafariTimer();
      this.addLog("▶️ Countdown timer resumed.");
    }
    this.requestUpdate();
  }

  rollSafariDice() {
    if (this.diceRolling) return;
    this.diceRolling = true;
    this.playDiceSound();

    let rolls = 0;
    const interval = setInterval(() => {
      this.diceValue = Math.floor(Math.random() * 3) + 1; // Friendly 1, 2, or 3 steps for safari
      this.requestUpdate();
      rolls++;
      if (rolls >= 6) {
        clearInterval(interval);
        this.diceRolling = false;
        this.turnPhase = "move";
        this.computeValidMoves(this.diceValue);
        this.addLog(`🎲 ${this.activePlayer.name} rolled ${this.diceValue}! Tap a glowing savanna tile to move your guide.`);
        this.requestUpdate();
      }
    }, 70);
  }

  formatTime(seconds) {
    const mins = Math.floor(Math.max(0, seconds) / 60);
    const secs = Math.floor(Math.max(0, seconds) % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }

  getChestMeta(chestId) {
    return this.gameConfig.components?.chests?.find(c => c.id === chestId) || null;
  }

  getChestCurrentTitle(chest) {
    if (!chest) return "";
    return this.safariActiveRule === "color" ? chest.colorName : chest.categoryName;
  }

  getChestCurrentIcon(chest) {
    if (!chest) return "📦";
    return this.safariActiveRule === "color" ? chest.colorIcon : chest.catIcon;
  }

  getChestCurrentBg(chest) {
    if (!chest) return "#334155";
    return this.safariActiveRule === "color" ? chest.colorBg : chest.catBg;
  }

  getCategoryExemplars(categoryKey) {
    switch (categoryKey) {
      case "living": return ["🦁", "🐸", "🦜", "🐟"];
      case "vehicle": return ["🚗", "⛵", "🚜", "✈️"];
      case "clothing": return ["🧢", "👖", "🧥", "👕"];
      case "food": return ["🍌", "🍎", "🫐", "🍐"];
      default: return [];
    }
  }

  getExpectedChest(card, rule) {
    if (!card) return null;
    const chests = this.gameConfig.components?.chests || [];
    if (rule === "color") {
      const match = chests.find(c => c.colorKey === card.color);
      return match ? match.id : "chest_1";
    } else {
      const match = chests.find(c => c.categoryKey === card.category);
      return match ? match.id : "chest_1";
    }
  }

  sortCurrentCard(targetChestId) {
    if (!this.safariActiveCard || this.safariVictoryModal) return;

    const card = this.safariActiveCard;
    const expectedChestId = this.getExpectedChest(card, this.safariActiveRule);
    const prevRule = this.safariActiveRule === "color" ? "category" : "color";
    const prevExpectedChestId = this.getExpectedChest(card, prevRule);
    const targetChest = this.getChestMeta(targetChestId);

    // Move guide pawn to the chest tile on the board
    const targetTile = this.gameConfig.board?.tiles?.find(t => t.type === "chest" && t.chestId === targetChestId);
    if (targetTile) {
      this.activePlayer.position = { x: targetTile.x, y: targetTile.y };
    }

    if (targetChestId === expectedChestId) {
      // Correct sort!
      this.playSuccessChime();
      this.safariStreak++;
      if (!this.safariChests[targetChestId]) this.safariChests[targetChestId] = [];
      this.safariChests[targetChestId].push(card);
      this.safariSortedCards.push(card);

      const targetTitle = this.getChestCurrentTitle(targetChest);
      this.addLog(`✅ Super! ${this.activePlayer.name} delivered "${card.de} (${card.en})" to ${targetTitle}!`);

      // Switch turn to next guide
      this.activePlayerIndex = (this.activePlayerIndex + 1) % this.playerCount;

      // Check win condition
      if (this.safariSortedCards.length >= 16 || this.safariDeck.length === 0) {
        this.safariActiveCard = null;
        this.triggerSafariVictory();
        return;
      }

      // Check auto rule shift threshold (e.g. at 6 cards and 12 cards)
      const threshold = this.gameConfig.rules?.autoShiftThreshold || 6;
      if (this.safariSortedCards.length === threshold || this.safariSortedCards.length === threshold * 2) {
        this.triggerRuleShift();
      }

      // Draw next card
      this.safariActiveCard = this.safariDeck.pop() || null;
      this.turnPhase = "action";
      this.requestUpdate();
    } else {
      // Incorrect sort - DCCS Perseveration check!
      this.safariMistakes++;
      this.safariStreak = 0;
      this.playGentleAlert();

      const isPerseveration = (targetChestId === prevExpectedChestId);
      if (isPerseveration) {
        this.safariFeedbackModal = {
          title: "🧠 DCCS Mind Shift Moment!",
          isPerseveration: true,
          badge: "Rule Switch Challenge",
          message: `You sorted by ${prevRule.toUpperCase()} (the old rule)!\n\nRemember, the rule has changed! Look closely at the ${this.safariActiveRule === "color" ? "COLOR 🎨" : "CATEGORY (Living, Vehicle, Clothing, Food) 🦁"} of "${card.de}".`,
          card: card
        };
        this.addLog(`⚠️ DCCS Perseveration: Tried sorting by old ${prevRule.toUpperCase()} rule instead of active ${this.safariActiveRule.toUpperCase()} rule.`);
      } else {
        this.safariFeedbackModal = {
          title: "🔍 Take a Closer Look!",
          isPerseveration: false,
          badge: "Sorting Reminder",
          message: `"${card.de} (${card.en})" doesn't belong in that chest. We are currently sorting strictly by ${this.safariActiveRule === "color" ? "COLOR (Farbe)" : "CATEGORY (Kategorie)"}!`,
          card: card
        };
        this.addLog(`⚠️ Incorrect chest chosen for "${card.de}".`);
      }
      this.requestUpdate();
    }
  }

  triggerRuleShift() {
    this.safariRuleShiftCount++;
    const oldRule = this.safariActiveRule;
    this.safariActiveRule = oldRule === "color" ? "category" : "color";
    this.playRuleShiftChime();

    this.safariShiftModal = {
      title: "🔔 RULE SHIFT! / REGELWECHSEL!",
      newRule: this.safariActiveRule,
      subtitle: this.safariActiveRule === "category"
        ? "Attention Guides! Stop sorting by Color! Now sort strictly by CATEGORY (Animals 🦁, Vehicles 🚗, Clothing 👕, Food 🍎)!"
        : "Attention Guides! Stop sorting by Category! Now sort strictly by COLOR (Red 🔴, Blue 🔵, Yellow 🟡, Green 🟢)!"
    };

    this.addLog(`🔔 RULE SHIFT: Switched from ${oldRule.toUpperCase()} to ${this.safariActiveRule.toUpperCase()}!`);
    this.requestUpdate();
  }

  triggerSafariVictory() {
    this.stopSafariTimer();
    this.playSuccessChime();
    const elapsed = this.safariTimeTotal - this.safariTimeRemaining;
    this.safariVictoryModal = {
      won: true,
      title: "🎉 SAFARI EXPEDITION COMPLETE!",
      message: `Outstanding teamwork, Rangers! You sorted all 16 items in ${this.formatTime(elapsed)} with ${this.safariMistakes} learning moments. Your cognitive flexibility and vocabulary are exceptional!`,
      elapsedTime: this.formatTime(elapsed),
      mistakes: this.safariMistakes,
      sortedCount: this.safariSortedCards.length
    };
    this.winner = { name: "Safari Guides Team", color: "#10b981", icon: "🏆" };
    this.addLog(`🎉 SAFARI VICTORY! All 16 items sorted in ${this.formatTime(elapsed)}!`);
    this.requestUpdate();
  }

  triggerSafariTimeOut() {
    this.playGentleAlert();
    this.safariVictoryModal = {
      won: false,
      title: "⏰ TIME'S UP! / ZEIT VORBEI!",
      message: `Great effort, Safari Rangers! You sorted ${this.safariSortedCards.length} of 16 cards before the timer expired. Executive function builds with practice—want to try another run?`,
      elapsedTime: this.formatTime(this.safariTimeTotal),
      mistakes: this.safariMistakes,
      sortedCount: this.safariSortedCards.length
    };
    this.addLog(`⏰ TIME'S UP! Sorted ${this.safariSortedCards.length} of 16 cards.`);
    this.requestUpdate();
  }

  // ==========================================
  // CONFIGURATOR APPLY & VALIDATION
  // ==========================================

  applyJsonConfig(startImmediate = false) {
    try {
      const parsed = JSON.parse(this.jsonEditorText);
      if (parsed.meta?.engine) {
        // Declarative game: the engine, not the tile board, defines what is required.
        if (!parsed.rules) throw new Error("Missing required field: 'rules'");
        const problems = validateDeclaration(parsed);
        if (problems.length) throw new Error(problems.join(' | '));
        const { min = 2, max = 4 } = parsed.meta.players || {};
        this.playerCount = Math.min(max, Math.max(min, this.playerCount));
        if (parsed.meta.playerPresets) this.setupPlayers = JSON.parse(JSON.stringify(parsed.meta.playerPresets));
      } else if (!parsed.meta || !parsed.board?.tiles || !parsed.rules) {
        throw new Error("Missing required fields: 'meta', 'board.tiles', or 'rules'");
      }
      this.gameConfig = parsed;
      this.jsonError = "";
      if (startImmediate) {
        this.startGame();
      } else {
        this.activeTab = "game";
        this.addLog("Custom game declaration applied successfully!");
      }
    } catch (e) {
      this.jsonError = `JSON Error: ${e.message}`;
    }
  }

  // ==========================================
  // GAMEPLAY STATE MACHINE: DICE, CARDS & COMBAT
  // ==========================================

  rollDice() {
    if (this.diceRolling || this.turnPhase !== "roll") return;
    this.diceRolling = true;
    this.playDiceSound();

    let rolls = 0;
    const diceConfig = this.gameConfig.components?.dice;
    const customFaces = diceConfig?.faces;
    const sides = diceConfig?.sides || 6;

    const interval = setInterval(() => {
      if (customFaces && customFaces.length > 0) {
        this.diceValue = customFaces[Math.floor(Math.random() * customFaces.length)];
      } else {
        this.diceValue = Math.floor(Math.random() * sides) + 1;
      }
      this.requestUpdate();
      rolls++;
      if (rolls >= 8) {
        clearInterval(interval);
        this.diceRolling = false;

        // Special dial trigger dice face
        if (this.diceValue === "🌻" || this.diceValue === "🌊" || this.diceValue === "🌉" || this.diceValue === "🔄") {
          this.addLog(`${this.activePlayer.name} rolled [${this.diceValue}]! The dial rotates!`);
          this.turnDial("dice");
          this.turnPhase = "action";
          this.requestUpdate();
          return;
        }

        const steps = typeof this.diceValue === "number" ? this.diceValue : (parseInt(this.diceValue) || 1);
        this.remainingSteps = steps;
        this.hasPickedThisTurn = false;
        this.turnPhase = "move";
        this.computeValidMoves(steps);
        this.addLog(`${this.activePlayer.name} rolled ${steps}! Tap a glowing tile to hop (${steps} steps available).`);
        this.requestUpdate();
      }
    }, 70);
  }

  drawMovementCard() {
    if (this.turnPhase !== "draw") return;
    this.playDiceSound();
    const deck = this.gameConfig.components?.decks?.find(d => d.isMovementDeck) || this.gameConfig.components?.decks?.[0];
    if (!deck || !deck.cards || deck.cards.length === 0) {
      this.computeValidMoves(2);
      this.turnPhase = "move";
      return;
    }

    const card = deck.cards[Math.floor(Math.random() * deck.cards.length)];
    this.drawnMovementCard = card;

    if (card.dialTurn) {
      this.addLog(`${this.activePlayer.name} drew [${card.name}]! Tap the card or dial to turn.`);
      this.turnPhase = "move";
      this.requestUpdate();
      return;
    }

    const steps = card.movementSteps || 1;
    this.diceValue = steps;
    this.turnPhase = "move";
    this.computeValidMoves(steps);
    this.addLog(`${this.activePlayer.name} drew [${card.name}]: +${steps} steps! Tap card or glowing bubble to hop.`);
    this.requestUpdate();
  }

  async handleCardModalClick() {
    const card = this.drawnMovementCard;
    if (!card) return;

    if (card.dialTurn) {
      this.drawnMovementCard = null;
      await this.turnDial("card");
      return;
    }

    const steps = card.movementSteps || 1;
    const p = this.activePlayer;
    let chosenPawn = (p.pawns || []).find(pw => pw.status === "active") || (p.pawns || []).find(pw => pw.status === "reserve");
    if (this.selectedPawnIndex !== null && p.pawns?.[this.selectedPawnIndex]) {
      const candidate = p.pawns[this.selectedPawnIndex];
      if (candidate.status === "active" || candidate.status === "reserve") {
        chosenPawn = candidate;
      }
    }

    if (chosenPawn) {
      await this.executeTrackHop(p, chosenPawn, steps);
    }
  }

  computeValidMoves(steps) {
    const p = this.activePlayer;

    if (this.isTrackGame) {
      const tiles = this.gameConfig.board.tiles || [];
      const maxStep = tiles.length - 1;
      const validTargets = [];

      // Ensure an active or reserve pawn is selected
      if (this.selectedPawnIndex === null || !p.pawns?.[this.selectedPawnIndex] || (p.pawns[this.selectedPawnIndex].status !== 'active' && p.pawns[this.selectedPawnIndex].status !== 'reserve')) {
        const firstActiveIdx = (p.pawns || []).findIndex(pw => pw.status === 'active');
        if (firstActiveIdx !== -1) {
          this.selectedPawnIndex = firstActiveIdx;
        } else {
          const firstReserveIdx = (p.pawns || []).findIndex(pw => pw.status === 'reserve');
          this.selectedPawnIndex = firstReserveIdx !== -1 ? firstReserveIdx : 0;
        }
      }

      const chosenPawn = (this.selectedPawnIndex !== null && p.pawns?.[this.selectedPawnIndex]);
      if (chosenPawn && (chosenPawn.status === 'active' || chosenPawn.status === 'reserve')) {
        const move = this.computeTrackMove(chosenPawn, steps);
        if (move.tile) validTargets.push(move.tile);
      } else {
        (p.pawns || []).forEach(pawn => {
          if (pawn.status === "reserve" || pawn.status === "active") {
            const move = this.computeTrackMove(pawn, steps);
            if (move.tile && !validTargets.some(vt => vt.stepIndex === move.tile.stepIndex)) {
              validTargets.push(move.tile);
            }
          }
        });
      }

      this.validMoves = validTargets;
      return;
    }

    const isHex = this.gameConfig.meta.gridType === "hex";
    const tiles = this.gameConfig.board.tiles;

    if (isHex) {
      // Hex BFS Pathfinding:
      // In axial hex coordinates, 6 neighbors: (+1, 0), (-1, 0), (0, +1), (0, -1), (+1, -1), (-1, +1)
      // Normal step onto walkable tile costs 1 step.
      // Mountains/peaks block movement completely: pawns MUST path around peaks!
      const HEX_DIRS = [
        { dq: 1, dr: 0 },
        { dq: -1, dr: 0 },
        { dq: 0, dr: 1 },
        { dq: 0, dr: -1 },
        { dq: 1, dr: -1 },
        { dq: -1, dr: 1 }
      ];

      const tileMap = new Map();
      tiles.forEach(t => tileMap.set(`${t.q},${t.r}`, t));

      const startKey = `${p.position.q},${p.position.r}`;
      const minCost = new Map();
      minCost.set(startKey, 0);

      const queue = [{ q: p.position.q, r: p.position.r, cost: 0 }];

      while (queue.length > 0) {
        const curr = queue.shift();
        if (curr.cost >= steps) continue;

        for (const dir of HEX_DIRS) {
          const nq = curr.q + dir.dq;
          const nr = curr.r + dir.dr;
          const nKey = `${nq},${nr}`;
          const neighbor = tileMap.get(nKey);

          // ONLY traverse neighboring tiles that do NOT block movement (cannot walk or jump through mountain peaks)
          if (neighbor && !neighbor.blocksMovement) {
            const newCost = curr.cost + 1;
            if (newCost <= steps && (!minCost.has(nKey) || newCost < minCost.get(nKey))) {
              minCost.set(nKey, newCost);
              queue.push({ q: nq, r: nr, cost: newCost });
            }
          }
        }

        // 3. Jump Hole Warp traversal in pathfinding (unidirectional portals)
        const currentTile = tileMap.get(`${curr.q},${curr.r}`);
        if (currentTile && currentTile.type === "jumphole") {
          const hole = (this.jumpHoles || []).find(h => h.id === currentTile.holeId);
          if (hole) {
            const isEntrance = (hole.direction === "A_to_B" && currentTile.end === "A") || (hole.direction === "B_to_A" && currentTile.end === "B");
            if (isEntrance) {
              const dest = currentTile.end === "A" ? hole.tileB : hole.tileA;
              const dKey = `${dest.q},${dest.r}`;
              const destTile = tileMap.get(dKey);
              if (destTile && !destTile.blocksMovement) {
                const warpCost = curr.cost + 1;
                if (warpCost <= steps && (!minCost.has(dKey) || warpCost < minCost.get(dKey))) {
                  minCost.set(dKey, warpCost);
                  queue.push({ q: dest.q, r: dest.r, cost: warpCost });
                }
              }
            }
          }
        }
      }

      this.hexPathCosts = minCost;
      this.validMoves = tiles.filter(t => {
        if (t.blocksMovement) return false;
        const key = `${t.q},${t.r}`;
        const cost = minCost.get(key);
        return cost !== undefined && cost > 0 && cost <= steps;
      });
    } else {
      // Square Grid BFS Pathfinding
      const SQ_DIRS = [
        { dx: 1, dy: 0 },
        { dx: -1, dy: 0 },
        { dx: 0, dy: 1 },
        { dx: 0, dy: -1 }
      ];

      const tileMap = new Map();
      tiles.forEach(t => tileMap.set(`${t.x},${t.y}`, t));

      const startKey = `${p.position.x},${p.position.y}`;
      const minCost = new Map();
      minCost.set(startKey, 0);

      const queue = [{ x: p.position.x, y: p.position.y, cost: 0 }];

      while (queue.length > 0) {
        const curr = queue.shift();
        if (curr.cost >= steps) continue;

        for (const dir of SQ_DIRS) {
          const nx = curr.x + dir.dx;
          const ny = curr.y + dir.dy;
          const nKey = `${nx},${ny}`;
          const neighbor = tileMap.get(nKey);

          if (neighbor && !neighbor.blocksMovement) {
            const newCost = curr.cost + 1;
            if (newCost <= steps && (!minCost.has(nKey) || newCost < minCost.get(nKey))) {
              minCost.set(nKey, newCost);
              queue.push({ x: nx, y: ny, cost: newCost });
            }
          }
        }
      }

      this.validMoves = tiles.filter(t => {
        if (t.blocksMovement) return false;
        const key = `${t.x},${t.y}`;
        const cost = minCost.get(key);
        return cost !== undefined && cost > 0 && cost <= steps;
      });
    }
  }

  isPlayerOnMarket() {
    if (!this.gameConfig?.board?.tiles) return false;
    const p = this.activePlayer;
    if (!p) return false;
    const isHex = this.gameConfig.meta.gridType === "hex";
    const currentTile = this.gameConfig.board.tiles.find(t =>
      isHex
        ? (t.q === p.position.q && t.r === p.position.r)
        : (t.x === p.position.x && t.y === p.position.y)
    );
    return currentTile?.type === "market";
  }

  buyTokenAtMarket(tokenId, cost) {
    const p = this.activePlayer;
    if ((p.inventory?.gold || 0) < cost) return;
    p.inventory.gold = (p.inventory.gold || 0) - cost;
    p.inventory[tokenId] = (p.inventory[tokenId] || 0) + 1;
    this.playCoinSound();
    let tokenName = tokenId;
    if (tokenId === 'flag') {
      tokenName = '🚩 Territory Flag';
    } else {
      const ab = HEX_COMBAT_ABILITIES[tokenId];
      tokenName = ab ? `${ab.icon} ${ab.name}` : tokenId;
    }
    this.addLog(`🏪 ${p.name} purchased ${tokenName} for ${cost} Gold!`);
    this.requestUpdate();
  }

  buyHealAtMarket(cost) {
    const p = this.activePlayer;
    const maxHp = p.maxHp || 3;
    if ((p.inventory?.gold || 0) < cost || (p.hp || 0) >= maxHp) return;
    p.inventory.gold = (p.inventory.gold || 0) - cost;
    p.hp = Math.min(maxHp, (p.hp || 0) + 1);
    this.playHealSound();
    this.addLog(`🏪 ${p.name} purchased a 💖 Healing Elixir for ${cost} Gold (+1 HP)!`);
    this.requestUpdate();
  }

  triggerMysteryTable(tableId, tile) {
    const p = this.activePlayer;
    const table = this.gameConfig.components?.mysteryTables?.find(t => t.id === tableId)
      || this.gameConfig.components?.mysteryTables?.[0];

    if (!table || !table.events || table.events.length === 0) {
      this.addLog(`📦 ${p.name} opened a mystery box, but it was empty!`);
      return;
    }

    const event = table.events[Math.floor(Math.random() * table.events.length)];
    this.playPandoraSound();

    if (event.action === "multiply_inventory") {
      const mult = event.multiplier || 2;
      const combatKeys = ['attack_phys', 'attack_magic', 'defend_phys', 'defend_magic', 'counter_phys', 'counter_magic', 'flag', 'sword', 'shield', 'spell'];
      combatKeys.forEach(k => {
        if (p.inventory?.[k]) {
          p.inventory[k] = p.inventory[k] * mult;
        }
      });
      p.inventory.gold = Math.max(2, (p.inventory.gold || 0) * mult);
    } else if (event.action === "cycle_inventory") {
      const oldSword = p.inventory.sword || 0;
      const oldShield = p.inventory.shield || 0;
      const oldSpell = p.inventory.spell || 0;
      p.inventory.sword = oldSpell;
      p.inventory.shield = oldSword;
      p.inventory.spell = oldShield;
      const oldAtkP = p.inventory.attack_phys || 0;
      p.inventory.attack_phys = p.inventory.attack_magic || 0;
      p.inventory.attack_magic = oldAtkP;
    } else if (event.action === "apply_status") {
      if (event.status === "frozen") p.frozen = true;
    } else if (event.action === "grant_gold") {
      p.inventory.gold = (p.inventory.gold || 0) + (event.amount || 10);
    } else if (event.action === "grant_combat_buff") {
      p.instantFightResult = event.buff === "instant_win" ? "win" : event.buff;
      this.playCheerSound();
    } else if (event.action === "grant_combat_curse") {
      p.instantFightResult = event.curse === "instant_lose" ? "lose" : event.curse;
      this.playDamageSound();
    } else if (event.action === "reveal_all_tiles") {
      (this.gameConfig.board.tiles || []).forEach(t => {
        t.revealed = true;
      });
      this.playMagicSound();
    } else if (event.action === "hide_all_tiles") {
      const alwaysVisible = this.gameConfig.rules?.fogOfWar?.alwaysVisibleTypes || ['mountain', 'pond', 'base', 'jumphole'];
      (this.gameConfig.board.tiles || []).forEach(t => {
        if (!alwaysVisible.includes(t.type)) {
          t.revealed = false;
        }
      });
      if (tile) tile.revealed = true;
      this.playFreezeSound();
    } else if (event.action === "swap_with_random_rival") {
      const rivals = this.gameConfig.players.filter((other, idx) =>
        idx !== this.activePlayerIndex && (other.hp ?? 3) > 0
      );
      if (rivals.length > 0) {
        const target = rivals[Math.floor(Math.random() * rivals.length)];
        const tempPos = { ...p.position };
        p.position = { ...target.position };
        target.position = tempPos;
      } else if (event.fallbackAction === "grant_gold") {
        p.inventory.gold = (p.inventory.gold || 0) + (event.fallbackAmount || 5);
      }
    }

    this.pandoraModal = {
      spell: event.id,
      icon: event.icon || "📦",
      title: event.name || "Mystery Event!",
      description: event.description || "The mystery box unleashed its secrets!"
    };
    this.addLog(`📦 ${table.name || 'MYSTERY'}: ${p.name} unleashed [${event.name}]!`);
    this.requestUpdate();
  }

  triggerPandoraBox(tile) {
    this.triggerMysteryTable("pandora_spells", tile);
  }

  selectPawn(index) {
    this.selectedPawnIndex = index;
    if (this.turnPhase === "move") {
      const p = this.activePlayer;
      const pawn = p.pawns?.[index];
      const steps = typeof this.diceValue === "number" ? this.diceValue : (parseInt(this.diceValue) || 1);
      if (pawn && (pawn.status === "reserve" || pawn.status === "active")) {
        const move = this.computeTrackMove(pawn, steps);
        this.validMoves = move.tile ? [move.tile] : [];
        const fromLabel = pawn.status === "reserve" ? (this.startsOffBoard ? "OUTSIDE" : "START") : this.getStepLabel(pawn.step);
        const toLabel = this.getStepLabel(move.targetStep);
        const leapNote = move.hoppedOver.length > 0 ? ` (leapfrogs ${move.hoppedOver.length} occupied circle${move.hoppedOver.length > 1 ? 's' : ''}!)` : '';
        this.addLog(`👉 Selected ${pawn.name} (${fromLabel})! Ready to hop to ${toLabel}${leapNote}.`);
      }
    }
    this.requestUpdate();
  }

  async executeTrackHop(player, pawn, steps) {
    if (this.isHopping) return;
    this.isHopping = true;
    this.hoppingPawnId = pawn.id;
    this.validMoves = [];
    this.drawnMovementCard = null;

    const move = this.computeTrackMove(pawn, steps);
    const { startStep, targetStep, hoppedOver } = move;

    pawn.status = "active";
    if (!this.startsOffBoard && startStep === 0 && pawn.step < 0) {
      pawn.step = 0;
    }
    this.requestUpdate();

    const hopperIcon = this.isHoppers ? "🦗" : "🐸";
    const fromText = startStep < 0 ? "from outside the board" : `from ${this.getStepLabel(startStep)}`;
    this.addLog(`${hopperIcon} ${player.name}'s ${pawn.name} hops ${steps} ${fromText} toward ${this.getStepLabel(targetStep)}...`);

    const firstStep = startStep + 1;
    for (let s = firstStep; s <= targetStep; s++) {
      pawn.step = s;
      const isLeapOver = hoppedOver.some(h => h.step === s - 1);
      if (isLeapOver) {
        this.playBoingSound();
      } else {
        this.playHopSound(s);
      }
      this.requestUpdate();
      await new Promise(r => setTimeout(r, 340));
    }

    if (hoppedOver.length > 0) {
      const jumpedNames = hoppedOver.flatMap(h => h.occupants.map(o => o.pawn.shortName)).join(", ");
      this.addLog(`${hopperIcon} LEAPFROG! Hopped over ${jumpedNames} ➔ landed on ${this.getStepLabel(targetStep)}!`);
    }

    this.isHopping = false;
    this.hoppingPawnId = null;

    await this.resolveTrackLanding(player, pawn, targetStep);
  }

  async movePawnToStep(player, pawn, targetStep) {
    const cur = pawn.status === "reserve" ? (this.startsOffBoard ? -1 : 0) : pawn.step;
    const steps = Math.max(1, targetStep - cur);
    await this.executeTrackHop(player, pawn, steps);
  }

  async resolveTrackLanding(player, pawn, landStep) {
    const tiles = this.gameConfig.board?.tiles || [];
    const maxStep = tiles.length - 1;
    const tile = tiles.find(t => t.stepIndex === landStep) || tiles[landStep];

    // 1. OPEN HOLE / BURROW (Grasshopper Hill)
    if (this.openHoles.includes(landStep)) {
      this.fallingPawnId = pawn.id;
      this.playPlopHoleSound();
      this.addLog(`🕳️ PLOPP! Trapdoor was OPEN on ${this.getStepLabel(landStep)}! ${player.name}'s ${pawn.name} fell into the burrow!`);
      this.requestUpdate();
      await new Promise(r => setTimeout(r, 650));
      pawn.status = "lost";
      this.fallingPawnId = null;
      this.turnPhase = "action";
      this.requestUpdate();
      return;
    }

    // 2. RETRACTED BRIDGE / DEEP POND (Water Leaves)
    if (tile?.bridgeId && !this.activeBridges.includes(tile.bridgeId)) {
      this.fallingPawnId = pawn.id;
      this.playSplashSound();
      this.addLog(`💦 SPLASH! Bridge is RETRACTED on ${this.getStepLabel(landStep)}! ${player.name}'s ${pawn.name} fell into the pond!`);
      this.requestUpdate();
      await new Promise(r => setTimeout(r, 650));
      pawn.status = "lost";
      this.fallingPawnId = null;
      this.turnPhase = "action";
      this.requestUpdate();
      return;
    }

    // 3. JUMP EFFECT (Mushroom bounce / Frog leap forward)
    if (tile?.jumpSteps) {
      this.playBoingSound();
      let jumpedStep = Math.min(maxStep, pawn.step + tile.jumpSteps);
      if (this.hopOverOccupied) {
        while (jumpedStep < maxStep && this.getOccupantsAtStep(jumpedStep, pawn.id).length > 0) {
          jumpedStep++;
        }
      }
      this.addLog(`🍄 BOING! ${pawn.name} bounced +${tile.jumpSteps} forward to ${this.getStepLabel(jumpedStep)}!`);
      this.hoppingPawnId = pawn.id;
      this.requestUpdate();
      await new Promise(r => setTimeout(r, 380));
      pawn.step = jumpedStep;
      this.hoppingPawnId = null;
      this.requestUpdate();

      if (this.openHoles.includes(jumpedStep)) {
        this.fallingPawnId = pawn.id;
        this.playPlopHoleSound();
        this.addLog(`🕳️ PLOPP! Bounced right into an OPEN burrow on ${this.getStepLabel(jumpedStep)}!`);
        this.requestUpdate();
        await new Promise(r => setTimeout(r, 650));
        pawn.status = "lost";
        this.fallingPawnId = null;
        this.turnPhase = "action";
        this.requestUpdate();
        return;
      }
      if (tiles.find(t => t.stepIndex === jumpedStep)?.bridgeId && !this.activeBridges.includes(tiles.find(t => t.stepIndex === jumpedStep).bridgeId)) {
        this.fallingPawnId = pawn.id;
        this.playSplashSound();
        this.addLog(`💦 SPLASH! Bounced onto retracted bridge on ${this.getStepLabel(jumpedStep)}! Into the pond!`);
        this.requestUpdate();
        await new Promise(r => setTimeout(r, 650));
        pawn.status = "lost";
        this.fallingPawnId = null;
        this.turnPhase = "action";
        this.requestUpdate();
        return;
      }
    }

    // 4. SLIDE EFFECT (Mud slide / Banana peel)
    if (tile?.slideSteps) {
      this.playDamageSound();
      let slidStep = pawn.step - tile.slideSteps;
      if (this.hopOverOccupied) {
        while (slidStep >= 0 && this.getOccupantsAtStep(slidStep, pawn.id).length > 0) {
          slidStep--;
        }
      } else {
        slidStep = Math.max(0, slidStep);
      }

      await new Promise(r => setTimeout(r, 300));
      if (slidStep < 0 && this.startsOffBoard) {
        pawn.status = "reserve";
        pawn.step = -1;
        this.addLog(`🍌 WHOOSH! Slipped all the way back outside the hill!`);
        this.requestUpdate();
        this.turnPhase = "action";
        return;
      }
      pawn.step = Math.max(0, slidStep);
      this.addLog(`🍌 WHOOSH! Slipped back to ${this.getStepLabel(pawn.step)}!`);
      this.requestUpdate();

      if (this.openHoles.includes(pawn.step)) {
        this.fallingPawnId = pawn.id;
        this.playPlopHoleSound();
        this.addLog(`🕳️ PLOPP! Slid right into an OPEN burrow on ${this.getStepLabel(pawn.step)}!`);
        this.requestUpdate();
        await new Promise(r => setTimeout(r, 650));
        pawn.status = "lost";
        this.fallingPawnId = null;
        this.turnPhase = "action";
        this.requestUpdate();
        return;
      }
    }

    // 5. DIAL SPIN TILE EFFECT (Stepped on gear)
    if (tile?.triggerDial) {
      await this.turnDial("tile");
    }

    // 6. WIN CONDITION
    if (pawn.step >= tiles.length - 1 || tile?.type === "finish") {
      pawn.status = "finished";
      this.winner = player;
      this.playPandoraSound();
      this.addLog(`👑🏆 VICTORY! ${player.name}'s ${pawn.name} reached the goal and won the race!`);
    }

    this.turnPhase = "action";
    this.requestUpdate();
  }

  async turnDial(source = "card") {
    // Only allow turn dial when triggered by authentic game rules (card, dice, or gear tile)
    if (source !== "card" && source !== "dice" && source !== "tile") return;
    const dial = this.gameConfig.board?.dial;
    if (!dial || !dial.states || dial.states.length === 0) return;

    this.playDialClickSound();
    this.dialStep = (this.dialStep + 1) % dial.states.length;
    this.dialRotation = (this.dialRotation || 0) + (360 / dial.states.length);
    dial.currentStep = this.dialStep;

    const state = dial.states[this.dialStep];
    this.openHoles = state.openHoles ? [...state.openHoles] : [];
    this.activeBridges = state.activeBridges ? [...state.activeBridges] : [];

    const dialName = dial.label || "Dial";
    const srcText = source === "dice" ? "🎲 Rolled Dial Icon" : source === "tile" ? "🔄 Stepped on Gear" : source === "card" ? "🃏 Action Card" : "👆 Clicked Dial";
    this.addLog(`${dial.icon || "🌻"} ${dialName} rotated (${srcText})! Now ${state.name}. ${state.message || ""}`);
    this.requestUpdate();

    // Check all active pawns across all players to see if any fell into a newly opened hole or retracted bridge!
    for (const p of (this.gameConfig.players || [])) {
      for (const pawn of (p.pawns || [])) {
        if (pawn.status === "active") {
          if (this.openHoles.includes(pawn.step)) {
            this.fallingPawnId = pawn.id;
            this.playPlopHoleSound();
            this.addLog(`🕳️ PLOPP! The trapdoor opened beneath ${p.name}'s ${pawn.name} on ${this.getStepLabel(pawn.step)}! It fell down the burrow!`);
            this.requestUpdate();
            await new Promise(r => setTimeout(r, 650));
            pawn.status = "lost";
            this.fallingPawnId = null;
            this.requestUpdate();
          } else {
            const tile = this.gameConfig.board.tiles?.find(t => t.stepIndex === pawn.step);
            if (tile && tile.bridgeId && !this.activeBridges.includes(tile.bridgeId)) {
              this.fallingPawnId = pawn.id;
              this.playSplashSound();
              this.addLog(`💦 SPLASH! The bridge retracted beneath ${p.name}'s ${pawn.name}! It fell into the pond!`);
              this.requestUpdate();
              await new Promise(r => setTimeout(r, 650));
              pawn.status = "lost";
              this.fallingPawnId = null;
              this.requestUpdate();
            }
          }
        }
      }
    }

    this.turnPhase = "action";
    this.requestUpdate();
  }

  respawnPawn(player) {
    const lostPawn = (player.pawns || []).find(p => p.status === "lost");
    if (lostPawn) {
      lostPawn.status = "reserve";
      lostPawn.step = -1;
      this.playHealSound();
      this.addLog(`🌱 ${player.name}'s ${lostPawn.name} burrowed back up to the reserve bench!`);
      this.requestUpdate();
    }
  }

  async handleTileClick(tile) {
    if (this.isTrackGame) {
      if (this.turnPhase !== "move") {
        this.selectedTile = tile;
        return;
      }

      const isValid = this.validMoves.some(m => m.stepIndex === tile.stepIndex);
      if (!isValid) return;

      const p = this.activePlayer;
      const steps = typeof this.diceValue === "number" ? this.diceValue : (parseInt(this.diceValue) || 1);
      const targetStep = tile.stepIndex;

      let chosenPawn = null;
      if (this.selectedPawnIndex !== null && p.pawns?.[this.selectedPawnIndex]) {
        const candidate = p.pawns[this.selectedPawnIndex];
        if (candidate.status === "active" || candidate.status === "reserve") {
          if (this.computeTrackMove(candidate, steps).targetStep === targetStep) {
            chosenPawn = candidate;
          }
        }
      }

      if (!chosenPawn) {
        chosenPawn = (p.pawns || []).find(pawn => {
          if (pawn.status === "active" || pawn.status === "reserve") {
            return this.computeTrackMove(pawn, steps).targetStep === targetStep;
          }
          return false;
        });
      }

      if (chosenPawn) {
        await this.executeTrackHop(p, chosenPawn, steps);
      }
      return;
    }

    if (this.isSafari) {
      if (this.turnPhase === "move") {
        const isValid = this.validMoves.some(t => t.x === tile.x && t.y === tile.y);
        if (isValid) {
          this.activePlayer.position = { x: tile.x, y: tile.y };
          this.validMoves = [];
          this.turnPhase = "action";
          if (tile.type === "chest") {
            this.sortCurrentCard(tile.chestId);
            return;
          }
          if (tile.type === "rule_shift") {
            this.triggerRuleShift();
            return;
          }
          if (tile.type === "landmark") {
            this.addLog(`🌿 Safari discovery! ${this.activePlayer.name} visited ${tile.label} (${tile.icon})!`);
          }
          this.requestUpdate();
          return;
        }
      }

      if (tile.type === "chest") {
        this.activePlayer.position = { x: tile.x, y: tile.y };
        this.sortCurrentCard(tile.chestId);
        return;
      }
      if (tile.type === "rule_shift") {
        this.activePlayer.position = { x: tile.x, y: tile.y };
        this.triggerRuleShift();
        return;
      }
      this.selectedTile = tile;
      return;
    }

    if (this.turnPhase !== "move") {
      this.selectedTile = tile;
      return;
    }

    const isValid = this.validMoves.some(t =>
      this.gameConfig.meta.gridType === "hex"
        ? (t.q === tile.q && t.r === tile.r)
        : (t.x === tile.x && t.y === tile.y)
    );

    if (!isValid) return;

    // Move player pawn
    const p = this.activePlayer;
    let finalTile = tile;

    // Calculate step cost taken for this hop
    const stepCost = (this.gameConfig.meta.gridType === "hex" && this.hexPathCosts)
      ? (this.hexPathCosts.get(`${tile.q},${tile.r}`) || 1)
      : 1;

    if (this.gameConfig.meta.gridType === "hex") {
      p.position = { q: tile.q, r: tile.r };
      this.remainingSteps = Math.max(0, (this.remainingSteps || 0) - stepCost);

      // Reveal fog-of-war face-down tile
      if (!tile.revealed) {
        tile.revealed = true;
        this.playMagicSound();
        this.addLog(`🧭 DISCOVERY! ${p.name} explored ${tile.label || 'Tile'} (${tile.icon || '✨'})!`);
      }

      // Trample enemy flags upon visiting tile
      this.trampleEnemyFlags(tile, p);

      // Check Jump Hole Warp!
      if (tile.type === "jumphole") {
        const hole = (this.jumpHoles || []).find(h => h.id === tile.holeId);
        if (hole) {
          const isEntrance = (hole.direction === "A_to_B" && tile.end === "A") || (hole.direction === "B_to_A" && tile.end === "B");
          if (isEntrance) {
            const target = (tile.end === "A") ? hole.tileB : hole.tileA;
            p.position = { q: target.q, r: target.r };
            // Flip direction immediately!
            hole.direction = (hole.direction === "A_to_B" ? "B_to_A" : "A_to_B");
            this.playBoingSound();
            this.addLog(`🌀 JUMP HOLE WARPED! ${p.name} jumped through ${hole.name} to (${target.q}, ${target.r})! Wormhole flipped direction (now ${hole.direction === "A_to_B" ? "A ➔ B" : "B ➔ A"})!`);
            const destTile = this.gameConfig.board.tiles.find(t => t.q === target.q && t.r === target.r);
            if (destTile) finalTile = destTile;
          }
        }
      }
    } else {
      p.position = { x: tile.x, y: tile.y };
      this.remainingSteps = 0;
    }

    // Check if another active player is on this tile -> COMMENCE BATTLE UNLESS SAFE HOUSE!
    const rivals = this.gameConfig.players.filter((other, idx) =>
      idx !== this.activePlayerIndex &&
      (other.hp ?? 3) > 0 &&
      (this.gameConfig.meta.gridType === "hex"
        ? (other.position.q === finalTile.q && other.position.r === finalTile.r)
        : (other.position.x === finalTile.x && other.position.y === finalTile.y))
    );

    if (rivals.length > 0) {
      if (finalTile.type === "safehouse") {
        this.playShieldSound();
        this.addLog(`🛡️ SANCTUARY: ${p.name} shares Safe Haven with ${rivals[0].name}. Combat is strictly forbidden!`);
        if (!this.hasPickedThisTurn) {
          this.resolveTileEffects(finalTile);
          this.hasPickedThisTurn = true;
        }
        if (this.remainingSteps > 0) {
          this.computeValidMoves(this.remainingSteps);
          this.addLog(`👣 ${p.name} has ${this.remainingSteps} steps remaining! Continue moving or tap "Done Moving".`);
        } else {
          this.validMoves = [];
          this.turnPhase = "action";
          this.checkWinCondition(finalTile);
        }
      } else {
        // Attacker ambushes rival!
        // Rule: Movement stops. Attacker does NOT collect tile rewards unless they win the battle!
        this.remainingSteps = 0;
        this.validMoves = [];
        this.startBattle(p, rivals[0], finalTile);
      }
    } else {
      // Unoccupied tile: allow single resource pickup per turn
      const isPickable = (finalTile.type === "goldmine" || finalTile.type === "healing" || finalTile.type === "market" || finalTile.type === "pandora" || (finalTile.tokens && finalTile.tokens.length > 0));
      if (isPickable && !this.hasPickedThisTurn) {
        this.resolveTileEffects(finalTile);
        this.hasPickedThisTurn = true;
      }

      // If player still has movement steps remaining from dice roll, allow continuing!
      if (this.remainingSteps > 0) {
        this.computeValidMoves(this.remainingSteps);
        this.addLog(`👣 ${p.name} stopped at ${finalTile.label}! (${this.remainingSteps} steps left) Tap another tile to continue, or tap "Done Moving".`);
      } else {
        this.validMoves = [];
        this.turnPhase = "action";
        this.checkWinCondition(finalTile);
      }
    }

    this.requestUpdate();
  }

  resolveTileEffects(tile) {
    const p = this.activePlayer;
    if (!tile) return;

    // 1. Declarative Effects Execution from JSON
    if (tile.effects && Array.isArray(tile.effects) && tile.effects.length > 0) {
      tile.effects.forEach(eff => {
        if (eff.trigger && eff.trigger !== "on_land") return;

        if (eff.action === "heal_hp") {
          const maxHp = p.maxHp || this.gameConfig.rules?.maxHp || 3;
          if (p.hp < maxHp) {
            p.hp = Math.min(maxHp, p.hp + (eff.amount || 1));
            this.playHealSound();
            this.addLog(eff.message || `💖 ${p.name} restored +${eff.amount || 1} HP! (${p.hp}/${maxHp})`);
          } else {
            this.addLog(`💖 ${p.name} visited healing spring (HP is already full: ${maxHp}/${maxHp}).`);
          }
        } else if (eff.action === "collect_gold") {
          const mined = eff.amount || tile.goldAmount || 2;
          p.inventory.gold = (p.inventory.gold || 0) + mined;
          this.playCoinSound();
          this.addLog(eff.message || `⛏️ ${p.name} collected +${mined} Gold!`);
        } else if (eff.action === "open_market") {
          this.playCoinSound();
          this.marketModalOpen = true;
          this.addLog(`🏪 ${p.name} entered the Market Bazaar!`);
        } else if (eff.action === "roll_mystery_table") {
          this.triggerMysteryTable(eff.tableId || "pandora_spells", tile);
        } else if (eff.action === "prevent_combat") {
          this.playShieldSound();
          if (eff.message) this.addLog(eff.message);
        } else if (eff.action === "collect_tokens") {
          if (tile.tokens && tile.tokens.length > 0) {
            tile.tokens.forEach(tokenId => {
              p.inventory[tokenId] = (p.inventory[tokenId] || 0) + 1;
              const ab = HEX_COMBAT_ABILITIES[tokenId];
              const tokMeta = this.gameConfig.components?.tokens?.[tokenId];
              const tokenName = ab ? `${ab.icon} ${ab.name}` : (tokMeta?.name || tokenId);
              this.addLog(`${p.name} harvested ${tokenName}! (In Hand: ${p.inventory[tokenId]})`);
            });
            tile.tokens = [];
          }
        } else if (eff.action === "penalty_move" && eff.message) {
          this.addLog(eff.message);
        }
      });
      return;
    }

    // Fallbacks if effects array omitted
    if (tile.type === "safehouse") {
      this.playShieldSound();
      this.addLog(`🛡️ ${p.name} entered Safe Haven! Combat is forbidden on this sanctuary.`);
    } else if (tile.type === "healing") {
      const maxHp = p.maxHp || 3;
      if (p.hp < maxHp) {
        p.hp = Math.min(maxHp, p.hp + 1);
        this.playHealSound();
        this.addLog(`💖 ${p.name} drank from Fountain of Life (+1 HP)!`);
      }
    } else if (tile.type === "goldmine") {
      const mined = tile.goldAmount || 2;
      p.inventory.gold = (p.inventory.gold || 0) + mined;
      this.playCoinSound();
      this.addLog(`⛏️ ${p.name} mined +${mined} Gold Nuggets!`);
    } else if (tile.type === "market") {
      this.playCoinSound();
      this.marketModalOpen = true;
    } else if (tile.type === "pandora") {
      this.triggerPandoraBox(tile);
    } else if (tile.tokens && tile.tokens.length > 0) {
      tile.tokens.forEach(tokenId => {
        p.inventory[tokenId] = (p.inventory[tokenId] || 0) + 1;
      });
      tile.tokens = [];
    }
  }

  // ==========================================
  // PVP MARTIAL & ARCANE COMBAT SYSTEM (6 ABILITIES)
  // Stances: Attack, Defend, Counterattack
  // Domains: Physical (⚔️) & Magic (🔮)
  // Rules:
  // - Defender Defends -> Attacker can deploy another attack or call draw
  // - Defender Counterattacks -> Attacker must Defend or Counterattack
  // ==========================================

  startBattle(attacker, defender, pendingTile = null) {
    this.playClashSound();

    // Check Pandora instant win / instant lose buffs/curses!
    if (attacker.instantFightResult || defender.instantFightResult) {
      let victor = null;
      let loser = null;
      let reason = '';

      if (attacker.instantFightResult === 'win' || defender.instantFightResult === 'lose') {
        victor = attacker;
        loser = defender;
        if (attacker.instantFightResult === 'win') {
          reason = `👑 PANDORA TRIUMPH! ${attacker.name}'s blessing triggered: INSTANT KNOCKOUT victory!`;
        } else {
          reason = `💀 DOOM CURSE! ${defender.name}'s defenses shattered from Pandora's curse: INSTANT LOSS!`;
        }
      } else if (defender.instantFightResult === 'win' || attacker.instantFightResult === 'lose') {
        victor = defender;
        loser = attacker;
        if (defender.instantFightResult === 'win') {
          reason = `👑 PANDORA TRIUMPH! ${defender.name}'s blessing triggered: INSTANT KNOCKOUT victory!`;
        } else {
          reason = `💀 DOOM CURSE! ${attacker.name}'s defenses shattered from Pandora's curse: INSTANT LOSS!`;
        }
      }

      // Consume the buffs/curses
      attacker.instantFightResult = null;
      defender.instantFightResult = null;

      if (victor && loser) {
        loser.hp = Math.max(0, (loser.hp ?? 3) - 1);
        this.playDamageSound();
        const isDead = (loser.hp <= 0);
        this.currentBattle = {
          attacker,
          defender,
          pendingTile,
          step: 'resolved',
          winnerName: victor.name,
          message: `${reason} ${loser.name} lost 1 HP!${isDead ? ` 💀 ${loser.name} was eliminated!` : ''}`,
          attackerChoice: null,
          defenderChoice: null
        };
        this.addLog(this.currentBattle.message);
        this.checkBattleVictorySpoils(this.currentBattle);
        this.checkWinCondition();
        this.requestUpdate();
        return;
      }
    }

    // Combat rules:
    // 1. Cannot start a battle with Defend or Counterattack; must start with an Attack!
    // 2. If the attacking player doesn't have an Attack card in inventory, they lose a heart (-1 HP)!
    const attackCount = (attacker.inventory?.attack_phys || 0) + (attacker.inventory?.attack_magic || 0);

    if (attackCount <= 0) {
      attacker.hp = Math.max(0, (attacker.hp ?? 3) - 1);
      this.playDamageSound();
      const isDead = (attacker.hp <= 0);
      this.currentBattle = {
        attacker,
        defender,
        pendingTile,
        step: 'resolved',
        winnerName: defender.name,
        message: `💥 NO ATTACK CARDS! ${attacker.name} ambushed ${defender.name} with NO Attack abilities in hand! Suffered 1 Hitpoint penalty (-1 HP)!${isDead ? ` 💀 ${attacker.name} was eliminated!` : ''}`,
        attackerChoice: null,
        defenderChoice: null
      };
      this.addLog(`💥 AMBUSH PENALTY: ${attacker.name} ambushed ${defender.name} with no Attack cards in hand and lost 1 HP!`);
      this.checkWinCondition();
      this.requestUpdate();
      return;
    }

    this.currentBattle = {
      attacker,
      defender,
      pendingTile,
      step: 'attacker_choice', // 'attacker_choice' | 'defender_response' | 'attacker_after_defend' | 'attacker_after_counter' | 'resolved'
      attackerChoice: null,
      defenderChoice: null,
      attackerCounterChoice: null,
      message: '',
      subMessage: '',
      winnerName: null
    };
    this.addLog(`⚔️ BATTLE ENGAGED! ${attacker.name} ambushed ${defender.name}!`);
    this.requestUpdate();
  }

  checkBattleVictorySpoils(b) {
    if (!b || b.step !== 'resolved') return;
    // Rule: When a user occupies a tile, another user who attacks does NOT collect unless he wins!
    if (b.winnerName === b.attacker.name && b.pendingTile && !b.attacker.hasPickedThisTurn) {
      this.resolveTileEffects(b.pendingTile);
      b.attacker.hasPickedThisTurn = true;
      this.addLog(`🏆 VICTORY SPOILS: ${b.attacker.name} claimed the rewards of ${b.pendingTile.label || 'this tile'}!`);
    }
  }

  handleBattleAttackerSelect(abilityId) {
    if (!this.currentBattle || this.currentBattle.step !== 'attacker_choice') return;
    const ab = HEX_COMBAT_ABILITIES[abilityId];
    if (!ab) return;

    // Battles must always begin with an Attack (no Defend or Counter)
    if (ab.action !== 'attack') {
      this.addLog(`⚠️ Combat must start with an Attack! Defend and Counterattack cannot open combat.`);
      return;
    }

    // Deduct consumable resource from inventory
    if ((this.currentBattle.attacker.inventory?.[abilityId] || 0) <= 0) {
      this.addLog(`⚠️ ${this.currentBattle.attacker.name} does not have any ${ab.name} cards left in hand!`);
      return;
    }
    this.currentBattle.attacker.inventory[abilityId]--;

    this.currentBattle.attackerChoice = abilityId;
    this.currentBattle.step = 'defender_response';
    this.playClashSound();
    this.currentBattle.message = `⚔️ ${this.currentBattle.attacker.name} deployed ${ab.name} (${ab.icon})!`;
    this.currentBattle.subMessage = `👉 ${this.currentBattle.defender.name}: Choose your response (Attack, Defend, or Counterattack)!`;
    this.addLog(`⚔️ ${this.currentBattle.attacker.name} launched ${ab.name} (${ab.icon}) against ${this.currentBattle.defender.name}!`);
    this.requestUpdate();
  }

  handleBattleDefenderSelect(abilityId) {
    if (!this.currentBattle || this.currentBattle.step !== 'defender_response') return;
    const b = this.currentBattle;
    const defAb = HEX_COMBAT_ABILITIES[abilityId];
    if (!defAb) return;

    // Deduct consumable resource from inventory
    if ((b.defender.inventory?.[abilityId] || 0) <= 0) {
      this.addLog(`⚠️ ${b.defender.name} does not have any ${defAb.name} cards in hand!`);
      return;
    }
    b.defender.inventory[abilityId]--;

    b.defenderChoice = abilityId;
    const atkAb = HEX_COMBAT_ABILITIES[b.attackerChoice];

    // Branch 1: Defender Defends
    if (defAb.action === 'defend') {
      this.playShieldSound();
      b.step = 'attacker_after_defend';
      b.message = `🛡️ DEFENDED! ${b.defender.name} raised ${defAb.name} (${defAb.icon}) and blocked the attack!`;
      b.subMessage = `👉 ${b.attacker.name}: Will you deploy another attack or call a draw?`;
      this.addLog(`🛡️ ${b.defender.name} defended with ${defAb.name} (${defAb.icon})! Attack blocked.`);
      this.requestUpdate();
      return;
    }

    // Branch 2: Defender Counterattacks
    if (defAb.action === 'counter') {
      this.playClashSound();
      b.step = 'attacker_after_counter';
      b.message = `⚡ COUNTERATTACK! ${b.defender.name} unleashed ${defAb.name} (${defAb.icon})!`;
      b.subMessage = `👉 ${b.attacker.name}: You are under counterattack! You must DEFEND or COUNTERATTACK!`;
      this.addLog(`⚡ ${b.defender.name} counterattacked with ${defAb.name} (${defAb.icon})!`);
      this.requestUpdate();
      return;
    }

    // Branch 3: Direct Attack Clash (Attack vs Attack)
    if (defAb.action === 'attack') {
      if (atkAb && atkAb.id === defAb.id) {
        // Same attacks clash equally
        this.playClashSound();
        b.message = `⚡ Clash of ${atkAb.name}! Both warriors struck simultaneously — 0 damage!`;
        b.winnerName = 'tie';
      } else if (atkAb && atkAb.domain === 'physical' && defAb.domain === 'magic') {
        // Physical blade cuts down spell before incantation
        this.playDamageSound();
        b.defender.hp = Math.max(0, (b.defender.hp ?? 3) - 1);
        b.message = `💥 Blade cuts through Spell! ${b.attacker.name}'s Blade Strike interrupted ${b.defender.name}! (-1 HP)`;
        b.winnerName = b.attacker.name;
      } else if (atkAb && atkAb.domain === 'magic' && defAb.domain === 'physical') {
        // Spell blast erupts first with attacker initiative
        this.playDamageSound();
        b.defender.hp = Math.max(0, (b.defender.hp ?? 3) - 1);
        b.message = `💥 Arcane Burst! ${b.attacker.name}'s Arcane Blast blasted through ${b.defender.name}! (-1 HP)`;
        b.winnerName = b.attacker.name;
      } else {
        // Tie
        this.playClashSound();
        b.message = `⚡ Mutual clash of ${atkAb ? atkAb.name : 'Attack'} & ${defAb.name}! Both combatants parried without damage.`;
        b.winnerName = 'tie';
      }
      b.step = 'resolved';
      this.checkBattleVictorySpoils(b);
      this.addLog(b.message);
      this.checkWinCondition();
      this.requestUpdate();
    }
  }

  handleBattleDeployAnotherAttack() {
    if (!this.currentBattle) return;
    const b = this.currentBattle;
    const attackCount = (b.attacker.inventory?.attack_phys || 0) + (b.attacker.inventory?.attack_magic || 0);
    if (attackCount <= 0) {
      this.addLog(`⚠️ ${b.attacker.name} has no Attack cards left in hand to deploy!`);
      return;
    }
    b.step = 'attacker_choice';
    b.attackerChoice = null;
    b.defenderChoice = null;
    b.attackerCounterChoice = null;
    b.message = `⚔️ ${b.attacker.name} resets stance to deploy another attack!`;
    b.subMessage = `👉 ${b.attacker.name}: Choose your next Attack Ability:`;
    this.addLog(`⚔️ ${b.attacker.name} deployed another attack!`);
    this.requestUpdate();
  }

  handleBattleCallDraw() {
    if (!this.currentBattle) return;
    const b = this.currentBattle;
    b.step = 'resolved';
    b.winnerName = 'draw';
    b.message = `🤝 Ceasefire! The defense held and ${b.attacker.name} called a draw. Both warriors stand their ground with no damage taken.`;
    this.addLog(b.message);
    this.checkWinCondition();
    this.requestUpdate();
  }

  handleBattleAttackerCounterResponse(abilityId) {
    if (!this.currentBattle || this.currentBattle.step !== 'attacker_after_counter') return;
    const b = this.currentBattle;
    const ab = HEX_COMBAT_ABILITIES[abilityId];
    if (!ab || (ab.action !== 'defend' && ab.action !== 'counter')) return;

    // Deduct consumable resource
    if ((b.attacker.inventory?.[abilityId] || 0) <= 0) {
      this.addLog(`⚠️ ${b.attacker.name} does not have any ${ab.name} cards in hand!`);
      return;
    }
    b.attacker.inventory[abilityId]--;
    b.attackerCounterChoice = abilityId;

    if (ab.action === 'defend') {
      // Attacker successfully blocked the defender's counterattack!
      this.playShieldSound();
      b.step = 'attacker_after_defend';
      b.message = `🛡️ COUNTER DEFENDED! ${b.attacker.name} raised ${ab.name} (${ab.icon}) and blocked the counterattack!`;
      b.subMessage = `👉 ${b.attacker.name}: Will you deploy another attack or call a draw?`;
      this.addLog(`🛡️ ${b.attacker.name} defended against the counterattack with ${ab.name} (${ab.icon})!`);
      this.requestUpdate();
      return;
    }

    if (ab.action === 'counter') {
      // Attacker countered the counterattack!
      const defCnt = HEX_COMBAT_ABILITIES[b.defenderChoice];
      if (abilityId === b.defenderChoice) {
        // Matching counters neutralize
        this.playClashSound();
        b.step = 'resolved';
        b.winnerName = 'tie';
        b.message = `⚡ Clash of Counters! Both warriors countered with ${ab.name} (${ab.icon})! The maneuvers neutralized in mid-air — 0 damage!`;
      } else if (ab.domain === 'physical' && defCnt?.domain === 'magic') {
        // Physical parry breaks through magic counter
        this.playDamageSound();
        b.defender.hp = Math.max(0, (b.defender.hp ?? 3) - 1);
        b.step = 'resolved';
        b.winnerName = b.attacker.name;
        b.message = `🗡️ Parry Dominance! ${b.attacker.name}'s Parry & Riposte broke through ${b.defender.name}'s counter! ${b.defender.name} lost 1 HP!`;
      } else {
        // Magic surge overwhelms physical parry
        this.playDamageSound();
        b.defender.hp = Math.max(0, (b.defender.hp ?? 3) - 1);
        b.step = 'resolved';
        b.winnerName = b.attacker.name;
        b.message = `⚡ Mystic Rebound! ${b.attacker.name}'s Reflect Surge overwhelmed ${b.defender.name}! ${b.defender.name} lost 1 HP!`;
      }
      this.checkBattleVictorySpoils(b);
      this.addLog(b.message);
      this.checkWinCondition();
      this.requestUpdate();
    }
  }

  handleBattleDirectHit(target) {
    if (!this.currentBattle) return;
    const b = this.currentBattle;
    target.hp = Math.max(0, (target.hp ?? 3) - 1);
    this.playDamageSound();
    b.step = 'resolved';
    b.winnerName = target === b.defender ? b.attacker.name : b.defender.name;
    b.message = `💥 Direct Hit! ${target.name} could not defend and lost 1 HP!`;
    this.checkBattleVictorySpoils(b);
    this.addLog(b.message);
    this.checkWinCondition();
    this.requestUpdate();
  }

  renderAbilityButton(abilityId, player, onClick, isAllowed = true) {
    const ab = HEX_COMBAT_ABILITIES[abilityId];
    if (!ab) return null;
    const count = (player.inventory?.[abilityId] || 0);
    const hasCards = count > 0;
    const canUse = isAllowed && hasCards;
    const stanceClass = ab.action === 'attack' ? 'stance-attack' : ab.action === 'defend' ? 'stance-defend' : 'stance-counter';
    const badgeClass = ab.action === 'attack' ? 'badge-attack' : ab.action === 'defend' ? 'badge-defend' : 'badge-counter';

    return html`
      <button
        class="ability-btn ${stanceClass} ${!hasCards ? 'no-resource' : ''}"
        ?disabled="${!canUse}"
        @click="${onClick}"
        title="${ab.desc} (Held: ${count})"
      >
        <span class="ability-icon">${ab.icon}</span>
        <div class="ability-info">
          <div class="ability-name">${ab.name}</div>
          <div class="ability-badge-row">
            <span class="stance-badge ${badgeClass}">${ab.stance}</span>
            <span class="ability-token-pill" style="font-weight:800; color:${count > 0 ? '#facc15' : '#ef4444'};">
              ${count > 0 ? `×${count} in hand` : '0 in hand'}
            </span>
          </div>
        </div>
      </button>
    `;
  }

  closeBattle() {
    this.currentBattle = null;
    this.turnPhase = 'action';
    this.checkWinCondition();
    this.requestUpdate();
  }

  checkWinCondition(currentTile = null) {
    const win = this.gameConfig.rules?.winCondition;
    if (!win) return;

    if (win.type === "last_player_standing") {
      const survivors = this.gameConfig.players.filter(p => (p.hp ?? 3) > 0);
      if (survivors.length === 1 && this.gameConfig.players.length > 1) {
        this.winner = survivors[0];
      }
    } else if (win.type === "reach_tile_with_token" && currentTile) {
      const p = this.activePlayer;
      const hasToken = (p.inventory?.[win.requiredToken] || 0) > 0;
      if (currentTile.type === win.tileType && hasToken) {
        this.winner = p;
      }
    }
  }

  endTurn() {
    this.validMoves = [];
    this.remainingSteps = 0;
    this.hasPickedThisTurn = false;
    this.drawnMovementCard = null;
    this.selectedPawnIndex = null;
    this.marketModalOpen = false;
    this.pandoraModal = null;

    // Advance to next survivor (skip eliminated players with hp <= 0)
    let nextIndex = (this.activePlayerIndex + 1) % this.gameConfig.players.length;
    let attempts = 0;
    while ((this.gameConfig.players[nextIndex].hp ?? 3) <= 0 && attempts < this.gameConfig.players.length) {
      nextIndex = (nextIndex + 1) % this.gameConfig.players.length;
      attempts++;
    }

    this.activePlayerIndex = nextIndex;
    const nextPlayer = this.gameConfig.players[nextIndex];

    // Harvest resources from Territory Flags owned by nextPlayer
    this.harvestPlayerFlags(nextPlayer);

    if (nextPlayer.frozen) {
      nextPlayer.frozen = false;
      this.playFreezeSound();
      this.frozenModalPlayer = nextPlayer.name;
      this.addLog(`❄️ ${nextPlayer.name} was FROZEN by Pandora! Turn skipped.`);
      this.requestUpdate();
      return;
    }

    if (this.movementMode === "dice") {
      this.turnPhase = "roll";
    } else {
      this.turnPhase = "draw";
    }

    this.passTurnModal = true;
    this.tokenModalOpen = false;
    this.addLog(`Turn finished. Pass device to ${this.activePlayer.name}!`);
    this.requestUpdate();
  }

  finishMovement() {
    this.remainingSteps = 0;
    this.validMoves = [];
    this.turnPhase = "action";
    const p = this.activePlayer;
    const tile = this.gameConfig?.board?.tiles?.find(t =>
      this.gameConfig.meta.gridType === "hex"
        ? (t.q === p.position.q && t.r === p.position.r)
        : (t.x === p.position.x && t.y === p.position.y)
    );
    if (tile) this.checkWinCondition(tile);
    this.addLog(`🏁 ${p.name} completed movement for this turn.`);
    this.requestUpdate();
  }

  getDeployableDef(tokenId = 'flag') {
    return this.gameConfig.components?.deployables?.find(d => d.tokenId === tokenId) || {
      id: tokenId,
      name: 'Territory Flag',
      maxPerTile: 2,
      forbiddenTileTypes: ['safehouse', 'base', 'mountain', 'pond'],
      allowedTileTypes: null,
      destroyedOnEnemyVisit: true
    };
  }

  canDeployFlagOnCurrentTile() {
    const p = this.activePlayer;
    if (!p || (p.inventory?.flag || 0) <= 0) return false;
    const tile = this.gameConfig?.board?.tiles?.find(t =>
      this.gameConfig.meta.gridType === "hex"
        ? (t.q === p.position.q && t.r === p.position.r)
        : (t.x === p.position.x && t.y === p.position.y)
    );
    if (!tile || tile.blocksMovement) return false;
    const def = this.getDeployableDef('flag');
    if (def.forbiddenTileTypes && def.forbiddenTileTypes.includes(tile.type)) return false;
    if (def.allowedTileTypes && !def.allowedTileTypes.includes(tile.type)) return false;
    return (!tile.flags || tile.flags.length < (def.maxPerTile || 2));
  }

  getCurrentTileFlagCount() {
    const p = this.activePlayer;
    if (!p) return 0;
    const tile = this.gameConfig?.board?.tiles?.find(t =>
      this.gameConfig.meta.gridType === "hex"
        ? (t.q === p.position.q && t.r === p.position.r)
        : (t.x === p.position.x && t.y === p.position.y)
    );
    return tile?.flags?.length || 0;
  }

  deployFlagOnCurrentTile() {
    const p = this.activePlayer;
    const def = this.getDeployableDef('flag');
    if (!p.inventory?.flag || p.inventory.flag <= 0) {
      this.addLog(`⚠️ You do not have any ${def.name || 'Territory Flags'} in inventory! Buy them at Market Bazaars.`);
      return;
    }
    const tile = this.gameConfig?.board?.tiles?.find(t =>
      this.gameConfig.meta.gridType === "hex"
        ? (t.q === p.position.q && t.r === p.position.r)
        : (t.x === p.position.x && t.y === p.position.y)
    );
    if (!tile || tile.blocksMovement) return;
    if (def.forbiddenTileTypes && def.forbiddenTileTypes.includes(tile.type)) {
      this.addLog(`🛡️ Flags cannot be placed on ${tile.label || tile.type}.`);
      return;
    }
    if (!tile.flags) tile.flags = [];
    const maxAllowed = def.maxPerTile || 2;
    if (tile.flags.length >= maxAllowed) {
      this.addLog(`⚠️ Maximum of ${maxAllowed} flags already deployed on ${tile.label || 'this tile'}!`);
      return;
    }
    p.inventory.flag--;
    tile.flags.push({
      ownerId: p.id,
      ownerName: p.name,
      ownerColor: p.color
    });
    this.playCheerSound();
    this.addLog(`🚩 ${p.name} planted a ${def.name || 'Territory Flag'} on ${tile.label}! (${tile.flags.length}/${maxAllowed} deployed). Harvests every turn!`);
    this.requestUpdate();
  }

  harvestPlayerFlags(player) {
    if (this.selectedPresetId !== 'battle') return;
    const tiles = this.gameConfig?.board?.tiles || [];
    let harvested = 0;
    tiles.forEach(tile => {
      if (!tile.flags || tile.flags.length === 0) return;
      const myFlags = tile.flags.filter(f => f.ownerId === player.id);
      myFlags.forEach(() => {
        harvested++;
        if (tile.type === 'goldmine' || tile.goldAmount) {
          player.inventory.gold = (player.inventory.gold || 0) + 1;
          this.addLog(`🚩 FLAG HARVEST: ${player.name}'s flag on ${tile.label} mined +1 Gold (🪙)!`);
        } else if (tile.tokens && tile.tokens.length > 0) {
          const tok = tile.tokens[0];
          player.inventory[tok] = (player.inventory[tok] || 0) + 1;
          const ab = HEX_COMBAT_ABILITIES[tok];
          this.addLog(`🚩 FLAG HARVEST: ${player.name}'s flag on ${tile.label} gathered 1 ${ab?.name || tok} card (${ab?.icon || '✨'})!`);
        } else if (tile.type === 'healing') {
          player.hp = Math.min(player.maxHp || 3, (player.hp || 0) + 1);
          this.addLog(`🚩 FLAG HARVEST: ${player.name}'s flag on ${tile.label} restored +1 HP (💖)!`);
        } else {
          player.inventory.gold = (player.inventory.gold || 0) + 1;
          this.addLog(`🚩 FLAG HARVEST: ${player.name}'s flag on ${tile.label} generated +1 Gold (🪙)!`);
        }
      });
    });
    if (harvested > 0) {
      this.playCoinSound();
    }
  }

  trampleEnemyFlags(tile, player) {
    if (!tile.flags || tile.flags.length === 0) return;
    const def = this.getDeployableDef('flag');
    if (def.destroyedOnEnemyVisit === false) return;
    const enemyFlags = tile.flags.filter(f => f.ownerId !== player.id);
    if (enemyFlags.length > 0) {
      this.playDamageSound();
      enemyFlags.forEach(ef => {
        this.addLog(`💥 FLAG TRAMPLED! ${player.name} trampled and destroyed ${ef.ownerName}'s ${def.name || 'Territory Flag'} on ${tile.label}!`);
      });
      tile.flags = tile.flags.filter(f => f.ownerId === player.id);
    }
  }

  skipFrozenTurn() {
    this.frozenModalPlayer = null;
    this.endTurn();
  }

  dismissPassTurn() {
    this.passTurnModal = false;
  }

  // ==========================================
  // VIEWPORT PAN & ZOOM (WITH PINCH-TO-ZOOM)
  // ==========================================

  _getSvgPanScale(targetEl) {
    const svgEl = this.shadowRoot?.querySelector('svg.board-svg') || targetEl?.closest?.('.viewport-container')?.querySelector?.('svg.board-svg');
    if (!svgEl) return 1;
    const rect = svgEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return 1;
    return Math.max(800 / rect.width, 600 / rect.height);
  }

  zoomBy(factor) {
    this.zoom = Math.max(0.4, Math.min(3.2, Number((this.zoom * factor).toFixed(3))));
  }

  focusActivePawn() {
    if (this.isTrackGame) {
      const p = this.activePlayer;
      const tiles = this.gameConfig.board?.tiles || [];
      const pawn = (this.selectedPawnIndex !== null && p?.pawns?.[this.selectedPawnIndex]) ||
                   (p?.pawns || []).find(pw => pw.status === 'active') ||
                   (p?.pawns || []).find(pw => pw.status === 'reserve');
      if (pawn) {
        let fx = -240, fy = 180;
        if (pawn.status === 'reserve' && this.startsOffBoard) {
          fx = -280;
          fy = 220;
        } else {
          const step = pawn.status === 'reserve' ? 0 : pawn.step;
          const tile = tiles.find(t => t.stepIndex === step) || tiles[0];
          if (tile) { fx = tile.x; fy = tile.y; }
        }
        const targetZoom = 1.45;
        this.zoom = targetZoom;
        this.pan = { x: -fx * targetZoom, y: -fy * targetZoom };
        return;
      }
    }
    this.resetView();
  }

  handlePointerDown(e) {
    if (e.target.closest(".view-controls") || e.target.closest("button") || e.target.closest(".roll-dice-btn") || e.target.closest(".board-action-prompt")) return;

    this._activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this._activePointers.size === 2) {
      this._isDragging = false;
      const pts = Array.from(this._activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      this._pinchStart = { dist, mid, zoom: this.zoom, pan: { ...this.pan }, scale: this._getSvgPanScale(e.currentTarget) };
      return;
    }

    if (e.target.closest(".tile-polygon.valid-move") || e.target.closest(".tile-group") || e.target.closest(".dial-container") || e.target.closest(".pawn-meeple")) return;
    this._isDragging = true;
    this._dragStart = { x: e.clientX, y: e.clientY };
    this._dragScale = this._getSvgPanScale(e.currentTarget);
    this._initialPan = { ...this.pan };
  }

  handlePointerMove(e) {
    if (this._activePointers.has(e.pointerId)) {
      this._activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (this._activePointers.size === 2 && this._pinchStart) {
      const pts = Array.from(this._activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const ratio = dist / this._pinchStart.dist;
      const newZoom = Math.max(0.4, Math.min(3.2, this._pinchStart.zoom * ratio));
      const panScale = this._pinchStart.scale || 1;
      this.zoom = newZoom;
      this.pan = {
        x: this._pinchStart.pan.x + (mid.x - this._pinchStart.mid.x) * panScale,
        y: this._pinchStart.pan.y + (mid.y - this._pinchStart.mid.y) * panScale
      };
      return;
    }

    if (!this._isDragging) return;
    const scale = this._dragScale || 1;
    const dx = (e.clientX - this._dragStart.x) * scale;
    const dy = (e.clientY - this._dragStart.y) * scale;
    this.pan = {
      x: this._initialPan.x + dx,
      y: this._initialPan.y + dy
    };
  }

  handlePointerUp(e) {
    if (e?.pointerId !== undefined) {
      this._activePointers.delete(e.pointerId);
    }
    if (this._activePointers.size < 2) {
      this._pinchStart = null;
    }
    this._isDragging = false;
  }

  handleWheel(e) {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    this.zoomBy(factor);
  }

  resetView() {
    this.pan = { x: 0, y: 0 };
    this.zoom = this.isSafari ? 1.05 : (this.isTrackGame ? 0.95 : 0.9);
  }

  // ==========================================
  // SVG BOARD GENERATOR
  // ==========================================

  getHexPoints(cx, cy, r) {
    const points = [];
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i - Math.PI / 6;
      points.push(`${cx + r * Math.cos(angle)},${cy + r * Math.sin(angle)}`);
    }
    return points.join(" ");
  }

  hexToPixel(q, r, radius) {
    const x = radius * Math.sqrt(3) * (q + r / 2);
    const y = radius * (3 / 2) * r;
    return { x, y };
  }

  renderDiceFace(val, size = 32) {
    const pips = {
      1: [[16, 16]],
      2: [[9, 9], [23, 23]],
      3: [[9, 9], [16, 16], [23, 23]],
      4: [[9, 9], [23, 9], [9, 23], [23, 23]],
      5: [[9, 9], [23, 9], [16, 16], [9, 23], [23, 23]],
      6: [[9, 9], [23, 9], [9, 16], [23, 16], [9, 23], [23, 23]]
    };

    if (typeof val === "string" || !pips[val]) {
      return svg`
        <svg width="${size}" height="${size}" viewBox="0 0 32 32" style="display:block;">
          <defs>
            <linearGradient id="dieGradSymbol" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#ffffff" />
              <stop offset="100%" stop-color="#fed7aa" />
            </linearGradient>
          </defs>
          <rect x="2" y="2" width="28" height="28" rx="6" fill="url(#dieGradSymbol)" stroke="#ea580c" stroke-width="1.8" />
          <text x="16" y="${size > 26 ? 21 : 19}" font-size="${size > 26 ? 16 : 13}" text-anchor="middle">${val}</text>
        </svg>
      `;
    }

    const dots = pips[val];
    return svg`
      <svg width="${size}" height="${size}" viewBox="0 0 32 32" style="display:block;">
        <defs>
          <linearGradient id="dieGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#ffffff" />
            <stop offset="100%" stop-color="#e2e8f0" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="28" height="28" rx="6" fill="url(#dieGrad)" stroke="#64748b" stroke-width="1.5" />
        ${dots.map(([cx, cy]) => svg`
          <circle cx="${cx}" cy="${cy}" r="${val === 1 ? 3.5 : 2.5}" fill="${val === 1 ? '#e11d48' : '#0f172a'}" />
        `)}
      </svg>
    `;
  }

  computeTrackPath(tiles) {
    if (!tiles || tiles.length === 0) return "";
    const sorted = [...tiles].sort((a, b) => (a.stepIndex ?? 0) - (b.stepIndex ?? 0));
    return sorted.reduce((acc, t, i) => {
      return i === 0 ? `M ${t.x},${t.y}` : `${acc} L ${t.x},${t.y}`;
    }, "");
  }

  renderReservePawns() {
    const isHoppers = this.isHoppers;
    const icon = isHoppers ? "🦗" : "🐸";
    return this.gameConfig.players?.map((p, pIdx) => {
      const reserves = (p.pawns || []).filter(pw => pw.status === "reserve");
      if (reserves.length === 0) return null;
      const isCurrent = pIdx === this.activePlayerIndex;
      const selectedPawn = isCurrent && this.selectedPawnIndex !== null ? p.pawns?.[this.selectedPawnIndex] : null;
      const isSelectedReserve = isCurrent && selectedPawn?.status === "reserve";
      return svg`
        <g
          transform="translate(${18 + pIdx * 34}, 36)"
          style="cursor: pointer;"
          @click="${() => {
            if (isCurrent) {
              const resIdx = (p.pawns || []).findIndex(pw => pw.status === "reserve");
              if (resIdx !== -1) this.selectPawn(resIdx);
            }
          }}"
        >
          ${isSelectedReserve ? svg`<circle r="16" fill="none" stroke="#facc15" stroke-width="2.5" stroke-dasharray="4,3" />` : null}
          <circle r="12" fill="${p.color}" stroke="${isSelectedReserve ? '#facc15' : isCurrent ? '#fff' : '#000'}" stroke-width="${isCurrent ? 2.5 : 1}" />
          <text x="0" y="4" font-size="11" text-anchor="middle">${icon}</text>
          <rect x="-8" y="14" width="16" height="11" rx="4" fill="#0f172a" stroke="${p.color}" stroke-width="0.8" />
          <text x="0" y="22" font-size="8" font-weight="900" fill="#facc15" text-anchor="middle">x${reserves.length}</text>
        </g>
      `;
    });
  }

  renderLostPawns() {
    const isHoppers = this.isHoppers;
    const badge = isHoppers ? "🕳️" : "💦";
    return this.gameConfig.players?.map((p, pIdx) => {
      const lost = (p.pawns || []).filter(pw => pw.status === "lost");
      if (lost.length === 0) return null;
      return svg`
        <g transform="translate(${18 + pIdx * 34}, 36)">
          <circle r="12" fill="#334155" stroke="#ef4444" stroke-width="1.5" />
          <text x="0" y="4" font-size="11" text-anchor="middle">${badge}</text>
          <rect x="-8" y="14" width="16" height="11" rx="4" fill="#0f172a" stroke="#ef4444" stroke-width="0.8" />
          <text x="0" y="22" font-size="8" font-weight="900" fill="#f87171" text-anchor="middle">x${lost.length}</text>
        </g>
      `;
    });
  }

  renderHopTrajectory() {
    if (this.turnPhase !== 'move' || !this.validMoves || this.validMoves.length === 0) return null;
    const p = this.activePlayer;
    if (!p) return null;

    const tiles = this.gameConfig.board?.tiles || [];
    let chosenPawn = (this.selectedPawnIndex !== null && p.pawns?.[this.selectedPawnIndex]) ||
                     (p.pawns || []).find(pw => pw.status === 'active') ||
                     (p.pawns || []).find(pw => pw.status === 'reserve');
    if (!chosenPawn) return null;

    const isOffBoardStart = this.startsOffBoard && chosenPawn.status === 'reserve';
    const curStep = chosenPawn.status === 'reserve' ? 0 : chosenPawn.step;
    const fromPoint = isOffBoardStart
      ? { x: -347 + this.activePlayerIndex * 34, y: 236 }
      : (tiles.find(t => t.stepIndex === curStep) || tiles[0]);
    const toTile = this.validMoves[0];
    if (!fromPoint || !toTile) return null;

    const steps = typeof this.diceValue === "number" ? this.diceValue : (parseInt(this.diceValue) || 1);
    const moveInfo = this.computeTrackMove(chosenPawn, steps);
    const isLeapfrog = moveInfo.hoppedOver.length > 0;

    const midX = (fromPoint.x + toTile.x) / 2;
    const midY = Math.min(fromPoint.y, toTile.y) - 55;

    return svg`
      <g class="trajectory-group" pointer-events="none">
        <!-- Parabolic Arched Hop Trajectory -->
        <path
          d="M ${fromPoint.x},${fromPoint.y} Q ${midX},${midY} ${toTile.x},${toTile.y}"
          fill="none"
          stroke="${isLeapfrog ? '#38bdf8' : '#facc15'}"
          stroke-width="3.5"
          stroke-dasharray="6,4"
          stroke-linecap="round"
          style="animation: dashHop 0.8s linear infinite; filter: drop-shadow(0 0 6px rgba(250, 204, 21, 0.7));"
        />
        <!-- Target Landing Marker Aura -->
        <circle cx="${toTile.x}" cy="${toTile.y}" r="28" fill="none" stroke="#00c9a7" stroke-width="2.5" stroke-dasharray="5,4" style="animation: spinRing 3s linear infinite;" />
        <!-- Target Banner -->
        <g class="bouncing-arrow" transform="translate(${toTile.x}, ${toTile.y - 34})">
          <rect x="${isLeapfrog ? -40 : -32}" y="-14" width="${isLeapfrog ? 80 : 64}" height="15" rx="5" fill="#00c9a7" stroke="#ffffff" stroke-width="0.8" />
          <text x="0" y="-3" font-size="8.5" font-weight="900" fill="#042f2e" text-anchor="middle">${isLeapfrog ? '🦗 LEAPFROG!' : '🎯 LAND HERE'}</text>
          <polygon points="-5,1 5,1 0,6" fill="#00c9a7" />
        </g>
      </g>
    `;
  }

  renderActivePawnsOnTrack() {
    const isHoppers = this.isHoppers;
    const tiles = this.gameConfig.board?.tiles || [];

    const pawnsByStep = {};
    this.gameConfig.players?.forEach((p, pIdx) => {
      (p.pawns || []).forEach(pawn => {
        if (pawn.status === "active") {
          if (!pawnsByStep[pawn.step]) pawnsByStep[pawn.step] = [];
          pawnsByStep[pawn.step].push({ player: p, pawn, pIdx });
        }
      });
    });

    return Object.entries(pawnsByStep).map(([stepStr, group]) => {
      const step = parseInt(stepStr);
      const tile = tiles.find(t => t.stepIndex === step);
      if (!tile) return null;

      return group.map((item, idx) => {
        let ox = 0, oy = 0;
        if (group.length > 1) {
          const angle = (idx / group.length) * (2 * Math.PI) - (Math.PI / 2);
          const radius = group.length > 2 ? 22 : 16;
          ox = Math.round(Math.cos(angle) * radius);
          oy = Math.round(Math.sin(angle) * radius);
        }

        const isCurrent = item.pIdx === this.activePlayerIndex;
        const pawnIndex = item.player.pawns.indexOf(item.pawn);
        const isSelected = isCurrent && (this.selectedPawnIndex === null ? (pawnIndex === 0) : (this.selectedPawnIndex === pawnIndex));
        const isHopping = this.hoppingPawnId === item.pawn.id;
        const isFalling = this.fallingPawnId === item.pawn.id;

        return svg`
          <g
            class="pawn-meeple ${isCurrent ? 'active-pawn' : ''} ${isSelected ? 'selected-pawn' : ''} ${isHopping ? 'hopping' : ''} ${isFalling ? 'falling' : ''}"
            transform="translate(${tile.x + ox}, ${tile.y + oy})"
            style="cursor: pointer;"
            @click="${() => {
              if (isCurrent) {
                this.selectPawn(pawnIndex);
              }
            }}"
          >
            <!-- Drop Shadow -->
            <ellipse cx="0" cy="12" rx="14" ry="5" fill="rgba(0,0,0,0.45)" />

            <!-- Selected Pulsing Aura Ring -->
            ${isSelected ? svg`
              <ellipse cx="0" cy="12" rx="19" ry="8" fill="none" stroke="#facc15" stroke-width="3" stroke-dasharray="4,3" style="animation: spinRing 2.5s linear infinite;" />
            ` : isCurrent ? svg`
              <ellipse cx="0" cy="12" rx="16" ry="6" fill="none" stroke="#38bdf8" stroke-width="1.8" opacity="0.8" />
            ` : null}

            <!-- Pedestal Stand -->
            <ellipse cx="0" cy="9" rx="12" ry="5" fill="${item.player.color}" stroke="${isSelected ? '#facc15' : '#ffffff'}" stroke-width="${isSelected ? 2 : 1.2}" />

            <!-- 3D Character Figurine (Grasshopper or Frog) -->
            ${isHoppers ? svg`
              <!-- Springy Grasshopper Hind Legs -->
              <path d="M -6,7 L -14,-5 L -10,8" fill="none" stroke="${item.player.color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
              <path d="M 6,7 L 14,-5 L 10,8" fill="none" stroke="${item.player.color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
              <!-- Thorax & Wing Shell -->
              <ellipse cx="0" cy="2" rx="8.5" ry="9" fill="${item.player.color}" stroke="#ffffff" stroke-width="1.5" />
              <ellipse cx="0" cy="3" rx="4.5" ry="6" fill="rgba(255,255,255,0.38)" />
              <!-- Grasshopper Head -->
              <circle cx="0" cy="-11" r="8" fill="${item.player.color}" stroke="#ffffff" stroke-width="1.5" filter="drop-shadow(0 2px 4px rgba(0,0,0,0.3))" />
              <!-- Antennae -->
              <path d="M -3,-18 Q -10,-28 -13,-24" fill="none" stroke="#fef08a" stroke-width="1.8" stroke-linecap="round" />
              <path d="M 3,-18 Q 10,-28 13,-24" fill="none" stroke="#fef08a" stroke-width="1.8" stroke-linecap="round" />
              <circle cx="-13" cy="-24" r="1.8" fill="#fef08a" />
              <circle cx="13" cy="-24" r="1.8" fill="#fef08a" />
              <!-- Big Bright Eyes & Smile -->
              <circle cx="-3.5" cy="-12" r="2.6" fill="#ffffff" stroke="#0f172a" stroke-width="0.9" />
              <circle cx="-3.5" cy="-12" r="1.2" fill="#0f172a" />
              <circle cx="3.5" cy="-12" r="2.6" fill="#ffffff" stroke="#0f172a" stroke-width="0.9" />
              <circle cx="3.5" cy="-12" r="1.2" fill="#0f172a" />
              <path d="M -2.5,-7.5 Q 0,-5.5 2.5,-7.5" fill="none" stroke="#0f172a" stroke-width="1.2" stroke-linecap="round" />
            ` : svg`
              <ellipse cx="0" cy="4" rx="11" ry="8" fill="${item.player.color}" stroke="#ffffff" stroke-width="1.5" />
              <ellipse cx="0" cy="4" rx="6" ry="5" fill="rgba(255,255,255,0.35)" />
              <ellipse cx="0" cy="-6" rx="9" ry="7" fill="${item.player.color}" stroke="#ffffff" stroke-width="1.5" />
              <circle cx="-5" cy="-12" r="4.5" fill="#ffffff" stroke="#000000" stroke-width="1" />
              <circle cx="-5" cy="-12" r="2" fill="#0f172a" />
              <circle cx="5" cy="-12" r="4.5" fill="#ffffff" stroke="#000000" stroke-width="1" />
              <circle cx="5" cy="-12" r="2" fill="#0f172a" />
            `}

            <!-- Floating Character Name Badge -->
            <rect x="${isSelected ? -25 : -18}" y="-44" width="${isSelected ? 50 : 36}" height="14" rx="5" fill="${isSelected ? '#facc15' : '#0f172a'}" stroke="${item.player.color}" stroke-width="1.8" />
            <text x="0" y="-34" font-size="8.5" font-weight="900" fill="${isSelected ? '#0f172a' : '#ffffff'}" text-anchor="middle">
              ${item.pawn.shortName}${isSelected ? ' • GO' : ''}
            </text>

            <!-- Active / Selected Player Indicator Arrow -->
            ${isSelected ? svg`
              <g class="bouncing-arrow" transform="translate(0, -50)">
                <polygon points="-5,-8 5,-8 0,-2" fill="#facc15" stroke="#000000" stroke-width="0.8" />
                <rect x="-18" y="-20" width="36" height="11" rx="4" fill="#facc15" />
                <text x="0" y="-12" font-size="7.5" font-weight="900" fill="#0f172a" text-anchor="middle">SELECTED</text>
              </g>
            ` : (isCurrent && this.turnPhase === 'move') ? svg`
              <text x="0" y="-48" font-size="7.5" font-weight="800" fill="#38bdf8" text-anchor="middle">TAP TO PICK</text>
            ` : null}
          </g>
        `;
      });
    });
  }

  renderNebulaEndAnimation() {
    if (!this.nebulaScoringRevealed) return null;
    const res = this.nebulaScoringRevealed;
    const p1 = res.p1.player;
    const p2 = res.p2.player;
    const p1Stack = this.nebulaStacks?.[p1.id] || [];
    const p2Stack = this.nebulaStacks?.[p2.id] || [];
    const families = res.familyResults;
    const curFam = families[this.nebulaAnimFamilyIndex] || families[0];
    const isJunkPhase = this.nebulaEndPhase === "junk_penalty";

    const p1WonTrophies = this.nebulaAwardedTrophies?.p1 || [];
    const p2WonTrophies = this.nebulaAwardedTrophies?.p2 || [];

    return html`
      <div class="nebula-unpack-stage">
        <!-- Top Bar with Phase Badge & Skip Button -->
        <div class="nebula-unpack-topbar">
          <div style="display: flex; align-items: center; gap: 8px;">
            <span class="nebula-stage-pill ${isJunkPhase ? 'junk' : ''}">
              ${this.nebulaEndPhase === "unpack" ? "📦 1. UNPACKING FLEETS" : isJunkPhase ? "☄️ 3. SPACE JUNK RECKONING" : `🛸 2. COUNTING: ${curFam.name.toUpperCase()} ${curFam.icon}`}
            </span>
            <span style="font-size: 11px; color: #94a3b8; font-weight: 700;">
              Exhausted: ${res.exhaustedPileName}
            </span>
          </div>

          <button
            class="btn"
            style="padding: 4px 10px; font-size: 11px; font-weight: 800; background: #334155; border-color: #475569;"
            @click="${() => this.skipNebulaAnimation()}"
          >
            ⏩ Skip to Final Results
          </button>
        </div>

        <!-- Spotlight Tally Counter -->
        <div class="nebula-active-tally-spotlight" style="border-color: ${isJunkPhase ? '#ef4444' : '#6366f1'};">
          <div style="display: flex; align-items: center; gap: 10px;">
            <span style="font-size: 32px; filter: drop-shadow(0 2px 6px rgba(0,0,0,0.6));">
              ${isJunkPhase ? "☄️" : curFam.icon}
            </span>
            <div>
              <div style="font-size: 13px; font-weight: 900; color: #fff;">
                ${isJunkPhase ? "Space Junk Hazard Check" : `${curFam.name} Dominion Trophy`}
              </div>
              <div style="font-size: 10px; color: ${isJunkPhase ? '#fca5a5' : '#a5b4fc'}; font-weight: 700;">
                ${isJunkPhase ? "Whoever collected the most junk debris loses 1 Dominion Trophy!" : "Majority holder claims the family Dominion Trophy 🏆"}
              </div>
            </div>
          </div>

          <!-- Live Score Counters -->
          <div class="nebula-live-counters-row">
            <div style="display: flex; align-items: center; gap: 6px;">
              <span style="font-size: 11px; font-weight: 800; color: ${p1.color};">${p1.name}:</span>
              <span class="nebula-count-badge">${this.nebulaAnimCountP1}</span>
            </div>

            <span style="font-size: 12px; font-weight: 900; color: #64748b;">VS</span>

            <div style="display: flex; align-items: center; gap: 6px;">
              <span style="font-size: 11px; font-weight: 800; color: ${p2.color};">${p2.name}:</span>
              <span class="nebula-count-badge">${this.nebulaAnimCountP2}</span>
            </div>
          </div>
        </div>

        <!-- Both Players' Unpacked Trays -->
        <div class="nebula-trays-wrapper">
          <!-- Player 1 Tray -->
          <div class="nebula-player-tray" style="border-color: ${p1.color}88;">
            <div class="nebula-tray-header">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span style="font-size: 20px;">${p1.icon || '🧑‍🚀'}</span>
                <span style="font-size: 13px; font-weight: 900; color: ${p1.color};">${p1.name}</span>
                <span style="font-size: 11px; color: #94a3b8; font-weight: 700;">(${p1Stack.length} cards fanned out)</span>
              </div>

              <!-- Trophies Claimed so far -->
              <div style="display: flex; align-items: center; gap: 4px;">
                <span style="font-size: 10px; color: #94a3b8; font-weight: 700; margin-right: 2px;">Trophies:</span>
                ${p1WonTrophies.length > 0 ? p1WonTrophies.map(t => html`
                  <span class="nebula-trophy-won-pill">${t.icon} 🏆</span>
                `) : html`<span style="font-size: 10px; color: #64748b; font-style: italic;">None yet</span>`}
              </div>
            </div>

            <!-- Fanned Cards Grid -->
            <div class="nebula-cards-grid">
              ${p1Stack.map((item, idx) => {
                const face = item.face || {};
                const isMatch = this.nebulaEndPhase === "count_family" && face.family === curFam.id;
                const isHazard = face.type === "hazard";
                const isHazardActive = isJunkPhase && isHazard;
                let stateClass = "";
                if (this.nebulaEndPhase === "count_family") {
                  stateClass = isMatch ? `highlighted ${face.family}` : "dimmed";
                } else if (isJunkPhase) {
                  stateClass = isHazardActive ? "highlighted hazard" : "dimmed";
                }
                return html`
                  <div
                    class="nebula-mini-card ${face.family || face.type} ${stateClass}"
                    style="animation-delay: ${idx * 0.04}s;"
                    title="${face.name} (${face.family || 'hazard'})"
                  >
                    <span style="font-size: 8px; font-weight: 800; opacity: 0.7;">#${idx + 1}</span>
                    <span style="font-size: 24px; line-height: 1;">${face.icon}</span>
                    <span style="font-size: 7.5px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; color: #fff;">
                      ${face.name}
                    </span>
                  </div>
                `;
              })}
            </div>
          </div>

          <!-- Player 2 Tray -->
          <div class="nebula-player-tray" style="border-color: ${p2.color}88;">
            <div class="nebula-tray-header">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span style="font-size: 20px;">${p2.icon || '👾'}</span>
                <span style="font-size: 13px; font-weight: 900; color: ${p2.color};">${p2.name}</span>
                <span style="font-size: 11px; color: #94a3b8; font-weight: 700;">(${p2Stack.length} cards fanned out)</span>
              </div>

              <!-- Trophies Claimed so far -->
              <div style="display: flex; align-items: center; gap: 4px;">
                <span style="font-size: 10px; color: #94a3b8; font-weight: 700; margin-right: 2px;">Trophies:</span>
                ${p2WonTrophies.length > 0 ? p2WonTrophies.map(t => html`
                  <span class="nebula-trophy-won-pill">${t.icon} 🏆</span>
                `) : html`<span style="font-size: 10px; color: #64748b; font-style: italic;">None yet</span>`}
              </div>
            </div>

            <!-- Fanned Cards Grid -->
            <div class="nebula-cards-grid">
              ${p2Stack.map((item, idx) => {
                const face = item.face || {};
                const isMatch = this.nebulaEndPhase === "count_family" && face.family === curFam.id;
                const isHazard = face.type === "hazard";
                const isHazardActive = isJunkPhase && isHazard;
                let stateClass = "";
                if (this.nebulaEndPhase === "count_family") {
                  stateClass = isMatch ? `highlighted ${face.family}` : "dimmed";
                } else if (isJunkPhase) {
                  stateClass = isHazardActive ? "highlighted hazard" : "dimmed";
                }
                return html`
                  <div
                    class="nebula-mini-card ${face.family || face.type} ${stateClass}"
                    style="animation-delay: ${idx * 0.04}s;"
                    title="${face.name} (${face.family || 'hazard'})"
                  >
                    <span style="font-size: 8px; font-weight: 800; opacity: 0.7;">#${idx + 1}</span>
                    <span style="font-size: 24px; line-height: 1;">${face.icon}</span>
                    <span style="font-size: 7.5px; font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; color: #fff;">
                      ${face.name}
                    </span>
                  </div>
                `;
              })}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  renderNebulaGame() {
    const p1 = this.gameConfig.players?.[0] || this.setupPlayers[0];
    const p2 = this.gameConfig.players?.[1] || this.setupPlayers[1];
    const p1Stack = this.nebulaStacks?.[p1.id] || [];
    const p2Stack = this.nebulaStacks?.[p2.id] || [];
    const p1Top = p1Stack[p1Stack.length - 1];
    const p2Top = p2Stack[p2Stack.length - 1];

    const alphaCount = this.nebulaPiles?.deck_left?.length || 0;
    const betaCount = this.nebulaPiles?.deck_right?.length || 0;

    const trophies = this.gameConfig.board?.trophies || [
      { family: "alien_green", icon: "👽", name: "Green Martian" },
      { family: "alien_pixel", icon: "👾", name: "Pixel Invader" },
      { family: "robot", icon: "🤖", name: "Scrap Bot" },
      { family: "ufo", icon: "🛸", name: "Saucer Scout" }
    ];

    const countFam = (stack, fam) => stack.filter(item => item.face?.family === fam).length;

    return html`
      <div class="nebula-board-container">
        <!-- 1. TOP GALACTIC DOMINION TROPHIES ROW -->
        <div class="nebula-trophies-row">
          ${trophies.map(trophy => {
            const p1c = countFam(p1Stack, trophy.family);
            const p2c = countFam(p2Stack, trophy.family);
            let leaderClass = "";
            let leaderText = "Contested";
            if (p1c > p2c) {
              leaderClass = "leader-p1";
              leaderText = `${p1.name.split(' ')[0]} leads (${p1c} vs ${p2c})`;
            } else if (p2c > p1c) {
              leaderClass = "leader-p2";
              leaderText = `${p2.name.split(' ')[0]} leads (${p2c} vs ${p1c})`;
            } else if (p1c > 0 && p1c === p2c) {
              leaderText = `Tied (${p1c} each)`;
            }
            return html`
              <div class="nebula-trophy-card ${leaderClass}">
                <span class="nebula-trophy-icon">${trophy.icon}</span>
                <div class="nebula-trophy-info">
                  <div class="nebula-trophy-title">${trophy.name}</div>
                  <div class="nebula-trophy-status">${leaderText}</div>
                </div>
              </div>
            `;
          })}
        </div>

        <!-- 2. MAIN CENTER STAGE: P1 STACK | CENTRAL DRAW PILES | P2 STACK -->
        <div class="nebula-center-stage">
          <!-- PLAYER 1 DOCK & SCORING STACK -->
          <div
            class="nebula-player-dock ${this.activePlayerIndex === 0 ? 'active' : ''}"
            style="--dock-color: ${p1.color}; --dock-glow: ${p1.color}55;"
          >
            <div class="nebula-dock-header">
              <span style="font-size: 22px;">${p1.icon || '🧑‍🚀'}</span>
              <div style="flex: 1; min-width: 0;">
                <div style="font-weight: 800; font-size: 13px; color: ${p1.color}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                  ${p1.name}
                </div>
                <div style="font-size: 10px; color: #94a3b8; font-weight: 600;">
                  📚 ${p1Stack.length} cards collected
                </div>
              </div>
              ${this.activePlayerIndex === 0 ? html`
                <span style="font-size: 10px; font-weight: 900; background: ${p1.color}; color: #0b1118; padding: 2px 6px; border-radius: 10px;">ACTIVE</span>
              ` : null}
            </div>

            <!-- Top Face-Up Card on Stack -->
            <div class="nebula-stack-visual">
              ${p1Top ? html`
                <div class="nebula-card-view ${p1Top.face?.family || p1Top.face?.type}">
                  <span style="font-size: 10px; font-weight: 900; color: #94a3b8; letter-spacing: 0.5px;">TOP CARD</span>
                  <span style="font-size: 42px; line-height: 1; filter: drop-shadow(0 4px 6px rgba(0,0,0,0.5));">${p1Top.face?.icon}</span>
                  <div>
                    <div style="font-size: 12px; font-weight: 800; color: #fff;">${p1Top.face?.name}</div>
                    <div style="font-size: 9px; font-weight: 700; color: ${p1Top.face?.type === 'hazard' ? '#f87171' : '#38bdf8'};">
                      ${p1Top.face?.type === 'hazard' ? '☄️ SPACE JUNK' : (p1Top.face?.family?.replace('alien_', '').toUpperCase() || 'ALIEN')}
                    </div>
                  </div>
                </div>
              ` : html`
                <div class="nebula-empty-stack">
                  <span style="font-size: 28px; opacity: 0.5;">🗂️</span>
                  <span>Empty Stack</span>
                  <span style="font-size: 9px; opacity: 0.7;">Draft aliens to bury here</span>
                </div>
              `}
            </div>

            <div style="font-size: 10px; color: #64748b; font-style: italic; text-align: center;">
              ${p1Stack.length > 1 ? `(${p1Stack.length - 1} cards buried underneath)` : '(Stack starts empty)'}
            </div>
          </div>

          <!-- CENTRAL DRAW PILES -->
          <div class="nebula-draw-piles-area">
            <div style="text-align: center;">
              <div style="font-size: 12px; font-weight: 900; color: #c7d2fe; letter-spacing: 0.5px;">CENTRAL SECTOR DECKS</div>
              <div style="font-size: 10px; color: #818cf8;">
                ${this.turnPhase === 'choose_pile'
                  ? `👉 ${this.activePlayer.name}: Choose Sector Alpha or Beta to draw!`
                  : `🔍 Card drawn! Inspect both sides below.`}
              </div>
            </div>

            <div class="nebula-piles-row">
              <!-- Sector Alpha Pile -->
              <div
                class="nebula-deck-card ${this.turnPhase === 'choose_pile' && alphaCount > 0 ? 'pulsing' : ''} ${alphaCount === 0 ? 'empty' : ''}"
                @click="${() => this.chooseNebulaPile('deck_left')}"
                title="${alphaCount > 0 ? 'Draw from Sector Alpha' : 'Sector Alpha exhausted'}"
              >
                <div style="display: flex; justify-content: space-between; width: 100%; align-items: center;">
                  <span style="font-size: 10px; font-weight: 900; color: #818cf8;">SECTOR α</span>
                  <span style="font-size: 10px; background: rgba(0,0,0,0.4); padding: 1px 5px; border-radius: 6px; font-weight: 800; color: #38bdf8;">
                    ${alphaCount}/20
                  </span>
                </div>

                <div style="display: flex; flex-direction: column; align-items: center; gap: 4px;">
                  <span style="font-size: 40px; filter: drop-shadow(0 2px 8px rgba(99, 102, 241, 0.6));">🌌</span>
                  <div style="font-size: 11px; font-weight: 800; color: #f8fafc;">Sector Alpha</div>
                </div>

                <button
                  class="btn btn-primary"
                  style="padding: 4px 8px; font-size: 10px; width: 100%; justify-content: center;"
                  ?disabled="${alphaCount === 0 || this.turnPhase !== 'choose_pile'}"
                >
                  ${alphaCount === 0 ? 'EMPTY' : '👉 DRAW'}
                </button>
              </div>

              <!-- Sector Beta Pile -->
              <div
                class="nebula-deck-card ${this.turnPhase === 'choose_pile' && betaCount > 0 ? 'pulsing' : ''} ${betaCount === 0 ? 'empty' : ''}"
                style="border-color: #a855f7; background: linear-gradient(135deg, #2e1065, #581c87);"
                @click="${() => this.chooseNebulaPile('deck_right')}"
                title="${betaCount > 0 ? 'Draw from Sector Beta' : 'Sector Beta exhausted'}"
              >
                <div style="display: flex; justify-content: space-between; width: 100%; align-items: center;">
                  <span style="font-size: 10px; font-weight: 900; color: #d8b4fe;">SECTOR β</span>
                  <span style="font-size: 10px; background: rgba(0,0,0,0.4); padding: 1px 5px; border-radius: 6px; font-weight: 800; color: #c084fc;">
                    ${betaCount}/20
                  </span>
                </div>

                <div style="display: flex; flex-direction: column; align-items: center; gap: 4px;">
                  <span style="font-size: 40px; filter: drop-shadow(0 2px 8px rgba(168, 85, 247, 0.6));">🌀</span>
                  <div style="font-size: 11px; font-weight: 800; color: #f8fafc;">Sector Beta</div>
                </div>

                <button
                  class="btn btn-primary"
                  style="padding: 4px 8px; font-size: 10px; width: 100%; justify-content: center; background: #a855f7; border-color: #a855f7;"
                  ?disabled="${betaCount === 0 || this.turnPhase !== 'choose_pile'}"
                >
                  ${betaCount === 0 ? 'EMPTY' : '👉 DRAW'}
                </button>
              </div>
            </div>
          </div>

          <!-- PLAYER 2 DOCK & SCORING STACK -->
          <div
            class="nebula-player-dock ${this.activePlayerIndex === 1 ? 'active' : ''}"
            style="--dock-color: ${p2.color}; --dock-glow: ${p2.color}55;"
          >
            <div class="nebula-dock-header">
              <span style="font-size: 22px;">${p2.icon || '👾'}</span>
              <div style="flex: 1; min-width: 0;">
                <div style="font-weight: 800; font-size: 13px; color: ${p2.color}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                  ${p2.name}
                </div>
                <div style="font-size: 10px; color: #94a3b8; font-weight: 600;">
                  📚 ${p2Stack.length} cards collected
                </div>
              </div>
              ${this.activePlayerIndex === 1 ? html`
                <span style="font-size: 10px; font-weight: 900; background: ${p2.color}; color: #0b1118; padding: 2px 6px; border-radius: 10px;">ACTIVE</span>
              ` : null}
            </div>

            <!-- Top Face-Up Card on Stack -->
            <div class="nebula-stack-visual">
              ${p2Top ? html`
                <div class="nebula-card-view ${p2Top.face?.family || p2Top.face?.type}">
                  <span style="font-size: 10px; font-weight: 900; color: #94a3b8; letter-spacing: 0.5px;">TOP CARD</span>
                  <span style="font-size: 42px; line-height: 1; filter: drop-shadow(0 4px 6px rgba(0,0,0,0.5));">${p2Top.face?.icon}</span>
                  <div>
                    <div style="font-size: 12px; font-weight: 800; color: #fff;">${p2Top.face?.name}</div>
                    <div style="font-size: 9px; font-weight: 700; color: ${p2Top.face?.type === 'hazard' ? '#f87171' : '#38bdf8'};">
                      ${p2Top.face?.type === 'hazard' ? '☄️ SPACE JUNK' : (p2Top.face?.family?.replace('alien_', '').toUpperCase() || 'ALIEN')}
                    </div>
                  </div>
                </div>
              ` : html`
                <div class="nebula-empty-stack">
                  <span style="font-size: 28px; opacity: 0.5;">🗂️</span>
                  <span>Empty Stack</span>
                  <span style="font-size: 9px; opacity: 0.7;">Draft aliens to bury here</span>
                </div>
              `}
            </div>

            <div style="font-size: 10px; color: #64748b; font-style: italic; text-align: center;">
              ${p2Stack.length > 1 ? `(${p2Stack.length - 1} cards buried underneath)` : '(Stack starts empty)'}
            </div>
          </div>
        </div>

        <!-- 3. TOAST LOG MESSAGE STRIP -->
        <div style="background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 10px; padding: 8px 14px; text-align: center; font-size: 12px; font-weight: 700; color: #e2e8f0; max-width: 800px; margin: 0 auto; width: 100%; box-sizing: border-box;">
          ${this.logMessages[this.logMessages.length - 1] || "Nebula exploration in progress..."}
        </div>
      </div>

      <!-- 4. CARD INSPECTION & FLIP OVERLAY -->
      ${this.nebulaInspectingCard ? (() => {
        const card = this.nebulaInspectingCard;
        const currentFace = this.nebulaCardFlipped ? card.back : card.front;
        const reverseFace = this.nebulaCardFlipped ? card.front : card.back;
        const activeP = this.activePlayer;
        const oppP = this.opponentPlayer;
        const isHazard = currentFace.type === "hazard";

        return html`
          <div class="nebula-inspect-modal">
            <div style="text-align: center; margin-bottom: 12px;">
              <span style="font-size: 11px; font-weight: 900; color: #38bdf8; text-transform: uppercase; letter-spacing: 1px;">
                ${activeP.name}'S DRAW
              </span>
              <h2 style="margin: 2px 0 0 0; font-size: 18px; color: #fff;">
                Inspect Double-Sided Card 🔍
              </h2>
            </div>

            <!-- Double-Sided Card Presentation -->
            <div
              class="nebula-inspect-card-large ${currentFace.family || currentFace.type}"
              @click="${() => this.flipNebulaCard()}"
              title="Click anywhere on card to flip!"
            >
              <div style="display: flex; justify-content: space-between; width: 100%; align-items: center;">
                <span style="font-size: 10px; font-weight: 900; background: rgba(0,0,0,0.5); padding: 2px 7px; border-radius: 8px; color: ${this.nebulaCardFlipped ? '#f43f5e' : '#38bdf8'};">
                  ${this.nebulaCardFlipped ? 'SIDE B (BACK)' : 'SIDE A (FRONT)'}
                </span>
                <span style="font-size: 10px; font-weight: 800; color: #94a3b8;">
                  Tap to Flip 🔄
                </span>
              </div>

              <div style="display: flex; flex-direction: column; align-items: center; gap: 8px;">
                <span style="font-size: 68px; line-height: 1; filter: drop-shadow(0 4px 10px rgba(0,0,0,0.7));">
                  ${currentFace.icon}
                </span>
                <div style="font-size: 18px; font-weight: 900; color: #fff;">
                  ${currentFace.name}
                </div>
                <span style="font-size: 11px; font-weight: 900; padding: 2px 8px; border-radius: 12px; background: ${isHazard ? '#ef4444' : '#059669'}; color: #fff;">
                  ${isHazard ? '☄️ SPACE JUNK / HAZARD' : `👽 ${currentFace.family?.replace('alien_', '').toUpperCase() || 'ALIEN'}`}
                </span>
              </div>

              <!-- Other Side Preview Badge -->
              <div style="width: 100%; padding: 6px 10px; background: rgba(0,0,0,0.4); border-radius: 10px; display: flex; align-items: center; justify-content: space-between; font-size: 11px;">
                <span style="color: #94a3b8; font-weight: 700;">Reverse Side:</span>
                <span style="font-weight: 800; color: #f8fafc;">${reverseFace.icon} ${reverseFace.name}</span>
              </div>
            </div>

            <!-- Action Buttons -->
            <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 16px; width: 230px;">
              <button
                class="btn"
                style="justify-content: center; padding: 8px; font-weight: 800; background: #334155; border-color: #475569;"
                @click="${() => this.flipNebulaCard()}"
              >
                🔄 Flip to ${this.nebulaCardFlipped ? 'Side A' : 'Side B'} (${reverseFace.icon})
              </button>

              ${isHazard ? html`
                <button
                  class="btn"
                  style="justify-content: center; padding: 10px; font-weight: 900; background: linear-gradient(135deg, #b91c1c, #ef4444); border-color: #f87171; color: #fff; box-shadow: 0 0 16px rgba(239, 68, 68, 0.5);"
                  @click="${() => this.deployNebulaCard(true)}"
                >
                  ☄️ Slap Junk on ${oppP.name}!
                </button>
              ` : html`
                <button
                  class="btn btn-primary"
                  style="justify-content: center; padding: 10px; font-weight: 900; background: linear-gradient(135deg, #059669, #10b981); border-color: #34d399; color: #fff; box-shadow: 0 0 16px rgba(16, 185, 129, 0.4);"
                  @click="${() => this.deployNebulaCard(true)}"
                >
                  🚀 Deploy ${currentFace.icon} to My Stack
                </button>
              `}
            </div>
          </div>
        `;
      })() : null}

      <!-- 5. END GAME & SCORING REVEAL MODAL -->
      ${this.nebulaScoringRevealed ? (
        this.nebulaEndPhase !== "winner" ? this.renderNebulaEndAnimation() : (() => {
        const res = this.nebulaScoringRevealed;
        const p1 = res.p1.player;
        const p2 = res.p2.player;

        return html`
          <div class="winner-modal">
            <div class="winner-box" style="max-width: 520px; width: 90%; max-height: 90vh; overflow-y: auto;">
              <div style="font-size: 44px; filter: drop-shadow(0 2px 10px rgba(234, 179, 8, 0.5));">🏆</div>
              <h2 style="margin: 0; color: #38bdf8; font-size: 22px;">Galactic Dominion Settled!</h2>
              <div style="font-size: 11px; color: #94a3b8; font-weight: 700;">
                Draw deck exhausted: <strong>${res.exhaustedPileName}</strong>
              </div>

              <!-- Dominion Family Breakdown Table -->
              <table class="nebula-scoring-table">
                <thead>
                  <tr>
                    <th style="text-align: left;">Alien Family</th>
                    <th>${p1.name}</th>
                    <th>${p2.name}</th>
                    <th>Trophy Claimed</th>
                  </tr>
                </thead>
                <tbody>
                  ${res.familyResults.map(fam => html`
                    <tr>
                      <td style="text-align: left; font-weight: 800;">
                        <span>${fam.icon}</span> ${fam.name}
                      </td>
                      <td style="font-weight: ${fam.p1Count > fam.p2Count ? '900' : '400'}; color: ${fam.p1Count > fam.p2Count ? p1.color : '#94a3b8'};">
                        ${fam.p1Count} ${fam.p1Count > fam.p2Count ? '★' : ''}
                      </td>
                      <td style="font-weight: ${fam.p2Count > fam.p1Count ? '900' : '400'}; color: ${fam.p2Count > fam.p1Count ? p2.color : '#94a3b8'};">
                        ${fam.p2Count} ${fam.p2Count > fam.p1Count ? '★' : ''}
                      </td>
                      <td style="font-weight: 800; color: #facc15;">
                        ${fam.winnerId ? (fam.winnerId === p1.id ? `${p1.name.split(' ')[0]} 🏆` : `${p2.name.split(' ')[0]} 🏆`) : '🤝 Split'}
                      </td>
                    </tr>
                  `)}
                  <!-- Space Junk Row -->
                  <tr style="background: rgba(239, 68, 68, 0.1);">
                    <td style="text-align: left; font-weight: 800; color: #f87171;">
                      <span>☄️</span> Space Junk
                    </td>
                    <td style="font-weight: 800; color: ${res.p1.junk > res.p2.junk ? '#ef4444' : '#94a3b8'};">
                      ${res.p1.junk} ${res.p1.junk > res.p2.junk ? '⚠️' : ''}
                    </td>
                    <td style="font-weight: 800; color: ${res.p2.junk > res.p1.junk ? '#ef4444' : '#94a3b8'};">
                      ${res.p2.junk} ${res.p2.junk > res.p1.junk ? '⚠️' : ''}
                    </td>
                    <td style="font-size: 11px; font-weight: 800; color: #ef4444;">
                      -1 Trophy Penalty
                    </td>
                  </tr>
                </tbody>
              </table>

              <!-- Penalty Notice -->
              <div style="background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.3); border-radius: 8px; padding: 8px; font-size: 11px; font-weight: 700; color: #fca5a5; margin-bottom: 12px;">
                ☄️ ${res.junkPenaltyMessage}
              </div>

              <!-- Final Score Summary -->
              <div style="display: flex; justify-content: space-around; width: 100%; padding: 12px; background: rgba(15, 23, 42, 0.6); border-radius: 12px; margin-bottom: 14px;">
                <div style="text-align: center;">
                  <div style="font-size: 12px; font-weight: 800; color: ${p1.color};">${p1.name}</div>
                  <div style="font-size: 24px; font-weight: 900; color: #facc15; margin: 4px 0;">
                    ${'🏆'.repeat(res.p1.finalTrophies) || '0'}
                  </div>
                  <div style="font-size: 10px; color: #94a3b8;">${res.p1.finalTrophies} Net Trophies</div>
                </div>

                <div style="font-size: 20px; font-weight: 900; color: #64748b; align-self: center;">VS</div>

                <div style="text-align: center;">
                  <div style="font-size: 12px; font-weight: 800; color: ${p2.color};">${p2.name}</div>
                  <div style="font-size: 24px; font-weight: 900; color: #facc15; margin: 4px 0;">
                    ${'🏆'.repeat(res.p2.finalTrophies) || '0'}
                  </div>
                  <div style="font-size: 10px; color: #94a3b8;">${res.p2.finalTrophies} Net Trophies</div>
                </div>
              </div>

              <!-- Winner Celebration -->
              <div style="font-size: 16px; font-weight: 900; color: #00c9a7; margin-bottom: 14px;">
                ${res.overallWinner ? `🎉 ${res.overallWinner.name} Claims Galactic Dominion!` : '🤝 The Galaxy Remains in Peaceful Equilibrium!'}
              </div>

              <div style="display: flex; gap: 8px; justify-content: center;">
                <button
                  class="btn btn-primary"
                  style="padding: 10px 16px; font-size: 12px; justify-content: center;"
                  @click="${() => this.startGame()}"
                >
                  🚀 Play Rematch
                </button>
                <button
                  class="btn"
                  style="padding: 10px 16px; font-size: 12px; justify-content: center;"
                  @click="${() => this.returnToLobby()}"
                >
                  ⚙️ Return to Lobby
                </button>
              </div>
            </div>
          </div>
        `;
      })()) : null}
    `;
  }

  renderTrackSvg() {
    const tiles = this.gameConfig.board?.tiles || [];
    const bridges = this.gameConfig.board?.bridges || [];
    const dial = this.gameConfig.board?.dial;

    return svg`
      <g transform="translate(${400 + this.pan.x}, ${300 + this.pan.y}) scale(${this.zoom})">
        <!-- Thematic Scenery Background -->
        ${this.isHoppers ? svg`
          <ellipse cx="0" cy="15" rx="380" ry="260" fill="#14532d" opacity="0.45" />
          <ellipse cx="0" cy="0" rx="290" ry="200" fill="#15803d" opacity="0.45" />
          <ellipse cx="0" cy="-20" rx="195" ry="140" fill="#16a34a" opacity="0.5" />
          <circle cx="0" cy="-95" r="42" fill="#f59e0b" opacity="0.22" />
        ` : this.isWaterLeaves ? svg`
          <ellipse cx="0" cy="0" rx="390" ry="255" fill="#0f172a" opacity="0.6" />
          <ellipse cx="0" cy="-10" rx="370" ry="235" fill="#0369a1" opacity="0.3" />
          <ellipse cx="0" cy="-10" rx="285" ry="180" fill="#0284c7" opacity="0.25" />
          <ellipse cx="-230" cy="0" rx="115" ry="180" fill="#065f46" opacity="0.45" />
          <ellipse cx="0" cy="20" rx="125" ry="145" fill="#065f46" opacity="0.45" />
          <ellipse cx="230" cy="-40" rx="115" ry="180" fill="#065f46" opacity="0.45" />
        ` : null}

        <!-- Connecting Path Track Curves -->
        <path
          d="${this.computeTrackPath(tiles)}"
          fill="none"
          stroke="rgba(250, 204, 21, 0.45)"
          stroke-width="4"
          stroke-dasharray="6,6"
          stroke-linecap="round"
        />

        <!-- Retractable Bridges -->
        ${bridges.map(b => {
          const isActive = this.activeBridges.includes(b.id);
          return svg`
            <g class="bridge-group">
              ${isActive ? svg`
                <line x1="${b.x1}" y1="${b.y1}" x2="${b.x2}" y2="${b.y2}" stroke="#854d0e" stroke-width="26" stroke-linecap="round" />
                <line x1="${b.x1}" y1="${b.y1}" x2="${b.x2}" y2="${b.y2}" stroke="#a16207" stroke-width="20" stroke-dasharray="5,6" stroke-linecap="butt" />
                <line x1="${b.x1}" y1="${b.y1 - 10}" x2="${b.x2}" y2="${b.y2 - 10}" stroke="#facc15" stroke-width="2" />
                <line x1="${b.x1}" y1="${b.y1 + 10}" x2="${b.x2}" y2="${b.y2 + 10}" stroke="#facc15" stroke-width="2" />
                <text x="${(b.x1 + b.x2) / 2}" y="${(b.y1 + b.y2) / 2 + 4}" font-size="9" font-weight="900" fill="#fef08a" text-anchor="middle">🌉 EXTENDED</text>
              ` : svg`
                <line x1="${b.x1}" y1="${b.y1}" x2="${b.x2}" y2="${b.y2}" stroke="#0369a1" stroke-width="24" stroke-linecap="round" stroke-dasharray="3,7" opacity="0.6" />
                <text x="${(b.x1 + b.x2) / 2}" y="${(b.y1 + b.y2) / 2 - 6}" font-size="12" text-anchor="middle">⚠️</text>
                <text x="${(b.x1 + b.x2) / 2}" y="${(b.y1 + b.y2) / 2 + 10}" font-size="8" font-weight="900" fill="#f87171" text-anchor="middle">RETRACTED</text>
              `}
            </g>
          `;
        })}

        <!-- Stepping Bubbles / Tiles -->
        ${tiles.map(tile => {
          const isOpenHole = this.openHoles.includes(tile.stepIndex);
          const isValid = this.validMoves.some(m => m.stepIndex === tile.stepIndex);
          const badgeLabel = this.getStepBadge(tile);

          if (isOpenHole) {
            return svg`
              <g class="tile-group" style="cursor: pointer;" @click="${() => this.handleTileClick(tile)}">
                <circle cx="${tile.x}" cy="${tile.y}" r="24" fill="#09090b" stroke="${isValid ? '#00c9a7' : '#ef4444'}" stroke-width="${isValid ? 4 : 2.8}" style="${isValid ? 'filter: drop-shadow(0 0 10px #00c9a7);' : ''}" />
                <ellipse cx="${tile.x}" cy="${tile.y + 3}" rx="18" ry="12" fill="#000" />
                <text x="${tile.x}" y="${tile.y - 12}" font-size="8" font-weight="900" fill="#ef4444" text-anchor="middle">🕳️ HOLE</text>
                <text x="${tile.x}" y="${tile.y + 6}" font-size="15" text-anchor="middle">🕳️</text>
                <text x="${tile.x}" y="${tile.y + 19}" font-size="9" font-weight="900" fill="#fca5a5" text-anchor="middle">${badgeLabel}</text>
              </g>
            `;
          }

          const badgeWidth = badgeLabel === 'START' ? 36 : badgeLabel === 'GOAL' ? 30 : 22;

          return svg`
            <g class="tile-group" style="cursor: pointer;" @click="${() => this.handleTileClick(tile)}">
              <circle
                class="tile-polygon ${isValid ? 'valid-move' : ''}"
                cx="${tile.x}" cy="${tile.y}" r="24"
                fill="${tile.fill || '#1e293b'}"
                stroke="${isValid ? '#00c9a7' : '#334155'}"
                stroke-width="${isValid ? 4 : 2}"
                style="${isValid ? 'filter: drop-shadow(0 0 12px #00c9a7);' : ''}"
              />
              <rect x="${tile.x - badgeWidth / 2}" y="${tile.y - 22}" width="${badgeWidth}" height="12" rx="4" fill="rgba(0,0,0,0.6)" />
              <text x="${tile.x}" y="${tile.y - 13}" font-size="8.5" font-weight="900" fill="#facc15" text-anchor="middle">${badgeLabel}</text>
              <text class="tile-icon" x="${tile.x}" y="${tile.y + 8}" font-size="18" text-anchor="middle">${tile.icon || '🐾'}</text>
              ${tile.jumpSteps ? svg`<text x="${tile.x}" y="${tile.y + 20}" font-size="8" font-weight="900" fill="#fbbf24" text-anchor="middle">+${tile.jumpSteps} JUMP</text>` : null}
              ${tile.slideSteps ? svg`<text x="${tile.x}" y="${tile.y + 20}" font-size="8" font-weight="900" fill="#f87171" text-anchor="middle">-${tile.slideSteps} SLIP</text>` : null}
              ${tile.type === 'finish' ? svg`<text x="${tile.x}" y="${tile.y + 20}" font-size="8" font-weight="900" fill="#fbbf24" text-anchor="middle">👑 GOAL</text>` : null}
            </g>
          `;
        })}

        <!-- Central / Summit Dial Mechanism -->
        ${dial ? svg`
          <g class="dial-container" transform="translate(${dial.cx}, ${dial.cy})">
            <circle r="48" fill="#1e293b" stroke="#f59e0b" stroke-width="3.5" filter="drop-shadow(0 4px 10px rgba(0,0,0,0.5))" />
            <circle r="44" fill="#0f172a" />

            <text x="0" y="-34" font-size="8" font-weight="900" fill="#94a3b8" text-anchor="middle">PHASE I</text>
            <text x="32" y="3" font-size="8" font-weight="900" fill="#94a3b8" text-anchor="middle">II</text>
            <text x="0" y="39" font-size="8" font-weight="900" fill="#94a3b8" text-anchor="middle">III</text>
            <text x="-32" y="3" font-size="8" font-weight="900" fill="#94a3b8" text-anchor="middle">IV</text>

            <g transform="rotate(${this.dialRotation || 0})" style="transition: transform 0.6s cubic-bezier(0.34, 1.56, 0.64, 1);">
              ${this.isHoppers ? svg`
                <!-- Spinning Golden Sunflower Dial -->
                <path d="M -6,0 L 0,-34 L 6,0 Z" fill="#facc15" stroke="#fff" stroke-width="1" />
                <path d="M -6,0 L 0,34 L 6,0 Z" fill="#eab308" stroke="#fff" stroke-width="0.9" />
                <path d="M 0,-6 L 34,0 L 0,6 Z" fill="#eab308" stroke="#fff" stroke-width="0.9" />
                <path d="M 0,-6 L -34,0 L 0,6 Z" fill="#eab308" stroke="#fff" stroke-width="0.9" />
                <circle cx="0" cy="0" r="12" fill="#78350f" stroke="#fef08a" stroke-width="1.8" />
                <text x="0" y="4" font-size="12" text-anchor="middle">🌻</text>
              ` : svg`
                <rect x="-4" y="-34" width="8" height="68" rx="3" fill="#0284c7" stroke="#fff" stroke-width="1" />
                <rect x="-34" y="-4" width="68" height="8" rx="3" fill="#0284c7" stroke="#fff" stroke-width="1" />
                <circle cx="0" cy="0" r="12" fill="#0369a1" stroke="#fff" stroke-width="1.5" />
                <text x="0" y="4" font-size="12" text-anchor="middle">🌊</text>
              `}
            </g>

            <g transform="translate(0, 62)">
              <rect x="-65" y="-10" width="130" height="20" rx="10" fill="#0f172a" stroke="#f59e0b" stroke-width="1.5" />
              <text x="0" y="4" font-size="9" font-weight="900" fill="#fef08a" text-anchor="middle">
                ${dial.states?.[this.dialStep]?.name?.split(' ')?.[0] || 'PHASE'} ${this.dialStep + 1}/4
              </text>
            </g>
          </g>
        ` : null}

        <!-- Starting Reserve Bench & Fallen Burrow -->
        <g transform="translate(-365, 210)">
          <rect x="0" y="0" width="165" height="64" rx="10" fill="#0f172a" stroke="${this.startsOffBoard ? '#22c55e' : '#334155'}" stroke-width="1.8" opacity="0.92" />
          <text x="82" y="15" font-size="9" font-weight="900" fill="${this.startsOffBoard ? '#86efac' : '#94a3b8'}" text-anchor="middle">${this.isHoppers ? '🦗 START OUTSIDE BOARD' : '🐸 STARTING RESERVE'}</text>
          ${this.renderReservePawns()}
        </g>

        <g transform="translate(200, 210)">
          <rect x="0" y="0" width="165" height="64" rx="10" fill="#0f172a" stroke="#ef4444" stroke-width="1.5" opacity="0.9" />
          <text x="82" y="15" font-size="9" font-weight="900" fill="#f87171" text-anchor="middle">🕳️ FALLEN PAWNS</text>
          ${this.renderLostPawns()}
        </g>

        <!-- Hop Trajectory & Landing Target Indicator -->
        ${this.renderHopTrajectory()}

        <!-- Active Player Pawns on Track -->
        ${this.renderActivePawnsOnTrack()}
      </g>
    `;
  }

  renderBoardSvg() {
    if (this.isTrackGame) {
      return this.renderTrackSvg();
    }
    const isHex = this.gameConfig.meta.gridType === "hex";
    const tiles = this.gameConfig.board.tiles;

    return svg`
      <g transform="translate(${400 + this.pan.x}, ${300 + this.pan.y}) scale(${this.zoom})">
        <!-- Jump Hole Trajectory Arcs (Hex Battle) -->
        ${isHex && (this.jumpHoles || []).map(hole => {
          const rad = this.gameConfig.meta.hexRadius || 32;
          const posA = this.hexToPixel(hole.tileA.q, hole.tileA.r, rad);
          const posB = this.hexToPixel(hole.tileB.q, hole.tileB.r, rad);
          const isAtoB = hole.direction === 'A_to_B';
          const fromX = isAtoB ? posA.x : posB.x;
          const fromY = isAtoB ? posA.y : posB.y;
          const toX = isAtoB ? posB.x : posA.x;
          const toY = isAtoB ? posB.y : posA.y;
          const midX = (fromX + toX) / 2;
          const midY = (fromY + toY) / 2 - 35;

          return svg`
            <g class="jumphole-link" pointer-events="none">
              <path
                d="M ${fromX} ${fromY} Q ${midX} ${midY} ${toX} ${toY}"
                fill="none"
                stroke="${hole.color || '#c084fc'}"
                stroke-width="2.5"
                stroke-dasharray="6,4"
                opacity="0.55"
              />
              <circle cx="${toX}" cy="${toY}" r="5" fill="${hole.color || '#c084fc'}" opacity="0.85" />
            </g>
          `;
        })}

        <!-- Render Board Tiles -->
        ${tiles.map(tile => {
          let cx = 0, cy = 0;
          let isValid = false;

          if (isHex) {
            const rad = this.gameConfig.meta.hexRadius || 26;
            const pos = this.hexToPixel(tile.q, tile.r, rad);
            cx = pos.x;
            cy = pos.y;
            isValid = this.validMoves.some(m => m.q === tile.q && m.r === tile.r);

            const isRevealed = tile.revealed || tile.type === 'mountain' || tile.type === 'pond' || tile.type === 'base' || tile.type === 'jumphole';

            let strokeColor = isValid ? '#00c9a7' : '#1e2530';
            let strokeWidth = isValid ? 3 : 1.5;
            let tileFill = isRevealed ? (tile.fill || '#252e3b') : '#0f172a';
            let displayIcon = isRevealed ? (tile.icon || '') : '❓';
            let displayLabel = isRevealed ? (tile.label || '') : '';

            if (isRevealed) {
              if (tile.type === 'jumphole') {
                const hole = (this.jumpHoles || []).find(h => h.id === tile.holeId);
                const isEntrance = hole && ((hole.direction === 'A_to_B' && tile.end === 'A') || (hole.direction === 'B_to_A' && tile.end === 'B'));
                if (isEntrance) {
                  strokeColor = hole?.color || '#c084fc';
                  strokeWidth = isValid ? 4 : 3;
                  displayIcon = '🌀';
                  displayLabel = `${hole?.name?.split(' ')?.[0] || 'Warp'} ➔`;
                } else {
                  strokeColor = '#475569';
                  strokeWidth = isValid ? 3 : 1.5;
                  displayIcon = '🕳️';
                  displayLabel = `${hole?.name?.split(' ')?.[0] || 'Warp'} Exit`;
                }
              } else if (!isValid) {
                if (tile.type === 'safehouse') { strokeColor = '#38bdf8'; strokeWidth = 2.2; }
                else if (tile.type === 'market') { strokeColor = '#f59e0b'; strokeWidth = 2.2; }
                else if (tile.type === 'goldmine') { strokeColor = '#eab308'; strokeWidth = 2.2; }
                else if (tile.type === 'pandora') { strokeColor = '#c084fc'; strokeWidth = 2.4; }
                else if (tile.type === 'healing') { strokeColor = '#f43f5e'; strokeWidth = 2.2; }
                else if (tile.type === 'base') { strokeColor = '#ef4444'; strokeWidth = 2.5; }
                else if (tile.type === 'pond') { strokeColor = '#0284c7'; strokeWidth = 2; tileFill = '#075985'; }
                else if (tile.type === 'mountain') { strokeColor = '#3f3f46'; strokeWidth = 2; tileFill = '#18181b'; }
              }
            } else if (!isValid) {
              strokeColor = '#334155';
              strokeWidth = 1.2;
            }

            return svg`
              <g class="tile-group" @click="${() => this.handleTileClick(tile)}">
                <polygon
                  class="tile-polygon ${isValid ? 'valid-move' : ''}"
                  points="${this.getHexPoints(cx, cy, rad - 2)}"
                  fill="${tileFill}"
                  stroke="${strokeColor}"
                  stroke-width="${strokeWidth}"
                />
                ${displayIcon ? svg`<text class="tile-icon" x="${cx}" y="${cy + 5}" font-size="15" opacity="${isRevealed ? 1 : 0.6}" text-anchor="middle">${displayIcon}</text>` : ""}
                ${displayLabel ? svg`<text class="tile-text" x="${cx}" y="${cy + 17}" font-size="8" text-anchor="middle">${displayLabel}</text>` : ""}
                ${tile.flags && tile.flags.length > 0 ? tile.flags.map((flag, fi) => {
                  const fx = cx + (fi === 0 ? -11 : 11);
                  const fy = cy - 12;
                  return svg`
                    <g class="tile-flag-badge">
                      <circle cx="${fx}" cy="${fy}" r="7" fill="${flag.ownerColor || '#f59e0b'}" stroke="#fff" stroke-width="1.2" />
                      <text x="${fx}" y="${fy + 3.5}" font-size="9" text-anchor="middle">🚩</text>
                    </g>
                  `;
                }) : ""}
              </g>
            `;
          } else {
            const size = this.isSafari ? 94 : (this.gameConfig.meta.squareSize || 64);
            const step = this.isSafari ? 104 : (size + 6);
            const x = (tile.x - 2) * step;
            const y = (tile.y - 2) * step;
            cx = x + size / 2;
            cy = y + size / 2;
            isValid = this.validMoves.some(m => m.x === tile.x && m.y === tile.y);

            let strokeColor = isValid ? '#00c9a7' : '#1e2530';
            let strokeWidth = isValid ? 3 : 1.5;
            let tileFill = tile.fill || '#252e3b';
            let tileIcon = tile.icon || '';
            let tileLabel = tile.label || '';
            let chestCount = 0;

            if (this.isSafari) {
              if (tile.type === 'chest') {
                const chest = this.getChestMeta(tile.chestId);
                tileFill = chest ? this.getChestCurrentBg(chest) : tileFill;
                tileIcon = chest ? this.getChestCurrentIcon(chest) : tileIcon;
                tileLabel = chest ? (this.safariActiveRule === "color" ? chest.colorName.split(' ')[0] : chest.categoryName.split(' ')[0]) : tileLabel;
                const subTitle = chest ? (this.safariActiveRule === "color" ? (chest.colorKey === 'red' ? 'Rot' : chest.colorKey === 'blue' ? 'Blau' : chest.colorKey === 'yellow' ? 'Gelb' : 'Grün') : (chest.categoryKey === 'living' ? 'Tiere' : chest.categoryKey === 'vehicle' ? 'Fahrzeuge' : chest.categoryKey === 'clothing' ? 'Kleidung' : 'Essen')) : '';
                chestCount = (this.safariChests[tile.chestId]?.length) || 0;

                const expectedChestId = this.safariActiveCard ? this.getExpectedChest(this.safariActiveCard, this.safariActiveRule) : null;
                const isTarget = (tile.chestId === expectedChestId);

                if (isTarget) {
                  strokeColor = '#facc15';
                  strokeWidth = 4;
                } else {
                  strokeColor = '#475569';
                  strokeWidth = 2;
                }

                let targetRuleLabel = "🎯 DESTINATION";
                let beaconWidth = 100;
                if (isTarget && this.safariActiveCard) {
                  if (this.safariActiveRule === "color") {
                    targetRuleLabel = `🎯 MATCH COLOR: ${this.safariActiveCard.colorDe.toUpperCase()}`;
                    beaconWidth = 142;
                  } else {
                    targetRuleLabel = `🎯 MATCH CATEGORY: ${this.safariActiveCard.categoryDe.toUpperCase()}`;
                    beaconWidth = 160;
                  }
                }

                const exemplars = this.safariActiveRule === "category" ? this.getCategoryExemplars(chest.categoryKey).join(" ") : "";

                return svg`
                  <g class="tile-group" style="cursor: pointer;" @click="${() => this.handleTileClick(tile)}">
                    <rect
                      class="tile-polygon ${isValid ? 'valid-move' : ''}"
                      x="${x}" y="${y}" width="${size}" height="${size}" rx="14"
                      fill="${tileFill}"
                      stroke="${strokeColor}"
                      stroke-width="${strokeWidth}"
                      style="${isTarget ? 'filter: drop-shadow(0 0 12px rgba(250, 204, 21, 0.9));' : ''}"
                    />
                    <!-- Chest Lid Header Bar -->
                    <rect x="${x}" y="${y}" width="${size}" height="24" rx="14" fill="rgba(0,0,0,0.35)" />
                    <text x="${cx}" y="${y + 16}" font-size="11" font-weight="900" fill="#fff" text-anchor="middle" letter-spacing="0.5">
                      ${tileLabel.toUpperCase()}
                    </text>
                    <!-- Main Chest Icon -->
                    <text class="tile-icon" x="${cx}" y="${cy + 5}" font-size="30" text-anchor="middle">
                      ${tileIcon}
                    </text>
                    <!-- Visual Category Exemplars or Color Dots -->
                    ${this.safariActiveRule === "category" ? svg`
                      <text x="${cx}" y="${y + size - 12}" font-size="11" letter-spacing="2" text-anchor="middle">
                        ${exemplars}
                      </text>
                    ` : svg`
                      <text class="tile-text" x="${cx}" y="${y + size - 12}" font-size="10" font-weight="900" fill="#ffffff" text-anchor="middle" letter-spacing="1">
                        ● ${subTitle.toUpperCase()} ●
                      </text>
                    `}
                    <!-- Count Badge -->
                    <g transform="translate(${x + size - 26}, ${y + size - 22})">
                      <rect width="22" height="17" rx="5" fill="#0f172a" opacity="0.9" />
                      <text x="11" y="12" font-size="10" font-weight="900" fill="#facc15" text-anchor="middle">${chestCount}</text>
                    </g>
                    <!-- Explicit Target Rule Beacon -->
                    ${isTarget ? svg`
                      <g transform="translate(${cx}, ${y - 11})">
                        <rect x="-${beaconWidth / 2}" y="-12" width="${beaconWidth}" height="20" rx="10" fill="#eab308" stroke="#fff" stroke-width="1.5" />
                        <text x="0" y="2" font-size="9" font-weight="900" fill="#0f172a" text-anchor="middle">${targetRuleLabel}</text>
                      </g>
                    ` : null}
                  </g>
                `;
              } else if (tile.type === 'rule_shift') {
                return svg`
                  <g class="tile-group" style="cursor: pointer;" @click="${() => this.handleTileClick(tile)}">
                    <rect
                      class="tile-polygon ${isValid ? 'valid-move' : ''}"
                      x="${x}" y="${y}" width="${size}" height="${size}" rx="14"
                      fill="#581c87"
                      stroke="#c084fc"
                      stroke-width="3"
                    />
                    <rect x="${x}" y="${y}" width="${size}" height="24" rx="14" fill="rgba(0,0,0,0.35)" />
                    <text x="${cx}" y="${y + 16}" font-size="10" font-weight="900" fill="#e9d5ff" text-anchor="middle">GUIDE TOWER</text>
                    <text class="tile-icon" x="${cx}" y="${cy + 10}" font-size="30" text-anchor="middle">🔄</text>
                    <text class="tile-text" x="${cx}" y="${y + size - 12}" font-size="9" font-weight="800" fill="#d8b4fe" text-anchor="middle">FLIP RULE</text>
                  </g>
                `;
              }
            } else if (!isValid) {
              if (tile.type === 'safehouse') { strokeColor = '#38bdf8'; strokeWidth = 2.2; }
              else if (tile.type === 'market') { strokeColor = '#f59e0b'; strokeWidth = 2.2; }
              else if (tile.type === 'goldmine') { strokeColor = '#eab308'; strokeWidth = 2.2; }
              else if (tile.type === 'pandora') { strokeColor = '#c084fc'; strokeWidth = 2.4; }
              else if (tile.type === 'healing') { strokeColor = '#f43f5e'; strokeWidth = 2.2; }
            }

            return svg`
              <g class="tile-group" style="${this.isSafari ? 'cursor:pointer;' : ''}" @click="${() => this.handleTileClick(tile)}">
                <rect
                  class="tile-polygon ${isValid ? 'valid-move' : ''}"
                  x="${x}" y="${y}" width="${size}" height="${size}" rx="10"
                  fill="${tileFill}"
                  stroke="${strokeColor}"
                  stroke-width="${strokeWidth}"
                />
                ${tileIcon ? svg`<text class="tile-icon" x="${cx}" y="${cy + 4}" text-anchor="middle">${tileIcon}</text>` : ""}
                ${tileLabel ? svg`<text class="tile-text" x="${cx}" y="${cy + 22}" text-anchor="middle">${tileLabel}</text>` : ""}
                ${tile.tokens?.map((tok, i) => {
                  const tokMeta = this.gameConfig.components?.tokens?.[tok];
                  return svg`<text class="token-badge" x="${x + size - 18 - (i * 12)}" y="${y + 16}" font-size="14">${tokMeta?.icon || "✨"}</text>`;
                })}
              </g>
            `;
          }
        })}

        <!-- Render Player Meeples with Mini Hearts & Statuses -->
        ${this.gameConfig.players.map((p, idx) => {
          if ((p.hp ?? 3) <= 0) return null; // Eliminated
          let px = 0, py = 0;
          if (isHex) {
            const rad = this.gameConfig.meta.hexRadius || 38;
            const pos = this.hexToPixel(p.position.q, p.position.r, rad);
            px = pos.x;
            py = pos.y;
          } else {
            const size = this.isSafari ? 94 : (this.gameConfig.meta.squareSize || 64);
            const step = this.isSafari ? 104 : (size + 6);
            px = (p.position.x - 2) * step + size / 2;
            py = (p.position.y - 2) * step + size / 2;
          }

          const offset = idx * 6;
          const isCurrent = idx === this.activePlayerIndex;
          const pRad = this.isSafari ? 17 : 14;
          return svg`
            <g class="pawn-group" transform="translate(${px - 3 + offset}, ${py - 3 + offset})">
              <circle r="${pRad + 1}" fill="#000" opacity="0.4" cx="0" cy="4" />
              <circle r="${pRad}" fill="${p.color}" stroke="${isCurrent ? '#fff' : '#000'}" stroke-width="${isCurrent ? 3 : 1.5}" />
              ${this.isSafari ? svg`
                <text x="0" y="5" font-size="16" text-anchor="middle">${p.icon || '🦁'}</text>
              ` : svg`
                <text x="0" y="4" font-size="11" font-weight="900" fill="#fff" text-anchor="middle">P${idx + 1}</text>
              `}
              ${isCurrent ? svg`<polygon points="-6,-${pRad + 7} 6,-${pRad + 7} 0,-${pRad + 1}" fill="#00c9a7" stroke="#fff" stroke-width="1.2" />` : ""}
              ${p.frozen ? svg`<text x="0" y="-18" font-size="13" text-anchor="middle">❄️</text>` : ""}
            </g>
          `;
        })}
      </g>
    `;
  }

  renderSolitaireCard(card) {
    if (!card) return null;
    const isDialCard = !!card.dialTurn;
    const isHoppers = this.isHoppers;
    const rank = isDialCard ? "K" : (card.movementSteps || 1);
    const suit = isDialCard ? (isHoppers ? "🌻" : "🌊") : (isHoppers ? "🦗" : "🐸");
    const steps = card.movementSteps || 1;

    return html`
      <div class="solitaire-card ${isDialCard ? 'dial-card' : ''}" @click="${(e) => { e.stopPropagation(); this.handleCardModalClick(); }}">
        <div class="solitaire-inner-border"></div>

        <!-- Top-Left Corner Index -->
        <div class="solitaire-corner top-left">
          <span class="solitaire-rank">${rank}</span>
          <span class="solitaire-suit">${suit}</span>
        </div>

        <!-- Center Card Body -->
        <div class="solitaire-body">
          <div class="${isDialCard ? 'solitaire-court-badge' : 'solitaire-header-badge'}">
            ${isDialCard ? '👑 ROYAL DIAL' : 'ACTION CARD'}
          </div>

          ${isDialCard ? html`
            <div class="solitaire-court-frame">
              <span class="court-crown">👑</span>
              <span class="court-icon">${card.icon || (isHoppers ? '🌻' : '🌊')}</span>
              <span class="court-gears">⚙️</span>
            </div>
          ` : html`
            <div class="solitaire-pips-container pips-${steps}">
              ${steps === 1 ? html`<span class="solitaire-pip">${suit}</span>` : null}
              ${steps === 2 ? html`
                <span class="solitaire-pip">${suit}</span>
                <span class="solitaire-pip inverted">${suit}</span>
              ` : null}
              ${steps >= 3 ? html`
                <span class="solitaire-pip">${suit}</span>
                <span class="solitaire-pip">${suit}</span>
                <span class="solitaire-pip inverted">${suit}</span>
              ` : null}
            </div>
          `}

          <div>
            <div class="solitaire-card-title ${isDialCard ? 'dial' : ''}">${card.name}</div>
            <div class="solitaire-card-desc">${card.description}</div>
          </div>

          <button
            class="solitaire-card-btn ${isDialCard ? 'dial' : 'hop'}"
            @click="${(e) => { e.stopPropagation(); this.handleCardModalClick(); }}"
          >
            ${isDialCard ? (isHoppers ? '🔄 SPIN SUNFLOWER NOW 🌻' : '🔄 TURN WHEEL NOW 🌊') : `${suit} HOP ${steps} ${steps === 1 ? 'STEP' : 'STEPS'} NOW ➔`}
          </button>
        </div>

        <!-- Bottom-Right Inverted Corner Index -->
        <div class="solitaire-corner bottom-right">
          <span class="solitaire-rank">${rank}</span>
          <span class="solitaire-suit">${suit}</span>
        </div>
      </div>
    `;
  }

  // ==========================================
  // RENDER MAIN
  // ==========================================

  render() {
    const p = this.activePlayer;
    const tokensMeta = this.gameConfig.components?.tokens || {};
    const b = this.currentBattle;

    return html`
      <!-- HEADER -->
      <header>
        <div class="title-group">
          <span class="logo-badge">⚔️</span>
          <span class="game-title">${this.gameConfig.meta.title}</span>
          <span class="mode-pill">
            ${this.plugin ? (this.pluginLobby.pill || "🎴 Declarative") : this.movementMode === "dice" ? "🎲 6-Side Dice" : "🃏 Card Moves"}
          </span>
        </div>

        <div class="header-actions">
          ${this.gameStarted ? html`
            <button class="btn" @click="${() => this.returnToLobby()}">
              ⚙️ Lobby
            </button>
          ` : null}
          <button class="btn ${this.activeTab === 'json' ? 'active' : ''}" @click="${() => this.activeTab = this.activeTab === 'json' ? 'game' : 'json'}">
            📜 Config
          </button>
        </div>
      </header>

      <!-- SETUP SCREEN (IF GAME NOT STARTED) -->
      ${!this.gameStarted ? html`
        <div class="lobby-container">
          <div class="lobby-card">
            <div class="lobby-header">
              <h1>${this.plugin ? `${this.pluginLobby.icon || '🎴'} ${this.gameConfig.meta.title}` : this.selectedPresetId === 'nebula' ? '🛸 Nebula Neighbors: Space Card Drafting' : this.selectedPresetId === 'hoppers' ? '🦗 Grasshopper Hill: Meadow Race' : this.selectedPresetId === 'bridges' ? '🐸 Water Leaves & Shifting Bridges' : this.selectedPresetId === 'safari' ? '🦁 The Rule-Shifter Safari' : '⚔️ Champions Hex Arena'}</h1>
              <p>${this.plugin ? (this.pluginLobby.tagline || this.gameConfig.meta.description) : this.selectedPresetId === 'nebula' ? 'Double-Sided Alien Drafting • 4 Galactic Dominion Trophies • Space Junk Attacks • Ages 4+' : this.selectedPresetId === 'hoppers' ? 'Start Outside • Leapfrog Occupied Circles • Spinning Sunflower Dial • Trapdoors' : this.selectedPresetId === 'bridges' ? 'Step Game • Retractable Bridges • Water Wheel Dial Sequence' : this.selectedPresetId === 'safari' ? 'DCCS Executive Function • Sorting Chests • Ages 5+' : 'Martial Combat • Safe Havens • Gold & Markets • Pandora\'s Box'}</p>
            </div>

            <!-- 1. Select Game Preset -->
            <div>
              <div class="section-title">1. Select Game Mode</div>
              <div class="preset-grid">
                <div class="preset-card ${this.selectedPresetId === 'nebula' ? 'selected' : ''}" @click="${() => this.selectPreset('nebula')}">
                  <div class="preset-card-title">🛸 Nebula Neighbors</div>
                  <span class="preset-card-badge">Double-Sided Drafting • Stack Memory • Ages 4+</span>
                </div>

                <div class="preset-card ${this.selectedPresetId === 'hoppers' ? 'selected' : ''}" @click="${() => this.selectPreset('hoppers')}">
                  <div class="preset-card-title">🦗 Grasshopper Hill: Meadow Race</div>
                  <span class="preset-card-badge">Start Outside • Leapfrog Rule • Sunflower Dial • Trapdoors</span>
                </div>

                <div class="preset-card ${this.selectedPresetId === 'bridges' ? 'selected' : ''}" @click="${() => this.selectPreset('bridges')}">
                  <div class="preset-card-title">🐸 Water Leaves & Shifting Bridges</div>
                  <span class="preset-card-badge">Step Game • Dynamic Bridges • Water Wheel Dial</span>
                </div>

                <div class="preset-card ${this.selectedPresetId === 'safari' ? 'selected' : ''}" @click="${() => this.selectPreset('safari')}">
                  <div class="preset-card-title">🦁 The Rule-Shifter Safari</div>
                  <span class="preset-card-badge">DCCS Cognitive Flexibility • Sorting Chests • Ages 5+</span>
                </div>

                <div class="preset-card ${this.selectedPresetId === 'battle' ? 'selected' : ''}" @click="${() => this.selectPreset('battle')}">
                  <div class="preset-card-title">⚔️ Champions Arena</div>
                  <span class="preset-card-badge">61 Hexes • Sword / Shield / Spell</span>
                </div>

                <div class="preset-card ${this.selectedPresetId === 'cards' ? 'selected' : ''}" @click="${() => this.selectPreset('cards')}">
                  <div class="preset-card-title">🏰 Dungeon Run</div>
                  <span class="preset-card-badge">Card Moves (No Dice)</span>
                </div>

                ${Object.entries(this.pluginPresets).map(([id, cfg]) => html`
                  <div class="preset-card ${this.selectedPresetId === id ? 'selected' : ''}" @click="${() => this.selectPreset(id)}">
                    <div class="preset-card-title">${cfg.meta.lobby?.icon || '🎴'} ${cfg.meta.title}</div>
                    <span class="preset-card-badge">${cfg.meta.lobby?.badge || cfg.meta.description}</span>
                  </div>
                `)}
              </div>
            </div>

            ${this.plugin ? this.renderPluginLobbyBody() : html`
            ${this.selectedPresetId === 'safari' ? html`
              <!-- Target Playtime (Attention Span Alignment) -->
              <div style="margin-top: 10px;">
                <div class="section-title">⏱️ Target Playtime (5-Year-Old Attention Span)</div>
                <div style="display: flex; gap: 8px;">
                  ${[5, 10, 15].map(mins => html`
                    <button
                      class="btn ${this.safariTargetMinutes === mins ? 'btn-primary' : ''}"
                      style="flex: 1; padding: 7px; font-weight: 700; font-size: 13px; justify-content: center;"
                      @click="${() => this.safariTargetMinutes = mins}"
                    >
                      ${mins} Min Timer
                    </button>
                  `)}
                </div>
              </div>
            ` : null}

            <!-- 2. Player Count -->
            <div class="player-count-row">
              <span class="section-title" style="margin-bottom:0;">2. Number of Players:</span>
              <div class="player-count-selector">
                ${(this.selectedPresetId === 'nebula' ? [2] : (this.selectedPresetId === 'safari' ? [1, 2, 3, 4] : [2, 3, 4])).map(count => html`
                  <button
                    class="count-btn ${this.playerCount === count ? 'selected' : ''}"
                    @click="${() => this.setPlayerCount(count)}"
                  >
                    ${count}P
                  </button>
                `)}
              </div>
            </div>

            <!-- 3. Players Customization -->
            <div>
              <div class="section-title">3. ${this.selectedPresetId === 'nebula' ? 'Star Commanders' : this.selectedPresetId === 'hoppers' ? 'Grasshopper Racers' : this.selectedPresetId === 'bridges' ? 'Frog Explorers' : this.selectedPresetId === 'safari' ? 'Safari Guides & Rangers' : 'Warriors & Names'}</div>
              <div class="players-list">
                ${this.setupPlayers.slice(0, this.playerCount).map((player, idx) => html`
                  <div class="player-row">
                    <div class="player-color-picker" style="background-color: ${player.color};"></div>
                    <input
                      type="text"
                      class="player-name-input"
                      .value="${player.name}"
                      @input="${(e) => this.updatePlayerName(idx, e.target.value)}"
                    />
                  </div>
                `)}
              </div>
            </div>

            <!-- 4. Rule Summary Strip -->
            <div class="rules-summary-box">
              ${this.selectedPresetId === 'nebula' ? html`
                <div><strong>🛸 Galactic Dominion Goal:</strong> Draft strange alien species from shifting double-sided space decks! Dominate the most alien families (👽 Green Martian, 👾 Pixel Invader, 🤖 Scrap Bot, 🛸 Saucer Scout) to claim Dominion Trophies!</div>
                <div><strong>🌌 Sector Alpha & Beta:</strong> On your turn, pick up the top card from either Sector Alpha (🌌) or Sector Beta (🌀).</div>
                <div><strong>🔍 Inspect & Deploy:</strong> Inspect both sides! If it is an Alien, place it face-up onto your personal scoring stack (burying previous cards).</div>
                <div><strong>☄️ Space Junk Attacks:</strong> Space Junk cannot stay in your friendly stack! Slap it face-up onto your opponent's scoring stack. Whoever collects the most Space Junk loses 1 earned Trophy!</div>
                <div><strong>⏱️ Sudden-Death Finish:</strong> The exact moment either central draw deck runs out, the game ends immediately! Unpack stacks and calculate final trophies!</div>
              ` : this.selectedPresetId === 'hoppers' ? html`
                <div><strong>🌻 Summit Goal:</strong> Race your grasshoppers up the spiral meadow hill to reach the Giant Golden Sunflower first!</div>
                <div><strong>🌱 Start Outside &amp; Leapfrog Rule:</strong> All 3 grasshoppers start outside the board. No two grasshoppers can share the same circle — if your landing circle is occupied, you hop right over to the next free circle!</div>
                <div><strong>🍄 Jump &amp; 🍌 Mud Slide:</strong> Bounce forward +2 circles on Super Mushrooms! Avoid slippery mud slides (-2 circles).</div>
                <div><strong>🕳️ Sunflower Dial &amp; Trapdoors:</strong> When the Sunflower spins (via 🌻 card or gear), burrows shift! Any grasshopper standing on an open hole falls through (PLOPP!) and is lost!</div>
                <div><strong>🦗 Reserve &amp; Respawn:</strong> Each player has 3 grasshoppers. If one falls into a burrow, bring in another from outside or respawn to stay in the race!</div>
              ` : this.selectedPresetId === 'bridges' ? html`
                <div><strong>🪷 Lotus Sanctuary Goal:</strong> Cross the pond along floating water leaves to reach the Lotus Shrine!</div>
                <div><strong>🪵 Shifting Bridges:</strong> Wooden bridges cross deep river channels. Cross safely when bridges are EXTENDED!</div>
                <div><strong>🌊 Water Wheel Dial:</strong> Dial sequences raise and lower bridges. If a bridge retracts or you land in water, SPLASH – into the pond you go!</div>
                <div><strong>🦘 Frog Leap & 🌀 Whirlpools:</strong> Leap ahead +3 steps on Frog pads; avoid swirling whirlpools (-2 steps).</div>
              ` : this.selectedPresetId === 'safari' ? html`
                <div><strong>🦁 Safari Objective:</strong> Cooperate to sort all 16 items into destination chests before timer runs out!</div>
                <div><strong>🎨 Phase 1 (Color):</strong> Sort strictly by single-tone color (Red 🔴, Blue 🔵, Yellow 🟡, Green 🟢).</div>
                <div><strong>🔄 Phase 2 (Rule Shift):</strong> Guide tower triggers mid-session shift! Now sort by Category (Living 🦁, Vehicle 🚗, Clothing 👕, Food 🍎). Suppress the old rule!</div>
                <div><strong>🇩🇪 Language & Articles:</strong> Practice vocabulary with proper German articles (<em>der, die, das</em>) and English translations.</div>
                <div><strong>⏱️ Attention Span Timer:</strong> Configurable 5–15 minute visual timer tailored for ages 5+.</div>
              ` : html`
                <div><strong>⚔️ Combat & 🏰 Safe Haven:</strong> Ambush rivals on tiles! (🛡️ Shield blocks ⚔️ Sword • 🔮 Spell pierces 🛡️ Shield • ⚔️ Sword strikes 🔮 Spell). Safe Havens forbid combat.</div>
                <div><strong>⛏️ Mines & 🏪 Markets:</strong> Gather 🪙 Gold Nuggets to purchase ⚔️ Sword, 🛡️ Shield, 🔮 Spell tokens, or 💖 healing elixirs.</div>
                <div><strong>📦 Pandora's Box:</strong> Mystery chaos spells: Double Arsenal, Transmute/Flip, Freeze Turn, +10 Gold, or Warp Positions!</div>
                <div><strong>❤️ Health & Victory:</strong> 3 HP each • Lose 1 HP when unable to defend • Replenish at 💖 Springs • Last survivor wins!</div>
              `}
            </div>

            <button class="start-game-btn" @click="${() => this.startGame()}">
              ${this.selectedPresetId === 'nebula' ? '🛸 LAUNCH SPACE DRAFT' : this.selectedPresetId === 'hoppers' ? '🦗 START GRASSHOPPER RACE' : this.selectedPresetId === 'bridges' ? '🐸 START POND EXPEDITION' : this.selectedPresetId === 'safari' ? '🦁 START SAFARI EXPEDITION' : '🚀 START BATTLE'}
            </button>
            `}
          </div>
        </div>
      ` : this.plugin ? this.renderPluginGame() : html`
        <!-- ACTIVE GAMEPLAY VIEW -->

        <!-- TOP TURN STATUS BANNER -->
        <div class="turn-banner" style="--player-color: ${p.color}; height: 46px; padding: 4px 10px; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between;">
          <div class="turn-player-info" style="display: flex; align-items: center; gap: 8px;">
            <div class="turn-meeple-badge" style="width: 30px; height: 30px; font-size: ${this.isSafari ? '17px' : '13px'};">${this.isSafari ? (p.icon || '🦁') : `P${this.activePlayerIndex + 1}`}</div>
            <div class="turn-titles">
              <div class="turn-player-name" style="font-size: 13px;">
                <span>${p.name}</span>
                ${this.isNebula ? html`
                  <span style="font-size: 11px; margin-left: 4px; color: #38bdf8; font-weight: 800;">
                    (${p.icon || '🛸'} Commander)
                  </span>
                ` : this.isSafari ? html`
                  <span style="font-size: 11px; margin-left: 4px; color: #38bdf8; font-weight: 700;">(Guide)</span>
                ` : this.isTrackGame ? html`
                  <span style="font-size: 11px; margin-left: 4px; color: #facc15; font-weight: 800;">
                    (${this.isHoppers ? '🦗 Grasshoppers' : '🐸 Frog Explorers'})
                  </span>
                ` : html`
                  <span style="font-size: 12px; margin-left: 4px;">${'❤️'.repeat(Math.max(0, p.hp || 0))}${'🖤'.repeat(Math.max(0, 3 - (p.hp || 0)))}</span>
                `}
              </div>
              <div class="turn-step-guide" style="font-size: 10px;">
                ${this.isNebula
                  ? (this.turnPhase === 'choose_pile'
                      ? '👉 CHOOSE SECTOR ALPHA (🌌) OR BETA (🌀) TO DRAW'
                      : '👉 INSPECT CARD! FLIP OR DEPLOY TO STACK')
                  : this.isSafari
                  ? (this.turnPhase === 'move' ? `Rolled ${this.diceValue}! Tap glowing savanna path to walk` : `Deliver "${this.safariActiveCard?.de || ''}" to matching chest`)
                  : this.isTrackGame
                    ? (this.turnPhase === 'roll' ? `👉 TAP "🎲 THROW DICE" BELOW (1-4 or ${this.isHoppers ? '🌻' : '🌊'})`
                      : this.turnPhase === 'draw' ? '👉 TAP "🃏 DRAW CARD" BELOW'
                      : this.turnPhase === 'move' ? (() => {
                          const selP = (this.selectedPawnIndex !== null && p.pawns?.[this.selectedPawnIndex]) || (p.pawns || []).find(pw => pw.status === 'active') || (p.pawns || []).find(pw => pw.status === 'reserve');
                          const fromText = selP ? (selP.status === 'reserve' ? (this.startsOffBoard ? 'OUTSIDE' : 'START') : this.getStepLabel(selP.step)) : 'START';
                          const toStep = this.validMoves?.[0]?.stepIndex;
                          const toText = toStep !== undefined ? this.getStepLabel(toStep) : '';
                          return `👉 Moving ${selP?.name || 'Pawn'} (${fromText} ➔ ${toText || `+${this.diceValue}`})! Tap circle or card`;
                        })()
                      : '👉 Move finished! Tap End Turn ➔')
                    : (this.turnPhase === 'roll' ? '👉 TAP THE "🎲 THROW DICE" BUTTON BELOW'
                      : this.turnPhase === 'draw' ? '👉 TAP THE "🃏 DRAW CARD" BUTTON BELOW'
                      : this.turnPhase === 'move' ? `👉 Rolled ${this.diceValue}! Tap a glowing tile to move`
                      : '👉 Move finished! Prepare for next turn or End Turn')}
              </div>
            </div>
          </div>

          <!-- Dynamic Turn Steps Indicator / Safari Status Controls -->
          ${this.isNebula ? html`
            <div class="turn-steps-chips">
              <span class="step-chip ${this.turnPhase === 'choose_pile' ? 'active' : ''}">1. 🌌 Choose Pile</span>
              <span class="step-chip ${this.turnPhase === 'inspect_both_sides' ? 'active' : ''}">2. 🔍 Inspect</span>
              <span class="step-chip">3. 🚀 Deploy</span>
            </div>
          ` : this.isSafari ? html`
            <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
              <!-- Eye-catching Active Rule Flag -->
              <div style="display: flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 18px; font-size: 11px; font-weight: 900; background: ${this.safariActiveRule === 'color' ? 'linear-gradient(135deg, #991b1b, #ef4444)' : 'linear-gradient(135deg, #065f46, #10b981)'}; border: 1.5px solid #fff; color: #fff; box-shadow: 0 0 10px ${this.safariActiveRule === 'color' ? 'rgba(239,68,68,0.5)' : 'rgba(16,185,129,0.5)'};">
                <span style="font-size: 14px;">${this.safariActiveRule === 'color' ? '🎨' : '🏷️'}</span>
                <span>SORT BY: <strong>${this.safariActiveRule === 'color' ? 'COLOR (FARBE)' : 'CATEGORY (KATEGORIE)'}</strong></span>
                <button class="btn-rule-shift" style="padding: 2px 7px; font-size: 10px; margin-left: 2px;" @click="${() => this.triggerRuleShift()}" title="Flip active rule dimension">🔄 Flip Rule</button>
              </div>
              <!-- Timer Pill -->
              <div
                class="safari-timer-pill ${this.safariTimeRemaining < 120 ? 'danger' : this.safariTimeRemaining < 300 ? 'warning' : ''}"
                style="padding: 3px 8px; font-size: 12px; font-weight: 800; cursor: pointer;"
                @click="${() => this.toggleSafariTimer()}"
                title="${this.safariTimerRunning ? 'Pause countdown' : 'Resume countdown'}"
              >
                <span>${this.safariTimerRunning ? '⏳' : '⏸️'}</span>
                <span>${this.formatTime(this.safariTimeRemaining)}</span>
              </div>
              <!-- Progress Chip -->
              <div class="inv-chip" style="background: #1e293b; border-color: #38bdf8; padding: 2px 7px; font-size: 11px;" title="Cards delivered out of 16">
                <span>📦 <strong>${this.safariSortedCards.length}/16</strong></span>
                ${this.safariStreak > 1 ? html`<span style="color: #f59e0b; margin-left: 2px;">🔥${this.safariStreak}</span>` : null}
              </div>
            </div>
          ` : html`
            <div class="turn-steps-chips">
              ${this.isTrackGame ? html`
                <span class="step-chip ${this.turnPhase === 'roll' || this.turnPhase === 'draw' ? 'active' : ''}">1. ${this.movementMode === 'dice' ? '🎲 Roll' : '🃏 Draw'}</span>
                <span class="step-chip ${this.turnPhase === 'move' ? 'active' : ''}">2. ${this.isHoppers ? '🦗 Hop' : '🐸 Leap'}</span>
                <span class="step-chip ${this.turnPhase === 'action' ? 'active' : ''}">3. ${this.isHoppers ? '🌻 Dial' : '🌊 Wheel'}</span>
              ` : html`
                ${this.movementMode === 'dice' ? html`
                  <span class="step-chip ${this.turnPhase === 'roll' ? 'active' : ''}">1. 🎲 Roll</span>
                ` : html`
                  <span class="step-chip ${this.turnPhase === 'draw' ? 'active' : ''}">1. 🃏 Draw</span>
                `}
                <span class="step-chip ${this.turnPhase === 'move' ? 'active' : ''}">2. ♟️ Move</span>
                <span class="step-chip ${this.turnPhase === 'action' ? 'active' : ''}">3. ⚔️ Action</span>
              `}
            </div>
          `}
        </div>

        ${this.isNebula ? this.renderNebulaGame() : html`
        <!-- SVG VIEWPORT -->
        <div
          class="viewport-container ${this._isDragging ? 'panning' : ''}"
          @pointerdown="${this.handlePointerDown}"
          @pointermove="${this.handlePointerMove}"
          @pointerup="${this.handlePointerUp}"
          @pointercancel="${this.handlePointerUp}"
          @wheel="${this.handleWheel}"
        >
          <!-- Floating Action Prompt on the Board -->
          ${this.isSafari && this.turnPhase === 'move' ? html`
            <div class="board-action-prompt" style="background: rgba(15, 23, 42, 0.92); color: #00c9a7; border-color: #00c9a7; animation: none; cursor: default; font-size: 12px;">
              <span>♟️ Rolled ${this.diceValue}! Tap glowing savanna path to walk</span>
            </div>
          ` : null}
          ${!this.isSafari && this.movementMode === 'dice' && this.turnPhase === 'roll' ? html`
            <button class="board-action-prompt" @click="${() => this.rollDice()}">
              <span>${this.isTrackGame ? `🎲 TAP TO THROW DICE (1-4 or ${this.isHoppers ? '🌻' : '🌊'})` : '🎲 TAP TO THROW DICE'}</span>
            </button>
          ` : null}
          ${!this.isSafari && this.movementMode === 'cards' && this.turnPhase === 'draw' ? html`
            <button class="board-action-prompt" style="background: linear-gradient(135deg, rgba(56, 189, 248, 0.95), rgba(99, 102, 241, 0.95));" @click="${() => this.drawMovementCard()}">
              <span>🃏 TAP TO DRAW CARD</span>
            </button>
          ` : null}
          ${!this.isSafari && this.turnPhase === 'move' ? html`
            <div class="board-action-prompt" style="background: rgba(15, 23, 42, 0.95); color: #facc15; border-color: #facc15; animation: none; cursor: default;">
              <span>${this.isTrackGame ? (() => {
                const selP = (this.selectedPawnIndex !== null && p.pawns?.[this.selectedPawnIndex]) || (p.pawns || []).find(pw => pw.status === 'active') || (p.pawns || []).find(pw => pw.status === 'reserve');
                const toStep = this.validMoves?.[0]?.stepIndex;
                const toText = toStep !== undefined ? this.getStepLabel(toStep) : '';
                return `${this.isHoppers ? '🦗' : '🐸'} ${selP?.name || 'Pawn'} ➔ ${toText || `+${this.diceValue}`} (Tap glowing circle or card)`;
              })() : `♟️ Tap glowing tile to move (${this.diceValue} steps)`}</span>
            </div>
          ` : null}

          <!-- Floating Zoom Controls -->
          <div class="view-controls" role="group" aria-label="Board zoom controls">
            <button class="icon-btn" title="Zoom In" aria-label="Zoom In" @click="${() => this.zoomBy(1.22)}">＋</button>
            <button class="zoom-readout" title="Tap to reset zoom & center" @click="${() => this.resetView()}">${Math.round(this.zoom * 100)}%</button>
            <button class="icon-btn" title="Zoom Out" aria-label="Zoom Out" @click="${() => this.zoomBy(0.82)}">−</button>
            <button class="icon-btn" title="Fit Entire Board" aria-label="Fit Entire Board" @click="${() => this.resetView()}">⛶</button>
            ${this.isTrackGame ? html`
              <button class="icon-btn" title="Focus Active Pawn" aria-label="Focus Active Pawn" @click="${() => this.focusActivePawn()}">🎯</button>
            ` : null}
          </div>

          <!-- DRAWN MOVEMENT CARD OVERLAY (Grasshopper Hill & Track Games) -->
          ${this.drawnMovementCard ? html`
            <div class="card-draw-modal">
              ${this.renderSolitaireCard(this.drawnMovementCard)}
            </div>
          ` : null}

          <!-- SVG Board -->
          <svg class="board-svg" viewBox="0 0 800 600">
            ${this.renderBoardSvg()}
          </svg>

          <!-- Toast Message -->
          <div class="toast-log">
            ${this.logMessages[this.logMessages.length - 1] || "Battle arena active..."}
          </div>
        </div>

        <!-- BOTTOM HUD & ACTIONS BAR -->
        ${this.isSafari ? html`
          <div class="safari-bottom-hud">
            <!-- Left: Active Card Pill with Explicit Active Dimension Spotlight -->
            ${this.safariActiveCard ? html`
              <div class="safari-card-pill" style="--card-color: ${this.safariActiveCard.bg}; border-width: 2.5px;">
                <span style="font-size: 26px; line-height: 1; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.4));">${this.safariActiveCard.icon}</span>
                <div style="display: flex; flex-direction: column; min-width: 0;">
                  <div style="font-size: 13px; font-weight: 800; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                    <span style="color: #facc15; font-weight: 900;">${this.safariActiveCard.article}</span> ${this.safariActiveCard.de.substring(this.safariActiveCard.article.length + 1)}
                  </div>
                  <div style="font-size: 10px; color: #94a3b8; font-style: italic; white-space: nowrap;">${this.safariActiveCard.en}</div>
                </div>

                <!-- Explicit Dimensions: Spotlight Relevant Feature vs Dim Irrelevant Feature -->
                <div style="display: flex; gap: 5px; margin-left: 6px; align-items: center;">
                  <!-- COLOR DIMENSION -->
                  <div style="${this.safariActiveRule === 'color' ? `background: ${this.safariActiveCard.bg}; color: #fff; font-weight: 900; border: 1.5px solid #fff; box-shadow: 0 0 10px ${this.safariActiveCard.bg}; transform: scale(1.05);` : 'background: rgba(15,23,42,0.6); color: #64748b; opacity: 0.35; text-decoration: line-through;'} padding: 2px 8px; border-radius: 6px; font-size: 10px; display: flex; align-items: center; gap: 3px; white-space: nowrap; transition: all 0.2s;">
                    <span>🎨</span>
                    <span>${this.safariActiveCard.colorDe}</span>
                    ${this.safariActiveRule === 'color' ? html`<span style="background: rgba(0,0,0,0.35); padding: 1px 4px; border-radius: 3px; font-size: 8px; margin-left: 2px; font-weight: 900;">MATCH THIS</span>` : null}
                  </div>

                  <!-- CATEGORY DIMENSION -->
                  <div style="${this.safariActiveRule === 'category' ? `background: #0284c7; color: #fff; font-weight: 900; border: 1.5px solid #fff; box-shadow: 0 0 10px #38bdf8; transform: scale(1.05);` : 'background: rgba(15,23,42,0.6); color: #64748b; opacity: 0.35; text-decoration: line-through;'} padding: 2px 8px; border-radius: 6px; font-size: 10px; display: flex; align-items: center; gap: 3px; white-space: nowrap; transition: all 0.2s;">
                    <span>🏷️</span>
                    <span>${this.safariActiveCard.categoryDe}</span>
                    ${this.safariActiveRule === 'category' ? html`<span style="background: rgba(0,0,0,0.35); padding: 1px 4px; border-radius: 3px; font-size: 8px; margin-left: 2px; font-weight: 900;">MATCH THIS</span>` : null}
                  </div>
                </div>
              </div>
            ` : html`
              <div style="font-size: 13px; font-weight: 800; color: #10b981;">🎉 All 16 items delivered!</div>
            `}

            <!-- Center: Target Destination Hint with Color / Category match explanation -->
            ${this.safariActiveCard ? html`
              <div class="safari-target-hint" style="background: rgba(15,23,42,0.85); border: 1.5px solid ${this.safariActiveRule === 'color' ? '#ef4444' : '#10b981'}; border-radius: 8px; padding: 4px 10px;">
                ${this.safariActiveRule === 'color' ? html`
                  <span>🎨 Match <strong>COLOR (${this.safariActiveCard.colorDe})</strong> ➔ Tap <strong>${this.getChestCurrentTitle(this.getChestMeta(this.getExpectedChest(this.safariActiveCard, 'color'))).split(' ')[0]} Chest</strong>!</span>
                ` : html`
                  <span>🏷️ Match <strong>CATEGORY (${this.safariActiveCard.categoryDe})</strong> ➔ Tap <strong>${this.getChestCurrentTitle(this.getChestMeta(this.getExpectedChest(this.safariActiveCard, 'category'))).split(' ')[0]} Chest</strong>!</span>
                `}
              </div>
            ` : null}

            <!-- Right: Quick Action Buttons -->
            <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
              ${this.safariActiveCard ? html`
                <button
                  class="btn btn-primary"
                  style="padding: 6px 12px; font-size: 12px; font-weight: 800; height: 38px; display: flex; align-items: center; gap: 4px;"
                  @click="${() => this.sortCurrentCard(this.getExpectedChest(this.safariActiveCard, this.safariActiveRule))}"
                  title="Deliver active card to target chest"
                >
                  <span>🚚</span> Deliver
                </button>
              ` : null}
              <button
                class="roll-dice-btn ${this.diceRolling ? 'rolling' : ''}"
                style="padding: 4px 8px; height: 38px;"
                @click="${() => this.rollSafariDice()}"
                title="Roll 1-3 steps to walk along savanna paths"
              >
                <div class="dice-box ${this.diceRolling ? 'rolling' : ''}" style="width: 24px; height: 24px; font-size: 14px;">
                  ${this.renderDiceFace(this.diceValue, 22)}
                </div>
                <span style="font-size: 11px; font-weight: 800;">🎲 Walk</span>
              </button>
            </div>
          </div>
        ` : this.isTrackGame ? html`
          <div class="bottom-bar track-bottom-bar" style="background: #111827; border-top: 1px solid #1f2937;">
            <!-- Left: Pawns Status Chips and Pawns Selection -->
            <div class="inventory-group track-pawns-row">
              ${(p.pawns || []).map((pw, idx) => {
                const isSelected = (this.selectedPawnIndex === null ? idx === 0 : this.selectedPawnIndex === idx);
                const statusIcon = pw.status === 'reserve' ? '🏡' : pw.status === 'active' ? '🏃' : pw.status === 'lost' ? '🕳️' : '👑';
                const statusColor = pw.status === 'reserve' ? '#94a3b8' : pw.status === 'active' ? '#10b981' : pw.status === 'lost' ? '#ef4444' : '#f59e0b';
                const curLabel = pw.status === 'reserve' ? (this.startsOffBoard ? 'OUTSIDE' : 'START') : pw.status === 'active' ? this.getStepLabel(pw.step) : pw.status;
                const steps = typeof this.diceValue === 'number' ? this.diceValue : (parseInt(this.diceValue) || 1);
                const canMove = this.turnPhase === 'move' && (pw.status === 'active' || pw.status === 'reserve');
                const movePreview = canMove ? this.computeTrackMove(pw, steps) : null;
                const targetLabel = movePreview ? this.getStepLabel(movePreview.targetStep) : null;

                return html`
                  <button
                    class="inv-chip pawn-chip-btn ${isSelected ? 'active' : ''}"
                    style="cursor: pointer; background: ${isSelected ? 'rgba(250, 204, 21, 0.2)' : '#1e293b'}; border: 2px solid ${isSelected ? '#facc15' : statusColor}; font-weight: 800; transition: all 0.2s;"
                    @click="${() => this.selectPawn(idx)}"
                    title="Click to select ${pw.name}"
                  >
                    <span>${this.isHoppers ? '🦗' : '🐸'}</span>
                    <span style="color: ${isSelected ? '#facc15' : '#ffffff'};">${pw.name}</span>
                    <span style="font-size: 11px; color: ${statusColor}; margin-left: 2px;">
                      ${statusIcon} ${curLabel}
                    </span>
                    ${canMove ? html`
                      <span style="font-size: 10.5px; font-weight: 900; color: #00c9a7; background: rgba(0,201,167,0.15); padding: 1px 5px; border-radius: 4px; margin-left: 3px;">
                        ➔ ${targetLabel}${movePreview?.hoppedOver?.length ? ' 🦘' : ''}
                      </span>
                    ` : null}
                    ${isSelected && canMove ? html`
                      <span style="font-size: 9px; font-weight: 900; color: #0f172a; background: #facc15; padding: 1px 5px; border-radius: 3px; margin-left: 2px;">
                        READY
                      </span>
                    ` : null}
                  </button>
                `;
              })}

              <!-- Respawn button if any pawn is lost -->
              ${(p.pawns || []).some(pw => pw.status === 'lost') ? html`
                <button
                  class="btn respawn-btn"
                  style="background: #065f46; border-color: #10b981; color: #fff; font-weight: 800;"
                  @click="${() => this.respawnPawn(p)}"
                  title="Return a lost pawn back to the starting reserve"
                >
                  🌱 Respawn
                </button>
              ` : null}
            </div>

            <!-- Action Controls: THROW DICE / DRAW CARD & TURN DIAL BUTTON -->
            <div class="action-controls track-action-row" style="gap: 8px;">
              <!-- Dial Action: Only button if card/rule triggered, otherwise read-only status -->
              ${this.drawnMovementCard?.dialTurn ? html`
                <button
                  class="btn track-dial-btn"
                  style="background: ${this.isHoppers ? 'linear-gradient(135deg, #d97706, #b45309)' : 'linear-gradient(135deg, #0284c7, #0369a1)'}; border: 2px solid #facc15; color: #fff; font-weight: 900; display: flex; align-items: center; gap: 6px; box-shadow: 0 0 14px rgba(250, 204, 21, 0.6); animation: pulseGlow 1.2s infinite alternate;"
                  @click="${() => this.handleCardModalClick()}"
                  title="Card requires spinning the dial!"
                >
                  <span style="font-size: 20px;">${this.isHoppers ? '🌻' : '🌊'}</span>
                  <span>SPIN ${this.isHoppers ? 'SUNFLOWER' : 'DIAL'} NOW!</span>
                </button>
              ` : html`
                <div
                  class="dial-status-pill"
                  title="The dial sequence turns only when a dial card is drawn or dial icon is rolled"
                >
                  <span style="font-size: 16px;">${this.isHoppers ? '🌻' : '🌊'}</span>
                  <span>Dial ${this.dialStep + 1}/4</span>
                </div>
              `}

              ${this.movementMode === "dice" ? html`
                <button
                  class="roll-dice-btn ${this.turnPhase !== 'roll' ? 'disabled' : ''} ${this.diceRolling ? 'rolling' : ''}"
                  @click="${() => this.rollDice()}"
                  title="${this.turnPhase === 'roll' ? 'Click to throw dice' : 'Already rolled this turn'}"
                >
                  <div class="dice-box ${this.diceRolling ? 'rolling' : ''}">
                    ${this.renderDiceFace(this.diceValue, 30)}
                  </div>
                  <div class="btn-text-col">
                    <span class="btn-primary-title">
                      ${this.turnPhase === 'roll' ? '🎲 THROW DICE (1-4)' : `🎲 Rolled: ${this.diceValue}`}
                    </span>
                    <span class="btn-sub-hint">
                      ${this.diceRolling ? 'Rolling...' : this.turnPhase === 'roll' ? '👉 TAP TO THROW' : '✓ Rolled'}
                    </span>
                  </div>
                </button>
              ` : html`
                <button
                  class="roll-dice-btn ${this.turnPhase !== 'draw' ? 'disabled' : ''}"
                  @click="${() => this.drawMovementCard()}"
                >
                  <span style="font-size:24px;">🃏</span>
                  <div class="btn-text-col">
                    <span class="btn-primary-title">🃏 DRAW CARD</span>
                    <span class="btn-sub-hint">${this.isHoppers ? 'Hop 1-3 or Sunflower' : 'Leap 1-3 or Wheel'}</span>
                  </div>
                </button>
              `}

              <!-- END TURN BUTTON -->
              ${this.turnPhase === "action" || this.turnPhase === "move" ? html`
                <button class="btn btn-primary end-turn-btn" @click="${() => this.endTurn()}">
                  End Turn ➔
                </button>
              ` : null}
            </div>
          </div>
        ` : html`
          <div class="bottom-bar">
            <!-- On-Screen Inventory: HP, Gold, Flags & 6 Combat Resources -->
            <div class="inventory-group" style="flex-wrap: wrap; gap: 5px; max-width: 65%;">
              <div class="inv-chip hp-chip" title="Hitpoints (❤️)">
                <span>❤️ HP:</span>
                <strong>${p.hp || 0}/3</strong>
              </div>
              <div class="inv-chip" style="background:#3b2a05; border-color:#d97706; color:#fef3c7;" title="Gold Nuggets: Spend at Markets">
                <span>🪙</span>
                <span>Gold:</span>
                <strong>${p.inventory?.gold || 0}</strong>
              </div>
              <div class="inv-chip" style="background:#064e3b; border-color:#10b981; color:#a7f3d0;" title="Territory Flags: Deploy on tiles (max 2/tile) to harvest each turn">
                <span>🚩</span>
                <span>Flags:</span>
                <strong style="color:#34d399;">${p.inventory?.flag || 0}</strong>
              </div>

              ${p.instantFightResult === 'win' ? html`
                <div class="inv-chip" style="background:#854d0e; border-color:#facc15; color:#fef08a;" title="Pandora Divine Triumph: Automatic win in next combat encounter!">
                  <span>👑</span>
                  <span>Fight:</span>
                  <strong style="color:#fef08a;">AUTO-WIN</strong>
                </div>
              ` : null}
              ${p.instantFightResult === 'lose' ? html`
                <div class="inv-chip" style="background:#450a0a; border-color:#ef4444; color:#fca5a5;" title="Pandora Doom Curse: Automatic defeat in next combat encounter (-1 HP)!">
                  <span>💀</span>
                  <span>Fight:</span>
                  <strong style="color:#f87171;">AUTO-LOSE</strong>
                </div>
              ` : null}

              <!-- Attacks -->
              <div class="inv-chip combat-chip-attack" title="⚔️ Blade Strike: Consumable Physical Attack">
                <span>⚔️</span>
                <span>Slash:</span>
                <strong style="color:#f87171;">${p.inventory?.attack_phys || 0}</strong>
              </div>
              <div class="inv-chip combat-chip-attack" title="🔮 Arcane Blast: Consumable Magic Attack">
                <span>🔮</span>
                <span>Blast:</span>
                <strong style="color:#f87171;">${p.inventory?.attack_magic || 0}</strong>
              </div>

              <!-- Defends -->
              <div class="inv-chip combat-chip-defend" title="🛡️ Shield Guard: Consumable Physical Defend">
                <span>🛡️</span>
                <span>Guard:</span>
                <strong style="color:#60a5fa;">${p.inventory?.defend_phys || 0}</strong>
              </div>
              <div class="inv-chip combat-chip-defend" title="💠 Mystic Ward: Consumable Magic Defend">
                <span>💠</span>
                <span>Ward:</span>
                <strong style="color:#60a5fa;">${p.inventory?.defend_magic || 0}</strong>
              </div>

              <!-- Counters -->
              <div class="inv-chip combat-chip-counter" title="🗡️ Parry & Riposte: Consumable Physical Counter">
                <span>🗡️</span>
                <span>Parry:</span>
                <strong style="color:#fbbf24;">${p.inventory?.counter_phys || 0}</strong>
              </div>
              <div class="inv-chip combat-chip-counter" title="⚡ Reflect Surge: Consumable Magic Counter">
                <span>⚡</span>
                <span>Surge:</span>
                <strong style="color:#fbbf24;">${p.inventory?.counter_magic || 0}</strong>
              </div>
            </div>

            <!-- Action Controls: UNMISTAKABLE THROW DICE BUTTON, PLANT FLAG & STOP MOVEMENT -->
            <div class="action-controls" style="display:flex; align-items:center; gap:6px;">
              ${this.canDeployFlagOnCurrentTile() ? html`
                <button
                  class="btn"
                  style="background: #059669; border-color: #34d399; color: #fff; font-weight: 800; height: 42px; display: flex; align-items: center; gap: 4px; padding: 6px 12px;"
                  @click="${() => this.deployFlagOnCurrentTile()}"
                  title="Deploy Territory Flag on current tile"
                >
                  <span>🚩</span> Plant (${this.getCurrentTileFlagCount()}/2)
                </button>
              ` : null}

              ${this.turnPhase === "move" && this.remainingSteps > 0 ? html`
                <button
                  class="btn"
                  style="background: #334155; border-color: #64748b; color: #f1f5f9; font-weight: 800; height: 42px; display: flex; align-items: center; gap: 4px; padding: 6px 12px;"
                  @click="${() => this.finishMovement()}"
                  title="Stop movement and end move phase"
                >
                  <span>🏁</span> Stop (${this.remainingSteps})
                </button>
              ` : null}

              ${this.isPlayerOnMarket() && this.turnPhase === "action" ? html`
                <button
                  class="btn"
                  style="background: #0284c7; border-color: #38bdf8; color: #fff; font-weight: 800; height: 42px; display: flex; align-items: center; gap: 4px;"
                  @click="${() => this.marketModalOpen = true}"
                  title="Open Market Bazaar"
                >
                  <span>🏪</span> Market
                </button>
              ` : null}
              ${this.movementMode === "dice" ? html`
                <button
                  class="roll-dice-btn ${this.turnPhase !== 'roll' ? 'disabled' : ''} ${this.diceRolling ? 'rolling' : ''}"
                  @click="${() => this.rollDice()}"
                  title="${this.turnPhase === 'roll' ? 'Click to throw dice' : 'Already rolled this turn'}"
                >
                  <div class="dice-box ${this.diceRolling ? 'rolling' : ''}">
                    ${this.renderDiceFace(this.diceValue, 30)}
                  </div>
                  <div class="btn-text-col">
                    <span class="btn-primary-title">
                      ${this.turnPhase === 'roll' ? '🎲 THROW DICE' : `🎲 Rolled: ${this.diceValue}`}
                    </span>
                    <span class="btn-sub-hint">
                      ${this.diceRolling ? 'Rolling...' : this.turnPhase === 'roll' ? '👉 TAP TO THROW' : (this.remainingSteps > 0 ? `${this.remainingSteps} steps left` : '✓ Rolled')}
                    </span>
                  </div>
                </button>
              ` : html`
                <button
                  class="roll-dice-btn ${this.turnPhase !== 'draw' ? 'disabled' : ''}"
                  @click="${() => this.drawMovementCard()}"
                >
                  <span style="font-size:22px;">🃏</span>
                  <div class="btn-text-col">
                    <span class="btn-primary-title">🃏 DRAW CARD</span>
                  </div>
                </button>
              `}

              <!-- END TURN BUTTON -->
              ${this.turnPhase === "action" || this.turnPhase === "move" ? html`
                <button class="btn btn-primary" style="padding: 8px 12px; height: 42px;" @click="${() => this.endTurn()}">
                  End Turn ➔
                </button>
              ` : null}
            </div>
          </div>
        `}
      `}

        <!-- BATTLE RESOLUTION MODAL -->
        ${b ? html`
          <div class="battle-overlay">
            <div class="battle-card">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <span class="battle-badge">⚔️ COMBAT ENGAGED</span>
                <span style="font-size:12px; color:#94a3b8;">Tile Ambush</span>
              </div>

              <!-- Fighters VS Display -->
              <div class="fighters-row">
                <div class="fighter-box ${(b.step === 'attacker_choice' || b.step === 'attacker_after_defend' || b.step === 'attacker_after_counter') ? 'active-turn' : ''}" style="--fighter-color: ${b.attacker.color};">
                  <div class="fighter-avatar">P${this.gameConfig.players.indexOf(b.attacker) + 1}</div>
                  <div class="fighter-name">${b.attacker.name}</div>
                  <div class="hp-hearts-row">
                    ${'❤️'.repeat(Math.max(0, b.attacker.hp || 0))}${'🖤'.repeat(Math.max(0, 3 - (b.attacker.hp || 0)))}
                  </div>
                  <div style="font-size:11px; font-weight:800; color:#38bdf8;">
                    ${b.attackerChoice ? (HEX_COMBAT_ABILITIES[b.attackerChoice]?.name || b.attackerChoice) : ((b.step === 'attacker_choice' || b.step === 'attacker_after_defend' || b.step === 'attacker_after_counter') ? 'Choosing...' : 'Ready')}
                  </div>
                </div>

                <div class="vs-divider">VS</div>

                <div class="fighter-box ${b.step === 'defender_response' ? 'active-turn' : ''}" style="--fighter-color: ${b.defender.color};">
                  <div class="fighter-avatar">P${this.gameConfig.players.indexOf(b.defender) + 1}</div>
                  <div class="fighter-name">${b.defender.name}</div>
                  <div class="hp-hearts-row">
                    ${'❤️'.repeat(Math.max(0, b.defender.hp || 0))}${'🖤'.repeat(Math.max(0, 3 - (b.defender.hp || 0)))}
                  </div>
                  <div style="font-size:11px; font-weight:800; color:#00c9a7;">
                    ${b.defenderChoice ? (HEX_COMBAT_ABILITIES[b.defenderChoice]?.name || b.defenderChoice) : (b.step === 'defender_response' ? 'Responding...' : 'Waiting')}
                  </div>
                </div>
              </div>

              <!-- Martial Combat Guide Strip -->
              <div class="rps-guide-strip">
                ⚔️ Attack • 🛡️ Defend (Blocks attack; attacker can re-engage or call draw) • ⚡ Counter (Must be defended or countered!)
              </div>

              <!-- PHASE 1: ATTACKER CHOOSES COMBAT ABILITY -->
              ${b.step === 'attacker_choice' ? html`
                <div style="font-size:12px; font-weight:700; color:#fff; text-align:center;">
                  👉 ${b.attacker.name}: Choose your Opening Attack:
                </div>
                <div style="font-size:10.5px; color:#f87171; text-align:center; font-weight:700;">
                  ⚠️ Battles must begin with an Attack! Defend and Counterattack cannot open combat.
                </div>
                <div class="battle-abilities-grid">
                  <!-- Physical Domain -->
                  <div class="combat-domain-col">
                    <div class="combat-domain-header" style="color:#f87171;">⚔️ Physical / Martial</div>
                    ${this.renderAbilityButton('attack_phys', b.attacker, () => this.handleBattleAttackerSelect('attack_phys'), true)}
                    ${this.renderAbilityButton('defend_phys', b.attacker, () => {}, false)}
                    ${this.renderAbilityButton('counter_phys', b.attacker, () => {}, false)}
                  </div>
                  <!-- Magic Domain -->
                  <div class="combat-domain-col">
                    <div class="combat-domain-header" style="color:#a78bfa;">🔮 Magic / Arcane</div>
                    ${this.renderAbilityButton('attack_magic', b.attacker, () => this.handleBattleAttackerSelect('attack_magic'), true)}
                    ${this.renderAbilityButton('defend_magic', b.attacker, () => {}, false)}
                    ${this.renderAbilityButton('counter_magic', b.attacker, () => {}, false)}
                  </div>
                </div>
              ` : null}

              <!-- PHASE 2: DEFENDER RESPONDS TO ATTACK -->
              ${b.step === 'defender_response' ? html`
                <div style="font-size:12px; font-weight:700; color:#00c9a7; text-align:center;">
                  👉 ${b.defender.name}: Respond to ${HEX_COMBAT_ABILITIES[b.attackerChoice]?.icon || '⚔️'} ${HEX_COMBAT_ABILITIES[b.attackerChoice]?.name || 'Attack'}!
                </div>
                <div style="font-size:11px; color:#94a3b8; text-align:center;">
                  Choose Attack, Defend, or Counterattack:
                </div>
                <div class="battle-abilities-grid">
                  <!-- Physical Domain -->
                  <div class="combat-domain-col">
                    <div class="combat-domain-header" style="color:#f87171;">⚔️ Physical / Martial</div>
                    ${this.renderAbilityButton('attack_phys', b.defender, () => this.handleBattleDefenderSelect('attack_phys'))}
                    ${this.renderAbilityButton('defend_phys', b.defender, () => this.handleBattleDefenderSelect('defend_phys'))}
                    ${this.renderAbilityButton('counter_phys', b.defender, () => this.handleBattleDefenderSelect('counter_phys'))}
                  </div>
                  <!-- Magic Domain -->
                  <div class="combat-domain-col">
                    <div class="combat-domain-header" style="color:#a78bfa;">🔮 Magic / Arcane</div>
                    ${this.renderAbilityButton('attack_magic', b.defender, () => this.handleBattleDefenderSelect('attack_magic'))}
                    ${this.renderAbilityButton('defend_magic', b.defender, () => this.handleBattleDefenderSelect('defend_magic'))}
                    ${this.renderAbilityButton('counter_magic', b.defender, () => this.handleBattleDefenderSelect('counter_magic'))}
                  </div>
                </div>
                <button class="btn" style="width:100%; justify-content:center; font-size:12px; opacity:0.8;" @click="${() => this.handleBattleDirectHit(b.defender)}">
                  💥 Take Hit Undefended (-1 HP)
                </button>
              ` : null}

              <!-- PHASE 3: DEFENDER DEFENDED -> ATTACKER CHOOSES RE-ENGAGE OR DRAW -->
              ${b.step === 'attacker_after_defend' ? html`
                <div class="battle-defend-alert">
                  <div style="font-size:22px;">🛡️</div>
                  <div style="font-size:12px; font-weight:800; color:#60a5fa;">${b.message}</div>
                  <div style="font-size:11px; color:#cbd5e1;">${b.subMessage}</div>
                </div>
                <div class="battle-prompt-actions">
                  ${(() => {
                    const atkCount = (b.attacker.inventory?.attack_phys || 0) + (b.attacker.inventory?.attack_magic || 0);
                    return html`
                      <button
                        class="btn btn-primary"
                        style="flex:1; justify-content:center; padding:10px; font-size:13px; font-weight:800; ${atkCount <= 0 ? 'opacity:0.4; cursor:not-allowed;' : ''}"
                        ?disabled="${atkCount <= 0}"
                        @click="${() => this.handleBattleDeployAnotherAttack()}"
                      >
                        ${atkCount > 0 ? '⚔️ Deploy Another Attack' : '⚔️ No Attacks Left'}
                      </button>
                    `;
                  })()}
                  <button class="btn" style="flex:1; justify-content:center; padding:10px; font-size:13px; font-weight:800; background:#334155;" @click="${() => this.handleBattleCallDraw()}">
                    🤝 Call a Draw (Ceasefire)
                  </button>
                </div>
              ` : null}

              <!-- PHASE 4: DEFENDER COUNTERATTACKED -> ATTACKER MUST DEFEND OR COUNTERATTACK -->
              ${b.step === 'attacker_after_counter' ? html`
                <div class="battle-counter-alert">
                  <div style="font-size:22px;">⚡</div>
                  <div style="font-size:12px; font-weight:800; color:#fbbf24;">${b.message}</div>
                  <div style="font-size:11px; color:#fde68a;">${b.subMessage}</div>
                </div>
                <div class="battle-abilities-grid">
                  <!-- Defend Options -->
                  <div class="combat-domain-col" style="border-color:#3b82f6;">
                    <div class="combat-domain-header" style="color:#60a5fa;">🛡️ DEFEND (Block Counter)</div>
                    ${this.renderAbilityButton('defend_phys', b.attacker, () => this.handleBattleAttackerCounterResponse('defend_phys'))}
                    ${this.renderAbilityButton('defend_magic', b.attacker, () => this.handleBattleAttackerCounterResponse('defend_magic'))}
                  </div>
                  <!-- Counterattack Options -->
                  <div class="combat-domain-col" style="border-color:#f59e0b;">
                    <div class="combat-domain-header" style="color:#fbbf24;">⚡ COUNTER (Counter-Clash)</div>
                    ${this.renderAbilityButton('counter_phys', b.attacker, () => this.handleBattleAttackerCounterResponse('counter_phys'))}
                    ${this.renderAbilityButton('counter_magic', b.attacker, () => this.handleBattleAttackerCounterResponse('counter_magic'))}
                  </div>
                </div>
                <button class="btn" style="width:100%; justify-content:center; font-size:12px; opacity:0.8;" @click="${() => this.handleBattleDirectHit(b.attacker)}">
                  💥 Take Counter Damage (-1 HP)
                </button>
              ` : null}

              <!-- PHASE 5: COMBAT RESOLUTION -->
              ${b.step === 'resolved' ? html`
                <div class="battle-result-box">
                  <div>${b.message}</div>
                  ${b.defender.hp <= 0 ? html`
                    <div style="color:#ef4444; font-weight:900;">💀 ${b.defender.name} has been defeated & eliminated!</div>
                  ` : null}
                  ${b.attacker.hp <= 0 ? html`
                    <div style="color:#ef4444; font-weight:900;">💀 ${b.attacker.name} has been defeated & eliminated!</div>
                  ` : null}
                </div>
                <button class="btn btn-primary" style="width:100%; justify-content:center; padding:10px; font-size:14px; font-weight:800;" @click="${() => this.closeBattle()}">
                  ⚔️ Finish Combat & Proceed
                </button>
              ` : null}
            </div>
          </div>
        ` : null}

        <!-- PASS DEVICE HANDOVER MODAL -->
        ${this.passTurnModal ? html`
          <div class="pass-turn-overlay" style="--player-color: ${p.color};">
            <div class="pass-turn-box">
              <div class="turn-meeple-badge" style="width: 48px; height: 48px; font-size: 20px;">P${this.activePlayerIndex + 1}</div>
              <h2 style="margin:0; color:#fff; font-size:18px;">Pass device to</h2>
              <h1 style="margin:0; color:${p.color}; font-size:24px;">${p.name}</h1>
              <p style="margin:0; font-size:13px; color:#94a3b8;">
                ${'❤️'.repeat(Math.max(0, p.hp || 0))} (${p.hp || 0}/3 HP) • It is your turn!
              </p>
              <button class="btn btn-primary" style="width:100%; padding:12px; font-size:15px; justify-content:center;" @click="${() => this.dismissPassTurn()}">
                I'm Ready!
              </button>
            </div>
          </div>
        ` : null}

        <!-- MARKETPLACE MODAL -->
        ${this.marketModalOpen ? html`
          <div class="market-overlay">
            <div class="market-card">
              <div class="market-header">
                <div style="display:flex; align-items:center; gap:8px;">
                  <span style="font-size:26px;">🏪</span>
                  <div>
                    <div style="font-size:16px; font-weight:900; color:#fff;">Marketplace Bazaar</div>
                    <div style="font-size:11px; color:#94a3b8;">Exchange gold nuggets for weapons & healing</div>
                  </div>
                </div>
                <div class="market-gold-badge">
                  <span>🪙</span>
                  <span>${p.inventory?.gold || 0} Gold</span>
                </div>
              </div>

              <div class="market-items-grid">
                ${(() => {
                  const marketDef = this.gameConfig.components?.markets?.find(m => m.tileType === 'market')
                    || this.gameConfig.components?.markets?.[0];
                  const items = marketDef?.items || [];
                  const categoryColors = {
                    attack: '#ef4444',
                    defend: '#3b82f6',
                    counter: '#f59e0b',
                    deployable: '#10b981',
                    heal: '#f43f5e'
                  };
                  return items.map(item => {
                    const borderColor = categoryColors[item.category] || '#64748b';
                    const isHeal = item.type === 'heal_hp';
                    const maxHp = p.maxHp || 3;
                    const isDisabled = (p.inventory?.gold || 0) < item.cost || (isHeal && (p.hp || 0) >= maxHp);
                    const stock = isHeal ? `${p.hp || 0}/${maxHp} HP` : `${p.inventory?.[item.id] || 0}`;
                    return html`
                      <div class="market-item-box" style="border-left: 4px solid ${borderColor};">
                        <span class="market-item-icon">${item.icon}</span>
                        <div class="market-item-info">
                          <div class="market-item-name">${item.name}</div>
                          <div class="market-item-desc">${item.description} (Stock: ${stock})</div>
                        </div>
                        <button
                          class="market-buy-btn"
                          style="${isHeal ? 'background:#be123c; border-color:#f43f5e;' : ''}"
                          ?disabled="${isDisabled}"
                          @click="${() => isHeal ? this.buyHealAtMarket(item.cost) : this.buyTokenAtMarket(item.id, item.cost)}"
                        >
                          🪙 ${item.cost} Gold
                        </button>
                      </div>
                    `;
                  });
                })()}
              </div>

              <button class="btn btn-primary" style="margin-top:6px; justify-content:center; padding:10px;" @click="${() => this.marketModalOpen = false}">
                Done Shopping ➔
              </button>
            </div>
          </div>
        ` : null}

        <!-- PANDORA'S BOX MODAL -->
        ${this.pandoraModal ? html`
          <div class="pandora-overlay">
            <div class="pandora-card">
              <div class="pandora-badge">📦 PANDORA'S BOX UNLEASHED</div>
              <div class="pandora-spell-icon">${this.pandoraModal.icon}</div>
              <div class="pandora-spell-title">${this.pandoraModal.title}</div>
              <div class="pandora-spell-desc">${this.pandoraModal.description}</div>
              <button class="pandora-accept-btn" @click="${() => this.pandoraModal = null}">
                Accept Fate ➔
              </button>
            </div>
          </div>
        ` : null}

        <!-- FROZEN TURN SKIPPED MODAL -->
        ${this.frozenModalPlayer ? html`
          <div class="frozen-overlay">
            <div class="frozen-card">
              <div class="frozen-icon">❄️</div>
              <div class="frozen-title">Turn Skipped (Frozen!)</div>
              <div class="frozen-desc">
                <strong>${this.frozenModalPlayer}</strong> was encased in ice by Pandora's curse! The ice is now broken, but your turn was lost.
              </div>
              <button class="btn btn-primary" style="margin-top:8px; width:100%; justify-content:center; padding:10px;" @click="${() => this.skipFrozenTurn()}">
                Pass to Next Warrior ➔
              </button>
            </div>
          </div>
        ` : null}

        <!-- SAFARI DCCS RULE SHIFT MODAL -->
        ${this.safariShiftModal ? html`
          <div class="safari-modal-overlay" @click="${() => this.safariShiftModal = null}">
            <div class="safari-modal-card" @click="${(e) => e.stopPropagation()}">
              <div class="modal-badge">🔔 DCCS Executive Function Cue</div>
              <h2 style="margin: 8px 0; color: #facc15; font-size: 22px;">${this.safariShiftModal.title}</h2>
              <p style="font-size: 15px; line-height: 1.5; color: #f1f5f9; margin-bottom: 16px;">
                ${this.safariShiftModal.subtitle}
              </p>
              <div style="background: rgba(15,23,42,0.8); padding: 12px; border-radius: 8px; border: 1px solid #334155; margin-bottom: 18px; font-size: 13px; color: #94a3b8; text-align: left;">
                💡 <em>Cognitive Flexibility Training:</em> Suppress the old sorting rule! Focus entirely on the newly activated dimension.
              </div>
              <button class="btn btn-primary" style="width: 100%; padding: 10px; font-size: 15px; justify-content: center;" @click="${() => this.safariShiftModal = null}">
                I Understand! Let's Sort! 🚀
              </button>
            </div>
          </div>
        ` : null}

        <!-- SAFARI FEEDBACK / DCCS PERSEVERATION MODAL -->
        ${this.safariFeedbackModal ? html`
          <div class="safari-modal-overlay" @click="${() => this.safariFeedbackModal = null}">
            <div class="safari-modal-card" style="border-color: ${this.safariFeedbackModal.isPerseveration ? '#f59e0b' : '#ef4444'};" @click="${(e) => e.stopPropagation()}">
              <div class="modal-badge" style="background: ${this.safariFeedbackModal.isPerseveration ? '#d97706' : '#dc2626'};">${this.safariFeedbackModal.badge}</div>
              <h2 style="margin: 8px 0; color: ${this.safariFeedbackModal.isPerseveration ? '#fbbf24' : '#f87171'}; font-size: 20px;">${this.safariFeedbackModal.title}</h2>
              <p style="font-size: 14px; line-height: 1.5; color: #e2e8f0; margin-bottom: 14px; white-space: pre-line;">
                ${this.safariFeedbackModal.message}
              </p>
              ${this.safariFeedbackModal.card ? html`
                <div style="display:flex; align-items:center; justify-content:center; gap:10px; background:rgba(15,23,42,0.7); padding:8px 12px; border-radius:8px; margin-bottom:16px;">
                  <span style="font-size:24px;">${this.safariFeedbackModal.card.icon}</span>
                  <span style="font-weight:700; color:#fff;">${this.safariFeedbackModal.card.de}</span>
                  <span style="color:#94a3b8; font-size:12px;">(${this.safariFeedbackModal.card.en})</span>
                </div>
              ` : null}
              <button class="btn btn-primary" style="width: 100%; padding: 10px; justify-content: center;" @click="${() => this.safariFeedbackModal = null}">
                Try Again! 💪
              </button>
            </div>
          </div>
        ` : null}

        <!-- SAFARI VICTORY & TIMEOUT MODAL -->
        ${this.safariVictoryModal ? html`
          <div class="safari-modal-overlay">
            <div class="safari-modal-card" style="border-color: ${this.safariVictoryModal.won ? '#10b981' : '#f59e0b'};" @click="${(e) => e.stopPropagation()}">
              <div class="modal-badge" style="background: ${this.safariVictoryModal.won ? '#059669' : '#d97706'};">
                ${this.safariVictoryModal.won ? '🏆 Mission Accomplished' : '⏳ Time Expired'}
              </div>
              <h2 style="margin: 8px 0; color: #fff; font-size: 22px;">${this.safariVictoryModal.title}</h2>
              <p style="font-size: 14px; line-height: 1.5; color: #cbd5e1; margin-bottom: 16px;">
                ${this.safariVictoryModal.message}
              </p>
              <div style="display:grid; grid-template-columns: repeat(3, 1fr); gap:8px; margin-bottom: 18px;">
                <div style="background:rgba(15,23,42,0.8); padding:8px; border-radius:6px; text-align:center;">
                  <div style="font-size:11px; color:#94a3b8;">Sorted</div>
                  <div style="font-size:16px; font-weight:800; color:#38bdf8;">${this.safariVictoryModal.sortedCount}/16</div>
                </div>
                <div style="background:rgba(15,23,42,0.8); padding:8px; border-radius:6px; text-align:center;">
                  <div style="font-size:11px; color:#94a3b8;">Time</div>
                  <div style="font-size:16px; font-weight:800; color:#facc15;">${this.safariVictoryModal.elapsedTime}</div>
                </div>
                <div style="background:rgba(15,23,42,0.8); padding:8px; border-radius:6px; text-align:center;">
                  <div style="font-size:11px; color:#94a3b8;">Learning Moments</div>
                  <div style="font-size:16px; font-weight:800; color:#f87171;">${this.safariVictoryModal.mistakes}</div>
                </div>
              </div>
              <div style="display:flex; gap:10px;">
                <button class="btn btn-primary" style="flex:1; padding:10px; justify-content:center;" @click="${() => { this.safariVictoryModal = null; this.startGame(); }}">
                  🔄 Play Again
                </button>
                <button class="btn" style="flex:1; padding:10px; justify-content:center;" @click="${() => { this.safariVictoryModal = null; this.returnToLobby(); }}">
                  🏠 Return to Lobby
                </button>
              </div>
            </div>
          </div>
        ` : null}
      `}

      <!-- SINGLE JSON BOARD CONFIGURATOR -->
      ${this.activeTab === "json" ? html`
        <div class="json-editor-pane">
          <div class="editor-header">
            <div>
              <h3 style="margin:0; font-size:15px; color:#fff;">Single JSON Game Declaration Configurator</h3>
              <span style="font-size:11px; color:#94a3b8;">Configure meta, board tiles, components (dice / decks / tokens), and rules</span>
            </div>
            <div class="editor-toolbar">
              <button class="btn btn-primary" @click="${() => this.applyJsonConfig(true)}">
                🚀 Apply & Start Game
              </button>
              <button class="btn" @click="${() => this.applyJsonConfig(false)}">
                💾 Apply to Setup
              </button>
              <button class="btn" @click="${() => { navigator.clipboard?.writeText(this.jsonEditorText); this.addLog('Declaration copied to clipboard!'); }}">
                📋 Copy
              </button>
              <button class="btn" @click="${() => this.activeTab = 'game'}">✕ Close</button>
            </div>
          </div>

          <!-- Quick Preset Switcher inside Configurator -->
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
            <span style="font-size:11px; color:#94a3b8; font-weight:600;">Load Template:</span>
            <button class="btn" style="padding:3px 7px; font-size:11px;" @click="${() => this.selectPreset('nebula')}">🛸 Nebula Neighbors</button>
            <button class="btn" style="padding:3px 7px; font-size:11px;" @click="${() => this.selectPreset('bridges')}">🐸 Water Leaves</button>
            <button class="btn" style="padding:3px 7px; font-size:11px;" @click="${() => this.selectPreset('hoppers')}">🦗 Grasshopper Hill</button>
            <button class="btn" style="padding:3px 7px; font-size:11px;" @click="${() => this.selectPreset('safari')}">🦁 Rule-Shifter Safari</button>
            <button class="btn" style="padding:3px 7px; font-size:11px;" @click="${() => this.selectPreset('battle')}">⚔️ RPS Hex Battle</button>
            <button class="btn" style="padding:3px 7px; font-size:11px;" @click="${() => this.selectPreset('cards')}">🏰 Dungeon (Cards / No Dice)</button>
            ${Object.entries(this.pluginPresets).map(([id, cfg]) => html`
              <button class="btn" style="padding:3px 7px; font-size:11px;" @click="${() => this.selectPreset(id)}">${cfg.meta.lobby?.icon || '🎴'} ${cfg.meta.title}</button>
            `)}
          </div>

          ${this.jsonError ? html`
            <div class="error-banner">${this.jsonError}</div>
          ` : null}

          <textarea
            class="json-textarea"
            .value="${this.jsonEditorText}"
            @input="${(e) => { this.jsonEditorText = e.target.value; this.jsonError = ''; }}"
            spellcheck="false"
          ></textarea>
        </div>
      ` : null}

      <!-- WINNER MODAL -->
      ${this.winner ? html`
        <div class="winner-modal">
          <div class="winner-box">
            <div style="font-size: 40px;">🏆</div>
            <h2 style="margin:0; color:#00c9a7; font-size:20px;">${this.winner.name} Wins!</h2>
            <p style="margin:0; font-size:12px; color:#94a3b8;">
              ${this.gameConfig.rules?.winCondition?.description}
            </p>
            <button class="btn btn-primary" style="justify-content:center; padding:10px;" @click="${() => this.returnToLobby()}">
              Back to Game Setup
            </button>
          </div>
        </div>
      ` : null}
    `;
  }
}

customElements.define('tc-board-game', TcBoardGame);
