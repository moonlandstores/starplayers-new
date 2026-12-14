const {hasAccess}=require('./access-pass');
'use strict';
const crypto = require('node:crypto');
const {settings} = require('./practice-admin');
const engine = import('../frontend/src/games/ludo/ludoEngine.js');
const ttl = 24 * 60 * 60 * 1000;
const fail = (status,message)=>Object.assign(new Error(message),{status});
const codeOf = x=>{const s=typeof x==='string'?x.trim().toUpperCase():'';if(!/^[A-F0-9]{12}$/.test(s))throw fail(400,'Enter a valid 12-character room code.');return s;};
const pathOf = code=>`ludoRooms/${code}`;
function checkAccess(u,c,local=false){if(!u?.password||u.suspended||!hasAccess(u,local)||!c.games?.ludo)throw fail(403,'Ludo access is unavailable.');}
function checkRoom(r,now){if(!r||r.expiresAt<=now)throw fail(404,'Room not found or expired.');}
function publicRoom(r,id){const me=r.players.find(p=>p.id===id);return {code:r.code,count:r.count,stage:r.stage,revision:r.revision,players:r.players.map(p=>({name:p.name,color:p.color,diceValue:p.diceValue})),meColor:me?.color||null,isHost:r.host===id,turn:r.turn||null,phase:r.phase||null,dice:r.dice||null,pawns:r.pawns||[],winner:r.winner||null,status:r.status,expiresAt:r.expiresAt};}
function start(r,e){return {...r,stage:'playing',pawns:e.createPawns(e.COLORS_BY_COUNT[r.count]),players:r.players.map(p=>({...p,diceValue:1})),turn:r.players[0].color,phase:'roll',dice:null,sixes:0,winner:null,status:'Match started — roll the dice.'};}
function change(r,id,body,e,roll=()=>crypto.randomInt(1,7)){
 const p=r.players.find(p=>p.id===id);if(!p)throw fail(403,'Join this room first.');
 if(body.revision!==r.revision)throw fail(409,'Room changed. Refresh and try again.');
 if(body.action==='leave'){
  if(r.stage==='waiting'){const players=r.players.filter(x=>x.id!==id);return {...r,players,host:players[0]?.id||null,stage:players.length?'waiting':'cancelled',status:'Waiting for friends.'};}
  if(r.stage==='playing'||r.stage==='finished')return {...r,stage:'cancelled',status:'A player left the room.'};
  return r;
 }
 if(body.action==='rematch'){if(r.stage!=='finished'||r.host!==id)throw fail(403,'Only the host can restart a finished match.');return start(r,e);}
 if(r.stage!=='playing'||r.turn!==p.color)throw fail(409,'It is not your turn.');
 const advance=(status)=>({...r,turn:e.nextColor(r.players.map(x=>x.color),p.color),phase:'roll',dice:null,sixes:0,status});
 if(body.action==='roll'){
  if(r.phase!=='roll')throw fail(409,'Select a pawn first.');
  const dice=roll(), sixes=dice===6?r.sixes+1:0, players=r.players.map(x=>x.id===id?{...x,diceValue:dice}:x);
  if(sixes>=3||!e.legalPawns(r.pawns,p.color,dice).length)return {...advance(sixes>=3?'Three sixes — turn skipped.':`${dice} rolled — no legal move.`),players};
  return {...r,players,dice,sixes,phase:'select',status:`${p.name} rolled ${dice} — select a pawn.`};
 }
 if(body.action==='move'){
  if(r.phase!=='select'||!e.legalPawns(r.pawns,p.color,r.dice).some(x=>x.id===body.pawnId))throw fail(400,'Illegal pawn move.');
  const move=e.projectedMove(r.pawns,body.pawnId,r.dice),pawns=e.completeMove(r.pawns,move);
  if(e.isWinner(pawns,p.color))return {...r,pawns,stage:'finished',phase:'finished',dice:null,winner:p.color,status:`${p.name} wins!`};
  if(r.dice===6||move.capturedIds.length||move.reachedHome)return {...r,pawns,phase:'roll',dice:null,status:`${p.name} gets another turn.`};
  return {...advance('Next player — roll the dice.'),pawns};
 }
 throw fail(400,'Unknown action.');
}
function friendRoutes({app,store,wrap,auth,rate,local=false}){
 const aut=wrap(auth);
 const access=async(req,s)=>{const [u,c]=await Promise.all([s.get(`players/${req.player.id}`),settings(s)]);checkAccess(u,c,local);return u;};
 app.post('/api/ludo/friends/create',aut,rate(12,60000),wrap(async(req,res)=>{
  const e=await engine,count=req.body.count;if(![2,3,4].includes(count))throw fail(400,'Choose 2, 3 or 4 players.');
  const code=crypto.randomBytes(6).toString('hex').toUpperCase(), now=Date.now();
  const r=await store.tx(async t=>{const u=await access(req,t);if(await t.get(pathOf(code)))throw fail(409,'Please try again.');const r={code,count,host:u.id,players:[{id:u.id,name:u.name.slice(0,20),color:e.COLORS_BY_COUNT[count][0],diceValue:1}],stage:'waiting',revision:0,status:'Waiting for friends.',expiresAt:now+ttl};t.set(pathOf(code),r);return r;});res.json(publicRoom(r,req.player.id));
 }));
 app.post('/api/ludo/friends/join',aut,rate(30,60000),wrap(async(req,res)=>{
  const e=await engine,code=codeOf(req.body.code),now=Date.now();
  const r=await store.tx(async t=>{const u=await access(req,t);const r=await t.get(pathOf(code));checkRoom(r,now);if(r.players.some(p=>p.id===u.id))return r;if(r.stage!=='waiting'||r.players.length>=r.count)throw fail(409,'Room is full or closed.');const color=e.COLORS_BY_COUNT[r.count].find(c=>!r.players.some(p=>p.color===c));let next={...r,players:[...r.players,{id:u.id,name:u.name.slice(0,20),color,diceValue:1}],revision:r.revision+1,expiresAt:now+ttl};if(next.players.length===next.count)next=start(next,e);t.set(pathOf(code),next);return next;});res.json(publicRoom(r,req.player.id));
 }));
 app.get('/api/ludo/friends/state',aut,rate(240,60000),wrap(async(req,res)=>{await access(req,store);const r=await store.get(pathOf(codeOf(req.query.code)));checkRoom(r,Date.now());if(!r.players.some(p=>p.id===req.player.id))throw fail(403,'Join this room first.');res.json(publicRoom(r,req.player.id));}));
 app.post('/api/ludo/friends/action',aut,rate(120,60000),wrap(async(req,res)=>{const e=await engine,code=codeOf(req.body.code),now=Date.now();const r=await store.tx(async t=>{await access(req,t);const r=await t.get(pathOf(code));checkRoom(r,now);const next={...change(r,req.player.id,req.body,e),revision:r.revision+1,expiresAt:now+ttl};t.set(pathOf(code),next);return next;});res.json(publicRoom(r,req.player.id));}));
}
module.exports={friendRoutes,change,start,publicRoom,checkRoom,checkAccess};
