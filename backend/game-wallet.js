'use strict';
// Play-only balance. Withdrawals never debit this store.
const START_COINS=0;
const unlocked=u=>u?.freeGameUnlocked===true;
const balancePath=id=>`matkaSimulation/${id}`; // Preserve existing local Matka balances and refunds.
const balanceOf=v=>v?.coins??START_COINS;
const fail=(status,message)=>Object.assign(Error(message),{status});
function gameWalletRoutes({app,store,wrap,auth,rate,enabled}){

 const aut=wrap(auth);
 app.get('/api/game-wallet',aut,wrap(async(req,res)=>res.json({coins:balanceOf(await store.get(balancePath(req.player.id)))})));
 app.post('/api/game-wallet/change',aut,rate(240,60000),wrap(async(req,res)=>{
  const {delta,requestId,game='unknown'}=req.body||{};if(!['ludo','aviator','snake','unknown'].includes(game))throw fail(400,'Invalid game label');const id=req.player.id;
  if(!Number.isFinite(delta)||Math.abs(delta)>1000000||Math.abs(delta*100-Math.round(delta*100))>0.000001||typeof requestId!=='string'||! /^[a-f0-9-]{36}$/i.test(requestId))throw fail(400,'Invalid local coin adjustment');
  const coins=await store.tx(async t=>{
   const u=await t.get(`players/${id}`);if(!(unlocked(u)||(!enabled&&u.activated&&u.accessPolicy!==2))||u.suspended||u.archived)throw fail(403,'Complete activation to unlock games');
   const account=await t.get(balancePath(id)),op=`localGameOps/${id}_${requestId}`,old=await t.get(op);
   if(old){if(old.delta!==delta||(old.game||'unknown')!==game)throw fail(409,'Request ID already used');return balanceOf(account);}
   const next=Math.round((balanceOf(account)+delta)*100)/100;
   if(next<0||next>1e12)throw fail(409,'Insufficient playable balance or balance limit reached');
   t.set(balancePath(id),{coins:next});t.set(op,{playerId:id,game,delta,at:Date.now()});return next;
  });res.json({coins});
 }));
}
module.exports={gameWalletRoutes,balancePath,balanceOf,START_COINS,unlocked};

// Real-money records use integer paise. The existing HTTP routes above only
// address practice coins. Never seed a cash account from practice balances.
const games = new Set(['aviator', 'ludo', 'snake', 'patang']);
function checkId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    throw fail(400, 'Invalid wallet record ID');
  }
}
function cashWalletPath(playerId) {
  checkId(playerId);
  return 'cashWallets/' + playerId;
}
function betPaths({playerId, game, betId}) {
  const wallet = cashWalletPath(playerId);
  checkId(betId);
  if (!games.has(game)) throw fail(400, 'Invalid wallet game');
  const key = game + ':' + betId;
  return {wallet, bet: wallet + '/bets/' + key, ledger: wallet + '/ledger/' + key};
}
function checkPaise(amount) {
  if (!Number.isSafeInteger(amount) || amount < 0) throw fail(400, 'Invalid paise amount');
}
function currentCash(account) {
  if (!account) return 0;
  checkPaise(account.cashPaise);
  return account.cashPaise;
}

// Call inside the game server's transaction after checking login, ownership,
// eligibility and the round window. Use a stable betId per round and panel
// (or match entry). On reconnect reuse it. Read game state before wallet writes.
async function debitGameEntry(tx, entry) {
  const {playerId, game, betId, roundId, stakePaise, autoTargetHundredths = null} = entry;
  const paths = betPaths(entry);
  checkId(roundId);
  checkPaise(stakePaise);
  if (!stakePaise) throw fail(400, 'Stake must be positive');
  if (autoTargetHundredths !== null && (!['aviator','patang'].includes(game) ||
      !Number.isSafeInteger(autoTargetHundredths) || autoTargetHundredths <= 100)) {
    throw fail(400, 'Invalid auto cash-out target');
  }
  const prior = await tx.get(paths.bet);
  if (prior) {
    if (prior.roundId !== roundId || prior.stakePaise !== stakePaise ||
        prior.autoTargetHundredths !== autoTargetHundredths) throw fail(409, 'Bet ID already used');
    return prior.entryReceipt;
  }
  const account = await tx.get(paths.wallet);
  const balance = currentCash(account);
  if (balance < stakePaise) throw fail(409, 'Insufficient cash balance');
  const cashPaise = balance - stakePaise;
  const receipt = {playerId, game, betId, roundId, kind: 'stake',feePercent:entry.feePercent||0, deltaPaise: -stakePaise,
    balanceAfterPaise: cashPaise, at: Date.now()};
  tx.set(paths.wallet, {...account, cashPaise});
  tx.set(paths.bet, {playerId, game, betId, roundId, stakePaise, autoTargetHundredths,
    feePercent:entry.feePercent||0,status: 'active', entryReceipt: receipt});
  tx.set(paths.ledger + ':entry', receipt);
  return receipt;
}

// Caller determines the outcome from authoritative game state in the same
// transaction. Aviator accepts the server multiplier in hundredths (200 = 2x).
async function settleGameEntry(tx, result) {
  const {kind, multiplierHundredths, prizePaise} = result;
  const paths = betPaths(result);
  if (!['payout', 'refund', 'loss'].includes(kind)) throw fail(400, 'Invalid settlement');
  const bet = await tx.get(paths.bet);
  if (!bet) throw fail(404, 'Bet not found');
  if (bet.status !== 'active') {
    if (bet.settlementReceipt?.kind === kind) return bet.settlementReceipt;
    throw fail(409, 'Bet already settled');
  }
  let credit = 0;
  if (kind === 'refund') credit = bet.stakePaise;
  if (kind === 'payout') {
    if (['aviator','patang'].includes(bet.game)) {
      if (!Number.isSafeInteger(multiplierHundredths) || multiplierHundredths < 100) {
        throw fail(400, 'Invalid accepted multiplier');
      }
      // Round a fractional paisa down once, using integer arithmetic.
      credit = Number(BigInt(bet.stakePaise) * BigInt(multiplierHundredths) / 100n);
    } else {
      credit = prizePaise;
    }
    checkPaise(credit);
  }
  const account = await tx.get(paths.wallet);
  const feePaise = kind==='payout' && ['patang','aviator'].includes(bet.game)
    ? Number(BigInt(Math.max(0,credit-bet.stakePaise))*BigInt(bet.feePercent||0)/100n) : 0;
  credit-=feePaise;
  const cashPaise = currentCash(account) + credit;
  checkPaise(cashPaise);
  const receipt = {playerId: bet.playerId, game: bet.game, betId: bet.betId, roundId: bet.roundId,
    kind, feePaise, deltaPaise: credit, balanceAfterPaise: cashPaise, at: Date.now()};
  if (kind === 'payout' && ['aviator','patang'].includes(bet.game)) receipt.multiplierHundredths = multiplierHundredths;
  if (credit) tx.set(paths.wallet, {...account, cashPaise});
  const status = {payout: 'paid', refund: 'refunded', loss: 'lost'}[kind];
  tx.set(paths.bet, {...bet, status, settlementReceipt: receipt});
  tx.set(paths.ledger + ':settlement', receipt);
  return receipt;
}

Object.assign(module.exports, {cashWalletPath, debitGameEntry, settleGameEntry});
