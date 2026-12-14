'use strict';
const {randomUUID}=require('node:crypto');
const fail=(status,message)=>Object.assign(Error(message),{status});
const path=id=>'testWithdrawals/'+id;
function routes({app,store,wrap,aut,staffAuth,adm,rate,audit,cashEnabled=false}){
 cashWithdrawalRoutes({app,store,wrap,aut,staffAuth,adm,rate,audit,cashEnabled});
 app.get('/api/practice/withdrawals',aut,wrap(async(req,res)=>res.json(await store.list('testWithdrawals',{field:'playerId',value:req.player.id,limit:100,sort:'at'}))));
 app.post('/api/practice/withdrawals',aut,rate(10,60000),wrap(async(req,res)=>{const {amount,requestId}=req.body;if(!Number.isSafeInteger(amount)||amount<1||amount>100000||typeof requestId!=='string'||!/^[a-f0-9-]{36}$/i.test(requestId))throw fail(400,'Invalid sample request');const id=requestId;const result=await store.tx(async t=>{const prior=await t.get(path(id));if(prior){if(prior.playerId!==req.player.id||prior.amount!==amount)throw fail(409,'Request ID already used');return prior;}const row={id,playerId:req.player.id,amount,state:'pending',at:Date.now(),account:'Sample account • 3456'};t.set(path(id),row);return row;});res.json(result);}));
 app.post('/api/admin/withdrawal',staffAuth,adm,rate(40,60000),wrap(async(req,res)=>{const {id,decision}=req.body;const reason=typeof req.body.reason==='string'?req.body.reason.trim().slice(0,200):'';if(typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id)||!['approved','rejected'].includes(decision)||(decision==='rejected'&&!reason))throw fail(400,'Select decision and provide rejection reason');const result=await store.tx(async t=>{const d=await t.get(path(id));if(!d)throw fail(404,'Sample request not found');if(d.debitOnApproval||d.debitedAtSubmit)throw fail(409,'Use withdrawal review');if(d.playerId===req.player.id)throw fail(403,'Another admin must review your own request');if(d.state!=='pending'){if(d.state===decision)return d;throw fail(409,'Decision already recorded');}const row={...d,state:decision,reason:decision==='rejected'?reason:'',reviewedAt:Date.now(),reviewedBy:req.player.id};t.set(path(id),row);audit(t,req.player.id,'sample_withdrawal_'+decision,{target:id,reason:row.reason});return row;});res.json(result);}));
}
module.exports={routes};

