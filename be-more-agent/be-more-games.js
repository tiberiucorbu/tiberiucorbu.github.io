// =========================================================================
//  Paper-and-Pencil Games for BeMore Agent
//  1. Dots and Boxes (Grid Capture)
//  2. Nim (Subtraction / Take-Away Game)
//  3. Sprouts (Graph Connection Game)
//  4. Hex Connect (4x4 Simplified Connection Game)
// =========================================================================

export const GAME_TYPES = {
  DOTS_BOXES: 'dots-boxes',
  NIM: 'nim',
  SPROUTS: 'sprouts',
  HEX: 'hex',
};

export const GAME_META = {
  [GAME_TYPES.DOTS_BOXES]: {
    id: GAME_TYPES.DOTS_BOXES,
    title: 'Dots & Boxes',
    icon: '📦',
    desc: 'Capture 1×1 boxes by drawing the 4th side on a 2×2 grid.',
    moveExample: 'H 0,1 or V 1,0',
  },
  [GAME_TYPES.NIM]: {
    id: GAME_TYPES.NIM,
    title: 'Nim (Take-Away)',
    icon: '🥢',
    desc: 'Take any number of sticks from a single row (3, 5, 7). Normal play: take the last stick to win!',
    moveExample: '2, 3 (takes 3 sticks from Row 2)',
  },
  [GAME_TYPES.SPROUTS]: {
    id: GAME_TYPES.SPROUTS,
    title: 'Sprouts',
    icon: '🌱',
    desc: 'Connect two dots (degree < 3) and sprout a new dot. Last legal move wins!',
    moveExample: 'CONNECT N1 N2',
  },
  [GAME_TYPES.HEX]: {
    id: GAME_TYPES.HEX,
    title: 'Hex Connect (4×4)',
    icon: '⬡',
    desc: 'Connect opposite sides on a hex board! Human: North-South. Bot: West-East.',
    moveExample: 'Row 2, Col 0',
  },
};

// =========================================================================
//  1. Dots and Boxes (2x2 boxes, 3x3 dots)
// =========================================================================

export function createDotsAndBoxesGame() {
  return {
    type: GAME_TYPES.DOTS_BOXES,
    turn: 'human', // 'human' | 'bot'
    winner: null,  // 'human' | 'bot' | 'draw' | null
    history: [],
    lastMove: null,
    // 3 rows x 2 cols horizontal lines
    hLines: [
      [null, null],
      [null, null],
      [null, null],
    ],
    // 2 rows x 3 cols vertical lines
    vLines: [
      [null, null, null],
      [null, null, null],
    ],
    // 2x2 boxes
    boxes: [
      [null, null],
      [null, null],
    ],
    scores: { human: 0, bot: 0 },
  };
}

export function getDotsAndBoxesAvailableMoves(game) {
  const moves = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 2; c++) {
      if (!game.hLines[r][c]) moves.push({ type: 'H', r, c, label: `H ${r},${c}` });
    }
  }
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) {
      if (!game.vLines[r][c]) moves.push({ type: 'V', r, c, label: `V ${r},${c}` });
    }
  }
  return moves;
}

export function playDotsAndBoxesMove(game, { type, r, c }, player) {
  if (game.winner) return { success: false, reason: 'Game already finished' };
  if (type === 'H') {
    if (r < 0 || r > 2 || c < 0 || c > 1) return { success: false, reason: 'Out of bounds' };
    if (game.hLines[r][c]) return { success: false, reason: 'Line already taken' };
    game.hLines[r][c] = player;
  } else if (type === 'V') {
    if (r < 0 || r > 1 || c < 0 || c > 2) return { success: false, reason: 'Out of bounds' };
    if (game.vLines[r][c]) return { success: false, reason: 'Line already taken' };
    game.vLines[r][c] = player;
  } else {
    return { success: false, reason: 'Invalid line type (must be H or V)' };
  }

  // Check boxes completed by this move
  let completedBoxes = 0;
  for (let br = 0; br < 2; br++) {
    for (let bc = 0; bc < 2; bc++) {
      if (!game.boxes[br][bc]) {
        const top = game.hLines[br][bc];
        const bottom = game.hLines[br + 1][bc];
        const left = game.vLines[br][bc];
        const right = game.vLines[br][bc + 1];
        if (top && bottom && left && right) {
          game.boxes[br][bc] = player;
          game.scores[player] = (game.scores[player] || 0) + 1;
          completedBoxes++;
        }
      }
    }
  }

  const moveLabel = `${type} ${r},${c}`;
  game.lastMove = { player, move: moveLabel, completedBoxes };
  game.history.push({ player, move: moveLabel, completedBoxes });

  // Check game over
  const totalBoxes = game.scores.human + game.scores.bot;
  if (totalBoxes >= 4) {
    if (game.scores.human > game.scores.bot) game.winner = 'human';
    else if (game.scores.bot > game.scores.human) game.winner = 'bot';
    else game.winner = 'draw';
  } else {
    // If player captured a box, they get another turn! Otherwise turn passes.
    if (completedBoxes === 0) {
      game.turn = player === 'human' ? 'bot' : 'human';
    }
  }

  return { success: true, completedBoxes, extraTurn: completedBoxes > 0 && !game.winner };
}

