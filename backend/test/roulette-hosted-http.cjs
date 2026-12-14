'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {mkdtemp,rm}=require('node:fs/promises'),{tmpdir}=require('node:os'),{join}=require('node:path');
const {localStore}=require('../local-store');
const {createApp}=require('../server');
const {DURATION,OPEN}=require('../roulette-practice');
const {once}=require('node:events');
test('Hosted Express endpoints: secure-mode flag, session, origin, isolation and cash exclusion',async t=>{
 const saved={};for(const [k,v] of Object.entries({NODE_ENV:'production',LOCAL_PRACTICE:'false',CASH_WALLET_ENABLED:'false',HOSTED_PRACTICE_ROULETTE:'true'})){saved[k]=process.env[k];process.env[k]=v;}
 const dir=await mkdtemp(join(tmpdir(),'rr-http-'));t.after(async()=>{for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;}await rm(dir,{recursive:true,force:true});});
 const store=await localStore(join(dir,'db.json')),uid='1234567',token=crypto.randomBytes(32).toString('base64url');
 await store.set('players/'+uid,{id:uid,password:'test-only',accessGrant:'practice',version:1,lastSeenAt:Date.now()});await store.set('sessions/'+crypto.createHash('sha256').update(token).digest('hex'),{id:uid,version:1,expires:Date.now()+600000});await store.set('matkaSimulation/'+uid,{coins:23});await store.set('cashWallets/'+uid,{cashPaise:777});
 const origin='https://staging.example.invalid';const app=createApp({store,mail:async()=>{},origin,secure:true,localReset:false});const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 async function get(path,opts={}){const r=await fetch(base+path,opts);return {status:r.status,json:await r.json()};}
 const headers={cookie:'starplayers_session='+token,origin,'content-type':'application/json'};
 assert.deepEqual((await get('/api/health')).json,{ok:true,mode:'practice',realMoney:false,roulettePractice:true,rouletteWallet:'isolated',minPasswordLength:6});
 assert.equal((await get('/api/roulette/state')).status,401);
 let state=await get('/api/roulette/state',{headers});assert.equal(state.status,200);assert.equal(state.json.walletScope,'isolated');assert.equal(state.json.balance,1000);
 const action={round:state.json.round.id,action:'add',key:'n:0',amount:25,id:crypto.randomUUID()};
 assert.equal((await get('/api/roulette/select',{method:'POST',headers:{...headers,origin:'https://wrong.invalid'},body:JSON.stringify(action)})).status,403);
 assert.equal((await get('/api/roulette/select',{method:'POST',headers,body:JSON.stringify({...action,amount:-25})})).status,400);
 assert.equal((await get('/api/roulette/select',{method:'POST',headers,body:JSON.stringify({...action,round:action.round-1})})).status,409);
 // Only exercise a real valid tap if the public round is open with time remaining. Engine unit tests cover every phase deterministically.
 if(state.json.round.phase==='select'&&state.json.round.until-Date.now()>1000){const first=await get('/api/roulette/select',{method:'POST',headers,body:JSON.stringify(action)});assert.equal(first.status,200);assert.equal(first.json.balance,975);const replay=await get('/api/roulette/select',{method:'POST',headers,body:JSON.stringify(action)});assert.equal(replay.json.balance,975);const clear=await get('/api/roulette/select',{method:'POST',headers,body:JSON.stringify({...action,action:'clear',id:crypto.randomUUID()})});assert.equal(clear.json.balance,1000);}
 assert.equal((await get('/api/game-wallet',{headers})).json.coins,23);assert.equal((await store.get('cashWallets/'+uid)).cashPaise,777);
 // A paused/disabled route is not mounted at all.
 process.env.HOSTED_PRACTICE_ROULETTE='false';const disabled=createApp({store,mail:async()=>{},origin,secure:true,localReset:false});assert.equal(disabled.locals.attachRouletteSocket,undefined);
});
