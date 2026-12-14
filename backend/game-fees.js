'use strict';
const {randomUUID}=require('node:crypto');
const path='settings/localGameFees';
const games=['ludo','snake'], seats=['2','3','4'];
const fail=(status,message)=>Object.assign(Error(message),{status});
const defaults=(fee=15)=>Object.fromEntries(games.map(g=>[g,Object.fromEntries(seats.map(n=>[n,fee]))]));
function validate(rates){
 if(!rates||Object.keys(rates).length!==2)throw fail(400,'Choose fees for both board games');
 return Object.fromEntries(games.map(g=>{
  const v=rates[g];
  if(!v||Object.keys(v).length!==3)throw fail(400,'Choose 2, 3 and 4 player fees');
  return [g,Object.fromEntries(seats.map(n=>{
   const x=v[n];
   if(!Number.isInteger(x)||x<0||x>30)throw fail(400,'Fee must be an integer from 0 to 30 percent');
   return [n,x];
  }))];
 }));
}
function feeRoutes({app,store,wrap,auth,adminAuth,rate,isAdmin,isSuperAdmin,enabled=true}){
 const load=async()=>enabled?(await store.get(path)||{rates:defaults(15),revision:'default'}):{rates:defaults(10),revision:'default'};
 app.get('/api/game-fees',wrap(auth),rate(90,60000),wrap(async(req,res)=>res.json({enabled,...await load(),flightFees:(await store.get('settings/practice'))?.flightFees||{}})));
 app.get('/api/admin/game-fees',wrap(adminAuth),wrap(async(req,res)=>{
  if(!isAdmin(req.player))throw fail(403,'Admin access required');
  res.json({enabled,...await load()});
 }));
 app.post('/api/admin/game-fees',wrap(adminAuth),rate(20,60000),wrap(async(req,res)=>{
  if(!enabled||!isSuperAdmin(req.player))throw fail(403,'Super Admin access required');
  const rates=validate(req.body?.rates);
  const result=await store.tx(async t=>{
   const old=await t.get(path)||{rates:defaults(15),revision:'default'};
   if(req.body?.revision&&req.body.revision!==old.revision)throw fail(409,'Settings changed. Reload before saving.');
   const next={rates,revision:randomUUID()};
   t.set(path,next);
   t.set('adminAudit/'+randomUUID(),{actor:req.player.id,action:'local_board_game_fee_settings',at:Date.now(),settings:{before:old.rates,after:rates}});
   return next;
  });
  res.json({enabled,...result});
 }));
}
module.exports={feeRoutes,defaults,validate};