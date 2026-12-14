'use strict';
const crypto=require('node:crypto');
const {WAIT,findWaiting,ready}=require('./matchmaking');
const fail=(status,message)=>Object.assign(Error(message),{status});
async function makeService(){const engines={ludo:await require('./ludo-rules')(),snake:await require('./snake-rules')()};const rooms=new Map(),members=new Map(),presence=new Map(),invites=new Map();
 const active=id=>{const r=rooms.get(members.get(id));return r&&r.stage!=='cancelled'?r:null;};
 const newCode=()=>{for(let i=0;i<100;i++){const c=String(crypto.randomInt(10000,100000));if(!rooms.has(c))return c;}throw fail(503,"Please try again");};
 const touch=(r,patch)=>{const now=Date.now(),merged={...r,...patch};const animationPending=merged.gameType==='snake'&&(merged.pendingSnakeSteps?.length||merged.landingPending);const settleDelay=merged.game?.moveEffect?700:100;const moveSteps=merged.gameType==='ludo'&&r.pawns&&merged.pawns!==r.pawns?Math.max(0,...merged.pawns.map(p=>Math.max(0,p.pos-(r.pawns.find(x=>x.id===p.id)?.pos??p.pos)))):0;const moveDelay=moveSteps?Math.max(300,moveSteps*260+120):800;const ludoWait=merged.gameType==='ludo'&&merged.stage==='playing'?(moveSteps?moveDelay:0)+engines.ludo.delay(merged):null;const bot=merged.gameType==='ludo'&&merged.stage==='playing'&&engines.ludo.turn(merged)?.computer;
 const botDeadline=bot?(merged.phase==='select'&&r.phase==='roll'&&r.turn===merged.turn&&r.turnDeadline?r.turnDeadline:now+(moveSteps?moveDelay:0)+15000):null;
 const n={...merged,revision:r.revision+1,updatedAt:now,nextAt:now+(ludoWait??(animationPending?(merged.landingPending?settleDelay:120):moveDelay)),turnDeadline:now+(ludoWait??(merged.gameType==='ludo'?15000:30000))};if(merged.gameType==='ludo'&&merged.stage==='playing'&&engines.ludo.turn(merged)?.departed){n.turnDeadline=now+(moveSteps?moveDelay:0)+(merged.phase==='select'?500:15000);n.nextAt=n.turnDeadline;}else if(bot){n.turnDeadline=botDeadline;n.nextAt=Math.max(now,botDeadline-(merged.phase==='roll'?13000:10000));}rooms.set(r.code,n);return n;};
 const join=(r,u)=>{const p={id:u.id,name:String(u.name||'Player').trim().split(r.gameType==='ludo'?/\s+/:/\0/)[0].slice(0,20)||'Player',computer:false,color:engines[r.gameType].colors(r.count).find(c=>!r.players.some(x=>x.color===c)),diceValue:1};members.set(u.id,r.code);return touch(r,ready({...r,players:[...r.players,p]},engines[r.gameType]));};
 function tick(now=Date.now()){for(const [code,r] of rooms){if(now-r.createdAt>3600000||now-r.updatedAt>900000){rooms.delete(code);for(const p of r.players)if(members.get(p.id)===code)members.delete(p.id);continue;}const e=engines[r.gameType];if(r.stage==='waiting'){const n=ready(r,e,now);if(n!==r)touch(r,n);else if(r.gameType==='ludo'&&r.mode==='friends'&&!r.botFallback&&now>=r.deadline)touch(r,{stage:'cancelled',status:'Invite expired. Create a new room.'});continue;}if(r.stage!=='playing')continue;try{const expired=e.expire?.(r)||r;if(expired!==r){touch(r,expired);continue;}if(r.gameType==='snake'&&e.animate&&(r.pendingSnakeSteps?.length||r.landingPending)&&now>=r.nextAt){touch(r,e.animate(r));continue;}const p=e.turn(r);if(p.departed&&now>=r.turnDeadline)touch(r,e.bot(r,p));else if(!p.departed&&(p.computer||e.single?.(r))&&now>=r.nextAt)touch(r,e.bot(r,p));else if(!p.departed&&!p.computer&&now>=(r.gameType==='snake'?r.game.turnDeadline:r.turnDeadline))touch(r,e.timeout(r));}catch(err){console.error('board room error',err.message);touch(r,{stage:'cancelled',status:'Room closed due to an engine error.'});}}for(const [id,p] of presence)if(now-p.at>20000)presence.delete(id);for(const [id,i] of invites)if(now-i.at>60000)invites.delete(id);}
 function snapshot(r,id){if(!r)return null;const me=r.players.find(p=>p.id===id);const {host,players,...rest}=r;return {...rest,...(r.mutualConfirm?{serverTime:Date.now()}:{}),players:players.map(p=>({id:p.computer?null:p.id,name:p.name,color:p.color,computer:p.computer,departed:!!p.departed,diceValue:p.diceValue})),meColor:me?.color,isHost:host===id,rematchVotes:(r.votes||[]).length,humans:players.filter(p=>!p.computer).length,votes:undefined};}
 function create(u,b){tick();if(active(u.id))throw fail(409,'Leave or resume your current room first.');const game=b.game,count=b.count,size=game==='snake'?b.size:0;if(!engines[game]||![2,3,4].includes(count)||game==='snake'&&![60,100].includes(size)||!['online','friends'].includes(b.mode))throw fail(400,'Invalid table.');const found=b.mode==='online'?findWaiting(rooms,{game,count,size,id:u.id}):null;if(found)return join(found,u);if(rooms.size>=500)throw fail(503,'All rooms busy.');const r={code:game==='ludo'&&b.mode==='friends'?newCode():crypto.randomBytes(6).toString('hex').toUpperCase(),host:u.id,gameType:game,count,size,mode:b.mode,botFallback:game==='ludo'&&b.mode==='friends'&&b.botFallback===true,players:[],stage:'waiting',revision:0,deadline:Date.now()+(game==='ludo'&&b.mode==='friends'&&!b.botFallback?300000:WAIT),createdAt:Date.now(),updatedAt:Date.now(),votes:[],status:'Waiting for players'};rooms.set(r.code,r);return join(r,u);}
 function leave(id){const r=active(id);if(!r)return;members.delete(id);if(r.stage==='waiting'){const players=r.players.filter(p=>p.id!==id);touch(r,{players,host:players[0]?.id||null,stage:players.length?'waiting':'cancelled'});}else if(r.stage==='playing'&&r.gameType==='ludo'){const remaining=r.players.filter(p=>p.id!==id&&!p.departed);if(r.count===2){const winner=remaining[0];touch(r,{stage:'finished',phase:'finished',winner:winner.color,dice:null,status:winner.name+' wins by forfeit.'});}else{const players=r.players.map(p=>p.id===id?{...p,departed:true,computer:true}:p);if(!players.some(p=>!p.computer)){touch(r,{players,stage:'cancelled',status:'All human players left.'});return;}const n=touch(r,{players,host:players.find(p=>!p.computer)?.id||null,status:'A player left. Their seat is now computer controlled.'});if(r.turn!==players.find(p=>p.id===id).color){n.turnDeadline=r.turnDeadline;n.nextAt=r.nextAt;}else {n.turnDeadline=Math.max(Date.now(),r.turnDeadline);n.nextAt=n.turnDeadline;}}}else if(r.stage!=='finished')touch(r,{stage:'cancelled',status:'A player left the free match.'});}
 function act(u,b){tick();const r=active(u.id);if(!r||r.code!==b.code)throw fail(404,'Room unavailable');if(b.action==='leave'){leave(u.id);return null;}if(b.revision!==r.revision)throw fail(409,'Room updated; try again.');const e=engines[r.gameType];if(b.action==='rematch'){if(r.stage!=='finished')throw fail(409,'Match not finished');if(r.players.some(p=>p.departed)||r.status?.includes('forfeit'))throw fail(409,'Start a new match after a player leaves');const votes=[...new Set([...(r.votes||[]),u.id])];return touch(r,votes.length===r.players.filter(p=>!p.computer).length?{...e.start(r),votes:[]}:{votes});}if(!['roll','move','card'].includes(b.action)||r.stage!=='playing'||e.turn(r)?.id!==u.id)throw fail(409,'Not your turn');try{return touch(r,e.action(r,e.turn(r),b));}catch(err){throw fail(err.status||400,err.message);}}
 function ping(u,game){tick();presence.set(u.id,{id:u.id,name:u.name,game,at:Date.now()});return [...presence.values()].filter(p=>p.game===game).length;}
 function invite(u,target,game){tick();const r=active(u.id);if(!r||r.gameType!==game||r.mode!=='friends'||r.stage!=='waiting')throw fail(409,'Create a private waiting room first.');if(target===u.id||presence.get(target)?.game!==game||active(target))throw fail(409,'Player not available.');const id=crypto.randomUUID();invites.set(id,{id,from:u.id,name:u.name,to:target,code:r.code,game:r.gameType,at:Date.now()});return id;}
 function accept(u,id,game){tick();const i=invites.get(id),r=i&&rooms.get(i.code);if(!i||i.to!==u.id||!r||r.gameType!==game||r.stage!=='waiting'||r.players.length>=r.count||active(u.id))throw fail(409,'Invite expired or room unavailable.');invites.delete(id);return join(r,u);}
 function byCode(u,code,game){tick();const r=rooms.get(String(code).toUpperCase());if(!r||r.gameType!==game||r.mode!=='friends'||r.stage!=='waiting'||r.players.length>=r.count||active(u.id))throw fail(409,'Room unavailable.');return join(r,u);}
 return {tick,active,snapshot,create,act,ping,invite,accept,byCode,leave,onlineCount:game=>[...presence.values()].filter(p=>p.game===game).length,available:(id,game)=>presence.get(id)?.game===game&&!active(id),online:id=>presence.has(id),incoming:(id,game)=>[...invites.values()].filter(i=>i.to===id&&i.game===game).map(({id,name,code,game})=>({id,name,code,game}))};}
