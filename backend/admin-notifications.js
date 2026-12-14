'use strict';
// Read-only notification counts. No wallet or request state changes.
async function scanCount(store, collection, predicate, filter = {}) {
  let count=0, cursor=null;
  if (typeof store.page === 'function') {
    for(let i=0;i<10;i++) {
      const p=await store.page(collection,cursor,filter.field,filter.value);
      count+=p.rows.filter(predicate).length;
      cursor=p.next;
      if(!cursor)return {count,partial:false};
    }
    return {count,partial:true};
  }
  const rows=await store.list(collection,{...filter,limit:1000});
  return {count:rows.filter(predicate).length,partial:rows.length>=1000};
}
async function stateCount(store,collection,state){
  if(typeof store.count==='function')return {count:await store.count(collection,{field:'state',value:state}),partial:false};
  return scanCount(store,collection,r=>r.state===state,{field:'state',value:state});
}
async function notificationCounts(store,cashEnabled=false){
  const mode=cashEnabled?'cash':'practice';
  const withdrawalCollection=cashEnabled?'cashWithdrawals':'testWithdrawals';
  const keys=['deposits','withdrawals','deposit attempts','support'];
  const results=await Promise.allSettled([
    stateCount(store,cashEnabled?'cashDeposits':'testDeposits','pending'),
    Promise.all(['pending','processing'].map(s=>stateCount(store,withdrawalCollection,s))).then(rows=>({count:rows.reduce((n,r)=>n+r.count,0),partial:rows.some(r=>r.partial)})),
    scanCount(store,'depositAttempts',r=>r.state==='awaiting_utr'&&r.mode===mode,{field:'state',value:'awaiting_utr'}),
    scanCount(store,'supportThreads',r=>Number(r.latestUser||0)>Number(r.adminRead||0))
  ]);
  const pending={},pendingPartial={};
  keys.forEach((key,i)=>{const r=results[i];pending[key]=r.status==='fulfilled'?r.value.count:null;pendingPartial[key]=r.status==='fulfilled'&&r.value.partial;});
  return {pending,pendingPartial};
}
module.exports={notificationCounts,scanCount};