function cashWithdrawalRoutes({app,store,wrap,aut,staffAuth,adm,rate,audit,cashEnabled}) {
  const {cashWalletPath,balancePath,balanceOf} = require('./game-wallet');
  const collection=cashEnabled?'cashWithdrawals':'testWithdrawals';
  const banks=cashEnabled?'cashWithdrawalBanks':'reviewWithdrawalBanks';
  const walletPath=cashEnabled?cashWalletPath:balancePath;
  const {cashAmount} = require('./access-pass');
  const valid = id => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id);
  app.get('/api/cash/withdrawals',aut,wrap(async(req,res)=>{
    res.set('Cache-Control','no-store');
    const uid = req.player.id;
    try {
      const rows = await store.list(collection,{field:'playerId',value:uid,sort:'at',limit:100});
      return res.json(rows);
    } catch (error) {
      if (!/index/i.test(error.message) || ![9,'9','failed-precondition'].includes(error.code)) throw error;
    }
    // Older deployments can lack the compound playerId/at index.
    let cursor = null, latest = [];
    do {
      const page = await store.page(collection,cursor,'playerId',uid);
      latest = latest.concat(page.rows).sort((a,b)=>b.at-a.at || a.id.localeCompare(b.id)).slice(0,100);
      cursor = page.next;
    } while (cursor);
    res.json(latest);
  }));
  app.post('/api/cash/withdrawals', aut, rate(10,60000), wrap(async(req,res)=>{
    const {requestId:id,amount,accountNumber,ifsc} = req.body || {};
    const holder=String(req.body.accountHolder||'').trim();
    if (holder.length<2||holder.length>100||!valid(id) || !Number.isSafeInteger(amount) || amount<1 || amount>100000 ||
        typeof accountNumber!=='string' || !/^\d{9,18}$/.test(accountNumber) || req.body.confirmAccountNumber!==accountNumber ||
        typeof ifsc!=='string' || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc))
      throw fail(400,'Invalid withdrawal or bank account');
    const uid=req.player.id, path=collection+'/'+id;
    const row=await store.tx(async t=>{
      const [prior,bank]=await Promise.all([t.get(path),t.get(banks+'/'+id)]);
      if(prior) {
        if(prior.playerId!==uid || prior.amount!==amount || bank?.accountNumber!==accountNumber || bank?.ifsc!==ifsc || bank?.accountHolder!==holder)
          throw fail(409,'Request ID already used');
        return prior;
      }
      const wp=walletPath(uid);
      const wallet=await t.get(wp), paise=amount*100, at=Date.now();
      if(cashEnabled){
        const cashPaise=cashAmount(wallet,'cashPaise',-paise);
        t.set(wp,{...wallet,cashPaise,heldPaise:cashAmount(wallet,'heldPaise',paise)});
        t.set(wp+'/ledger/hold:'+id,{kind:'withdrawal_hold',deltaPaise:-paise,balanceAfterPaise:cashPaise,at});
      }else{
        const remaining=Math.round(balanceOf(wallet)*100)-paise;
        if(!Number.isSafeInteger(remaining)||remaining<0) throw fail(409,'Insufficient wallet balance');
        t.set(wp,{...wallet,coins:remaining/100});
      }
      const row={id,playerId:uid,debitedAtSubmit:true,last4:accountNumber.slice(-4),amount,state:'pending',at:Date.now()};
      t.set(banks+'/'+id,{playerId:uid,accountNumber,ifsc,accountHolder:holder});
      t.set(path,row);
      return row;
    });
    res.json(row);
  }));
  app.post('/api/admin/cash-withdrawal',staffAuth,adm,rate(40,60000),wrap(async(req,res)=>{
    const {id,decision}=req.body || {};
    const reason=typeof req.body.reason==='string'?req.body.reason.trim().slice(0,200):'';
    const reference=String(req.body.reference||'').trim().toUpperCase();

    if(!valid(id)||!['processing','approved','rejected'].includes(decision)||(decision==='rejected'&&!reason))
      throw fail(400,'Invalid decision');
    res.json(await store.tx(async t=>{
      const path=collection+'/'+id, row=await t.get(path);
      if(!row) throw fail(404,'Withdrawal not found');
      if(row.playerId===req.player.id) throw fail(403,'Another admin must review');
      if(row.state==='processing' && row.claimedBy!==req.player.id) throw fail(409,'Already assigned to another reviewer');
      if(row.state===decision) return row;
      if(decision==='processing' && row.state==='pending'){
        const claimed={...row,state:'processing',claimedBy:req.player.id,claimedAt:Date.now()};
        t.set(path,claimed);
        audit(t,req.player.id,'cash_withdrawal_claim',{target:id});
        return claimed;
      }
      if(decision==='approved' && row.state!=='processing') throw fail(409,'Claim before sending');
      if(!['pending','processing'].includes(row.state)) throw fail(409,'Decision already recorded');
      const wp=walletPath(row.playerId), paise=row.amount*100, at=Date.now();
      if(row.debitOnApproval){
        if(decision==='approved'){
          const wallet=await t.get(wp);
          if(cashEnabled){
            const cashPaise=cashAmount(wallet,'cashPaise',-paise);
            t.set(wp,{...wallet,cashPaise});
            t.set(wp+'/ledger/withdrawal:'+id,{kind:'withdrawal_approved',deltaPaise:-paise,balanceAfterPaise:cashPaise,at});
          }else{
            const coins=Math.round(balanceOf(wallet)*100)-paise;
            if(!Number.isSafeInteger(coins)||coins<0)throw fail(409,'Available wallet balance is too low');
            t.set(wp,{...wallet,coins:coins/100});
          }
        }
      }else if(cashEnabled){
        // Earlier cash requests already moved their stake into heldPaise at submission.
        if(decision==='approved'&&!/^[A-Z0-9-]{6,40}$/.test(reference)) throw fail(400,'Enter bank transfer reference');
        const wallet=await t.get(wp), released=decision==='rejected'?paise:0;
        const cashPaise=cashAmount(wallet,'cashPaise',released);
        t.set(wp,{...wallet,cashPaise,heldPaise:cashAmount(wallet,'heldPaise',-paise)});
        t.set(wp+'/ledger/withdrawal:'+id,{kind:'withdrawal_'+decision,deltaPaise:released,heldDeltaPaise:-paise,balanceAfterPaise:cashPaise,at});
      }else if(row.debitedAtSubmit){
        if(decision==='approved'&&!/^[A-Z0-9-]{6,40}$/.test(reference)) throw fail(400,'Enter transfer reference');
        if(decision==='rejected'){
          const wallet=await t.get(wp);
          t.set(wp,{...wallet,coins:(Math.round(balanceOf(wallet)*100)+paise)/100});
        }
      }else throw fail(409,'Use sample request review');
      const receipt={...row,state:decision,reference:!row.debitOnApproval&&decision==='approved'?reference:'',reason:decision==='rejected'?reason:'',reviewedBy:req.player.id,reviewedAt:at};
      t.set(path,receipt);
      audit(t,req.player.id,'cash_withdrawal_'+decision,{target:id,amount:row.amount});
      return receipt;
    }));
  }));
}
