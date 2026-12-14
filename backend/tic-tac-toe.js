'use strict';
const {randomUUID,randomInt}=require('node:crypto');
const {outcome,bestMove,opposite}=require('./ttt-engine');
const {makeWallet}=require('./ttt-practice-wallet');
const TABLES=[0,25,50,100,200,500,1000], INITIAL=0, BOT='@bot', TURN=20000, WAIT=60000;
const defaults={enabled:true,bots:true,commission:10};
const validSettings=s=>s&&typeof s.enabled==='boolean'&&typeof s.bots==='boolean'&&Number.isInteger(s.commission)&&s.commission>=0&&s.commission<=30;
const error=m=>{throw Error(m)};
function makeGame({now=Date.now,pick=()=>randomInt(2),publish=()=>{},settings=defaults,wallet}={}){
 const users=new Map(), queue=new Map(), matches=new Map(), active=new Map(); let config={...settings};
 async function player(id,name){if(!users.has(id)){if(users.size>=10000)error('Game is at capacity. Try later.');users.set(id,{name:String(name||'Player').slice(0,40),points:INITIAL,seen:now()});}const u=users.get(id);u.seen=now();u.points=await wallet.read(id);return u;}
 const name=id=>id===BOT?'Bot':users.get(id)?.name||'Player';
 const table=v=>{if(!TABLES.includes(v))error('Choose a valid table.');return v;};
 function view(id){const m=matches.get(active.get(id)),q=queue.get(id);return {settings:{...config},points:users.get(id)?.points??INITIAL,tables:TABLES,waiting:q?{entry:q.entry,until:q.until}:null,available:m?[]:[...queue.values()].filter(x=>x.id!==id&&x.until>now()&&users.get(x.id)?.points>=x.entry).slice(0,60).map(x=>({id:x.key,name:name(x.id),entry:x.entry})),match:m?{id:m.id,entry:m.entry,fee:m.fee,board:m.board.slice(),players:m.ids.map((p,i)=>({name:name(p),mark:i?'O':'X',bot:p===BOT,you:p===id})),turn:m.turn,deadline:m.deadline,revision:m.rev,result:m.result,rematch:m.rematch.has(id),otherReady:m.ids.some(p=>p!==id&&m.rematch.has(p)),mode:m.ids.includes(BOT)?'bot':'online'}:null,serverNow:now()};}
 const emit=ids=>publish(ids);
 function ready(id,entry){if(!config.enabled)error('Game is paused.');if(!users.has(id))error('Connect first.');if(users.get(id).points<entry)error('Not enough play points.');const m=matches.get(active.get(id));if(m&&!m.result)error('Finish your current match first.');}
 async function create(a,b,entry){ready(a,entry);if(b!==BOT){users.get(b).points=await wallet.read(b);ready(b,entry);}if(b===BOT&&!config.bots)error('Bots are paused.');if(matches.size>=1000)error('Game is busy. Try again.');const ids=pick()?[b,a]:[a,b],matchId=randomUUID();const balances=await wallet.reserve(matchId,ids.filter(p=>p!==BOT),entry);for(const id of ids){if(id===BOT)continue;queue.delete(id);users.get(id).points=balances[id];}const m={id:matchId,ids,entry,fee:config.commission,board:Array(9).fill(null),turn:'X',deadline:now()+TURN,botAt:now()+650,rev:0,result:null,rematch:new Set()};matches.set(m.id,m);for(const id of ids)if(id!==BOT)active.set(id,m.id);return m;}
 async function finish(m,winner,line=[],reason='board'){if(m.result)return;let award=0;const credits=Object.create(null);if(winner==='draw'){for(const id of m.ids)if(id!==BOT)credits[id]=m.entry;}else{const id=m.ids[winner==='X'?0:1];award=2*m.entry-Math.floor(2*m.entry*m.fee/100);if(id!==BOT)credits[id]=award;}const balances=await wallet.settle(m.id,credits);for(const id of m.ids)if(id!==BOT)users.get(id).points=balances[id];m.result={winner,line,reason,award};m.deadline=null;m.finishedAt=now();m.rev++;}
 async function move(m,mark,index){if(m.result||m.turn!==mark||!Number.isInteger(index)||index<0||index>8||m.board[index])error('Invalid move.');if(now()>=m.deadline){await finish(m,opposite(mark),[],'timeout');emit(m.ids);error('Turn expired.');}const next=m.board.slice();next[index]=mark;const r=outcome(next);if(r)await finish(m,r.winner,r.line);else{m.turn=opposite(mark);m.deadline=now()+TURN;m.botAt=now()+650;}m.board=next;m.rev++;}
 async function command(id,action,data={}){const u=users.get(id);if(!u)error('Connect first.');u.seen=now();if(['find','join','bot','rematch'].includes(action))u.points=await wallet.read(id);const m=matches.get(active.get(id));switch(action){case 'find':{const entry=table(data.entry);ready(id,entry);const other=[...queue.values()].find(q=>q.id!==id&&q.entry===entry&&q.until>now()&&users.get(q.id)?.points>=entry);if(other)await create(id,other.id,entry);else {active.delete(id);queue.set(id,{id,key:randomUUID(),entry,until:now()+WAIT});}break;}
 case 'join':{const q=[...queue.values()].find(q=>q.key===data.key&&q.id!==id&&q.until>now());if(!q)error('Table is no longer available.');if(data.entry!==q.entry)error('Table changed. Select again.');await create(id,q.id,q.entry);break;}
 case 'bot':await create(id,BOT,table(data.entry));break;
 case 'cancel':queue.delete(id);break;
 case 'move':if(!m||m.id!==data.id||m.rev!==data.revision)error('Board updated. Try again.');await move(m,m.ids[0]===id?'X':'O',data.index);break;
 case 'exit':if(m&&m.id===data.id&&!m.result)await finish(m,m.ids[0]===id?'O':'X',[],'left');queue.delete(id);break;
 case 'lobby':if(m&&!m.result)error('Exit the match first.');active.delete(id);queue.delete(id);break;
 case 'rematch':{if(!m?.result||m.id!==data.id)error('Match not finished.');ready(id,m.entry);const other=m.ids.find(p=>p!==id);if(other===BOT||m.rematch.has(other)){if(other!==BOT&&active.get(other)!==m.id)error('Opponent has left.');await create(id,other,m.entry);}else m.rematch.add(id);break;}
 default:error('Unknown action.');}emit(action==='move'?m?.ids:undefined);return view(id);}
 async function tick(){let changed=false;const changedPlayers=new Set();const t=now();for(const [id,q] of queue)if(q.until<=t){queue.delete(id);changed=true;}for(const [id,m] of matches){if(m.result){if(t-m.finishedAt>300000){matches.delete(id);for(const p of m.ids)if(active.get(p)===id)active.delete(p);changed=true;}continue;}if(t>=m.deadline){await finish(m,opposite(m.turn),[],'timeout');m.ids.forEach(p=>changedPlayers.add(p));}else if(m.ids[m.turn==='X'?0:1]===BOT&&t>=m.botAt){await move(m,m.turn,bestMove(m.board.slice(),m.turn));m.ids.forEach(p=>changedPlayers.add(p));}}for(const [id,u] of users)if(!active.has(id)&&!queue.has(id)&&t-u.seen>86400000)users.delete(id);if(changed)emit();else if(changedPlayers.size)emit([...changedPlayers]);}
 function configure(s){if(!validSettings(s))error('Invalid settings.');config={...s};if(!s.enabled)queue.clear();emit();}
 function disconnect(id){queue.delete(id);emit();}
 return {player,view,command,tick,configure,disconnect,settings:()=>({...config})};
}
function install({app,store,wrap,auth,adminAuth,rate,isSuperAdmin}){
 let io,loaded=false,loading;const clients=new Map();let game;const wallet=makeWallet(store);let serial=Promise.resolve();const run=fn=>{const p=serial.then(fn);serial=p.catch(()=>{});return p;};
 const push=ids=>{for(const [id,sockets] of clients){if(ids&&!ids.includes(id))continue;const state=game.view(id);for(const s of sockets)s.emit('ttt:state',state);}};
 game=makeGame({publish:push,wallet});
 const load=()=>loaded?Promise.resolve():loading||(loading=store.get('settings/tictactoe').then(async s=>{await wallet.recover();if(validSettings(s))game.configure(s);loaded=true;}).finally(()=>{loading=null;}));
 const admin=(req,res,next)=>isSuperAdmin(req.player)?next():res.status(403).json({message:'Super Admin required'});
 app.get('/api/admin/tictactoe',wrap(adminAuth),admin,wrap(async(req,res)=>{await load();res.json(game.settings());}));
 app.post('/api/admin/tictactoe',wrap(adminAuth),admin,rate(30,60000),wrap(async(req,res)=>{const s={enabled:req.body?.enabled,bots:req.body?.bots,commission:req.body?.commission};if(!validSettings(s))return res.status(400).json({message:'Invalid settings'});await load();await store.tx(async t=>t.set('settings/tictactoe',s));game.configure(s);res.json(s);}));
 function attachSocket(server){io=server;let ticking=false;const timer=setInterval(()=>{if(!loaded||ticking)return;ticking=true;run(()=>game.tick()).catch(e=>console.error('TTT tick:',e.message)).finally(()=>{ticking=false;});},150);timer.unref?.();io.httpServer?.once('close',()=>clearInterval(timer));io.on('connection',socket=>{let id=null,lastAuth=0,tail=Promise.resolve(),windowStart=0,count=0;
 async function identify(){const req={headers:socket.handshake.headers};await new Promise((resolve,reject)=>{Promise.resolve(auth(req,{},resolve)).catch(reject);});if(!req.player?.id||!socket.connected)error('Login required');if(id&&id!==req.player.id)error('Session changed');id=req.player.id;lastAuth=Date.now();await game.player(id,req.player.name||req.player.username);if(!clients.has(id))clients.set(id,new Set());clients.get(id).add(socket);}
 socket.on('ttt:command',(action,data,ack)=>{if(typeof ack!=='function')return;if(Date.now()-windowStart>1000){windowStart=Date.now();count=0;}if(++count>15)return ack({ok:false,message:'Too many requests.'});tail=tail.then(async()=>{try{if(!socket.connected)return;await run(async()=>{await load();if(!id||Date.now()-lastAuth>60000)await identify();if(['watch','find','join','bot','rematch'].includes(action)){const u=await store.get('players/'+id);if(!u?.password||u.suspended||u.archived||u.freeGameUnlocked!==true)error('Complete the approved unlock requirement first.');}if(action==='watch')await game.player(id);const state=action==='watch'?game.view(id):await game.command(id,action,data||{});ack({ok:true,state});});}catch(e){ack({ok:false,message:String(e.message||'Request failed').slice(0,150)});}});});
 socket.on('disconnect',()=>{if(!id)return;const set=clients.get(id);set?.delete(socket);if(!set?.size){clients.delete(id);run(()=>{if(!clients.has(id))game.disconnect(id);}).catch(()=>{});}});
 });}
 return {attachSocket};
}
module.exports={makeGame,install,TABLES};