export function formatDotsAndBoxesStatePrompt(game) {
  const hLinesStr = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 2; c++) {
      const v = game.hLines[r][c];
      hLinesStr.push(`[${r},${c}]=${v ? (v === 'human' ? 'X' : 'O') : '0'}`);
    }
  }
  const vLinesStr = [];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) {
      const v = game.vLines[r][c];
      vLinesStr.push(`[${r},${c}]=${v ? (v === 'human' ? 'X' : 'O') : '0'}`);
    }
  }

  const boxRows = [];
  for (let br = 0; br < 2; br++) {
    const row = [];
    for (let bc = 0; bc < 2; bc++) {
      const owner = game.boxes[br][bc];
      row.push(owner ? (owner === 'human' ? 'X' : 'O') : '.');
    }
    boxRows.push(row.join(' | '));
  }
  const boxesDiagram = boxRows.join('\n- - -\n');

  const available = getDotsAndBoxesAvailableMoves(game).map(m => m.label).join(', ');
  const turnChar = game.turn === 'human' ? 'X' : 'O';

  return `H: ${hLinesStr.join(', ')}
V: ${vLinesStr.join(', ')}
Boxes:
${boxesDiagram}
Turn: ${turnChar} | Score: Human (X): ${game.scores.human}, Bot (O): ${game.scores.bot}
Available unplayed lines: ${available || 'None'}`;
}

export function parseDotsAndBoxesMove(text, game) {
  if (!text) return null;
  const match = text.match(/\b([HV])\s*(\d)\s*[, -]\s*(\d)\b/i);
  if (match) {
    const type = match[1].toUpperCase();
    const r = parseInt(match[2], 10);
    const c = parseInt(match[3], 10);
    const avail = getDotsAndBoxesAvailableMoves(game);
    const valid = avail.some(m => m.type === type && m.r === r && m.c === c);
    if (valid) return { type, r, c };
  }
  return null;
}

export function getDotsAndBoxesHeuristicMove(game) {
  const avail = getDotsAndBoxesAvailableMoves(game);
  if (avail.length === 0) return null;

  // 1. Can we complete a box?
  for (const move of avail) {
    // Clone lines test
    let completes = false;
    const testH = game.hLines.map(row => [...row]);
    const testV = game.vLines.map(row => [...row]);
    if (move.type === 'H') testH[move.r][move.c] = 'test';
    else testV[move.r][move.c] = 'test';

    for (let br = 0; br < 2; br++) {
      for (let bc = 0; bc < 2; bc++) {
        if (!game.boxes[br][bc]) {
          const top = testH[br][bc];
          const bottom = testH[br + 1][bc];
          const left = testV[br][bc];
          const right = testV[br][bc + 1];
          if (top && bottom && left && right) {
            completes = true;
            break;
          }
        }
      }
      if (completes) break;
    }
    if (completes) return move;
  }

  // 2. Pick a move that does NOT give away a 3rd side to opponent if possible
  const safeMoves = [];
  for (const move of avail) {
    const testH = game.hLines.map(row => [...row]);
    const testV = game.vLines.map(row => [...row]);
    if (move.type === 'H') testH[move.r][move.c] = 'test';
    else testV[move.r][move.c] = 'test';

    let givesThirdSide = false;
    for (let br = 0; br < 2; br++) {
      for (let bc = 0; bc < 2; bc++) {
        if (!game.boxes[br][bc]) {
          let count = 0;
          if (testH[br][bc]) count++;
          if (testH[br + 1][bc]) count++;
          if (testV[br][bc]) count++;
          if (testV[br][bc + 1]) count++;
          if (count === 3) givesThirdSide = true;
        }
      }
    }
    if (!givesThirdSide) safeMoves.push(move);
  }

  if (safeMoves.length > 0) {
    return safeMoves[Math.floor(Math.random() * safeMoves.length)];
  }

  return avail[Math.floor(Math.random() * avail.length)];
}

// =========================================================================
//  2. Nim (Subtraction / Take-Away Game)
// =========================================================================

