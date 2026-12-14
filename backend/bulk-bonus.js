'use strict';
const {balancePath,balanceOf}=require('./game-wallet');
const {isOwner}=require('./owner-auth');
const fail=(status,message)=>Object.assign(Error(message),{status});
const eligible=(u,role)=>!!u.password&&!u.suspended&&!u.archived&&role(u)==='player'&&typeof u.id==='string'&&u.id===u.docId&&/^(?:[1-9]\d{6}|PLY[A-F0-9]{16})$/.test(u.id);
function routes({app,store,wrap,staffAuth,adm,superOnly,rate,localReset,role,audit}){
 if(!localReset)return;
 app.get('/api/admin/bulk-bonus',staffAuth,adm,superOnly,wrap(async(req,res)=>{
  const players=await store.list('players',{limit:Number.MAX_SAFE_INTEGER});
  const campaigns=await store.list('localBonusCampaigns',{limit:50,sort:'at'});
  res.json({eligible:players.filter(u=>eligible(u,role)).length,campaigns});
 }));
 app.post('/api/admin/bulk-bonus',staffAuth,adm,superOnly,rate(5,60000),wrap(async(req,res)=>{
  const {amount,requestId,expectedCount,confirmation}=req.body||{};
  const reason=typeof req.body?.reason==='string'?req.body.reason.trim():'';
  if(!Number.isSafeInteger(amount)||amount<1||amount>100000||!Number.isSafeInteger(expectedCount)||expectedCount<1||!reason||reason.length>200||typeof requestId!=='string'||! /^[a-f0-9-]{36}$/i.test(requestId)||confirmation!=='SEND BONUS')throw fail(400,'Enter an amount (₹), reason and SEND BONUS confirmation.');
  const result=await store.tx(async t=>{
   const actor=isOwner(req.player)?req.player:await t.get('players/'+req.player.id);
   if(role(actor)!=='superadmin')throw fail(403,'Super Admin access required');
   if(typeof t.list!=='function')throw fail(403,'Local test storage required');
   const p='localBonusCampaigns/'+requestId,prior=await t.get(p);
   if(prior){if(prior.actor!==actor.id||prior.amount!==amount||prior.reason!==reason||prior.count!==expectedCount)throw fail(409,'Request ID already used');return {...prior,duplicate:true};}
   const recipients=(await t.list('players')).filter(u=>eligible(u,role));
   if(recipients.length!==expectedCount)throw fail(409,'Player count changed. Refresh and confirm again.');
   const total=amount*recipients.length;if(!Number.isSafeInteger(total))throw fail(400,'Total too large');
   const at=Date.now();
   for(const u of recipients){const b=balanceOf(await t.get(balancePath(u.id))),next=Math.round((b+amount)*100)/100;if(!Number.isFinite(b)||b<0||next>1e12)throw fail(409,'Balance limit reached; no bonuses sent.');t.set(balancePath(u.id),{coins:next});t.set('localBonusEntries/'+requestId+'_'+u.id,{campaignId:requestId,playerId:u.id,amount,before:b,after:next,actor:actor.id,at});}
   const campaign={id:requestId,amount,count:recipients.length,total,reason,actor:actor.id,at};t.set(p,campaign);audit(t,actor.id,'local_bulk_bonus',{target:requestId,amount,count:recipients.length,total,reason,source:'free_bonus_no_utr'});return campaign;
  });res.json(result);
 }));
}
module.exports={routes};
