/** Standard, fair, 15×15 Ludo rules. No hidden handicaps or manipulated dice. */
export const COLOR_ORDER = ['red', 'green', 'yellow', 'blue'];
export const COLORS_BY_COUNT = {
  2: ['green', 'blue'],
  3: ['red', 'green', 'blue'],
  4: ['red', 'green', 'yellow', 'blue'],
};
export const START_OFFSETS = { red: 0, green: 13, yellow: 26, blue: 39 };
export const SAFE_SQUARES = [0, 8, 13, 21, 26, 34, 39, 47];
export const FINISH_POSITION = 56;
export const PLATFORM_FEE_PERCENT = 10; // Disclosed demo example, NOT a rigged win probability.

export function createPawns(colors) {
  return colors.flatMap(color => Array.from({ length: 4 }, (_, index) => ({
    id: `${color}_${index}`, color, index, pos: -1,
  })));
}

export function canMove(pawn, dice) {
  if (!pawn || !Number.isInteger(dice) || dice < 1 || dice > 6) return false;
  if (pawn.pos === -1) return dice === 6;
  return pawn.pos >= 0 && pawn.pos < FINISH_POSITION && pawn.pos + dice <= FINISH_POSITION;
}

export function getGlobalPos(color, pos) {
  if (!(color in START_OFFSETS) || pos < 0 || pos > 50) return null;
  return (START_OFFSETS[color] + pos) % 52;
}

export function legalPawns(pawns, color, dice) {
  return pawns.filter(p => p.color === color && canMove(p, dice));
}

export function projectedMove(pawns, pawnId, dice) {
  const selected = pawns.find(p => p.id === pawnId);
  if (!canMove(selected, dice)) return null;
  const to = selected.pos === -1 ? 0 : selected.pos + dice;
  const global = getGlobalPos(selected.color, to);
  const capturedIds = global != null && !SAFE_SQUARES.includes(global)
    ? pawns.filter(p => p.color !== selected.color &&
        getGlobalPos(p.color, p.pos) === global).map(p => p.id)
    : [];
  return {
    pawnId, color: selected.color, from: selected.pos, to,
    capturedIds, reachedHome: to === FINISH_POSITION,
    safe: global != null && SAFE_SQUARES.includes(global),
    onHomeStretch: to >= 51,
  };
}

export function completeMove(pawns, move) {
  if (!move) return pawns;
  const captured = new Set(move.capturedIds);
  return pawns.map(p => p.id === move.pawnId ? { ...p, pos: move.to }
    : captured.has(p.id) ? { ...p, pos: -1 } : p);
}

export function isWinner(pawns, color) {
  const mine = pawns.filter(p => p.color === color);
  return mine.length === 4 && mine.every(p => p.pos === FINISH_POSITION);
}

export function nextColor(colors, current) {
  const ix = colors.indexOf(current);
  if (ix < 0) return colors[0];
  return colors[(ix + 1) % colors.length];
}

export function demoPayout(entryFee, playerCount, feePercent = PLATFORM_FEE_PERCENT) {
  const pot = Math.round(entryFee * playerCount);
  const fee = Math.round(pot * feePercent / 100);
  return { pot, fee, prize: pot - fee };
}

/** Bot chooses a strategic move; dice still use exactly the same random roll rules. */
export function chooseBotPawn(pawns, color, dice, random = Math.random) {
  const options = legalPawns(pawns, color, dice);
  if (!options.length) return null;
  return options.map(p => {
    const out = projectedMove(pawns, p.id, dice);
    let score = random() * 18; // Variation without rigging dice or outcomes.
    if (out.capturedIds.length) score += 90 + out.capturedIds.length * 20;
    if (out.reachedHome) score += 85;
    if (p.pos === -1) score += 32;
    if (out.safe) score += 11;
    if (out.onHomeStretch) score += 25;
    score += Math.max(0, p.pos) * 0.22;
    return { p, score };
  }).sort((a, b) => b.score - a.score)[0].p;
}

/** Unbiased integer 1..6 from a secure browser source when available. */
export function firstPlayerName(name) {
  return String(name || '').trim().split(/\s+/)[0].slice(0,20) || 'Player';
}

// Hard practice AI: evaluate capture, safety, escape and future enemy reach.
// Never changes dice, probabilities, or legal moves.
export function chooseHardBotPawn(pawns, color, dice) {
  function danger(board, pawn) {
    const g = getGlobalPos(pawn.color, pawn.pos);
    if (g == null || SAFE_SQUARES.includes(g)) return 0;
    return board.filter(x => x.color !== color && x.pos >= 0 && x.pos < 51)
      .reduce((risk,x) => {
        const distance = (g - getGlobalPos(x.color,x.pos) + 52) % 52;
        return risk + (distance >= 1 && distance <= 6 && x.pos + distance <= 50 ? 1 : 0);
      },0);
  }
  return legalPawns(pawns,color,dice).map(p => {
    const m = projectedMove(pawns,p.id,dice);
    const next = completeMove(pawns,m);
    const moved = next.find(x=>x.id===p.id);
    const captured = pawns.filter(x=>m.capturedIds.includes(x.id));
    const score = captured.reduce((s,x)=>s+85+Math.max(0,x.pos)*1.6,0)
      + (m.reachedHome ? 105 : 0) + (m.onHomeStretch ? 22 : 0)
      + (p.pos === -1 ? 25 : dice*2) + (m.safe ? 18 : 0)
      + danger(pawns,p)*18 - danger(next,moved)*(25+Math.max(0,m.to)*0.65)
      + Math.max(0,m.to)*0.18;
    return {p,score};
  }).sort((a,b)=>b.score-a.score || a.p.index-b.p.index)[0]?.p || null;
}

// Public, fixed pacing and difficulty rules for all free practice matches.
export const LUDO_HUMAN_MS = 15000;
export const LUDO_BOT_ROLL_MS = 2000;
export const LUDO_BOT_SELECT_MS = 3000;
export const LUDO_SINGLE_MS = 500;
export const LUDO_OPENING_MOVES = 8;
export function ludoActionDelay(phase, computer, single = false) {
  return computer ? (phase === 'select' ? LUDO_BOT_SELECT_MS : LUDO_BOT_ROLL_MS)
    : single ? LUDO_SINGLE_MS : LUDO_HUMAN_MS;
}
export function chooseProgressiveBotPawn(pawns, color, dice, completedMoves = 0) {
  return completedMoves < LUDO_OPENING_MOVES
    ? chooseBotPawn(pawns, color, dice)
    : chooseHardBotPawn(pawns, color, dice);
}

export function fairRoll() {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const pool = new Uint32Array(1);
    const limit = Math.floor(4294967296 / 6) * 6;
    do { globalThis.crypto.getRandomValues(pool); } while (pool[0] >= limit);
    return (pool[0] % 6) + 1;
  }
  return Math.floor(Math.random() * 6) + 1;
}

// A departed free-play seat uses ordinary legal moves, prioritizing captures.
export function chooseCaptureFirstPawn(pawns,color,dice){
 const options=legalPawns(pawns,color,dice);
 const captures=options.filter(p=>projectedMove(pawns,p.id,dice)?.capturedIds.length);
 return captures.length?captures.sort((a,b)=>projectedMove(pawns,b.id,dice).capturedIds.length-projectedMove(pawns,a.id,dice).capturedIds.length)[0]:chooseBotPawn(pawns,color,dice);
}
