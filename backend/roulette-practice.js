'use strict';
// Local or hosted, non-redeemable practice game. No cash-wallet paths or payout integration.
const crypto=require('node:crypto');
const {balancePath,balanceOf}=require('./game-wallet');
const RED=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const DURATION=36000, OPEN=18000, FLASH=22000, SPIN=31000;
const CHIPS=[10,25,50,100,200,500];
const fail=(status,message)=>Object.assign(Error(message),{status});
const playerPath=id=>`roulettePracticePlayers/${id}`;
const hostedWalletPath=id=>`rouletteHostedPracticeWallets/${id}`;
const hostedPlayerPath=id=>`rouletteHostedPracticePlayers/${id}`;
const HOSTED_START_POINTS=1000; // One free, non-transferable starter grant per account.
const color=n=>n===0?'green':RED.has(n)?'red':'black';
function draw(seed,id,label,range){for(let counter=0;;counter++){const x=crypto.createHmac('sha256',seed).update(`${id}:${label}:${counter}`).digest().readUInt32BE(0);if(x<Math.floor(2**32/range)*range)return x%range;}}
function round(seed,id){const flashes=[];for(let j=0;flashes.length<3;j++){const n=draw(seed,id,'lightning'+j,37);if(!flashes.includes(n))flashes.push(n);}return {number:draw(seed,id,'result',37),flashes};}
function proofFor(seed,id,number){const nonce=crypto.createHmac('sha256',seed).update(`roulette-proof-v5:${id}`).digest('hex');const commitment=crypto.createHash('sha256').update(`roulette-v5:${id}:${number}:${nonce}`).digest('hex');return {commitment,nonce};}
function timeline(seed,now=Date.now()){
 const id=Math.floor(now/DURATION),start=id*DURATION,age=now-start,r=round(seed,id);
 const phase=age<OPEN?'select':age<FLASH?'lightning':age<SPIN?'spin':'result';
 const until=start+({select:OPEN,lightning:FLASH,spin:SPIN,result:DURATION}[phase]);
 const proof=proofFor(seed,id,r.number);return {id,start,now,until,phase,commitment:proof.commitment,revealNonce:age>=SPIN?proof.nonce:null,flashes:age>=OPEN?r.flashes:[],number:age>=SPIN?r.number:null,history:Array.from({length:50},(_,i)=>round(seed,id-1-i).number)};
}
function multiplier(key,n){if(/^n:(0|[1-9]|[12][0-9]|3[0-6])$/.test(key))return Number(key.slice(2))===n?36:0;if(n===0)return 0;
 if(key==='red'||key==='black')return color(n)===key?2:0;
 if(key==='even'||key==='odd')return (n%2===0)===(key==='even')?2:0;
 if(key==='low'||key==='high')return (n<=18)===(key==='low')?2:0;
 if(/^d[123]$/.test(key))return Math.ceil(n/12)===Number(key[1])?3:0;
 if(/^c[123]$/.test(key))return (n-1)%3+1===Number(key[1])?3:0;
 return 0;
}
const validKey=k=>typeof k==='string'&&(/^(n:(0|[1-9]|[12][0-9]|3[0-6])|red|black|even|odd|low|high|d[123]|c[123])$/.test(k));
function makeEngine(store,{clock=Date.now,hosted=false}={}){
 const walletPath=hosted?hostedWalletPath:balancePath,entryPath=hosted?hostedPlayerPath:playerPath;
 const walletScope=hosted?'isolated':'shared';
 const access=u=>u&&!u.suspended&&!u.archived&&(hosted?(!!u.password&&require('./access-pass').hasAccess(u,false)):u.freeGameUnlocked===true);
 const validBalance=b=>Number.isFinite(b)&&b>=0&&b<=1e12&&(!hosted||Number.isSafeInteger(b));
 const readBalance=account=>hosted?(account==null?HOSTED_START_POINTS:account.coins):balanceOf(account);
 let seedPromise;
 function seed(){if(!seedPromise)seedPromise=store.tx(async t=>{const v=await t.get('roulettePracticePrivate/seed');if(v?.seed)return v.seed;const seed=crypto.randomBytes(32).toString('hex');t.set('roulettePracticePrivate/seed',{seed});return seed;}).catch(e=>{seedPromise=null;throw e;});return seedPromise;}
 async function snapshot(uid,body){const secret=await seed();
 if(body===undefined&&!hosted){const [u,cfg,account,entry]=await Promise.all([store.get('players/'+uid),store.get('settings/practice'),store.get(walletPath(uid)),store.get(entryPath(uid))]);
  if(!access(u))throw fail(403,'Practice account is locked.');
  const time=timeline(secret,clock()),balance=readBalance(account);if(!validBalance(balance))throw fail(409,'Invalid practice balance');
  if(!entry||entry.settled||time.now<entry.round*DURATION+SPIN)return {walletScope,protocol:3,clearAll:true,round:time,balance,entry:entry||null,enabled:cfg?.games?.roulette!==false};
 }
 return store.tx(async t=>{
  const u=await t.get('players/'+uid),cfg=await t.get('settings/practice');
  if(!access(u))throw fail(403,'Practice account is locked.');
  const account=await t.get(walletPath(uid));let balance=readBalance(account);if(!validBalance(balance))throw fail(409,'Invalid practice balance');
  let entry=await t.get(entryPath(uid));const time=timeline(secret,clock());let changed=false;
  if(entry&&!entry.settled&&time.now>=entry.round*DURATION+SPIN){const result=round(secret,entry.round).number;const earned=(entry.selections||[{key:entry.key,amount:entry.amount}]).reduce((sum,x)=>sum+x.amount*multiplier(x.key,result),0);balance+=earned;entry={...entry,settled:true,earned,result};changed=true;}
  const enabled=cfg?.games?.roulette!==false;
  if(body!==undefined){
   const {id,action,key,amount:chip,round:requestedRound}=body||{};
   if(typeof id!=='string'||! /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)||!['add','erase','undo','clear'].includes(action)||!Number.isSafeInteger(requestedRound)||((action==='add'||action==='erase')&&!validKey(key))||(action==='add'&&!CHIPS.includes(chip)))throw fail(400,'Invalid practice action');
   const signature=JSON.stringify([action,key??null,chip??null]);
   const existing=entry?.round===requestedRound?entry.ops?.find(x=>x.id===id):null;
   if(existing){if(existing.signature!==signature)throw fail(409,'Request already used');}
   else{
    if(!enabled)throw fail(503,'Roulette is paused');
    if(time.phase!=='select'||requestedRound!==time.id)throw fail(409,'Selection window closed');
    const current=entry?.round===time.id?entry:null;
    if(current&&!Array.isArray(current.taps))throw fail(409,'Previous version selection is locked until next round');
    const taps=[...(current?.taps||[])],ops=[...(current?.ops||[])];
    if(ops.length>=120)throw fail(429,'Round action limit reached');
    if(action==='add'){
      if(taps.length>=100)throw fail(429,'Round chip limit reached');
      if(balance<chip)throw fail(409,'Not enough practice points');
      balance-=chip;taps.push({key,amount:chip});
    }else if(action==='clear'){
      balance+=taps.reduce((sum,tap)=>sum+tap.amount,0);taps.length=0;
    }else{
      const index=action==='undo'?taps.length-1:taps.findLastIndex(x=>x.key===key);
      if(index>=0){balance+=taps[index].amount;taps.splice(index,1);}
    }
    const merged=new Map();for(const tap of taps)merged.set(tap.key,(merged.get(tap.key)||0)+tap.amount);
    const selections=[...merged].sort(([a],[b])=>a.localeCompare(b)).map(([key,amount])=>({key,amount}));
    const amount=selections.reduce((n,x)=>n+x.amount,0);
    ops.push({id,signature});entry={round:time.id,key:selections.length===1?selections[0].key:null,amount,selections,taps,ops,settled:false};changed=true;
   }
  }
  if(!validBalance(balance))throw fail(409,'Practice balance limit');
  if(changed||(hosted&&!account))t.set(walletPath(uid),{...account,coins:balance});
  if(changed)t.set(entryPath(uid),entry);
  return {walletScope,protocol:3,clearAll:true,round:time,balance,entry:entry||null,enabled};
 });}
 return {seed,snapshot,timeline:async()=>timeline(await seed(),clock())};
}
function install({app,store,wrap,auth,rate,mode='disabled'}){
 const engine=makeEngine(store,{hosted:mode==='hosted'}),aut=wrap(auth);
 const guard=(req,res,next)=>{if(mode==='disabled'||process.env.CASH_WALLET_ENABLED==='true')return next(fail(403,'Practice only'));next();};
 app.get('/api/roulette/state',guard,aut,rate(120,60000),wrap(async(req,res)=>res.json(await engine.snapshot(req.player.id))));
 app.post('/api/roulette/select',guard,aut,rate(120,60000),wrap(async(req,res)=>res.json(await engine.snapshot(req.player.id,req.body))));
 // Settle a completed selection when the user goes back to the existing homepage.
 if(mode==='local')app.get('/api/game-wallet',guard,aut,wrap(async(req,res,next)=>{const entry=await store.get(playerPath(req.player.id));if(entry&&!entry.settled&&Date.now()>=entry.round*DURATION+SPIN&&!req.player.suspended&&!req.player.archived&&req.player.freeGameUnlocked===true)await engine.snapshot(req.player.id);next();}));
 function attachSocket(io){let last='';const timer=setInterval(async()=>{try{const r=await engine.timeline(),key=r.id+':'+r.phase;if(key!==last){last=key;io.emit('roulette:practice:round',r);}}catch{}},300);timer.unref?.();io.httpServer?.once('close',()=>clearInterval(timer));io.on('connection',socket=>{engine.timeline().then(r=>socket.emit('roulette:practice:round',r)).catch(()=>{});});}
 return {attachSocket};
}
module.exports={install,makeEngine,timeline,round,multiplier,validKey,CHIPS,DURATION,OPEN,FLASH,SPIN};
