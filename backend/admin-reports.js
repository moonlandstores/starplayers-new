'use strict';
// Local QA reports only: no real-money activity, no payment link, no game-result controls.
const MAX=Number.MAX_SAFE_INTEGER;
const rounded=n=>Math.round(n*100)/100;
async function gameReport(store){
 const [players,ops,rounds]=await Promise.all(['players','localGameOps','matkaRounds'].map(c=>store.list(c,{limit:MAX})));
 const names=new Map(players.map(p=>[p.id,p.name]));const rows=new Map();
 const entry=(id,game)=>{const key=id+'|'+game;if(!rows.has(key))rows.set(key,{id,name:names.get(id)||id,game,source:game==='matka'?'server_sample_round':'client_reported',added:0,used:0,entries:0,correct:0,incorrect:0,refunds:0,pending:0});return rows.get(key);};
 for(const op of ops){const id=op.playerId||op.docId?.split('_')[0];if(!id||!Number.isFinite(op.delta))continue;const game=['ludo','aviator','snake'].includes(op.game)?op.game:'unknown';const r=entry(id,game);if(op.delta>0)r.added+=op.delta;else r.used-=op.delta;r.entries++;}
 for(const round of rounds){if(!round.simulation)continue;for(const [id,raw] of Object.entries(round.entries||{})){for(const p of Array.isArray(raw)?raw:raw?[raw]:[]){if(!Number.isFinite(p.spentCoins))continue;const r=entry(id,'matka');r.entries++;r.used+=p.spentCoins;if(p.status==='cancelled')r.refunds+=p.returnedCoins||0;else if(p.status==='correct'){r.added+=p.returnedCoins||0;r.correct++;}else if(p.status==='incorrect')r.incorrect++;else r.pending+=p.spentCoins;}}}
 return [...rows.values()].map(r=>({...r,added:rounded(r.added),used:rounded(r.used),net:rounded(r.added+r.refunds-r.used)})).sort((a,b)=>b.net-a.net);
}
async function manualReport(store){const [audit,players]=await Promise.all([store.list('adminAudit',{limit:MAX,sort:'at'}),store.list('players',{limit:MAX})]);const names=new Map(players.map(p=>[p.id,p.name]));return audit.filter(a=>['local_free_coins_adjusted','test_credit_adjustment'].includes(a.action)).map(a=>({id:a.docId,actor:a.actor,actorName:names.get(a.actor)||a.actor,actorRole:a.actorRole||'not recorded',playerId:a.target,playerName:names.get(a.target)||a.target,kind:a.action==='test_credit_adjustment'?'test_grant':'game_coins',delta:a.delta??a.amount,before:a.before??null,after:a.after??null,reason:a.reason,at:a.at,source:'manual_no_utr'}));}
function routes({app,store,wrap,staffAuth,adm,superOnly,localReset}){const local=()=>{if(!localReset)throw Object.assign(Error('Local practice reports only'),{status:403});};app.get('/api/admin/game-performance',staffAuth,adm,wrap(async(req,res)=>{local();res.json(await gameReport(store));}));app.get('/api/admin/manual-adjustments',staffAuth,adm,superOnly,wrap(async(req,res)=>{local();res.json(await manualReport(store));}));}
module.exports={routes,gameReport,manualReport};