export function createNimGame(initialRows = [3, 5, 7]) {
  return {
    type: GAME_TYPES.NIM,
    turn: 'human',
    winner: null,
    history: [],
    lastMove: null,
    rows: [...initialRows],
  };
}

export function playNimMove(game, { row, count }, player) {
  if (game.winner) return { success: false, reason: 'Game already finished' };
  const rIdx = row - 1;
  if (rIdx < 0 || rIdx >= game.rows.length) return { success: false, reason: 'Invalid row' };
  const currentSticks = game.rows[rIdx];
  if (currentSticks <= 0) return { success: false, reason: 'Row is already empty' };
  if (count <= 0 || count > currentSticks) {
    return { success: false, reason: `Must take between 1 and ${currentSticks} sticks` };
  }

  game.rows[rIdx] -= count;
  const moveLabel = `Row ${row}, took ${count} stick${count > 1 ? 's' : ''}`;
  game.lastMove = { player, move: moveLabel, row, count };
  game.history.push({ player, move: moveLabel, row, count });

  const totalRemaining = game.rows.reduce((sum, n) => sum + n, 0);
  if (totalRemaining === 0) {
    // Normal play: whoever takes the last item wins!
    game.winner = player;
  } else {
    game.turn = player === 'human' ? 'bot' : 'human';
  }

  return { success: true, remaining: totalRemaining };
}

export function formatNimStatePrompt(game) {
  const rowLines = game.rows.map((cnt, i) => {
    const sticksStr = cnt > 0 ? '| '.repeat(cnt).trim() : '(empty)';
    return `Row ${i + 1}: ${sticksStr} (${cnt})`;
  });

  const total = game.rows.reduce((a, b) => a + b, 0);
  const turnLabel = game.turn === 'human' ? 'Human' : 'Bot';

  return `${rowLines.join('\n')}
Turn: ${turnLabel} (Total sticks remaining: ${total})
Rules: Normal play convention - whoever takes the last item wins. Take 1 or more sticks from any single non-empty row.`;
}

export function parseNimMove(text, game) {
  if (!text) return null;
  // Match patterns like "2, 3", "Row 2, 3", "2 3", "row: 2 count: 3", "take 3 from row 2"
  const m1 = text.match(/\b(?:Row\s*)?([1-3])\s*[, :]\s*(?:count\s*[:=]\s*)?(\d+)\b/i);
  if (m1) {
    const row = parseInt(m1[1], 10);
    const count = parseInt(m1[2], 10);
    const rIdx = row - 1;
    if (game.rows[rIdx] >= count && count > 0) {
      return { row, count };
    }
  }

  const m2 = text.match(/\btake\s+(\d+)\s+(?:sticks?\s+)?from\s+(?:row\s+)?([1-3])\b/i);
  if (m2) {
    const count = parseInt(m2[1], 10);
    const row = parseInt(m2[2], 10);
    const rIdx = row - 1;
    if (game.rows[rIdx] >= count && count > 0) {
      return { row, count };
    }
  }

  return null;
}

export function getNimHeuristicMove(game) {
  const nonZero = [];
  game.rows.forEach((cnt, idx) => {
    if (cnt > 0) nonZero.push({ row: idx + 1, count: cnt });
  });
  if (nonZero.length === 0) return null;

  // Nim-Sum (XOR sum)
  const xorSum = game.rows.reduce((acc, c) => acc ^ c, 0);
  if (xorSum !== 0) {
    // Find row where (val ^ xorSum) < val
    for (let i = 0; i < game.rows.length; i++) {
      const val = game.rows[i];
      const target = val ^ xorSum;
      if (target < val) {
        const take = val - target;
        return { row: i + 1, count: take };
      }
    }
  }

  // Otherwise, take 1 stick from the largest row
  nonZero.sort((a, b) => b.count - a.count);
  return { row: nonZero[0].row, count: 1 };
}

// =========================================================================
//  3. Sprouts
// =========================================================================

export function createSproutsGame(startingDots = 3) {
  const nodes = {};
  for (let i = 1; i <= startingDots; i++) {
    nodes[`N${i}`] = { id: `N${i}`, degree: 0, maxDegree: 3 };
  }
  return {
    type: GAME_TYPES.SPROUTS,
    turn: 'human',
    winner: null,
    history: [],
    lastMove: null,
    nodeCounter: startingDots,
    nodes,
    edges: [], // array of { a, b, spawned }
  };
}

