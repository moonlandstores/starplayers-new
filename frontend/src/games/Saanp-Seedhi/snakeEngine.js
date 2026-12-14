/** Saanp–Seedhi Battle rules. Pure, deterministic state transitions.
 * The server alone rolls dice in online practice matches. Coins are not money.
 */
export const SNAKE_COLORS = ['blue', 'red', 'green', 'yellow'];
export const CARD_TYPES = ['shield', 'swap', 'drop'];
export const REACTIONS = ['😂', '😬', '👏', '😤'];
export const SNAKE_MAPS = Object.freeze({
  60: {
    ladders: [{from:3,to:14},{from:8,to:20},{from:16,to:33},{from:27,to:40},{from:36,to:50},{from:45,to:56}],
    snakes: [{from:19,to:6},{from:25,to:10},{from:35,to:22},{from:43,to:29},{from:52,to:37},{from:58,to:44}],
  },
  100: {
    ladders: [{from:2,to:19},{from:7,to:28},{from:22,to:41},{from:36,to:55},{from:44,to:67},{from:63,to:81},{from:72,to:93}],
    snakes: [{from:17,to:5},{from:31,to:13},{from:49,to:26},{from:58,to:39},{from:69,to:51},{from:79,to:60},{from:87,to:70},{from:98,to:83}],
  },
});
const cleanName = v => String(v || 'Player').replace(/[<>\r\n]/g, '').trim().slice(0, 20) || 'Player';
export const cloneGame = g => structuredClone(g);
export function validSize(v) { return v === 100 ? 100 : 60; }
export function boardDimensions(size) { return { columns: size === 60 ? 6 : 10, rows: 10 }; }
export function cellCoordinates(n, size) {
  const { columns, rows } = boardDimensions(size);
  if (!Number.isInteger(n) || n < 1 || n > size) throw Error('Tile out of bounds');
  const rowFromBottom = Math.floor((n - 1) / columns);
  const offset = (n - 1) % columns;
  const col = rowFromBottom % 2 === 0 ? offset : columns - 1 - offset;
  return { x: col, y: rows - rowFromBottom - 1 };
}
export function createSnakeGame({ count=2, size=60, exactFinish=false, turnSeconds=12, maxSeconds=180, names=[], now=Date.now() }={}) {
  if (![2,3,4].includes(count)) throw Error('Only 2–4 players');
  if (![60,100].includes(size)) throw Error('Board must be 60 or 100 tiles');
  if (![10,12].includes(turnSeconds)) throw Error('Turn timer must be 10 or 12 seconds');
  const players = SNAKE_COLORS.slice(0,count).map((color,i) => ({
    id: color, color, name: cleanName(names[i] || `Player ${i+1}`), pos:1,
    shields:0, cards:{shield:true,swap:true,drop:true},
  }));
  return {
    size, count, exactFinish:!!exactFinish, turnSeconds, maxSeconds,
    players, currentIndex:0, phase:'ready', cardUsedThisTurn:false, turnNumber:0,
    sixStreak:0, lastDice:null, rolledDice:null, noMove:false, traps:[], moveEffect:null,
    turnDeadline:now+turnSeconds*1000, matchDeadline:now+maxSeconds*1000,
    winnerIds:[], resultReason:null, event:`${players[0].name}’s turn. Roll the dice.`,
  };
}
export function currentPlayer(g) { return g.players[g.currentIndex]; }
export function isSuddenDeath(g) { return g.players.some(p=>p.pos >= (g.size === 60 ? 50 : 85)); }
export function cardEligibility(g,playerId,type,target) {
  if (g.phase !== 'ready') return 'Use a card before rolling the dice.';
  if (currentPlayer(g).id !== playerId) return 'Wait for your turn.';
  if (!CARD_TYPES.includes(type)) return 'Invalid card';
  const p = currentPlayer(g);
  if (!p.cards[type]) return 'You already used this card.';
  if (g.cardUsedThisTurn) return 'Use one card per turn.';
  if (type === 'swap') {
    if (!target || target === p.id || !g.players.some(q=>q.id === target)) return 'Choose a player to swap with.';
  }
  if (type === 'drop') {
    const tile = Number(target);
    const map = SNAKE_MAPS[g.size];
    const forbidden = new Set([...map.snakes,...map.ladders].flatMap(item=>[item.from,item.to]));
    if (!Number.isInteger(tile) || tile <= 1 || tile >= g.size ||
        forbidden.has(tile) || g.players.some(q=>q.pos === tile) || g.traps.some(t=>t.tile===tile))
      return 'Choose an empty tile without a snake or ladder.';
  }
  return null;
}
export function applyCard(g, playerId, type, target) {
  const invalid = cardEligibility(g,playerId,type,target);
  if (invalid) throw Error(invalid);
  const next = cloneGame(g);
  const owner = currentPlayer(next);
  owner.cards[type] = false;
  next.cardUsedThisTurn = true;
  next.moveEffect = null;
  const bonus = isSuddenDeath(next);
  if (type === 'shield') {
    owner.shields += bonus ? 2 : 1;
    next.event = `🛡️ ${owner.name} used a shield${bonus ? ' (double)' : ''}!`;
  } else if (type === 'swap') {
    const opponent = next.players.find(p=>p.id===target);
    const old = owner.pos;
    owner.pos = opponent.pos;
    opponent.pos = old;
    next.event = `🔄 ${owner.name} swapped places with ${opponent.name}!`;
  } else {
    const tile=Number(target);
    const drop=bonus ? 12 : 6;
    next.traps.push({tile,ownerId:owner.id,drop,expiresTurn:next.turnNumber + next.count*2});
    next.event = `🐍 ${owner.name} set a trap on tile ${tile}. It sends players back ${drop} spaces!`;
  }
  return next;
}
export function moveSteps(g, dice) {
  if (!Number.isInteger(dice) || dice < 1 || dice > 6) throw Error('Dice must be 1–6');
  const start=currentPlayer(g).pos;
  if (g.exactFinish && start+dice > g.size) return [];
  const end=Math.min(g.size,start+dice);
  return Array.from({length:end-start},(_,i)=>start+i+1);
}
export function beginDice(g,dice) {
  if (g.phase !== 'ready' && g.phase !== 'rolling') throw Error('Cannot roll now');
  if (!Number.isInteger(dice) || dice<1 || dice>6) throw Error('Invalid dice');
  const next = cloneGame(g);
  next.lastDice=dice;
  next.rolledDice=dice;
  next.moveEffect=null;
  next.sixStreak = dice===6 ? next.sixStreak+1 : 0;
  if (next.sixStreak >= 3) {
    next.phase='resolving';
    next.event='🎲 Three sixes in a row! This turn ends without a move.';
    return {game:next,steps:[],tripleSix:true};
  }
  const steps = moveSteps(next,dice);
  next.noMove = !steps.length;
  next.phase='moving';
  next.event=`${currentPlayer(next).name} rolled a ${dice}`;
  if (!steps.length) next.event='You need an exact roll to finish. Stay on this tile.';
  return {game:next,steps,tripleSix:false};
}
export function stepTo(g,tile) {
  if (g.phase !== 'moving') throw Error('Not moving');
  if (!Number.isInteger(tile) || tile<1 || tile>g.size) throw Error('Invalid move tile');
  const next=cloneGame(g);
  next.players[next.currentIndex].pos=tile;
  return next;
}
export function resolveLanding(g) {
  if (g.phase !== 'moving') throw Error('Cannot resolve this phase');
  const next=cloneGame(g);
  const p=currentPlayer(next);
  if (next.noMove) {
    next.phase='resolving';next.moveEffect=null;
    next.event=`${p.name} needs a lower roll to finish`;
    return next;
  }
  const tile=p.pos;
  const map=SNAKE_MAPS[next.size];
  const trap=next.traps.find(t=>t.tile===tile && t.ownerId!==p.id);
  const snake=map.snakes.find(s=>s.from===tile);
  const ladder=map.ladders.find(l=>l.from===tile);
  const effect=trap || snake;
  if (effect) {
    if (trap) next.traps=next.traps.filter(t=>t!==trap);
    if (p.shields>0) {
      p.shields--;
      next.moveEffect={kind:'blocked',from:tile,to:tile};
      next.event=`🛡️ ${p.name} was protected by a shield!`;
    } else {
      const destination=trap ? Math.max(1,tile-trap.drop) : snake.to;
      p.pos=destination;
      next.moveEffect={kind:trap?'trap':'snake',from:tile,to:destination};
      next.event=`🐍 ${p.name} fell from tile ${tile} to ${destination}!`;
    }
  } else if (ladder) {
    p.pos=ladder.to;
    next.moveEffect={kind:'ladder',from:tile,to:ladder.to};
    next.event=`🪜 ${p.name} climbed from tile ${tile} to ${ladder.to}!`;
  } else {
    next.moveEffect=null;
    next.event=`${p.name} is on tile ${p.pos}`;
  }
  next.phase='resolving';
  if (p.pos>=next.size) {
    next.winnerIds=[p.id];
    next.resultReason='finish';
    next.phase='finished';
    next.event=`🏆 ${p.name} wins!`;
  }
  return next;
}
export function nextTurn(g, now=Date.now(), {forfeit=false}={}) {
  const next=cloneGame(g);
  if (next.phase==='finished') return next;
  const previous=currentPlayer(next);
  if (next.rolledDice===6 && !forfeit && next.sixStreak<3) {
    next.phase='ready';
    next.rolledDice=null;next.noMove=false;
    next.moveEffect=null;
    next.turnDeadline=now+next.turnSeconds*1000;
    next.event=`🎲 ${previous.name} rolled a six and gets another turn!`;
    return next;
  }
  next.currentIndex=(next.currentIndex+1)%next.players.length;
  next.phase='ready';
  next.rolledDice=null;next.noMove=false;
  next.sixStreak=0;
  next.cardUsedThisTurn=false;
  next.moveEffect=null;
  next.turnNumber++;
  next.traps=next.traps.filter(t=>t.expiresTurn > next.turnNumber);
  next.turnDeadline=now+next.turnSeconds*1000;
  next.event=`${currentPlayer(next).name}’s turn`;
  return next;
}
export function matchRanks(g) {
  return [...g.players].sort((a,b)=>b.pos-a.pos).map((p,i,arr)=>({
    ...p,rank:1+arr.filter(q=>q.pos>p.pos).length,
  }));
}
export function expireMatch(g) {
  if (g.phase==='finished') return g;
  const next=cloneGame(g);
  const max=Math.max(...next.players.map(p=>p.pos));
  next.winnerIds=next.players.filter(p=>p.pos===max).map(p=>p.id);
  next.resultReason=next.winnerIds.length===1?'time':'tie';
  next.phase='finished';
  next.event=next.winnerIds.length===1
    ? `⏱️ Time is up. ${next.players.find(p=>p.id===next.winnerIds[0]).name} wins!`
    : '⏱️ Draw! The leaders finished on the same tile.';
  return next;
}
export function chooseBotCard(g) {
  if (g.phase!=='ready' || g.cardUsedThisTurn) return null;
  const p=currentPlayer(g);
  const rivals=g.players.filter(q=>q.id!==p.id);
  const farthest=[...rivals].sort((a,b)=>b.pos-a.pos)[0];
  if (p.cards.swap && farthest.pos>p.pos+13) return {type:'swap',target:farthest.id};
  const snakes=SNAKE_MAPS[g.size].snakes;
  if (p.cards.shield && !p.shields && snakes.some(s=>s.from>p.pos && s.from<=p.pos+6)) return {type:'shield'};
  if (p.cards.drop && farthest.pos>9) {
    const target=Array.from({length:5},(_,i)=>farthest.pos+2+i).find(tile=>!cardEligibility(g,p.id,'drop',tile));
    if (target) return {type:'drop',target};
  }
  return null;
}
