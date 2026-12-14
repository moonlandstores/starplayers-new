const {unlockSettings,valid:validSetting}=require('./unlock-settings');
const {notificationCounts}=require('./admin-notifications');
const {install:installDepositAttempts,attemptPath,linkAttempt}=require('./deposit-attempts');
const {hasAccess,reviewDeposit}=require('./access-pass');
'use strict';
const crypto=require('node:crypto');
const {isOwner}=require('./owner-auth');
const {balancePath,balanceOf}=require('./game-wallet');
const games=['ludo','aviator','snake','matka','patang','chicken','roulette'];
const defaults={minimum:200,reward:150,referrals:true,games:Object.fromEntries(games.map(x=>[x,true]))};
const paymentDefaults={holder:'StarPlayers',alias:'starplayers@upi',scanner:'gold',scannerImage:'',enabled:true};
const configPath='settings/practice', paymentPath='settings/testPayment';
const playerPath=id=>`players/${id}`;
const fail=(status,message)=>Object.assign(new Error(message),{status});
const idOf=x=>typeof x==='string'?x.trim().toUpperCase():'';
const validId=x=>/^(?:[1-9][0-9]{6}|PLY[A-F0-9]{16})$/.test(x);
const validUpi=x=>typeof x==='string'&&/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,32}$/.test(x.trim());
const validScannerImage=x=>typeof x==='string'&&x.length<=1500000&&(x===''||/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(x)||/^https?:\/\/\S+$/i.test(x));
const totals=u=>({matkaPoints:u.matkaPoints||0,topups:u.topups||0,bonus:u.bonus||0,adjustments:u.adjustments||0,activated:!!u.activated,qualified:!!u.qualified,referralsEarned:u.referralsEarned||0,referrerId:u.referrerId||null,suspended:!!u.suspended});
async function settings(store) {
 const saved=await store.get(configPath);
 return {...defaults,...saved,...unlockSettings(saved),games:{...defaults.games,...saved?.games}};
}
const paymentSettings=async s=>({...paymentDefaults,...await s.get(paymentPath)});
const event=(t,id,type,amount,details={})=>t.set(`practiceEvents/${id}`,{type,amount,at:Date.now(),...details});
function adminRoutes({app,store,wrap,auth,adminAuth=auth,rate,adminEmails=[],localReset=false,verifyPassword,verifyOwnerPassword,passwordHash,cashEnabled=false}){
 const allow=new Set(adminEmails.map(x=>x.trim().toLowerCase()).filter(Boolean));
 const role=u=>isOwner(u)?'superadmin':!u?.password||u.suspended?'player':allow.has(u.email)?'superadmin':u.staffRole==='admin'?'admin':'player';
 const isAdmin=u=>role(u)!=='player';
 const aut=wrap(auth),staffAuth=wrap(adminAuth),adm=wrap((req,res,next)=>{if(!isAdmin(req.player))throw fail(403,'Admin access required');return next();}),superOnly=wrap((req,res,next)=>{if(role(req.player)!=='superadmin')throw fail(403,'Super Admin access required');return next();});
 const audit=(t,actor,action,details={})=>t.set(`adminAudit/${crypto.randomUUID()}`,{at:Date.now(),actor,action,...details});
   app.get('/api/admin/cash-withdrawal-bank/:id',staffAuth,adm,wrap(async(req,res)=>{
     const {id}=req.params;
     if(!/^[a-f0-9-]{36}$/i.test(id)) throw fail(400,'Invalid request ID');
     const request=await store.get((cashEnabled?'cashWithdrawals/':'testWithdrawals/')+id);
     if(request?.state!=='processing'||request.claimedBy!==req.player.id) throw fail(403,'Claim this request first');
     res.set('Cache-Control','no-store');
     const bank=await store.get((cashEnabled?'cashWithdrawalBanks/':'reviewWithdrawalBanks/')+id);
     if(!bank) throw fail(404,'Withdrawal bank details unavailable');
     res.json(bank);
   }));
 if (cashEnabled) {
   app.get('/api/admin/cash-requests',staffAuth,adm,wrap(async(req,res)=>{
     const [deposits,withdrawals]=await Promise.all(['cashDeposits','cashWithdrawals'].map(
       collection=>store.list(collection,{field:'state',value:'pending',limit:200})));
     res.json({deposits,withdrawals});
   }));
   app.post('/api/admin/cash-deposit',staffAuth,adm,rate(40,60000),wrap(async(req,res)=>{
     const {id,decision}=req.body || {};
     const reason=typeof req.body.reason==='string'?req.body.reason.trim().slice(0,200):'';
     if(typeof id!=='string'||!/^UPI-\d{12}$/.test(id)||!['approved','rejected'].includes(decision)||
       (decision==='rejected'&&!reason)) throw fail(400,'Invalid deposit decision');
     res.json(await store.tx(async t=>{
       const actor=isOwner(req.player)?req.player:await t.get(playerPath(req.player.id));
       if(!isAdmin(actor)) throw fail(403,'Admin access required');
       return reviewDeposit(t,id,actor.id,decision,reason);
     }));
   }));
 }
 const publicRow=u=>({id:u.id,name:u.name,email:u.email,phone:u.phone,createdAt:u.createdAt,lastSeenAt:u.lastSeenAt||0,verified:!!u.password,role:role(u),archived:!!u.archived,...totals(u),gameUnlocked:hasAccess(u,localReset)});
 installDepositAttempts({app,store,wrap,aut,staffAuth,adm,rate,cashEnabled,paymentSettings});
 app.get('/api/practice/status',aut,wrap(async(req,res)=>{const [u,c,ttt]=await Promise.all([store.get(playerPath(req.player.id)),settings(store),store.get('settings/tictactoe')]);const ref=u.referrerId&&c.referrals?await store.get(playerPath(u.referrerId)):null;res.json({...totals(u),referralEligible:!!(ref?.password&&!ref.suspended&&!ref.archived&&ref.id!==u.id),paymentPending:!!u.accessOrder&&!u.accessPaidAt,pendingDepositAmount:u.accessOrder&&!u.accessPaidAt?(u.orderAmount||20000)/100:null,sharedGameWallet:localReset||u.accessPolicy===2||!!u.firstGameDeposit||!!u.freeReferralCoins,id:u.id,admin:isAdmin(u),role:role(u),settings:c,tictactoeEnabled:ttt?.enabled!==false,localMatka:localReset,gameUnlocked:hasAccess(u,localReset),freeReferralsEarned:u.freeReferralsEarned||0,freeReferralCoins:u.freeReferralCoins||0,freeInviteBonus:u.freeInviteBonus||0});}));
 app.get('/api/practice/history',aut,wrap(async(req,res)=>res.json(await store.list('practiceEvents',{field:'playerId',value:req.player.id,limit:100,sort:'at'}))));
 app.get('/api/practice/deposits',aut,wrap(async(req,res)=>{const [requests,payment]=await Promise.all([store.list('testDeposits',{field:'playerId',value:req.player.id,limit:100,sort:'at'}),paymentSettings(store)]);res.json({requests,payment});}));
 app.post('/api/practice/topup',aut,wrap(async()=>{throw fail(410,'Use the test request form; admin approval is required.');}));
 app.post('/api/practice/deposits',aut,rate(30,60000),wrap(async(req,res)=>{
  if(cashEnabled)throw fail(409,'Use the cash wallet deposit form');
  const {amount,method,reference}=req.body;
  if(!Number.isSafeInteger(amount)||amount<200||!Number.isSafeInteger(amount*100)||!['google-pay-test','phonepe-test'].includes(method)||typeof reference!=='string'||!/^\d{12}$/.test(reference))throw fail(400,'Enter ₹200 or more and a 12-digit UTR.');
  const id=req.player.id,key='UPI-'+reference,p='testDeposits/'+key;
  const ap=attemptPath(id,false);
  const result=await store.tx(async t=>{const [u,prior,c,pay,attempt]=await Promise.all([t.get(playerPath(id)),t.get(p),settings(t),paymentSettings(t),t.get(ap)]);if(!u?.password||u.suspended||u.archived)throw fail(403,'Account unavailable');if(prior){if(prior.playerId===id&&prior.amount===amount)return {id:key,state:prior.state,duplicate:true};throw fail(409,'Test reference already used');}if(!pay.enabled)throw fail(409,'Test requests paused');t.set(p,{id:key,playerId:id,amount,method,reference,state:'pending',at:Date.now(),alias:pay.alias,holder:pay.holder});linkAttempt(t,ap,attempt,amount,pay.alias,req.body.attemptId,key);return {id:key,state:'pending'};});res.json(result);
 }));
 app.get('/api/admin/session',staffAuth,adm,(req,res)=>res.json({role:role(req.player)}));
 app.get('/api/admin/dashboard',staffAuth,adm,wrap(async(req,res)=>{
  const full=role(req.player)==='superadmin';
  const [players,events,auditRows,c,deposits,payment]=await Promise.all([store.list('players',{limit:localReset?Number.MAX_SAFE_INTEGER:200,sort:'createdAt'}),full?store.list('practiceEvents',{limit:200,sort:'at'}):[],full?store.list('adminAudit',{limit:100,sort:'at'}):[],settings(store),store.list(cashEnabled?'cashDeposits':'testDeposits',{limit:200,sort:'at'}),full?paymentSettings(store):null]);
  const rows=await Promise.all(players.map(async u=>({...publicRow(u),gameCoins:balanceOf(await store.get(balancePath(u.id)))})));
  const withdrawals=await store.list(cashEnabled?'cashWithdrawals':'testWithdrawals',{limit:200,sort:'at'});
  const notifications=await notificationCounts(store,cashEnabled);
  const manualAddedCount=localReset&&full?(await store.list('adminAudit',{field:'action',value:'local_free_coins_adjusted',limit:Number.MAX_SAFE_INTEGER})).filter(a=>a.actorRole==='admin'&&a.delta>0).length:0;
  res.json({players:rows,events,audit:auditRows,settings:full?c:null,gameAvailability:c.games,cashWithdrawalsEnabled:cashEnabled,deposits,withdrawals,...notifications,manualAddedCount,payment,localUserEdit:localReset,playerManagement:full,role:role(req.player),localReset:localReset&&full,limits:{players:200,events:200,audit:100,deposits:200}});
 }));
 app.post('/api/admin/deposit',staffAuth,adm,rate(40,60000),wrap(async(req,res)=>{
  const {id,decision}=req.body,reason=typeof req.body.reason==='string'?req.body.reason.trim().slice(0,200):'';if(typeof id!=='string'||!/^(?:UPI|TEST)-\d{12}$/.test(id)||!['approved','rejected'].includes(decision)||decision==='rejected'&&!reason)throw fail(400,'Choose a decision and provide a rejection reason.');
  const result=await store.tx(async t=>{const p=`testDeposits/${id}`,d=await t.get(p);if(!d)throw fail(404,'Test request not found');if(d.state!=='pending'){if(d.state===decision)return {duplicate:true,state:d.state};throw fail(409,'Decision already recorded');}const actor=isOwner(req.player)?req.player:await t.get(playerPath(req.player.id));if(!isAdmin(actor))throw fail(403,'Admin access required');if(d.playerId===actor.id)throw fail(403,'Another admin must review your own request');let awarded=0,referrerAwarded=0;
   if (decision === 'approved') {
     const [u,c] = await Promise.all([t.get(playerPath(d.playerId)),settings(t)]);
     if (!u?.password || u.suspended || u.archived) throw fail(409,'Player unavailable');
     if (!Number.isSafeInteger(d.amount) || d.amount < (id.startsWith('TEST-')?1:200) || !Number.isSafeInteger(d.amount*100))
       throw fail(409,'Invalid deposit amount; review the request.');
     const ref = u.referrerId && u.referrerId !== u.id ? await t.get(playerPath(u.referrerId)) : null;
     const qualifies=d.amount>=c.minimum;
     const firstQualification=qualifies&&!u.firstGameDeposit&&!u.freeWelcomeAt&&!u.qualified&&!hasAccess(u,localReset);
     const award = firstQualification && c.referrals && ref?.password && !ref.suspended && !ref.archived;
     awarded = award ? c.inviteeReward : 0;
     referrerAwarded = award ? c.referrerReward : 0;
     // The legacy client applies its cumulative grants locally. Shared accounts
     // read the game wallet directly and need a credit in this transaction.
     const shared = player => localReset || player.accessPolicy === 2 || player.firstGameDeposit || player.freeReferralCoins;
     const payeeWallet = shared(u) ? balancePath(u.id) : null;
     const refWallet = award && shared(ref) ? balancePath(ref.id) : null;
     const [payee, sponsor] = await Promise.all([payeeWallet && t.get(payeeWallet), refWallet && t.get(refWallet)]);
     if(payeeWallet&&!Number.isSafeInteger(Math.round(balanceOf(payee)*100)+(d.amount+awarded)*100))throw fail(409,'Wallet amount is too large');
     if (payeeWallet) t.set(payeeWallet,{...payee,coins:Math.round((balanceOf(payee)+d.amount+awarded)*100)/100});
     if(refWallet&&!Number.isSafeInteger(Math.round(balanceOf(sponsor)*100)+referrerAwarded*100))throw fail(409,'Wallet amount is too large');
     if (refWallet) t.set(refWallet,{...sponsor,coins:Math.round((balanceOf(sponsor)+referrerAwarded)*100)/100});
     t.set(playerPath(u.id),{...u,...(qualifies?{accessGrant:'deposit',freeGameUnlocked:true,...(shared(u)?{firstGameDeposit:u.firstGameDeposit||id}:{}),freeInviteBonus:(u.freeInviteBonus||0)+awarded}:{}),topups:(u.topups||0)+d.amount,activated:!!u.activated||qualifies,qualified:!!u.qualified||qualifies,bonus:(u.bonus||0)+awarded});
     event(t,id+'_topup','test_topup',d.amount,{playerId:u.id});
     if (award) {
       t.set(playerPath(ref.id),{...ref,...(refWallet?{freeReferralsEarned:(ref.freeReferralsEarned||0)+1,freeReferralCoins:(ref.freeReferralCoins||0)+referrerAwarded}:{}),bonus:(ref.bonus||0)+referrerAwarded,referralsEarned:(ref.referralsEarned||0)+1});
       event(t,id+'_new','invitee_bonus',awarded,{playerId:u.id});
       event(t,id+'_ref','referrer_bonus',referrerAwarded,{playerId:ref.id});
     }
   }
   t.set(p,{...d,state:decision,reason,reviewedAt:Date.now(),reviewedBy:actor.id,awarded,referrerAwarded});audit(t,actor.id,`test_request_${decision}`,{target:id,playerId:d.playerId,amount:d.amount,reason});return {state:decision,awarded,referrerAwarded};});res.json(result);
 }));
 app.post('/api/admin/reset-test-games',staffAuth,superOnly,rate(3,60000),wrap(async(req,res)=>{
  if(!localReset||typeof verifyPassword!=='function')throw fail(403,'Reset is restricted to local test mode.');
  const {confirmation,password}=req.body;
  if(confirmation!=='RESET TEST GAMES'||typeof password!=='string'||password.length<1||password.length>128)throw fail(400,'Enter your password and exact confirmation.');
  const result=await store.tx(async t=>{const actor=isOwner(req.player)?req.player:await t.get(playerPath(req.player.id));if(role(actor)!=='superadmin'||!(isOwner(actor)?verifyOwnerPassword?.(password):await verifyPassword(password,actor.password)))throw fail(403,'Super Admin password verification failed.');if(typeof t.resetTestGames!=='function')throw fail(403,'Local test storage required.');const counts=t.resetTestGames();audit(t,actor.id,'local_test_games_reset',counts);return counts;});res.json({ok:true,...result});
 }));
 app.post('/api/admin/payment-settings',staffAuth,superOnly,rate(20,60000),wrap(async(req,res)=>{
  const {alias,scanner,scannerImage='',enabled,holder=paymentDefaults.holder}=req.body;
  const cleanHolder=typeof holder==='string'?holder.trim():'';
  const cleanAlias=typeof alias==='string'?alias.trim():'';
  if(!/^[A-Za-z][A-Za-z0-9 .&_-]{1,59}$/.test(cleanHolder)||!validUpi(cleanAlias)||!['gold','blue','mono'].includes(scanner)||!validScannerImage(scannerImage)||typeof enabled!=='boolean')throw fail(400,'Enter a valid merchant name, UPI ID (e.g. name@bank), scanner style, and image.');
  const p={holder:cleanHolder,alias:cleanAlias,scanner,scannerImage,enabled};
  await store.tx(async t=>{t.set(paymentPath,p);audit(t,req.player.id,'test_payment_settings',{settings:{...p,scannerImage:scannerImage?'[image]':''}});});
  res.json(p);
 }));
 app.post('/api/admin/game-availability',staffAuth,superOnly,rate(30,60000),wrap(async(req,res)=>{const {game,enabled}=req.body;if(!games.includes(game)||typeof enabled!=='boolean')throw fail(400,'Invalid game or availability');const flags=await store.tx(async t=>{const c=await settings(t);const next={...c,games:{...c.games,[game]:enabled}};t.set(configPath,next);audit(t,req.player.id,'game_availability_updated',{target:game,enabled});return next.games;});res.json({games:flags});}));
 app.post('/api/admin/settings',staffAuth,superOnly,rate(30,60000),wrap(async(req,res)=>{const {minimum,reward,referrerReward,inviteeReward,referrals,games:flags}=req.body||{};const sponsor=referrerReward??reward,invitee=inviteeReward??reward;if(!validSetting(minimum,200)||!validSetting(sponsor)||!validSetting(invitee)||typeof referrals!=='boolean'||(flags!==undefined&&(!flags||!games.every(g=>typeof flags[g]==='boolean'))))throw fail(400,'Invalid settings');const c=await store.tx(async t=>{const current=await settings(t);const next={...current,minimum,reward:invitee,referrerReward:sponsor,inviteeReward:invitee,referrals,games:flags===undefined?current.games:Object.fromEntries(games.map(g=>[g,flags[g]]))};t.set(configPath,next);audit(t,req.player.id,'settings_updated',{settings:next});return next;});res.json(c);}));
 app.post('/api/admin/player',staffAuth,superOnly,rate(30,60000),wrap(async(req,res)=>{const id=idOf(req.body.id),suspended=req.body.suspended;if(!validId(id)||typeof suspended!=='boolean'||id===req.player.id)throw fail(400,'Invalid target');await store.tx(async t=>{const u=await t.get(playerPath(id));if(!u||u.archived)throw fail(404,'Player not found');if(allow.has(u.email)||u.staffRole==='admin')throw fail(403,'Revoke delegated admin role before suspending');t.set(playerPath(id),{...u,suspended,version:(u.version||0)+1});audit(t,req.player.id,suspended?'suspended':'restored',{target:id});});res.json({ok:true});}));
 app.post('/api/admin/role',staffAuth,superOnly,rate(30,60000),wrap(async(req,res)=>{const id=idOf(req.body.id),r=req.body.role;if(!validId(id)||!['player','admin'].includes(r))throw fail(400,'Invalid role');await store.tx(async t=>{const u=await t.get(playerPath(id));if(!u?.password||u.suspended||allow.has(u.email))throw fail(409,'Cannot change this account role');t.set(playerPath(id),{...u,staffRole:r,version:(u.version||0)+1});audit(t,req.player.id,'role_updated',{target:id,role:r});});res.json({ok:true});}));
 app.post('/api/admin/credits',staffAuth,superOnly,rate(30,60000),wrap(async(req,res)=>{const id=idOf(req.body.id),{amount,requestId}=req.body,reason=typeof req.body.reason==='string'?req.body.reason.trim().slice(0,200):'';if(!validId(id)||!Number.isSafeInteger(amount)||amount<1||amount>100000||!reason||typeof requestId!=='string'||! /^[a-zA-Z0-9_-]{16,80}$/.test(requestId))throw fail(400,'Enter test credits, reason and unique request ID');const op=`adjust_${req.player.id}_${requestId}`;await store.tx(async t=>{const [u,prior]=await Promise.all([t.get(playerPath(id)),t.get(`practiceOps/${op}`)]);if(prior){if(prior.id!==id||prior.amount!==amount||prior.reason!==reason)throw fail(409,'Request already used');return;}if(!u?.password||u.suspended||u.archived)throw fail(409,'Player unavailable');t.set(playerPath(id),{...u,adjustments:(u.adjustments||0)+amount});t.set(`practiceOps/${op}`,{id,amount,reason});event(t,op,'admin_test_credit',amount,{playerId:id,reason});audit(t,req.player.id,'test_credit_adjustment',{target:id,amount,reason});});res.json({ok:true});}));
 require('./finance-overview').routes({app,store,wrap,staffAuth,adm,superOnly,rate});
 require('./admin-desk').routes({app,store,wrap,staffAuth,adm,superOnly,rate,cashEnabled,publicRow,verifyOwnerPassword,audit});
 require('./test-withdrawals').routes({app,store,wrap,aut,staffAuth,adm,rate,audit,cashEnabled});
 require('./admin-reports').routes({app,store,wrap,staffAuth,adm,superOnly,localReset});
 require('./bulk-bonus').routes({app,store,wrap,staffAuth,adm,superOnly,rate,localReset,role,audit});
 require('./local-user-admin').routes({app,store,wrap,staffAuth,adm,superOnly,rate,localReset,passwordHash,role,audit,allow});
 return {isAdmin,isSuperAdmin:u=>role(u)==='superadmin'};
}
module.exports={adminRoutes,totals,settings,validId,idOf};