export function getSproutsAvailableMoves(game) {
  const liveNodes = Object.values(game.nodes).filter(n => n.degree < 3);
  const moves = [];

  // Pair connections between distinct nodes
  for (let i = 0; i < liveNodes.length; i++) {
    for (let j = i + 1; j < liveNodes.length; j++) {
      moves.push({
        nodeA: liveNodes[i].id,
        nodeB: liveNodes[j].id,
        isLoop: false,
        label: `CONNECT ${liveNodes[i].id} ${liveNodes[j].id}`,
      });
    }
  }

  // Self loops (requires degree <= 1 since loop adds 2 to node degree)
  for (const n of liveNodes) {
    if (n.degree <= 1) {
      moves.push({
        nodeA: n.id,
        nodeB: n.id,
        isLoop: true,
        label: `CONNECT ${n.id} ${n.id} (Loop)`,
      });
    }
  }

  return moves;
}

export function playSproutsMove(game, { nodeA, nodeB }, player) {
  if (game.winner) return { success: false, reason: 'Game already finished' };
  const a = game.nodes[nodeA];
  const b = game.nodes[nodeB];
  if (!a || !b) return { success: false, reason: 'Invalid node ID' };

  if (nodeA === nodeB) {
    // Loop
    if (a.degree > 1) return { success: false, reason: `${nodeA} has degree ${a.degree}/3 (loop needs degree <= 1)` };
    a.degree += 2;
  } else {
    if (a.degree >= 3) return { success: false, reason: `${nodeA} already has maximum degree 3/3` };
    if (b.degree >= 3) return { success: false, reason: `${nodeB} already has maximum degree 3/3` };
    a.degree += 1;
    b.degree += 1;
  }

  game.nodeCounter++;
  const newNodeId = `N${game.nodeCounter}`;
  // New node spawned on the edge starts with degree 2 (connected to both sides)
  game.nodes[newNodeId] = { id: newNodeId, degree: 2, maxDegree: 3 };

  game.edges.push({ a: nodeA, b: nodeB, spawned: newNodeId });
  const moveLabel = `CONNECT ${nodeA} ${nodeB} (spawned ${newNodeId})`;
  game.lastMove = { player, move: moveLabel, nodeA, nodeB, spawned: newNodeId };
  game.history.push({ player, move: moveLabel, nodeA, nodeB, spawned: newNodeId });

  // Check if any legal moves remain
  const remainingMoves = getSproutsAvailableMoves(game);
  if (remainingMoves.length === 0) {
    // Normal play: last player to move wins!
    game.winner = player;
  } else {
    game.turn = player === 'human' ? 'bot' : 'human';
  }

  return { success: true, newNodeId, remainingMoves: remainingMoves.length };
}

export function formatSproutsStatePrompt(game) {
  const nodeLines = Object.values(game.nodes).map(n => {
    return `${n.id} (degree: ${n.degree}/3)${n.degree >= 3 ? ' [FULL]' : ''}`;
  });

  const edgeLines = game.edges.length > 0
    ? game.edges.map(e => `(${e.a} - [${e.spawned}] - ${e.b})`).join(', ')
    : 'None';

  const avail = getSproutsAvailableMoves(game).map(m => m.label).join(', ');
  const turnLabel = game.turn === 'human' ? 'Human' : 'Bot';

  return `Nodes:
${nodeLines.join('\n')}
Edges: ${edgeLines}
Turn: ${turnLabel}
Available moves: ${avail || 'None'}
Rules: Connect two nodes with degree < 3 (or loop on node with degree <= 1). A new node with degree 2 is placed on the connection. The last player able to move wins!`;
}

export function parseSproutsMove(text, game) {
  if (!text) return null;
  // Match "CONNECT N1 N2", "N1 N2", "N1 to N2", "CONNECT N1 to N2"
  const m = text.match(/\b(?:CONNECT\s+)?(N\d+)\s+(?:TO\s+|WITH\s+|,\s*)?(N\d+)\b/i);
  if (m) {
    const nodeA = m[1].toUpperCase();
    const nodeB = m[2].toUpperCase();
    const avail = getSproutsAvailableMoves(game);
    const valid = avail.some(
      mv => (mv.nodeA === nodeA && mv.nodeB === nodeB) || (mv.nodeA === nodeB && mv.nodeB === nodeA)
    );
    if (valid) return { nodeA, nodeB };
  }
  return null;
}

export function getSproutsHeuristicMove(game) {
  const avail = getSproutsAvailableMoves(game);
  if (avail.length === 0) return null;
  // Prefer connecting nodes with the lowest degrees first to keep options open
  avail.sort((x, y) => {
    const degX = (game.nodes[x.nodeA]?.degree || 0) + (game.nodes[x.nodeB]?.degree || 0);
    const degY = (game.nodes[y.nodeA]?.degree || 0) + (game.nodes[y.nodeB]?.degree || 0);
    return degX - degY;
  });
  return avail[0];
}

// =========================================================================
//  4. Havannah / Simplified Connection (Hex-style Hexagon Path 4x4)
// =========================================================================

