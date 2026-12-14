const {hasAccess}=require('./access-pass');
'use strict';
// Local-only free simulation ledger; never linked to top-ups, withdrawals or real money.
const {randomUUID}=require('node:crypto');
const {settings}=require('./practice-admin');
const markets=['kalyan','mumbai'];
const types={OPEN:/^\d$/,CLOSE:/^\d$/,JODI:/^\d{2}$/,OPEN_PANNA:/^\d{3}$/,CLOSE_PANNA:/^\d{3}$/};
const fail=(status,message)=>Object.assign(new Error(message),{status});
const player=id=>`players/${id}`, current=m=>`matkaCurrent/${m}`, round=id=>`matkaRounds/${id}`;
const digit=s=>String([...s].reduce((a,b)=>a+Number(b),0)%10);
function results(open,close){if(typeof open!=='string'||typeof close!=='string'||!/^\d{3}$/.test(open)||!/^\d{3}$/.test(close))throw fail(400,'Enter exactly three digits for each sample panna.');return {OPEN:digit(open),CLOSE:digit(close),JODI:digit(open)+digit(close),OPEN_PANNA:open,CLOSE_PANNA:close};}
const {balancePath,balanceOf}=require('./game-wallet');
const scoreRules=Object.freeze({OPEN:9,CLOSE:9,JODI:90,SINGLE:150,DOUBLE:300,TRIPLE:600});
const multiplier=(type,number,rules=scoreRules)=>type.endsWith('PANNA')?rules[new Set(number).size===3?'SINGLE':new Set(number).size===2?'DOUBLE':'TRIPLE']:rules[type];
const asEntries=e=>Array.isArray(e)?e:e?[e]:[];
const scheduleKeys=['startsAt','openCutoffAt','scheduledOpenAt','closeCutoffAt','scheduledCloseAt'];
const hasSchedule=r=>Number.isSafeInteger(r?.startsAt)&&Number.isSafeInteger(r?.openCutoffAt)&&Number.isSafeInteger(r?.closeCutoffAt);
const openTypes=['OPEN','OPEN_PANNA','JODI'],closeTypes=['CLOSE','CLOSE_PANNA'];
function availableTypes(r,now){
 if(!r||r.state!=='open')return [];
 if(!hasSchedule(r))return Object.keys(types);
 if(now<r.startsAt)return [];
 return [...(now<r.openCutoffAt&&!r.result?.OPEN_PANNA?openTypes:[]),...(now<r.closeCutoffAt&&!r.result?.CLOSE_PANNA?closeTypes:[])];
}
function scheduleFrom(body){
 if(!['startsAt','openCutoffAt','closeCutoffAt'].some(k=>body[k]!=null))return null;
 const values=scheduleKeys.map(k=>body[k]);
 if(!values.every(v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000)||values.some((v,i)=>i>0&&v<=values[i-1]))throw fail(400,'Set five valid times in order: start, Open cutoff, Open result, Close cutoff, Close result.');
 return Object.fromEntries(scheduleKeys.map((k,i)=>[k,values[i]]));
}
const view=(r,id,now=Date.now())=>r?{id:r.id,market:r.market,state:r.state,createdAt:r.createdAt,lockedAt:r.lockedAt||null,openPublishedAt:r.openPublishedAt||null,startsAt:r.startsAt||null,openCutoffAt:r.openCutoffAt||null,closeCutoffAt:r.closeCutoffAt||null,availableTypes:availableTypes(r,now),serverNow:now,scheduledOpenAt:r.scheduledOpenAt||null,scheduledCloseAt:r.scheduledCloseAt||null,closeAvailableAt:r.closeAvailableAt||null,publishedAt:r.publishedAt||null,result:r.result||null,prediction:asEntries(r.entries?.[id])[0]||null,predictions:asEntries(r.entries?.[id]),simulation:!!r.simulation,rules:r.rules||null,feePercent:r.feePercent||0,count:Object.values(r.entries||{}).reduce((n,e)=>n+asEntries(e).length,0)}:null;
// Read-only practice reporting. Detailed selections are visible only after final publication.
async function adminAnalytics(store,r){
 if(!r)return null;
 const participants=Object.entries(r.entries||{}).filter(([,raw])=>asEntries(raw).length);
 const rows=participants.flatMap(([,raw])=>asEntries(raw));
 const sum=(items,key)=>Math.round(items.reduce((a,p)=>a+(Number.isFinite(p[key])?p[key]:0),0)*100)/100;
 const summary={participantCount:participants.length,totalEntries:rows.length,usedCoins:sum(rows,'spentCoins'),returnedCoins:sum(rows,'returnedCoins'),finalized:r.state==='published'};
 if(!summary.finalized)return summary;
 const users=await Promise.all(participants.map(async([id,raw])=>{
  const user=await store.get(player(id));const entries=asEntries(raw);
  return {id,name:user?.name||id,usedCoins:sum(entries,'spentCoins'),returnedCoins:sum(entries,'returnedCoins'),entries:entries.map(p=>({type:p.type,number:p.number,selectionCoins:p.selectionCoins??null,spentCoins:p.spentCoins??null,returnedCoins:p.returnedCoins??null,status:p.status||'pending',at:p.at??null}))};
 }));
 return {...summary,users};
}
function matkaRoutes({app,store,wrap,auth,adminAuth=auth,rate,isAdmin,localScoring=false,localAccess=localScoring,clock=Date.now}){
 const aut=wrap(auth),staffAuth=wrap(adminAuth),adm=wrap((req,res,next)=>{if(!isAdmin(req.player))throw fail(403,'Admin access required');return next();});
 const broadcast=()=>app.locals?.broadcastMatka?.();
 const marketOf=m=>{if(!markets.includes(m))throw fail(400,'Invalid practice market');return m;};
 const getCurrent=async(t,m)=>{const p=await t.get(current(m));return p?await t.get(round(p.id)):null;};
 const active=async(t,id)=>{const [u,c]=await Promise.all([t.get(player(id)),settings(t)]);if(!u?.password||u.suspended||!hasAccess(u,localAccess)||!c.games.matka)throw fail(403,'Practice game unavailable');return u;};
 app.get('/api/matka/status',aut,wrap(async(req,res)=>{const id=req.player.id;const [u,latest,history]=await Promise.all([store.get(player(id)),Promise.all(markets.map(m=>getCurrent(store,m))),store.list('matkaRounds',{limit:30,sort:'createdAt'})]);const sim=localScoring?await store.get(balancePath(id)):null;res.json({simulation:localScoring,coins:localScoring?balanceOf(sim):null,points:u.matkaPoints||0,rules:localScoring?scoreRules:null,markets:latest.map((r,i)=>({market:markets[i],round:view(r,id,clock())})),history:history.filter(r=>r.entries?.[id]).map(r=>view(r,id,clock()))});}));
 app.get('/api/admin/matka',staffAuth,adm,wrap(async(req,res)=>res.json({markets:await Promise.all(markets.map(async m=>{const r=await getCurrent(store,m);return {market:m,round:view(r,null,clock()),analytics:await adminAnalytics(store,r)};}))})));
 app.post('/api/admin/matka/create',staffAuth,adm,rate(30,60000),wrap(async(req,res)=>{const m=marketOf(req.body.market),id=randomUUID();const schedule=scheduleFrom(req.body);const {scheduledOpenAt,scheduledCloseAt}=req.body;if(!schedule&&(scheduledOpenAt!=null||scheduledCloseAt!=null)){if(!Number.isSafeInteger(scheduledOpenAt)||!Number.isSafeInteger(scheduledCloseAt)||scheduledOpenAt<=0||scheduledCloseAt>8640000000000000||scheduledCloseAt-scheduledOpenAt<7200000)throw fail(400,'Set valid Open and Close times at least two hours apart.');}await store.tx(async t=>{const r=await getCurrent(t,m);if(r&&r.state!=='published')throw fail(409,'Finish the current practice round first');const config=await t.get('settings/practice');const savedFee=config?.flightFees?.matka||0;const feePercent=localScoring&&Number.isInteger(savedFee)&&savedFee>=0&&savedFee<=30?savedFee:0;const next={id,market:m,state:'open',createdAt:clock(),...(schedule|| (scheduledOpenAt!=null?{scheduledOpenAt,scheduledCloseAt}:{})),entries:{},simulation:localScoring,feePercent,...(localScoring?{rules:scoreRules}:{})};t.set(round(id),next);t.set(current(m),{id});t.set(`adminAudit/${id}_create`,{at:Date.now(),actor:req.player.id,action:'matka_sample_created',target:id});});broadcast();res.json({id});}));
 app.post('/api/matka/predict',aut,rate(30,60000),wrap(async(req,res)=>{
   const {market,id,type,number,submissionId}=req.body;
   const m=marketOf(market),uid=req.player.id,batch=req.body.predictions??[{type,number}];
   if(submissionId!==undefined&&(typeof submissionId!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(submissionId)))
     throw fail(400,'Invalid confirmation ID');
   if(!Array.isArray(batch)||!batch.length||batch.length>20||batch.some(p=>!p||
      !Object.hasOwn(types,p.type)||typeof p.number!=='string'||!types[p.type].test(p.number)||
      (p.selectionCoins!==undefined&&(!Number.isInteger(p.selectionCoins)||p.selectionCoins<1||p.selectionCoins>10000))))
     throw fail(400,'Invalid predictions');
   await store.tx(async t=>{
     await active(t,uid);
     const r=await getCurrent(t,m);
     if(!r||r.id!==id)throw fail(409,'Round changed');
     const old=asEntries(r.entries[uid]);
     if(submissionId&&old.some(p=>p.submissionId===submissionId))return;
     const allowed=availableTypes(r,clock());if(batch.some(p=>!allowed.includes(p.type)))throw fail(409,'One or more prediction types are closed or not yet accepting selections. Refresh and review your draft.');
     const entryKey=p=>p.type+':'+p.number;
     const seen=new Set(submissionId?[]:old.map(entryKey));
     const additions=[];
     const sim=localScoring&&r.simulation;
     let used=0;
     for(const p of batch){
       if(seen.has(entryKey(p)))continue;
       seen.add(entryKey(p));
       const coins=p.selectionCoins??10;
       used+=coins;
       additions.push({type:p.type,number:p.number,selectionCoins:coins,status:'pending',points:0,at:Date.now(),
         ...(submissionId?{submissionId}:{}),...(sim?{spentCoins:coins,multiplier:multiplier(p.type,p.number,r.rules),returnedCoins:0}:{})});
     }
     if(!additions.length)return;
     if(!submissionId&&seen.size>20)throw fail(409,'Maximum 20 unique free predictions per round');
     if(!r.entries[uid]&&Object.keys(r.entries).length>=100)throw fail(409,'Practice round is full');
     if(sim){
       const balance=balanceOf(await t.get(balancePath(uid)));
       if(used>balance)throw fail(409,'Insufficient playable balance.');
       t.set(balancePath(uid),{coins:Math.round((balance-used)*100)/100});
     }
     t.set(round(id),{...r,entries:{...r.entries,[uid]:[...old,...additions]}});
   });
   broadcast();
   res.json({ok:true});
 }));
 app.post('/api/admin/matka/lock',staffAuth,adm,rate(30,60000),wrap(async(req,res)=>{const m=marketOf(req.body.market);await store.tx(async t=>{const r=await getCurrent(t,m);if(!r||r.id!==req.body.id)throw fail(409,'Round changed');if(r.state==='locked')return;if(r.state!=='open')throw fail(409,'Round already published');t.set(round(r.id),{...r,state:'locked',lockedAt:Date.now()});t.set(`adminAudit/${r.id}_lock`,{at:Date.now(),actor:req.player.id,action:'matka_sample_locked',target:r.id});});broadcast();res.json({ok:true});}));
 // Settle only predictions whose result is known in this phase.
 async function settlePhase(t,r,result){
   const entries={};
   const awards=[];
   const sim=localScoring&&r.simulation;
   for(const [uid,raw] of Object.entries(r.entries)){
     let earned=0;
     entries[uid]=asEntries(raw).map(p=>{
       if((p.status&&p.status!=='pending')||!Object.hasOwn(result,p.type))return p;
       const correct=result[p.type]===p.number;
       const stake=p.spentCoins||0;
       const gross=correct?stake*(p.multiplier||1):0;
       const fee=sim&&correct?Math.round(Math.max(0,gross-stake)*(r.feePercent||0))/100:0;
       const net=sim?Math.round((gross-fee)*100)/100:Number(correct);
       earned+=net;
       return {...p,status:correct?'correct':'incorrect',points:net,...(sim?{feeCoins:fee,returnedCoins:net}:{})};
     });
     if(earned)awards.push({uid,earned});
   }
   const balances=await Promise.all(awards.map(a=>t.get(sim?balancePath(a.uid):player(a.uid))));
   awards.forEach(({uid,earned},i)=>{
     if(sim)t.set(balancePath(uid),{coins:Math.round((balanceOf(balances[i])+earned)*100)/100});
     else{
       if(!balances[i])throw fail(409,'Missing practice account');
       t.set(player(uid),{...balances[i],matkaPoints:(balances[i].matkaPoints||0)+earned});
     }
   });
   return entries;
 }
 app.post('/api/admin/matka/publish-open',staffAuth,adm,rate(30,60000),wrap(async(req,res)=>{
   const m=marketOf(req.body.market),open=req.body.open;
   if(typeof open!=='string'||!/^\d{3}$/.test(open))throw fail(400,'Enter three digits for Open panna.');
   const out=await store.tx(async t=>{
     const r=await getCurrent(t,m);
     if(!r||r.id!==req.body.id)throw fail(409,'Round changed');
     if(r.result?.OPEN_PANNA!=null){
       if(r.result.OPEN_PANNA===open)return {duplicate:true};
       throw fail(409,'Open panna is already published');
     }
     const at=clock();
     if(hasSchedule(r)){if(r.state==='published'||at<r.scheduledOpenAt)throw fail(409,'Open result cannot be published before its scheduled time.');}
     else if(r.state!=='locked')throw fail(409,'Lock predictions before publishing');
     const result={OPEN_PANNA:open,OPEN:digit(open)};
     const entries=await settlePhase(t,r,result);
     t.set(round(r.id),{...r,result,entries,openPublishedAt:at,closeAvailableAt:hasSchedule(r)?r.scheduledCloseAt:at+2*60*60*1000});
     t.set(`adminAudit/${r.id}_open`,{at,actor:req.player.id,action:'matka_open_published',target:r.id});
     return {duplicate:false};
   });
   if(!out.duplicate)broadcast();
   res.json(out);
 }));
 app.post('/api/admin/matka/publish',staffAuth,adm,rate(30,60000),wrap(async(req,res)=>{const m=marketOf(req.body.market);const out=await store.tx(async t=>{const r=await getCurrent(t,m);if(!r||r.id!==req.body.id)throw fail(409,'Round changed');const open=r.result?.OPEN_PANNA;
   if(open==null)throw fail(409,'Publish Open panna first.');
   if(req.body.open!==undefined&&req.body.open!==open)throw fail(409,'Published Open panna cannot be changed.');
   const result=results(open,req.body.close);
   if(r.state==='published'){if(r.result.OPEN_PANNA===result.OPEN_PANNA&&r.result.CLOSE_PANNA===result.CLOSE_PANNA)return {duplicate:true};throw fail(409,'Published result is immutable');}if(!hasSchedule(r)&&r.state!=='locked')throw fail(409,'Lock predictions before publishing');if(!r.closeAvailableAt||clock()<r.closeAvailableAt)throw fail(409,'Close result cannot be published before its available time.');const entries=await settlePhase(t,r,result);t.set(round(r.id),{...r,entries,result,state:'published',publishedAt:clock()});t.set(`adminAudit/${r.id}_publish`,{at:Date.now(),actor:req.player.id,action:'matka_sample_published',target:r.id});return {duplicate:false};});if(!out.duplicate)broadcast();res.json(out);}));
}
module.exports={matkaRoutes,results,availableTypes,scheduleFrom};
