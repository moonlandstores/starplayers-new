'use strict';
const DAY=86400000, IST=19800000;
function dayWindow(ts=Date.now()){const start=Math.floor((ts+IST)/DAY)*DAY-IST;return {start,end:start+DAY};}
function rankSettled(bets,{start,end}){
 const totals=new Map(), seen=new Set();
 for(const b of bets){
  const r=b?.settlementReceipt;
  if(!r||!['paid','lost','refunded'].includes(b.status)||!['payout','loss','refund'].includes(r.kind)||({paid:'payout',lost:'loss',refunded:'refund'})[b.status]!==r.kind||r.playerId!==b.playerId||r.betId!==b.betId||r.game!==b.game||typeof b.playerId!=='string'||typeof b.betId!=='string'||!['aviator','patang','ludo','snake'].includes(b.game)||!Number.isSafeInteger(r.at)||r.at<start||r.at>=end||!Number.isSafeInteger(b.stakePaise)||b.stakePaise<=0||!Number.isSafeInteger(r.deltaPaise)||r.deltaPaise<0)continue;
  if((r.kind==='refund'&&r.deltaPaise!==b.stakePaise)||(r.kind==='loss'&&r.deltaPaise!==0))continue;
  const id=JSON.stringify([b.playerId,b.game,b.betId]);if(seen.has(id))continue;seen.add(id);
  const net=BigInt(r.deltaPaise)-BigInt(b.stakePaise);totals.set(b.playerId,(totals.get(b.playerId)||0n)+net);
 }
 return [...totals.entries()].filter(([,net])=>net>0n).sort((a,b)=>a[1]===b[1]?a[0].localeCompare(b[0]):a[1]>b[1]?-1:1).slice(0,5).map(([,net],i)=>{if(net>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Ranking total overflow');return {rank:i+1,member:'Member '+String(i+1).padStart(2,'0'),netPaise:Number(net)};});
}
function installRankings({app,store,wrap,rate,cashEnabled}){
 let cached=null,inflight=null;
 app.get('/api/lobby/top-earnings',rate(40,60000),wrap(async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!cashEnabled||typeof store.dailyCashBets!=='function')return res.json({enabled:false,rows:[]});
  const window=dayWindow();
  if(!cached||cached.start!==window.start||Date.now()>=cached.expires){
   if(!inflight){inflight=(async()=>{const bets=await store.dailyCashBets(window.start,window.end);const rows=rankSettled(bets,window);cached={start:window.start,expires:Date.now()+30000,rows};})().finally(()=>{inflight=null;});}
   await inflight;
  }
  if(cached.start!==window.start)throw Object.assign(Error('Ranking day changed; retry'),{status:503});
  res.json({enabled:true,rows:cached.rows});
 }));
}
module.exports={dayWindow,rankSettled,installRankings};
