'use strict';
const {isOwner}=require('./owner-auth');
const {cashWalletPath}=require('./game-wallet');
const fail=(status,message)=>Object.assign(Error(message),{status});
async function report(store,id) {
  const out=new Map();
  function entry(game,source) {
    const k=source+'/'+game;
    if(!out.has(k)) out.set(k,{game,source,staked:0,paid:0,pending:0,rounds:0});
    return out.get(k);
  }
  async function each(collection,fn,field,value){
    let cursor=null;
    do {
      const p=await store.page(collection,cursor,field,value);
      for(const row of p.rows)fn(row);
      cursor=p.next;
    }while(cursor);
  }
  await each(cashWalletPath(id)+'/bets',b=>{
    const r=entry(b.game,'Cash wallet');
    r.rounds++;
    if(b.status==='active') r.pending+=b.stakePaise/100;
    else {r.staked+=b.stakePaise/100;r.paid+=(b.settlementReceipt?.deltaPaise||0)/100;}
  });
  await each('localGameOps',o=>{
    if(!Number.isFinite(o.delta))return;
    const r=entry(o.game||'unknown','Practice wallet movements');
    r.rounds++; if(o.delta<0)r.staked-=o.delta;else r.paid+=o.delta;
  },'playerId',id);
  const kite=await store.get('patangPlayers/practice_'+id);
  for(const b of kite?.rows||[]){
    const r=entry('patang','Retained practice bets');
    r.rounds++;r.staked+=b.amount;r.paid+=b.status==='cancelled'?b.amount:(b.paid||0);
  }
  await each('matkaRounds',m=>{
    const bets=m.entries?.[id];
    if(!bets||!m.simulation)return;
    for(const b of Array.isArray(bets)?bets:[bets]){
      const r=entry('matka','Practice rounds');r.rounds++;
      if(['correct','incorrect','cancelled'].includes(b.status)){r.staked+=b.spentCoins||0;r.paid+=b.returnedCoins||0;}
      else r.pending+=b.spentCoins||0;
    }
  });
  return [...out.values()].map(r=>({...r,net:Math.round((r.paid-r.staked)*100)/100}));
}
function routes({app,store,wrap,staffAuth,adm,superOnly,rate,cashEnabled,publicRow,verifyOwnerPassword,audit}){
  app.get('/api/admin/directory/:kind',staffAuth,adm,wrap(async(req,res)=>{
    const kind=req.params.kind, cursor=req.query.cursor||null;
    if(!['players','deposits'].includes(kind)||cursor&&(typeof cursor!=='string'||cursor.includes('/')||cursor.length>150))throw fail(400,'Invalid page');
    const p=await store.page(kind==='players'?'players':cashEnabled?'cashDeposits':'testDeposits',cursor);
    if(kind==='players')p.rows=p.rows.map(u=>({...publicRow(u),lastSeenAt:u.lastSeenAt||0}));
    res.set('Cache-Control','no-store');res.json(p);
  }));
  app.get('/api/admin/customer-games/:id',staffAuth,adm,rate(20,60000),wrap(async(req,res)=>{
    if(!/^(?:[1-9]\d{6}|PLY[A-F0-9]{16})$/.test(req.params.id))throw fail(400,'Invalid customer');
    res.json(await report(store,req.params.id));
  }));
  app.get('/api/admin/flight-fee/:game',staffAuth,adm,wrap(async(req,res)=>{
    if(!['aviator','patang','matka'].includes(req.params.game))throw fail(400,'Invalid game');
    res.json({percent:(await store.get('settings/practice'))?.flightFees?.[req.params.game]||0});
  }));
  app.post('/api/admin/flight-fee/:game',staffAuth,superOnly,rate(30,60000),wrap(async(req,res)=>{
    const game=req.params.game,{percent,previous}=req.body;
    if(!['aviator','patang','matka'].includes(game)||!Number.isInteger(percent)||percent<0||percent>30)throw fail(400,'Choose 0–30%');
    await store.tx(async t=>{
      const c=await t.get('settings/practice')||{};
      if((c.flightFees?.[game]||0)!==previous)throw fail(409,'Fee changed. Reload before editing.');
      t.set('settings/practice',{...c,flightFees:{...c.flightFees,[game]:percent}});
      audit(t,req.player.id,'flight_commission',{game,previous,percent});
    });res.json({percent});
  }));
  app.post('/api/admin/factory-reset',staffAuth,superOnly,rate(3,60000),wrap(async(req,res)=>{
    if(!isOwner(req.player)||!verifyOwnerPassword?.(req.body.password))throw fail(403,'Owner password required');
    if(req.body.confirmation!=='sudo delet')throw fail(400,'Type sudo delet exactly');
    await store.factoryReset();res.json({ok:true});
  }));
}
module.exports={routes,report};
