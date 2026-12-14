export async function api(path,body,options={}){const res=await fetch('/api'+path,{...options,method:body===undefined?'GET':'POST',credentials:'same-origin',...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});const result=await res.json().catch(e=>{if(options.signal?.aborted)throw e;return {};});if(!res.ok)throw Object.assign(Error(result.message||'Request failed'),{status:res.status});return result;}
let currentId=null,applied=0,shared=false,generation=0,pending=0,tail=Promise.resolve(),walletRevision=0,refreshSequence=0;
const localKeys=['user','walletBalance','matka_bets','azar-snake-practice-v1'];
export function readPractice(){try{const v=JSON.parse(localStorage.getItem('user')||'{}').coins;return typeof v==='number'&&Number.isFinite(v)&&v>=0?v:0;}catch{return 0;}}
function cache(coins){if(typeof coins!=='number'||!Number.isFinite(coins)||coins<0)return;const user=JSON.parse(localStorage.getItem('user')||'{}');const value=Math.round(coins*100)/100;localStorage.setItem('user',JSON.stringify({...user,coins:value}));localStorage.setItem('walletBalance',String(value));window.dispatchEvent(new CustomEvent('wallet:updated',{detail:{balance:value}}));savePractice();}
function enqueue(fn){walletRevision++;const task=tail.then(fn);tail=task.catch(()=>{});return task;}
// Read-only polling must not occupy the mutation queue. Discard stale responses.
export async function refreshGameWallet(){
  if(!shared||!currentId)return;
  const g=generation, ticket=++refreshSequence;
  const observedTail=tail, revision=walletRevision;
  await observedTail;
  if(g!==generation||revision!==walletRevision||ticket!==refreshSequence)return;
  const r=await api('/game-wallet');
  if(g===generation&&revision===walletRevision&&ticket===refreshSequence&&pending===0)cache(r.coins);
}
export function flushGameWallet(){return tail;}
export function writePractice(coins,game='unknown'){if(typeof coins!=='number'||!Number.isFinite(coins)||coins<0)return;const value=Math.round(coins*100)/100,delta=Math.round((value-readPractice())*100)/100;if(!delta)return;if(!shared){cache(value);return;}const g=generation,requestId=crypto.randomUUID();pending++;cache(value);enqueue(async()=>{try{if(g!==generation)return;let r;try{r=await api('/game-wallet/change',{delta,requestId,game});}catch(e){if(e.status)throw e;r=await api('/game-wallet/change',{delta,requestId,game});}if(g===generation&&pending===1)cache(r.coins);}catch(e){if(g===generation){window.dispatchEvent(new CustomEvent('wallet:error',{detail:e.message}));try{const r=await api('/game-wallet');if(pending===1&&g===generation)cache(r.coins);}catch{}}}finally{if(g===generation)pending--;}});}
export function savePractice(){if(!currentId)return;try{const state={applied,shared};for(const k of localKeys){if(k==='user')state.coins=readPractice();else state[k]=localStorage.getItem(k);}localStorage.setItem('practice:'+currentId,JSON.stringify(state));}catch{}}
export function clearPlayer(){for(const k of [...localKeys,'token','adminToken'])localStorage.removeItem(k);currentId=null;applied=0;shared=false;pending=0;generation++;}
export function loadPlayer(player){if(currentId)savePractice();let state={};try{state=JSON.parse(localStorage.getItem('practice:'+player._id)||'{}');}catch{}clearPlayer();currentId=player._id;applied=Number.isSafeInteger(state.applied)?state.applied:0;localStorage.setItem('user',JSON.stringify({_id:player._id,username:player.username,name:player.name,coins:typeof state.coins==='number'&&Number.isFinite(state.coins)&&state.coins>=0&&Number.isSafeInteger(state.applied)?state.coins:0}));for(const k of localKeys.slice(1))if(Number.isSafeInteger(state.applied)&&typeof state[k]==='string')localStorage.setItem(k,state[k]);window.addEventListener('pagehide',savePractice);}
export async function syncGrants(status){if(!currentId||status.id!==currentId)return;if(status.localMatka||status.sharedGameWallet){shared=true;await refreshGameWallet();return;}const total=status.topups+status.bonus+(status.adjustments||0);if(Number.isSafeInteger(total)&&total>applied){const delta=total-applied;applied=total;writePractice(readPractice()+delta);}}

// Cash balance is always fetched for the current authenticated session.
export async function readCashState() {
  const session=generation;
  const snapshot=await api('/cash/state');
  if(session!==generation) throw Error('Session changed');
  if(!Number.isSafeInteger(snapshot.cashPaise)||snapshot.cashPaise<0||
      !snapshot.round||!Array.isArray(snapshot.panels))throw Error('Cash wallet unavailable');
  return snapshot;
}

// Roulette uses the same authoritative practice-only wallet.
export function roulettePracticeRequest(path,body){
  const g=generation;
  return enqueue(async()=>{if(g!==generation||!currentId)throw Error('Practice account unavailable');const r=await api(path,body);if(g!==generation)throw Error('Session changed');if(r.walletScope==='shared'&&pending===0&&typeof r.balance==='number')cache(r.balance);return r;});
}

// Chicken Road: consume authoritative practice snapshots without a second wallet request.
export function chickenPracticeRequest(path,body){
  const g=generation;
  const run=async()=>{
    if(g!==generation||!currentId||!shared)throw Error('Shared practice wallet unavailable');
    const revision=walletRevision;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),5000);
    let r;
    try{r=await api(path,body,{signal:controller.signal});}
    catch(e){if(controller.signal.aborted)throw Error('Server response timed out');throw e;}
    finally{clearTimeout(timer);}
    if(g!==generation)throw Error('Session changed');
    if(pending===0 && revision===walletRevision && typeof r?.balance==='number')cache(r.balance);
    return r;
  };
  // GO changes only round progress, not the wallet. Keep entry and settlement serialized.
  if(path==='/chicken/action'&&body?.action==='go')return run();
  return enqueue(run);
}
