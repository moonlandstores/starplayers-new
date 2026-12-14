'use strict';
const fail=(status,message)=>Object.assign(Error(message),{status});
const validAmount=n=>Number.isSafeInteger(n)&&n>=200&&n<=100000;
const validToken=s=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
const attemptPath=(id,cash)=>`depositAttempts/${cash?'cash':'practice'}_${id}`;
const matches=(row,amount,alias,token)=>row?.state==='awaiting_utr'&&row.amount===amount&&row.alias===alias&&(!token||row.attemptId===token);
function linkAttempt(t,path,row,amount,alias,token,depositId){
  if(matches(row,amount,alias,token))t.set(path,{...row,state:'submitted',depositId,linkedAt:Date.now()});
}
function install({app,store,wrap,aut,staffAuth,adm,rate,cashEnabled,paymentSettings}){
  app.post('/api/deposit-attempt',aut,rate(40,60000),wrap(async(req,res)=>{
    const {amount,attemptId}=req.body||{};
    if(!validAmount(amount)||!validToken(attemptId))throw fail(400,'Invalid deposit attempt');
    const uid=req.player.id,path=attemptPath(uid,cashEnabled);
    const row=await store.tx(async t=>{
      const [user,old,pay]=await Promise.all([t.get('players/'+uid),t.get(path),cashEnabled?t.get('settings/testPayment'):paymentSettings(t)]);
      if(!user?.password||user.archived||user.suspended)throw fail(403,'Account unavailable');
      if(!pay?.enabled||!pay.alias)throw fail(409,'Deposit form unavailable');
      // A retried request for an already submitted attempt must not reopen it.
      if(old?.attemptId===attemptId&&old.state==='submitted')return old;
      if(old?.attemptId===attemptId&&old.amount===amount&&old.alias===pay.alias)return old;
      const now=Date.now();
      const next={playerId:uid,playerName:String(user.name||uid).slice(0,120),amount,attemptId,mode:cashEnabled?'cash':'practice',holder:String(pay.holder||''),alias:String(pay.alias),state:'awaiting_utr',createdAt:old?.attemptId===attemptId?old.createdAt:now,at:now};
      t.set(path,next);return next;
    });
    res.json({attemptId:row.attemptId,state:row.state});
  }));
  app.get('/api/admin/deposit-attempts',staffAuth,adm,wrap(async(req,res)=>{
    let cursor=null,rows=[],pages=0;
    do{const page=await store.page('depositAttempts',cursor,'state','awaiting_utr');rows.push(...page.rows);cursor=page.next;pages++;}while(cursor&&pages<10);
    rows=rows.filter(r=>r.mode===(cashEnabled?'cash':'practice')).sort((a,b)=>b.at-a.at);
    res.set('Cache-Control','no-store');res.json({rows,truncated:!!cursor});
  }));
}
module.exports={install,attemptPath,linkAttempt};