export function createHexGame(size = 4) {
  const board = [];
  for (let r = 0; r < size; r++) {
    const row = [];
    for (let c = 0; c < size; c++) {
      row.push('.');
    }
    board.push(row);
  }
  return {
    type: GAME_TYPES.HEX,
    size,
    turn: 'human', // Human = 'X' (🔴), Bot = 'O' (🔵)
    winner: null,
    history: [],
    lastMove: null,
    board,
  };
}

export function getHexNeighbors(r, c, size = 4) {
  // Hex grid with row offset:
  // (r, c-1), (r, c+1),
  // (r-1, c), (r-1, c+1),
  // (r+1, c-1), (r+1, c)
  const candidates = [
    [r, c - 1],
    [r, c + 1],
    [r - 1, c],
    [r - 1, c + 1],
    [r + 1, c - 1],
    [r + 1, c],
  ];
  return candidates.filter(([nr, nc]) => nr >= 0 && nr < size && nc >= 0 && nc < size);
}

export function checkHexWin(board, playerChar, size = 4) {
  // Human 'X': Connect North (Row 0) to South (Row size - 1)
  // Bot 'O': Connect West (Col 0) to East (Col size - 1)
  const isNorthSouth = playerChar === 'X';

  const queue = [];
  const visited = Array.from({ length: size }, () => Array(size).fill(false));

  if (isNorthSouth) {
    // Start from Row 0
    for (let c = 0; c < size; c++) {
      if (board[0][c] === playerChar) {
        queue.push([0, c]);
        visited[0][c] = true;
      }
    }
  } else {
    // Start from Col 0
    for (let r = 0; r < size; r++) {
      if (board[r][0] === playerChar) {
        queue.push([r, 0]);
        visited[r][0] = true;
      }
    }
  }

  while (queue.length > 0) {
    const [cr, cc] = queue.shift();
    if (isNorthSouth && cr === size - 1) return true;
    if (!isNorthSouth && cc === size - 1) return true;

    for (const [nr, nc] of getHexNeighbors(cr, cc, size)) {
      if (!visited[nr][nc] && board[nr][nc] === playerChar) {
        visited[nr][nc] = true;
        queue.push([nr, nc]);
      }
    }
  }

  return false;
}

export function getHexAvailableMoves(game) {
  const moves = [];
  for (let r = 0; r < game.size; r++) {
    for (let c = 0; c < game.size; c++) {
      if (game.board[r][c] === '.') {
        moves.push({ r, c, label: `Row ${r}, Col ${c}` });
      }
    }
  }
  return moves;
}

export function playHexMove(game, { r, c }, player) {
  if (game.winner) return { success: false, reason: 'Game already finished' };
  if (r < 0 || r >= game.size || c < 0 || c >= game.size) {
    return { success: false, reason: 'Coordinates out of bounds' };
  }
  if (game.board[r][c] !== '.') {
    return { success: false, reason: 'Cell is already occupied' };
  }

  const token = player === 'human' ? 'X' : 'O';
  game.board[r][c] = token;
  const moveLabel = `Row ${r}, Col ${c} (${token})`;
  game.lastMove = { player, move: moveLabel, r, c, token };
  game.history.push({ player, move: moveLabel, r, c, token });

  if (checkHexWin(game.board, token, game.size)) {
    game.winner = player;
  } else {
    const avail = getHexAvailableMoves(game);
    if (avail.length === 0) {
      game.winner = 'draw';
    } else {
      game.turn = player === 'human' ? 'bot' : 'human';
    }
  }

  return { success: true };
}

export function formatHexStatePrompt(game) {
  const rows = [];
  for (let r = 0; r < game.size; r++) {
    const indent = '  '.repeat(r);
    const cells = game.board[r].map(c => `[ ${c} ]`).join(' ');
    rows.push(`Row ${r}:${indent} ${cells}`);
  }

  const turnChar = game.turn === 'human' ? 'X' : 'O';
  const avail = getHexAvailableMoves(game).map(m => m.label).join(', ');

  return `${rows.join('\n')}
Turn: ${turnChar}
Rules: Human (X) connects North (Row 0) to South (Row 3). Bot (O) connects West (Col 0) to East (Col 3).
Available coordinates: ${avail || 'None'}`;
}

export function parseHexMove(text, game) {
  if (!text) return null;
  // Match "Row 2, Col 0", "Row 2 Col 0", "2, 0", "2 0", "Row 2, Col 1"
  const m = text.match(/\b(?:Row\s*)?(\d)\s*[, -]\s*(?:Col\s*)?(\d)\b/i);
  if (m) {
    const r = parseInt(m[1], 10);
    const c = parseInt(m[2], 10);
    if (r >= 0 && r < game.size && c >= 0 && c < game.size && game.board[r][c] === '.') {
      return { r, c };
    }
  }
  return null;
}