module.exports={makeService};

// Cash rooms live in Firestore. Buffer writes until all wallet and room reads
// finish so every seat and receipt can commit in one Firestore transaction.
async function makeCashService(store, {playOnly=false, local=false, onUpdate=()=>{}}={}) {
  const {cashWalletPath,debitGameEntry,settleGameEntry}=require('../game-wallet');
  const {fill}=require('./bots');
  const engines={ludo:await require('./ludo-rules')(),snake:await require('./snake-rules')()};
  const botBank='board-house';
  const prefix=playOnly?'playBoard':'cashBoard';
  async function adjustPlay(t, r, p, delta, kind) {
    if(p.computer||(r.mutualConfirm&&r.stakePaise===0))return;
    const uid=r.mode==='pass'?r.host:p.id;
    const path='matkaSimulation/'+uid;
    const wallet=await t.get(path);
    const next=Math.round((wallet?.coins||0)*100)+delta;
    if(!Number.isSafeInteger(next)||next<0)throw fail(409,'Insufficient playable balance');
    t.set(path,{...wallet,coins:next/100});
    t.set('localGameOps/'+r.code+'-'+p.color+'-'+kind,{playerId:uid,game:'ludo',delta:delta/100,at:Date.now()});
  }
  const roomPath=code=>prefix+'Rooms/'+code;
  const member=id=>prefix+'Members/'+id;
  const pool=r=>prefix+'Queues/'+[r.gameType,r.count,r.size,r.stakePaise,r.feePercent].join('-');
  const tiers=[0,1000,5000,10000,20000,50000,100000];
  const searchPool=(count,stake)=>'playBoardSearchPools/'+count+'-'+stake;
  const searchListing=code=>'playBoardSearchListings/'+code;
  const isSearch=r=>playOnly&&r?.mutualConfirm===true;
  const cancelSearch=(r,status)=>({...r,stage:'cancelled',status,dueAt:null,settlement:{refunded:false,prizePaise:0,feePaise:0}});
  const terminal=r=>['finished','cancelled'].includes(r.stage);
  const codeOK=c=>typeof c==='string' && /^[A-F0-9]{24}$/.test(c);
  const shortCode=c=>typeof c==='string' && /^\d{5}$/.test(c);
  const invitePath=c=>prefix+'Invites/'+c;
  const inviteAttempts=new Map();
  function limitInvite(id){
    const now=Date.now();
    if(inviteAttempts.size>5000)for(const [key,v] of inviteAttempts)if(v.until<=now)inviteAttempts.delete(key);
    const old=inviteAttempts.get(id), v=old?.until>now?old:{count:0,until:now+60000};
    if(++v.count>12)throw fail(429,'Too many invite attempts. Try again in a minute.');
    inviteAttempts.set(id,v);
  }
  async function assignInvite(t,r){
    for(let i=0;i<50;i++){
      const code=String(crypto.randomInt(10000,100000)), key=invitePath(code);
      const old=await t.get(key);
      if(!old||old.expiresAt<=Date.now()){
        t.set(key,{code:r.code,expiresAt:r.dueAt});r.inviteCode=code;return;
      }
    }
    throw fail(503,'No invite code available. Try again.');
  }
  // Short-lived RAM cache of committed virtual online states only.
  // Never use cached state for commands, timeout decisions, debits or settlement.
  const liveCache=new Map();
  const cacheTTL=800,cacheLimit=1024;
  function remember(r){
    if(!playOnly||!r)return;
    const now=Date.now();
    const eligible=isSearch(r)&&r.gameType==='ludo'&&r.mode==='online'&&r.stage==='playing'&&r.funded===true;
    const ids=new Set(eligible?r.players.filter(p=>!p.computer&&!p.departed).map(p=>p.id):[]);
    for(const [id,entry] of liveCache){
      if(entry.until<=now||(entry.room.code===r.code&&entry.room.revision<=r.revision&&!ids.has(id)))liveCache.delete(id);
    }
    if(!eligible)return;
    for(const id of ids){
      const old=liveCache.get(id);
      if(old?.room.code===r.code&&old.room.revision>r.revision)continue;
      liveCache.delete(id);
      liveCache.set(id,{room:structuredClone(r),until:now+cacheTTL});
    }
    while(liveCache.size>cacheLimit)liveCache.delete(liveCache.keys().next().value);
  }
  async function publish(r){if(r){remember(r);try{await onUpdate(r);}catch(err){console.error('Play board update:',err.message);}}return r;}

  function transaction(fn) {
    return store.tx(async raw=>{
      const writes=new Map();
      const t={get:p=>writes.has(p)?writes.get(p):raw.get(p),set:(p,v)=>writes.set(p,v),delete:p=>writes.set(p,null)};
      const result=await fn(t);
      for(const [p,v] of writes) {if(v===null) raw.delete(p); else raw.set(p,v);}
      return result;
    });
  }
  function seat(r,p) {
    return {playerId:r.mode==='pass'?r.host:p.computer?botBank:p.id,game:r.gameType,roundId:r.code,betId:r.code+'-'+p.color};
  }
  function save(t,r) {
    r.revision++;
    t.set(roomPath(r.code),r);
    if(isSearch(r)){
      if(r.stage==='waiting')t.set(searchListing(r.code),{code:r.code,count:r.count,stakePaise:r.stakePaise,feePercent:r.feePercent,dueAt:r.dueAt,players:r.players.map(p=>({id:p.id,name:p.name}))});
      // The listing is removed when the room enters confirmation, not on every roll/move.
      else if(r.stage==='confirming'||r.stage==='cancelled')t.delete(searchListing(r.code));
    }
    const timer=prefix+'Timers/'+r.code;
    if(terminal(r)||r.stage==='paused') t.delete(timer);
    else t.set(timer,{code:r.code,priority:-r.dueAt});
    return r;
  }
  function schedule(r,previous) {
    const player=engines[r.gameType].turn(r);
    const wait=r.gameType==='ludo'?engines.ludo.delay(r):(player.computer||engines[r.gameType].single?.(r)?900:12000);
    r.dueAt=Date.now()+wait;
    if(r.gameType==='ludo'){const bot=player.computer; r.turnDeadline=bot&&r.phase==='select'&&previous?.phase==='roll'&&previous.turn===r.turn?previous.turnDeadline:Date.now()+15000; if(bot)r.dueAt=Math.max(Date.now(),r.turnDeadline-(r.phase==='roll'?13000:10000));}
    if(r.gameType==='snake') r.dueAt=Math.min(r.dueAt,r.game.matchDeadline,r.game.turnDeadline);
    return r;
  }
  async function settle(t,r,winners) {
    // A tied or cancelled match returns each funded seat's entry.
    const win=winners?.length===1?r.players.find(p=>p.color===winners[0]):null;
    if(winners?.length===1&&!win) throw fail(500,'Winner missing from board');
    const pot=r.stakePaise*(r.players.length+(r.departures?.length||0));
    const fee=win?Math.floor(pot*r.feePercent/100):0;
    for(const p of r.players) {
      const kind=!win?'refund':p.color===win.color?'payout':'loss';
      if(playOnly)await adjustPlay(t,r,p,kind==='payout'?pot-fee:kind==='refund'?r.stakePaise:0,kind);
      else await settleGameEntry(t,{...seat(r,p),kind,prizePaise:kind==='payout'?pot-fee:0});
    }
    r.settlement={potPaise:pot,feePaise:fee,prizePaise:win?pot-fee:0,winnerColor:win?.color??null,refunded:!win};
    return r;
  }
  async function begin(t,r) {
    const engine=engines[r.gameType];
    if(r.players.length<r.count) {
      const needed=(r.count-r.players.length)*r.stakePaise;
      const bank=playOnly?null:await t.get(cashWalletPath(botBank));
      if(r.mode==='friends'||(!playOnly&&(bank?.cashPaise??0)<needed)) {
        r.stage='cancelled';r.status='Table expired. Entry refunded.';
        return settle(t,r,null);
      }
      const full=fill(r,engine.colors(r.count));
      for(const bot of full.players.filter(p=>p.computer)) {
        if(!playOnly)await debitGameEntry(t,{...seat(r,bot),stakePaise:r.stakePaise});
      }
      r=full;
    }
    return schedule({...engine.start(r),status:'Match started',startedAt:Date.now()});
  }
  async function next(t,r,action,u) {
    if(isSearch(r)&&['waiting','confirming'].includes(r.stage))return cancelSearch(r,r.stage==='waiting'?'Search ended. No entry charged.':'Confirmation expired. No entry charged.');
    if(r.stage==='waiting') return begin(t,r);
    const e=engines[r.gameType],turn=e.turn(r);
    let n=e.expire?.(r)||r;
    if(n.stage!=='finished') {
      if(action) {
        if((r.mode==='pass'?r.host:turn?.id)!==u.id || !['roll','move','card'].includes(action.action))throw fail(409,'Invalid turn');
        n=e.action(r,turn,action);
      } else {
        // Play the timed-out human turn server-side as well, so a disconnect
        // cannot prevent the remaining players from completing the game.
        n=e.bot(r,turn);
      }
    }
    if(n.stage==='finished')return settle(t,n,r.gameType==='ludo'?[n.winner]:n.game.winnerIds);
    const scheduled=schedule(n,r);
    if(r.gameType==='ludo'&&r.pawns&&n.pawns!==r.pawns){
      const steps=Math.max(0,...n.pawns.map(p=>Math.max(0,p.pos-(r.pawns.find(x=>x.id===p.id)?.pos??p.pos))));
      if(steps){const delay=Math.max(300,steps*260+120);scheduled.dueAt+=delay;scheduled.turnDeadline+=delay;}
    }
    return scheduled;
  }
  async function advance(code) {
    return publish(await transaction(async t=>{
      const r=await t.get(roomPath(code));
      if(!r||terminal(r)||r.stage==='paused'||Date.now()<r.dueAt)return r;
      return save(t,await next(t,r));
    }));
  }
  async function state(uid) {
    const cached=liveCache.get(uid),now=Date.now();
    if(cached&&cached.until>now&&cached.room.dueAt>now)return structuredClone(cached.room);
    liveCache.delete(uid);
    const m=await store.get(member(uid));
    if(!m)return null;
    const r=await store.get(roomPath(m.code));
    if(!r || !r.players.some(p=>!p.computer&&p.id===uid))return null;
    return !terminal(r)&&r.stage!=='paused'&&Date.now()>=r.dueAt?advance(r.code):r;
  }
  async function directory(uid,count) {
    if(!playOnly||![2,3,4].includes(count))throw fail(400,'Invalid practice search');
    const rows=await store.list('playBoardSearchListings',{field:'count',value:count,limit:100});
    const now=Date.now();
    return {serverTime:now,rooms:rows.filter(r=>r.dueAt>now&&r.players.length<r.count&&!r.players.some(p=>p.id===uid)).map(r=>({code:r.code,count:r.count,stakePaise:r.stakePaise,feePercent:r.feePercent,dueAt:r.dueAt,names:r.players.map(p=>p.name),seats:r.players.length})).sort((a,b)=>a.stakePaise-b.stakePaise)};
  }
  async function checkPractice(t,id) {
    const [player,config]=await Promise.all([t.get('players/'+id),t.get('settings/practice')]);
    if(!require('../access-pass').hasAccess(player,local)||!player?.password||player.suspended||player.archived||config?.games?.ludo===false)throw fail(403,'Practice game unavailable');
    return player;
  }
  async function checkBalance(t,id,stake) {
    if(stake===0)return;
    const wallet=await t.get('matkaSimulation/'+id);
    if(Math.round((wallet?.coins||0)*100)<stake)throw fail(409,'Insufficient practice credits');
  }
  async function search(t,u,b,active,id) {
    if(!playOnly||b.game!=='ludo'||![2,3,4].includes(b.count)||!tiers.includes(b.stakePaise))throw fail(400,'Invalid practice table');
    const player=await checkPractice(t,u.id);
    const switching=b.action==='switchOnline';
    if(active&&!terminal(active)&&!(switching&&isSearch(active)&&active.stage==='waiting'&&active.players.length===1))throw fail(409,'Finish or cancel the current search first');
    await checkBalance(t,u.id,b.stakePaise);
    const fees=await t.get('settings/localGameFees');
    const fee=b.stakePaise===0?0:fees?.rates?.ludo?.[b.count]??15;
    if(!Number.isInteger(fee)||fee<0||fee>30)throw fail(409,'Invalid practice fee');
    let r;
    if(switching)r=await t.get(roomPath(b.code));
    else {const q=await t.get(searchPool(b.count,b.stakePaise));if(q)r=await t.get(roomPath(q.code));}
    const eligible=isSearch(r)&&r.stage==='waiting'&&r.dueAt>Date.now()&&r.count===b.count&&r.stakePaise===b.stakePaise&&r.feePercent===fee&&r.players.length<r.count&&!r.players.some(p=>p.id===u.id);
    if(!eligible){
      if(switching)throw fail(409,'This table is no longer available. Refresh and choose another.');
      r={code:id,gameType:'ludo',count:b.count,size:0,mode:'online',stakePaise:b.stakePaise,feePercent:fee,host:u.id,stage:'waiting',players:[],revision:0,createdAt:Date.now(),dueAt:Date.now()+60000,status:'Finding players',mutualConfirm:true,confirmed:[],funded:false};
      t.set(searchPool(b.count,b.stakePaise),{code:r.code});
    }
    if(active&&!terminal(active))save(t,cancelSearch(active,'Switched to another practice table. No entry charged.'));
    const color=engines.ludo.colors(r.count).find(c=>!r.players.some(p=>p.color===c));
    r={...r,players:[...r.players,{id:u.id,name:String(player.name||u.name||'Player').trim().split(/\s+/)[0].slice(0,20)||'Player',computer:false,color,diceValue:1}]};
    t.set(member(u.id),{code:r.code});
    if(r.players.length===r.count)r={...r,stage:'confirming',confirmed:[],dueAt:Date.now()+20000,status:'Confirm the match'};
    return r;
  }
  async function confirmSearch(t,r,u,b) {
    if(!isSearch(r)||!['waiting','confirming'].includes(r.stage)||r.code!==b.code||!r.players.some(p=>p.id===u.id))throw fail(409,'Search unavailable');
    if(b.action==='leave'||b.action==='declineOnline'||Date.now()>=r.dueAt)return cancelSearch(r,'Search cancelled or expired. No entry charged.');
    if(r.stage!=='confirming'||r.players.length!==r.count)throw fail(409,'Waiting for players');
    const color=r.players.find(p=>p.id===u.id).color;
    r={...r,confirmed:[...new Set([...r.confirmed,color])]};
    if(r.confirmed.length<r.count)return r;
    // All seats are verified before any entry is changed. This is virtual practice only.
    try{for(const p of r.players){await checkPractice(t,p.id);await checkBalance(t,p.id,r.stakePaise);}}
    catch(e){if(e.status===403||e.status===409)return cancelSearch(r,'A player is unavailable or has insufficient practice credits. No entry charged.');throw e;}
    for(const p of r.players)await adjustPlay(t,r,p,-r.stakePaise,'entry');
    return begin(t,{...r,funded:true});
  }
  async function command(u,b) {
    if(!b||!['ludo','snake'].includes(b.game)||typeof b.requestId!=='string'||
       !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(b.requestId))throw fail(400,'Invalid command ID or game');
    if(playOnly&&b.game!=='ludo')throw fail(400,'Choose Ludo');
    const isEntry=['create','join'].includes(b.action);
    if(playOnly&&b.action==='join'&&shortCode(b.code))limitInvite(u.id);
    if(!['create','searchOnline'].includes(b.action)&&!codeOK(b.code)&&!(playOnly&&b.game==='ludo'&&b.action==='join'&&shortCode(b.code)))throw fail(400,'Invalid room code');
    const id=crypto.randomBytes(12).toString('hex').toUpperCase();
    const signature=JSON.stringify([b.action,b.game,b.code,b.revision,b.count,b.size,b.mode,b.stakePaise,b.feePercent,b.pawnId,b.card,b.target]);
    return publish(await transaction(async t=>{
      const receipt=prefix+'Ops/'+u.id+'-'+b.requestId;
      // Receipt and membership are independent reads. Keep both inside the transaction.
      const fastRead=playOnly&&b.game==='ludo'&&['roll','move'].includes(b.action);
      const [old,preloadedMember,preloadedRoom]=fastRead?await Promise.all([t.get(receipt),t.get(member(u.id)),t.get(roomPath(b.code))]):[await t.get(receipt),null,null];
      if(old) {
        if(old.signature!==signature)throw fail(409,'Command ID already used');
        return fastRead&&old.code===b.code?preloadedRoom:t.get(roomPath(old.code));
      }
      const m=fastRead?preloadedMember:await t.get(member(u.id)),active=m&&(fastRead&&m.code===b.code?preloadedRoom:await t.get(roomPath(m.code)));
      let r;
      if(['searchOnline','switchOnline'].includes(b.action))r=await search(t,u,b,active,id);
      else if(['cancelOnline','forfeitOnline'].includes(b.action)){
        // Only the authenticated member of a virtual practice online room may
        // abandon it. A cancel must never turn into a forfeit if play just began.
        if(!playOnly||b.game!=='ludo'||!active||active.code!==b.code||active.gameType!=='ludo'||active.mode!=='online'||!active.players.some(p=>p.id===u.id&&!p.computer))throw fail(409,'Online practice match unavailable');
        if(terminal(active)){
          // A concurrent completion already settled this room; do not settle twice.
          r=active;
        }else if(b.action==='cancelOnline'){
          if(!['waiting','confirming'].includes(active.stage))throw fail(409,'Match has started. Review the forfeit option.');
          r=isSearch(active)&&!active.funded?cancelSearch(active,'Search cancelled. No entry charged.'):await settle(t,{...active,stage:'cancelled',dueAt:null,status:'Waiting table closed. Practice entries refunded.'},null);
        }else{
          if(active.stage!=='playing'||![2,3,4].includes(active.count)||active.players.length<2)throw fail(409,'Only an active online practice match can be forfeited here.');
          const leaver=active.players.find(p=>p.id===u.id);
          const remaining=active.players.filter(p=>p.id!==u.id);
          // Preserve the existing two-seat settlement and retry behaviour.
          if(active.count===2){
            const winner=remaining[0];
            r=await settle(t,{...active,stage:'finished',phase:'finished',winner:winner.color,dice:null,dueAt:null,turnDeadline:null,status:winner.name+' wins by forfeit.'},[winner.color]);
          }else{
            // Remove the seat from the actual engine roster, not just the UI.
            // Its already-funded virtual entry remains in the original prize pool.
            await adjustPlay(t,active,leaver,0,'loss');
            t.delete(member(u.id));
            const departures=[...(active.departures||[]),{name:leaver.name,color:leaver.color}];
            const status=leaver.name+' left the table. Their entry stays in the prize pool.';
            const base={...active,players:remaining,pawns:active.pawns.filter(p=>p.color!==leaver.color),departures,host:active.host===u.id?remaining.find(p=>!p.computer)?.id||remaining[0].id:active.host,status};
            if(remaining.length===1){
              const winner=remaining[0];
              r=await settle(t,{...base,stage:'finished',phase:'finished',winner:winner.color,turn:winner.color,dice:null,sixes:0,dueAt:null,turnDeadline:null,status:winner.name+' wins by forfeit.'},[winner.color]);
            }else if(active.turn===leaver.color){
              const i=active.players.findIndex(p=>p.color===leaver.color);
              const next=active.players[(i+1)%active.players.length];
              r=schedule({...base,turn:next.color,phase:'roll',dice:null,sixes:0},active);
            }else r=base; // Keep the surviving player's existing roll and deadline.
          }
        }
      }
      else if(isSearch(active)&&['waiting','confirming'].includes(active.stage)&&['confirmOnline','declineOnline','leave'].includes(b.action))r=await confirmSearch(t,active,u,b);
      else if(isEntry) {
        const [player,config,fees]=await Promise.all([t.get('players/'+u.id),t.get('settings/practice'),t.get('settings/localGameFees')]);
        if(!(playOnly?require('../access-pass').hasAccess(player,local):player?.firstCashDeposit)||!player?.password||player.suspended||player.archived||config?.games?.[b.game]===false)
          throw fail(403,'Cash game unavailable');
        if(active&&!terminal(active))throw fail(409,'Resume your current paid room');
        if(!Number.isSafeInteger(b.stakePaise)||b.stakePaise<1||b.stakePaise>10000000)throw fail(400,'Invalid entry in paise');
        if(b.action==='join') {
          let code=b.code;
          if(playOnly&&shortCode(code)){
            const invite=await t.get(invitePath(code));
            if(!invite||invite.expiresAt<=Date.now())throw fail(409,'Invite expired or invalid');
            code=invite.code;
          }
          r=await t.get(roomPath(code));
        }
        else {
          if(![2,3,4].includes(b.count)||!(['friends','online','bots'].includes(b.mode)||(b.game==='ludo'&&b.mode==='pass'))||
             (b.game==='snake'&&![60,100].includes(b.size)))throw fail(400,'Invalid table');
          const feePercent=fees?.rates?.[b.game]?.[b.count]??15;
          if(!Number.isInteger(feePercent)||feePercent<0||feePercent>30)throw fail(409,'Invalid server fee');
          r={code:id,gameType:b.game,count:b.count,size:b.game==='snake'?b.size:0,mode:b.mode,stakePaise:b.stakePaise,
            feePercent,host:u.id,stage:'waiting',players:[],revision:0,createdAt:Date.now(),status:'Waiting for players'};
          r.dueAt=r.createdAt+(r.mode==='friends'?(playOnly&&b.game==='ludo'?300000:60000):WAIT);
          if(playOnly&&b.game==='ludo'&&r.mode==='friends')await assignInvite(t,r);
          if(r.mode==='online') {
            const q=await t.get(pool(r)),other=q&&await t.get(roomPath(q.code));
            if(other?.stage==='waiting'&&other.dueAt>Date.now()&&other.players.length<other.count)r=other;
            else t.set(pool(r),{code:r.code});
          }
        }
        if(!r||r.stage!=='waiting'||r.dueAt<=Date.now()||r.gameType!==b.game||r.stakePaise!==b.stakePaise||
           (b.action==='join'&&b.count!=null&&b.count!==r.count)||r.feePercent!==b.feePercent||(b.action==='join'&&r.mode!=='friends'))throw fail(409,'Room unavailable, or player count / entry fee does not match the host.');
        const color=engines[b.game].colors(r.count).find(c=>!r.players.some(p=>p.color===c));
        if(!color)throw fail(409,'Table full');
        const p={id:u.id,name:String(u.name||'Player').trim().split(b.game==='ludo'?/\s+/:/\0/)[0].slice(0,20)||'Player',computer:false,color,diceValue:1};
        if(playOnly)await adjustPlay(t,r,p,-r.stakePaise,'entry');
        else await debitGameEntry(t,{...seat(r,p),stakePaise:r.stakePaise});
        r={...r,players:[...r.players,p]};
        t.set(member(u.id),{code:r.code});
        if(r.mode==='pass'){
          for(const color of engines.ludo.colors(r.count).slice(1)){
            const guest={id:'local-'+color,name:'Player '+(r.players.length+1),color,diceValue:1,computer:false};
            if(playOnly)await adjustPlay(t,r,guest,-r.stakePaise,'entry');
            else await debitGameEntry(t,{...seat(r,guest),stakePaise:r.stakePaise});
            r.players.push(guest);
          }
        }
        if(r.players.length===r.count||r.mode==='bots')r=await begin(t,r);
      }else{
        r=active;
        if(!r||r.code!==b.code||r.gameType!==b.game||terminal(r)||r.revision!==b.revision)throw fail(409,'Refresh match state');
        if(['pauseLocal','resumeLocal','discardLocal'].includes(b.action)){
          if(!playOnly||r.gameType!=='ludo'||r.mode!=='pass'||r.host!==u.id||!['playing','paused'].includes(r.stage))throw fail(409,'Only your local practice match can be saved or discarded.');
          if(b.action==='pauseLocal'){
            if(r.stage!=='paused')r={...r,stage:'paused',pausedAt:Date.now(),dueAt:null,turnDeadline:null};
          }else if(b.action==='resumeLocal'){
            if(r.stage!=='paused')throw fail(409,'Match is already running');
            r=schedule({...r,stage:'playing',pausedAt:null});
          }else{
            r=await settle(t,{...r,stage:'cancelled',status:'Local practice match discarded. Play credits refunded.'},null);
          }
        }else if(b.action==='leave'&&r.stage==='waiting'){
          r={...r,stage:'cancelled',status:'Waiting table closed. Entries refunded.'};
          r=await settle(t,r,null);
        }else{
          if(r.stage!=='playing'||Date.now()>=r.dueAt)throw fail(409,'Refresh match state');
          r=await next(t,r,b,u);
        }
      }
      t.set(receipt,{signature,code:r.code});
      return save(t,r);
    }));
  }
  async function tick() {
    const timers=await store.list(prefix+'Timers',{limit:100,sort:'priority'});
    await Promise.all(timers.filter(row=>-row.priority<=Date.now()).map(row=>advance(row.code)));
  }
  return {state,command,tick,directory};
}
module.exports.makeCashService=makeCashService;
