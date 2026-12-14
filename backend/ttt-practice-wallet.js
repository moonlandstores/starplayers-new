'use strict';
// Non-redeemable practice coins only. Never access cashWallets or payment APIs.
const path=id=>`matkaSimulation/${id}`;
const record=id=>`tttPracticeMatches/${id}`;
function amount(v){const n=v?.coins??0;if(!Number.isFinite(n)||n<0)throw Error('Invalid practice balance');return n;}
function checkMode(){if(process.env.CASH_WALLET_ENABLED==='true')throw Error('Shared practice mode is unavailable while cash mode is enabled.');}
function makeWallet(store){
 async function read(id){checkMode();return amount(await store.get(path(id)));}
 async function reserve(id,ids,entry){checkMode();return store.tx(async t=>{
  const old=await t.get(record(id));if(old)throw Error('Duplicate match');
  const accounts=await Promise.all(ids.map(p=>t.get(path(p))));
  const players=await Promise.all(ids.map(p=>t.get(`players/${p}`)));
  if(players.some(p=>!p||p.suspended||p.archived||p.freeGameUnlocked!==true))throw Error('Practice games must be unlocked.');
  const next=accounts.map(a=>amount(a)-entry);if(next.some(n=>n<0))throw Error('Not enough practice coins.');
  ids.forEach((p,i)=>t.set(path(p),{...accounts[i],coins:next[i]}));
  t.set(record(id),{ids,entry,status:'open',createdAt:Date.now()});return Object.fromEntries(ids.map((p,i)=>[p,next[i]]));
 });}
 async function settle(id,credits){checkMode();return store.tx(async t=>{
  const m=await t.get(record(id));if(!m)throw Error('Practice match not found');
  const accounts=await Promise.all(m.ids.map(p=>t.get(path(p))));
  if(m.status!=='open')return Object.fromEntries(m.ids.map((p,i)=>[p,amount(accounts[i])]));
  const next=accounts.map((a,i)=>Math.round((amount(a)+(credits[m.ids[i]]||0))*100)/100);
  m.ids.forEach((p,i)=>t.set(path(p),{...accounts[i],coins:next[i]}));
  t.set(record(id),{...m,status:'settled',settledAt:Date.now()});return Object.fromEntries(m.ids.map((p,i)=>[p,next[i]]));
 });}
 async function recover(){checkMode();if(typeof store.list!=='function')throw Error('Practice recovery unavailable');for(;;){const rows=await store.list('tttPracticeMatches',{field:'status',value:'open',limit:100});if(!rows.length)return;for(const m of rows)await settle(m.docId,Object.fromEntries(m.ids.map(p=>[p,m.entry])));}}
 return {read,reserve,settle,recover};
}
module.exports={makeWallet};