export function getHexHeuristicMove(game) {
  const avail = getHexAvailableMoves(game);
  if (avail.length === 0) return null;

  // 1. Can Bot win in 1 move?
  for (const m of avail) {
    game.board[m.r][m.c] = 'O';
    const wins = checkHexWin(game.board, 'O', game.size);
    game.board[m.r][m.c] = '.';
    if (wins) return m;
  }

  // 2. Can Human win in 1 move? Block it!
  for (const m of avail) {
    game.board[m.r][m.c] = 'X';
    const wins = checkHexWin(game.board, 'X', game.size);
    game.board[m.r][m.c] = '.';
    if (wins) return m;
  }

  // 3. Otherwise score moves by proximity to West (c=0) and East (c=3) or connecting neighbors
  let bestMove = avail[0];
  let maxScore = -999;
  for (const m of avail) {
    let score = 0;
    // Prefer connecting to existing 'O' neighbors
    const neighbors = getHexNeighbors(m.r, m.c, game.size);
    for (const [nr, nc] of neighbors) {
      if (game.board[nr][nc] === 'O') score += 4;
      if (game.board[nr][nc] === 'X') score += 1; // minor blocking value
    }
    // Prefer middle rows (1, 2) and edge cols (0, 3) for West-East path
    if (m.c === 0 || m.c === game.size - 1) score += 2;
    if (m.r === 1 || m.r === 2) score += 1;

    if (score > maxScore) {
      maxScore = score;
      bestMove = m;
    }
  }

  return bestMove;
}

// =========================================================================
//  Unified Game Engine Helpers
// =========================================================================

export function createGameByType(type) {
  switch (type) {
    case GAME_TYPES.DOTS_BOXES:
      return createDotsAndBoxesGame();
    case GAME_TYPES.NIM:
      return createNimGame();
    case GAME_TYPES.SPROUTS:
      return createSproutsGame();
    case GAME_TYPES.HEX:
      return createHexGame();
    default:
      return createDotsAndBoxesGame();
  }
}

export function getGamePromptData(game) {
  switch (game.type) {
    case GAME_TYPES.DOTS_BOXES:
      return {
        name: 'Dots and Boxes',
        rules: 'Players take turns drawing a horizontal (H) or vertical (V) line between dots. Completing the 4th side of a 1x1 box claims it and earns an extra turn. Choose an available unplayed line.',
        moveFormat: 'H r,c or V r,c (e.g. H 1,0 or V 0,1)',
        stateText: formatDotsAndBoxesStatePrompt(game),
      };
    case GAME_TYPES.NIM:
      return {
        name: 'Nim',
        rules: 'Sticks are arranged in rows (3, 5, 7). Take any number of sticks from a single row. Normal play: whoever takes the last item wins.',
        moveFormat: 'ROW, COUNT (e.g. 2, 3 to take 3 sticks from Row 2)',
        stateText: formatNimStatePrompt(game),
      };
    case GAME_TYPES.SPROUTS:
      return {
        name: 'Sprouts',
        rules: 'Connect two dots with a curve and place a new dot on that curve. Max degree for any dot is 3. The last player able to make a move wins.',
        moveFormat: 'CONNECT NodeA NodeB (e.g. CONNECT N1 N2)',
        stateText: formatSproutsStatePrompt(game),
      };
    case GAME_TYPES.HEX:
      return {
        name: 'Hex Connect (4x4)',
        rules: 'Connect opposite sides on a 4x4 hex grid. Human (X) connects North-South. Bot (O) connects West-East.',
        moveFormat: 'Row r, Col c (e.g. Row 2, Col 0)',
        stateText: formatHexStatePrompt(game),
      };
    default:
      return { name: 'Game', rules: '', moveFormat: '', stateText: '' };
  }
}

export function parseBotGameMove(game, responseText) {
  switch (game.type) {
    case GAME_TYPES.DOTS_BOXES:
      return parseDotsAndBoxesMove(responseText, game);
    case GAME_TYPES.NIM:
      return parseNimMove(responseText, game);
    case GAME_TYPES.SPROUTS:
      return parseSproutsMove(responseText, game);
    case GAME_TYPES.HEX:
      return parseHexMove(responseText, game);
    default:
      return null;
  }
}

export function getGameHeuristicMove(game) {
  switch (game.type) {
    case GAME_TYPES.DOTS_BOXES:
      return getDotsAndBoxesHeuristicMove(game);
    case GAME_TYPES.NIM:
      return getNimHeuristicMove(game);
    case GAME_TYPES.SPROUTS:
      return getSproutsHeuristicMove(game);
    case GAME_TYPES.HEX:
      return getHexHeuristicMove(game);
    default:
      return null;
  }
}

