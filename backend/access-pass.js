'use strict';
const crypto = require('node:crypto');
const {attemptPath,linkAttempt}=require('./deposit-attempts');
const {balancePath,balanceOf}=require('./game-wallet');
const {unlockSettings}=require('./unlock-settings');
const fail = (status, message) => Object.assign(Error(message), {status});

function hasAccess(user, local) {
  if (user?.accessPolicy === 2) return Boolean(user.accessGrant);
  return Boolean(user?.accessGrant || (local ? user?.freeGameUnlocked : user?.activated));
}

function accessRoutes({app,store,auth,wrap,rate,local}) {
  const route = (name,fn) => app.post('/api/access/' + name,wrap(auth),rate(30,60000),wrap(async(req,res)=>{
    const path = 'players/' + req.player.id;
    const user = await store.get(path);
    if (!user?.password || user.archived || user.suspended) throw fail(403,'Account unavailable.');
    return res.json(await fn(user,path,req.body || {}));
  }));
  const useWallet=()=>{throw fail(410,'Submit your UTR in Wallet → Deposit for admin approval.');};
  route('order',useWallet);
  route('verify',useWallet);
}
module.exports = {hasAccess,accessRoutes};
// Submitted UTRs are pending until a staff member verifies the bank receipt.
const {cashWalletPath} = require('./game-wallet');
function cashAmount(account, key, delta) {
  const old = account?.[key] ?? 0;
  const value = old + delta;
  if (!Number.isSafeInteger(old) || old < 0 || !Number.isSafeInteger(value) || value < 0)
    throw fail(409, 'Insufficient funds or invalid wallet balance');
  return value;
}
function cashDepositRoutes({app, store, wrap, auth, rate}) {
  app.get('/api/cash/deposits',wrap(auth),wrap(async(req,res)=>{
    const [requests,payment]=await Promise.all([store.list('cashDeposits',{field:'playerId',value:req.player.id,sort:'at',limit:100}),store.get('settings/testPayment')]);
    res.set('Cache-Control','no-store');
    res.json({requests,payment:payment?{holder:payment.holder,alias:payment.alias,enabled:payment.enabled,scannerImage:payment.scannerImage||''}:null});
  }));
  app.post('/api/cash/deposits', wrap(auth), rate(20,60000), wrap(async (req,res) => {
    const {amount, utr} = req.body || {};
    if (!Number.isSafeInteger(amount) || amount < 200 || !Number.isSafeInteger(amount*100) ||
        typeof utr !== 'string' || !/^\d{12}$/.test(utr)) throw fail(400,'Enter amount and 12-digit UTR');
    const id = 'UPI-' + utr;
    const path = 'cashDeposits/' + id;
    const playerId = req.player.id;
    const row = await store.tx(async t => {
      const old = await t.get(path);
      if (old) {
        if (old.playerId !== playerId || old.amount !== amount) throw fail(409,'UTR already submitted');
        return old;
      }
      const ap=attemptPath(playerId,true);
      const [payment,attempt] = await Promise.all([t.get('settings/testPayment'),t.get(ap)]);
      if (payment?.enabled === false) throw fail(409,'Deposits paused');
      if(req.body.payee && req.body.payee!==payment?.alias)throw fail(409,'Payment destination changed. Contact admin with your reference.');
      const row = {id, playerId, amount, utr,holder:payment?.holder||'',alias:payment?.alias||'', state:'pending', at:Date.now()};
      t.set(path,row);
      linkAttempt(t,ap,attempt,amount,payment?.alias||'',req.body.attemptId,id);
      return row;
    });
    res.json(row);
  }));
}
async function reviewDeposit(t, id, actor, decision, reason) {
  const path = 'cashDeposits/' + id;
  const d = await t.get(path);
  if (!d) throw fail(404,'Deposit not found');
  if (actor === d.playerId) throw fail(403,'Another admin must review');
  if (d.state === decision) return d;
  if (d.state !== 'pending') throw fail(409,'Decision already recorded');
  const row = {...d,state:decision,reviewedAt:Date.now(),reviewedBy:actor,reason};
  if (decision === 'approved') {
    const uid = d.playerId, wp = cashWalletPath(uid);
    const [u,wallet,settings] = await Promise.all([t.get('players/'+uid),t.get(wp),t.get('settings/practice')]);
    if (!u?.password || u.suspended || u.archived) throw fail(409,'Player unavailable');
    const config=unlockSettings(settings);
    const qualifies=d.amount>=config.minimum;
    const refId = qualifies && !u.firstCashDeposit && config.referrals && u.referrerId !== uid && u.referrerId;
    const ref = refId && await t.get('players/'+refId);
    const eligible=!!(ref?.password && !ref.archived && !ref.suspended);
    const bonus=eligible?config.inviteeReward*100:0,referrerBonus=eligible?config.referrerReward*100:0;
    const refWallet = referrerBonus ? await t.get(cashWalletPath(refId)) : null;
    const amountPaise = d.amount * 100;
    const cashPaise = cashAmount(wallet,'cashPaise',amountPaise);
    t.set(wp,{...wallet,cashPaise,bonusPaise:cashAmount(wallet,'bonusPaise',bonus)});
    t.set(wp+'/ledger/deposit:'+id,{kind:'deposit',deltaPaise:amountPaise,balanceAfterPaise:cashPaise,at:row.reviewedAt});
    if(bonus)t.set(wp+'/ledger/bonus:'+id,{kind:'referral',bonusDeltaPaise:bonus,at:row.reviewedAt});
    if (referrerBonus) {
      const rp = cashWalletPath(refId);
      t.set(rp,{...refWallet,cashPaise:cashAmount(refWallet,'cashPaise',0),bonusPaise:cashAmount(refWallet,'bonusPaise',referrerBonus)});
      t.set(rp+'/ledger/bonus:'+id,{kind:'referral',bonusDeltaPaise:referrerBonus,at:row.reviewedAt});
    }
    t.set('players/'+uid,{...u,...(qualifies?{firstCashDeposit:u.firstCashDeposit || id,accessGrant:'deposit',activated:true,freeGameUnlocked:true}:{})});
    row.bonusPaise = bonus;
    row.referrerBonusPaise=referrerBonus;
  }
  t.set(path,row);
  return row;
}
Object.assign(module.exports,{cashDepositRoutes,reviewDeposit,cashAmount});
