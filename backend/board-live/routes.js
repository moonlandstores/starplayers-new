const {hasAccess}=require('../access-pass');
'use strict';
const crypto=require('node:crypto');
const {multiplierAt}=require('../aviator-speed');
const {settings}=require('../practice-admin');
const {makeService,makeCashService}=require('./service');
const {addFriend,friendIds}=require('./friends');
const fail=(status,message)=>Object.assign(Error(message),{status});
function startAviatorRounds(io){
 const wait=5900,hold=2900;
 let point=null;
 let state={roundId:1,phase:'waiting',multiplier:1,phaseStarted:Date.now(),phaseEnds:Date.now()+wait,history:[]};
 const snapshot=()=>({...state,playersOnline:io.sockets.adapter.rooms.get('game:aviator')?.size||0});
 const timer=setInterval(()=>{
  const now=Date.now();
  if(state.phase==='waiting'&&now>=state.phaseEnds){
   const random=crypto.randomInt(0,1000000)/1000000;
   point=Math.max(1,Math.min(100,Math.floor(97/(1-random))/100));
   state={...state,phase:'flying',multiplier:1,phaseStarted:now,phaseEnds:0};
  }else if(state.phase==='flying'){
   const elapsed=(now-state.phaseStarted)/1000;
   const multiplier=multiplierAt(elapsed);
   if(multiplier>=point||elapsed>60){
    state={...state,phase:'crashed',multiplier:point,phaseStarted:now,phaseEnds:now+hold,history:[{id:state.roundId,mult:point},...state.history].slice(0,25)};
    point=null;
   }else state={...state,multiplier};
  }else if(state.phase==='crashed'&&now>=state.phaseEnds){
   state={roundId:state.roundId+1,phase:'waiting',multiplier:1,phaseStarted:now,phaseEnds:now+wait,history:state.history};
  }
  io.to('game:aviator').emit('aviator:state',{...state,playersOnline:io.sockets.adapter.rooms.get('game:aviator')?.size||0,serverTime:now});
 },150);
 timer.unref?.();
 return {snapshot};
}
function boardRoutes({app,store,wrap,auth,rate,local}){
 let service;const getService=()=>service??=(makeService());
 const connectedSockets=new Set();
 const lastBoardState=new WeakMap();
 function sendBoardState(socket,s,force=false,onlineCount){
  const player=socket.data.player,game=socket.data.game;
  if(!player||!game||!socket.connected)return;
  const room=s.active(player.id),online=onlineCount??s.onlineCount(game);
  const key=`${room?.code||''}:${room?.revision??''}:${online}`;
  if(!force&&lastBoardState.get(socket)===key)return;
  lastBoardState.set(socket,key);
  socket.emit('board:state',{game,online,room:room?s.snapshot(room,player.id):null});
 }
 function broadcastBoardGame(s,game){
  const online=s.onlineCount(game);
  for(const socket of connectedSockets){
   // The state key includes room code + revision + lobby presence count, so
   // only the changed room (and online-count watchers) receive a new packet.
   if(socket.data.game===game)sendBoardState(socket,s,false,online);
  }
 }
 const aut=wrap(auth);
 async function access(req,game){if(!['ludo','snake','aviator','matka'].includes(game))throw fail(400,'Invalid game');const [u,c]=await Promise.all([store.get('players/'+req.player.id),settings(store)]);if(!u?.password||u.suspended||u.archived||!hasAccess(u,local)||!c.games?.[game])throw fail(403,'Game unavailable.');return u;}
 async function context(req,game){return [await access(req,game),await getService()];}
 async function commandFor(player,b){const [u,s]=await context({player},b.game);s.ping(u,b.game);let room=s.active(u.id);if(b.action==='create')room=s.create(u,b);else if(b.action==='join')room=s.byCode(u,b.code,b.game);else if(b.action==='accept')room=s.accept(u,b.inviteId,b.game);else if(b.action==='addFriend')await addFriend(store,u.id,String(b.target||''));else if(b.action==='invite'){if(!(await friendIds(store,u.id)).includes(b.target))throw fail(403,'Add this player to your friends first.');s.invite(u,b.target,b.game);}else {if(room?.gameType!==b.game)throw fail(409,'Wrong game room');room=s.act(u,b);}return {room:room?s.snapshot(room,u.id):null,ok:true};}
 app.get('/api/board-live/lobby',aut,rate(240,60000),wrap(async(req,res)=>{const game=req.query.game,[u,s]=await context(req,game);const online=s.ping(u,game),room=s.active(u.id);const ids=await friendIds(store,u.id);const friends=(await Promise.all(ids.map(id=>store.get('players/'+id)))).filter(p=>p?.password&&!p.suspended&&!p.archived).map(p=>({id:p.id,name:p.name,status:s.available(p.id,game)?'Available':s.online(p.id)?'Busy':'Offline'}));res.json({online,room:room?s.snapshot(room,u.id):null,friends,invites:s.incoming(u.id,game)});}));
 app.get('/api/board-live/state',aut,rate(240,60000),wrap(async(req,res)=>{const [u,s]=await context(req,req.query.game);s.ping(u,req.query.game);const r=s.active(u.id);res.json({room:r?s.snapshot(r,u.id):null});}));
 app.post('/api/board-live/command',aut,rate(120,60000),wrap(async(req,res)=>res.json(await commandFor(req.player,req.body))));
 const cashEnabled=process.env.CASH_WALLET_ENABLED==='true' && typeof store.dueAviator==='function';
 let cash;
 const getCash=()=>cash??=makeCashService(store);
 async function paidState(room,uid){
   return room?(await getService()).snapshot(room,uid):null;
 }
 if(cashEnabled){
   app.get('/api/cash/board/state',aut,rate(120,60000),wrap(async(req,res)=>{
     const room=await (await getCash()).state(req.player.id);
     res.json({room:await paidState(room,req.player.id)});
   }));
   app.post('/api/cash/board/command',aut,rate(120,60000),wrap(async(req,res)=>{
     const room=await (await getCash()).command(req.player,req.body);
     res.json({room:await paidState(room,req.player.id)});
   }));
 }
 let playTables;
 const playService=()=>playTables??=makeCashService(store,{playOnly:true,local,onUpdate:async room=>{
   const s=await getService();
   const members=new Set(room.players.filter(p=>!p.computer).map(p=>p.id));
   for(const socket of connectedSockets){
     if(socket.connected&&socket.data.playBoard&&members.has(socket.data.player?.id)){
       socket.emit('play-board:state',{room:s.snapshot(room,socket.data.player.id)});
     }
   }
 }});
 app.get('/api/play/board/directory',aut,rate(120,60000),wrap(async(req,res)=>{
   const u=await access(req,'ludo');
   res.set('Cache-Control','no-store');
   res.json(await (await playService()).directory(u.id,Number(req.query.count)));
 }));
 app.get('/api/play/board/state',aut,rate(120,60000),wrap(async(req,res)=>{
   res.json({room:await paidState(await (await playService()).state(req.player.id),req.player.id)});
 }));
 app.post('/api/play/board/command',aut,rate(120,60000),wrap(async(req,res)=>{
   const room=await (await playService()).command(req.player,req.body);
   res.json({room:await paidState(room,req.player.id)});
 }));
 function attachSocket(io){
  let advancing=false;
  const playTimer=setInterval(async()=>{
    if(!playTables||advancing)return;
    advancing=true;
    try{await (await playTables).tick();}catch(e){console.error('Ludo play table',e.message);}finally{advancing=false;}
  },local?500:750);
  playTimer.unref?.();
  io.httpServer?.once('close',()=>clearInterval(playTimer));
  const aviator=cashEnabled?null:startAviatorRounds(io);
  if(cashEnabled){
    let busy=false;
    const worker=setInterval(async()=>{
      if(busy)return;
      busy=true;
      try{await (await getCash()).tick();}catch(err){console.error('Paid board update:',err.message);}
      finally{busy=false;}
    },750);
    worker.unref?.();
    io.httpServer?.once('close',()=>clearInterval(worker));
  }
  app.locals.broadcastMatka=()=>io.to('game:matka').emit('matka:updated',{at:Date.now()});
  io.use(async(socket,next)=>{
   try{
    const raw=(socket.handshake.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('starplayers_session='))?.slice('starplayers_session='.length)||'';
    if(!/^[A-Za-z0-9_-]{43}$/.test(raw))return next(new Error('Login required'));
    const digest=crypto.createHash('sha256').update(raw).digest('hex');
    const session=await store.get(`sessions/${digest}`);
    if(!session||session.expires<=Date.now())return next(new Error('Session expired'));
    const player=await store.get(`players/${session.id}`);
    if(!player||player.version!==session.version||!player.password||player.suspended||player.archived)return next(new Error('Account unavailable'));
    socket.data.player=player;
    next();
   }catch{return next(new Error('Could not authorize socket connection'));}
  });
  io.on('connection',socket=>{
   connectedSockets.add(socket);
   if(aviator) socket.on('aviator:watch',async ack=>{try{const player=await access({player:socket.data.player},'aviator');socket.data.player=player;socket.join('game:aviator');socket.emit('aviator:state',{...aviator.snapshot(),serverTime:Date.now()});if(typeof ack==='function')ack({ok:true});}catch(error){if(typeof ack==='function')ack({ok:false,message:error.message});}});
   socket.on('matka:watch',async ack=>{try{const player=await access({player:socket.data.player},'matka');socket.data.player=player;socket.join('game:matka');if(typeof ack==='function')ack({ok:true});}catch(error){if(typeof ack==='function')ack({ok:false,message:error.message});}});
   socket.on('play-board:watch',async(ack)=>{
    if(typeof ack!=='function')return;
    try{
     const player=await access({player:socket.data.player},'ludo');
     socket.data.player=player;
     socket.data.playBoard=true;
     ack({ok:true,room:await paidState(await (await playService()).state(player.id),player.id)});
    }catch(error){socket.data.playBoard=false;ack({ok:false,message:error.message,status:error.status||403});}
   });
   socket.on('play-board:command',async(payload,ack)=>{
    if(typeof ack!=='function')return;
    if(!socket.data.playBoard||payload?.game!=='ludo')return ack({ok:false,status:403,message:'Connect to Ludo first.'});
    const now=Date.now();
    if(now-(socket.data.lastPlayCommandAt||0)<100)return ack({ok:false,status:429,message:'Please wait before sending another action.'});
    socket.data.lastPlayCommandAt=now;
    try{
      const player=await access({player:socket.data.player},'ludo');
      const room=await (await playService()).command(player,payload);
      ack({ok:true,room:await paidState(room,player.id)});
    }catch(error){ack({ok:false,status:error.status||400,message:error.message||'Action failed.'});}
   });
   socket.on('board:command',async(payload,ack)=>{
    if(!socket.data.game||payload?.game!==socket.data.game){if(typeof ack==='function')ack({ok:false,message:'Join this game before sending commands.'});return;}
    const now=Date.now();if(socket.data.lastCommandAt&&now-socket.data.lastCommandAt<100){if(typeof ack==='function')ack({ok:false,message:'You are sending actions too quickly.'});return;}
    socket.data.lastCommandAt=now;
    try{
     const result=await commandFor(socket.data.player,payload);
     broadcastBoardGame(await getService(),payload.game);
     if(typeof ack==='function')ack(result);
    }
    catch(error){if(typeof ack==='function')ack({ok:false,message:error.message||'Action failed.'});}
   });
   socket.on('board:watch',async(payload,ack)=>{
    const game=payload?.game;
    try{
     const player=await access({player:socket.data.player},game);
     const s=await getService();
     s.ping(player,game);
     socket.data.player=player;
     socket.data.game=game;
     socket.join(`board:${game}`);
     sendBoardState(socket,s,true);
     if(typeof ack==='function')ack({ok:true});
    }catch(error){if(typeof ack==='function')ack({ok:false,message:error.message});}
   });
   socket.on('disconnect',()=>connectedSockets.delete(socket));
  });
  const timer=setInterval(async()=>{
   if(!connectedSockets.size)return;
   try{
    const s=await getService();s.tick();
    const onlineByGame=new Map();
    for(const socket of connectedSockets){
     const game=socket.data.game;
     if(!game)continue;
     if(!onlineByGame.has(game))onlineByGame.set(game,s.onlineCount(game));
     sendBoardState(socket,s,false,onlineByGame.get(game));
    }
   }catch(error){console.error('board socket update failed:',error.message);}
  },100);
  timer.unref?.();
  io.httpServer?.once('close',()=>clearInterval(timer));
 }
 return {attachSocket};
}
module.exports={boardRoutes};