export function applyGameMove(game, move, player) {
  switch (game.type) {
    case GAME_TYPES.DOTS_BOXES:
      return playDotsAndBoxesMove(game, move, player);
    case GAME_TYPES.NIM:
      return playNimMove(game, move, player);
    case GAME_TYPES.SPROUTS:
      return playSproutsMove(game, move, player);
    case GAME_TYPES.HEX:
      return playHexMove(game, move, player);
    default:
      return { success: false, reason: 'Unknown game type' };
  }
}

// =========================================================================
//  5. Guess My Word (20 Questions for IQ Training)
// =========================================================================

export function createIqWordGuessGame() {
  return {
    active: true,
    status: 'playing', // 'playing' | 'guessed' | 'gave_up'
    history: [], // Array of { q: string, a: string }
    currentQuestion: null,
    isGuess: false,
    guessedWord: null,
    questionNumber: 1,
    maxQuestions: 20,
  };
}

export function formatIqWordGuessPrompt(iqGame) {
  const historyText = (iqGame.history && iqGame.history.length > 0)
    ? iqGame.history.map((h, i) => `${i + 1}. Q: ${h.q} -> Answer: ${h.a}`).join('\n')
    : 'None yet (this is Question 1).';

  return `Game: 20 Questions (Word Guessing for IQ Training).
The human is thinking of a secret word (an object, animal, food, place, or concept).
Your goal is to deduce and guess the word within 20 questions!

Questions and YES/NO answers so far:
${historyText}

Current question: ${iqGame.history ? iqGame.history.length + 1 : 1} of ${iqGame.maxQuestions || 20}.

Instructions:
1. Carefully analyze ALL previous questions and their YES/NO answers. Do not contradict them.
2. Ask a strategic YES/NO question that divides the remaining possibilities in half, OR if you are confident, make a direct guess!
3. Format:
   If asking a question: QUESTION: <your yes/no question>
   If guessing the word: GUESS: <word or name>`;
}

export function parseIqBotResponse(text) {
  if (!text) return { question: null, isGuess: false, guessedWord: null };

  let isGuess = false;
  let guessedWord = null;
  let question = null;

  // Check for GUESS: <word>
  const guessMatch = text.match(/\bGUESS:\s*(.+?)(?:\[|\n|$)/i);
  if (guessMatch) {
    isGuess = true;
    guessedWord = guessMatch[1].replace(/^[?!\s.]+|[?!\s.]+$/g, '').trim();
    question = `Is it a ${guessedWord}?`;
    return { question, isGuess, guessedWord };
  }

  // Check for QUESTION: <question>
  const qMatch = text.match(/\bQUESTION:\s*(.+?)(?:\[|\n|$)/i);
  if (qMatch) {
    question = qMatch[1].trim();
  } else {
    // Look for first sentence ending with ?
    const questionMatch = text.match(/([^.!?\n]+?\?)/);
    if (questionMatch) {
      question = questionMatch[1].trim();
    }
  }

  // Check if the question is an explicit guess like "Is it a cat?"
  if (question) {
    const isItMatch = question.match(/^Is it (?:an?|the)?\s*([a-zA-Z\s'-]+)\?/i);
    if (isItMatch) {
      const target = isItMatch[1].trim().toLowerCase();
      const genericCategories = ['living', 'animal', 'food', 'thing', 'object', 'place', 'plant', 'man-made', 'furniture', 'vehicle'];
      if (!genericCategories.some(cat => target.includes(cat))) {
        isGuess = true;
        guessedWord = isItMatch[1].trim();
      }
    }
  }

  return { question: question || null, isGuess, guessedWord };
}

export function getIqFallbackQuestion(iqGame) {
  const history = (iqGame && iqGame.history) ? iqGame.history : [];

  // Search answers helper
  const getAnswer = (keyword) => {
    const item = history.find(h => h.q.toLowerCase().includes(keyword.toLowerCase()));
    return item ? item.a.toLowerCase() : null;
  };

  const livingAns = getAnswer('living');
  const animalAns = getAnswer('animal');
  const manMadeAns = getAnswer('man-made') || getAnswer('man made');
  const insideAns = getAnswer('inside') || getAnswer('house');
  const biggerDogAns = getAnswer('dog');
  const flyAns = getAnswer('fly');
  const electronicAns = getAnswer('electronic');

  // Step 1: Living vs Non-living
  if (!livingAns) {
    return { question: 'Is it a living thing?', isGuess: false };
  }

  // LIVING BRANCH
  if (livingAns.startsWith('y')) {
    if (!animalAns) {
      return { question: 'Is it an animal?', isGuess: false };
    }
    if (animalAns.startsWith('y')) {
      if (!biggerDogAns) {
        return { question: 'Is it bigger than a medium-sized dog?', isGuess: false };
      }
      if (biggerDogAns.startsWith('y')) {
        const wildAns = getAnswer('wild');
        if (!wildAns) return { question: 'Is it a wild animal found in the forest or safari?', isGuess: false };
        if (wildAns.startsWith('y')) return { question: 'Is it an elephant?', isGuess: true, guessedWord: 'elephant' };
        return { question: 'Is it a horse?', isGuess: true, guessedWord: 'horse' };
      } else {
        const petAns = getAnswer('pet');
        if (!petAns) return { question: 'Is it commonly kept as a household pet?', isGuess: false };
        if (petAns.startsWith('y')) {
          const barks = getAnswer('bark');
          if (!barks) return { question: 'Does it bark (like a dog)?', isGuess: false };
          if (barks.startsWith('y')) return { question: 'Is it a dog?', isGuess: true, guessedWord: 'dog' };
          return { question: 'Is it a cat?', isGuess: true, guessedWord: 'cat' };
        }
        if (!flyAns) return { question: 'Can it fly in the air?', isGuess: false };
        if (flyAns.startsWith('y')) return { question: 'Is it a bird?', isGuess: true, guessedWord: 'bird' };
        return { question: 'Is it a fish?', isGuess: true, guessedWord: 'fish' };
      }
    } else {
      // Plant or Food
      const foodAns = getAnswer('food') || getAnswer('eat');
      if (!foodAns) return { question: 'Is it something you can eat or drink?', isGuess: false };
      if (foodAns.startsWith('y')) {
        const fruitAns = getAnswer('fruit');
        if (!fruitAns) return { question: 'Is it a fruit or vegetable?', isGuess: false };
        if (fruitAns.startsWith('y')) return { question: 'Is it an apple?', isGuess: true, guessedWord: 'apple' };
        return { question: 'Is it pizza?', isGuess: true, guessedWord: 'pizza' };
      }
      return { question: 'Is it a tree or flower?', isGuess: false };
    }
  }

  // NON-LIVING BRANCH
  if (!manMadeAns) {
    return { question: 'Is it man-made (an artificial object)?', isGuess: false };
  }

  if (manMadeAns.startsWith('y')) {
    if (!insideAns) {
      return { question: 'Is it commonly found inside a home or building?', isGuess: false };
    }
    if (insideAns.startsWith('y')) {
      if (!electronicAns) {
        return { question: 'Does it use electricity or batteries?', isGuess: false };
      }
      if (electronicAns.startsWith('y')) {
        const screenAns = getAnswer('screen');
        if (!screenAns) return { question: 'Does it have a screen or display?', isGuess: false };
        if (screenAns.startsWith('y')) return { question: 'Is it a smartphone or computer?', isGuess: true, guessedWord: 'smartphone' };
        return { question: 'Is it a refrigerator?', isGuess: true, guessedWord: 'refrigerator' };
      } else {
        const furnitureAns = getAnswer('furniture');
        if (!furnitureAns) return { question: 'Is it a piece of furniture (like a chair or table)?', isGuess: false };
        if (furnitureAns.startsWith('y')) return { question: 'Is it a chair?', isGuess: true, guessedWord: 'chair' };
        return { question: 'Is it a book?', isGuess: true, guessedWord: 'book' };
      }
    } else {
      const vehicleAns = getAnswer('vehicle');
      if (!vehicleAns) return { question: 'Is it a vehicle or used for transportation?', isGuess: false };
      if (vehicleAns.startsWith('y')) return { question: 'Is it a car?', isGuess: true, guessedWord: 'car' };
      return { question: 'Is it a building or structure?', isGuess: false };
    }
  } else {
    // Nature
    const skyAns = getAnswer('sky');
    if (!skyAns) return { question: 'Is it found in the sky (like the sun, moon, star, or cloud)?', isGuess: false };
    if (skyAns.startsWith('y')) return { question: 'Is it the sun?', isGuess: true, guessedWord: 'sun' };
    const waterNature = getAnswer('water');
    if (!waterNature) return { question: 'Is it made of water (like an ocean, lake, or rain)?', isGuess: false };
    if (waterNature.startsWith('y')) return { question: 'Is it the ocean?', isGuess: true, guessedWord: 'ocean' };
    return { question: 'Is it a mountain or rock?', isGuess: false };
  }

  return { question: 'Can you hold it with one hand?', isGuess: false };
}
